import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { loadPhoto } from './api.ts'
import type { GameState, Player } from './types.ts'

export const playerUrl = (code: string) => `${location.origin}${location.pathname}#/g/${code}`

export function Avatar({ code, player, size = 48 }: { code: string; player: Player; size?: number }) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    if (player.hasPhoto) loadPhoto(code, player.id).then((p) => live && setSrc(p), () => {})
    return () => {
      live = false
    }
  }, [code, player.id, player.hasPhoto])
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {src ? <img src={src} alt="" /> : player.name.slice(0, 1).toUpperCase()}
    </span>
  )
}

export function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="message">
      <h1>{title}</h1>
      {children}
    </main>
  )
}

/** Kör en åtgärd, spärrar knappar under tiden och visar fel från servern. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return false
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, run }
}

/** Håller skärmen tänd där webbläsaren stödjer det. */
export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null
    let live = true
    const request = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        lock = await navigator.wakeLock?.request('screen')
        if (!live) void lock?.release()
      } catch {
        // Till exempel lågt batteri. Skärmen släcks då som vanligt.
      }
    }
    void request()
    document.addEventListener('visibilitychange', request)
    return () => {
      live = false
      document.removeEventListener('visibilitychange', request)
      void lock?.release()
    }
  }, [])
}

/** "Deltävling 2 av 3". */
export function Round({ state }: { state: GameState }) {
  return state.moment && <p className="kicker">Deltävling {state.moment.number} av {state.moment.count}</p>
}

export function TeamCards({ state }: { state: GameState }) {
  return (
    <div className="team-cards">
      {state.teams.map((t) => (
        <section key={t.id} className="team-card" data-team={t.color}>
          <h2>{t.name}</h2>
          <ul>
            {t.playerIds.map((id) => {
              const p = state.players.find((x) => x.id === id)
              return p && (
                <li key={id}>
                  <Avatar code={state.code} player={p} size={64} />
                  {p.name}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
