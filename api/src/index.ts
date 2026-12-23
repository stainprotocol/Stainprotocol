import { createPublicClient, defineChain, encodeAbiParameters, encodeFunctionData, parseUnits, fallback, getAddress, http, isAddress, keccak256, parseAbi, type Address, type Hex } from 'viem'

import { BRAND, BRAND_FULL, CHAIN_ID, DEPLOY, EXPLORER, IS_LIVE, LOAN, LOGS_RPC_URL, LOG_RANGE, MARKETS as LISTED, MULTICALL3, RPC_URL, TOKENS, VAULTS as LISTED_VAULTS, ZERO, oracleOf } from '../../shared/ink'

export interface Env { STATE: KVNamespace; RPC?: string; LOGS_RPC?: string; APP_URL?: string; BOT_URL?: string; OPS_WALLET?: string; TG_TOKEN?: string; TG_SECRET?: string }

const chain = defineChain({
  id: CHAIN_ID,
  name: 'Ink',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
  contracts: { multicall3: { address: MULTICALL3 } },
})

const MORPHO = (DEPLOY.morpho || ZERO) as Address
const IRM = (DEPLOY.irm || ZERO) as Address
const LOAN_TOKEN: Address = TOKENS[LOAN].address
const VAULTS = LISTED_VAULTS.map((v) => ({ ...v, address: (v.address || ZERO) as Address }))
const VAULT_ADDRS = VAULTS.map((v) => v.address)
const EXCLUDE = new Set([MORPHO, ...VAULT_ADDRS, DEPLOY.liquidator, DEPLOY.leverage, ZERO].map((a) => a.toLowerCase()))
const MAX_CHUNKS = 30
const EVENTS_PER_ACCOUNT = 100

const MARKETS = LISTED.map((m) => ({ key: m.collateral as string, collateral: TOKENS[m.collateral].address as Address, oracle: oracleOf(m.key) as Address, lltv: m.lltv, decimals: TOKENS[m.collateral].decimals as number }))
type Mkt = (typeof MARKETS)[number]
const params = (m: Mkt) => ({ loanToken: LOAN_TOKEN, collateralToken: m.collateral, oracle: m.oracle, irm: IRM, lltv: m.lltv })
const marketId = (m: Mkt) =>
  keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'uint256' }], [LOAN_TOKEN, m.collateral, m.oracle, IRM, m.lltv]))
const IDS = MARKETS.map(marketId)
const BY_ID = new Map(MARKETS.map((m, i) => [IDS[i].toLowerCase(), m]))

const morphoAbi = parseAbi([
  'function position(bytes32 id, address user) view returns (uint256 supplyShares, uint128 borrowShares, uint128 collateral)',
  'function market(bytes32 id) view returns (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee)',
])
const irmAbi = parseAbi([
  'struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }',
  'struct Market { uint128 totalSupplyAssets; uint128 totalSupplyShares; uint128 totalBorrowAssets; uint128 totalBorrowShares; uint128 lastUpdate; uint128 fee; }',
  'function borrowRateView(MarketParams marketParams, Market market) view returns (uint256)',
])
const vaultAbi = parseAbi(['function balanceOf(address) view returns (uint256)', 'function totalAssets() view returns (uint256)', 'function totalSupply() view returns (uint256)'])
const oracleAbi = parseAbi(['function price() view returns (uint256)'])

type Ev = { type: string; market: string; amount: number; token: string; tx: string; time: number; block: number }
type Liq = { market: string; borrower: string; liquidator: string; repaid: number; seized: string; tx: string; block: string }
type State = { lastBlock: string; events: Record<string, Ev[]>; liqs: Liq[] }

const client = (env: Env) =>
  createPublicClient({ chain, transport: env.RPC ? http(env.RPC) : fallback([http(RPC_URL), http(LOGS_RPC_URL)], { retryCount: 2 }) })

async function loadState(env: Env): Promise<State> {
  return ((await env.STATE.get('state', 'json')) as State | null) ?? { lastBlock: String(DEPLOY.startBlock - 1), events: {}, liqs: [] }
}

const morphoEvents = parseAbi([
  'event Supply(bytes32 indexed id, address indexed caller, address indexed onBehalf, uint256 assets, uint256 shares)',
  'event Withdraw(bytes32 indexed id, address caller, address indexed onBehalf, address indexed receiver, uint256 assets, uint256 shares)',
  'event Borrow(bytes32 indexed id, address caller, address indexed onBehalf, address indexed receiver, uint256 assets, uint256 shares)',
  'event Repay(bytes32 indexed id, address indexed caller, address indexed onBehalf, uint256 assets, uint256 shares)',
  'event SupplyCollateral(bytes32 indexed id, address indexed caller, address indexed onBehalf, uint256 assets)',
  'event WithdrawCollateral(bytes32 indexed id, address caller, address indexed onBehalf, address indexed receiver, uint256 assets)',
  'event Liquidate(bytes32 indexed id, address indexed caller, address indexed borrower, uint256 repaidAssets, uint256 repaidShares, uint256 seizedAssets, uint256 badDebtAssets, uint256 badDebtShares)',
])
const vaultEvents = parseAbi([
  'event Deposit(address indexed sender, address indexed owner, uint256 assets, uint256 shares)',
  'event Withdraw(address indexed sender, address indexed receiver, address indexed owner, uint256 assets, uint256 shares)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
])
const LABEL: Record<string, string> = { Supply: 'Supply', Withdraw: 'Withdraw', Borrow: 'Borrow', Repay: 'Repay', SupplyCollateral: 'Add collateral', WithdrawCollateral: 'Remove collateral' }

