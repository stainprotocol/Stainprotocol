import { useEffect, useRef } from 'react'
import { PrivyProvider, useConnectWallet, useLogin, useLogout, usePrivy, useWallets, type BaseConnectedEthereumWallet } from '@privy-io/react-auth'
import { BRAND_FULL, inkChain } from '../config'
import { SWAP_CHAINS } from './swap'
import type { EIP1193, PrivyRdns, PrivyRequest, WalletInfo } from './wallet'

type Props = {
  appId: string
  request?: PrivyRequest
  restore?: PrivyRdns
  restoreAddress?: string
  onWallet: (w: WalletInfo, address: string) => void
  onError: (message: string) => void
}

const CHAINS = SWAP_CHAINS.filter((c) => !c.svm).map((c) => c.chain)
const CANCELLED = /exited|cancel|closed|rejected/i

async function toWalletInfo(w: BaseConnectedEthereumWallet): Promise<WalletInfo> {
  const embedded = w.walletClientType === 'privy'
  return {
    uuid: `privy-${w.address}`,
    name: embedded ? `${BRAND_FULL} wallet` : w.meta.name,
    icon: w.meta.icon ?? '',
    rdns: embedded ? 'privy.embedded' : 'privy.external',
    provider: (await w.getEthereumProvider()) as unknown as EIP1193,
  }
}

function Bridge({ request, restore, restoreAddress, onWallet, onError }: Omit<Props, 'appId'>) {
  const { ready, authenticated } = usePrivy()
  const { wallets, ready: walletsReady } = useWallets()
  const { logout } = useLogout()
  const handled = useRef(0)
  // The wallet to activate once useWallets lists it: after a login, or when restoring a previous session.
  const wanted = useRef(restore)
  const fail = (code: string) => { if (!CANCELLED.test(code)) onError(`Could not connect (${code.replace(/_/g, ' ')})`) }

  const { login } = useLogin({
    onComplete: () => { wanted.current = 'privy.embedded' },
    onError: fail,
  })
  const { connectWallet } = useConnectWallet({
    onSuccess: ({ wallet }) => {
      if (wallet.type === 'ethereum') toWalletInfo(wallet).then((i) => onWallet(i, wallet.address)).catch((e) => onError(e.message))
    },
    onError: fail,
  })

  useEffect(() => {
    if (!ready || !request || handled.current === request.id) return
    handled.current = request.id
    if (request.kind === 'login') {
      if (authenticated) wanted.current = 'privy.embedded'
      else login()
    } else if (request.kind === 'connect') connectWallet()
    else {
      wallets.filter((w) => w.walletClientType !== 'privy').forEach((w) => w.disconnect())
      if (authenticated) logout().catch(() => {})
    }
  }, [ready, request, authenticated, wallets, login, connectWallet, logout])

  useEffect(() => {
    if (!walletsReady || !wanted.current) return
    const embedded = wanted.current === 'privy.embedded'
    if (embedded && !authenticated) return
    const w = wallets.find((x) => embedded
      ? x.walletClientType === 'privy'
      : x.walletClientType !== 'privy' && x.address.toLowerCase() === restoreAddress?.toLowerCase())
    if (!w) return
    wanted.current = undefined
    toWalletInfo(w).then((i) => onWallet(i, w.address)).catch((e) => onError(e.message))
  })

  return null
}

export default function Privy({ appId, ...rest }: Props) {
  return (
    <PrivyProvider
      appId={appId}
      config={{
        defaultChain: inkChain,
        supportedChains: CHAINS,
        appearance: {
          theme: document.documentElement.classList.contains('dark') ? '#140E26' : 'light',
          accentColor: '#7C5CF0',
          logo: `${location.origin}/favicon.svg`,
          landingHeader: 'Log in to Stain',
          walletChainType: 'ethereum-only',
          walletList: ['metamask', 'okx_wallet', 'bitget_wallet', 'coinbase_wallet', 'rainbow', 'wallet_connect'],
        },
        embeddedWallets: { ethereum: { createOnLogin: 'users-without-wallets' }, showWalletUIs: true },
      }}
    >
      <Bridge {...rest} />
    </PrivyProvider>
  )
}
