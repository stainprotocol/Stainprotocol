// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.19;

import {Script, console2} from "forge-std/Script.sol";
import {IMorpho, MarketParams, Id} from "morpho-blue/interfaces/IMorpho.sol";
import {MarketParamsLib} from "morpho-blue/libraries/MarketParamsLib.sol";
import {InkConfig as C} from "../src/InkConfig.sol";
import {Liquidator} from "../src/Liquidator.sol";
import {LeverageRouter} from "../src/LeverageRouter.sol";

interface IOracleFactory {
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

interface IVaultFactory {
    function createMetaMorpho(address, uint256, address, string memory, string memory, bytes32) external returns (address);
}

interface IVault {
    function setCurator(address) external;
    function setIsAllocator(address, bool) external;
    function submitCap(MarketParams memory, uint256) external;
    function acceptCap(MarketParams memory) external;
    function setSupplyQueue(Id[] calldata) external;
    function submitTimelock(uint256) external;
    function transferOwnership(address) external;
}

/// @dev Env: BRAND (vault name prefix), TICKER (vault symbol prefix), BOT (liquidator owner and vault allocator),
///      OWNER (optional; receives curator role and a pending vault ownership transfer to accept).
contract Deploy is Script {
    using MarketParamsLib for MarketParams;

    struct Listing {
        string key;
        address token;
        address feed;
        uint256 decimals;
        uint256 lltv;
        uint256 cap;
    }

    string internal json;
    string internal oracleJson;
    address internal owner;
    address internal bot;

    function run() external {
        string memory brand = vm.envString("BRAND");
        string memory ticker = vm.envString("TICKER");
        bot = vm.envAddress("BOT");

        Listing[] memory core = new Listing[](3);
        core[0] = Listing("weth", C.WETH, C.ETH_USD, 18, 0.77e18, 125_000e6);
        core[1] = Listing("kbtc", C.KBTC, C.BTC_USD, 8, 0.77e18, 50_000e6);
        core[2] = Listing("khype", C.KHYPE, C.HYPE_USD, 18, 0.625e18, 2_000e6);

        Listing[] memory stocks = new Listing[](3);
        stocks[0] = Listing("wspyx", C.WSPYX, C.WSPYX_USD, 18, 0.625e18, 1_500e6);
        stocks[1] = Listing("wnvdax", C.WNVDAX, C.WNVDAX_USD, 18, 0.625e18, 500e6);
        stocks[2] = Listing("wqqqx", C.WQQQX, C.WQQQX_USD, 18, 0.625e18, 1_000e6);

        vm.startBroadcast();
        (, owner,) = vm.readCallers();
        address coreVault = _vault(string.concat(brand, " Core USDT0"), string.concat(ticker, "USDT0"), core);
        address stockVault = _vault(string.concat(brand, " Stocks USDT0"), string.concat(ticker, "sUSDT0"), stocks);
        address liquidator = address(new Liquidator(C.MORPHO, C.POOL_MANAGER, C.WETH, bot));
        address leverage = address(new LeverageRouter(C.MORPHO, C.WETH));
        address next = vm.envOr("OWNER", owner);
        if (next != owner) {
            _handOver(coreVault, next);
            _handOver(stockVault, next);
        }
        vm.stopBroadcast();

        vm.serializeAddress("d", "morpho", C.MORPHO);
        vm.serializeAddress("d", "irm", C.IRM);
        vm.serializeAddress("d", "vault", coreVault);
        vm.serializeAddress("d", "vaultStocks", stockVault);
        vm.serializeAddress("d", "liquidator", liquidator);
        vm.serializeAddress("d", "leverage", leverage);
        vm.serializeUint("d", "startBlock", block.number);
        json = vm.serializeString("d", "oracles", oracleJson);
        vm.writeJson(json, string.concat("./deployments/", vm.envOr("OUT", vm.toString(block.chainid)), ".json"));
    }

    function _handOver(address vault, address next) internal {
        IVault(vault).setCurator(next);
        if (next != bot) IVault(vault).setIsAllocator(next, true);
        IVault(vault).setIsAllocator(owner, false);
        IVault(vault).transferOwnership(next);
    }

    function _vault(string memory name, string memory symbol, Listing[] memory l) internal returns (address vault) {
        vault = IVaultFactory(C.VAULT_FACTORY).createMetaMorpho(owner, 0, C.USDT0, name, symbol, bytes32(0));
        IVault(vault).setCurator(owner);
        IVault(vault).setIsAllocator(owner, true);
        IVault(vault).setIsAllocator(bot, true);
        Id[] memory queue = new Id[](l.length);
        for (uint256 i; i < l.length; ++i) {
            address oracle = IOracleFactory(C.ORACLE_FACTORY).createMorphoChainlinkOracleV2(
                address(0), 1, l[i].feed, address(0), l[i].decimals, address(0), 1, C.USDT_USD, address(0), 6, bytes32(0)
            );
            oracleJson = vm.serializeAddress("o", l[i].key, oracle);
            MarketParams memory mp = MarketParams(C.USDT0, l[i].token, oracle, C.IRM, l[i].lltv);
            queue[i] = mp.id();
            if (IMorpho(C.MORPHO).market(queue[i]).lastUpdate == 0) IMorpho(C.MORPHO).createMarket(mp);
            IVault(vault).submitCap(mp, l[i].cap);
            IVault(vault).acceptCap(mp);
            console2.log(l[i].key, oracle);
        }
        IVault(vault).setSupplyQueue(queue);
        IVault(vault).submitTimelock(1 days);
        console2.log(name, vault);
    }
}
