import { useEffect, useRef, useState } from 'react'
import { MARKETS, TOKENS } from '../config'
import { fmtPrice } from '../lib/format'
import { useProtocol } from '../lib/protocol'
import { TokenIcon } from './TokenIcon'

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [n, setN] = useState(reduced() ? value : 0)
  const from = useRef(0)
  useEffect(() => {
    if (reduced()) return setN(value)
    const start = performance.now(), a = from.current, d = 1200
    let raf = 0
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / d), e = 1 - Math.pow(1 - k, 3)
      setN(a + (value - a) * e)
      if (k < 1) raf = requestAnimationFrame(tick)
      else from.current = value
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value])
  return <>{format(n)}</>
}

export function Ticker() {
  const { prices } = useProtocol()
  const keys = [...new Set(MARKETS.map((m) => m.collateral))]
  const items = keys.map((k) => ({ k, p: prices[k] })).filter((x) => x.p?.usd)
  if (!items.length) return null
  const row = items.map(({ k, p }) => (
    <span key={k} className="tick">
      <TokenIcon t={k} size={18} /><b>{TOKENS[k].symbol}</b><span className="num">{fmtPrice(p!.usd)}</span>
      {p!.change24h !== undefined && <span className={`num small ${p!.change24h >= 0 ? 'good' : 'bad'}`}>{p!.change24h >= 0 ? '▲' : '▼'} {Math.abs(p!.change24h).toFixed(2)}%</span>}
    </span>
  ))
  return (
    <div className="ticker" aria-label="Collateral prices">
      <div className="ticker-track" style={{ animationDuration: `${Math.max(24, items.length * 4)}s` }}>{row}{row}</div>
    </div>
  )
}

const FLOATERS = ['WETH', 'kBTC', 'wSPYx', 'wNVDAx', 'kHYPE'] as const

/** x, y, radius, how far it wanders, and its phase. */
const DROPS = [[300, 205, 112, 5, 0], [215, 160, 66, 12, 1.3], [395, 270, 78, 12, 2.6], [385, 135, 56, 14, 3.9], [230, 290, 58, 12, 5.2], [480, 185, 30, 18, 0.7], [150, 235, 28, 18, 2.1], [335, 325, 40, 8, 4.4]] as const

/** x, start y, radius and seconds per fall for the drops that run off the bottom. */
const DRIPS = [[334, 335, 19, 5.5], [236, 315, 15, 7.5], [420, 315, 16, 6.5]] as const

const BOX = { x: -40, y: -40, w: 680, h: 580 }
const CELL = 8

type Ball = [x: number, y: number, r: number]

/** Outlines where the balls' combined field passes 1 (marching squares), which makes nearby drops fuse. */
function inkPath(balls: Ball[]) {
  const cols = BOX.w / CELL, rows = Math.ceil(BOX.h / CELL), n = cols + 1
  const f = new Float32Array(n * (rows + 1))
  const r4 = balls.map((b) => b[2] ** 4)
  for (let j = 0; j <= rows; j++) for (let i = 0; i < n; i++) {
    const x = BOX.x + i * CELL, y = BOX.y + j * CELL
    let v = 0
    for (let k = 0; k < balls.length; k++) {
      const dx = x - balls[k][0], dy = y - balls[k][1], d = dx * dx + dy * dy + 1
      v += r4[k] / (d * d)
    }
    // This is linear in distance for a lone drop, so interpolated edges stay round.
    f[j * n + i] = 1 - 1 / Math.sqrt(Math.sqrt(v))
  }
  const path = new Path2D()
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = BOX.x + i * CELL, y = BOX.y + j * CELL
    const v = [f[j * n + i], f[j * n + i + 1], f[(j + 1) * n + i + 1], f[(j + 1) * n + i]]
    if (v.every((q) => q <= 0)) continue
    if (v.every((q) => q > 0)) {
      let end = i + 1
      while (end < cols && f[j * n + end + 1] > 0 && f[(j + 1) * n + end + 1] > 0) end++
      path.rect(x, y, (end - i) * CELL, CELL)
      i = end - 1
      continue
    }
    const cx = [x, x + CELL, x + CELL, x], cy = [y, y, y + CELL, y + CELL]
    let started = false
    const add = (px: number, py: number) => { if (started) path.lineTo(px, py); else path.moveTo(px, py); started = true }
    for (let k = 0; k < 4; k++) {
      const m = (k + 1) % 4
      if (v[k] > 0) add(cx[k], cy[k])
      if (v[k] > 0 !== v[m] > 0) {
        const t = v[k] / (v[k] - v[m])
        add(cx[k] + (cx[m] - cx[k]) * t, cy[k] + (cy[m] - cy[k]) * t)
      }
    }
    path.closePath()
  }
  return path
}

