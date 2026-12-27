import { formatUnits } from 'viem'

export const fmtUsd = (n: number, dp = 2) =>
  '$' + (Number.isFinite(n) ? n : 0).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })

export const fmtCompactUsd = (n: number) =>
  n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : fmtUsd(n)

export const fmtPrice = (n: number) => {
  if (!n) return '—'
  if (n >= 1) return fmtUsd(n)
  const s = n.toPrecision(4)
  return '$' + Number(s).toString()
}

export const fmtPct = (n: number, dp = 2) => `${(n * 100).toFixed(dp)}%`

export const fmtAmt = (v: bigint, dec: number, dp = 4) => {
  const n = Number(formatUnits(v, dec))
  return n.toLocaleString('en-US', { maximumFractionDigits: n >= 1000 ? 2 : dp })
}

export const short = (a?: string) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '')

/** The most readable message from a thrown wallet or viem error. */
export function errText(e: unknown, fallback: string) {
  const x = e as { shortMessage?: string; details?: string; message?: string } | undefined
  return x?.shortMessage || x?.details || x?.message || fallback
}
