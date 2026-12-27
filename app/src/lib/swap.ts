import { createPublicClient, defineChain, http, type Address, type Chain, type Hex } from 'viem'
import { abstract, apeChain, arbitrum, arc, avalanche, base, bsc, hyperEvm, linea, mainnet, optimism, plasma, robinhood } from 'viem/chains'
import { BRAND, EXPLORER, inkChain, TOKENS } from '../config'
import { publicClient } from './chain'

export const NATIVE: Address = '0x0000000000000000000000000000000000000000'
export type SwapToken = { symbol: string; address: Address; decimals: number }
export type SwapChain = { chain: Chain; name: string; explorer: string; tokens: SwapToken[]; svm?: boolean }

export const SOLANA_ID = 792703809
const LIFI_IDS: Record<number, number> = { [SOLANA_ID]: 1151111081099710 }
const SOL_NATIVE = '11111111111111111111111111111111' as Address
const solana = defineChain({ id: SOLANA_ID, name: 'Solana', nativeCurrency: { name: 'SOL', symbol: 'SOL', decimals: 9 }, rpcUrls: { default: { http: ['https://api.mainnet-beta.solana.com'] } } })

const usdc = (address: Address, decimals = 6): SwapToken => ({ symbol: 'USDC', address, decimals })
const eth: SwapToken = { symbol: 'ETH', address: NATIVE, decimals: 18 }

export const SWAP_CHAINS: SwapChain[] = [
  {
    chain: inkChain, name: 'Ink', explorer: EXPLORER,
    tokens: [eth, ...Object.values(TOKENS).map((t) => ({ symbol: t.symbol, address: t.address, decimals: t.decimals }))],
  },
  { chain: hyperEvm, name: 'HyperEVM', explorer: 'https://hyperevmscan.io', tokens: [{ symbol: 'HYPE', address: NATIVE, decimals: 18 }, usdc('0xb88339CB7199b77E23DB6E890353E22632Ba630f')] },
  { chain: base, name: 'Base', explorer: 'https://basescan.org', tokens: [eth, usdc('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')] },
  { chain: arbitrum, name: 'Arbitrum', explorer: 'https://arbiscan.io', tokens: [eth, usdc('0xaf88d065e77c8cC2239327C5EDb3A432268e5831')] },
  { chain: mainnet, name: 'Ethereum', explorer: 'https://etherscan.io', tokens: [eth, usdc('0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48')] },
  { chain: optimism, name: 'Optimism', explorer: 'https://optimistic.etherscan.io', tokens: [eth, usdc('0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85')] },
  { chain: solana, name: 'Solana', explorer: 'https://solscan.io', svm: true, tokens: [{ symbol: 'SOL', address: SOL_NATIVE, decimals: 9 }, usdc('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' as Address)] },
  { chain: avalanche, name: 'Avalanche', explorer: 'https://snowtrace.io', tokens: [{ symbol: 'AVAX', address: NATIVE, decimals: 18 }, usdc('0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e')] },
  { chain: arc, name: 'Arc', explorer: 'https://explorer.arc.io', tokens: [usdc('0x3600000000000000000000000000000000000000')] },
  { chain: robinhood, name: 'Robinhood Chain', explorer: 'https://robin.etherscan.io', tokens: [eth] },
  { chain: linea, name: 'Linea', explorer: 'https://lineascan.build', tokens: [eth, usdc('0x176211869ca2b568f2a7d4ee941e073a821ee1ff')] },
  { chain: abstract, name: 'Abstract', explorer: 'https://abscan.org', tokens: [eth, usdc('0x84a71ccd554cc1b02749b35d22f684cc8ec987e1')] },
  { chain: apeChain, name: 'ApeChain', explorer: 'https://apescan.io', tokens: [{ symbol: 'APE', address: NATIVE, decimals: 18 }] },
  { chain: plasma, name: 'Plasma', explorer: 'https://plasmascan.to', tokens: [{ symbol: 'XPL', address: NATIVE, decimals: 18 }, { symbol: 'USDT0', address: '0xb8ce59fc3717ada4c02eadf9682a9e934f625ebb', decimals: 6 }] },
  { chain: bsc, name: 'BNB Chain', explorer: 'https://bscscan.com', tokens: [{ symbol: 'BNB', address: NATIVE, decimals: 18 }, usdc('0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', 18)] },
]