/** An ink blot that drips. One extra drop follows the cursor and merges with it. */
export function HeroStain() {
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const el = root.current, cv = canvas.current, ctx = cv?.getContext('2d')
    if (!el || !cv || !ctx) return
    const still = reduced()
    const color = getComputedStyle(el).getPropertyValue('--accent')
    const home = { x: 300, y: 205 }
    const at = { ...home }, to = { ...home }
    const start = performance.now()
    let raf = 0

    const draw = (now: number) => {
      const t = still ? 0 : (now - start) / 1000
      const k = still ? 1 : Math.min(1, t / 0.9)
      const grow = still ? 1 : 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2
      at.x += (to.x - at.x) * 0.1
      at.y += (to.y - at.y) * 0.1
      const balls: Ball[] = DROPS.map(([x, y, r, a, p]) => [
        home.x + (x + Math.sin(t * 0.8 + p) * a - home.x) * grow,
        home.y + (y + Math.cos(t * 0.65 + p) * a - home.y) * grow,
        r * grow * (1 + 0.05 * Math.sin(t + p * 2)),
      ])
      if (!still) {
        for (const [x, y, r, d] of DRIPS) {
          const q = Math.max(0, ((t / d + x / 97) % 1) - 0.2) / 0.8
          balls.push([x, y + 175 * q ** 2.4, r * grow * (1 - 0.75 * q ** 3)])
        }
        balls.push([at.x, at.y, 36 * grow])
      }
      const scale = cv.width / BOX.w
      ctx.setTransform(scale, 0, 0, scale, -BOX.x * scale, -BOX.y * scale)
      ctx.clearRect(BOX.x, BOX.y, BOX.w, BOX.h)
      ctx.fillStyle = color
      const path = inkPath(balls)
      // Small drops are only a few cells wide, so lay a true circle over each.
      for (const [x, y, r] of balls) if (r > 0) { path.moveTo(x + r, y); path.arc(x, y, r, 0, Math.PI * 2) }
      ctx.fill(path)
      el.style.setProperty('--px', ((at.x - home.x) / 300).toFixed(3))
      el.style.setProperty('--py', ((at.y - home.y) / 210).toFixed(3))
      if (!still) raf = requestAnimationFrame(draw)
    }
    const size = new ResizeObserver(() => {
      cv.width = Math.round(cv.clientWidth * Math.min(2, window.devicePixelRatio))
      cv.height = Math.round((cv.width * BOX.h) / BOX.w)
      if (still) draw(start)
    })
    size.observe(cv)
    const seen = new IntersectionObserver(([e]) => {
      el.classList.toggle('asleep', !e.isIntersecting)
      cancelAnimationFrame(raf)
      if (e.isIntersecting && !still) raf = requestAnimationFrame(draw)
    })
    seen.observe(el)
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect()
      const x = ((e.clientX - r.left) / r.width) * 600, y = ((e.clientY - r.top) / r.height) * 420
      Object.assign(to, x > -20 && x < 620 && y > -20 && y < 440 ? { x, y } : home)
    }
    const leave = () => { Object.assign(to, home) }
    window.addEventListener('pointermove', move, { passive: true })
    document.documentElement.addEventListener('pointerleave', leave)
    return () => {
      cancelAnimationFrame(raf)
      size.disconnect()
      seen.disconnect()
      window.removeEventListener('pointermove', move)
      document.documentElement.removeEventListener('pointerleave', leave)
    }
  }, [])

  return (
    <div className="stain" ref={root} aria-hidden>
      <canvas ref={canvas} />
      {[0, 1, 2, 3].map((i) => <i key={i} className={`speck s${i}`} />)}
      {FLOATERS.map((t, i) => <span key={t} className={`blot-tok b${i}`}><span><TokenIcon t={t} size={i === 0 ? 64 : 46} /></span></span>)}
      <span className="blot-tok b5"><span><img className="tok stain-tok" src="/logo.png" width={46} height={46} alt="" /></span></span>
    </div>
  )
}

export function Words({ text }: { text: string }) {
  return <>{text.split(' ').map((w, i) => <span key={i}><span className="word"><span style={{ animationDelay: `${i * 70}ms` }}>{w}</span></span>{' '}</span>)}</>
}

const REVEAL = 'main h2, main .card, main .panel, main .price-row, main .tr, main .tvl, main .faq-item, main details, .footer .wrap'

