import { useState } from 'react'
import { TOKENS, type TokenKey } from '../config'
import { useProtocol } from '../lib/protocol'

const LOCAL: Record<string, string> = {
  USDT0: '/tokens/usdt0.png',
  USDC: '/tokens/usdc.svg',
  USDG: '/tokens/usdg.png',
  WETH: '/tokens/eth.png',
  ETH: '/tokens/eth.png',
  kBTC: '/tokens/kbtc.png',
  kHYPE: '/tokens/khype.png',
  wSPYx: '/tokens/wspyx.png',
  wNVDAx: '/tokens/wnvdax.png',
  wQQQx: '/tokens/wqqqx.png',
  HYPE: '/tokens/hype.svg',
  SOL: '/tokens/sol.png',
  AVAX: '/tokens/avax.png',
  APE: '/tokens/ape.png',
  XPL: '/tokens/xpl.png',
  BNB: '/tokens/bnb.png',
}

export function TokenIcon({ t, size = 28 }: { t: TokenKey | 'ETH'; size?: number }) {
  const { prices } = useProtocol()
  const [err, setErr] = useState(false)
  const src = LOCAL[t] ?? (t !== 'ETH' ? prices[t]?.icon : undefined)
  const tok = t === 'ETH' ? TOKENS.WETH : TOKENS[t]
  if (src && !err) return <img className="tok" src={src} width={size} height={size} alt={t} onError={() => setErr(true)} />
  return (
    <span className="tok tok-fallback" style={{ width: size, height: size, background: tok?.color ?? '#7A8582', fontSize: size * 0.38 }}>
      {t.replace(/^[wk]/, '').slice(0, 2)}
    </span>
  )
}

export function Pair({ a, b, size = 28 }: { a: TokenKey; b: TokenKey; size?: number }) {
  return (
    <span className="pair">
      <TokenIcon t={a} size={size} />
      <span style={{ marginLeft: -size * 0.3 }}><TokenIcon t={b} size={size * 0.62} /></span>
    </span>
  )
}
