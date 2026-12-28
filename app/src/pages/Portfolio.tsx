import { Link } from 'react-router-dom'
import { TokenIcon } from '../components/TokenIcon'
import { StatBar } from '../components/Stat'
import { API_URL, TOKENS, type TokenKey } from '../config'
import { fmtAmt, fmtPct, fmtUsd } from '../lib/format'
import { healthFactor, useProtocol } from '../lib/protocol'
import { useWallet } from '../lib/wallet'
import { TxHistory } from '../components/History'

export function Portfolio() {
  const { address, openPicker } = useWallet()
  const { markets, positions, balances, prices, vaults } = useProtocol()
  if (!address) {
    return (
      <div className="wrap page center">
        <h1 className="serif">Your portfolio</h1>
        <p className="lead">Connect a wallet to see your collateral, debt and supplied USDT0.</p>
        <button className="btn btn-dark" onClick={openPicker}>Connect wallet</button>
      </div>
    )
  }
  const rows = markets.map((m) => ({ m, p: positions[m.cfg.key] })).filter((r) => r.p && (r.p.collateral > 0n || r.p.borrowShares > 0n || r.p.supplyShares > 0n))
  const supplied = rows.reduce((s, r) => s + Number(r.p!.supplyAssets) / 1e6, 0) + vaults.reduce((s, v) => s + Number(v.assets) / 1e6, 0)
  const debt = rows.reduce((s, r) => s + Number(r.p!.borrowAssets) / 1e6, 0)
  const colUsd = rows.reduce((s, r) => s + (Number(r.p!.collateral) / 10 ** TOKENS[r.m.cfg.collateral].decimals) * r.m.collateralUsd, 0)
  const risky = rows.filter((r) => r.p!.borrowShares > 0n).map((r) => ({ m: r.m, hf: healthFactor(r.m, r.p!.collateral, r.p!.borrowAssets) })).filter((r) => r.hf < 1.15)
  const walletTokens = (['ETH', ...Object.keys(TOKENS)] as string[]).filter((k) => (balances[k] ?? 0n) > 0n)

  return (
    <div className="wrap page">
      <div className="page-head"><div><p className="eyebrow">Portfolio</p><h1 className="serif">Your positions</h1></div></div>
      {risky.map(({ m, hf }) => (
        <div key={m.cfg.key} className={`alert ${hf < 1.05 ? 'bad' : ''}`} style={{ marginBottom: 14 }}>
          <span><b>{m.cfg.collateral} / USDT0 health {hf.toFixed(2)}.</b> Below 1.00 the position can be liquidated. Repay debt or add collateral.</span>
          <Link to={`/market/${m.cfg.key}?tab=repay`} className="btn btn-dark btn-sm">Fix position</Link>
        </div>
      ))}
      <StatBar items={[['Collateral value', fmtUsd(colUsd)], ['Debt', fmtUsd(debt)], ['Supplied', fmtUsd(supplied)], ['Net worth', fmtUsd(colUsd + supplied - debt)]]} />

      <h2 className="serif h2">Borrow positions</h2>
      <div className="table">
        <div className="tr th"><span>Market</span><span className="r">Collateral</span><span className="r">Debt</span><span className="r hide-sm">Health</span><span className="r hide-sm">APR</span><span /></div>
        {rows.filter((r) => r.p!.collateral > 0n || r.p!.borrowShares > 0n).map(({ m, p }) => {
          const hf = healthFactor(m, p!.collateral, p!.borrowAssets)
          return (
            <Link key={m.cfg.key} to={`/market/${m.cfg.key}?tab=repay`} className="tr">
              <span className="mk"><TokenIcon t={m.cfg.collateral} /><b>{m.cfg.collateral} / USDT0</b></span>
              <span className="r num">{fmtAmt(p!.collateral, TOKENS[m.cfg.collateral].decimals)}</span>
              <span className="r num">{fmtAmt(p!.borrowAssets, 6, 2)}</span>
              <span className={`r num hide-sm ${hf < 1.1 ? 'bad' : hf < 1.5 ? 'warn' : 'good'}`}>{Number.isFinite(hf) ? hf.toFixed(2) : '∞'}</span>
              <span className="r num hide-sm">{fmtPct(m.borrowApy)}</span>
              <span className="r"><span className="btn btn-ghost btn-sm">Manage</span></span>
            </Link>
          )
        })}
        {!rows.some((r) => r.p!.collateral > 0n || r.p!.borrowShares > 0n) && <div className="empty muted">No borrow positions yet. <Link to="/borrow">Open one</Link></div>}
      </div>

      <h2 className="serif h2">Lending</h2>
      <div className="table">
        <div className="tr th"><span>Position</span><span className="r">Supplied</span><span className="r">APY</span><span /></div>
        {vaults.filter((v) => v.assets > 0n).map((vault) => (
          <Link key={vault.address} to="/earn" className="tr"><span className="mk"><TokenIcon t="USDT0" /><b>{vault.name}</b></span><span className="r num">{fmtAmt(vault.assets, 6, 2)} USDT0</span><span className="r num">{fmtPct(vault.apy)}</span><span className="r"><span className="btn btn-ghost btn-sm">Manage</span></span></Link>
        ))}
        {rows.filter((r) => r.p!.supplyShares > 0n).map(({ m, p }) => (
          <Link key={m.cfg.key} to={`/market/${m.cfg.key}?tab=unlend`} className="tr">
            <span className="mk"><TokenIcon t={m.cfg.collateral} /><b>{m.cfg.collateral} / USDT0</b></span>
            <span className="r num">{fmtAmt(p!.supplyAssets, 6, 2)} USDT0</span>
            <span className="r num">{fmtPct(m.supplyApy)}</span>
            <span className="r"><span className="btn btn-ghost btn-sm">Manage</span></span>
          </Link>
        ))}
        {!vaults.some((v) => v.assets > 0n) && !rows.some((r) => r.p!.supplyShares > 0n) && <div className="empty muted">Nothing supplied yet. <Link to="/earn">Start earning</Link></div>}
      </div>

      <h2 className="serif h2">Wallet</h2>
      <div className="table">
        <div className="tr th"><span>Asset</span><span className="r">Balance</span><span className="r">Value</span></div>
        {walletTokens.map((k) => {
          const t = k === 'ETH' ? { ...TOKENS.WETH, symbol: 'ETH' } : TOKENS[k as keyof typeof TOKENS]
          const usd = (k === 'ETH' ? prices.WETH?.usd : prices[k as keyof typeof TOKENS]?.usd) ?? 0
          return (
            <div key={k} className="tr">
              <span className="mk"><TokenIcon t={k as TokenKey} /><b>{t.symbol}</b></span>
              <span className="r num">{fmtAmt(balances[k], t.decimals)}</span>
              <span className="r num">{fmtUsd((Number(balances[k]) / 10 ** t.decimals) * usd)}</span>
            </div>
          )
        })}
        {walletTokens.length === 0 && <div className="empty muted">No supported tokens in this wallet. <Link to="/swap">Bridge to Ink</Link></div>}
      </div>
      {API_URL && <><h2 className="serif h2">History</h2><TxHistory address={address} /></>}
    </div>
  )
}