/** Plays an entrance once per element as it scrolls in. Nothing is hidden beforehand, so content never depends on it. */
export function useReveal(key: string) {
  useEffect(() => {
    if (reduced()) return
    const done = new WeakSet<Element>()
    const io = new IntersectionObserver((entries) => {
      entries.filter((e) => e.isIntersecting).forEach((e, i) => {
        io.unobserve(e.target)
        e.target.animate(
          [{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }],
          { duration: 650, delay: Math.min(i, 7) * 60, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' },
        )
      })
    })
    const scan = () => document.querySelectorAll(REVEAL).forEach((el) => {
      if (done.has(el)) return
      done.add(el)
      io.observe(el)
    })
    scan()
    const late = window.setTimeout(scan, 1500)
    return () => { window.clearTimeout(late); io.disconnect() }
  }, [key])
}

/** Tells hovered cards and buttons where the cursor is, so the ink spreads from that point. */
export function useInkHover() {
  useEffect(() => {
    const on = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.<HTMLElement>('.btn-dark, .card')
      if (!el) return
      const r = el.getBoundingClientRect()
      el.style.setProperty('--mx', `${e.clientX - r.left}px`)
      el.style.setProperty('--my', `${e.clientY - r.top}px`)
    }
    window.addEventListener('pointermove', on, { passive: true })
    return () => window.removeEventListener('pointermove', on)
  }, [])
}

/** Ink running down from the top edge of the footer. */
export function InkEdge() {
  return (
    <div className="ink-edge" aria-hidden>
      {[[3, 70, 58], [12, 44, 34], [23, 92, 88], [34, 50, 42], [45, 64, 54], [57, 104, 76], [67, 46, 36], [76, 80, 94], [86, 48, 44], [93, 68, 62]].map(([x, w, h], i) => (
        <svg key={x} viewBox="0 0 60 100" preserveAspectRatio="none" style={{ left: `${x}%`, width: w, height: h, animationDelay: `${-i * 0.9}s` }}>
          <path d="M0 0C13 0 17 9 17 26V84C17 105 43 105 43 84V26C43 9 47 0 60 0Z" />
        </svg>
      ))}
    </div>
  )
}

const SPARK_COLORS = ['177,141,249', '139,92,246', '196,170,255', '120,90,230', '255,170,120', '255,214,170']

/** Drifting, twinkling purple specks behind the dark landing page. */
export function Starfield() {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const cv = canvas.current, ctx = cv?.getContext('2d')
    if (!cv || !ctx) return
    const still = reduced()
    type Spark = { x: number; y: number; r: number; vx: number; vy: number; tw: number; ph: number; c: string; glow: boolean }
    let sparks: Spark[] = []
    let w = 0, h = 0, raf = 0, last = performance.now()

    const spawn = (y?: number): Spark => {
      const glow = Math.random() < 0.08
      return {
        x: Math.random() * w,
        y: y ?? Math.random() * h,
        r: glow ? 1.6 + Math.random() * 2.4 : 0.4 + Math.random() * 1.3,
        vx: (Math.random() - 0.3) * 9,
        vy: -(3 + Math.random() * 14),
        tw: 0.6 + Math.random() * 2.2,
        ph: Math.random() * Math.PI * 2,
        c: SPARK_COLORS[Math.random() < 0.12 ? 4 + Math.floor(Math.random() * 2) : Math.floor(Math.random() * 4)],
        glow,
      }
    }
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio)
      w = window.innerWidth; h = window.innerHeight
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const n = Math.min(260, Math.round((w * h) / 6500))
      sparks = Array.from({ length: n }, () => spawn())
      if (still) draw(last)
    }
    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const t = now / 1000
      ctx.clearRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'lighter'
      for (const s of sparks) {
        if (!still) {
          s.x += s.vx * dt; s.y += s.vy * dt
          if (s.y < -10 || s.x < -10 || s.x > w + 10) Object.assign(s, spawn(h + 5))
        }
        const a = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * s.tw + s.ph)) ** 3
        if (s.glow) {
          const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 4)
          g.addColorStop(0, `rgba(${s.c},${a * 0.9})`)
          g.addColorStop(1, `rgba(${s.c},0)`)
          ctx.fillStyle = g
          ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 4, 0, Math.PI * 2); ctx.fill()
        }
        ctx.fillStyle = `rgba(${s.c},${a})`
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill()
      }
      if (!still) raf = requestAnimationFrame(draw)
    }
    const vis = () => {
      cancelAnimationFrame(raf)
      last = performance.now()
      if (!document.hidden && !still) raf = requestAnimationFrame(draw)
    }
    resize()
    vis()
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', vis)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [])

  return (
    <div className="starfield" aria-hidden>
      <div className="nebula" />
      <canvas ref={canvas} />
    </div>
  )
}
