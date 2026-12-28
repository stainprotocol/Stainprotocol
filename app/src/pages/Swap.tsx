import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { erc20Abi, formatUnits, parseUnits, type Address, type Hex } from 'viem'
import { TokenIcon } from '../components/TokenIcon'
import { BRAND, inkChain, type TokenKey } from '../config'
import { errText, fmtAmt } from '../lib/format'
import { clientFor, lifiQuote, NATIVE, phantom, quoteAll, sendSolana, solBalance, SWAP_CHAINS, trackStatus, type Quote } from '../lib/swap'
import { useWallet } from '../lib/wallet'

const PREVIEW_USER: Address = '0x000000000000000000000000000000000000dEaD'
const PREVIEW_SOL = '9ZNTfG4NyQgxy2SWjSiQoUyBPEvXT2xo7fKc5hPYYJ7b'
const INK: number = inkChain.id
const chainOf = (id: number) => SWAP_CHAINS.find((c) => c.chain.id === id)!

function Picker<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; name: string; icon: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const cur = options.find((o) => o.v === value) ?? options[0]
  return (
    <div className="picker" ref={ref}>
      <button type="button" className="picker-btn" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {cur.icon}<span>{cur.name}</span><svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
      </button>
      {open && (
        <div className="picker-menu" role="listbox">
          {options.map((o) => (
            <button type="button" role="option" aria-selected={o.v === value} key={String(o.v)} className={o.v === value ? 'on' : ''} onClick={() => { onChange(o.v); setOpen(false) }}>
              {o.icon}<span>{o.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const ChainIcon = ({ id }: { id: number }) => <img className="tok" src={`/chains/${id}.png`} width={22} height={22} alt="" />

function Side({ label, chainId, token, onChain, onToken, evmOnly }: { label: string; chainId: number; token: Address; onChain: (id: number) => void; onToken: (a: Address) => void; evmOnly?: boolean }) {
  const c = chainOf(chainId)
  return (
    <div className="swap-side">
      <span className="small muted">{label}</span>
      <div className="swap-selects">
        <Picker label={`${label} chain`} value={chainId} onChange={onChain}
          options={SWAP_CHAINS.filter((x) => !(evmOnly && x.svm)).map((x) => ({ v: x.chain.id, name: x.name, icon: <ChainIcon id={x.chain.id} /> }))} />
        <Picker label={`${label} token`} value={token} onChange={onToken}
          options={c.tokens.map((t) => ({ v: t.address, name: t.symbol, icon: <TokenIcon t={t.symbol as TokenKey} size={22} /> }))} />
      </div>
    </div>
  )
}

export function Swap() {
  const { address, sendOn, openPicker } = useWallet()
  const [fromChain, setFromChain] = useState(8453)
  const [fromToken, setFromToken] = useState<Address>(chainOf(8453).tokens[1].address)
  const [toChain, setToChain] = useState(INK)
  const [toToken, setToToken] = useState<Address>(chainOf(INK).tokens.find((t) => t.symbol === 'USDT0')!.address)
  const [amt, setAmt] = useState('')
  const [bal, setBal] = useState<bigint>()
  const [quotes, setQuotes] = useState<Quote[]>([])
  const [pick, setPick] = useState(0)
  const [loading, setLoading] = useState(false)
  const [qErr, setQErr] = useState('')
  const [step, setStep] = useState('')
  const [err, setErr] = useState('')
  const [sol, setSol] = useState<string>()
  const [done, setDone] = useState<{ hash: string; status: 'done' | 'failed' | 'pending'; explorer: string }>()

  const fc = chainOf(fromChain), tc = chainOf(toChain)
  const ft = fc.tokens.find((t) => t.address === fromToken) ?? fc.tokens[0]
  const tt = tc.tokens.find((t) => t.address === toToken) ?? tc.tokens[0]
  const amount = useMemo(() => { try { return amt ? parseUnits(amt, ft.decimals) : 0n } catch { return 0n } }, [amt, ft.decimals])
  const q = quotes[pick]
  const svm = Boolean(fc.svm)
  const connectSol = async () => { const p = phantom(); if (!p) { window.open('https://phantom.com/download', '_blank'); return } setSol((await p.connect()).publicKey.toString()) }

  const setChain = (side: 'from' | 'to', id: number) => {
    const t = chainOf(id).tokens.find((x) => x.symbol === (id === INK ? 'USDT0' : 'USDC')) ?? chainOf(id).tokens[0]
    if (side === 'from') { setFromChain(id); setFromToken(t.address) } else { setToChain(id); setToToken(t.address) }
  }
  const flip = () => { if (svm) return; setFromChain(toChain); setFromToken(toToken); setToChain(fromChain); setToToken(fromToken); setAmt('') }

  useEffect(() => {
    setBal(undefined)
    if (svm) { if (sol) solBalance(sol, ft).then(setBal).catch(() => {}); return }
    if (!address) return
    const pc = clientFor(fc.chain)
    const p = ft.address === NATIVE ? pc.getBalance({ address }) : pc.readContract({ address: ft.address, abi: erc20Abi, functionName: 'balanceOf', args: [address] })
    p.then(setBal).catch(() => {})
  }, [address, sol, svm, fc.chain, ft, done])

  useEffect(() => {
    setQuotes([]); setQErr(''); setPick(0); setLoading(false)
    if (amount === 0n || (fromChain === toChain && ft.address === tt.address)) return
    let live = true
    setLoading(true)
    const t = setTimeout(() => {
      quoteAll({ fromChain, toChain, fromToken: ft.address, toToken: tt.address, amount, user: address ?? PREVIEW_USER, fromUser: svm ? sol ?? PREVIEW_SOL : undefined })
        .then(({ quotes, errors }) => { if (!live) return; setQuotes(quotes); if (!quotes.length) setQErr(errors[0] ?? 'No route found') })
        .finally(() => live && setLoading(false))
    }, 600)
    return () => { live = false; clearTimeout(t) }
  }, [amount, fromChain, toChain, ft.address, tt.address, address, sol, svm])

  async function run() {
    setErr(''); setDone(undefined)
    if (!address) return openPicker()
    if (!q) return
    if (svm && !sol) return connectSol()
    try {
      if (svm) {
        setStep('Confirm in Phantom…')
        const fresh = await lifiQuote({ fromChain, toChain, fromToken: ft.address, toToken: tt.address, amount, user: address, fromUser: sol })
        const sig = await sendSolana(fresh)
        setDone({ hash: sig, status: 'pending', explorer: fc.explorer }); setAmt('')
        setStep('Bridging…')
        for (let i = 0; i < 120; i++) {
          await new Promise((r) => setTimeout(r, 5000))
          const st = await trackStatus(fresh, sig).catch(() => 'pending' as const)
          if (st !== 'pending') { setDone({ hash: sig, status: st, explorer: fc.explorer }); break }
        }
        return
      }
      const pc = clientFor(fc.chain)
      const hash = await sendOn(fc.chain, async (c, me) => {
        if (q.approval) {
          const cur = await pc.readContract({ address: q.approval.token, abi: erc20Abi, functionName: 'allowance', args: [me, q.approval.spender] })
          if (cur < q.approval.amount) {
            setStep(`Approve ${ft.symbol}…`)
            const h = await c.writeContract({ address: q.approval.token, abi: erc20Abi, functionName: 'approve', args: [q.approval.spender, q.approval.amount], account: me, chain: c.chain })
            await pc.waitForTransactionReceipt({ hash: h })
          }
        }
        let last: Hex = '0x'
        for (const [i, tx] of q.txs.entries()) {
          setStep(q.txs.length > 1 ? `Confirm step ${i + 1} of ${q.txs.length}…` : 'Confirm in your wallet…')
          last = await c.sendTransaction({ to: tx.to, data: tx.data, value: tx.value, account: me, chain: c.chain })
          if (i < q.txs.length - 1) await pc.waitForTransactionReceipt({ hash: last })
        }
        return last
      })
      const cross = fromChain !== toChain
      setDone({ hash, status: cross ? 'pending' : 'done', explorer: fc.explorer })
      setAmt('')
      if (cross) {
        setStep('Bridging…')
        for (let i = 0; i < 120; i++) {
          await new Promise((r) => setTimeout(r, 5000))
          const s = await trackStatus(q, hash).catch(() => 'pending' as const)
          if (s !== 'pending') { setDone({ hash, status: s, explorer: fc.explorer }); break }
        }
      }
    } catch (e) {
      setErr(errText(e, 'Transaction failed'))
    } finally {
      setStep('')
    }
  }

  const invalid = !address ? null : svm && !sol ? null : amount === 0n ? 'Enter an amount' : bal !== undefined && amount > bal ? `Not enough ${ft.symbol}` : !q ? (loading ? 'Finding routes…' : qErr || 'No route') : null

  return (
    <div className="wrap page">
      <div className="swap-wrap">
        <p className="eyebrow">Swap & bridge</p>
        <h1 className="serif">Move funds to Ink</h1>
        <p className="muted">Bring funds to Ink or swap between Ink tokens. {BRAND} compares Relay and LI.FI routes and shows the best one. {BRAND} adds no fee.</p>
        <div className="toggle-row">
          <button className="chip sm" onClick={() => { setChain('from', 8453); setChain('to', INK) }}>Bridge to Ink</button>
          <button className="chip sm" onClick={() => { setFromChain(INK); setFromToken(chainOf(INK).tokens.find((t) => t.symbol === 'USDT0')!.address); setToChain(INK); setToToken(NATIVE) }}>Swap on Ink</button>
        </div>
        <div className="panel swap">
          <Side label="From" chainId={fromChain} token={ft.address} onChain={(id) => setChain('from', id)} onToken={setFromToken} />
          <label className="field">
            <div className="field-top">
              <span>Amount</span>
              {bal !== undefined && <button className="link" onClick={() => setAmt(formatUnits(ft.address === NATIVE && bal > 10n ** 16n ? bal - 10n ** 16n : bal, ft.decimals))}>Balance {fmtAmt(bal, ft.decimals)}</button>}
            </div>
            <div className="field-in">
              <input inputMode="decimal" placeholder="0.00" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ''))} />
              <span className="field-tok"><TokenIcon t={ft.symbol as TokenKey} size={22} />{ft.symbol}</span>
            </div>
          </label>
          <button className="swap-flip" onClick={flip} disabled={svm} title={svm ? 'Solana is only supported as a source' : undefined} aria-label="Flip">↓↑</button>
          <Side label="To" evmOnly chainId={toChain} token={tt.address} onChain={(id) => setChain('to', id)} onToken={setToToken} />

          {loading && <p className="fine">Finding routes…</p>}
          {quotes.length > 0 && (
            <div className="quotes">
              {quotes.map((x, i) => (
                <button key={x.provider} className={`quote ${i === pick ? 'on' : ''}`} onClick={() => setPick(i)}>
                  <div><b>{fmtAmt(x.toAmount, tt.decimals)} {tt.symbol}</b>{i === 0 && <span className="tag">Best</span>}</div>
                  <div className="small muted">{x.provider} · {x.route} · ~{x.seconds < 60 ? `${Math.max(1, x.seconds)}s` : `${Math.round(x.seconds / 60)}m`}{x.feeUsd ? ` · fees $${x.feeUsd.toFixed(2)}` : ''}</div>
                </button>
              ))}
            </div>
          )}
          {svm && <p className="fine">{sol ? <>Paying from Phantom {sol.slice(0, 4)}…{sol.slice(-4)}. Funds arrive at your connected EVM wallet on {tc.name}.</> : 'Bridging from Solana uses Phantom to pay and your connected EVM wallet to receive.'}</p>}
          {!loading && !q && qErr && <p className="err">No route for this amount or pair. Try a larger amount or another token.</p>}
          {q && <p className="fine">Minimum received {fmtAmt(q.toAmountMin, tt.decimals)} {tt.symbol}{q.toAmount > 0n && q.toAmountMin < q.toAmount ? ` (${(Number(((q.toAmount - q.toAmountMin) * 10000n + q.toAmount / 2n) / q.toAmount) / 100).toFixed(2)}% max slippage)` : ''}.</p>}

          <button className="btn btn-dark wide" disabled={Boolean(invalid) || Boolean(step)} onClick={run}>
            {step || (!address ? 'Connect wallet' : svm && !sol ? 'Connect Phantom' : invalid ?? (fromChain === toChain ? 'Swap' : 'Bridge'))}
          </button>
          {err && <p className="err">{err}</p>}
          {done && (
            <p className={done.status === 'failed' ? 'err' : 'ok'}>
              {done.status === 'done' ? 'Done. ' : done.status === 'failed' ? 'Route failed or refunded. ' : 'Sent, waiting for the bridge. '}
              <a href={`${done.explorer}/tx/${done.hash}`} target="_blank" rel="noreferrer">View transaction</a>
            </p>
          )}
        </div>
        <p className="fine">Routes are executed by Relay and LI.FI, third-party services that {BRAND} does not control. Check the amount you receive before you confirm.</p>
      </div>
    </div>
  )
}
