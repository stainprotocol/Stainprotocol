import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { API_URL, BRAND, DEPLOY, EXPLORER, IS_LIVE, LOAN, MARKETS, TOKENS, inkChain } from '../config'
import { explorerAddr } from '../lib/chain'
import { fmtPct } from '../lib/format'

type Section = { id: string; title: string; body: ReactNode }
type Page = { slug: string; group: string; title: string; lead: ReactNode; sections: Section[] }

const addr = (a?: string) => (a ? <a href={explorerAddr(a)} target="_blank" rel="noreferrer" className="mono">{a}</a> : <span className="muted">Not deployed yet</span>)
const Rows = ({ rows }: { rows: [ReactNode, ReactNode][] }) => (
  <div className="drows">{rows.map(([k, v], i) => <div key={i} className="drow"><b>{k}</b><div>{v}</div></div>)}</div>
)
const Grid = ({ head, rows }: { head: string[]; rows: ReactNode[][] }) => (
  <div className="dgrid" style={{ ['--cols' as string]: head.length }}>
    <div className="dg-h">{head.map((h) => <span key={h}>{h}</span>)}</div>
    {rows.map((r, i) => <div key={i} className="dg-r">{r.map((c, j) => <span key={j}>{c}</span>)}</div>)}
  </div>
)
const M = ({ children }: { children: ReactNode }) => <span className="mono">{children}</span>