/** Reads new Morpho and vault logs in fixed ranges and files them per wallet. */
async function index(env: Env) {
  if (!IS_LIVE) return
  const pc = client(env)
  const lc = createPublicClient({ chain, transport: http(env.LOGS_RPC ?? LOGS_RPC_URL, { retryCount: 2 }) })
  const st = await loadState(env)
  const head = await pc.getBlock()
  const push = (who: string, ev?: Ev) => {
    const a = who.toLowerCase()
    if (EXCLUDE.has(a)) return
    st.events[a] ??= []
    if (ev) st.events[a] = [ev, ...st.events[a]].slice(0, EVENTS_PER_ACCOUNT)
  }
  // Ink produces one block per second, so event times follow from the block distance.
  const at = (block: bigint) => Number(head.timestamp - (head.number - block))
  for (let i = 0; i < MAX_CHUNKS; i++) {
    const fromBlock = BigInt(st.lastBlock) + 1n
    if (fromBlock > head.number) break
    const toBlock = fromBlock + LOG_RANGE - 1n < head.number ? fromBlock + LOG_RANGE - 1n : head.number
    const [morpho, vaults] = await Promise.all([
      lc.getLogs({ address: MORPHO, events: morphoEvents, fromBlock, toBlock, strict: true }),
      lc.getLogs({ address: VAULT_ADDRS, events: vaultEvents, fromBlock, toBlock, strict: true }),
    ])
    const logs = [...morpho, ...vaults].sort((a, b) => Number(a.blockNumber - b.blockNumber) || a.logIndex - b.logIndex)
    for (const l of logs) {
      const base = { tx: l.transactionHash, time: at(l.blockNumber), block: Number(l.blockNumber) }
      if (l.eventName === 'Transfer') { push(l.args.to); continue }
      if (!('id' in l.args)) {
        const v = VAULTS.find((x) => x.address.toLowerCase() === l.address.toLowerCase())!
        push(l.args.owner, { type: l.eventName === 'Deposit' ? 'Vault deposit' : 'Vault withdraw', market: `${v.label} vault`, amount: Number(l.args.assets) / 1e6, token: LOAN, ...base })
        continue
      }
      const m = BY_ID.get(l.args.id.toLowerCase())
      if (!m) continue
      const market = `${m.key}/${LOAN}`
      if (l.eventName === 'Liquidate') {
        const a = l.args as { caller: Address; borrower: Address; repaidAssets: bigint; seizedAssets: bigint }
        push(a.borrower, { type: 'Collateral seized', market, amount: Number(a.seizedAssets) / 10 ** m.decimals, token: m.key, ...base })
        push(a.borrower, { type: 'Liquidated', market, amount: Number(a.repaidAssets) / 1e6, token: LOAN, ...base })
        st.liqs.unshift({ market: m.key, borrower: a.borrower.toLowerCase(), liquidator: a.caller.toLowerCase(), repaid: Number(a.repaidAssets) / 1e6, seized: a.seizedAssets.toString(), tx: l.transactionHash, block: l.blockNumber.toString() })
        continue
      }
      const a = l.args as { onBehalf: Address; assets: bigint }
      const coll = l.eventName.endsWith('Collateral')
      push(a.onBehalf, { type: LABEL[l.eventName], market, amount: Number(a.assets) / 10 ** (coll ? m.decimals : 6), token: coll ? m.key : LOAN, ...base })
    }
    st.lastBlock = toBlock.toString()
  }
  st.liqs = st.liqs.slice(0, 50)
  await env.STATE.put('state', JSON.stringify(st))
}

