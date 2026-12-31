import { Link } from 'react-router-dom'
import { CountUp, HeroStain, Ticker, Words } from '../components/Motion'
import { TokenIcon } from '../components/TokenIcon'
import { TokenBar } from '../components/TokenBar'
import { IS_LIVE, SHOW_STAIN_TOKEN, TOKENS } from '../config'
import { fmtCompactUsd, fmtPct, fmtPrice, fmtUsd } from '../lib/format'
import { useProtocol } from '../lib/protocol'
import { useTvl } from '../lib/tvl'
import { FaqList } from './Faq'

const ROADMAP = [
  ['Live', 'Core', ['Earn USDT0 in Core and Stocks vaults', 'Borrow USDT0 against ETH, kBTC, kHYPE, S&P 500, Nasdaq 100 and NVIDIA', 'Leverage router', 'Swap & bridge to Ink', 'Mobile wallet support', ...(SHOW_STAIN_TOKEN ? ['$STAIN token on Hookit'] : [])]],
  ['Next', 'Liquidity', ['Automated liquidation bot', 'Vault rebalancing across all 5 markets', 'Seed USDT0 liquidity', 'WalletConnect']],
  ['Soon', 'Staking', ['$STAIN staking goes live', 'USDT0 rewards for stakers from protocol revenue']],
  ['Later', 'Growth', ['Higher vault caps as liquidity grows', 'More collateral markets on Ink', 'Independent audit of the liquidator and leverage router']],
] as const

export function Home() {
  const { markets, prices, vaults } = useProtocol()
  const { tvl, supplied, borrowed, collateral, ready } = useTvl()
  const bestApy = Math.max(0, ...vaults.map((v) => v.apy), ...markets.map((m) => m.supplyApy))

  return (
    <>
      <section className="hero wrap">
        <div className="hero-copy">
          <h1 className="serif hero-title"><Words text="Borrow against crypto and stocks on Ink" /></h1>
          <p className="lead">Post ETH, kBTC, kHYPE, tokenized S&P 500, Nasdaq 100 or NVIDIA and draw USDT0. Lenders supply the USDT0 and earn the interest.</p>
          <div className="row gap mt">
            <Link to="/borrow" className="btn btn-dark">See markets</Link>
            <Link to="/earn" className="btn btn-ghost">Lend USDT0</Link>
          </div>
        </div>
        <HeroStain />
      </section>

      {SHOW_STAIN_TOKEN && <TokenBar />}

      <Ticker />

      {IS_LIVE && (
        <section className="wrap">
          <div className="tvl">
            <small className="muted">Total value locked</small>
            <div className="tvl-num num">{ready ? <CountUp value={tvl} format={(v) => (v < 1e5 ? fmtUsd(v) : fmtCompactUsd(v))} /> : '…'}</div>
            <div className="tvl-split muted small"><span>Supplied <b>{fmtCompactUsd(supplied)}</b></span><span>Collateral <b>{fmtCompactUsd(collateral)}</b></span><span>Borrowed <b>{fmtCompactUsd(borrowed)}</b></span></div>
          </div>
        </section>
      )}

      <section className="wrap grid2">
        <div className="card big">
          <h2 className="serif">Borrow USDT0</h2>
          <p className="muted">No maturity and no lockup. Repay any part of the loan whenever you want.</p>
          <div className="price-list">
            {markets.map((m) => (
              <Link key={m.cfg.key} to={`/market/${m.cfg.key}`} className="price-row">
                <span className="mk"><TokenIcon t={m.cfg.collateral} size={26} /><b>{TOKENS[m.cfg.collateral].symbol}</b></span>
                <span className="num">{fmtPrice(m.collateralUsd || prices[m.cfg.collateral]?.usd || 0)}</span>
                <span className="muted small">LLTV {fmtPct(Number(m.cfg.lltv) / 1e18, 1)}</span>
              </Link>
            ))}
          </div>
          <Link to="/borrow" className="btn btn-dark">Borrow</Link>
        </div>
        <div className="card big">
          <h2 className="serif">{bestApy >= 0.001 ? <>Earn up to {fmtPct(bestApy)} APY</> : 'Lend USDT0'}</h2>
          <p className="muted">Two vaults spread deposits across the markets. Pick the one whose collateral you are willing to lend against.</p>
          <div className="price-list">
            <Link to="/earn" className="price-row vault-line"><span><b>Core</b><small className="muted">ETH, kBTC and a small kHYPE allocation</small></span></Link>
            <Link to="/earn" className="price-row vault-line"><span><b>Stocks</b><small className="muted">wSPYx, wQQQx and wNVDAx, small caps, higher risk</small></span></Link>
          </div>
          <ul className="lend-facts">
            <li><b>Paid by borrowers</b><span className="muted small">Interest accrues every block</span></li>
            <li><b>No lockup</b><span className="muted small">Withdraw whatever is not lent out</span></li>
            <li><b>Capped markets</b><span className="muted small">Each collateral has its own limit</span></li>
          </ul>
          <Link to="/earn" className="btn btn-dark">Lend</Link>
        </div>
      </section>

      <section className="wrap steps">
        <h2 className="serif">How it stays contained</h2>
        <div className="grid3">
          <div className="card"><h3>One market per collateral</h3><p className="muted">A loss in the NVIDIA market is shared by its lenders only. ETH lenders do not pay for it.</p></div>
          <div className="card"><h3>Chainlink prices</h3><p className="muted">Every market reads a Chainlink feed on Ink through Morpho’s own oracle contract.</p></div>
          <div className="card"><h3>Open liquidations</h3><p className="muted">When a loan passes its limit, anyone can repay it and take the collateral plus a bonus.</p></div>
        </div>
      </section>

      <section className="wrap steps">
        <h2 className="serif">Roadmap</h2>
        <div className="roadmap">
          {ROADMAP.map(([tag, title, items], i) => (
            <div key={title} className={`card road${i === 0 ? ' done' : i === 1 ? ' next' : ''}`}>
              <span className="road-tag">{tag}</span>
              <h3>Phase {i + 1} · {title}</h3>
              <ul>{items.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          ))}
        </div>
      </section>

      <section className="wrap faq-home">
        <h2 className="serif">Questions</h2>
        <FaqList limit={5} />
        <Link to="/faq" className="btn btn-ghost">All questions</Link>
      </section>
    </>
  )
}
