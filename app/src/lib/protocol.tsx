import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { encodeAbiParameters, keccak256, type Address, type Hex } from 'viem'
import { BRAND, DEPLOY, IS_LIVE, MARKETS, TOKENS, VAULTS, type MarketConfig } from '../config'
import { erc20Abi, irmAbi, morphoAbi, oracleAbi, vaultAbi } from './abi'
import { publicClient } from './chain'
import { fetchPrices, type PriceMap } from './prices'
import { useWallet } from './wallet'

export const WAD = 10n ** 18n
const ORACLE_SCALE = 10n ** 36n
const YEAR = 31_536_000

export type Params = { loanToken: Address; collateralToken: Address; oracle: Address; irm: Address; lltv: bigint }

export type MarketState = {
  cfg: MarketConfig
  id: Hex
  params: Params
  totalSupply: bigint
  totalBorrow: bigint
  supplyShares: bigint
  borrowShares: bigint
  fee: bigint
  utilization: number
  borrowApy: number
  supplyApy: number
  collateralUsd: number
  oraclePrice?: bigint
  live: boolean
}

export type Position = {
  supplyShares: bigint
  supplyAssets: bigint
  borrowShares: bigint
  borrowAssets: bigint
  collateral: bigint
}

export type VaultState = { address: Address; totalAssets: bigint; apy: number; shares: bigint; assets: bigint; room: bigint; name: string; tag: string; blurb: string }

export const marketParams = (cfg: MarketConfig): Params => ({
  loanToken: TOKENS[cfg.loan].address,
  collateralToken: TOKENS[cfg.collateral].address,
  oracle: cfg.oracle,
  irm: (DEPLOY.irm || '0x0000000000000000000000000000000000000000') as Address,
  lltv: cfg.lltv,
})

export const marketId = (p: Params) =>
  keccak256(encodeAbiParameters(
    [{ type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'address' }, { type: 'uint256' }],
    [p.loanToken, p.collateralToken, p.oracle, p.irm, p.lltv],
  ))

export const toAssetsDown = (shares: bigint, totalAssets: bigint, totalShares: bigint) =>
  (shares * (totalAssets + 1n)) / (totalShares + 1_000_000n)
export const toAssetsUp = (shares: bigint, totalAssets: bigint, totalShares: bigint) =>
  (shares * (totalAssets + 1n) + (totalShares + 1_000_000n) - 1n) / (totalShares + 1_000_000n)

const rateToApy = (perSecondWad: bigint) => Math.expm1((Number(perSecondWad) / 1e18) * YEAR)

type Ctx = {
  prices: PriceMap
  markets: MarketState[]
  positions: Record<string, Position>
  balances: Record<string, bigint>
  vault?: VaultState
  vaults: VaultState[]
  loading: boolean
  refresh: () => Promise<void>
}

const ProtocolCtx = createContext<Ctx>(null as unknown as Ctx)