async function markets(env: Env) {
  const pc = client(env)
  return Promise.all(MARKETS.map(async (m, i) => {
    const mk = await pc.readContract({ address: MORPHO, abi: morphoAbi, functionName: 'market', args: [IDS[i]] })
    const [tsa, tss, tba, tbs, lu, fee] = mk
    const [rate, px] = await Promise.all([
      lu > 0n ? pc.readContract({ address: IRM, abi: irmAbi, functionName: 'borrowRateView', args: [params(m), { totalSupplyAssets: tsa, totalSupplyShares: tss, totalBorrowAssets: tba, totalBorrowShares: tbs, lastUpdate: lu, fee }] }).catch(() => 0n) : 0n,
      pc.readContract({ address: m.oracle, abi: oracleAbi, functionName: 'price' }).catch(() => 0n),
    ])
    const util = tsa > 0n ? Number(tba) / Number(tsa) : 0
    const borrowApy = Math.expm1((Number(rate) / 1e18) * 31_536_000)
    return {
      market: `${m.key}/${LOAN}`, id: IDS[i], params: { ...params(m), lltv: m.lltv.toString() },
      lltv: Number(m.lltv) / 1e18, totalSupplyUsd: Number(tsa) / 1e6, totalBorrowUsd: Number(tba) / 1e6, utilization: util,
      borrowApy, supplyApy: borrowApy * util * (1 - Number(fee) / 1e18),
      collateralPriceUsd: px > 0n ? (Number(px) / 1e36) * 10 ** (m.decimals - 6) : null,
    }
  }))
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type, mcp-session-id, mcp-protocol-version, accept' }
const json = (d: unknown, status = 200, maxAge = 30) => Response.json(d, { status, headers: { ...CORS, 'cache-control': `max-age=${maxAge}` } })

const txAbi = parseAbi([
  'struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }',
  'function supplyCollateral(MarketParams marketParams, uint256 assets, address onBehalf, bytes data)',
  'function withdrawCollateral(MarketParams marketParams, uint256 assets, address onBehalf, address receiver)',
  'function borrow(MarketParams marketParams, uint256 assets, uint256 shares, address onBehalf, address receiver) returns (uint256, uint256)',
  'function repay(MarketParams marketParams, uint256 assets, uint256 shares, address onBehalf, bytes data) returns (uint256, uint256)',
  'function deposit(uint256 assets, address receiver) returns (uint256)',
  'function withdraw(uint256 assets, address receiver, address owner) returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
])
const MARKET_KEYS = MARKETS.map((m) => m.key)
const MCP_TOOLS = [
  { name: 'get_markets', description: `List every ${BRAND_FULL} market on Ink (chain 57073): LLTV, total supply/borrow in USD, utilization, borrow and supply APY, collateral oracle price.`, inputSchema: { type: 'object', properties: {} } },
  { name: 'get_position', description: `Read a wallet's ${BRAND_FULL} positions: vault deposit, and per market collateral, debt and health factor (liquidatable below 1).`, inputSchema: { type: 'object', properties: { address: { type: 'string', description: '0x wallet address' } }, required: ['address'] } },
  {
    name: 'build_transaction',
    description: `Build unsigned transactions (to, data, value) for a ${BRAND_FULL} action. The server never signs. Steps must be sent in order from the given account. Amounts are human units (USDT0 for vault_deposit/vault_withdraw/borrow/repay, collateral token for supply_collateral/withdraw_collateral).`,
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['vault_deposit', 'vault_withdraw', 'supply_collateral', 'withdraw_collateral', 'borrow', 'repay'] },
        market: { type: 'string', enum: MARKET_KEYS, description: 'Collateral market (not needed for vault actions)' },
        vault: { type: 'string', enum: ['core', 'stocks'], description: 'Vault for vault actions (default core)' },
        amount: { type: 'string', description: 'Amount in token units, e.g. "100.5"' },
        account: { type: 'string', description: 'Wallet that will sign' },
      },
      required: ['action', 'amount', 'account'],
    },
  },
  {
    name: 'get_swap_quote',
    description: 'Quote a swap on Ink or a bridge into/out of Ink via Relay and LI.FI, best route first. Returns unsigned transactions for `account` to sign on the source chain. Use 0x0000000000000000000000000000000000000000 for the native token. Amount is in base units (e.g. "100000000" for 100 USDC).',
    inputSchema: {
      type: 'object',
      properties: {
        fromChain: { type: 'number', description: 'Source chain id, e.g. 8453 Base, 42161 Arbitrum, 1 Ethereum, 57073 Ink' },
        toChain: { type: 'number', description: 'Destination chain id (default 57073)' },
        fromToken: { type: 'string' }, toToken: { type: 'string' },
        amount: { type: 'string', description: 'Amount in base units' },
        account: { type: 'string', description: 'Wallet that will sign and receive' },
      },
      required: ['fromChain', 'fromToken', 'toToken', 'amount', 'account'],
    },
  },
]

