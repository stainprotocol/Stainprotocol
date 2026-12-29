// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.19;

import {Script, console2} from "forge-std/Script.sol";
import {IMorpho, MarketParams, Id} from "morpho-blue/interfaces/IMorpho.sol";
import {MarketParamsLib} from "morpho-blue/libraries/MarketParamsLib.sol";
import {InkConfig as C} from "../src/InkConfig.sol";

interface IOracleFactoryA {
    function createMorphoChainlinkOracleV2(
        address baseVault,
        uint256 baseVaultConversionSample,
        address baseFeed1,
        address baseFeed2,
        uint256 baseTokenDecimals,
        address quoteVault,
        uint256 quoteVaultConversionSample,
        address quoteFeed1,
        address quoteFeed2,
        uint256 quoteTokenDecimals,
        bytes32 salt
    ) external returns (address);
}

/// @notice Creates the oracle and Morpho market for one new USDT0 listing. Vault caps are set by the curator afterwards.
/// @dev Env: TOKEN, FEED (Chainlink token/USD), DECIMALS, LLTV.
contract AddMarket is Script {
    using MarketParamsLib for MarketParams;

    function run() external returns (MarketParams memory mp) {
        address token = vm.envAddress("TOKEN");
        vm.startBroadcast();
        address oracle = IOracleFactoryA(C.ORACLE_FACTORY).createMorphoChainlinkOracleV2(
            address(0), 1, vm.envAddress("FEED"), address(0), vm.envUint("DECIMALS"), address(0), 1, C.USDT_USD, address(0), 6, bytes32(0)
        );
        mp = MarketParams(C.USDT0, token, oracle, C.IRM, vm.envUint("LLTV"));
        if (IMorpho(C.MORPHO).market(mp.id()).lastUpdate == 0) IMorpho(C.MORPHO).createMarket(mp);
        vm.stopBroadcast();
        console2.log("oracle", oracle);
        console2.logBytes32(Id.unwrap(mp.id()));
    }
}
