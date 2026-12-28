import { useEffect, useRef, useState } from 'react'
import { DEPLOY, TOKENS } from '../config'
import { erc20Abi } from './abi'
import { publicClient } from './chain'
import { useProtocol } from './protocol'

export function useTvl() {
  const { markets } = useProtocol()
  const [coll, setColl] = useState<Record<string, bigint>>({})
  const latest = useRef(markets)
  latest.current = markets
  useEffect(() => {
    if (!DEPLOY.morpho || !markets.length) return
    const load = () =>
      Promise.all(latest.current.map((m) => publicClient.readContract({ address: TOKENS[m.cfg.collateral].address, abi: erc20Abi, functionName: 'balanceOf', args: [DEPLOY.morpho as `0x${string}`] }).then((b) => [m.cfg.key, b] as const).catch(() => [m.cfg.key, 0n] as const)))
        .then((r) => setColl(Object.fromEntries(r)))
    load()
    const id = setInterval(load, 60_000)
    return () => clearInterval(id)
  }, [markets.length])
  const collUsd = (k: string) => { const m = markets.find((x) => x.cfg.key === k); return m ? (Number(coll[k] ?? 0n) / 10 ** TOKENS[m.cfg.collateral].decimals) * m.collateralUsd : 0 }
  const collateral = markets.reduce((s, m) => s + collUsd(m.cfg.key), 0)
  const supplied = markets.reduce((s, m) => s + Number(m.totalSupply) / 1e6, 0)
  const borrowed = markets.reduce((s, m) => s + Number(m.totalBorrow) / 1e6, 0)
  return { tvl: supplied + collateral - borrowed, supplied, borrowed, collateral, collUsd, ready: Object.keys(coll).length > 0 }
}