async function swapQuote(a: Record<string, string>) {
  if (!isAddress(a.account ?? '') || !isAddress(a.fromToken ?? '') || !isAddress(a.toToken ?? '')) throw new Error('account, fromToken and toToken must be addresses')
  if (!/^\d+$/.test(String(a.amount))) throw new Error('amount must be base units')
  const fromChain = Number(a.fromChain), toChain = Number(a.toChain ?? CHAIN_ID)
  const u = new URL('https://li.quest/v1/quote')
  Object.entries({ fromChain, toChain, fromToken: a.fromToken, toToken: a.toToken, fromAmount: a.amount, fromAddress: a.account, toAddress: a.account, slippage: 0.005, integrator: BRAND.toLowerCase() }).forEach(([k, v]) => u.searchParams.set(k, String(v)))
  const [relay, lifi] = await Promise.allSettled([
    fetch('https://api.relay.link/quote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ user: a.account, recipient: a.account, originChainId: fromChain, destinationChainId: toChain, originCurrency: a.fromToken, destinationCurrency: a.toToken, amount: String(a.amount), tradeType: 'EXACT_INPUT' }) })
      .then((r) => r.json() as Promise<any>).then((d) => {
        if (!d.steps) throw new Error(d.message ?? 'no route')
        return { provider: 'Relay', toAmount: d.details.currencyOut.amount as string, seconds: d.details.timeEstimate, steps: d.steps.flatMap((s: any) => s.items.map((it: any) => ({ description: s.description ?? s.id, chainId: it.data.chainId, to: it.data.to, data: it.data.data, value: it.data.value ?? '0' }))) }
      }),
    fetch(u).then((r) => r.json() as Promise<any>).then((d) => {
      if (!d.transactionRequest) throw new Error(d.message ?? 'no route')
      const tr = d.transactionRequest
      const steps = []
      if (BigInt(a.fromToken) !== 0n && d.estimate.approvalAddress) steps.push({ description: `Approve ${d.estimate.approvalAddress} (skip if allowance is enough)`, chainId: fromChain, to: a.fromToken, data: encodeFunctionData({ abi: parseAbi(['function approve(address,uint256)']), functionName: 'approve', args: [d.estimate.approvalAddress, BigInt(a.amount)] }), value: '0' })
      steps.push({ description: `Execute via ${d.toolDetails?.name ?? d.tool}`, chainId: Number(tr.chainId ?? fromChain), to: tr.to, data: tr.data, value: BigInt(tr.value ?? 0).toString() })
      return { provider: 'LI.FI', toAmount: d.estimate.toAmount as string, seconds: d.estimate.executionDuration, steps }
    }),
  ])
  const quotes = [relay, lifi].flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])).sort((x, y) => (BigInt(y.toAmount) > BigInt(x.toAmount) ? 1 : -1))
  if (!quotes.length) throw new Error(`No route: ${[relay, lifi].map((r) => (r.status === 'rejected' ? String(r.reason?.message ?? r.reason) : '')).join('; ')}`)
  const errors = [relay, lifi].flatMap((r, i) => (r.status === 'rejected' ? [`${i ? 'LI.FI' : 'Relay'}: ${String(r.reason?.message ?? r.reason).slice(0, 160)}`] : []))
  return { fromChain, toChain, quotes, ...(errors.length ? { errors } : {}) }
}

async function position(env: Env, address: Address) {
  const pc = client(env)
  const [vaults, rows] = await Promise.all([
    Promise.all(VAULTS.map(async (v) => {
      const [bal, ta, ts] = await Promise.all([
        pc.readContract({ address: v.address, abi: vaultAbi, functionName: 'balanceOf', args: [address] }),
        pc.readContract({ address: v.address, abi: vaultAbi, functionName: 'totalAssets' }),
        pc.readContract({ address: v.address, abi: vaultAbi, functionName: 'totalSupply' }),
      ])
      return { vault: v.key, deposit: ts > 0n ? Number((bal * ta) / ts) / 1e6 : 0 }
    })),
    Promise.all(MARKETS.map(async (m, i) => {
      const [[ss, bs, col], mk, px] = await Promise.all([
        pc.readContract({ address: MORPHO, abi: morphoAbi, functionName: 'position', args: [IDS[i], address] }),
        pc.readContract({ address: MORPHO, abi: morphoAbi, functionName: 'market', args: [IDS[i]] }),
        pc.readContract({ address: m.oracle, abi: oracleAbi, functionName: 'price' }).catch(() => 0n),
      ])
      const debt = (bs * (mk[2] + 1n) + mk[3] + 1_000_000n - 1n) / (mk[3] + 1_000_000n)
      const maxBorrow = (((col * px) / 10n ** 36n) * m.lltv) / 10n ** 18n
      return { market: `${m.key}/${LOAN}`, collateral: Number(col) / 10 ** m.decimals, supplied: Number((ss * (mk[0] + 1n)) / (mk[1] + 1_000_000n)) / 1e6, debt: Number(debt) / 1e6, maxBorrow: Number(maxBorrow) / 1e6, healthFactor: debt > 0n && px > 0n ? Number((maxBorrow * 10_000n) / debt) / 10_000 : null }
    })),
  ])
  return { address, loanAsset: LOAN, vaults, markets: rows.filter((r) => r.collateral || r.supplied || r.debt) }
}

