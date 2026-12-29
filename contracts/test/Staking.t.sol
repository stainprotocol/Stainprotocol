// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.19;

import {Test} from "forge-std/Test.sol";
import {StainStaking} from "../src/StainStaking.sol";

contract MockERC20 {
    uint8 public immutable decimals;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    constructor(uint8 d) {
        decimals = d;
    }

    function mint(address to, uint256 a) external {
        balanceOf[to] += a;
    }

    function approve(address s, uint256 a) external returns (bool) {
        allowance[msg.sender][s] = a;
        return true;
    }

    function transfer(address to, uint256 a) external returns (bool) {
        balanceOf[msg.sender] -= a;
        balanceOf[to] += a;
        return true;
    }

    function transferFrom(address f, address to, uint256 a) external returns (bool) {
        allowance[f][msg.sender] -= a;
        balanceOf[f] -= a;
        balanceOf[to] += a;
        return true;
    }
}

contract StakingTest is Test {
    MockERC20 stain = new MockERC20(18);
    MockERC20 usdt = new MockERC20(6);
    address owner = makeAddr("owner");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    StainStaking s;

    function setUp() public {
        s = new StainStaking(address(stain), address(usdt), owner);
        for (uint256 i; i < 2; i++) {
            address u = i == 0 ? alice : bob;
            stain.mint(u, 1_000e18);
            vm.prank(u);
            stain.approve(address(s), type(uint256).max);
        }
        usdt.mint(owner, 100_000e6);
        vm.prank(owner);
        usdt.approve(address(s), type(uint256).max);
    }

    function _fund(uint256 a) internal {
        vm.prank(owner);
        s.notifyRewardAmount(a);
    }

    function test_single_staker_gets_full_period() public {
        vm.prank(alice);
        s.stake(100e18);
        _fund(700e6);
        skip(7 days);
        assertApproxEqAbs(s.earned(alice), 700e6, 1e3);
        vm.prank(alice);
        s.exit();
        assertEq(stain.balanceOf(alice), 1_000e18);
        assertApproxEqAbs(usdt.balanceOf(alice), 700e6, 1e3);
        assertEq(s.totalSupply(), 0);
    }

    function test_split_pro_rata_by_amount_and_time() public {
        vm.prank(alice);
        s.stake(100e18);
        _fund(700e6);
        skip(3.5 days);
        vm.prank(bob);
        s.stake(100e18);
        skip(3.5 days);
        assertApproxEqAbs(s.earned(alice), 525e6, 1e3);
        assertApproxEqAbs(s.earned(bob), 175e6, 1e3);
        skip(10 days);
        assertApproxEqAbs(s.earned(alice) + s.earned(bob), 700e6, 2e3);
    }

    function test_no_lock_withdraw_anytime() public {
        vm.startPrank(alice);
        s.stake(50e18);
        s.withdraw(20e18);
        assertEq(s.balanceOf(alice), 30e18);
        assertEq(stain.balanceOf(alice), 970e18);
        vm.stopPrank();
    }

    function test_rollover_adds_remaining() public {
        vm.prank(alice);
        s.stake(1e18);
        _fund(700e6);
        skip(3.5 days);
        _fund(350e6);
        assertApproxEqRel(s.rewardRate(), (700e6 * 1e18) / uint256(7 days), 1e9);
        skip(7 days);
        assertApproxEqAbs(s.earned(alice), 1050e6, 2e3);
    }

    function test_only_owner_admin() public {
        vm.expectRevert(StainStaking.NotOwner.selector);
        s.notifyRewardAmount(1);
        vm.expectRevert(StainStaking.NotOwner.selector);
        s.setRewardsDuration(1 days);
        vm.expectRevert(StainStaking.NotOwner.selector);
        s.recoverERC20(address(usdt), 1);
    }

    function test_cannot_recover_user_or_reward_tokens() public {
        vm.startPrank(owner);
        vm.expectRevert(StainStaking.ProtectedToken.selector);
        s.recoverERC20(address(stain), 1);
        vm.expectRevert(StainStaking.ProtectedToken.selector);
        s.recoverERC20(address(usdt), 1);
        vm.stopPrank();
    }

    function test_duration_locked_during_period() public {
        _fund(70e6);
        vm.prank(owner);
        vm.expectRevert(StainStaking.PeriodActive.selector);
        s.setRewardsDuration(14 days);
        skip(7 days + 1);
        vm.prank(owner);
        s.setRewardsDuration(14 days);
        assertEq(s.rewardsDuration(), 14 days);
    }

    function test_ownership_two_step() public {
        vm.prank(owner);
        s.transferOwnership(alice);
        assertEq(s.owner(), owner);
        vm.prank(alice);
        s.acceptOwnership();
        assertEq(s.owner(), alice);
    }

    function test_zero_amounts_revert() public {
        vm.startPrank(alice);
        vm.expectRevert(StainStaking.ZeroAmount.selector);
        s.stake(0);
        vm.expectRevert(StainStaking.ZeroAmount.selector);
        s.withdraw(0);
        vm.stopPrank();
    }

    function testFuzz_payout_never_exceeds_funding(uint96 a, uint96 b, uint32 gap) public {
        uint256 x = bound(a, 1, 1_000e18);
        uint256 y = bound(b, 1, 1_000e18);
        vm.prank(alice);
        s.stake(x);
        _fund(1_000e6);
        skip(bound(gap, 0, 14 days));
        vm.prank(bob);
        s.stake(y);
        skip(14 days);
        vm.prank(alice);
        s.getReward();
        vm.prank(bob);
        s.getReward();
        assertLe(usdt.balanceOf(alice) + usdt.balanceOf(bob), 1_000e6);
    }

    function test_empty_pool_rewards_not_stranded() public {
        _fund(700e6);
        skip(3.5 days);
        vm.prank(alice);
        s.stake(10e18);
        skip(3.5 days);
        assertApproxEqAbs(s.earned(alice), 700e6, 10);
    }

    function test_empty_period_rolls_into_next_funding() public {
        _fund(700e6);
        skip(10 days);
        _fund(700e6);
        vm.prank(alice);
        s.stake(10e18);
        skip(7 days);
        assertApproxEqAbs(s.earned(alice), 1_400e6, 10);
    }

    function test_frequent_updates_with_large_stake_keep_rewards() public {
        stain.mint(alice, 1e9 * 1e18);
        vm.prank(alice);
        s.stake(1e9 * 1e18);
        _fund(700e6);
        for (uint256 i; i < 100; i++) {
            skip(1);
            vm.prank(bob);
            s.stake(1);
        }
        skip(7 days);
        assertApproxEqAbs(s.earned(alice) + s.earned(bob), 700e6, 10);
    }
}
