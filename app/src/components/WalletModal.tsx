import { useState } from 'react'
import { BRAND } from '../config'
import { WALLETCONNECT, useWallet, type WalletInfo } from '../lib/wallet'

const INSTALL = [
  ['Rabby', 'https://rabby.io/', '/wallets/rabby.png'],
  ['MetaMask', 'https://metamask.io/download/', '/wallets/metamask.png'],
  ['OKX Wallet', 'https://www.okx.com/web3', '/wallets/okx.png'],
]
const Icon = ({ src }: { src: string }) => <img src={src} width={28} height={28} alt="" style={{ borderRadius: 8 }} />

export function WalletModal() {
  const { wallets: all, pickerOpen, closePicker, openPicker, connect } = useWallet()
  const [err, setErr] = useState('')
  if (!pickerOpen) return null
  const wallets = all.filter((w) => w.rdns !== 'walletconnect')
  const go = (w: WalletInfo) => {
    setErr('')
    if (w.rdns === 'walletconnect') closePicker()
    connect(w).catch((e) => {
      if (w.rdns === 'walletconnect') { if (/rejected|reset|closed/i.test(String(e?.message))) return; openPicker() }
      setErr(e?.shortMessage || e?.message || 'Connection rejected')
    })
  }
  const wc = WALLETCONNECT && (
    <button className="wallet-item" onClick={() => go(WALLETCONNECT!)}>
      <Icon src={WALLETCONNECT.icon} />
      <span>WalletConnect</span>
      <small className="muted" style={{ marginLeft: 'auto' }}>QR / mobile</small>
    </button>
  )
  const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent)
  const here = encodeURIComponent(location.host + location.pathname)
  return (
    <div className="modal-bg" onClick={closePicker}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>Connect a wallet</h3>
          <button className="x" onClick={closePicker} aria-label="Close">×</button>
        </div>
        {wallets.length > 0 ? (
          <div className="wallet-list">
            {wallets.map((w) => (
              <button key={w.uuid} className="wallet-item" onClick={() => go(w)}>
                {w.icon ? <Icon src={w.icon} /> : <span className="wallet-ph" />}
                <span>{w.name}</span>
              </button>
            ))}
            {wc}
          </div>
        ) : (
          <div className="wallet-empty">
            {wc && <div className="wallet-list" style={{ marginBottom: 12 }}>{wc}</div>}
            <p>No wallet extension found in this browser.</p>
            {mobile ? (
              <div className="wallet-list">
                <a className="wallet-item" href={`https://metamask.app.link/dapp/${here}`}><Icon src="/wallets/metamask.png" /><span>Open in MetaMask</span></a>
                <a className="wallet-item" href={`https://link.trustwallet.com/open_url?url=${encodeURIComponent(location.href)}`}><Icon src="/wallets/trust.png" /><span>Open in Trust Wallet</span></a>
                <a className="wallet-item" href={`okx://wallet/dapp/url?dappUrl=${encodeURIComponent(location.href)}`}><Icon src="/wallets/okx.png" /><span>Open in OKX Wallet</span></a>
              </div>
            ) : (
              <div className="wallet-list">
                {INSTALL.map(([n, u, i]) => <a key={n} className="wallet-item" href={u} target="_blank" rel="noreferrer"><Icon src={i} /><span>Install {n}</span></a>)}
              </div>
            )}
          </div>
        )}
        {err && <p className="err">{err}</p>}
        <p className="fine">{BRAND} runs on Ink (chain 57073). Your wallet will be asked to add or switch to it.</p>
      </div>
    </div>
  )
}
