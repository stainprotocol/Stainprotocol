// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.19;

import {Test, console2} from "forge-std/Test.sol";
import {IMorpho, MarketParams, Id, Position, Market} from "morpho-blue/interfaces/IMorpho.sol";
import {IOracle} from "morpho-blue/interfaces/IOracle.sol";
import {MarketParamsLib} from "morpho-blue/libraries/MarketParamsLib.sol";
import {InkConfig as C} from "../src/InkConfig.sol";
import {Liquidator, PoolKey} from "../src/Liquidator.sol";
import {AddMarket} from "../script/AddMarket.s.sol";

interface IERC20W {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
}

interface IVaultW {
    function deposit(uint256, address) external returns (uint256);
    function redeem(uint256, address, address) external returns (uint256);
    function submitCap(MarketParams calldata, uint256) external;
    function acceptCap(MarketParams calldata) external;
    function setSupplyQueue(Id[] calldata) external;
    function config(Id) external view returns (uint184 cap, bool enabled, uint64 removableAt);
    function withdrawQueueLength() external view returns (uint256);
    function supplyQueueLength() external view returns (uint256);
    function supplyQueue(uint256) external view returns (Id);
}

/// @dev Lists wQQQx on the live Stocks vault on an Ink fork, then borrows, repays and liquidates against it.
contract AddWqqqxTest is Test {
    using MarketParamsLib for MarketParams;

    IMorpho constant MORPHO = IMorpho(C.MORPHO);
    IVaultW constant STOCKS = IVaultW(0x6BDB30209479F0D6517f62d317Dbd379b2e55B32);
    Liquidator constant LIQ = Liquidator(payable(0xD52dd2e2Cc0949215e5fF3c7fbfC9E3Aa724F470));
    address constant BOT = 0x56c886B085D504EE9d0F3Ed48c1C4864a2D1A08d;
    address constant OWNER = 0xb291F38041a96cD26fa8eC88F9aF58697c6922AF;
    address constant USDG_USDT0 = 0x31826a86cD62c6FA12A0a8441eC4C8BCfeE8A453;
    address constant STOCK_HOOK = 0xe449E013004DB4a5681E9622ca10c5Ba0eA610cc;
    address constant ORACLE = 0xD14BD5467312b046De8334a57B60Ba134D5E4F91;

    address lender = makeAddr("lender");
    address borrower = makeAddr("borrower");
    MarketParams mp;

    function setUp() public {
        vm.createSelectFork(vm.envOr("FORK_RPC", string("https://rpc-qnd.inkonchain.com")));
        mp = MarketParams(C.USDT0, C.WQQQX, ORACLE, C.IRM, 0.625e18);
        if (ORACLE.code.length == 0) {
            vm.setEnv("TOKEN", vm.toString(C.WQQQX));
            vm.setEnv("FEED", vm.toString(C.WQQQX_USD));
            vm.setEnv("DECIMALS", "18");
            vm.setEnv("LLTV", "625000000000000000");
            assertEq(new AddMarket().run().oracle, ORACLE);
        }
        uint256 n = STOCKS.withdrawQueueLength();
        vm.prank(OWNER);
        STOCKS.submitCap(mp, 1_000e6);
        vm.warp(block.timestamp + 1 days);
        STOCKS.acceptCap(mp);
        assertEq(STOCKS.withdrawQueueLength(), n + 1);

        // acceptCap only adds to the withdraw queue; the allocator must append the market to the supply queue.
        uint256 len = STOCKS.supplyQueueLength();
        Id[] memory q = new Id[](len + 1);
        for (uint256 i; i < len; ++i) q[i] = STOCKS.supplyQueue(i);
        q[len] = mp.id();
        vm.prank(BOT);
        STOCKS.setSupplyQueue(q);
        assertEq(Id.unwrap(STOCKS.supplyQueue(len)), Id.unwrap(mp.id()));
    }

    function test_listing() public view {
        assertGt(MORPHO.market(mp.id()).lastUpdate, 0);
        (uint184 cap, bool enabled,) = STOCKS.config(mp.id());
        assertEq(cap, 1_000e6);
        assertTrue(enabled);
        (, bytes memory r) = C.WQQQX_USD.staticcall(abi.encodeWithSignature("latestAnswer()"));
        (, bytes memory u) = C.USDT_USD.staticcall(abi.encodeWithSignature("latestAnswer()"));
        uint256 px = IOracle(mp.oracle).price();
        assertApproxEqRel(px, abi.decode(r, (uint256)) * 1e24 / abi.decode(u, (uint256)), 1e12);
        console2.log("wQQQx in USDT0 (1e36 scale)", px);
    }

    function _supply(uint256 amt) internal returns (uint256 shares) {
        Id[] memory q = new Id[](1);
        q[0] = mp.id();
        vm.prank(OWNER);
        STOCKS.setSupplyQueue(q);
        deal(C.USDT0, lender, amt);
        vm.startPrank(lender);
        IERC20W(C.USDT0).approve(address(STOCKS), amt);
        shares = STOCKS.deposit(amt, lender);
        vm.stopPrank();
        assertEq(MORPHO.market(mp.id()).totalSupplyAssets, amt);
    }

    function _open(uint256 debt, uint256 bufferBps) internal returns (uint256 coll) {
        uint256 px = IOracle(mp.oracle).price();
        coll = debt * 1e36 / px * 1e18 / mp.lltv * bufferBps / 10_000;
        deal(C.WQQQX, borrower, coll);
        vm.startPrank(borrower);
        IERC20W(C.WQQQX).approve(C.MORPHO, coll);
        MORPHO.supplyCollateral(mp, coll, borrower, "");
        MORPHO.borrow(mp, debt, 0, borrower, borrower);
        vm.stopPrank();
    }

    function test_borrow_repay_with_interest() public {
        uint256 debt = 300e6;
        uint256 shares = _supply(debt * 2);
        uint256 coll = _open(debt, 15_000);
        assertEq(IERC20W(C.USDT0).balanceOf(borrower), debt);
        vm.warp(block.timestamp + 30 days);
        MORPHO.accrueInterest(mp);
        Market memory mk = MORPHO.market(mp.id());
        assertGt(mk.totalBorrowAssets, debt, "no interest");
        Position memory p = MORPHO.position(mp.id(), borrower);
        uint256 owed = uint256(p.borrowShares) * (mk.totalBorrowAssets + 1) / (mk.totalBorrowShares + 1e6) + 1;
        deal(C.USDT0, borrower, owed);
        vm.startPrank(borrower);
        IERC20W(C.USDT0).approve(C.MORPHO, owed);
        MORPHO.repay(mp, 0, p.borrowShares, borrower, "");
        MORPHO.withdrawCollateral(mp, coll, borrower, borrower);
        vm.stopPrank();
        assertEq(IERC20W(C.WQQQX).balanceOf(borrower), coll);
        vm.prank(lender);
        assertGt(STOCKS.redeem(shares, lender, lender), debt * 2);
    }

    function test_liquidate() public {
        uint256 debt = 500e6;
        uint256 shares = _supply(debt * 2);
        _open(debt, 10_100);
        uint256 px = IOracle(mp.oracle).price();
        vm.mockCall(mp.oracle, abi.encodeWithSelector(IOracle.price.selector), abi.encode(px * 97 / 100));
        bytes[] memory h = new bytes[](2);
        h[0] = abi.encode(uint8(1), abi.encode(PoolKey(C.WQQQX, C.USDG, 0x800000, 1, STOCK_HOOK)));
        h[1] = abi.encode(uint8(0), abi.encode(USDG_USDT0));
        Position memory p = MORPHO.position(mp.id(), borrower);
        uint256 before = IERC20W(C.USDT0).balanceOf(BOT);
        vm.prank(BOT);
        uint256 profit = LIQ.liquidate(mp, borrower, 0, p.borrowShares, h, 0);
        assertEq(MORPHO.position(mp.id(), borrower).borrowShares, 0);
        assertGt(profit, 0);
        assertEq(IERC20W(C.USDT0).balanceOf(BOT) - before, profit);
        console2.log("liquidation profit", profit);
        vm.prank(lender);
        assertGe(STOCKS.redeem(shares, lender, lender) + 2, debt * 2);
    }
}
