import { TOKENS, type TokenKey } from '../config'

export type PriceInfo = { usd: number; icon?: string; change24h?: number; liquidity?: number }
export type PriceMap = Partial<Record<TokenKey, PriceInfo>>

type Pair = {
  baseToken: { address: string }
  quoteToken: { address: string }
  priceUsd?: string
  priceNative?: string
  liquidity?: { usd?: number }
  priceChange?: { h24?: number }
  info?: { imageUrl?: string }
}

export async function fetchPrices(): Promise<PriceMap> {
  const keys = Object.keys(TOKENS) as TokenKey[]
  const addrs = keys.map((k) => TOKENS[k].address).join(',')
  const res = await fetch(`https://api.dexscreener.com/tokens/v1/ink/${addrs}`)
  if (!res.ok) throw new Error('price feed unavailable')
  const pairs = (await res.json()) as Pair[]
  const out: PriceMap = {}
  for (const k of keys) {
    const a = TOKENS[k].address.toLowerCase()
    let best: { usd: number; liq: number; change?: number; icon?: string } | null = null
    let icon: string | undefined
    for (const p of pairs) {
      const liq = p.liquidity?.usd ?? 0
      const pu = Number(p.priceUsd)
      const pn = Number(p.priceNative)
      let usd = 0
      let change: number | undefined
      if (p.baseToken.address.toLowerCase() === a) {
        usd = pu
        change = p.priceChange?.h24
        icon = icon ?? p.info?.imageUrl
      } else if (p.quoteToken.address.toLowerCase() === a && pn > 0) {
        usd = pu / pn
      } else continue
      if (usd > 0 && (!best || liq > best.liq)) best = { usd, liq, change }
    }
    if (best) out[k] = { usd: best.usd, liquidity: best.liq, change24h: best.change, icon }
  }
  if (out.USDT0) out.USDT0.usd = 1
  return out
}
