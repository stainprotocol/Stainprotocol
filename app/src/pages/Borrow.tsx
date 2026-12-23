import { Link } from 'react-router-dom'
import { MarketTable } from '../components/MarketTable'
import { StatBar } from '../components/Stat'
import { fmtPct, fmtUsd } from '../lib/format'
import { useProtocol } from '../lib/protocol'

export function Borrow() {
  const { markets } = useProtocol()
  const size = markets.reduce((s, m) => s + Number(m.totalSupply) / 1e6, 0)
  const oi = markets.reduce((s, m) => s + Number(m.totalBorrow) / 1e6, 0)
  const live = markets.filter((m) => m.live)
  const low = live.length ? Math.min(...live.map((m) => m.borrowApy)) : 0
  const peak = live.length ? Math.max(...live.map((m) => m.utilization)) : 0
  return (
    <div className="wrap page">
      <div className="page-head">
        <div>
          <h1 className="serif">Borrow against what you hold</h1>
          <p className="lead">Post ETH, kBTC, kHYPE or tokenized stocks and draw USDT0. Every market is isolated, with parameters published onchain.</p>
        </div>
        <Link to="/risk" className="btn btn-ghost">Risks</Link>
      </div>
      <StatBar items={[['Market size', fmtUsd(size)], ['Open interest', fmtUsd(oi)], ['Lowest borrow APR', fmtPct(low)], ['Peak utilisation', fmtPct(peak, 1)]]} />
      <h2 className="serif h2">Markets</h2>
      <MarketTable mode="borrow" />
    </div>
  )
}
