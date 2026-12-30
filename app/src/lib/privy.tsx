import { useEffect, useRef } from 'react'
import { PrivyProvider, useConnectWallet, usePrivy, useWallets, type BaseConnectedEthereumWallet } from '@privy-io/react-auth'
import { inkChain } from '../config'
import { SWAP_CHAINS } from './swap'
import type { EIP1193, PrivyRequest, WalletInfo } from './wallet'

type Props = {
  appId: string
  request?: PrivyRequest
  restoreAddress?: string
  onWallet: (w: WalletInfo, address: string) => void
  onError: (message: string) => void
}

const CHAINS = SWAP_CHAINS.filter((c) => !c.svm).map((c) => c.chain)
const CANCELLED = /exited|cancel|closed|rejected/i

async function toWalletInfo(w: BaseConnectedEthereumWallet): Promise<WalletInfo> {
  return {
    uuid: `privy-${w.address}`,
    name: w.meta.name,
    icon: w.meta.icon ?? '',
    rdns: 'privy.external',
    provider: (await w.getEthereumProvider()) as unknown as EIP1193,
  }
}

function Bridge({ request, restoreAddress, onWallet, onError }: Omit<Props, 'appId'>) {
  const { ready } = usePrivy()
  const { wallets, ready: walletsReady } = useWallets()
  const handled = useRef(0)
  const wanted = useRef(restoreAddress?.toLowerCase())
  const fail = (code: string) => { if (!CANCELLED.test(code)) onError(`Could not connect (${code.replace(/_/g, ' ')})`) }

  const { connectWallet } = useConnectWallet({
    onSuccess: ({ wallet }) => {
      if (wallet.type === 'ethereum') toWalletInfo(wallet).then((i) => onWallet(i, wallet.address)).catch((e) => onError(e.message))
    },
    onError: fail,
  })

  useEffect(() => {
    if (!ready || !request || handled.current === request.id) return
    handled.current = request.id
    if (request.kind === 'connect') connectWallet()
    else wallets.forEach((w) => w.disconnect())
  }, [ready, request, wallets, connectWallet])

  useEffect(() => {
    if (!walletsReady || !wanted.current) return
    const w = wallets.find((x) => x.address.toLowerCase() === wanted.current)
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
          walletChainType: 'ethereum-only',
          walletList: ['metamask', 'okx_wallet', 'bitget_wallet', 'coinbase_wallet', 'rainbow', 'wallet_connect'],
        },
      }}
    >
      <Bridge {...rest} />
    </PrivyProvider>
  )
}
