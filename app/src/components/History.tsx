import { useEffect, useState } from 'react'
import { API_URL, type TokenKey } from '../config'
import { explorerTx } from '../lib/chain'
import { TokenIcon } from './TokenIcon'

type Ev = { type: string; market: string; amount: number; token: string; tx: string; time: number }

export function TxHistory({ address }: { address: string }) {
  const [evs, setEvs] = useState<Ev[]>()
  useEffect(() => {
    setEvs(undefined)
    fetch(`${API_URL}/history/${address.toLowerCase()}`).then((r) => r.json()).then((d) => setEvs(d.events ?? [])).catch(() => setEvs([]))
  }, [address])
  return (
    <div className="table history">
      <div className="tr th"><span>Action</span><span>Market</span><span>Amount</span><span>Time</span></div>
      {evs === undefined && <div className="tr"><span className="muted small">Loading…</span></div>}
      {evs?.length === 0 && <div className="tr"><span className="muted small">No transactions yet.</span></div>}
      {evs?.map((e) => (
        <a key={e.tx + e.type + e.amount} className="tr" href={explorerTx(e.tx)} target="_blank" rel="noreferrer">
          <span className={e.type.startsWith('Liquidat') || e.type === 'Collateral seized' ? 'bad' : ''}><b>{e.type}</b></span>
          <span className="small">{e.market}</span>
          <span className="num"><TokenIcon t={e.token as TokenKey} size={16} /> {e.amount.toLocaleString(undefined, { maximumFractionDigits: e.amount < 1 ? 6 : 2 })} {e.token}</span>
          <span className="small muted">{new Date(e.time * 1000).toLocaleString()}</span>
        </a>
      ))}
    </div>
  )
}
