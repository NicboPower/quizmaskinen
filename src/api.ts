import { createClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'

const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
})

/** Fel som databasen formulerat för användaren. Allt annat är nätverksfel. */
export class GameError extends Error {}

export async function rpc<T = void>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name, args)
  if (error) {
    if (error.code === 'P0001') throw new GameError(error.message)
    throw new Error('Ingen kontakt med servern. Kontrollera nätet och försök igen.')
  }
  return data as T
}

const POLL_MS = 2500

/**
 * Håller en skärm uppdaterad. Servern signalerar ändringar via realtid och skärmen hämtar då nytt.
 * Den frågar också med jämna mellanrum, så att den hämtar sig om uppkopplingen bryts.
 */
export function useLive<T extends { rev: number }>(name: string, args: Record<string, unknown>, code: string) {
  const [state, setState] = useState<T | null>(null)
  const [error, setError] = useState<GameError | null>(null)
  const [offline, setOffline] = useState(false)
  const [gone, setGone] = useState(false)
  const rev = useRef<number | null>(null)
  const key = JSON.stringify(args)

  const refresh = useCallback(async () => {
    try {
      const next = await rpc<T & { unchanged?: true; gone?: true }>(name, { ...JSON.parse(key), p_rev: rev.current })
      setOffline(false)
      if (next.unchanged) return
      if (next.gone) return setGone(true)
      if (rev.current !== null && next.rev < rev.current) return // ett äldre svar som kom sent
      rev.current = next.rev
      setState(next)
    } catch (e) {
      if (e instanceof GameError) setError(e)
      else setOffline(true)
    }
  }, [name, key])

  useEffect(() => {
    rev.current = null
    void refresh()
    const timer = setInterval(refresh, POLL_MS)
    const onVisible = () => document.visibilityState === 'visible' && void refresh()
    document.addEventListener('visibilitychange', onVisible)
    const channel = supabase
      .channel(`game:${code}`)
      .on('broadcast', { event: 'changed' }, () => void refresh())
      .subscribe()
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      void supabase.removeChannel(channel)
    }
  }, [refresh, code])

  return { state, error, offline, gone, refresh }
}

/** Hämtar varje bild en gång. Misslyckade försök och tomma svar sparas inte. */
function imageLoader(fetch: (scope: string, id: string) => Promise<string | null>) {
  const cache = new Map<string, Promise<string | null>>()
  return (scope: string, id: string) => {
    let image = cache.get(id)
    if (!image) {
      image = fetch(scope, id)
      const forget = () => cache.delete(id)
      image.then((data) => data === null && forget(), forget)
      cache.set(id, image)
    }
    return image
  }
}

export const loadPhoto = imageLoader((code, id) => rpc('game_photo', { p_code: code, p_player: id }))
export const loadGameImage = imageLoader((code, id) => rpc('game_image', { p_code: code, p_image: id }))
export const loadAdminImage = imageLoader((key, id) => rpc('admin_image_get', { p_key: key, p_image: id }))

/** localStorage kan vara avstängt i privat läge. */
export const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) localStorage.removeItem(key)
      else localStorage.setItem(key, value)
    } catch {
      // Då gäller värdet bara tills sidan laddas om.
    }
  },
}
