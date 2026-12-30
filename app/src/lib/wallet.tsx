import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPublicClient, createWalletClient, custom, http, type Address, type Chain, type Hash, type WalletClient } from 'viem'
import { BRAND_FULL, inkChain } from '../config'
import { publicClient } from './chain'

// EIP-1193 responses and events are untyped by spec; callers narrow them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type EIP1193 = { request: (a: { method: string; params?: unknown[] }) => Promise<any>; on?: (e: string, f: (...a: any[]) => void) => void; removeListener?: (e: string, f: (...a: any[]) => void) => void }
type WcProvider = Awaited<ReturnType<typeof import('@walletconnect/ethereum-provider').EthereumProvider.init>>
export type WalletInfo = { uuid: string; name: string; icon: string; rdns: string; provider: EIP1193 }
export type PrivyRdns = 'privy.embedded' | 'privy.external'
export type PrivyRequest = { id: number; kind: 'login' | 'connect' | 'logout' }

type Ctx = {
  wallets: WalletInfo[]
  address?: Address
  chainId?: number
  active?: WalletInfo
  pickerOpen: boolean
  privyError: string
  privyLogin?: () => void
  privyConnect?: () => void
  openPicker: () => void
  closePicker: () => void
  connect: (w: WalletInfo) => Promise<void>
  disconnect: () => void
  send: (fn: (c: WalletClient, account: Address) => Promise<Hash>) => Promise<Hash>
  sendOn: (chain: Chain, fn: (c: WalletClient, account: Address) => Promise<Hash>) => Promise<Hash>
  sign: (message: string) => Promise<`0x${string}`>
}

const WalletCtx = createContext<Ctx>(null as unknown as Ctx)
const LS = 'stain.wallet'
const LS_ADDRESS = 'stain.wallet.address'
const PRIVY_ID = import.meta.env.VITE_PRIVY_APP_ID as string | undefined
const Privy = lazy(() => import('./privy'))
const oauthReturn = () => new URLSearchParams(location.search).has('privy_oauth_code')
const WC_ID = import.meta.env.VITE_WC_PROJECT_ID as string | undefined
export const WC_ICON = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" rx="10" fill="#3B99FC"/><path d="M12.3 15.6c4.3-4.2 11.2-4.2 15.4 0l.5.5c.2.2.2.6 0 .8l-1.8 1.7c-.1.1-.3.1-.4 0l-.7-.7c-3-2.9-7.8-2.9-10.8 0l-.8.7c-.1.1-.3.1-.4 0l-1.8-1.7c-.2-.2-.2-.6 0-.8l.8-.5zm19.1 3.5 1.6 1.6c.2.2.2.6 0 .8l-7.2 7c-.2.2-.6.2-.8 0l-5.1-5c-.1-.1-.2-.1-.2 0l-5.1 5c-.2.2-.6.2-.8 0l-7.2-7c-.2-.2-.2-.6 0-.8l1.6-1.6c.2-.2.6-.2.8 0l5.1 5c.1.1.2.1.2 0l5.1-5c.2-.2.6-.2.8 0l5.1 5c.1.1.2.1.2 0l5.1-5c.2-.2.6-.2.8 0z" fill="#fff"/></svg>')

let wcInit: Promise<WcProvider> | undefined
const getWc = () => {
  wcInit ??= import('@walletconnect/ethereum-provider').then(({ EthereumProvider }) =>
    EthereumProvider.init({
      projectId: WC_ID!,
      optionalChains: [inkChain.id],
      rpcMap: { [inkChain.id]: inkChain.rpcUrls.default.http[0] },
      showQrModal: true,
      qrModalOptions: { themeMode: 'light' },
      metadata: { name: BRAND_FULL, description: 'Isolated lending markets on Ink', url: location.origin, icons: [`${location.origin}/favicon.svg`] },
    }),
  )
  return wcInit
}

const wcProvider: EIP1193 = {
  async request({ method, params }) {
    const p = await getWc()
    if (method === 'eth_requestAccounts') {
      if (!p.session) await p.connect()
      return p.accounts
    }
    if (method === 'eth_accounts') return p.session ? p.accounts : []
    return p.request({ method, params })
  },
  on: (e, f) => { getWc().then((p) => p.on(e as 'accountsChanged', f)) },
  removeListener: (e, f) => { getWc().then((p) => p.removeListener(e as 'accountsChanged', f)) },
}
export const WALLETCONNECT: WalletInfo | undefined = WC_ID ? { uuid: 'walletconnect', name: 'WalletConnect', icon: WC_ICON, rdns: 'walletconnect', provider: wcProvider } : undefined