function buildTx(a: { action: string; market?: string; vault?: string; amount: string; account: string }) {
  if (!isAddress(a.account)) throw new Error('account must be an address')
  const account = getAddress(a.account)
  const vaultAction = a.action.startsWith('vault_')
  const v = VAULTS.find((x) => x.key === (a.vault ?? 'core'))
  if (!v) throw new Error('vault must be core or stocks')
  const V = v.address
  const vName = `${BRAND} ${v.label}`
  const m = MARKETS.find((x) => x.key.toLowerCase() === (a.market ?? '').toLowerCase())
  if (!vaultAction && !m) throw new Error(`market must be one of ${MARKET_KEYS.join(', ')}`)
  const loan = () => parseUnits(a.amount, 6)
  const coll = () => parseUnits(a.amount, m!.decimals)
  const step = (to: Address, data: Hex, description: string) => ({ to, data, value: '0', description })
  const approve = (token: Address, spender: Address, amt: bigint, sym: string) => step(token, encodeFunctionData({ abi: txAbi, functionName: 'approve', args: [spender, amt] }), `Approve ${a.amount} ${sym}`)
  switch (a.action) {
    case 'vault_deposit': return [approve(LOAN_TOKEN, V, loan(), LOAN), step(V, encodeFunctionData({ abi: txAbi, functionName: 'deposit', args: [loan(), account] }), `Deposit ${a.amount} ${LOAN} into ${vName}`)]
    case 'vault_withdraw': return [step(V, encodeFunctionData({ abi: txAbi, functionName: 'withdraw', args: [loan(), account, account] }), `Withdraw ${a.amount} ${LOAN} from ${vName}`)]
    case 'supply_collateral': return [approve(m!.collateral, MORPHO, coll(), m!.key), step(MORPHO, encodeFunctionData({ abi: txAbi, functionName: 'supplyCollateral', args: [params(m!), coll(), account, '0x'] }), `Post ${a.amount} ${m!.key} as collateral`)]
    case 'withdraw_collateral': return [step(MORPHO, encodeFunctionData({ abi: txAbi, functionName: 'withdrawCollateral', args: [params(m!), coll(), account, account] }), `Withdraw ${a.amount} ${m!.key} collateral`)]
    case 'borrow': return [step(MORPHO, encodeFunctionData({ abi: txAbi, functionName: 'borrow', args: [params(m!), loan(), 0n, account, account] }), `Borrow ${a.amount} ${LOAN} against ${m!.key}`)]
    case 'repay': return [approve(LOAN_TOKEN, MORPHO, loan(), LOAN), step(MORPHO, encodeFunctionData({ abi: txAbi, functionName: 'repay', args: [params(m!), loan(), 0n, account, '0x'] }), `Repay ${a.amount} ${LOAN} in ${m!.key} market`)]
  }
  throw new Error('unknown action')
}

async function mcpCall(env: Env, name: string, args: Record<string, string>) {
  if (name === 'get_swap_quote') return swapQuote(args)
  if (!IS_LIVE) throw new Error('contracts are not deployed yet')
  if (name === 'get_markets') return { chainId: CHAIN_ID, morpho: MORPHO, vaults: VAULTS.map(({ key, address }) => ({ key, address })), markets: await markets(env) }
  if (name === 'get_position') { if (!isAddress(args.address ?? '')) throw new Error('address required'); return position(env, getAddress(args.address)) }
  if (name === 'build_transaction') return { chainId: CHAIN_ID, steps: buildTx(args as never) }
  throw new Error(`unknown tool ${name}`)
}

const mmAbi = parseAbi([
  'function name() view returns (string)',
  'function totalAssets() view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function fee() view returns (uint96)',
  'function owner() view returns (address)',
  'function curator() view returns (address)',
  'function timelock() view returns (uint256)',
  'function withdrawQueueLength() view returns (uint256)',
  'function withdrawQueue(uint256) view returns (bytes32)',
  'function config(bytes32) view returns (uint184 cap, bool enabled, uint64 removableAt)',
  'function balanceOf(address) view returns (uint256)',
])

async function vaultInfo(env: Env, vault: Address) {
  const pc = client(env)
  const [name, ta, ts, fee, owner, curator, timelock, qn, ms] = await Promise.all([
    pc.readContract({ address: vault, abi: mmAbi, functionName: 'name' }),
    pc.readContract({ address: vault, abi: mmAbi, functionName: 'totalAssets' }),
    pc.readContract({ address: vault, abi: mmAbi, functionName: 'totalSupply' }),
    pc.readContract({ address: vault, abi: mmAbi, functionName: 'fee' }),
    pc.readContract({ address: vault, abi: mmAbi, functionName: 'owner' }),
    pc.readContract({ address: vault, abi: mmAbi, functionName: 'curator' }),
    pc.readContract({ address: vault, abi: mmAbi, functionName: 'timelock' }),
    pc.readContract({ address: vault, abi: mmAbi, functionName: 'withdrawQueueLength' }),
    markets(env),
  ])
  const ids = await Promise.all(Array.from({ length: Number(qn) }, (_, i) => pc.readContract({ address: vault, abi: mmAbi, functionName: 'withdrawQueue', args: [BigInt(i)] })))
  const alloc = await Promise.all(ids.map(async (id) => {
    const [[ss], cfg, mk] = await Promise.all([
      pc.readContract({ address: MORPHO, abi: morphoAbi, functionName: 'position', args: [id, vault] }),
      pc.readContract({ address: vault, abi: mmAbi, functionName: 'config', args: [id] }),
      pc.readContract({ address: MORPHO, abi: morphoAbi, functionName: 'market', args: [id] }),
    ])
    const m = ms.find((x) => x.id.toLowerCase() === id.toLowerCase())
    const assets = Number((ss * (mk[0] + 1n)) / (mk[1] + 1_000_000n)) / 1e6
    return { market: m?.market ?? id, id, assets, cap: Number(cfg[0]) / 1e6, supplyApy: m?.supplyApy ?? 0, utilization: m?.utilization ?? 0 }
  }))
  const total = Number(ta) / 1e6
  const apy = total > 0 ? alloc.reduce((a, r) => a + r.assets * r.supplyApy, 0) / total * (1 - Number(fee) / 1e18) : 0
  const users = Object.keys((await loadState(env)).events) as Address[]
  const bals = users.length ? await pc.multicall({ contracts: users.map((u) => ({ address: vault, abi: mmAbi, functionName: 'balanceOf', args: [u] }) as const), allowFailure: false }) : []
  const depositors = users.map((u, i) => ({ address: u, assets: ts > 0n ? Number((bals[i] * ta) / ts) / 1e6 : 0 })).filter((d) => d.assets >= 0.01).sort((a, b) => b.assets - a.assets)
  return { address: vault, name, totalAssetsUsd: total, apy, fee: Number(fee) / 1e18, owner, curator, timelockSec: Number(timelock), idleUsd: Math.max(0, total - alloc.reduce((a, r) => a + r.assets, 0)), allocation: alloc, depositorCount: depositors.length, depositors: depositors.slice(0, 50) }
}

