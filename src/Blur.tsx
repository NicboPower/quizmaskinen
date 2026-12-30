import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { loadAdminImage, loadGameImage, rpc } from './api.ts'
import { DEFAULT_BLUR_SECONDS, DEFAULT_LOCK_SECONDS } from './questions.ts'
import { type Buzz, type GameState, type LiveQuestion, type PlayerState, respondentsOf } from './types.ts'
import { useAction } from './ui.tsx'

/** Bildens klocka i millisekunder. Servern skickar läget vid varje ändring och skärmen räknar vidare själv. */
function useBuzzClock(buzz: Buzz) {
  const received = useMemo(() => ({ buzz, at: performance.now() }), [buzz])
  return useCallback(
    () => Math.max(0, received.buzz.elapsed + (received.buzz.running ? performance.now() - received.at : 0)),
    [received],
  )
}

/** Ritar om med jämna mellanrum, för nedräkningar. */
function useTick(on: boolean) {
  const [, tick] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!on) return
    const timer = setInterval(tick, 200)
    return () => clearInterval(timer)
  }, [on])
}

const lockedSeconds = (buzz: Buzz, id: string, elapsed: number) => Math.max(0, Math.ceil(((buzz.locked[id] ?? 0) - elapsed) / 1000))

function buzzer(state: GameState, buzz: Buzz) {
  const respondent = respondentsOf(state).find((r) => r.id === buzz.by)
  const player = state.players.find((p) => p.id === buzz.playerId)
  return { respondent, name: player?.name ?? respondent?.name ?? 'Någon' }
}

// ---------------------------------------------------------------- TV

export function BlurImage({ code, question, sharp }: { code: string; question: LiveQuestion & { buzz: Buzz }; sharp: boolean }) {
  const { imageId, seconds = DEFAULT_BLUR_SECONDS } = question.config
  const [src, setSrc] = useState<string | null>(null)
  const img = useRef<HTMLImageElement>(null)
  const elapsed = useBuzzClock(question.buzz)

  useEffect(() => {
    if (!imageId) return
    let live = true
    let retry: ReturnType<typeof setTimeout>
    const load = () => loadGameImage(code, imageId).then(
      (data) => live && setSrc(data),
      () => { if (live) retry = setTimeout(load, 1500) },
    )
    void load()
    return () => {
      live = false
      clearTimeout(retry)
    }
  }, [code, imageId])

  useEffect(() => {
    let frame = 0
    const paint = () => {
      const el = img.current
      if (el) {
        const left = sharp ? 0 : Math.max(0, 1 - elapsed() / (seconds * 1000))
        // Ögat känner igen ansikten sent, så suddigheten minskar snabbt först och långsamt mot slutet.
        const radius = Math.max(el.clientWidth, el.clientHeight) * 0.09 * left ** 1.7
        el.style.filter = radius < 0.3 ? 'none' : `blur(${radius.toFixed(1)}px)`
      }
      if (!sharp) frame = requestAnimationFrame(paint)
    }
    paint()
    return () => cancelAnimationFrame(frame)
  }, [elapsed, seconds, sharp, src])

  return (
    <div className="blur-frame">
      {src ? <img ref={img} src={src} alt={sharp ? '' : 'Suddig bild'} style={{ filter: 'blur(9vw)' }} /> : <p>Hämtar bilden …</p>}
    </div>
  )
}

export function TvBuzzStatus({ state, buzz }: { state: GameState; buzz: Buzz }) {
  const elapsed = useBuzzClock(buzz)
  useTick(buzz.running)
  const { respondent, name } = buzzer(state, buzz)
  if (buzz.by) {
    return (
      <div className="buzzed" role="status" data-team={respondent?.color ?? undefined}>
        <strong>{name}</strong>
        <span>{respondent && respondent.name !== name ? `${respondent.name} svarar` : 'svarar'}</span>
      </div>
    )
  }
  return (
    <ul className="tv-status">
      {respondentsOf(state).map((r) => {
        const wait = lockedSeconds(buzz, r.id, elapsed())
        return (
          <li key={r.id} data-team={r.color ?? undefined} data-answered={!wait}>
            <strong>{r.name}</strong>
            <span>{wait ? `${r.color ? 'Utelåsta' : 'Utelåst'} i ${wait} s` : 'Kan buzza'}</span>
          </li>
        )
      })}
    </ul>
  )
}

