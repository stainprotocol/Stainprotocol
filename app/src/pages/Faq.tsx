import { useState } from 'react'
import { BRAND, BRAND_FULL, IS_LIVE } from '../config'

const QA: [string, string][] = [
  [`What is ${BRAND_FULL}?`, `A lending market on Ink. Lenders supply USDT0 and earn interest. Borrowers post ETH, kBTC, kHYPE or tokenized stocks and borrow USDT0 against it. It runs on the official Morpho Blue contracts on Ink.`],
  ...(IS_LIVE ? [] : [['Can I use it now?', 'Not yet. The contracts are tested on a copy of Ink but not deployed, so this site shows live prices and planned markets only.'] as [string, string]]),
  ['Can I borrow against stocks?', 'Yes, against wSPYx (S&P 500), wQQQx (Nasdaq 100) and wNVDAx (NVIDIA). All three have small caps. Their price stops on weekends, so a loan can open on Monday already past its limit. Keep a wide buffer.'],
  ['When can my position be liquidated?', 'When your debt passes the market’s liquidation LTV: 77% for ETH and kBTC, 62.5% for kHYPE and stocks. A liquidator repays the debt and takes collateral worth that amount plus a bonus. A health factor below 1.00 means the position can be liquidated.'],
  ['Where does the yield come from?', 'From borrowers. They pay interest on the USDT0 they borrow, and it goes to the lenders in the same market.'],
  ['How is the borrow rate set?', 'Morpho’s adaptive curve targets 90% utilization. Above that the rate climbs quickly. Below it the rate drifts down.'],
  ['Can I withdraw at any time?', 'You can withdraw whatever has not been borrowed. If a market is fully borrowed, you wait until borrowers repay or new lenders arrive.'],
  ['Which prices do you use?', 'Chainlink feeds on Ink, read through Morpho’s own oracle contract. The oracle does not reject an old price, so a feed that stops updating keeps its last value.'],
  ['Can I use native ETH?', 'Yes. The ETH market wraps it to WETH in the same flow. Keep a little ETH for gas.'],
  [`Can ${BRAND} move my funds?`, 'No. Positions live in Morpho Blue and only your wallet can move them. The vault owner chooses markets and caps, but cannot withdraw deposits.'],
  ['Is it audited?', `Morpho Blue and its vaults are audited. ${BRAND}’s liquidator and leverage router are new code and have not been audited.`],
  ['How do I get funds onto Ink?', 'Open Swap and pick “Bridge to Ink”. It compares Relay and LI.FI routes from other chains and shows the best one.'],
]

export function FaqList({ limit }: { limit?: number }) {
  const [open, setOpen] = useState<number | null>(0)
  return (
    <div className="faq">
      {QA.slice(0, limit).map(([q, a], i) => (
        <div key={q} className={`faq-item ${open === i ? 'open' : ''}`}>
          <button onClick={() => setOpen(open === i ? null : i)}><span>{q}</span><span className="plus">{open === i ? '−' : '+'}</span></button>
          {open === i && <p className="muted">{a}</p>}
        </div>
      ))}
    </div>
  )
}

export function Faq() {
  return (
    <div className="wrap page narrow">
      <h1 className="serif">Frequently asked questions</h1>
      <p className="lead">How lending, borrowing and liquidation work on {BRAND}.</p>
      <FaqList />
    </div>
  )
}
