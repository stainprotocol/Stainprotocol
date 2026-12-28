// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.19;

import {Test, console2} from "forge-std/Test.sol";
import {IMorpho, MarketParams, Id, Position, Market} from "morpho-blue/interfaces/IMorpho.sol";
import {IOracle} from "morpho-blue/interfaces/IOracle.sol";
import {MarketParamsLib} from "morpho-blue/libraries/MarketParamsLib.sol";
import {InkConfig as C} from "../src/InkConfig.sol";
import {Liquidator, PoolKey} from "../src/Liquidator.sol";
import {LeverageRouter} from "../src/LeverageRouter.sol";

interface IERC20T {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
}

interface IVaultL {
    function deposit(uint256, address) external returns (uint256);
    function redeem(uint256, address, address) external returns (uint256);
    function withdraw(uint256, address, address) external returns (uint256);
    function totalAssets() external view returns (uint256);
    function maxDeposit(address) external view returns (uint256);
    function supplyQueueLength() external view returns (uint256);
    function supplyQueue(uint256) external view returns (Id);
    function withdrawQueueLength() external view returns (uint256);
    function owner() external view returns (address);
    function curator() external view returns (address);
    function isAllocator(address) external view returns (bool);
    function fee() external view returns (uint96);
    function config(Id) external view returns (uint184 cap, bool enabled, uint64 removableAt);
}