const clients = new Map<number, ReturnType<typeof createPublicClient>>()
export const clientFor = (c: Chain) => {
  if (c.id === inkChain.id) return publicClient as unknown as ReturnType<typeof createPublicClient>
  if (!clients.has(c.id)) clients.set(c.id, createPublicClient({ chain: c, transport: http() }))
  return clients.get(c.id)!
}

export type TxReq = { to: Address; data: Hex; value: bigint; chainId: number }
export type Quote = {
  provider: 'LI.FI' | 'Relay'
  route: string
  toAmount: bigint
  toAmountMin: bigint
  seconds: number
  feeUsd?: number
  approval?: { token: Address; spender: Address; amount: bigint }
  txs: TxReq[]
  svmTx?: string
  track: { kind: 'lifi'; fromChain: number; toChain: number } | { kind: 'relay'; requestId: string }
}
export type QuoteReq = { fromChain: number; toChain: number; fromToken: Address; toToken: Address; amount: bigint; user: Address; fromUser?: string }

const big = (v: unknown) => (v === undefined || v === null || v === '' ? 0n : BigInt(v as string))

export async function lifiQuote(q: QuoteReq): Promise<Quote> {
  const u = new URL('https://li.quest/v1/quote')
  const fromChain = LIFI_IDS[q.fromChain] ?? q.fromChain
  Object.entries({ fromChain, toChain: q.toChain, fromToken: q.fromToken, toToken: q.toToken, fromAmount: q.amount, fromAddress: q.fromUser ?? q.user, toAddress: q.user, slippage: 0.005, integrator: BRAND.toLowerCase() })
    .forEach(([k, v]) => u.searchParams.set(k, String(v)))
  const r = await fetch(u)
  const d = await r.json()
  if (!r.ok || !d.transactionRequest) throw new Error(d.message ?? 'No LI.FI route')
  const tr = d.transactionRequest
  const svm = fromChain !== q.fromChain
  const fees = [...(d.estimate.feeCosts ?? []), ...(d.estimate.gasCosts ?? [])].reduce((a: number, f: { amountUSD?: string }) => a + Number(f.amountUSD ?? 0), 0)
  return {
    provider: 'LI.FI',
    route: d.toolDetails?.name ?? d.tool,
    toAmount: big(d.estimate.toAmount),
    toAmountMin: big(d.estimate.toAmountMin),
    seconds: Number(d.estimate.executionDuration ?? 0),
    feeUsd: fees || undefined,
    approval: !svm && q.fromToken !== NATIVE && d.estimate.approvalAddress ? { token: q.fromToken, spender: d.estimate.approvalAddress, amount: q.amount } : undefined,
    txs: svm ? [] : [{ to: tr.to, data: tr.data, value: big(tr.value), chainId: Number(tr.chainId ?? q.fromChain) }],
    svmTx: svm ? tr.data : undefined,
    track: { kind: 'lifi', fromChain, toChain: q.toChain },
  }
}

