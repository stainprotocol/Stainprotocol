import { defineChain, type Address } from 'viem'
import { BRAND, BRAND_FULL, CHAIN_ID, DEPLOY, EXPLORER, IS_LIVE, LOAN, MARKETS as BASE, MULTICALL3, RPC_URL, TOKENS, VAULTS, ZERO, oracleOf, type TokenKey } from '../../shared/ink'

export { BRAND, BRAND_FULL, DEPLOY, EXPLORER, IS_LIVE, LOAN, TOKENS, VAULTS, ZERO }
export type { TokenKey }

export const inkChain = defineChain({
  id: CHAIN_ID,
  name: 'Ink',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
  blockExplorers: { default: { name: 'Ink Explorer', url: EXPLORER } },
  contracts: { multicall3: { address: MULTICALL3 } },
})

export type MarketConfig = {
  key: string
  collateral: TokenKey
  loan: TokenKey
  lltv: bigint
  oracleLabel: string
  oracle: Address
  blurb: string
}

const COPY: Record<string, { oracleLabel: string; blurb: string }> = {
  weth: { oracleLabel: 'Chainlink ETH/USD ÷ USDT/USD', blurb: 'Borrow USDT0 against ETH. Deposit native ETH and it is wrapped for you.' },
  kbtc: { oracleLabel: 'Chainlink BTC/USD ÷ USDT/USD', blurb: 'Borrow USDT0 against kBTC, Bitcoin wrapped by Kraken.' },
  khype: { oracleLabel: 'Chainlink HYPE/USD ÷ USDT/USD', blurb: 'Borrow USDT0 against kHYPE, HYPE wrapped by Kraken. Smaller cap, because the exit pool is thin.' },
  wspyx: { oracleLabel: 'Chainlink wSPYx/USD ÷ USDT/USD', blurb: 'Borrow USDT0 against the tokenized S&P 500. The price stops on weekends, so the market can open with a gap.' },
  wnvdax: { oracleLabel: 'Chainlink wNVDAx/USD ÷ USDT/USD', blurb: 'Borrow USDT0 against tokenized NVIDIA. The price stops on weekends, so the market can open with a gap.' },
  wqqqx: { oracleLabel: 'Chainlink wQQQx/USD ÷ USDT/USD', blurb: 'Borrow USDT0 against the tokenized Nasdaq 100. The price stops on weekends, so the market can open with a gap.' },
}

export const MARKETS: MarketConfig[] = BASE.map((m) => ({ key: m.key, collateral: m.collateral, loan: LOAN, lltv: m.lltv, oracle: oracleOf(m.key), ...COPY[m.key] }))

export const SOCIAL = { x: 'https://x.com/StainProtocol', github: '' }

/** Empty until the workers are deployed; everything that needs them stays hidden. */
export const API_URL: string = import.meta.env.VITE_API_URL ?? ''
export const BOT_URL: string = import.meta.env.VITE_BOT_URL ?? ''

export const STAIN_TOKEN: Address = '0x07c27fAD5CC6A6C1FA30eAa59E6eC3a60fa89578'
export const STAIN_BUY_URL = `https://www.hookit.fun/token/${STAIN_TOKEN}`
export const SHOW_STAIN_TOKEN = false
