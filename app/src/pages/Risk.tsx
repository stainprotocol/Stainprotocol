import { Link } from 'react-router-dom'
import { BRAND, MARKETS } from '../config'
import { fmtPct } from '../lib/format'

const lif = (lltv: number) => Math.min(1.15, 1 / (1 - 0.3 * (1 - lltv))) - 1

const RISKS: [string, string, string][] = [
  ['Liquidation', 'CORE', 'If your collateral falls until your debt crosses the liquidation LTV, anyone can repay your loan and take collateral worth that amount plus a fixed bonus. Portfolio shows your health factor and warns you below 1.15.'],
  ['Weekend gaps in stocks', 'HIGH', 'The wSPYx, wQQQx and wNVDAx feeds update around the clock on weekdays and stop on weekends. The market keeps using Friday’s price until trading resumes. If a stock opens far lower, loans can be underwater before anyone can liquidate them, and stock lenders carry that loss.'],
  ['Old prices', 'HIGH', 'Morpho’s Chainlink oracle does not check how old a price is. If a feed stops, borrowing and liquidation continue at the last value until it recovers.'],
  ['Thin exits', 'HIGH', 'Liquidators must sell seized collateral on Ink. The kHYPE and stock pools are small, so their vault caps are small too. In a fast fall the pools can empty, and liquidation stalls.'],
  ['Issuer control', 'DISCLOSED', 'xStocks, kBTC, kHYPE and USDT0 are issued by companies that can pause or block a token. That would freeze withdrawals or liquidations in the affected market.'],
  ['Smart contracts', 'DISCLOSED', `Lending runs on the official Morpho Blue and MetaMorpho contracts, which are audited. ${BRAND}’s liquidator and leverage router are new code and have not been audited.`],
  ['Liquidity', 'MEDIUM', 'Lenders can only withdraw USDT0 that is not borrowed. At high utilization the rate climbs so that borrowers repay, but withdrawals can wait until they do.'],
  ['Bad debt', 'CONTAINED', 'If collateral is worth less than the debt at liquidation, lenders in that one market share the shortfall. A vault depositor is exposed to every market the vault lends to.'],
  ['Vault admin', 'DISCLOSED', 'The vault owner can lower caps at once and raise them after a one-day delay. The liquidation bot can move vault liquidity between approved markets. Neither can withdraw deposits.'],
]

export function Risk() {
  return (
    <div className="wrap page">
      <div className="page-head"><div><h1 className="serif">The risks, stated plainly</h1><p className="lead">Lending crypto assets carries risk, including loss of principal. Here is what can go wrong and what limits it. Nothing here is investment advice.</p></div></div>
      <div className="risk-list">
        {RISKS.map(([t, tag, d]) => (
          <div key={t} className="card"><div className="risk-head"><h3>{t}</h3><span className="chip on">{tag}</span></div><p className="muted">{d}</p></div>
        ))}
      </div>
      <h2 className="serif h2">Parameters per market</h2>
      <div className="table">
        <div className="tr th"><span>Market</span><span className="r">LLTV</span><span className="r">Liquidation bonus</span><span className="hide-sm">Oracle</span></div>
        {MARKETS.map((m) => {
          const l = Number(m.lltv) / 1e18
          return (
            <Link key={m.key} to={`/market/${m.key}`} className="tr">
              <span><b>{m.collateral} / {m.loan}</b></span>
              <span className="r num">{fmtPct(l, 1)}</span>
              <span className="r num">{fmtPct(lif(l), 1)}</span>
              <span className="hide-sm small muted">{m.oracleLabel}</span>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