// ---------------------------------------------------------------- mobil

export function Buzzer({ state, question, buzz, token, refresh }: {
  state: PlayerState; question: LiveQuestion; buzz: Buzz; token: string; refresh: () => Promise<void>
}) {
  const { busy, error, run } = useAction()
  const elapsed = useBuzzClock(buzz)
  useTick(buzz.running)
  const mine = state.me.respondentId!
  const inTeam = state.moment?.mode === 'team'

  if (buzz.by) {
    const { respondent, name } = buzzer(state, buzz)
    const text = buzz.by !== mine
      ? `${respondent?.name ?? name} buzzade först`
      : buzz.playerId === state.me.id ? 'Du buzzade! Svara högt nu.' : `${name} buzzade. Svara högt nu.`
    return <div className="buzzer" data-state={buzz.by === mine ? 'mine' : 'wait'} role="status">{text}</div>
  }
  const wait = lockedSeconds(buzz, mine, elapsed())
  return (
    <>
      <button className="buzzer" data-state={wait ? 'locked' : 'ready'} disabled={busy || wait > 0}
        onClick={() => void run(async () => {
          navigator.vibrate?.(60)
          await rpc('player_buzz', { p_token: token, p_question: question.id })
          await refresh()
        })}>
        {wait ? <>Fel svar<b>{wait}</b></> : 'Buzza!'}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
      <p className="hint center">{inTeam ? 'Svarar ni fel blir hela laget utelåst en stund.' : 'Svarar du fel blir du utelåst en stund.'}</p>
    </>
  )
}

// ---------------------------------------------------------------- spelledare

export function HostBuzz({ state, question, buzz, busy, onRight, onResume, onGiveUp }: {
  state: GameState; question: LiveQuestion; buzz: Buzz; busy: boolean
  onRight: (respondent: string) => void; onResume: (lock: boolean) => void; onGiveUp: () => void
}) {
  const elapsed = useBuzzClock(buzz)
  useTick(buzz.running)
  const { seconds = DEFAULT_BLUR_SECONDS, lockSeconds = DEFAULT_LOCK_SECONDS } = question.config
  const { respondent, name } = buzzer(state, buzz)
  const now = elapsed()
  const at = Math.min(seconds, Math.floor(now / 1000))
  return (
    <>
      <div className="host-buzz" role="status" data-team={respondent?.color ?? undefined} data-on={!!buzz.by}>
        {buzz.by ? (
          <><strong>{name} buzzade</strong><span>{respondent && respondent.name !== name && `${respondent.name}, `}efter {at} s. Bilden står still.</span></>
        ) : (
          <><strong>Väntar på en buzz</strong><span>{at < seconds ? `Skarp om ${seconds - at} s` : 'Bilden är helt skarp'}</span></>
        )}
        {!buzz.by && respondentsOf(state).map((r) => {
          const wait = lockedSeconds(buzz, r.id, now)
          return wait > 0 && <span key={r.id}>{r.name} är {r.color ? 'utelåsta' : 'utelåst'} i {wait} s</span>
        })}
      </div>
      <div className="actions">
        {buzz.by ? (
          <>
            <button disabled={busy} onClick={() => onResume(false)}>Ångra buzzen</button>
            <button className="wrong" disabled={busy} onClick={() => onResume(true)}>Fel, lås ute i {lockSeconds} s</button>
            <button className="primary" disabled={busy} onClick={() => onRight(buzz.by!)}>Rätt svar</button>
          </>
        ) : (
          <button disabled={busy} onClick={onGiveUp}>Ingen kom på det, visa facit</button>
        )}
      </div>
    </>
  )
}

export function AdminImage({ adminKey, id }: { adminKey: string; id: string }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setSrc(null)
    loadAdminImage(adminKey, id).then((data) => live && setSrc(data), () => {})
    return () => {
      live = false
    }
  }, [adminKey, id])
  return src ? <img className="admin-image" src={src} alt="Bilden i frågan" /> : null
}
