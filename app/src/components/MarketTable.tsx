import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { TOKENS } from '../config'
import { fmtPct, fmtPrice } from '../lib/format'
import { useProtocol } from '../lib/protocol'
import { TokenIcon } from './TokenIcon'

const FILTERS = ['All', 'Crypto', 'Stocks'] as const

export function MarketTable({ mode }: { mode: 'borrow' | 'earn' }) {
  const { markets } = useProtocol()
  const [f, setF] = useState<(typeof FILTERS)[number]>('All')
  const [q, setQ] = useState('')
  const rows = useMemo(() => markets.filter((m) => {
    const t = TOKENS[m.cfg.collateral]
    if (f !== 'All' && t.kind !== f) return false
    if (q && !`${t.symbol} ${t.name}`.toLowerCase().includes(q.toLowerCase())) return false
    return true
  }), [markets, f, q])

  return (
    <div>
      <div className="filters">
        <div className="chips">
          {FILTERS.map((x) => <button key={x} className={`chip ${f === x ? 'on' : ''}`} onClick={() => setF(x)}>{x === 'All' ? 'All markets' : x}</button>)}
        </div>
        <input className="search" placeholder="Search collateral…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="table">
        <div className="tr th">
          <span>{mode === 'earn' ? 'Market' : 'Collateral'}</span>
          <span className="r">{mode === 'earn' ? 'Supply APY' : 'Borrow APR'}</span>
          <span className="r hide-sm">Price</span>
          <span className="r hide-sm">Liq. LTV</span>
          <span className="hide-sm">Utilization</span>
          <span />
        </div>
        {rows.map((m) => (
          <Link key={m.cfg.key} to={`/market/${m.cfg.key}${mode === 'earn' ? '?tab=lend' : ''}`} className="tr">
            <span className="mk">
              <TokenIcon t={m.cfg.collateral} />
              <span>
                <b>{m.cfg.collateral} / {m.cfg.loan}</b>
                <small className="muted">{m.cfg.oracleLabel}</small>
              </span>
            </span>
            <span className="r num">{m.live ? fmtPct(mode === 'earn' ? m.supplyApy : m.borrowApy) : <span className="muted">Soon</span>}</span>
            <span className="r num hide-sm">{fmtPrice(m.collateralUsd)}</span>
            <span className="r num hide-sm">{fmtPct(Number(m.cfg.lltv) / 1e18, 1)}</span>
            <span className="util hide-sm">
              <span className="bar"><span style={{ width: `${Math.min(100, m.utilization * 100)}%` }} /></span>
              <small className="muted">{fmtPct(m.utilization, 0)}</small>
            </span>
            <span className="r"><span className="btn btn-dark btn-sm">{mode === 'earn' ? 'Supply' : 'Borrow'}</span></span>
          </Link>
        ))}
        {rows.length === 0 && <div className="empty muted">No markets match.</div>}
      </div>
    </div>
  )
}
