import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatUnits, maxUint256, parseUnits, type Address } from 'viem'
import { MarketTable } from '../components/MarketTable'
import { StatBar } from '../components/Stat'
import { TokenIcon } from '../components/TokenIcon'
import { API_URL, BRAND, IS_LIVE, TOKENS, VAULTS } from '../config'
import { erc20Abi, vaultAbi } from '../lib/abi'
import { explorerTx, publicClient } from '../lib/chain'
import { errText, fmtAmt, fmtPct, fmtUsd } from '../lib/format'
import { useProtocol, type VaultState } from '../lib/protocol'
import { useWallet } from '../lib/wallet'

export function Earn() {
  const { markets, vaults } = useProtocol()
  const size = markets.reduce((s, m) => s + Number(m.totalSupply) / 1e6, 0)
  const oi = markets.reduce((s, m) => s + Number(m.totalBorrow) / 1e6, 0)
  const best = Math.max(...vaults.map((v) => v.apy), ...markets.map((m) => m.supplyApy))
  return (
    <div className="wrap page">
      <div className="page-head">
        <div>
          <h1 className="serif">Lend USDT0</h1>
          <p className="lead">Supply USDT0 to a vault, or straight into a single market. Interest is paid by borrowers and accrues every block.</p>
        </div>
      </div>
      <StatBar items={[['Market size', fmtUsd(size)], ['Total borrowed', fmtUsd(oi)], ['Best APY', fmtPct(best)], ['Live markets', String(markets.filter((m) => m.live).length)]]} />
      <h2 className="serif h2">Vaults</h2>
      <p className="muted small">One deposit, spread across isolated markets by the curator. Every allocation and cap is published onchain.</p>
      <div className="table vaults">
        <div className="tr th"><span>Vault</span><span className="r">APY</span><span className="r hide-sm">Total deposits</span><span className="r hide-sm">Your position</span><span /></div>
        {IS_LIVE ? vaults.map((v) => <VaultRow key={v.address} vault={v} />) : VAULTS.map((v) => (
          <div key={v.key} className="tr">
            <span className="mk"><TokenIcon t="USDT0" /><span><b>{BRAND} {v.label} <em className="tag">{v.tag}</em></b><small className="muted">{v.blurb}</small></span></span>
            <span className="r muted">Soon</span><span className="r hide-sm muted">—</span><span className="r hide-sm muted">—</span><span />
          </div>
        ))}
      </div>
      <h2 className="serif h2">Markets ({markets.length})</h2>
      <MarketTable mode="earn" />
    </div>
  )
}

function VaultRow({ vault }: { vault: VaultState }) {
  const { balances, refresh } = useProtocol()
  const { address, send, openPicker } = useWallet()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'deposit' | 'withdraw'>('deposit')
  const [amt, setAmt] = useState('')
  const [step, setStep] = useState('')
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({})
  const loan = TOKENS.USDT0
  let a = 0n
  try { a = amt ? parseUnits(amt, 6) : 0n } catch { a = 0n }
  const bal = mode === 'deposit' ? balances.USDT0 ?? 0n : vault?.assets ?? 0n
  const full = mode === 'deposit' && vault.room < bal
  const max = full ? vault.room : bal

  async function go() {
    if (!address) return openPicker()
    if (!vault) return
    setMsg({})
    try {
      const h = await send(async (c, me) => {
        const va = vault.address as Address
        if (mode === 'deposit') {
          const al = await publicClient.readContract({ address: loan.address, abi: erc20Abi, functionName: 'allowance', args: [me, va] })
          if (al < a) {
            setStep('Approve USDT0…')
            const x = await c.writeContract({ address: loan.address, abi: erc20Abi, functionName: 'approve', args: [va, maxUint256], account: me, chain: c.chain })
            await publicClient.waitForTransactionReceipt({ hash: x })
          }
          setStep('Deposit…')
          return c.writeContract({ address: va, abi: vaultAbi, functionName: 'deposit', args: [a, me], account: me, chain: c.chain })
        }
        setStep('Withdraw…')
        if (a >= vault.assets) return c.writeContract({ address: va, abi: vaultAbi, functionName: 'redeem', args: [vault.shares, me, me], account: me, chain: c.chain })
        return c.writeContract({ address: va, abi: vaultAbi, functionName: 'withdraw', args: [a, me, me], account: me, chain: c.chain })
      })
      setMsg({ ok: h }); setAmt(''); refresh()
    } catch (e) {
      setMsg({ err: errText(e, 'Failed') })
    } finally { setStep('') }
  }

  return (
    <>
      <div className="tr">
        <span className="mk">
          <TokenIcon t="USDT0" />
          <span><b>{API_URL ? <Link to={`/vault/${vault.address}`}>{vault.name}</Link> : vault.name} <em className="tag">{vault.tag}</em></b><small className="muted">{vault.blurb}</small></span>
        </span>
        <span className="r num">{vault ? fmtPct(vault.apy) : <span className="muted">Soon</span>}</span>
        <span className="r num hide-sm">{vault ? fmtUsd(Number(vault.totalAssets) / 1e6) : '—'}</span>
        <span className="r num hide-sm">{vault && address ? `${fmtAmt(vault.assets, 6, 2)} USDT0` : '—'}</span>
        <span className="r vault-actions">{API_URL && <Link className="btn btn-sm hide-sm" to={`/vault/${vault.address}`}>Details</Link>} <button className="btn btn-dark btn-sm" disabled={!vault} onClick={() => setOpen(!open)}>{vault ? 'Deposit' : 'Soon'}</button></span>
      </div>
      {open && vault && (
        <div className="vault-form">
          <div className="tabs">
            <button className={mode === 'deposit' ? 'on' : ''} onClick={() => setMode('deposit')}>Deposit</button>
            <button className={mode === 'withdraw' ? 'on' : ''} onClick={() => setMode('withdraw')}>Withdraw</button>
          </div>
          <div className="field-in">
            <input inputMode="decimal" placeholder="0.00" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ''))} />
            <button className="link" onClick={() => setAmt(formatUnits(max, 6))}>Max {fmtAmt(max, 6, 2)}</button>
            <span className="field-tok"><TokenIcon t="USDT0" size={22} />USDT0</span>
          </div>
          <button className="btn btn-dark btn-block" disabled={!!address && (a === 0n || a > max || !!step)} onClick={go}>
            {step || (!address ? 'Connect wallet' : a > max ? (full ? 'Amount exceeds vault cap' : 'Amount exceeds balance') : mode === 'deposit' ? 'Deposit USDT0' : 'Withdraw USDT0')}
          </button>
          {msg.err && <p className="err">{msg.err}</p>}
          {msg.ok && <p className="ok">Confirmed. <a href={explorerTx(msg.ok)} target="_blank" rel="noreferrer">View transaction</a></p>}
        </div>
      )}
    </>
  )
}
