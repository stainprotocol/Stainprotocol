import { useEffect, useMemo, useState } from 'react'
import { formatUnits, maxUint256, parseUnits, type Address, type WalletClient } from 'viem'
import { DEPLOY, IS_LIVE, TOKENS } from '../config'
import { erc20Abi, morphoAbi, wethAbi } from '../lib/abi'
import { explorerTx, publicClient } from '../lib/chain'
import { errText, fmtAmt, fmtPct, fmtUsd } from '../lib/format'
import { healthFactor, liquidationPriceUsd, maxBorrowable, useProtocol, type MarketState } from '../lib/protocol'
import { useWallet } from '../lib/wallet'
import { TokenIcon } from './TokenIcon'

export type Tab = 'borrow' | 'repay' | 'withdraw' | 'lend' | 'unlend'
const SIDES: Record<'borrow' | 'lend', [Tab, string][]> = {
  borrow: [['borrow', 'Borrow'], ['repay', 'Repay'], ['withdraw', 'Withdraw collateral']],
  lend: [['lend', 'Supply'], ['unlend', 'Withdraw']],
}

export async function ensureAllowance(c: WalletClient, owner: Address, token: Address, spender: Address, amount: bigint, setStep: (s: string) => void) {
  const cur = await publicClient.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [owner, spender] })
  if (cur >= amount) return
  setStep('Approve in your wallet…')
  const h = await c.writeContract({ address: token, abi: erc20Abi, functionName: 'approve', args: [spender, maxUint256], account: owner, chain: c.chain })
  await publicClient.waitForTransactionReceipt({ hash: h })
}