/// @dev Exercises the contracts already deployed on Ink mainnet (no redeploy) on a fork.
contract InkLiveTest is Test {
    using MarketParamsLib for MarketParams;

    IMorpho constant MORPHO = IMorpho(C.MORPHO);
    IVaultL constant CORE = IVaultL(0xa98DB8cdF273065a4F6F05706c024FD5aa9C3Fe3);
    IVaultL constant STOCKS = IVaultL(0x6BDB30209479F0D6517f62d317Dbd379b2e55B32);
    Liquidator constant LIQ = Liquidator(payable(0xD52dd2e2Cc0949215e5fF3c7fbfC9E3Aa724F470));
    LeverageRouter constant LEV = LeverageRouter(0x795D43c17665476361d16F4b0BccbA6E01108672);
    address constant BOT = 0x56c886B085D504EE9d0F3Ed48c1C4864a2D1A08d;
    address constant OWNER = 0xb291F38041a96cD26fa8eC88F9aF58697c6922AF;
    address constant WETH_USDT0 = 0x63469B9532E95C3a269D3070A31cf9f5c23204e7;
    address constant KBTC_USDT0 = 0xf3C750eA813eE9e71f801d68a668fcF9F980f5F4;
    address constant USDC_USDT0 = 0xa7b947ffE3b14E71bE2c60E316Ea315a24ccc73C;
    address constant USDG_USDT0 = 0x31826a86cD62c6FA12A0a8441eC4C8BCfeE8A453;
    address constant STOCK_HOOK = 0xe449E013004DB4a5681E9622ca10c5Ba0eA610cc;

    address lender = makeAddr("lender");
    address borrower = makeAddr("borrower");

    function setUp() public {
        vm.createSelectFork(vm.envOr("FORK_RPC", string("https://rpc-qnd.inkonchain.com")));
    }

    function _mp(address coll, address oracle, uint256 lltv) internal pure returns (MarketParams memory) {
        return MarketParams(C.USDT0, coll, oracle, C.IRM, lltv);
    }

    function weth() internal pure returns (MarketParams memory) { return _mp(C.WETH, 0x8fE0114453ba2412e8becFFCF2Ad73002F4e686A, 0.77e18); }
    function kbtc() internal pure returns (MarketParams memory) { return _mp(C.KBTC, 0x43a086D9a3314ff66C986176Db4C70f264F623Bf, 0.77e18); }
    function khype() internal pure returns (MarketParams memory) { return _mp(C.KHYPE, 0x388f1aC9432954E20ba04c71fcB20CDe56DbB89d, 0.625e18); }
    function wspyx() internal pure returns (MarketParams memory) { return _mp(C.WSPYX, 0x07BD9B6EfaEc9EF5047C290F40FF8C6F9149F4f3, 0.625e18); }
    function wnvdax() internal pure returns (MarketParams memory) { return _mp(C.WNVDAX, 0x573f8C1C34C0243f0FC05A1233D317741b9993eB, 0.625e18); }

    function _deposit(IVaultL v, uint256 amt) internal returns (uint256 shares) {
        deal(C.USDT0, lender, amt);
        vm.startPrank(lender);
        IERC20T(C.USDT0).approve(address(v), amt);
        shares = v.deposit(amt, lender);
        vm.stopPrank();
    }

    function test_state() public view {
        assertEq(CORE.owner(), OWNER);
        assertEq(STOCKS.owner(), OWNER);
        assertTrue(CORE.isAllocator(BOT));
        assertTrue(STOCKS.isAllocator(BOT));
        assertEq(LIQ.OWNER(), BOT);
        MarketParams[5] memory m = [weth(), kbtc(), khype(), wspyx(), wnvdax()];
        for (uint256 i; i < 5; ++i) {
            Market memory mk = MORPHO.market(m[i].id());
            assertGt(mk.lastUpdate, 0, "market not created");
            uint256 px = IOracle(m[i].oracle).price();
            assertGt(px, 0);
            (uint184 cap, bool en,) = (i < 3 ? CORE : STOCKS).config(m[i].id());
            console2.log(i, uint256(cap) / 1e6, en ? 1 : 0);
        }
        console2.log("core queue", CORE.supplyQueueLength(), "stocks queue", STOCKS.supplyQueueLength());
        console2.log("core fee", CORE.fee(), "stocks fee", STOCKS.fee());
    }

    /// Where does a plain vault deposit end up? Borrowers can only borrow what sits in their market.
    function test_deposit_allocation() public {
        _deposit(CORE, 1_000e6);
        _deposit(STOCKS, 1_000e6);
        MarketParams[5] memory m = [weth(), kbtc(), khype(), wspyx(), wnvdax()];
        for (uint256 i; i < 5; ++i) console2.log(i, MORPHO.market(m[i].id()).totalSupplyAssets);
    }

    function _borrowCycle(IVaultL v, MarketParams memory mp, uint256 debt) internal {
        uint256 shares = _deposit(v, debt * 3);
        // if the vault did not route liquidity here, supply directly so the borrow path is still exercised
        if (MORPHO.market(mp.id()).totalSupplyAssets < debt) {
            console2.log("NO VAULT LIQUIDITY IN MARKET", vm.toString(abi.encode(mp.collateralToken)));
            deal(C.USDT0, lender, debt * 2);
            vm.startPrank(lender);
            IERC20T(C.USDT0).approve(C.MORPHO, debt * 2);
            MORPHO.supply(mp, debt * 2, 0, lender, "");
            vm.stopPrank();
        }
        uint256 px = IOracle(mp.oracle).price();
        uint256 coll = debt * 1e36 / px * 1e18 / mp.lltv * 3 / 2;
        deal(mp.collateralToken, borrower, coll);
        vm.startPrank(borrower);
        IERC20T(mp.collateralToken).approve(C.MORPHO, coll);
        MORPHO.supplyCollateral(mp, coll, borrower, "");
        MORPHO.borrow(mp, debt, 0, borrower, borrower);
        assertEq(IERC20T(C.USDT0).balanceOf(borrower), debt);
        vm.warp(block.timestamp + 30 days);
        MORPHO.accrueInterest(mp);
        Position memory p = MORPHO.position(mp.id(), borrower);
        Market memory mk = MORPHO.market(mp.id());
        uint256 owed = uint256(p.borrowShares) * (mk.totalBorrowAssets + 1) / (mk.totalBorrowShares + 1e6) + 1;
        assertGt(owed, debt, "no interest");
        deal(C.USDT0, borrower, owed);
        IERC20T(C.USDT0).approve(C.MORPHO, owed);
        MORPHO.repay(mp, 0, p.borrowShares, borrower, "");
        MORPHO.withdrawCollateral(mp, coll, borrower, borrower);
        vm.stopPrank();
        assertEq(IERC20T(mp.collateralToken).balanceOf(borrower), coll);
        vm.prank(lender);
        uint256 out = v.redeem(shares, lender, lender);
        assertGe(out + 2, debt * 3);
        console2.log("debt", debt, "interest 30d", owed - debt);
    }

    function test_cycle_weth() public { _borrowCycle(CORE, weth(), 500e6); }
    function test_cycle_kbtc() public { _borrowCycle(CORE, kbtc(), 500e6); }
    function test_cycle_khype() public { _borrowCycle(CORE, khype(), 200e6); }
    function test_cycle_wspyx() public { _borrowCycle(STOCKS, wspyx(), 200e6); }
    function test_cycle_wnvdax() public { _borrowCycle(STOCKS, wnvdax(), 100e6); }

    function _v3(address pool) internal pure returns (bytes memory) { return abi.encode(uint8(0), abi.encode(pool)); }
    function _stockHop(address c0, address c1) internal pure returns (bytes memory) {
        return abi.encode(uint8(1), abi.encode(PoolKey(c0, c1, 0x800000, 1, STOCK_HOOK)));
    }

    function _liq(MarketParams memory mp, uint256 debt, bytes[] memory hops) internal {
        deal(C.USDT0, lender, debt * 2);
        vm.startPrank(lender);
        IERC20T(C.USDT0).approve(C.MORPHO, debt * 2);
        MORPHO.supply(mp, debt * 2, 0, lender, "");
        vm.stopPrank();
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
        uint256 before = IERC20T(C.USDT0).balanceOf(BOT);
        vm.prank(BOT);
        uint256 profit = LIQ.liquidate(mp, borrower, 0, p.borrowShares, hops, 0);
        assertEq(MORPHO.position(mp.id(), borrower).borrowShares, 0);
        assertGt(profit, 0);
        assertEq(IERC20T(C.USDT0).balanceOf(BOT) - before, profit);
        console2.log("liq profit", profit);
    }

    function test_liq_weth() public { bytes[] memory h = new bytes[](1); h[0] = _v3(WETH_USDT0); _liq(weth(), 2_000e6, h); }
    function test_liq_kbtc() public { bytes[] memory h = new bytes[](1); h[0] = _v3(KBTC_USDT0); _liq(kbtc(), 2_000e6, h); }
    function test_liq_khype() public {
        bytes[] memory h = new bytes[](2);
        h[0] = abi.encode(uint8(1), abi.encode(PoolKey(C.USDC, C.KHYPE, 2500, 25, address(0))));
        h[1] = _v3(USDC_USDT0);
        _liq(khype(), 500e6, h);
    }
    function test_liq_wspyx() public {
        bytes[] memory h = new bytes[](2); h[0] = _stockHop(C.USDG, C.WSPYX); h[1] = _v3(USDG_USDT0);
        _liq(wspyx(), 500e6, h);
    }
    function test_liq_wnvdax() public {
        bytes[] memory h = new bytes[](3);
        h[0] = _stockHop(C.WNVDAX, C.WSPYX); h[1] = _stockHop(C.USDG, C.WSPYX); h[2] = _v3(USDG_USDT0);
        _liq(wnvdax(), 200e6, h);
    }

    function test_liq_only_bot() public {
        bytes[] memory h = new bytes[](0);
        vm.expectRevert(Liquidator.NotOwner.selector);
        LIQ.liquidate(weth(), borrower, 0, 1, h, 0);
    }

    function test_leverage_weth() public {
        MarketParams memory mp = weth();
        _deposit(CORE, 5_000e6);
        address[] memory path = new address[](1);
        path[0] = WETH_USDT0;
        uint256 px = IOracle(mp.oracle).price();
        uint256 borrow = 0.5e18 * px / 1e36;
        vm.deal(borrower, 0.5e18);
        vm.startPrank(borrower);
        MORPHO.setAuthorization(address(LEV), true);
        LEV.open{value: 0.5e18}(mp, 0, borrow, path, 0.49e18);
        Position memory p = MORPHO.position(mp.id(), borrower);
        assertGt(p.collateral, 0.98e18);
        LEV.close(mp, borrow + 1e6, 0.51e18, path, borrow);
        vm.stopPrank();
        p = MORPHO.position(mp.id(), borrower);
        assertEq(p.collateral, 0);
        assertEq(p.borrowShares, 0);
        console2.log("weth back", IERC20T(C.WETH).balanceOf(borrower));
    }
}