export async function relayQuote(q: QuoteReq): Promise<Quote> {
  const r = await fetch('https://api.relay.link/quote', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user: q.user, recipient: q.user, originChainId: q.fromChain, destinationChainId: q.toChain, originCurrency: q.fromToken, destinationCurrency: q.toToken, amount: q.amount.toString(), tradeType: 'EXACT_INPUT' }),
  })
  const d = await r.json()
  if (!r.ok || !d.steps) throw new Error(d.message ?? 'No Relay route')
  const txs: TxReq[] = []
  let requestId = ''
  for (const s of d.steps) {
    if (s.kind !== 'transaction') throw new Error('Relay route needs a signature step, use LI.FI')
    requestId ||= s.requestId ?? ''
    for (const it of s.items) txs.push({ to: it.data.to, data: it.data.data, value: big(it.data.value), chainId: Number(it.data.chainId) })
  }
  const out = d.details.currencyOut
  return {
    provider: 'Relay',
    route: q.fromChain === q.toChain ? 'Relay swap' : 'Relay bridge',
    toAmount: big(out.amount),
    toAmountMin: big(out.minimumAmount ?? out.amount),
    seconds: Number(d.details.timeEstimate ?? 0),
    feeUsd: Object.values<{ amountUsd?: string } | undefined>(d.fees ?? {}).reduce((a: number, f) => a + Number(f?.amountUsd ?? 0), 0) || undefined,
    txs,
    track: { kind: 'relay', requestId },
  }
}

export async function quoteAll(q: QuoteReq) {
  const res = await Promise.allSettled(q.fromChain === SOLANA_ID ? [lifiQuote(q)] : [relayQuote(q), lifiQuote(q)])
  const quotes = res.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])).sort((a, b) => (b.toAmount > a.toAmount ? 1 : b.toAmount < a.toAmount ? -1 : 0))
  const errors = res.flatMap((r) => (r.status === 'rejected' ? [String(r.reason?.message ?? r.reason)] : []))
  return { quotes, errors }
}

/** Returns 'done', 'failed' or 'pending'. */
export async function trackStatus(q: Quote, txHash: string): Promise<'done' | 'failed' | 'pending'> {
  if (q.track.kind === 'lifi') {
    const r = await fetch(`https://li.quest/v1/status?txHash=${txHash}&fromChain=${q.track.fromChain}&toChain=${q.track.toChain}`)
    const d = await r.json().catch(() => ({}))
    return d.status === 'DONE' ? (d.substatus === 'REFUNDED' ? 'failed' : 'done') : d.status === 'FAILED' ? 'failed' : 'pending'
  }
  const r = await fetch(`https://api.relay.link/intents/status/v3?requestId=${q.track.requestId}`)
  const d = await r.json().catch(() => ({}))
  return d.status === 'success' ? 'done' : ['failure', 'refund'].includes(d.status) ? 'failed' : 'pending'
}

type Phantom = { connect: () => Promise<{ publicKey: { toString(): string } }>; signAndSendTransaction: (tx: unknown) => Promise<{ signature: string }> }
export const phantom = (): Phantom | undefined => {
  const w = window as { phantom?: { solana?: Phantom }; solana?: Phantom & { isPhantom?: boolean } }
  return w.phantom?.solana ?? (w.solana?.isPhantom ? w.solana : undefined)
}

export async function solBalance(owner: string, token: SwapToken): Promise<bigint> {
  const rpc = (method: string, params: unknown[]) => fetch(solana.rpcUrls.default.http[0], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then((r) => r.json())
  if (token.address === SOL_NATIVE) return BigInt((await rpc('getBalance', [owner])).result.value)
  const d = await rpc('getTokenAccountsByOwner', [owner, { mint: token.address }, { encoding: 'jsonParsed' }])
  return d.result.value.reduce((a: bigint, x: { account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }) => a + BigInt(x.account.data.parsed.info.tokenAmount.amount), 0n)
}

export async function sendSolana(q: Quote): Promise<string> {
  const p = phantom()
  if (!p || !q.svmTx) throw new Error('Phantom wallet not found')
  const { VersionedTransaction } = await import('@solana/web3.js')
  const tx = VersionedTransaction.deserialize(Uint8Array.from(atob(q.svmTx), (c) => c.charCodeAt(0)))
  return (await p.signAndSendTransaction(tx)).signature
}