const PAGES: Page[] = [
  {
    slug: 'start', group: 'Start', title: `What ${BRAND} is`,
    lead: 'A lending market on Ink. Lenders supply USDT0 and earn interest. Borrowers post collateral and draw USDT0.',
    sections: [
      { id: 'parts', title: 'What it is made of', body: <Rows rows={[
        ['Morpho Blue', 'The official contract on Ink. It holds every market, and nobody can change a market once it exists.'],
        ['Two vaults', <><b>Core</b> lends against ETH, kBTC and a little kHYPE. <b>Stocks</b> lends against wSPYx, wQQQx and wNVDAx.</>],
        [`${BRAND} code`, 'A liquidator and a leverage router. Both are new and unaudited.'],
      ]} /> },
      { id: 'isolated', title: 'Isolated markets', body: <p>Each collateral has its own market. If a loan goes bad, only lenders in that market share the loss. A vault depositor is exposed to every market the vault lends to, up to its cap.</p> },
    ],
  },
  {
    slug: 'getting-started', group: 'Start', title: 'Getting started',
    lead: 'You need a wallet, a little ETH on Ink for gas, and either USDT0 to lend or collateral to borrow against.',
    sections: [
      { id: 'steps', title: 'Steps', body: <Grid head={['Step', 'What to do']} rows={[
        ['1. Connect', 'Click Connect wallet. The app adds Ink to your wallet for you.'],
        ['2. Bring funds', <>Bridge from another chain on <Link className="link" to="/swap">Swap</Link>.</>],
        ['3. Lend or borrow', <>Deposit on <Link className="link" to="/earn">Earn</Link>, or open a market on <Link className="link" to="/borrow">Borrow</Link>.</>],
      ]} /> },
      { id: 'network', title: 'Network', body: <Rows rows={[
        ['Chain ID', '57073'], ['Gas token', 'ETH'], ['RPC', <M>{inkChain.rpcUrls.default.http[0]}</M>],
        ['Explorer', <a className="link" href={EXPLORER} target="_blank" rel="noreferrer">explorer.inkonchain.com</a>],
      ]} /> },
    ],
  },
  {
    slug: 'lend', group: 'Using the app', title: 'Lending',
    lead: 'Supply USDT0 through a vault, or straight into one market.',
    sections: [
      { id: 'vaults', title: 'Vaults', body: <Grid head={['Market', 'Vault', 'Cap']} rows={[
        ['WETH', 'Core', '125,000 USDT0'], ['kBTC', 'Core', '50,000 USDT0'], ['kHYPE', 'Core', '2,000 USDT0'],
        ['wSPYx', 'Stocks', '1,500 USDT0'], ['wNVDAx', 'Stocks', '500 USDT0'], ['wQQQx', 'Stocks', '1,000 USDT0'],
      ]} /> },
      { id: 'yield', title: 'Yield', body: <p>Supply APY = borrow APY × utilization × (1 − fee). With no borrowers it is 0%.</p> },
      { id: 'withdraw', title: 'Withdrawing', body: <p>You can withdraw any USDT0 that is not lent out. When a market is fully borrowed, you wait for repayments or new lenders.</p> },
    ],
  },
  {
    slug: 'borrow', group: 'Using the app', title: 'Borrowing',
    lead: 'Your loan stays open as long as the debt stays under the market’s liquidation LTV (LLTV).',
    sections: [
      { id: 'markets', title: 'Markets', body: <Grid head={['Market', 'LLTV', 'Price']} rows={MARKETS.map((m) => [<b>{m.collateral} / {m.loan}</b>, fmtPct(Number(m.lltv) / 1e18, 1), m.oracleLabel])} /> },
      { id: 'health', title: 'Health factor', body: <p>Health factor = collateral × price × LLTV ÷ debt. At 1.00 the position can be liquidated. The market page shows your liquidation price before you confirm.</p> },
      { id: 'leverage', title: 'Leverage', body: <p>On ETH and kBTC you can open a leveraged position in one transaction. The router flash-borrows USDT0, buys more collateral, posts it and borrows against it. Closing reverses this. You pay the swap cost and the borrow rate.</p> },
    ],
  },
  {
    slug: 'fees', group: 'Using the app', title: 'Fees',
    lead: `${BRAND} charges no fee at launch.`,
    sections: [
      { id: 'all', title: 'What you pay', body: <Grid head={['Action', 'Cost']} rows={[
        ['Lend or withdraw', 'Gas in ETH'], ['Borrow', 'The borrow rate, paid to lenders'], ['Leverage', 'Swap cost and the borrow rate'],
        ['Swap or bridge', 'Relay or LI.FI route fees, shown before you sign'], ['Being liquidated', 'A bonus from your collateral to the liquidator'],
      ]} /> },
      { id: 'later', title: 'Will that change', body: <p>The vault owner can turn on a performance fee later. It would apply to interest only and be visible onchain.</p> },
    ],
  },
  {
    slug: 'rates', group: 'How it works', title: 'Interest rates',
    lead: 'Every market uses Morpho’s adaptive curve.',
    sections: [
      { id: 'curve', title: 'The curve', body: <p>The curve targets 90% utilization. Above it, the rate rises up to four times higher, which pushes borrowers to repay. Below it, the rate drifts down.</p> },
    ],
  },
  {
    slug: 'oracles', group: 'How it works', title: 'Prices',
    lead: 'Each market divides a Chainlink collateral feed by the Chainlink USDT feed.',
    sections: [
      { id: 'contract', title: 'The contract', body: <p>The oracle is Morpho’s own Chainlink adapter, created by its official factory on Ink. Nobody can change it after creation.</p> },
      { id: 'stale', title: 'Old prices', body: <p>The adapter does not check when a price was last updated. If a feed stops, the market keeps using the last value.</p> },
      { id: 'stocks', title: 'Stocks', body: <p>The stock feeds run 24 hours a day on weekdays and stop on weekends. Prices can jump when they resume.</p> },
    ],
  },
  {
    slug: 'liquidations', group: 'How it works', title: 'Liquidations',
    lead: 'Once a position passes its limit, anyone can repay its debt and take collateral at a discount.',
    sections: [
      { id: 'bonus', title: 'The bonus', body: <p>The liquidator receives collateral worth the repaid debt plus a bonus: about 7.4% at 77% LLTV and 12.7% at 62.5%.</p> },
      { id: 'bot', title: 'The bot', body: <p>{BRAND}’s bot checks every borrower each minute. It seizes collateral, sells it for USDT0 and repays the debt in one transaction. Anyone else can liquidate too.</p> },
      { id: 'more', title: 'Risk', body: <p>What can go wrong is on the <Link className="link" to="/risk">Risk page</Link>.</p> },
    ],
  },
  {
    slug: 'contracts', group: 'Reference', title: 'Contracts',
    lead: IS_LIVE ? 'Every contract on Ink mainnet.' : `${BRAND}’s own contracts are not deployed yet. Morpho’s are already live on Ink.`,
    sections: [
      { id: 'core', title: 'Core', body: <Rows rows={[
        ['Morpho Blue', addr('0x857f3EefE8cbda3Bc49367C996cd664A880d3042')], ['Rate model', addr('0x9515407b1512F53388ffE699524100e7270Ee57B')],
        ['Core vault', addr(DEPLOY.vault)], ['Stocks vault', addr(DEPLOY.vaultStocks)],
        ['Leverage router', addr(DEPLOY.leverage)], ['Liquidator', addr(DEPLOY.liquidator)],
      ]} /> },
      { id: 'tokens', title: 'Tokens', body: <Rows rows={[LOAN, ...MARKETS.map((m) => m.collateral)].map((t) => [t, addr(TOKENS[t].address)])} /> },
      { id: 'oracles', title: 'Oracles', body: <Rows rows={MARKETS.map((m) => [`${m.collateral} / ${m.loan}`, addr(DEPLOY.oracles[m.key])])} /> },
    ],
  },
  ...(API_URL ? [{
    slug: 'api', group: 'Reference', title: 'API and AI agents',
    lead: 'Public JSON endpoints and an MCP server. No key needed.',
    sections: [
      { id: 'endpoints', title: 'Endpoints', body: <Grid head={['Endpoint', 'Returns']} rows={[
        [<M>/markets</M>, 'Rates, utilization and prices per market'], [<M>/history/:address</M>, 'A wallet’s transactions'],
        [<M>/vaults/:address</M>, 'Allocation, caps and depositors'], [<M>/liquidations</M>, 'Latest 50 liquidations'],
      ]} /> },
      { id: 'mcp', title: 'MCP', body: <p>Add <M>{API_URL}/mcp</M> as a connector. An agent can read markets and build transactions. Your wallet signs every one.</p> },
    ],
  }] : []),
]
const GROUPS = [...new Set(PAGES.map((p) => p.group))]

