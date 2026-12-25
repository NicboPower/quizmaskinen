import { type FormEvent, useEffect, useState } from 'react'
import { rpc, store, useLive } from './api.ts'
import { AnswerForm } from './AnswerForm.tsx'
import { Buzzer } from './Blur.tsx'
import { selfie } from './image.ts'
import { describe, ranking } from './questions.ts'
import { Headline } from './Headline.tsx'
import { Confetti } from './Stage.tsx'
import type { GameState, PlayerState, Song } from './types.ts'
import { useAutoReload } from './update.ts'
import { Avatar, Message, Round, useAction, useWakeLock } from './ui.tsx'

export function PlayerPage({ code }: { code: string }) {
  const storageKey = `quiz-token-${code}`
  const [token, setToken] = useState(() => store.get(storageKey))
  const save = (t: string | null) => {
    store.set(storageKey, t)
    setToken(t)
  }
  return token ? (
    <Play key={token} code={code} token={token} onGone={() => save(null)} />
  ) : (
    <Join code={code} onJoined={save} />
  )
}

// ---------------------------------------------------------------- gå med

function SongFields({ song, onChange }: { song: Song; onChange: (s: Song) => void }) {
  return (
    <>
      <label className="field">
        Låt
        <input value={song.title} maxLength={100} onChange={(e) => onChange({ ...song, title: e.target.value })} />
      </label>
      <label className="field">
        Artist
        <input value={song.artist} maxLength={100} onChange={(e) => onChange({ ...song, artist: e.target.value })} />
      </label>
    </>
  )
}

function Join({ code, onJoined }: { code: string; onJoined: (token: string) => void }) {
  const [game, setGame] = useState<GameState | null>(null)
  const [missing, setMissing] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [photo, setPhoto] = useState<string | null>(null)
  const [song, setSong] = useState<Song>({ artist: '', title: '' })
  const [returning, setReturning] = useState(false)
  const { busy, error, run } = useAction()

  useEffect(() => {
    rpc<GameState>('game_state', { p_code: code }).then(setGame, (e: Error) => setMissing(e.message))
  }, [code])

  if (missing) {
    return (
      <Message title={missing}>
        <p>Kontrollera koden {code} eller skanna QR-koden igen.</p>
        <a className="button" href="#/">Skriv en annan kod</a>
      </Message>
    )
  }
  if (!game) return <Message title="Ansluter …" />
  if (returning) return <Rejoin code={code} onJoined={onJoined} onBack={() => setReturning(false)} />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      onJoined(await rpc<string>('player_join', { p_code: code, p_name: name, p_photo: photo, p_song: song }))
    })
  }

  return (
    <main className="phone">
      <form className="stack" onSubmit={submit}>
        <h1>{game.title}</h1>
        <label className="selfie">
          {photo ? <img src={photo} alt="Din selfie" /> : <span aria-hidden>🤳</span>}
          <span className="selfie-text">{photo ? 'Ta om' : 'Ta en selfie'}</span>
          <input type="file" accept="image/*" capture="user"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void run(async () => setPhoto(await selfie(file)))
            }} />
        </label>
        <label className="field">
          Namn
          <input value={name} maxLength={24} autoComplete="given-name" onChange={(e) => setName(e.target.value)} />
        </label>
        <fieldset>
          <legend>Din låt för 2026</legend>
          <p className="hint">Berätta inte för någon. Du kan ändra den tills quizet börjar.</p>
          <SongFields song={song} onChange={setSong} />
        </fieldset>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy || !name.trim() || !photo}>Gå med</button>
        {!photo && <p className="hint">Du behöver en selfie för att gå med.</p>}
        <button type="button" onClick={() => setReturning(true)}>Jag har en deltagarkod</button>
      </form>
    </main>
  )
}

/** Tillbaka in i samma spel från en annan mobil eller webbläsare. */
function Rejoin({ code, onJoined, onBack }: { code: string; onJoined: (token: string) => void; onBack: () => void }) {
  const [value, setValue] = useState('')
  const { busy, error, run } = useAction()
  return (
    <main className="phone">
      <form className="stack" onSubmit={(e) => {
        e.preventDefault()
        void run(async () => onJoined(await rpc<string>('player_rejoin', { p_code: code, p_player_code: value })))
      }}>
        <h1>Kom tillbaka in i spelet</h1>
        <p>Be spelledaren läsa upp din deltagarkod. Du behåller namn, lag och poäng.</p>
        <label className="field">
          Deltagarkod
          <input className="code-input" value={value} maxLength={4} inputMode="numeric" autoComplete="off" autoFocus
            onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy || value.length !== 4}>Gå in</button>
        <button type="button" onClick={onBack}>Jag är ny i spelet</button>
      </form>
    </main>
  )
}

// ---------------------------------------------------------------- spela

