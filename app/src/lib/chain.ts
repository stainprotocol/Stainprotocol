import { createPublicClient, fallback, http } from 'viem'
import { EXPLORER, inkChain } from '../config'

export const publicClient = createPublicClient({
  chain: inkChain,
  batch: { multicall: true },
  transport: import.meta.env.VITE_RPC
    ? http(import.meta.env.VITE_RPC)
    : fallback([http(inkChain.rpcUrls.default.http[0]), http('https://rpc-qnd.inkonchain.com')]),
})

export const explorerTx = (h: string) => `${EXPLORER}/tx/${h}`
export const explorerAddr = (a: string) => `${EXPLORER}/address/${a}`
