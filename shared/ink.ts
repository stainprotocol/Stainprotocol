import deployments from './deployments.json'

export type Addr = `0x${string}`

export const BRAND = 'Stain'
export const BRAND_FULL = 'Stain Protocol'

export const CHAIN_ID = 57073
export const RPC_URL = 'https://rpc-gel.inkonchain.com'
/** Accepts 10,000-block eth_getLogs ranges; RPC_URL stops at 1,000. */
export const LOGS_RPC_URL = 'https://rpc-qnd.inkonchain.com'
export const LOG_RANGE = 10_000n
export const EXPLORER = 'https://explorer.inkonchain.com'
export const MULTICALL3: Addr = '0xcA11bde05977b3631167028862bE2a173976CA11'
export const ZERO: Addr = '0x0000000000000000000000000000000000000000'

export const TOKENS = {
  USDT0: { symbol: 'USDT0', name: 'USDT0', address: '0x0200C29006150606B650577BBE7B6248F58470c1', decimals: 6, color: '#1BA27A', kind: 'Stable' },
  WETH: { symbol: 'WETH', name: 'Wrapped Ether', address: '0x4200000000000000000000000000000000000006', decimals: 18, color: '#627EEA', kind: 'Crypto' },
  kBTC: { symbol: 'kBTC', name: 'Kraken Wrapped Bitcoin', address: '0x73E0C0d45E048D25Fc26Fa3159b0aA04BfA4Db98', decimals: 8, color: '#F7931A', kind: 'Crypto' },
  kHYPE: { symbol: 'kHYPE', name: 'Kraken Wrapped HYPE', address: '0xAd09Cd20e513E4d8cB78036F77Ab9AfdE8555929', decimals: 18, color: '#0F3933', kind: 'Crypto' },
  wSPYx: { symbol: 'wSPYx', name: 'Wrapped SP500 xStock', address: '0xE7E553Cd128F0011777323A0b44a7b96EA1CB540', decimals: 18, color: '#B3202A', kind: 'Stocks' },
  wNVDAx: { symbol: 'wNVDAx', name: 'Wrapped NVIDIA xStock', address: '0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5', decimals: 18, color: '#76B900', kind: 'Stocks' },
  wQQQx: { symbol: 'wQQQx', name: 'Wrapped Nasdaq xStock', address: '0x4C1AE29c159838fC1b224636E28E086EB69101f7', decimals: 18, color: '#0092BC', kind: 'Stocks' },
  USDC: { symbol: 'USDC', name: 'USD Coin', address: '0x2D270e6886d130D724215A266106e6832161EAEd', decimals: 6, color: '#2775CA', kind: 'Stable' },
  USDG: { symbol: 'USDG', name: 'Global Dollar', address: '0xe343167631d89B6Ffc58B88d6b7fB0228795491D', decimals: 6, color: '#3A3A3A', kind: 'Stable' },
} as const satisfies Record<string, { symbol: string; name: string; address: Addr; decimals: number; color: string; kind: 'Stable' | 'Crypto' | 'Stocks' }>
export type TokenKey = keyof typeof TOKENS

export const LOAN: TokenKey = 'USDT0'

export const POOLS = {
  WETH_USDT0: '0x63469B9532E95C3a269D3070A31cf9f5c23204e7',
  KBTC_USDT0: '0xf3C750eA813eE9e71f801d68a668fcF9F980f5F4',
  USDC_USDT0: '0xa7b947ffE3b14E71bE2c60E316Ea315a24ccc73C',
  USDG_USDT0: '0x31826a86cD62c6FA12A0a8441eC4C8BCfeE8A453',
} as const satisfies Record<string, Addr>
const STOCK_HOOK: Addr = '0xe449E013004DB4a5681E9622ca10c5Ba0eA610cc'

export type Hop =
  | { v3: Addr }
  | { v4: { currency0: Addr; currency1: Addr; fee: number; tickSpacing: number; hooks: Addr } }
const stockHop = (currency0: Addr, currency1: Addr): Hop => ({ v4: { currency0, currency1, fee: 0x800000, tickSpacing: 1, hooks: STOCK_HOOK } })

type Deployments = {
  morpho: Addr | ''
  irm: Addr | ''
  vault: Addr | ''
  vaultStocks: Addr | ''
  liquidator: Addr | ''
  leverage: Addr | ''
  oracles: Record<string, Addr | ''>
  startBlock: number
  stainToken?: Addr | ''
  staking?: Addr | ''
}
export const DEPLOY = deployments as Deployments
export const IS_LIVE = Boolean(DEPLOY.morpho)

/** `exit` is the liquidation route from collateral to USDT0. */
export const MARKETS = [
  { key: 'weth', collateral: 'WETH', lltv: 770000000000000000n, exit: [{ v3: POOLS.WETH_USDT0 }] },
  { key: 'kbtc', collateral: 'kBTC', lltv: 770000000000000000n, exit: [{ v3: POOLS.KBTC_USDT0 }] },
  { key: 'khype', collateral: 'kHYPE', lltv: 625000000000000000n, exit: [{ v4: { currency0: TOKENS.USDC.address, currency1: TOKENS.kHYPE.address, fee: 2500, tickSpacing: 25, hooks: ZERO } }, { v3: POOLS.USDC_USDT0 }] },
  { key: 'wspyx', collateral: 'wSPYx', lltv: 625000000000000000n, exit: [stockHop(TOKENS.USDG.address, TOKENS.wSPYx.address), { v3: POOLS.USDG_USDT0 }] },
  { key: 'wnvdax', collateral: 'wNVDAx', lltv: 625000000000000000n, exit: [stockHop(TOKENS.wNVDAx.address, TOKENS.wSPYx.address), stockHop(TOKENS.USDG.address, TOKENS.wSPYx.address), { v3: POOLS.USDG_USDT0 }] },
  { key: 'wqqqx', collateral: 'wQQQx', lltv: 625000000000000000n, exit: [stockHop(TOKENS.wQQQx.address, TOKENS.USDG.address), { v3: POOLS.USDG_USDT0 }] },
] satisfies { key: string; collateral: TokenKey; lltv: bigint; exit: Hop[] }[]

export const oracleOf = (key: string): Addr => DEPLOY.oracles[key] || ZERO
export const VAULTS = [
  { key: 'core', address: DEPLOY.vault, label: 'Core USDT0', tag: 'Flagship', blurb: 'Lends against ETH, kBTC and a small kHYPE allocation.' },
  { key: 'stocks', address: DEPLOY.vaultStocks, label: 'Stocks USDT0', tag: 'Higher risk', blurb: 'Lends against tokenized S&P 500, Nasdaq 100 and NVIDIA. Small caps, weekend price gaps.' },
] as const