function Play({ code, token, onGone }: { code: string; token: string; onGone: () => void }) {
  const { state, error, offline, gone, refresh } = useLive<PlayerState>('player_state', { p_token: token }, code)
  useWakeLock()
  useAutoReload(state?.question?.id)

  if (gone) {
    return (
      <Message title="Du är inte med i spelet längre">
        <p>Spelledaren har tagit bort dig, eller så är du inne på en annan mobil.</p>
        <button className="primary" onClick={onGone}>Gå med igen</button>
      </Message>
    )
  }
  if (error) return <Message title={error.message} />
  if (!state) return <Message title={offline ? 'Ingen kontakt med servern' : 'Ansluter …'} />

  const me = state.players.find((p) => p.id === state.me.id)!
  const team = state.teams.find((t) => t.id === state.me.respondentId)
  const inMoment = !['lobby', 'finished'].includes(state.phase)
  return (
    <main className="phone" data-team={inMoment ? team?.color : undefined}>
      <header className="phone-top">
        <Avatar code={code} player={me} size={40} />
        <span>
          <strong>{me.name}</strong>
          {inMoment && team && <small>{team.name}</small>}
        </span>
        <span className="score">{me.score} p</span>
      </header>
      {offline && <p className="offline" role="status">Tappade kontakten, försöker igen …</p>}
      <PlayerPhase state={state} token={token} refresh={refresh} />
    </main>
  )
}

function PlayerPhase({ state, token, refresh }: { state: PlayerState; token: string; refresh: () => Promise<void> }) {
  const { question, me, myAnswer } = state
  const team = state.teams.find((t) => t.id === me.respondentId)

  if (state.phase === 'lobby') return <Lobby state={state} token={token} refresh={refresh} />

  if (state.phase === 'teams') {
    if (state.moment?.mode === 'individual') {
      return <div className="stack center"><Round state={state} /><h1>{state.moment.title}</h1><p>Nu tävlar alla var för sig.</p></div>
    }
    return (
      <div className="stack center">
        <Round state={state} />
        {team ? <><p>Du är med i</p><h1 className="huge">{team.name}</h1></> : <h1>Spelledaren sätter ihop lagen</h1>}
        {team && (
          <ul className="mates">
            {team.playerIds.map((id) => {
              const p = state.players.find((x) => x.id === id)
              return p && <li key={id}><Avatar code={state.code} player={p} size={72} />{p.name}</li>
            })}
          </ul>
        )}
      </div>
    )
  }

  if (question && state.phase === 'open') {
    return (
      <div className="stack">
        <p className="kicker">Fråga {question.number}</p>
        <h1>{question.prompt}</h1>
        {question.config.emoji && <p className="emoji">{question.config.emoji}</p>}
        {question.config.headline && <Headline text={question.config.headline} />}
        {me.respondentId && question.buzz ? (
          <Buzzer state={state} question={question} buzz={question.buzz} token={token} refresh={refresh} />
        ) : me.respondentId ? (
          <AnswerForm key={question.id} state={state} question={question} token={token} refresh={refresh} />
        ) : (
          <p>Du är inte med i något lag. Säg till spelledaren.</p>
        )}
      </div>
    )
  }

  if (question && state.phase === 'closed') {
    return (
      <div className="stack center">
        <h1>Svaren är stängda</h1>
        {myAnswer && <p>{state.moment?.mode === 'team' ? 'Ni' : 'Du'} svarade <strong>{describe(question, myAnswer.value, state.players)}</strong></p>}
        <p>Facit kommer på TV:n.</p>
      </div>
    )
  }

  if (question && state.phase === 'reveal' && state.reveal) {
    const result = state.reveal.results.find((r) => r.id === me.respondentId)
    return (
      <div className="stack center verdict" data-right={!!result?.points}>
        <Confetti trigger={result?.points ? question.id : null} />
        <p className="huge">{result?.points ? `+${result.points}` : '0'}</p>
        <h1>{result?.points ? 'Rätt!' : 'Inga poäng den här gången'}</h1>
        <p>Rätt svar: <strong>{describe(question, state.reveal.answer, state.players)}</strong></p>
      </div>
    )
  }

  const place = ranking(state).find((p) => p.id === me.id)!
  return (
    <div className="stack center">
      <p>{state.phase === 'finished' ? 'Du slutade på plats' : 'Du ligger på plats'}</p>
      <p className="huge">{place.place}</p>
      <p>{place.score} poäng av {state.players.length} deltagare</p>
    </div>
  )
}

function Lobby({ state, token, refresh }: { state: PlayerState; token: string; refresh: () => Promise<void> }) {
  const [draft, setDraft] = useState<Song | null>(null)
  const { busy, error, run } = useAction()
  const { song } = state.me
  return (
    <div className="stack center">
      <h1>Du är med!</h1>
      <p>Håll sidan öppen. {state.title} börjar när spelledaren startar.</p>
      {draft ? (
        <form
          className="stack song-form"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              await rpc('player_set_song', { p_token: token, p_song: draft })
              await refresh()
              setDraft(null)
            })
          }}
        >
          <SongFields song={draft} onChange={setDraft} />
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>Spara låten</button>
        </form>
      ) : (
        <div className="song-card">
          <p>Din låt för 2026</p>
          <strong>{song ? [song.title, song.artist].filter(Boolean).join(' – ') : 'Ingen låt vald än'}</strong>
          <button onClick={() => setDraft(song ?? { artist: '', title: '' })}>{song ? 'Ändra' : 'Välj låt'}</button>
        </div>
      )}
    </div>
  )
}

