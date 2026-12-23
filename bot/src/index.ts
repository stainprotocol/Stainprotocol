import { createPublicClient, createWalletClient, defineChain, encodeAbiParameters, fallback, http, keccak256, maxUint256, parseAbi, parseAbiItem, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { CHAIN_ID, DEPLOY, LOAN, LOGS_RPC_URL, LOG_RANGE, MARKETS, MULTICALL3, RPC_URL, TOKENS, VAULTS, oracleOf, type Hop } from '../../shared/ink'

export interface Env {
  STATE: KVNamespace
  BOT_KEY: Hex
  RPC?: string
  LOGS_RPC?: string
}

const chain = defineChain({
  id: CHAIN_ID,
  name: 'Ink',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
  contracts: { multicall3: { address: MULTICALL3 } },
})

const MORPHO = DEPLOY.morpho as Address
const MAX_CHUNKS = 30
// KV free tier allows 1k writes/day, so state is persisted at most every 10 minutes unless something changed.
const PERSIST_MS = 10 * 60_000
const WAD = 10n ** 18n
const ORACLE_SCALE = 10n ** 36n
/** Vaults with less movable liquidity than this are left alone. */
const MIN_REBALANCE = 100n * 10n ** BigInt(TOKENS[LOAN].decimals)

const POOL_KEY = [{ type: 'tuple', components: [{ name: 'currency0', type: 'address' }, { name: 'currency1', type: 'address' }, { name: 'fee', type: 'uint24' }, { name: 'tickSpacing', type: 'int24' }, { name: 'hooks', type: 'address' }] }] as const
const encodeHop = (h: Hop) =>
  'v3' in h
    ? encodeAbiParameters([{ type: 'uint8' }, { type: 'bytes' }], [0, encodeAbiParameters([{ type: 'address' }], [h.v3])])
    : encodeAbiParameters([{ type: 'uint8' }, { type: 'bytes' }], [1, encodeAbiParameters(POOL_KEY, [h.v4])])

const MKTS = MARKETS.map((m) => {
  const params = { loanToken: TOKENS[LOAN].address, collateralToken: TOKENS[m.collateral].address, oracle: oracleOf(m.key), irm: (DEPLOY.irm || oracleOf('')) as Address, lltv: m.lltv }
  const id = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'uint256' }], [params.loanToken, params.collateralToken, params.oracle, params.irm, params.lltv]))
  return { key: m.collateral, params, id, hops: m.exit.map(encodeHop) }
})
const BY_ID = new Map(MKTS.map((m) => [m.id.toLowerCase(), m]))

const MP = 'struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }'
const morphoAbi = parseAbi([
  'function position(bytes32 id, address user) view returns (uint256 supplyShares, uint128 borrowShares, uint128 collateral)',
  'function market(bytes32 id) view returns (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee)',
])
const oracleAbi = parseAbi(['function price() view returns (uint256)'])
const liqAbi = parseAbi([MP, 'function liquidate(MarketParams mp, address borrower, uint256 seizedAssets, uint256 repaidShares, bytes[] hops, uint256 minProfit) returns (uint256)'])
const vaultAbi = parseAbi([
  MP,
  'struct MarketAllocation { MarketParams marketParams; uint256 assets; }',
  'function config(bytes32) view returns (uint184 cap, bool enabled, uint64 removableAt)',
  'function reallocate(MarketAllocation[] allocations)',
])
const borrowEvent = parseAbiItem('event Borrow(bytes32 indexed id, address caller, address indexed onBehalf, address indexed receiver, uint256 assets, uint256 shares)')

const lif = (lltv: bigint) => {
  const v = (WAD * WAD) / (WAD - (3n * (WAD - lltv)) / 10n)
  return v < 1150000000000000000n ? v : 1150000000000000000n
}

type Clients = { pc: ReturnType<typeof createPublicClient>; wc: ReturnType<typeof createWalletClient>; account: ReturnType<typeof privateKeyToAccount> }
type State = { lastBlock: string; borrowers: Record<string, string[]>; lastRun?: string; lastLiq?: unknown[]; lastMove?: unknown; errors?: string[] }