type Snap = [number, number, number, number, number | null]
const CHART_MAX = 30 * 144
async function snapshotCharts(env: Env) {
  if (!IS_LIVE) return
  const ms = await markets(env)
  const t = Math.floor(Date.now() / 1000)
  await Promise.all(ms.map(async (m) => {
    const key = `chart:${m.market.split('/')[0]}`
    const cur = ((await env.STATE.get(key, 'json')) as Snap[] | null) ?? []
    if (cur.length && t - cur[cur.length - 1][0] < 300) return
    cur.push([t, +m.supplyApy.toFixed(6), +m.borrowApy.toFixed(6), +m.utilization.toFixed(5), m.collateralPriceUsd === null ? null : +m.collateralPriceUsd.toPrecision(8)])
    await env.STATE.put(key, JSON.stringify(cur.slice(-CHART_MAX)))
  }))
  await Promise.all(VAULT_ADDRS.map(async (v) => {
    const key = `vchart:${v.toLowerCase()}`
    const cur = ((await env.STATE.get(key, 'json')) as [number, number, number][] | null) ?? []
    if (cur.length && t - cur[cur.length - 1][0] < 300) return
    const info = await vaultInfo(env, v)
    cur.push([t, +info.apy.toFixed(6), +info.totalAssetsUsd.toFixed(2)])
    await env.STATE.put(key, JSON.stringify(cur.slice(-CHART_MAX)))
  }))
}