export function ProtocolProvider({ children }: { children: ReactNode }) {
  const { address } = useWallet()
  const [prices, setPrices] = useState<PriceMap>({})
  const [markets, setMarkets] = useState<MarketState[]>(() => MARKETS.map(emptyMarket))
  const [positions, setPositions] = useState<Record<string, Position>>({})
  const [balances, setBalances] = useState<Record<string, bigint>>({})
  const [vaults, setVaults] = useState<VaultState[]>([])
  const vault = vaults[0]
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const pr = await fetchPrices().catch(() => null)
    if (pr) setPrices(pr)
    const p = pr ?? prices

    let ms: MarketState[] = MARKETS.map(emptyMarket)
    if (IS_LIVE) {
      ms = await Promise.all(MARKETS.map(async (cfg) => {
        const params = marketParams(cfg)
        const id = marketId(params)
        try {
          const m = await publicClient.readContract({ address: DEPLOY.morpho as Address, abi: morphoAbi, functionName: 'market', args: [id] })
          const [tsa, tss, tba, tbs, lu, fee] = m
          const live = lu > 0n
          let borrowApy = 0
          let oraclePrice: bigint | undefined
          if (live) {
            const [rate, op] = await Promise.all([
              publicClient.readContract({ address: params.irm, abi: irmAbi, functionName: 'borrowRateView', args: [params, { totalSupplyAssets: tsa, totalSupplyShares: tss, totalBorrowAssets: tba, totalBorrowShares: tbs, lastUpdate: lu, fee }] }).catch(() => 0n),
              publicClient.readContract({ address: params.oracle, abi: oracleAbi, functionName: 'price' }).catch(() => undefined),
            ])
            borrowApy = rateToApy(rate)
            oraclePrice = op
          }
          const util = tsa > 0n ? Number((tba * 1_000_000n) / tsa) / 1e6 : 0
          const supplyApy = borrowApy * util * (1 - Number(fee) / 1e18)
          return {
            ...emptyMarket(cfg), id, params, live, totalSupply: tsa, totalBorrow: tba, supplyShares: tss, borrowShares: tbs,
            fee, utilization: util, borrowApy, supplyApy, oraclePrice,
            collateralUsd: oraclePrice ? oracleToUsd(oraclePrice, cfg) : p[cfg.collateral]?.usd ?? 0,
          }
        } catch {
          return emptyMarket(cfg)
        }
      }))
    } else {
      ms = ms.map((m) => ({ ...m, collateralUsd: p[m.cfg.collateral]?.usd ?? 0 }))
    }
    setMarkets(ms)

    if (IS_LIVE) {
      const vs = await Promise.all(VAULTS.map(async (v) => {
        const va = v.address as Address
        const [ta, name, sh, pos, room] = await Promise.all([
          publicClient.readContract({ address: va, abi: vaultAbi, functionName: 'totalAssets' }),
          publicClient.readContract({ address: va, abi: vaultAbi, functionName: 'name' }),
          address ? publicClient.readContract({ address: va, abi: vaultAbi, functionName: 'balanceOf', args: [address] }) : Promise.resolve(0n),
          Promise.all(ms.map((m) => publicClient.readContract({ address: DEPLOY.morpho as Address, abi: morphoAbi, functionName: 'position', args: [m.id, va] }).then((r) => (r[0] * (m.totalSupply + 1n)) / (m.supplyShares + 1_000_000n)).catch(() => 0n))),
          publicClient.readContract({ address: va, abi: vaultAbi, functionName: 'maxDeposit', args: [address ?? va] }),
        ]).catch(() => [0n, `${BRAND} ${v.label}`, 0n, ms.map(() => 0n), 0n] as const)
        const assets = sh > 0n ? await publicClient.readContract({ address: va, abi: vaultAbi, functionName: 'convertToAssets', args: [sh] }).catch(() => 0n) : 0n
        const tot = pos.reduce((s, x) => s + x, 0n)
        const apy = tot > 0n ? ms.reduce((s, m, i) => s + m.supplyApy * Number(pos[i]), 0) / Number(tot) : 0
        return { address: va, totalAssets: ta, name, shares: sh, assets, room, apy, tag: v.tag, blurb: v.blurb }
      }))
      setVaults(vs)
    }

    if (address) {
      const bal: Record<string, bigint> = {}
      const keys = Object.keys(TOKENS) as (keyof typeof TOKENS)[]
      const [native, ...erc] = await Promise.all([
        publicClient.getBalance({ address }).catch(() => 0n),
        ...keys.map((k) => publicClient.readContract({ address: TOKENS[k].address, abi: erc20Abi, functionName: 'balanceOf', args: [address] }).catch(() => 0n)),
      ])
      bal.ETH = native
      keys.forEach((k, i) => (bal[k] = erc[i]))
      setBalances(bal)
      if (IS_LIVE) {
        const pos: Record<string, Position> = {}
        await Promise.all(ms.map(async (m) => {
          const r = await publicClient.readContract({ address: DEPLOY.morpho as Address, abi: morphoAbi, functionName: 'position', args: [m.id, address] }).catch(() => null)
          if (!r) return
          const [ss, bs, col] = r
          pos[m.cfg.key] = {
            supplyShares: ss, borrowShares: bs, collateral: col,
            supplyAssets: toAssetsDown(ss, m.totalSupply, m.supplyShares),
            borrowAssets: toAssetsUp(bs, m.totalBorrow, m.borrowShares),
          }
        }))
        setPositions(pos)
      }
    } else {
      setBalances({}); setPositions({})
    }
    setLoading(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address])

  useEffect(() => {
    refresh()
    const t = setInterval(refresh, 20_000)
    return () => clearInterval(t)
  }, [refresh])

  const value = useMemo(() => ({ prices, markets, positions, balances, vault, vaults, loading, refresh }), [prices, markets, positions, balances, vault, vaults, loading, refresh])
  return <ProtocolCtx.Provider value={value}>{children}</ProtocolCtx.Provider>
}

export const useProtocol = () => useContext(ProtocolCtx)

function emptyMarket(cfg: MarketConfig): MarketState {
  const params = marketParams(cfg)
  return {
    cfg, params, id: marketId(params), totalSupply: 0n, totalBorrow: 0n, supplyShares: 0n, borrowShares: 0n,
    fee: 0n, utilization: 0, borrowApy: 0, supplyApy: 0, collateralUsd: 0, live: false,
  }
}

export function oracleToUsd(price: bigint, cfg: MarketConfig) {
  const dc = TOKENS[cfg.collateral].decimals
  const dl = TOKENS[cfg.loan].decimals
  return Number(price) / 1e36 * 10 ** (dc - dl)
}

export function maxBorrowable(m: MarketState, collateral: bigint) {
  if (!m.oraclePrice) return 0n
  return (((collateral * m.oraclePrice) / ORACLE_SCALE) * m.cfg.lltv) / WAD
}

export function healthFactor(m: MarketState, collateral: bigint, borrow: bigint) {
  if (borrow === 0n) return Infinity
  const max = maxBorrowable(m, collateral)
  return Number((max * 10_000n) / borrow) / 10_000
}

export function liquidationPriceUsd(m: MarketState, collateral: bigint, borrow: bigint) {
  if (borrow === 0n || collateral === 0n) return 0
  const dc = TOKENS[m.cfg.collateral].decimals
  const dl = TOKENS[m.cfg.loan].decimals
  return (Number(borrow) / 10 ** dl) / ((Number(collateral) / 10 ** dc) * (Number(m.cfg.lltv) / 1e18))
}