export function WalletProvider({ children }: { children: ReactNode }) {
  const [injected, setWallets] = useState<WalletInfo[]>([])
  const wallets = useMemo(() => (WALLETCONNECT ? [...injected, WALLETCONNECT] : injected), [injected])
  const [active, setActive] = useState<WalletInfo>()
  const [address, setAddress] = useState<Address>()
  const [chainId, setChainId] = useState<number>()
  const [pickerOpen, setPickerOpen] = useState(false)
  // The Privy SDK is large, so it only loads on demand, for a returning Privy user, or to finish an OAuth redirect.
  const [privyRestore] = useState<PrivyRdns | undefined>(() => {
    if (oauthReturn()) return 'privy.embedded'
    const last = localStorage.getItem(LS)
    return last === 'privy.embedded' || last === 'privy.external' ? last : undefined
  })
  const [privyRestoreAddress] = useState(() => localStorage.getItem(LS_ADDRESS) ?? undefined)
  const [privyRequest, setPrivyRequest] = useState<PrivyRequest>()
  const [privyError, setPrivyError] = useState('')
  const requestId = useRef(0)

  useEffect(() => {
    const seen = new Map<string, WalletInfo>()
    const onAnnounce = (e: Event) => {
      const d = (e as CustomEvent).detail as { info: Omit<WalletInfo, 'provider'>; provider: EIP1193 }
      if (seen.has(d.info.rdns)) return
      seen.set(d.info.rdns, { ...d.info, provider: d.provider })
      setWallets([...seen.values()])
    }
    window.addEventListener('eip6963:announceProvider', onAnnounce)
    window.dispatchEvent(new Event('eip6963:requestProvider'))
    const t = setTimeout(() => {
      const eth = (window as { ethereum?: EIP1193 }).ethereum
      if (eth && seen.size === 0) {
        seen.set('injected', { uuid: 'injected', name: 'Browser Wallet', icon: '', rdns: 'injected', provider: eth })
        setWallets([...seen.values()])
      }
    }, 400)
    return () => {
      window.removeEventListener('eip6963:announceProvider', onAnnounce)
      clearTimeout(t)
    }
  }, [])

  useEffect(() => {
    const last = localStorage.getItem(LS)
    if (!last || active) return
    const w = wallets.find((x) => x.rdns === last)
    if (!w) return
    w.provider.request({ method: 'eth_accounts' }).then((accs: string[]) => {
      if (accs?.[0]) {
        setActive(w)
        setAddress(accs[0] as Address)
        w.provider.request({ method: 'eth_chainId' }).then((c: string) => setChainId(parseInt(c, 16)))
      }
    }).catch(() => {})
  }, [wallets, active])

  useEffect(() => {
    if (!active?.provider.on) return
    const onAcc = (a: string[]) => {
      if (!a?.[0]) { setAddress(undefined); setActive(undefined); localStorage.removeItem(LS) } else {
        setAddress(a[0] as Address)
        if (active.rdns === 'privy.external') localStorage.setItem(LS_ADDRESS, a[0])
      }
    }
    const onChain = (c: string) => setChainId(parseInt(c, 16))
    active.provider.on('accountsChanged', onAcc)
    active.provider.on('chainChanged', onChain)
    return () => {
      active.provider.removeListener?.('accountsChanged', onAcc)
      active.provider.removeListener?.('chainChanged', onChain)
    }
  }, [active])

  const ensureChain = useCallback(async (p: EIP1193, target: Chain = inkChain) => {
    const c = parseInt(await p.request({ method: 'eth_chainId' }), 16)
    if (c === target.id) return
    const hex = `0x${target.id.toString(16)}`
    try {
      await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: hex }] })
    } catch (e) {
      const err = e as { code?: number; message?: string } | undefined
      if (err?.code === 4902 || /unrecognized|not added|unknown chain/i.test(String(err?.message))) {
        await p.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId: hex,
            chainName: target.name,
            nativeCurrency: target.nativeCurrency,
            rpcUrls: target.rpcUrls.default.http,
            blockExplorerUrls: target.blockExplorers ? [target.blockExplorers.default.url] : undefined,
          }],
        })
      } else throw e
    }
    setChainId(target.id)
  }, [])

  const connect = useCallback(async (w: WalletInfo) => {
    const accs: string[] = await w.provider.request({ method: 'eth_requestAccounts' })
    setActive(w)
    setAddress(accs[0] as Address)
    localStorage.setItem(LS, w.rdns)
    setPickerOpen(false)
    try { await ensureChain(w.provider) } catch { /* user can switch later */ }
    const c = await w.provider.request({ method: 'eth_chainId' })
    setChainId(parseInt(c, 16))
  }, [ensureChain])

  const askPrivy = useCallback((kind: PrivyRequest['kind']) => {
    setPrivyError('')
    if (kind !== 'logout') setPickerOpen(false)
    setPrivyRequest({ id: ++requestId.current, kind })
  }, [])

  const onPrivyWallet = useCallback((w: WalletInfo, addr: string) => {
    setActive(w)
    setAddress(addr as Address)
    localStorage.setItem(LS, w.rdns)
    localStorage.setItem(LS_ADDRESS, addr)
    setPickerOpen(false)
    ensureChain(w.provider).catch(() => { /* user can switch later */ })
      .then(() => w.provider.request({ method: 'eth_chainId' }))
      .then((c) => setChainId(typeof c === 'number' ? c : parseInt(c, 16)))
      .catch(() => {})
  }, [ensureChain])

  const onPrivyError = useCallback((message: string) => { setPrivyError(message); setPickerOpen(true) }, [])

  const disconnect = useCallback(() => {
    if (active?.rdns.startsWith('privy.')) askPrivy('logout')
    if (active?.rdns === 'walletconnect') getWc().then((p) => p.disconnect()).catch(() => {})
    setActive(undefined); setAddress(undefined); localStorage.removeItem(LS)
  }, [active, askPrivy])

  const send = useCallback<Ctx['send']>(async (fn) => {
    if (!active || !address) { setPickerOpen(true); throw new Error('Connect a wallet first') }
    await ensureChain(active.provider)
    const client = createWalletClient({ chain: inkChain, transport: custom(active.provider), account: address })
    const hash = await fn(client, address)
    const r = await publicClient.waitForTransactionReceipt({ hash, timeout: 120_000 })
    if (r.status !== 'success') throw new Error('Transaction reverted')
    return hash
  }, [active, address, ensureChain])

  const sendOn = useCallback<Ctx['sendOn']>(async (chain, fn) => {
    if (chain.id === inkChain.id) return send(fn)
    if (!active || !address) { setPickerOpen(true); throw new Error('Connect a wallet first') }
    await ensureChain(active.provider, chain)
    const client = createWalletClient({ chain, transport: custom(active.provider), account: address })
    const hash = await fn(client, address)
    const r = await createPublicClient({ chain, transport: http() }).waitForTransactionReceipt({ hash, timeout: 180_000 })
    if (r.status !== 'success') throw new Error('Transaction reverted')
    return hash
  }, [active, address, ensureChain, send])

  const sign = useCallback<Ctx['sign']>(async (message) => {
    if (!active || !address) { setPickerOpen(true); throw new Error('Connect a wallet first') }
    const client = createWalletClient({ chain: inkChain, transport: custom(active.provider), account: address })
    return client.signMessage({ account: address, message })
  }, [active, address])

  const value = useMemo(() => ({
    wallets, address, chainId, active, pickerOpen, privyError,
    privyLogin: PRIVY_ID ? () => askPrivy('login') : undefined,
    privyConnect: PRIVY_ID ? () => askPrivy('connect') : undefined,
    openPicker: () => { setPrivyError(''); setPickerOpen(true) }, closePicker: () => setPickerOpen(false),
    connect, disconnect, send, sendOn, sign,
  }), [wallets, address, chainId, active, pickerOpen, privyError, askPrivy, connect, disconnect, send, sendOn, sign])

  return (
    <WalletCtx.Provider value={value}>
      {children}
      {PRIVY_ID && (privyRestore || privyRequest) && (
        <Suspense fallback={null}>
          <Privy appId={PRIVY_ID} request={privyRequest} restore={privyRestore} restoreAddress={privyRestoreAddress} onWallet={onPrivyWallet} onError={onPrivyError} />
        </Suspense>
      )}
    </WalletCtx.Provider>
  )
}

export const useWallet = () => useContext(WalletCtx)
