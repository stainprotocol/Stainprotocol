// SPDX-License-Identifier: GPL-2.0-or-later
pragma solidity 0.8.19;

/// @notice Official Morpho deployment, tokens and Chainlink feeds on Ink (chain 57073).
library InkConfig {
    address internal constant MORPHO = 0x857f3EefE8cbda3Bc49367C996cd664A880d3042;
    address internal constant IRM = 0x9515407b1512F53388ffE699524100e7270Ee57B;
    address internal constant VAULT_FACTORY = 0xd3f39505d0c48AFED3549D625982FdC38Ea9904b;
    address internal constant ORACLE_FACTORY = 0x3FFFE273ee348b9E1ef89533025C7f165B17B439;
    address internal constant POOL_MANAGER = 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32;

    address internal constant USDT0 = 0x0200C29006150606B650577BBE7B6248F58470c1;
    address internal constant USDC = 0x2D270e6886d130D724215A266106e6832161EAEd;
    address internal constant USDG = 0xe343167631d89B6Ffc58B88d6b7fB0228795491D;
    address internal constant WETH = 0x4200000000000000000000000000000000000006;
    address internal constant KBTC = 0x73E0C0d45E048D25Fc26Fa3159b0aA04BfA4Db98;
    address internal constant KHYPE = 0xAd09Cd20e513E4d8cB78036F77Ab9AfdE8555929;
    address internal constant WSPYX = 0xE7E553Cd128F0011777323A0b44a7b96EA1CB540;
    address internal constant WNVDAX = 0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5;
    address internal constant WQQQX = 0x4C1AE29c159838fC1b224636E28E086EB69101f7;

    address internal constant USDT_USD = 0x5aF168556BaA3Bd5c232261F7D7C662a2Ed0Db85;
    address internal constant ETH_USD = 0x963d5d3aD2Dfd3fe759d376fF62A0963176DBdF5;
    address internal constant BTC_USD = 0x671A7714C8366F7E8732A230bfEFB69B2ab6f016;
    address internal constant HYPE_USD = 0x2185F386Dfe04BB0EfCCC3FDF55854E835dBD4F8;
    address internal constant WSPYX_USD = 0x713e7F6f38779DC38a64B26862f2CfF1C10cADbf;
    address internal constant WNVDAX_USD = 0x2328B6602e93d07f69099a8b120846409B9D3047;
    address internal constant WQQQX_USD = 0x36E2BeFa7Ec599Bd30536c5F0f699818FDFE1Dd7;
}
