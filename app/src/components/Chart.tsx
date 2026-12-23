import { useEffect, useMemo, useState } from 'react'
import { API_URL } from '../config'
import { fmtPct, fmtPrice } from '../lib/format'

type Pt = [number, number, number, number, number | null]
const SERIES = [['apy', 'APY'], ['util', 'Utilization'], ['price', 'Oracle price']] as const
const RANGES = [['1D', 86400], ['7D', 7 * 86400], ['30D', 30 * 86400]] as const

export function MarketChart({ market }: { market: string }) {
  const [pts, setPts] = useState<Pt[]>()
  const [s, setS] = useState<(typeof SERIES)[number][0]>('apy')
  const [r, setR] = useState<number>(7 * 86400)
  const [hover, setHover] = useState<number>()
  useEffect(() => {
    fetch(`${API_URL}/charts/${market}`).then((x) => x.json()).then((d) => setPts(d.points ?? [])).catch(() => setPts([]))
  }, [market])
  const rows = useMemo(() => {
    const now = Date.now() / 1000
    return (pts ?? []).filter((p) => p[0] >= now - r)
  }, [pts, r])
  const lines = rows.map((p) => s === 'apy' ? [p[1], p[2]] : s === 'util' ? [p[3]] : [p[4] ?? NaN])
  const all = lines.flat().filter((v) => Number.isFinite(v))
  const W = 640, H = 180, P = 6
  let lo = Math.min(...all), hi = Math.max(...all)
  if (!all.length) { lo = 0; hi = 1 }
  if (hi - lo < 1e-9) { hi += Math.abs(hi) * 0.05 || 0.01; lo -= Math.abs(lo) * 0.05 || 0 }
  const t0 = rows[0]?.[0] ?? 0, t1 = rows[rows.length - 1]?.[0] ?? 1
  const x = (t: number) => P + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * P)
  const y = (v: number) => H - P - ((v - lo) / (hi - lo)) * (H - 2 * P)
  const path = (k: number) => rows.map((p, i) => Number.isFinite(lines[i][k]) ? `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(lines[i][k]).toFixed(1)}` : '').join('')
  const fmt = (v: number) => (s === 'price' ? fmtPrice(v) : fmtPct(v, 2))
  const hi_ = hover !== undefined ? rows[hover] : rows[rows.length - 1]
  const hv = hover !== undefined ? lines[hover] : lines[lines.length - 1]

  return (
    <div className="panel">
      <div className="chart-head">
        <h3>History</h3>
        <div className="toggle-row">{RANGES.map(([l, v]) => <button key={l} className={`chip sm ${r === v ? 'on' : ''}`} onClick={() => setR(v)}>{l}</button>)}</div>
      </div>
      <div className="tabs">{SERIES.map(([k, l]) => <button key={k} className={s === k ? 'on' : ''} onClick={() => setS(k)}>{l}</button>)}</div>
      {rows.length < 2 ? (
        <p className="muted small chart-empty">{pts === undefined ? 'Loading…' : 'Recording started recently. The chart fills in as snapshots arrive every 10 minutes.'}</p>
      ) : (
        <>
          <div className="chart-legend small">
            {s === 'apy' ? <><span className="lg lg1">Supply {fmt(hv[0])}</span><span className="lg lg2">Borrow {fmt(hv[1])}</span></> : <span className="lg lg1">{fmt(hv[0])}</span>}
            <span className="muted">{hi_ && new Date(hi_[0] * 1000).toLocaleString()}</span>
          </div>
          <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none"
            onMouseLeave={() => setHover(undefined)}
            onMouseMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); const t = t0 + ((e.clientX - b.left) / b.width) * (t1 - t0); let bi = 0; rows.forEach((p, i) => { if (Math.abs(p[0] - t) < Math.abs(rows[bi][0] - t)) bi = i }); setHover(bi) }}>
            <defs><linearGradient id="cg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity=".25" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
            <path d={`${path(0)}L${x(t1)},${H}L${x(t0)},${H}Z`} fill="url(#cg)" />
            <path d={path(0)} className="cl1" />
            {s === 'apy' && <path d={path(1)} className="cl2" />}
            {hover !== undefined && <line x1={x(rows[hover][0])} x2={x(rows[hover][0])} y1={0} y2={H} className="cx" />}
          </svg>
          <div className="chart-axis small muted"><span>{fmt(lo)}</span><span>{fmt(hi)}</span></div>
        </>
      )}
    </div>
  )
}
