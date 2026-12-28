import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { BRAND, BRAND_FULL, EXPLORER, IS_LIVE, inkChain } from '../config'
import { short } from '../lib/format'
import { useWallet } from '../lib/wallet'
import { useTvl } from '../lib/tvl'
import { fmtCompactUsd, fmtUsd } from '../lib/format'
import { Logo } from './Logo'

const NAV = [
  ['/earn', 'Earn'],
  ['/borrow', 'Borrow'],
  ['/portfolio', 'Portfolio'],
  ['/swap', 'Swap'],
  ['/stats', 'Stats'],
  ['/docs', 'Docs'],
  ['/faq', 'FAQ'],
] as const

export function Header() {
  const { address, chainId, openPicker, disconnect } = useWallet()
  const [menu, setMenu] = useState(false)
  const [acct, setAcct] = useState(false)
  const loc = useLocation()
  useEffect(() => { setMenu(false); setAcct(false) }, [loc.pathname])
  const isHome = loc.pathname === '/'
  const { tvl, ready } = useTvl()

  return (
    <>
      <div className="banner">
        <span className="banner-dot" />
        {IS_LIVE
          ? <span><b>{BRAND} is live on Ink.</b><span className="hide-sm"> Borrow USDT0 against crypto and tokenized stocks.</span></span>
          : <span><b>Preview.</b> Contracts are not deployed yet, so deposits and loans are off.</span>}
        {IS_LIVE && ready && <Link to="/stats" className="banner-tvl">TVL <b className="num">{tvl < 1e5 ? fmtUsd(tvl) : fmtCompactUsd(tvl)}</b></Link>}
      </div>
      <header className="header">
        <div className="wrap header-in">
          <Link to="/" aria-label={`${BRAND_FULL} home`}><Logo /></Link>
          <nav className="nav">
            {NAV.map(([to, label]) => (
              <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}>{label}</NavLink>
            ))}
          </nav>
          <div className="header-right">
            {isHome && !address ? (
              <Link to="/borrow" className="btn btn-dark">Launch app</Link>
            ) : address ? (
              <div className="acct">
                <button className="btn btn-ghost" onClick={() => setAcct(!acct)}>
                  <span className={`dot ${chainId === inkChain.id ? 'ok' : 'bad'}`} />
                  {short(address)}
                </button>
                {acct && (
                  <div className="acct-menu">
                    <div className="acct-row">{chainId === inkChain.id ? 'Ink' : 'Wrong network'}</div>
                    <Link to="/portfolio">Portfolio</Link>
                    <a href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer">View on Ink explorer</a>
                    <button onClick={disconnect}>Disconnect</button>
                  </div>
                )}
              </div>
            ) : (
              <button className="btn btn-dark" onClick={openPicker}>Connect wallet</button>
            )}
            <button className="burger" aria-label="Menu" onClick={() => setMenu(!menu)}>
              <span /><span /><span />
            </button>
          </div>
        </div>
        {menu && (
          <nav className="mnav">
            {NAV.map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}
          </nav>
        )}
      </header>
    </>
  )
}