export function Docs() {
  const { slug } = useParams()
  const { hash } = useLocation()
  const [cur, setCur] = useState('')
  const nav = useNavigate()
  const i = PAGES.findIndex((p) => p.slug === slug)
  const page = i >= 0 ? PAGES[i] : undefined
  useEffect(() => {
    window.scrollTo(0, 0)
    if (!page) return
    const io = new IntersectionObserver((es) => { const v = es.find((e) => e.isIntersecting); if (v) setCur(v.target.id) }, { rootMargin: '-90px 0px -70% 0px' })
    page.sections.forEach((s) => { const el = document.getElementById(s.id); if (el) io.observe(el) })
    setCur(page.sections[0]?.id ?? '')
    return () => io.disconnect()
  }, [page])
  if (!slug) {
    const h = hash.slice(1)
    const to = PAGES.some((p) => p.slug === h) ? h : 'start'
    return <Navigate to={`/docs/${to}`} replace />
  }
  if (!page) return <Navigate to="/docs/start" replace />
  const prev = PAGES[i - 1], next = PAGES[i + 1]
  return (
    <div className="wrap page docs3">
      <aside className="dside">
        {GROUPS.map((g) => (
          <div key={g} className="dgroup"><p className="dlabel">{g}</p>
            {PAGES.filter((p) => p.group === g).map((p) => <Link key={p.slug} to={`/docs/${p.slug}`} className={p.slug === slug ? 'on' : ''}>{p.title}</Link>)}
          </div>
        ))}
        <div className="dgroup"><p className="dlabel">Elsewhere</p><Link to="/risk">Risk</Link><Link to="/faq">FAQ</Link></div>
      </aside>
      <select className="dpick" value={slug} onChange={(e) => nav(`/docs/${e.target.value}`)} aria-label="Docs page">
        {GROUPS.map((g) => <optgroup key={g} label={g}>{PAGES.filter((p) => p.group === g).map((p) => <option key={p.slug} value={p.slug}>{p.title}</option>)}</optgroup>)}
      </select>
      <article className="dmain">
        <p className="dlabel">{page.group}</p>
        <h1>{page.title}</h1>
        <p className="dlead">{page.lead}</p>
        {page.sections.map((s) => <section key={s.id}><h2 id={s.id}>{s.title}</h2>{s.body}</section>)}
        <nav className="dpn">
          {prev ? <Link to={`/docs/${prev.slug}`}><small>Previous</small>{prev.title}</Link> : <span />}
          {next ? <Link to={`/docs/${next.slug}`} className="r"><small>Next</small>{next.title}</Link> : <span />}
        </nav>
      </article>
      <aside className="dtoc"><p className="dlabel">On this page</p>{page.sections.map((s) => <a key={s.id} href={`#${s.id}`} className={cur === s.id ? 'on' : ''} onClick={(e) => { e.preventDefault(); document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth' }) }}>{s.title}</a>)}</aside>
    </div>
  )
}
