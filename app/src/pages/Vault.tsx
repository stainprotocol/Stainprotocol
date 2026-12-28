import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { StatBar } from '../components/Stat'
import { TokenIcon } from '../components/TokenIcon'
import { API_URL, BRAND, VAULTS, type TokenKey } from '../config'
import { explorerAddr } from '../lib/chain'
import { fmtPct, fmtUsd } from '../lib/format'

type Info = {
  address: string; name: string; totalAssetsUsd: number; apy: number; fee: number; owner: string; curator: string; timelockSec: number; idleUsd: number
  allocation: { market: string; assets: number; cap: number; supplyApy: number; utilization: number }[]
  depositorCount: number; depositors: { address: string; assets: number }[]
  history: { points: [number, number, number][] }
}
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

function Spark({ pts, k, fmt }: { pts: [number, number, number][]; k: 1 | 2; fmt: (v: number) => string }) {
  if (pts.length < 2) return <p className="muted small chart-empty">Recording started recently. The chart fills in as snapshots arrive every 10 minutes.</p>
  const W = 640, H = 160, P = 6
  const vs = pts.map((p) => p[k])
  let lo = Math.min(...vs), hi = Math.max(...vs)
  if (hi - lo < 1e-9) { hi += Math.abs(hi) * 0.05 || 0.01; lo -= Math.abs(lo) * 0.05 }
  const t0 = pts[0][0], t1 = pts[pts.length - 1][0]
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${(P + ((p[0] - t0) / Math.max(1, t1 - t0)) * (W - 2 * P)).toFixed(1)},${(H - P - ((p[k] - lo) / (hi - lo)) * (H - 2 * P)).toFixed(1)}`).join('')
  return (
    <>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <defs><linearGradient id={`vg${k}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity=".25" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient></defs>
        <path d={`${d}L${W - P},${H}L${P},${H}Z`} fill={`url(#vg${k})`} />
        <path d={d} className="cl1" />
      </svg>
      <div className="chart-axis small muted"><span>{fmt(lo)}</span><span>{fmt(hi)}</span></div>
    </>
  )
}

export function Vault() {
  const { address = '' } = useParams()
  const meta = VAULTS.find((v) => v.address && v.address.toLowerCase() === address.toLowerCase())
  const [info, setInfo] = useState<Info | null>()
  const [series, setSeries] = useState<1 | 2>(1)
  useEffect(() => {
    fetch(`${API_URL}/vaults/${address}`).then((r) => (r.ok ? r.json() : null)).then(setInfo).catch(() => setInfo(null))
  }, [address])
  if (!meta || info === null) return <div className="wrap page center"><h1 className="serif">Vault not found</h1><p className="muted">This vault isn't curated by {BRAND}.</p><Link to="/earn" className="btn btn-dark">See all vaults</Link></div>
  const alloc = [...(info?.allocation ?? [])].sort((a, b) => b.assets - a.assets)
  return (
    <div className="wrap page">
      <div className="page-head">
        <div>
          <p className="eyebrow"><Link to="/earn">Earn</Link> / Vault</p>
          <h1 className="serif"><TokenIcon t="USDT0" size={34} /> {info?.name ?? 'Loading…'} <em className="tag">{meta.tag}</em></h1>
          <p className="lead">{meta.blurb}</p>
        </div>
      </div>
      <StatBar items={[['Total deposits', info ? fmtUsd(info.totalAssetsUsd) : '—'], ['APY', info ? fmtPct(info.apy) : '—'], ['Depositors', info ? String(info.depositorCount) : '—'], ['Performance fee', info ? fmtPct(info.fee, 0) : '—']]} />

      <div className="panel">
        <div className="chart-head">
          <h3>History</h3>
          <div className="toggle-row">
            <button className={`chip sm ${series === 1 ? 'on' : ''}`} onClick={() => setSeries(1)}>APY</button>
            <button className={`chip sm ${series === 2 ? 'on' : ''}`} onClick={() => setSeries(2)}>Deposits</button>
          </div>
        </div>
        {info ? <Spark pts={info.history.points} k={series} fmt={series === 1 ? (v) => fmtPct(v, 2) : (v) => fmtUsd(v)} /> : <p className="muted small chart-empty">Loading…</p>}
      </div>

      <h2 className="serif h2">Allocation</h2>
      <div className="table alloc">
        <div className="tr th"><span>Market</span><span className="r">Allocated</span><span className="r hide-sm">Cap</span><span className="r">Supply APY</span><span className="r hide-sm">Utilization</span></div>
        {alloc.map((a) => {
          const share = info!.totalAssetsUsd > 0 ? a.assets / info!.totalAssetsUsd : 0
          const key = a.market.split('/')[0]
          return (
            <Link key={a.market} className="tr" to={`/market/${key.toLowerCase()}`}>
              <span className="mk"><TokenIcon t={key as TokenKey} /><span><b>{a.market}</b><span className="bar"><i style={{ width: `${(share * 100).toFixed(1)}%` }} /></span></span></span>
              <span className="r num">{fmtUsd(a.assets)}<small className="muted"> {fmtPct(share, 1)}</small></span>
              <span className="r num hide-sm">{fmtUsd(a.cap)}</span>
              <span className="r num">{fmtPct(a.supplyApy)}</span>
              <span className="r num hide-sm">{fmtPct(a.utilization, 1)}</span>
            </Link>
          )
        })}
        {info && info.idleUsd > 0.01 && <div className="tr"><span className="mk"><b>Idle</b></span><span className="r num">{fmtUsd(info.idleUsd)}</span><span /><span /><span /></div>}
        {!info && <div className="tr"><span className="muted small">Loading…</span></div>}
      </div>

      <div className="grid2">
        <div>
          <h2 className="serif h2">Depositors</h2>
          <div className="table deps">
            <div className="tr th"><span>#</span><span>Wallet</span><span className="r">Deposit</span></div>
            {info?.depositors.map((d, i) => (
              <a key={d.address} className="tr" href={explorerAddr(d.address)} target="_blank" rel="noreferrer"><span className="muted">{i + 1}</span><span className="mono">{short(d.address)}</span><span className="r num">{fmtUsd(d.assets)}</span></a>
            ))}
            {info && !info.depositors.length && <div className="tr"><span className="muted small">No deposits yet.</span></div>}
          </div>
        </div>
        <div>
          <h2 className="serif h2">Vault details</h2>
          <div className="panel">
            <dl className="kv">
              <div><dt>Vault contract</dt><dd><a href={explorerAddr(meta.address)} target="_blank" rel="noreferrer">{short(meta.address)}</a></dd></div>
              {info && <div><dt>Owner</dt><dd><a href={explorerAddr(info.owner)} target="_blank" rel="noreferrer">{short(info.owner)}</a></dd></div>}
              {info && <div><dt>Curator</dt><dd><a href={explorerAddr(info.curator)} target="_blank" rel="noreferrer">{short(info.curator)}</a></dd></div>}
              {info && <div><dt>Timelock</dt><dd>{info.timelockSec / 3600} hours</dd></div>}
              <div><dt>Standard</dt><dd>MetaMorpho (ERC-4626)</dd></div>
            </dl>
          </div>
        </div>
      </div>
    </div>
  )
}
