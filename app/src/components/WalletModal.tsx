import { useState } from 'react'
import { BRAND } from '../config'
import { WALLETCONNECT, WC_ICON, useWallet, type WalletInfo } from '../lib/wallet'

const INSTALL = [
  ['Rabby', 'https://rabby.io/', '/wallets/rabby.png'],
  ['MetaMask', 'https://metamask.io/download/', '/wallets/metamask.png'],
  ['OKX Wallet', 'https://www.okx.com/web3', '/wallets/okx.png'],
]
const Icon = ({ src }: { src: string }) => <img src={src} width={28} height={28} alt="" style={{ borderRadius: 8 }} />

export function WalletModal() {
  const { wallets: all, pickerOpen, closePicker, openPicker, connect, privyLogin, privyConnect, privyError } = useWallet()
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
  const viaPrivy = (
    <>
      {privyLogin && (
        <button className="wallet-item" onClick={privyLogin}>
          <span className="wallet-ph wallet-glyph">@</span>
          <span>Email or social login</span>
          <small className="muted" style={{ marginLeft: 'auto' }}>No wallet needed</small>
        </button>
      )}
      {!wc && privyConnect && (
        <button className="wallet-item" onClick={privyConnect}>
          <Icon src={WC_ICON} />
          <span>Mobile wallet</span>
          <small className="muted" style={{ marginLeft: 'auto' }}>QR / mobile</small>
        </button>
      )}
    </>
  )
  const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent)
  const url = location.href
  const u = encodeURIComponent(url)
  const OPEN = [
    ['MetaMask', `https://metamask.app.link/dapp/${url.replace(/^https?:\/\//, '')}`, '/wallets/metamask.png'],
    ['OKX Wallet', `https://www.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${u}`)}`, '/wallets/okx.png'],
    ['Trust Wallet', `https://link.trustwallet.com/open_url?coin_id=60&url=${u}`, '/wallets/trust.png'],
    ['Bitget Wallet', `https://bkcode.vip?action=dapp&url=${u}`, '/wallets/bitget.png'],
    ['Coinbase Wallet', `https://go.cb-w.com/dapp?cb_url=${u}`, '/wallets/coinbase.png'],
  ]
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
            {viaPrivy}
          </div>
        ) : (
          <div className="wallet-empty">
            {(wc || privyLogin) && <div className="wallet-list" style={{ marginBottom: 12 }}>{wc}{viaPrivy}</div>}
            <p>{mobile ? 'Or open Stain inside your wallet app.' : 'No wallet extension found in this browser.'}</p>
            {mobile ? (
              <div className="wallet-list">
                {OPEN.map(([n, href, i]) => <a key={n} className="wallet-item" href={href}><Icon src={i} /><span>Open in {n}</span></a>)}
              </div>
            ) : (
              <div className="wallet-list">
                {INSTALL.map(([n, u, i]) => <a key={n} className="wallet-item" href={u} target="_blank" rel="noreferrer"><Icon src={i} /><span>Install {n}</span></a>)}
              </div>
            )}
          </div>
        )}
        {(err || privyError) && <p className="err">{err || privyError}</p>}
        <p className="fine">{BRAND} runs on Ink (chain 57073). Your wallet will be asked to add or switch to it.</p>
      </div>
    </div>
  )
}
