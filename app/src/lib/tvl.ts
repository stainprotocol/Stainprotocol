import { useEffect, useRef, useState } from 'react'
import { createPublicClient, decodeEventLog, http, parseAbi, toEventSelector, type Hex } from 'viem'
import { DEPLOY, TOKENS, inkChain } from '../config'
import { useProtocol } from './protocol'

// Morpho Blue is shared with other protocols, so its token balances include their markets.
// Collateral per Stain market is summed from its own events instead.
const events = parseAbi([
  'event SupplyCollateral(bytes32 indexed id, address indexed caller, address indexed onBehalf, uint256 assets)',
  'event WithdrawCollateral(bytes32 indexed id, address caller, address indexed onBehalf, address indexed receiver, uint256 assets)',
  'event Liquidate(bytes32 indexed id, address indexed caller, address indexed borrower, uint256 repaidAssets, uint256 repaidShares, uint256 seizedAssets, uint256 badDebtAssets, uint256 badDebtShares)',
])
const topics = events.map((e) => toEventSelector(e))
const SPAN = 10_000n
const CACHE = `stain-coll-${DEPLOY.morpho}-${DEPLOY.startBlock}`
const logsClient = createPublicClient({ chain: inkChain, transport: http(import.meta.env.VITE_RPC || 'https://rpc-qnd.inkonchain.com') })

type Cache = { block: string; coll: Record<string, string> }
const readCache = (): { block: bigint; coll: Record<string, bigint> } => {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE) ?? '') as Cache
    return { block: BigInt(c.block), coll: Object.fromEntries(Object.entries(c.coll).map(([k, v]) => [k, BigInt(v)])) }
  } catch {
    return { block: BigInt(DEPLOY.startBlock) - 1n, coll: {} }
  }
}

async function sync(ids: Hex[], state: { block: bigint; coll: Record<string, bigint> }) {
  // Stop at the safe head so a reorg cannot leave replaced events in the cache.
  const head = (await logsClient.getBlock({ blockTag: 'safe' })).number
  for (let from = state.block + 1n; from <= head; from += SPAN) {
    const to = from + SPAN - 1n > head ? head : from + SPAN - 1n
    const logs = await logsClient.request({ method: 'eth_getLogs', params: [{ address: DEPLOY.morpho as Hex, fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`, topics: [topics, ids] }] })
    for (const l of logs) {
      const e = decodeEventLog({ abi: events, data: l.data, topics: l.topics as [Hex, ...Hex[]] })
      const id = e.args.id.toLowerCase()
      const delta = e.eventName === 'SupplyCollateral' ? e.args.assets : e.eventName === 'WithdrawCollateral' ? -e.args.assets : -e.args.seizedAssets
      state.coll[id] = (state.coll[id] ?? 0n) + delta
    }
    state.block = to
  }
  localStorage.setItem(CACHE, JSON.stringify({ block: state.block.toString(), coll: Object.fromEntries(Object.entries(state.coll).map(([k, v]) => [k, v.toString()])) }))
  return { ...state.coll }
}

export function useTvl() {
  const { markets } = useProtocol()
  const [coll, setColl] = useState<Record<string, bigint> | null>(null)
  const latest = useRef(markets)
  latest.current = markets
  useEffect(() => {
    if (!DEPLOY.morpho || !markets.length) return
    const state = readCache()
    let busy = false
    const load = () => {
      if (busy) return
      busy = true
      sync(latest.current.map((m) => m.id.toLowerCase() as Hex), state).then(setColl).catch(() => {}).finally(() => { busy = false })
    }
    load()
    const id = setInterval(load, 60_000)
    return () => clearInterval(id)
  }, [markets.length])
  const collUsd = (k: string) => {
    const m = markets.find((x) => x.cfg.key === k)
    return m && coll ? (Number(coll[m.id.toLowerCase()] ?? 0n) / 10 ** TOKENS[m.cfg.collateral].decimals) * m.collateralUsd : 0
  }
  const collateral = markets.reduce((s, m) => s + collUsd(m.cfg.key), 0)
  const supplied = markets.reduce((s, m) => s + Number(m.totalSupply) / 1e6, 0)
  const borrowed = markets.reduce((s, m) => s + Number(m.totalBorrow) / 1e6, 0)
  return { tvl: supplied + collateral - borrowed, supplied, borrowed, collateral, collUsd, ready: coll !== null }
}