type TgState = { chats: Record<string, { addrs: string[]; sent: Record<string, { lvl: number; at: number }> }>; liqBlock?: string; daily?: string }
const TG_WARN = 1.15, TG_CRIT = 1.05
async function tgSend(env: Env, chat: string | number, text: string) {
  if (!env.TG_TOKEN) return
  await fetch(`https://api.telegram.org/bot${env.TG_TOKEN}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }) })
}
const appLink = (env: Env, path: string) => (env.APP_URL ? `\n\n${env.APP_URL}${path}` : '')
const tgLoad = async (env: Env) => ((await env.STATE.get('tg', 'json')) as TgState | null) ?? { chats: {} }
const shortA = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`

async function tgUpdate(env: Env, u: any) {
  const msg = u.message
  if (!msg?.text) return
  const chat = String(msg.chat.id)
  const [cmd, arg] = msg.text.trim().split(/\s+/)
  const st = await tgLoad(env)
  const c = (st.chats[chat] ??= { addrs: [], sent: {} })
  const help = BRAND_FULL + ' health alerts.\n\n/watch 0x… — get alerts when a wallet\'s health factor drops below 1.15 (warning) or 1.05 (critical)\n/unwatch 0x… — stop alerts\n/status — current health of watched wallets\n\nYou also get a message if a watched wallet is liquidated, and a daily summary at 08:00 WIB.'
  if (cmd.startsWith('/watch')) {
    if (!arg || !isAddress(arg)) return tgSend(env, chat, 'Send: /watch 0xYourWallet')
    if (c.addrs.length >= 5) return tgSend(env, chat, 'Up to 5 wallets per chat.')
    if (!c.addrs.includes(arg.toLowerCase())) c.addrs.push(arg.toLowerCase())
    await env.STATE.put('tg', JSON.stringify(st))
    return tgSend(env, chat, `Watching ${shortA(arg)}. Checked every 10 minutes.`)
  }
  if (cmd.startsWith('/unwatch')) {
    c.addrs = c.addrs.filter((a) => a !== arg?.toLowerCase())
    if (!c.addrs.length) delete st.chats[chat]
    await env.STATE.put('tg', JSON.stringify(st))
    return tgSend(env, chat, 'Removed.')
  }
  if (cmd.startsWith('/status')) {
    if (!c.addrs.length) return tgSend(env, chat, 'No wallets yet. Send /watch 0x…')
    const lines = await Promise.all(c.addrs.map(async (a) => {
      const p = await position(env, getAddress(a))
      const rows = p.markets.filter((r) => r.debt > 0)
      return `<b>${shortA(a)}</b>\n` + (rows.length ? rows.map((r) => `${r.market}: health ${r.healthFactor?.toFixed(2)} · debt ${r.debt.toFixed(2)} ${LOAN}`).join('\n') : 'No open borrows')
    }))
    return tgSend(env, chat, lines.join('\n\n'))
  }
  return tgSend(env, chat, help)
}

async function tgAlerts(env: Env) {
  if (!env.TG_TOKEN || !IS_LIVE) return
  const st = await tgLoad(env)
  const now = Date.now()
  let dirty = false
  const pos = new Map<string, Awaited<ReturnType<typeof position>>>()
  for (const [chat, c] of Object.entries(st.chats)) {
    for (const a of c.addrs) {
      if (!pos.has(a)) pos.set(a, await position(env, getAddress(a)))
      for (const r of pos.get(a)!.markets) {
        const k = `${a}:${r.market}`
        const hf = r.healthFactor
        const lvl = hf === null ? 0 : hf < TG_CRIT ? 2 : hf < TG_WARN ? 1 : 0
        const prev = c.sent[k]
        if (lvl === 0) { if (prev) { delete c.sent[k]; dirty = true } continue }
        if (prev && prev.lvl >= lvl && now - prev.at < 6 * 3600_000) continue
        await tgSend(env, chat, `${lvl === 2 ? '🔴 Critical' : '🟠 Warning'}: ${shortA(a)} on <b>${r.market}</b>\nHealth factor <b>${hf!.toFixed(3)}</b> (liquidation at 1.00)\nDebt ${r.debt.toFixed(2)} ${LOAN} · collateral ${r.collateral.toPrecision(6)}\n\nRepay or add collateral.${appLink(env, '/portfolio')}`)
        c.sent[k] = { lvl, at: now }
        dirty = true
      }
    }
  }
  const liqs = (await loadState(env)).liqs
  const maxBlock = liqs.reduce((m, l) => (BigInt(l.block) > m ? BigInt(l.block) : m), 0n)
  if (st.liqBlock === undefined) { st.liqBlock = maxBlock.toString(); dirty = true }
  else if (maxBlock > BigInt(st.liqBlock)) {
    const fresh = liqs.filter((l) => BigInt(l.block) > BigInt(st.liqBlock!))
    for (const [chat, c] of Object.entries(st.chats)) for (const l of fresh) {
      if (!c.addrs.includes(l.borrower.toLowerCase())) continue
      await tgSend(env, chat, `⚠️ <b>Liquidated</b>: ${shortA(l.borrower)} on <b>${l.market}/${LOAN}</b>\nDebt repaid ${l.repaid.toFixed(2)} ${LOAN} by a liquidator, part of your collateral was seized.\n${EXPLORER}/tx/${l.tx}${appLink(env, '/portfolio')}`)
    }
    st.liqBlock = maxBlock.toString()
    dirty = true
  }
  const d = new Date(now + 7 * 3600_000)
  const today = d.toISOString().slice(0, 10)
  if (d.getUTCHours() >= 8 && st.daily !== today) {
    st.daily = today
    dirty = true
    for (const [chat, c] of Object.entries(st.chats)) {
      const lines = c.addrs.map((a) => {
        const p = pos.get(a)!
        const rows = p.markets.filter((r) => r.debt > 0 || r.supplied > 0)
        const vault = p.vaults.reduce((t, v) => t + v.deposit, 0)
        const body = rows.map((r) => r.debt > 0 ? `${r.market}: health <b>${r.healthFactor?.toFixed(2)}</b> · debt ${r.debt.toFixed(2)} ${LOAN}` : `${r.market}: supplied ${r.supplied.toFixed(2)} ${LOAN}`)
        if (vault > 0) body.push(`Vaults: ${vault.toFixed(2)} ${LOAN}`)
        return `<b>${shortA(a)}</b>\n${body.join('\n') || 'No open positions'}`
      })
      if (lines.length) await tgSend(env, chat, `☀️ <b>Daily ${BRAND} summary</b>\n\n${lines.join('\n\n')}${appLink(env, '/portfolio')}`)
    }
  }
  if (dirty) await env.STATE.put('tg', JSON.stringify(st))
}

async function mcp(req: Request, env: Env) {
  if (req.method !== 'POST') return json({ error: 'MCP endpoint: POST JSON-RPC (Streamable HTTP, stateless)' }, 405, 0)
  const body = (await req.json().catch(() => null)) as unknown
  type Msg = { jsonrpc: '2.0'; id?: string | number; method: string; params?: Record<string, any> }
  const one = async (m: Msg) => {
    if (m.id === undefined) return null
    const ok = (result: unknown) => ({ jsonrpc: '2.0', id: m.id, result })
    try {
      if (m.method === 'initialize') return ok({ protocolVersion: m.params?.protocolVersion ?? '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: BRAND.toLowerCase(), version: '1.0.0' }, instructions: `${BRAND_FULL} is a Morpho Blue lending market on Ink (chain 57073). Read markets and positions, then build unsigned transactions for the user's wallet to sign.` })
      if (m.method === 'ping') return ok({})
      if (m.method === 'tools/list') return ok({ tools: MCP_TOOLS })
      if (m.method === 'tools/call') {
        try { return ok({ content: [{ type: 'text', text: JSON.stringify(await mcpCall(env, m.params?.name, m.params?.arguments ?? {}), null, 2) }] }) }
        catch (e) { return ok({ content: [{ type: 'text', text: String(e instanceof Error ? e.message : e).slice(0, 300) }], isError: true }) }
      }
      return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } }
    } catch (e) { return { jsonrpc: '2.0', id: m.id, error: { code: -32603, message: String(e).slice(0, 200) } } }
  }
  if (!body) return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400, 0)
  const res = Array.isArray(body) ? (await Promise.all(body.map(one))).filter(Boolean) : await one(body as Msg)
  if (!res || (Array.isArray(res) && !res.length)) return new Response(null, { status: 202, headers: CORS })
  return json(res, 200, 0)
}

const OPS_RE = /oracle|logs|rebalance|fatal|not running/i
async function opsAlerts(env: Env) {
  const ops = env.OPS_WALLET?.toLowerCase()
  if (!env.TG_TOKEN || !env.BOT_URL || !ops || !IS_LIVE) return
  const st = await tgLoad(env)
  const chats = Object.entries(st.chats).filter(([, c]) => c.addrs.includes(ops)).map(([id]) => id)
  if (!chats.length) return
  const bot = (await fetch(env.BOT_URL).then((r) => r.json()).catch(() => null)) as { lastRun?: string; errors?: string[]; fatal?: { error?: string } | null } | null
  const errs = [...(bot?.errors ?? []), ...(bot?.fatal?.error ? [`fatal: ${bot.fatal.error}`] : [])].filter((e) => OPS_RE.test(e))
  if (!bot || !bot.lastRun || Date.now() - Date.parse(bot.lastRun) > 10 * 60_000) errs.push('liquidation bot not running for 10+ minutes')
  const sent = ((await env.STATE.get('ops:sent', 'json')) as Record<string, number> | null) ?? {}
  const now = Date.now()
  const fresh = errs.filter((e) => !sent[e.slice(0, 80)] || now - sent[e.slice(0, 80)] > 6 * 3600_000)
  if (!fresh.length) return
  for (const e of fresh) sent[e.slice(0, 80)] = now
  for (const k of Object.keys(sent)) if (now - sent[k] > 86_400_000) delete sent[k]
  await env.STATE.put('ops:sent', JSON.stringify(sent))
  const text = `🛠 <b>${BRAND} ops alert</b>\n\n${fresh.map((e) => `• ${e.slice(0, 200).replace(/</g, '&lt;')}`).join('\n')}\n\n${env.BOT_URL}`
  for (const c of chats) await tgSend(env, c, text)
}

export default {
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(index(env).catch((e) => console.error('index failed', e)))
    ctx.waitUntil(snapshotCharts(env).catch((e) => console.error('charts failed', e)))
    ctx.waitUntil(tgAlerts(env).catch((e) => console.error('tg failed', e)))
    ctx.waitUntil(opsAlerts(env).catch((e) => console.error('ops failed', e)))
  },
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(req.url)
    const path = url.pathname.replace(/\/+$/, '') || '/'
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
    try {
      if (path === '/mcp') return await mcp(req, env)
      if (path === '/markets' && IS_LIVE) {
        const cache = (caches as unknown as { default: Cache }).default
        const hit = await cache.match(req)
        if (hit) return hit
        const res = json({ chainId: CHAIN_ID, morpho: MORPHO, vaults: VAULTS.map(({ key, address }) => ({ key, address })), markets: await markets(env) })
        ctx.waitUntil(cache.put(req, res.clone()))
        return res
      }
      if (req.method === 'POST' && env.TG_SECRET && path === `/tg/${env.TG_SECRET}`) {
        ctx.waitUntil(tgUpdate(env, await req.json()).catch((e) => console.error('tg update', e)))
        return json({ ok: true }, 200, 0)
      }
      if (path === '/') return json({ name: `${BRAND_FULL} API`, live: IS_LIVE, endpoints: ['POST /mcp', '/markets', '/liquidations', '/history/:address', '/charts/:market', '/vaults/:address'] }, 200, 300)
      if (!IS_LIVE) return json({ error: 'contracts are not deployed yet' }, 503, 60)
      const st = await loadState(env)
      if (path === '/liquidations') return json({ liquidations: st.liqs }, 200, 60)
      const h = path.match(/^\/history\/(0x[0-9a-fA-F]{40})$/)
      if (h) return json({ address: h[1], events: st.events[h[1].toLowerCase()] ?? [] })
      const vm = path.match(/^\/vaults\/(0x[0-9a-fA-F]{40})$/)
      if (vm) {
        const v = VAULT_ADDRS.find((x) => x.toLowerCase() === vm[1].toLowerCase())
        if (!v) return json({ error: 'unknown vault' }, 404, 60)
        const [info, hist] = await Promise.all([vaultInfo(env, v), env.STATE.get(`vchart:${v.toLowerCase()}`, 'json')])
        return json({ ...info, history: { fields: ['time', 'apy', 'totalAssetsUsd'], points: hist ?? [] } }, 200, 60)
      }
      const c = path.match(/^\/charts\/([A-Za-z]+)$/)
      if (c) {
        const k = MARKETS.find((x) => x.key.toLowerCase() === c[1].toLowerCase())?.key
        if (!k) return json({ error: 'unknown market' }, 404, 60)
        const pts = ((await env.STATE.get(`chart:${k}`, 'json')) as Snap[] | null) ?? []
        return json({ market: `${k}/${LOAN}`, fields: ['time', 'supplyApy', 'borrowApy', 'utilization', 'priceUsd'], points: pts }, 200, 120)
      }
      return json({ error: 'not found' }, 404, 60)
    } catch (e) {
      return json({ error: String(e).slice(0, 200) }, 500, 0)
    }
  },
}
