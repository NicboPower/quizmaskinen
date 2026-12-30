import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { GameState } from './types.ts'

/** Millisekunder. Tiderna för hur ridån och svepet rör sig ligger i style.css och ska stämma med de här. */
const CURTAIN = { cover: 1050, hold: 4000, leave: 1500 }
const WIPE = { cover: 500, hold: 1700, leave: 550 }

type Cue = { kind: 'curtain' | 'wipe'; label?: string; title: string; note?: string }
type Running = Cue & { id: number; step: 'cover' | 'hold' | 'leave' }

/** Det som avgör om TV:n byter scen. Nya svar, buzzar och facit sker inom samma scen. */
const sceneOf = ({ phase, moment, question }: GameState) =>
  phase === 'lobby' || phase === 'finished' ? phase
    : phase === 'teams' ? `teams ${moment?.id}`
      : question ? `question ${question.id}` : 'scores'

function cueBetween(prev: GameState, next: GameState): Cue | null {
  if (sceneOf(prev) === sceneOf(next) || next.phase === 'lobby') return null
  if (next.phase === 'finished') return { kind: 'curtain', label: 'Trumvirvel, tack', title: 'Vinnaren är …' }
  if (next.moment && (next.phase === 'teams' || prev.moment?.id !== next.moment.id)) {
    return {
      kind: 'curtain',
      label: next.moment.count > 1 && next.moment.number === next.moment.count
        ? 'Sista deltävlingen' : `Deltävling ${next.moment.number} av ${next.moment.count}`,
      title: next.moment.title,
      note: next.moment.mode === 'team' ? 'Nya lag lottas' : 'Alla mot alla',
    }
  }
  return { kind: 'wipe', title: next.question ? `Fråga ${next.question.number}` : 'Ställningen' }
}

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Lägger en övergång mellan två scener. `shown` är det TV:n ska visa: den gamla scenen ligger kvar
 * tills ridån eller svepet täcker skärmen, därefter gäller alltid det senaste läget.
 */
export function useStage(latest: GameState | null) {
  const [shown, setShown] = useState(latest)
  const [cue, setCue] = useState<Running | null>(null)
  const seen = useRef<GameState | null>(null)
  const running = useRef<Running | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  useEffect(() => {
    if (!latest) return
    const prev = seen.current
    seen.current = latest
    const put = (next: Running | null) => {
      running.current = next
      setCue(next)
    }
    const next = prev && !reducedMotion() ? cueBetween(prev, latest) : null
    const now = running.current
    const underway = now && now.step !== 'leave'

    if (next && !(underway && (now.kind === 'curtain' || next.kind === 'wipe'))) {
      const time = next.kind === 'curtain' ? CURTAIN : WIPE
      const id = (now?.id ?? 0) + 1
      clearTimeout(timer.current)
      put({ ...next, id, step: 'cover' })
      timer.current = setTimeout(() => {
        setShown(seen.current)
        put({ ...running.current!, step: 'hold' })
        timer.current = setTimeout(() => {
          put({ ...running.current!, step: 'leave' })
          timer.current = setTimeout(() => put(null), time.leave)
        }, time.hold)
      }, time.cover)
      return
    }
    // Spelledaren hann vidare medan övergången pågick: byt skylten, starta inte om.
    if (next && underway && next.kind === now.kind) put({ ...now, ...next })
    if (now?.step !== 'cover') setShown(latest)
  }, [latest])

  return { shown, cue }
}

/** Scenens innehåll. Krymper det om det är högre än skärmen, för TV:n går inte att skrolla. */
export function Fit({ children }: { children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = inner.current!
    const box = el.parentElement!
    const fit = () => {
      const scale = Math.min(1, box.clientHeight / el.offsetHeight)
      el.style.transform = scale < 1 ? `scale(${scale})` : ''
    }
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    observer.observe(box)
    fit()
    return () => observer.disconnect()
  }, [])
  return <div className="tv-scene"><div className="tv-fit" ref={inner}>{children}</div></div>
}

// ---------------------------------------------------------------- kulisser

const SKYLINE = (() => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const layer = (min: number, max: number, lit: number) => {
    let houses = ''
    const windows = ['', '', '']
    for (let x = -10; x < 1600;) {
      const width = 46 + Math.round(random() * 60)
      const height = min + Math.round(random() * (max - min))
      const top = 420 - height
      houses += `M${x} 420V${top}h${width}V420z`
      const roof = random()
      if (roof > 0.8) houses += `M${x + width / 2 - 2} ${top}v-46h4v46z`
      else if (roof > 0.55) houses += `M${x + 8} ${top}v-14h${width - 16}v14z`
      for (let wy = top + 12; wy < 410; wy += 15) {
        for (let wx = x + 8; wx < x + width - 9; wx += 12) {
          if (random() < lit) windows[Math.floor(random() * 3)] += `M${wx} ${wy}h5v7h-5z`
        }
      }
      x += width + 2
    }
    return { houses, windows }
  }
  return [layer(150, 370, 0.16), layer(60, 210, 0.3)]
})()

