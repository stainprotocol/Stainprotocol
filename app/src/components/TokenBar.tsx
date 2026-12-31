import { useState } from 'react'
import { STAIN_BUY_URL, STAIN_TOKEN } from '../config'
import { explorerAddr } from '../lib/chain'

export function TokenBar() {
  const [label, setLabel] = useState('Copy address')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(STAIN_TOKEN)
      setLabel('Copied')
    } catch {
      setLabel('Copy failed')
    }
    setTimeout(() => setLabel('Copy address'), 1800)
  }

  return (
    <section className="wrap" aria-label="STAIN token">
      <div className="card token-bar">
        <div className="token-id">
          <img src="/logo.png" width={44} height={44} alt="" />
          <div>
            <b>$STAIN is live on Ink</b>
            <a className="mono token-ca" href={explorerAddr(STAIN_TOKEN)} target="_blank" rel="noreferrer">{STAIN_TOKEN}</a>
          </div>
        </div>
        <div className="token-actions">
          <button className="btn btn-ghost" onClick={copy}>{label}</button>
          <a className="btn btn-dark" href={STAIN_BUY_URL} target="_blank" rel="noreferrer">Buy on Hookit</a>
        </div>
      </div>
    </section>
  )
}
