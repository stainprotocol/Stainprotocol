// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.19;

import {Script, console2} from "forge-std/Script.sol";
import {InkConfig as C} from "../src/InkConfig.sol";
import {StainStaking} from "../src/StainStaking.sol";

/// @dev Env: STAKE_TOKEN (the STAIN token), OWNER (funds rewards; defaults to the broadcaster).
contract DeployStaking is Script {
    function run() external returns (StainStaking staking) {
        address token = vm.envAddress("STAKE_TOKEN");
        vm.startBroadcast();
        (, address sender,) = vm.readCallers();
        staking = new StainStaking(token, C.USDT0, vm.envOr("OWNER", sender));
        vm.stopBroadcast();
        console2.log("staking", address(staking));
    }
}