async function indexBorrowers(env: Env, st: State, head: bigint, errors: string[]) {
  const lc = createPublicClient({ chain, transport: http(env.LOGS_RPC ?? LOGS_RPC_URL, { retryCount: 2 }) })
  for (let i = 0; i < MAX_CHUNKS; i++) {
    const from = BigInt(st.lastBlock) + 1n
    if (from > head) return
    const to = from + LOG_RANGE - 1n < head ? from + LOG_RANGE - 1n : head
    try {
      const logs = await lc.getLogs({ address: MORPHO, event: borrowEvent, args: { id: MKTS.map((m) => m.id) }, fromBlock: from, toBlock: to })
      for (const l of logs) {
        const id = l.args.id!.toLowerCase()
        st.borrowers[id] = [...new Set([...(st.borrowers[id] ?? []), l.args.onBehalf!.toLowerCase()])]
      }
      st.lastBlock = to.toString()
    } catch (e) {
      errors.push(`logs: ${String(e).slice(0, 120)}`)
      return
    }
  }
}

async function liquidateUnhealthy({ pc, wc, account }: Clients, st: State, errors: string[]) {
  const done: unknown[] = []
  for (const [id, users] of Object.entries(st.borrowers)) {
    const m = BY_ID.get(id)
    if (!m || !users.length) continue
    const [mk, px] = await Promise.all([
      pc.readContract({ address: MORPHO, abi: morphoAbi, functionName: 'market', args: [m.id] }),
      pc.readContract({ address: m.params.oracle, abi: oracleAbi, functionName: 'price' }).catch((e) => { errors.push(`${m.key} oracle: ${String(e).slice(0, 120)}`); return 0n }),
    ])
    if (px === 0n) continue
    const [, , tba, tbs] = mk
    const positions = await pc.multicall({ contracts: users.map((u) => ({ address: MORPHO, abi: morphoAbi, functionName: 'position', args: [m.id, u as Address] }) as const), allowFailure: false })
    const still: string[] = []
    for (let i = 0; i < users.length; i++) {
      const [, bs, coll] = positions[i]
      if (bs === 0n) continue
      still.push(users[i])
      const borrowed = (bs * (tba + 1n) + (tbs + 1_000_000n) - 1n) / (tbs + 1_000_000n)
      const maxBorrow = (((coll * px) / ORACLE_SCALE) * m.params.lltv) / WAD
      if (borrowed <= maxBorrow) continue
      const seizeFull = (((borrowed * lif(m.params.lltv)) / WAD) * ORACLE_SCALE) / px
      const full: [bigint, bigint] = seizeFull <= coll ? [0n, bs] : [coll, 0n]
      // Thin exits: fall back to partial liquidations when the full size is unprofitable.
      const sizes: [bigint, bigint][] = [full, ...[2n, 4n, 10n].map((d): [bigint, bigint] => (full[0] ? [full[0] / d, 0n] : [0n, bs / d]))]
      let last: unknown
      for (const [seized, shares] of sizes) {
        try {
          const call = { account, address: DEPLOY.liquidator as Address, abi: liqAbi, functionName: 'liquidate', args: [m.params, users[i] as Address, seized, shares, m.hops, 0n] } as const
          // Pool swaps can need more gas than estimated a block earlier.
          const gas = ((await pc.estimateContractGas(call)) * 3n) / 2n
          const hash = await wc.writeContract({ ...call, gas, chain })
          const receipt = await pc.waitForTransactionReceipt({ hash, timeout: 30_000 })
          if (receipt.status !== 'success') throw new Error(`liquidation reverted: ${hash}`)
          done.push({ market: m.key, borrower: users[i], hash, at: new Date().toISOString() })
          last = undefined
          break
        } catch (e) { last = e }
      }
      if (last) errors.push(`${m.key} ${users[i]}: ${String(last).slice(0, 160)}`)
    }
    st.borrowers[id] = still
  }
  return done
}

/**
 * Deposits enter the first market in the supply queue, which would leave the others with nothing to borrow. This
 * spreads each vault's unborrowed liquidity across its markets in proportion to their caps.
 */