/** Studion bakom allt på TV:n: stadens ljus, strålkastare och scengolv. */
export function Backdrop({ phase }: { phase: GameState['phase'] }) {
  return (
    <div className="backdrop" data-phase={phase} aria-hidden>
      <svg className="skyline" viewBox="0 0 1600 420" preserveAspectRatio="xMidYMax slice">
        {SKYLINE.map((l, i) => (
          <g key={i} data-layer={i}>
            <path className="houses" d={l.houses} />
            {l.windows.map((d, j) => <path key={j} className="windows" d={d} />)}
          </g>
        ))}
      </svg>
      <i className="beam" /><i className="beam" /><i className="beam" />
      <div className="dimmer" />
      <div className="floor" />
    </div>
  )
}

/** Ridån är alltid framme. Öppen ligger den ihopdragen längs kanterna. */
export function Curtain({ cue }: { cue: Running | null }) {
  const curtain = cue?.kind === 'curtain' ? cue : null
  const last = useRef<Cue | null>(null)
  if (curtain) last.current = curtain
  const sign = last.current
  return (
    <div className="curtain" data-closed={!!curtain && curtain.step !== 'leave'} aria-hidden>
      <i /><i />
      <div className="valance" />
      {sign && (
        <div className="sign">
          <Bulbs />
          {sign.label && <p>{sign.label}</p>}
          <strong style={{ '--length': Math.max(9, sign.title.length) } as CSSProperties}>{sign.title}</strong>
          {sign.note && <p>{sign.note}</p>}
        </div>
      )}
      {cue?.kind === 'wipe' && <div key={cue.id} className="wipe" data-step={cue.step}><span>{cue.title}</span></div>}
    </div>
  )
}

/** Glödlampor som springer runt kanten på det element de ligger i. */
export function Bulbs({ round = false }: { round?: boolean }) {
  const box = useRef<HTMLSpanElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = box.current!
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const { w, h } = size
  const gap = innerWidth * 0.021
  const around = round ? Math.PI * w : 2 * (w + h)
  const count = Math.round(around / gap / 3) * 3
  const at = (i: number): [number, number] => {
    if (round) {
      const angle = (i / count) * 2 * Math.PI
      return [w / 2 + (w / 2) * Math.cos(angle), h / 2 + (h / 2) * Math.sin(angle)]
    }
    const d = (i / count) * around
    if (d < w) return [d, 0]
    if (d < w + h) return [w, d - w]
    if (d < 2 * w + h) return [2 * w + h - d, h]
    return [0, around - d]
  }
  return (
    <span className="bulbs" ref={box} aria-hidden>
      {w > 0 && [0, 1, 2].map((group) => (
        <svg key={group} width={w} height={h}>
          {Array.from({ length: count / 3 }, (_, i) => {
            const [cx, cy] = at(i * 3 + group)
            return <g key={i}><circle cx={cx} cy={cy} r={gap * 0.42} opacity=".3" /><circle cx={cx} cy={cy} r={gap * 0.22} /></g>
          })}
        </svg>
      ))}
    </span>
  )
}

// ---------------------------------------------------------------- konfetti

const PAPER = ['#ffc247', '#fff4dd', '#d5283f', '#5b8cff', '#8fd694']

/** Skjuter konfetti från båda sidorna varje gång `trigger` får ett nytt värde. Null ger ingen. */
export function Confetti({ trigger, salvos = 1, delay = 0 }: { trigger: string | null; salvos?: number; delay?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const el = canvas.current
    const ctx = el?.getContext('2d')
    if (!el || !ctx || !trigger || reducedMotion()) return
    const width = (el.width = innerWidth)
    const height = (el.height = innerHeight)
    const unit = Math.max(width, height) / 100
    let pieces: { x: number; y: number; vx: number; vy: number; size: number; turn: number; spin: number; color: string }[] = []
    const fire = () => {
      for (let i = 0; i < 130; i++) {
        const left = i % 2 === 0
        const power = (0.5 + Math.random()) * unit
        pieces.push({
          x: left ? 0 : width, y: height * 0.8,
          vx: (left ? 1 : -1) * power * (0.3 + Math.random() * 0.9), vy: -power * (1 + Math.random() * 0.5),
          size: unit * (0.5 + Math.random() * 0.6), turn: Math.random() * 6, spin: (Math.random() - 0.5) * 0.3,
          color: PAPER[i % PAPER.length],
        })
      }
    }
    let frame = 0
    let last = 0
    const draw = (now: number) => {
      const t = last ? Math.min(3, (now - last) / 16.7) : 1
      last = now
      ctx.clearRect(0, 0, width, height)
      for (const p of pieces) {
        p.vx *= 0.985 ** t
        p.vy = Math.min(p.vy + unit * 0.022 * t, unit * 0.3)
        p.x += p.vx * t
        p.y += p.vy * t
        p.turn += p.spin * t
        ctx.setTransform(Math.cos(p.turn), Math.sin(p.turn), -Math.sin(p.turn), Math.cos(p.turn), p.x, p.y)
        ctx.fillStyle = p.color
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, (p.size / 2) * Math.abs(Math.cos(p.turn * 2)) + 1)
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      pieces = pieces.filter((p) => p.y < height + 20)
      frame = pieces.length ? requestAnimationFrame(draw) : 0
    }
    const timers = Array.from({ length: salvos }, (_, i) => setTimeout(() => {
      fire()
      if (!frame) {
        last = 0
        frame = requestAnimationFrame(draw)
      }
    }, delay + i * 1100))
    return () => {
      timers.forEach(clearTimeout)
      cancelAnimationFrame(frame)
      ctx.clearRect(0, 0, width, height)
    }
  }, [trigger, salvos, delay])
  return <canvas className="confetti" ref={canvas} aria-hidden />
}
