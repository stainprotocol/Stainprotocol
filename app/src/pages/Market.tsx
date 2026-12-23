import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ActionPanel, type Tab } from '../components/ActionPanel'
import { MarketChart } from '../components/Chart'
import { LEVERAGE_MARKETS, LeveragePanel } from '../components/LeveragePanel'
import { TokenIcon } from '../components/TokenIcon'
import { API_URL, BRAND, DEPLOY, TOKENS } from '../config'
import { explorerAddr } from '../lib/chain'
import { fmtPct, fmtPrice, fmtUsd, short } from '../lib/format'
import { useProtocol } from '../lib/protocol'

export function Market() {
  const { key } = useParams()
  const [sp] = useSearchParams()
  const { markets, prices } = useProtocol()
  const k = key?.toLowerCase()
  const m = markets.find((x) => x.cfg.key === k || x.cfg.collateral.toLowerCase() === k)
  if (!m) return <div className="wrap page center">{markets.length ? <><h1 className="serif">Market not found</h1><p className="muted">This market doesn't exist on {BRAND}.</p><Link to="/borrow" className="btn btn-dark">See all markets</Link></> : <p className="muted">Loading market…</p>}</div>
  const col = TOKENS[m.cfg.collateral]
  const pi = prices[m.cfg.collateral]
  const tab = (sp.get('tab') as Tab) || 'borrow'

  return (
    <div className="wrap page">
      <Link to="/borrow" className="muted small back">← All markets</Link>
      <div className="market-head">
        <TokenIcon t={m.cfg.collateral} size={48} />
        <div>
          <h1 className="serif">{col.symbol} / {m.cfg.loan}</h1>
          <p className="muted">{m.cfg.blurb}</p>
        </div>
      </div>
      <div className="market-grid">
        <div>
          <div className="statbar">
            <div><small className="muted">Borrow APR</small><b className="num">{m.live ? fmtPct(m.borrowApy) : 'Soon'}</b></div>
            <div><small className="muted">Supply APY</small><b className="num">{m.live ? fmtPct(m.supplyApy) : 'Soon'}</b></div>
            <div><small className="muted">Total supplied</small><b className="num">{fmtUsd(Number(m.totalSupply) / 1e6)}</b></div>
            <div><small className="muted">Total borrowed</small><b className="num">{fmtUsd(Number(m.totalBorrow) / 1e6)}</b></div>
          </div>
          {API_URL && <MarketChart market={m.cfg.collateral} />}
          <div className="panel">
            <h3>Market parameters</h3>
            <dl className="kv">
              <div><dt>Collateral</dt><dd>{col.name} ({col.symbol})</dd></div>
              <div><dt>Loan asset</dt><dd>USDT0</dd></div>
              <div><dt>Price</dt><dd>{fmtPrice(m.collateralUsd || pi?.usd || 0)}{pi?.change24h !== undefined && <span className={pi.change24h >= 0 ? 'good' : 'bad'}> {pi.change24h >= 0 ? '+' : ''}{pi.change24h.toFixed(2)}%</span>}</dd></div>
              <div><dt>Liquidation LTV</dt><dd>{fmtPct(Number(m.cfg.lltv) / 1e18, 1)}</dd></div>
              <div><dt>Liquidation bonus</dt><dd>{fmtPct(Math.min(0.15, 1 / (0.3 * (Number(m.cfg.lltv) / 1e18) + 0.7) - 1), 2)}</dd></div>
              <div><dt>Utilization</dt><dd>{fmtPct(m.utilization, 1)}</dd></div>
              <div><dt>Oracle</dt><dd>{m.cfg.oracleLabel}</dd></div>
              <div><dt>Oracle address</dt><dd>{DEPLOY.oracles[m.cfg.key] ? <a href={explorerAddr(m.cfg.oracle)} target="_blank" rel="noreferrer">{short(m.cfg.oracle)}</a> : '—'}</dd></div>
              <div><dt>Collateral token</dt><dd><a href={explorerAddr(col.address)} target="_blank" rel="noreferrer">{short(col.address)}</a></dd></div>
              <div><dt>Market ID</dt><dd className="mono">{short(m.id)}</dd></div>
            </dl>
          </div>
          <div className="panel">
            <h3>Risk</h3>
            <p className="muted small">If the value of your {col.symbol} falls until your debt reaches {fmtPct(Number(m.cfg.lltv) / 1e18, 1)} of it, anyone can liquidate your position: they repay part of your debt and receive your collateral plus the liquidation bonus. Keep your health factor well above 1. Rates move with utilization; when a market is fully borrowed, lenders may need to wait for repayments to withdraw.</p>
          </div>
        </div>
        <div className="side-stack">
          <ActionPanel m={m} initial={tab} />
          {LEVERAGE_MARKETS.includes(m.cfg.collateral) && <LeveragePanel m={m} />}
        </div>
      </div>
    </div>
  )
}
