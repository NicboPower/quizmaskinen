import { useEffect, useState } from 'react'

declare const __VERSION__: string
const CHECK_MS = 30_000

/** Sant när en nyare version än den här är publicerad. Kollas löpande och varje gång `trigger` ändras. */
export function useNewVersion(trigger?: unknown): boolean {
  const [newer, setNewer] = useState(false)
  useEffect(() => {
    if (!__VERSION__) return
    let live = true
    const check = async () => {
      try {
        const res = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })
        const { version } = await res.json()
        if (live && res.ok) setNewer(version !== __VERSION__)
      } catch {
        // Inget nät eller pågående publicering. Nästa koll får avgöra.
      }
    }
    void check()
    const timer = setInterval(check, CHECK_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [trigger])
  return newer
}

/**
 * Laddar om mobil och TV när en ny version finns. Allt läge ligger på servern, så inget går förlorat.
 * Väntar medan någon skriver, och gör högst ett försök i minuten om den gamla sidan ligger kvar i en cache.
 */
export function useAutoReload(trigger: unknown) {
  const newer = useNewVersion(trigger)
  useEffect(() => {
    if (!newer) return
    const attempt = () => {
      if (document.activeElement instanceof HTMLInputElement && document.activeElement.type !== 'range') return
      try {
        if (Date.now() - Number(sessionStorage.getItem('quiz-reload') ?? 0) < 60_000) return
        sessionStorage.setItem('quiz-reload', String(Date.now()))
      } catch {
        return // utan minne av försöken kan sidan fastna i omladdningar
      }
      location.reload()
    }
    attempt()
    const timer = setInterval(attempt, 2000)
    return () => clearInterval(timer)
  }, [newer])
}
