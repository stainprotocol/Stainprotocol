import type { ReactNode } from 'react'

export function StatBar({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="statbar">
      {items.map(([k, v]) => (
        <div key={k}><small className="muted">{k}</small><b className="num">{v}</b></div>
      ))}
    </div>
  )
}