export function ActionPanel({ m, initial = 'borrow' }: { m: MarketState; initial?: Tab }) {
  const { address, send, openPicker } = useWallet()
  const { positions, balances, refresh } = useProtocol()
  const [tab, setTab] = useState<Tab>(initial)
  const [amt, setAmt] = useState('')
  const [borrowAmt, setBorrowAmt] = useState('')
  const [useNative, setUseNative] = useState(m.cfg.collateral === 'WETH')
  const [step, setStep] = useState('')
  const [err, setErr] = useState('')
  const [done, setDone] = useState<string>()
  useEffect(() => { setTab(initial) }, [initial])
  useEffect(() => { setAmt(''); setBorrowAmt(''); setErr(''); setDone(undefined) }, [tab])

  const col = TOKENS[m.cfg.collateral]
  const loan = TOKENS[m.cfg.loan]
  const pos = positions[m.cfg.key]
  const morpho = DEPLOY.morpho as Address

  const inToken = tab === 'lend' || tab === 'unlend' || tab === 'repay' ? loan : col
  const parse = (v: string, d: number) => { try { return v ? parseUnits(v, d) : 0n } catch { return 0n } }
  const a = parse(amt, inToken.decimals)
  const b = parse(borrowAmt, loan.decimals)

  const colBal = useNative ? (balances.ETH ?? 0n) + (balances.WETH ?? 0n) : balances[m.cfg.collateral] ?? 0n
  const walletBal = tab === 'borrow' ? colBal : tab === 'lend' || tab === 'repay' ? balances[m.cfg.loan] ?? 0n : 0n
  const maxFor: bigint = useMemo(() => {
    if (tab === 'borrow') return useNative && m.cfg.collateral === 'WETH' ? (colBal > 10n ** 16n ? colBal - 10n ** 16n : 0n) : colBal
    if (tab === 'lend') return walletBal
    if (tab === 'repay') return pos ? (pos.borrowAssets < walletBal ? pos.borrowAssets : walletBal) : 0n
    if (tab === 'withdraw') {
      if (!pos) return 0n
      if (pos.borrowAssets === 0n) return pos.collateral
      if (!m.oraclePrice) return 0n
      const need = (pos.borrowAssets * 10n ** 18n * 10n ** 36n) / (m.cfg.lltv * m.oraclePrice) + 1n
      return pos.collateral > need ? pos.collateral - need : 0n
    }
    if (tab === 'unlend') {
      if (!pos) return 0n
      const liq = m.totalSupply - m.totalBorrow
      return pos.supplyAssets < liq ? pos.supplyAssets : liq
    }
    return 0n
  }, [tab, colBal, walletBal, pos, m, useNative])

  const curCol = pos?.collateral ?? 0n
  const curDebt = pos?.borrowAssets ?? 0n
  const nextCol = tab === 'borrow' ? curCol + a : tab === 'withdraw' ? (a > curCol ? 0n : curCol - a) : curCol
  const nextDebt = tab === 'borrow' ? curDebt + b : tab === 'repay' ? (a > curDebt ? 0n : curDebt - a) : curDebt
  const maxB = maxBorrowable(m, nextCol)
  const hf = healthFactor(m, nextCol, nextDebt)
  const liq = liquidationPriceUsd(m, nextCol, nextDebt)
  const avail = m.totalSupply - m.totalBorrow

  const invalid = (() => {
    if (!IS_LIVE || !m.live) return 'Market launches soon'
    if (!address) return null
    if (tab === 'borrow') {
      if (a === 0n && b === 0n) return 'Enter an amount'
      if (a > colBal) return `Not enough ${useNative ? 'ETH' : col.symbol}`
      if (b > avail) return 'Not enough USDT0 liquidity'
      if (nextDebt > maxB) return 'Exceeds borrow limit'
      return null
    }
    if (a === 0n) return 'Enter an amount'
    if (a > maxFor && !(tab === 'repay' && a >= curDebt && a <= walletBal)) return 'Amount exceeds maximum'
    return null
  })()

  async function run() {
    setErr(''); setDone(undefined)
    if (!address) return openPicker()
    try {
      const p = m.params
      const hash = await send(async (c, me) => {
        if (tab === 'borrow') {
          let last: `0x${string}` = '0x'
          if (a > 0n) {
            if (m.cfg.collateral === 'WETH' && useNative) {
              const have = balances.WETH ?? 0n
              if (have < a) {
                setStep('Wrap ETH…')
                const h = await c.writeContract({ address: col.address, abi: wethAbi, functionName: 'deposit', value: a - have, account: me, chain: c.chain })
                await publicClient.waitForTransactionReceipt({ hash: h })
              }
            }
            await ensureAllowance(c, me, col.address, morpho, a, setStep)
            setStep('Deposit collateral…')
            last = await c.writeContract({ address: morpho, abi: morphoAbi, functionName: 'supplyCollateral', args: [p, a, me, '0x'], account: me, chain: c.chain })
            if (b > 0n) await publicClient.waitForTransactionReceipt({ hash: last })
          }
          if (b > 0n) {
            setStep('Borrow USDT0…')
            last = await c.writeContract({ address: morpho, abi: morphoAbi, functionName: 'borrow', args: [p, b, 0n, me, me], account: me, chain: c.chain })
          }
          return last
        }
        if (tab === 'repay') {
          const full = a >= curDebt && pos
          await ensureAllowance(c, me, loan.address, morpho, full ? curDebt + curDebt / 1000n + 1n : a, setStep)
          setStep('Repay…')
          return c.writeContract({ address: morpho, abi: morphoAbi, functionName: 'repay', args: full ? [p, 0n, pos!.borrowShares, me, '0x'] : [p, a, 0n, me, '0x'], account: me, chain: c.chain })
        }
        if (tab === 'withdraw') {
          setStep('Withdraw collateral…')
          return c.writeContract({ address: morpho, abi: morphoAbi, functionName: 'withdrawCollateral', args: [p, a, me, me], account: me, chain: c.chain })
        }
        if (tab === 'lend') {
          await ensureAllowance(c, me, loan.address, morpho, a, setStep)
          setStep('Supply USDT0…')
          return c.writeContract({ address: morpho, abi: morphoAbi, functionName: 'supply', args: [p, a, 0n, me, '0x'], account: me, chain: c.chain })
        }
        setStep('Withdraw…')
        const full = pos && a >= pos.supplyAssets
        return c.writeContract({ address: morpho, abi: morphoAbi, functionName: 'withdraw', args: full ? [p, 0n, pos!.supplyShares, me, me] : [p, a, 0n, me, me], account: me, chain: c.chain })
      })
      setDone(hash)
      setAmt(''); setBorrowAmt('')
      await refresh()
    } catch (e) {
      setErr(errText(e, 'Transaction failed'))
    } finally {
      setStep('')
    }
  }

  const label = { borrow: b > 0n && a > 0n ? 'Deposit & borrow' : b > 0n ? 'Borrow' : 'Deposit collateral', repay: 'Repay', withdraw: 'Withdraw collateral', lend: 'Supply USDT0', unlend: 'Withdraw USDT0' }[tab]
  const side = tab === 'lend' || tab === 'unlend' ? 'lend' : 'borrow'
  const tokSym = tab === 'borrow' && useNative ? 'ETH' : inToken.symbol

  return (
    <div className="panel action">
      <div className="side-toggle">
        {(['borrow', 'lend'] as const).map((sd) => (
          <button key={sd} className={side === sd ? 'on' : ''} onClick={() => setTab(sd)}>{sd === 'borrow' ? 'Borrow' : 'Lend'}</button>
        ))}
      </div>
      <div className="tabs">
        {SIDES[side].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </div>

      <label className="field">
        <div className="field-top">
          <span>{tab === 'borrow' ? 'Collateral' : tab === 'repay' ? 'Repay' : tab === 'withdraw' ? 'Withdraw' : tab === 'lend' ? 'Supply' : 'Withdraw'}</span>
          <button className="link" onClick={() => setAmt(formatUnits(maxFor, inToken.decimals))}>
            Max {fmtAmt(maxFor, inToken.decimals)}
          </button>
        </div>
        <div className="field-in">
          <input inputMode="decimal" placeholder="0.00" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, ''))} />
          <span className="field-tok"><TokenIcon t={tab === 'borrow' && useNative ? 'ETH' : (tab === 'borrow' || tab === 'withdraw' ? m.cfg.collateral : m.cfg.loan)} size={22} />{tokSym}</span>
        </div>
        {tab === 'borrow' && m.cfg.collateral === 'WETH' && (
          <div className="toggle-row">
            <button className={`chip sm ${useNative ? 'on' : ''}`} onClick={() => setUseNative(true)}>ETH</button>
            <button className={`chip sm ${!useNative ? 'on' : ''}`} onClick={() => setUseNative(false)}>WETH</button>
          </div>
        )}
      </label>

      {tab === 'borrow' && (
        <label className="field">
          <div className="field-top">
            <span>Borrow</span>
            <button className="link" onClick={() => { const mx = maxB > curDebt ? ((maxB - curDebt) * 95n) / 100n : 0n; setBorrowAmt(formatUnits(mx < avail ? mx : avail, loan.decimals)) }}>
              95% of limit
            </button>
          </div>
          <div className="field-in">
            <input inputMode="decimal" placeholder="0.00" value={borrowAmt} onChange={(e) => setBorrowAmt(e.target.value.replace(/[^0-9.]/g, ''))} />
            <span className="field-tok"><TokenIcon t="USDT0" size={22} />USDT0</span>
          </div>
        </label>
      )}

      <dl className="kv">
        {(tab === 'lend' || tab === 'unlend') ? (
          <>
            <div><dt>Supply APY</dt><dd>{fmtPct(m.supplyApy)}</dd></div>
            <div><dt>Your supply</dt><dd>{fmtAmt(pos?.supplyAssets ?? 0n, loan.decimals, 2)} USDT0</dd></div>
            <div><dt>Available liquidity</dt><dd>{fmtAmt(avail, loan.decimals, 2)} USDT0</dd></div>
          </>
        ) : (
          <>
            <div><dt>Collateral</dt><dd>{fmtAmt(nextCol, col.decimals)} {col.symbol}</dd></div>
            <div><dt>Debt</dt><dd>{fmtAmt(nextDebt, loan.decimals, 2)} USDT0</dd></div>
            <div><dt>Borrow limit</dt><dd>{fmtAmt(maxB, loan.decimals, 2)} USDT0</dd></div>
            <div><dt>Health factor</dt><dd className={hf < 1.1 ? 'bad' : hf < 1.5 ? 'warn' : 'good'}>{Number.isFinite(hf) ? hf.toFixed(2) : '∞'}</dd></div>
            <div><dt>Liquidation price</dt><dd>{liq ? fmtUsd(liq, liq < 1 ? 5 : 2) : '—'}</dd></div>
            <div><dt>Borrow APR</dt><dd>{fmtPct(m.borrowApy)}</dd></div>
          </>
        )}
      </dl>

      {tab === 'withdraw' && a > maxFor && <p className="err">Amount exceeds what you can withdraw ({fmtAmt(maxFor, col.decimals)} {col.symbol}).</p>}
      <button className="btn btn-dark btn-block" disabled={!!address && (!!invalid || !!step)} onClick={run}>
        {step || (!address ? 'Connect wallet' : invalid || label)}
      </button>
      {err && <p className="err">{err.slice(0, 220)}</p>}
      {done && <p className="ok">Confirmed. <a href={explorerTx(done)} target="_blank" rel="noreferrer">View transaction</a></p>}
      {address && <p className="fine">Wallet: {fmtAmt(balances.ETH ?? 0n, 18)} ETH · {fmtAmt(balances[m.cfg.collateral] ?? 0n, col.decimals)} {col.symbol} · {fmtAmt(balances.USDT0 ?? 0n, 6, 2)} USDT0</p>}
    </div>
  )
}
