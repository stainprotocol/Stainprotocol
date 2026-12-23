import { useEffect, useState } from 'react'
import { StatBar } from '../components/Stat'
import { API_URL, BOT_URL, BRAND, TOKENS } from '../config'
import { explorerTx } from '../lib/chain'
import { fmtCompactUsd, short } from '../lib/format'
import { TokenIcon } from '../components/TokenIcon'
import { fmtPct, fmtUsd } from '../lib/format'
import { useProtocol } from '../lib/protocol'
import { useTvl } from '../lib/tvl'

export function Stats() {
  const { markets, vaults } = useProtocol()
  const [bot, setBot] = useState<{ lastRun?: string; borrowers: number; liquidator: string }>()
  const [liqs, setLiqs] = useState<{ market: string; borrower: string; repaid: number; tx: string }[]>()
  useEffect(() => {
    if (BOT_URL) fetch(BOT_URL).then((r) => r.json()).then(setBot).catch(() => {})
    if (API_URL) fetch(`${API_URL}/liquidations`).then((r) => r.json()).then((j) => setLiqs(j.liquidations)).catch(() => setLiqs([]))
  }, [])
  const { collUsd, collateral: totalColl } = useTvl()
  const mix = Object.entries(markets.reduce<Record<string, number>>((a, m) => { const k = TOKENS[m.cfg.collateral].kind; a[k] = (a[k] ?? 0) + collUsd(m.cfg.key); return a }, {}))
  const botAge = bot?.lastRun ? Math.round((Date.now() - Date.parse(bot.lastRun)) / 60000) : undefined
  const sup = markets.reduce((s, m) => s + Number(m.totalSupply) / 1e6, 0)
  const bor = markets.reduce((s, m) => s + Number(m.totalBorrow) / 1e6, 0)
  return (
    <div className="wrap page">
      <div className="page-head"><div><p className="eyebrow">Stats</p><h1 className="serif">Protocol at a glance</h1><p className="lead">Read live from Morpho Blue on Ink every 20 seconds.</p></div></div>
      <StatBar items={[['Total value locked', fmtUsd(sup + totalColl - bor)], ['Total supplied', fmtUsd(sup)], ['Total borrowed', fmtUsd(bor)], ['Collateral posted', fmtUsd(totalColl)]]} />
      <div className="grid2 mt">
        <div className="card">
          <h3>Utilization</h3>
          <p className="muted small">Share of supplied USDT0 currently borrowed. The rest is instantly withdrawable. Vault deposits: {fmtUsd(vaults.reduce((s, v) => s + Number(v.totalAssets) / 1e6, 0))}.</p>
          {[['All markets', sup > 0 ? bor / sup : 0] as const, ...markets.map((m) => [`${m.cfg.collateral} / USDT0`, m.utilization] as const)].map(([k, u]) => (
            <div key={k} className="ubar"><span className={k === 'All markets' ? '' : 'muted'}>{k}</span><span className="bar"><span style={{ width: `${Math.min(100, u * 100)}%` }} /></span><span className="r num">{fmtPct(u, 1)}</span></div>
          ))}
        </div>
        <div className="card">
          <h3>Collateral mix</h3>
          <p className="muted small">Collateral held by Morpho Blue, valued at oracle prices.</p>
          {mix.map(([k, v]) => (
            <div key={k} className="ubar"><span className="muted">{k}</span><span className="bar"><span style={{ width: `${totalColl > 0 ? (v / totalColl) * 100 : 0}%` }} /></span><span className="r num">{fmtCompactUsd(v)}</span></div>
          ))}
        </div>
      </div>
      <div className="table mt">
        <div className="tr th"><span>Market</span><span className="r">Supplied</span><span className="r">Borrowed</span><span className="r hide-sm">Utilization</span><span className="r hide-sm">Borrow APR</span><span className="r hide-sm">Supply APY</span></div>
        {markets.map((m) => (
          <div key={m.cfg.key} className="tr">
            <span className="mk"><TokenIcon t={m.cfg.collateral} /><b>{m.cfg.collateral} / USDT0</b></span>
            <span className="r num">{fmtUsd(Number(m.totalSupply) / 1e6)}</span>
            <span className="r num">{fmtUsd(Number(m.totalBorrow) / 1e6)}</span>
            <span className="r num hide-sm">{fmtPct(m.utilization, 1)}</span>
            <span className="r num hide-sm">{fmtPct(m.borrowApy)}</span>
            <span className="r num hide-sm">{fmtPct(m.supplyApy)}</span>
          </div>
        ))}
      </div>

      {API_URL && <>
      <h2 className="serif h2">Liquidations</h2>
      <p className="muted small">
        <span className={`dot ${botAge !== undefined && botAge < 20 ? 'ok' : 'bad'}`} /> {BRAND} liquidation bot{' '}
        {botAge !== undefined ? `checked ${bot!.borrowers} open borrow position${bot!.borrowers === 1 ? '' : 's'} ${botAge < 1 ? 'just now' : `${botAge} min ago`}` : 'status unavailable'}.
        Anyone can liquidate an unhealthy position on Morpho Blue.
      </p>
      <div className="table">
        <div className="tr th"><span>Market</span><span className="hide-sm">Borrower</span><span className="r">Repaid</span><span className="r">Tx</span></div>
        {liqs?.map((l) => (
          <div key={l.tx + l.borrower} className="tr">
            <span><b>{l.market} / USDT0</b></span>
            <span className="mono hide-sm">{short(l.borrower)}</span>
            <span className="r num">{fmtUsd(l.repaid)}</span>
            <span className="r"><a className="link" href={explorerTx(l.tx)} target="_blank" rel="noreferrer">View</a></span>
          </div>
        ))}
        {liqs && !liqs.length && <div className="empty muted">No liquidations yet.</div>}
        {!liqs && <div className="empty muted">Loading…</div>}
      </div>
      </>}
    </div>
  )
}