async function rebalance({ pc, wc, account }: Clients, vault: Address) {
  const rows = (await Promise.all(MKTS.map(async (m) => {
    const [[cap], [ss], [tsa, tss, tba]] = await Promise.all([
      pc.readContract({ address: vault, abi: vaultAbi, functionName: 'config', args: [m.id] }),
      pc.readContract({ address: MORPHO, abi: morphoAbi, functionName: 'position', args: [m.id, vault] }),
      pc.readContract({ address: MORPHO, abi: morphoAbi, functionName: 'market', args: [m.id] }),
    ])
    const supplied = (ss * (tsa + 1n)) / (tss + 1_000_000n)
    const avail = tsa - tba
    return { m, cap, supplied, avail, free: supplied < avail ? supplied : avail }
  }))).filter((r) => r.cap > 0n)
  const free = rows.reduce((s, r) => s + r.free, 0n)
  const caps = rows.reduce((s, r) => s + r.cap, 0n)
  if (rows.length < 2 || free < MIN_REBALANCE) return
  const plan = rows.map((r) => {
    const target = (free * r.cap) / caps
    const want = r.supplied - r.free + target
    return { ...r, target, want: want < r.cap ? want : r.cap }
  })
  if (!plan.some((r) => r.avail < r.target / 2n && r.want > r.supplied)) return
  const out = plan.filter((r) => r.want < r.supplied)
  const into = plan.filter((r) => r.want > r.supplied).sort((a, b) => Number(a.cap - a.want - (b.cap - b.want)))
  const room = into.reduce((s, r) => s + r.want - r.supplied, 0n)
  // Only withdraw what the receiving markets have cap for.
  let excess = out.reduce((s, r) => s + r.supplied - r.want, 0n) - room
  for (const r of out) {
    if (excess <= 0n) break
    const keep = excess < r.supplied - r.want ? excess : r.supplied - r.want
    r.want += keep
    excess -= keep
  }
  const allocations = [...out, ...into].map((r, i, all) => ({ marketParams: r.m.params, assets: i === all.length - 1 ? maxUint256 : r.want }))
  const { request } = await pc.simulateContract({ account, address: vault, abi: vaultAbi, functionName: 'reallocate', args: [allocations] })
  const hash = await wc.writeContract({ ...request, chain, account })
  await pc.waitForTransactionReceipt({ hash, timeout: 30_000 })
  return { vault, hash, at: new Date().toISOString() }
}

export async function run(env: Env) {
  if (!DEPLOY.liquidator) return
  const transport = env.RPC ? http(env.RPC) : fallback([http(RPC_URL), http(LOGS_RPC_URL)], { retryCount: 2 })
  const account = privateKeyToAccount(env.BOT_KEY)
  const c: Clients = { pc: createPublicClient({ chain, transport }), wc: createWalletClient({ account, chain, transport }), account }
  const st: State = (await env.STATE.get('state', 'json')) ?? { lastBlock: String(DEPLOY.startBlock - 1), borrowers: {} }
  const errors: string[] = []
  const before = JSON.stringify(st.borrowers)

  await indexBorrowers(env, st, await c.pc.getBlockNumber(), errors)
  const liquidations = await liquidateUnhealthy(c, st, errors)
  let moved = false
  for (const v of VAULTS) {
    if (!v.address) continue
    const move = await rebalance(c, v.address).catch((e) => { errors.push(`rebalance ${v.key}: ${String(e).slice(0, 160)}`); return undefined })
    if (move) { st.lastMove = move; moved = true }
  }

  const due = !st.lastRun || Date.now() - Date.parse(st.lastRun) > PERSIST_MS
  if (liquidations.length) st.lastLiq = [...liquidations, ...(st.lastLiq ?? [])].slice(0, 20)
  if (due || moved || liquidations.length || JSON.stringify(errors.slice(0, 10)) !== JSON.stringify(st.errors ?? []) || JSON.stringify(st.borrowers) !== before) {
    st.lastRun = new Date().toISOString()
    st.errors = errors.slice(0, 10)
    await env.STATE.put('state', JSON.stringify(st))
  }
  if (await env.STATE.get('fatal')) await env.STATE.delete('fatal')
  return st
}

export default {
  async scheduled(_c: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      run(env).catch(async (e) => {
        console.error('run failed', e)
        await env.STATE.put('fatal', JSON.stringify({ at: new Date().toISOString(), error: String(e).slice(0, 400) }))
      }),
    )
  },
  async fetch(_req: Request, env: Env) {
    const st = (await env.STATE.get('state', 'json')) as State | null
    const fatal = await env.STATE.get('fatal', 'json')
    const borrowers = st ? Object.values(st.borrowers).reduce((a, b) => a + b.length, 0) : 0
    return Response.json({ liquidator: DEPLOY.liquidator, lastRun: st?.lastRun, lastBlock: st?.lastBlock, borrowers, lastLiquidations: st?.lastLiq ?? [], lastRebalance: st?.lastMove ?? null, errors: st?.errors ?? [], fatal }, { headers: { 'access-control-allow-origin': '*', 'cache-control': 'max-age=30' } })
  },
}
