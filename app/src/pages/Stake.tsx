import { useCallback, useEffect, useState } from 'react'
import { formatUnits, parseUnits, type Address } from 'viem'
import { StatBar } from '../components/Stat'
import { TokenIcon } from '../components/TokenIcon'
import { ensureAllowance } from '../components/ActionPanel'
import { BRAND, DEPLOY } from '../config'
import { erc20Abi, stakingAbi, tokenMetaAbi } from '../lib/abi'
import { explorerAddr, explorerTx, publicClient } from '../lib/chain'
import { errText, fmtAmt, short } from '../lib/format'
import { useWallet } from '../lib/wallet'

const STAKING = (DEPLOY.staking || '') as Address | ''
const WEEK = 7n * 86400n

/** A single comma with no dot is a decimal comma ("1,5"); otherwise commas are thousands separators. */
const cleanAmount = (v: string) => (v.includes('.') || v.split(',').length > 2 ? v.replace(/,/g, '') : v.replace(',', '.')).replace(/[^0-9.]/g, '')

type State = { symbol: string; decimals: number; total: bigint; weekly: bigint; ends: number; staked: bigint; earned: bigint; wallet: bigint }

const HOW = [
  ['Stake STAIN', 'No lock and no cooldown. Unstake any time.'],
  ['Earn USDT0', 'Rewards are funded from protocol revenue and stream every second.'],
  ['Claim any time', 'Your share depends on how much you stake and for how long.'],
] as const

