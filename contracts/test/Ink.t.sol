// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.19;

import {Test, console2} from "forge-std/Test.sol";
import {IMorpho, MarketParams, Id, Position} from "morpho-blue/interfaces/IMorpho.sol";
import {IOracle} from "morpho-blue/interfaces/IOracle.sol";
import {MarketParamsLib} from "morpho-blue/libraries/MarketParamsLib.sol";
import {InkConfig as C} from "../src/InkConfig.sol";
import {Liquidator, PoolKey} from "../src/Liquidator.sol";
import {LeverageRouter} from "../src/LeverageRouter.sol";
import {Deploy} from "../script/Deploy.s.sol";

interface IERC20T {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
}

interface IVaultT {
    function deposit(uint256, address) external returns (uint256);
    function redeem(uint256, address, address) external returns (uint256);
    function owner() external view returns (address);
    function setSupplyQueue(Id[] calldata) external;
    function timelock() external view returns (uint256);
}

/// @dev Runs the real deploy script on an Ink fork, then exercises every market end to end.
contract InkForkTest is Test {
    using MarketParamsLib for MarketParams;

    IMorpho constant MORPHO = IMorpho(C.MORPHO);
    address constant WETH_USDT0 = 0x63469B9532E95C3a269D3070A31cf9f5c23204e7;
    address constant KBTC_USDT0 = 0xf3C750eA813eE9e71f801d68a668fcF9F980f5F4;
    address constant USDC_USDT0 = 0xa7b947ffE3b14E71bE2c60E316Ea315a24ccc73C;
    address constant USDG_USDT0 = 0x31826a86cD62c6FA12A0a8441eC4C8BCfeE8A453;
    address constant STOCK_HOOK = 0xe449E013004DB4a5681E9622ca10c5Ba0eA610cc;

    address bot = makeAddr("bot");
    address borrower = makeAddr("borrower");
    address lender = makeAddr("lender");
    string json;
    Liquidator liq;
    LeverageRouter lev;

    function setUp() public {
        vm.createSelectFork(vm.envOr("FORK_RPC", string("https://rpc-gel.inkonchain.com")));
        vm.setEnv("BRAND", "Test");
        vm.setEnv("TICKER", "t");
        vm.setEnv("BOT", vm.toString(bot));
        vm.setEnv("OUT", "fork");
        new Deploy().run();
        json = vm.readFile("./deployments/fork.json");
        liq = Liquidator(payable(vm.parseJsonAddress(json, ".liquidator")));
        lev = LeverageRouter(vm.parseJsonAddress(json, ".leverage"));
    }

    function _mp(string memory key, address coll, uint256 lltv) internal view returns (MarketParams memory) {
        return MarketParams(C.USDT0, coll, vm.parseJsonAddress(json, string.concat(".oracles.", key)), C.IRM, lltv);
    }

    function _v3(address pool) internal pure returns (bytes memory) {
        return abi.encode(uint8(0), abi.encode(pool));
    }

    function _fund(string memory vaultKey, uint256 amount) internal returns (IVaultT vault, uint256 shares) {
        vault = IVaultT(vm.parseJsonAddress(json, vaultKey));
        deal(C.USDT0, lender, amount);
        vm.startPrank(lender);
        IERC20T(C.USDT0).approve(address(vault), amount);
        shares = vault.deposit(amount, lender);
        vm.stopPrank();
    }

    function _liquidation(string memory vaultKey, MarketParams memory mp, uint256 debt, bytes[] memory hops) internal {
        // Deposits fill the queue in order, so the allocator points it at the market under test.
        Id[] memory queue = new Id[](1);
        queue[0] = mp.id();
        IVaultT target = IVaultT(vm.parseJsonAddress(json, vaultKey));
        vm.prank(target.owner());
        target.setSupplyQueue(queue);
        (IVaultT vault, uint256 shares) = _fund(vaultKey, debt * 2);
        uint256 px = IOracle(mp.oracle).price();
        uint256 coll = debt * 1e36 / px * 1e18 / mp.lltv * 101 / 100;
        deal(mp.collateralToken, borrower, coll);
        vm.startPrank(borrower);
        IERC20T(mp.collateralToken).approve(C.MORPHO, coll);
        MORPHO.supplyCollateral(mp, coll, borrower, "");
        MORPHO.borrow(mp, debt, 0, borrower, borrower);
        vm.stopPrank();

        vm.mockCall(mp.oracle, abi.encodeWithSelector(IOracle.price.selector), abi.encode(px * 97 / 100));
        Position memory p = MORPHO.position(mp.id(), borrower);
        vm.prank(bot);
        uint256 profit = liq.liquidate(mp, borrower, 0, p.borrowShares, hops, 0);
        assertEq(MORPHO.position(mp.id(), borrower).borrowShares, 0);
        assertGt(profit, 0);
        assertEq(IERC20T(C.USDT0).balanceOf(bot), profit);
        console2.log("price", px, "profit", profit);

        vm.prank(lender);
        assertGe(vault.redeem(shares, lender, lender) + 2, debt * 2);
    }

    function test_oracle_prices_match_feeds() public {
        assertApproxEqRel(IOracle(_mp("weth", C.WETH, 0).oracle).price(), _feed(C.ETH_USD) * 1e24 / _feed(C.USDT_USD), 1e12);
        assertApproxEqRel(IOracle(_mp("kbtc", C.KBTC, 0).oracle).price(), _feed(C.BTC_USD) * 1e34 / _feed(C.USDT_USD), 1e12);
        assertApproxEqRel(IOracle(_mp("wspyx", C.WSPYX, 0).oracle).price(), _feed(C.WSPYX_USD) * 1e24 / _feed(C.USDT_USD), 1e12);
    }

    function _feed(address f) internal view returns (uint256) {
        (, bytes memory r) = f.staticcall(abi.encodeWithSignature("latestAnswer()"));
        return abi.decode(r, (uint256));
    }

    function test_timelock_set() public {
        assertEq(IVaultT(vm.parseJsonAddress(json, ".vault")).timelock(), 1 days);
        assertEq(IVaultT(vm.parseJsonAddress(json, ".vaultStocks")).timelock(), 1 days);
    }

    function test_liquidate_weth() public {
        bytes[] memory h = new bytes[](1);
        h[0] = _v3(WETH_USDT0);
        _liquidation(".vault", _mp("weth", C.WETH, 0.77e18), 5_000e6, h);
    }

    function test_liquidate_kbtc() public {
        bytes[] memory h = new bytes[](1);
        h[0] = _v3(KBTC_USDT0);
        _liquidation(".vault", _mp("kbtc", C.KBTC, 0.77e18), 5_000e6, h);
    }

    function test_liquidate_khype() public {
        bytes[] memory h = new bytes[](2);
        h[0] = abi.encode(uint8(1), abi.encode(PoolKey(C.USDC, C.KHYPE, 2500, 25, address(0))));
        h[1] = _v3(USDC_USDT0);
        _liquidation(".vault", _mp("khype", C.KHYPE, 0.625e18), 2_000e6, h);
    }

    function _stockHop(address c0, address c1) internal pure returns (bytes memory) {
        return abi.encode(uint8(1), abi.encode(PoolKey(c0, c1, 0x800000, 1, STOCK_HOOK)));
    }

    // The USDG/USDT0 exit holds only a few thousand USDT0, so stock liquidations are sized to fit it.
    function test_liquidate_wspyx() public {
        bytes[] memory h = new bytes[](2);
        h[0] = _stockHop(C.USDG, C.WSPYX);
        h[1] = _v3(USDG_USDT0);
        _liquidation(".vaultStocks", _mp("wspyx", C.WSPYX, 0.625e18), 1_500e6, h);
    }

    function test_liquidate_wnvdax() public {
        bytes[] memory h = new bytes[](3);
        h[0] = _stockHop(C.WNVDAX, C.WSPYX);
        h[1] = _stockHop(C.USDG, C.WSPYX);
        h[2] = _v3(USDG_USDT0);
        _liquidation(".vaultStocks", _mp("wnvdax", C.WNVDAX, 0.625e18), 1_500e6, h);
    }

    function test_leverage_open_close_weth() public {
        MarketParams memory mp = _mp("weth", C.WETH, 0.77e18);
        _fund(".vault", 10_000e6);
        address[] memory path = new address[](1);
        path[0] = WETH_USDT0;
        uint256 px = IOracle(mp.oracle).price();
        uint256 borrow = 1e18 * px / 1e36;
        vm.deal(borrower, 1e18);
        vm.startPrank(borrower);
        MORPHO.setAuthorization(address(lev), true);
        lev.open{value: 1e18}(mp, 0, borrow, path, 0.98e18);
        Position memory p = MORPHO.position(mp.id(), borrower);
        assertGt(p.collateral, 1.98e18);

        uint256 sell = 1.02e18;
        vm.expectRevert();
        lev.close(mp, borrow + 1e6, sell, path, borrow * 2);
        lev.close(mp, borrow + 1e6, sell, path, borrow);
        vm.stopPrank();
        p = MORPHO.position(mp.id(), borrower);
        assertEq(p.collateral, 0);
        assertEq(p.borrowShares, 0);
        assertGt(IERC20T(C.WETH).balanceOf(borrower), 0.94e18);
        assertEq(IERC20T(C.WETH).balanceOf(address(lev)), 0);
        assertEq(IERC20T(C.USDT0).balanceOf(address(lev)), 0);
    }
}
