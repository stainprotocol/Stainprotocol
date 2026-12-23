import { Link } from 'react-router-dom'
import { BRAND_FULL, EXPLORER, SOCIAL } from '../config'
import { GitHubIcon, Logo, MorphoBadge, XIcon } from './Logo'
import { InkEdge } from './Motion'

export function Footer() {
  return (
    <footer className="footer">
      <InkEdge />
      <div className="wrap footer-in">
        <div>
          <Logo />
          <p className="muted small">{BRAND_FULL} is a non-custodial lending market on Ink.</p>
          <MorphoBadge />
          {SOCIAL.x && <a className="xlink" href={SOCIAL.x} target="_blank" rel="noreferrer" aria-label="X"><XIcon /></a>}
          {SOCIAL.github && <a className="xlink" href={SOCIAL.github} target="_blank" rel="noreferrer" aria-label="GitHub"><GitHubIcon /></a>}
        </div>
        <div className="footer-cols">
          <div><h4>App</h4><Link to="/earn">Earn</Link><Link to="/borrow">Borrow</Link><Link to="/portfolio">Portfolio</Link><Link to="/stats">Stats</Link></div>
          <div><h4>Learn</h4><Link to="/docs">Docs</Link><Link to="/risk">Risk</Link><Link to="/faq">FAQ</Link></div>
          <div><h4>Network</h4><a href={EXPLORER} target="_blank" rel="noreferrer">Ink explorer</a><Link to="/swap">Swap & bridge</Link></div>
        </div>
      </div>
    </footer>
  )
}