export function Stake() {
  const { address, send, openPicker } = useWallet()
  const [st, setSt] = useState<State>()
  const [mode, setMode] = useState<'stake' | 'unstake'>('stake')
  const [amt, setAmt] = useState('')
  const [step, setStep] = useState('')
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({})

  const load = useCallback(async () => {
    if (!STAKING) return
    const token = await publicClient.readContract({ address: STAKING, abi: stakingAbi, functionName: 'stakingToken' })
    const me = address ?? '0x0000000000000000000000000000000000000000'
    const [symbol, decimals, total, rate, ends, staked, earned, wallet] = await Promise.all([
      publicClient.readContract({ address: token, abi: tokenMetaAbi, functionName: 'symbol' }),
      publicClient.readContract({ address: token, abi: tokenMetaAbi, functionName: 'decimals' }),
      publicClient.readContract({ address: STAKING, abi: stakingAbi, functionName: 'totalSupply' }),
      publicClient.readContract({ address: STAKING, abi: stakingAbi, functionName: 'rewardRate' }),
      publicClient.readContract({ address: STAKING, abi: stakingAbi, functionName: 'periodFinish' }),
      publicClient.readContract({ address: STAKING, abi: stakingAbi, functionName: 'balanceOf', args: [me] }),
      publicClient.readContract({ address: STAKING, abi: stakingAbi, functionName: 'earned', args: [me] }),
      publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [me] }),
    ])
    const live = Number(ends) > Date.now() / 1000
    setSt({ symbol, decimals, total, weekly: live ? (rate * WEEK) / 10n ** 18n : 0n, ends: Number(ends), staked, earned, wallet })
  }, [address])

  useEffect(() => {
    load().catch(() => setSt(undefined))
    const t = setInterval(() => load().catch(() => {}), 15_000)
    return () => clearInterval(t)
  }, [load])

  const dec = st?.decimals ?? 18
  const sym = st?.symbol ?? 'STAIN'
  let a = 0n
  try { a = amt ? parseUnits(amt, dec) : 0n } catch { a = 0n }
  const max = mode === 'stake' ? st?.wallet ?? 0n : st?.staked ?? 0n
  const share = st && st.total > 0n ? Number((st.staked * 10000n) / st.total) / 100 : 0
  const invalid = !address ? null : a === 0n ? 'Enter an amount' : a > max ? (mode === 'stake' ? `Not enough ${sym}` : 'Amount exceeds your stake') : null

  async function tx(kind: 'go' | 'claim' | 'exit') {
    if (!address) return openPicker()
    if (!STAKING || !st) return
    setMsg({})
    try {
      const h = await send(async (c, me) => {
        if (kind === 'claim') { setStep('Claim…'); return c.writeContract({ address: STAKING, abi: stakingAbi, functionName: 'getReward', account: me, chain: c.chain }) }
        if (kind === 'exit') { setStep('Unstake & claim…'); return c.writeContract({ address: STAKING, abi: stakingAbi, functionName: 'exit', account: me, chain: c.chain }) }
        if (mode === 'unstake') { setStep('Unstake…'); return c.writeContract({ address: STAKING, abi: stakingAbi, functionName: 'withdraw', args: [a], account: me, chain: c.chain }) }
        const token = await publicClient.readContract({ address: STAKING, abi: stakingAbi, functionName: 'stakingToken' })
        await ensureAllowance(c, me, token, STAKING, a, setStep)
        setStep('Stake…')
        return c.writeContract({ address: STAKING, abi: stakingAbi, functionName: 'stake', args: [a], account: me, chain: c.chain })
      })
      setMsg({ ok: h }); setAmt(''); await load()
    } catch (e) {
      setMsg({ err: errText(e, 'Transaction failed') })
    } finally { setStep('') }
  }

  return (
    <div className="wrap page">
      <div className="page-head">
        <div>
          <h1 className="serif">Stake {sym}</h1>
          <p className="lead">Stake {sym} and earn USDT0 from {BRAND} protocol revenue. No lock, no cooldown, and staking is not a borrow, so there is no liquidation risk.</p>
        </div>
      </div>
      <StatBar items={[
        [`Total ${sym} staked`, st ? fmtAmt(st.total, dec, 2) : '—'],
        ['Rewards this week', st ? `${fmtAmt(st.weekly, 6, 2)} USDT0` : '—'],
        ['Your stake', st && address ? `${fmtAmt(st.staked, dec, 2)} ${sym}` : '—'],
        ['Your share', st && address ? `${share.toFixed(2)}%` : '—'],
      ]} />

      <div className="grid2">
        {STAKING ? (
          <div className="panel action">
            <div className="tabs">
              <button className={mode === 'stake' ? 'on' : ''} onClick={() => setMode('stake')}>Stake</button>
              <button className={mode === 'unstake' ? 'on' : ''} onClick={() => setMode('unstake')}>Unstake</button>
            </div>
            <label className="field">
              <div className="field-top">
                <span>{mode === 'stake' ? 'You stake' : 'You unstake'}</span>
                <button className="link" onClick={() => setAmt(formatUnits(max, dec))}>Max {fmtAmt(max, dec, 2)}</button>
              </div>
              <div className="field-in">
                <input inputMode="decimal" placeholder="0.00" value={amt} onChange={(e) => setAmt(cleanAmount(e.target.value))} />
                <span className="field-tok">{sym}</span>
              </div>
            </label>
            <button className="btn btn-dark btn-block" disabled={!!address && (!!invalid || !!step || !st)} onClick={() => tx('go')}>
              {step || (!address ? 'Connect wallet' : invalid || (mode === 'stake' ? `Stake ${sym}` : `Unstake ${sym}`))}
            </button>
            <dl className="kv">
              <div><dt>Claimable</dt><dd><TokenIcon t="USDT0" size={16} /> {fmtAmt(st?.earned ?? 0n, 6, 4)} USDT0</dd></div>
              <div><dt>Wallet</dt><dd>{fmtAmt(st?.wallet ?? 0n, dec, 2)} {sym}</dd></div>
              <div><dt>Reward period ends</dt><dd>{st && st.ends > Date.now() / 1000 ? new Date(st.ends * 1000).toLocaleString() : 'No active period'}</dd></div>
            </dl>
            {address && (
              <div className="toggle-row">
                <button className="btn btn-ghost btn-sm" disabled={!!step || !st || st.earned === 0n} onClick={() => tx('claim')}>Claim USDT0</button>
                <button className="btn btn-ghost btn-sm" disabled={!!step || !st || st.staked === 0n} onClick={() => tx('exit')}>Unstake all & claim</button>
              </div>
            )}
            {msg.err && <p className="err">{msg.err.slice(0, 220)}</p>}
            {msg.ok && <p className="ok">Confirmed. <a href={explorerTx(msg.ok)} target="_blank" rel="noreferrer">View transaction</a></p>}
            <p className="fine">Staking contract <a href={explorerAddr(STAKING)} target="_blank" rel="noreferrer">{short(STAKING)}</a></p>
          </div>
        ) : (
          <div className="panel">
            <p className="eyebrow">Coming soon</p>
            <h3>Staking opens when the {sym} token launches.</h3>
            <p className="muted">The staking contract is written and tested. It goes live on Ink together with the token, and this page will read balances and rewards straight from it.</p>
          </div>
        )}
        <div className="panel">
          <h3>How it works</h3>
          <dl className="kv">
            {HOW.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className="muted">{v}</dd></div>)}
          </dl>
        </div>
      </div>
    </div>
  )
}
