import { useCallback, useEffect, useState } from 'react'
import { GameError, rpc, store } from './api.ts'
import { Editor } from './Editor.tsx'
import { HostGame } from './HostGame.tsx'
import type { Quiz, QuizSummary } from './types.ts'
import { useAction } from './ui.tsx'
import { useNewVersion } from './update.ts'

const KEY = 'quiz-spelledarkod'

export function Host({ path }: { path: string[] }) {
  const newer = useNewVersion()
  return (
    <>
      {newer && (
        <p className="update-bar" role="status">
          En ny version av appen finns. <button onClick={() => location.reload()}>Ladda om</button>
        </p>
      )}
      <HostPage path={path} />
    </>
  )
}

function HostPage({ path }: { path: string[] }) {
  const [key, setKey] = useState(() => store.get(KEY))
  if (!key) return <Login onKey={(k) => { store.set(KEY, k); setKey(k) }} />
  const [page, id] = path
  if (page === 'quiz' && id) return <Editor key={id} adminKey={key} id={id} />
  if (page === 'spel' && id) return <HostGame key={id} adminKey={key} code={id.toUpperCase()} />
  return <QuizList adminKey={key} onLogout={() => { store.set(KEY, null); setKey(null) }} />
}

function Login({ onKey }: { onKey: (key: string) => void }) {
  const [value, setValue] = useState('')
  const { busy, error, run } = useAction()
  return (
    <main className="desk login">
      <form className="stack" onSubmit={(e) => {
        e.preventDefault()
        const key = value.trim()
        void run(async () => {
          await rpc('admin_check', { p_key: key })
          onKey(key)
        })
      }}>
        <h1>Spelledare</h1>
        <label className="field">
          Spelledarkod
          <input type="password" value={value} autoComplete="current-password" onChange={(e) => setValue(e.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy || !value.trim()}>Logga in</button>
      </form>
    </main>
  )
}

const phaseName = {
  lobby: 'Väntar på start', teams: 'Pågår', open: 'Pågår', closed: 'Pågår', reveal: 'Pågår', scores: 'Pågår', finished: 'Avslutat',
}

function QuizList({ adminKey, onLogout }: { adminKey: string; onLogout: () => void }) {
  const [list, setList] = useState<QuizSummary[] | null>(null)
  const { busy, error, run } = useAction()

  const load = useCallback(async () => {
    try {
      setList(await rpc<QuizSummary[]>('admin_list', { p_key: adminKey }))
    } catch (e) {
      if (e instanceof GameError) onLogout() // koden har bytts
      throw e
    }
  }, [adminKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => void run(load), [run, load])

  const save = (quiz: Quiz) => rpc('admin_quiz_save', { p_key: adminKey, p_quiz: quiz })
  const create = () => run(async () => {
    const id = crypto.randomUUID()
    await save({
      id, title: 'Nytt quiz',
      moments: [{
        id: crypto.randomUUID(), kind: 'questions', title: 'Deltävling 1', mode: 'individual',
        config: { teamCount: 2 }, questions: [],
      }],
    })
    location.hash = `#/spelledare/quiz/${id}`
  })
  const duplicate = (id: string) => run(async () => {
    const quiz = await rpc<Quiz>('admin_quiz_get', { p_key: adminKey, p_id: id })
    await save({
      ...quiz, id: crypto.randomUUID(), title: `${quiz.title} (kopia)`,
      moments: quiz.moments.map((m) => ({
        ...m, id: crypto.randomUUID(), questions: m.questions.map((q) => ({ ...q, id: crypto.randomUUID() })),
      })),
    })
    await load()
  })
  const start = (quiz: QuizSummary) => {
    const ongoing = quiz.games.find((g) => g.phase !== 'finished' && g.playerCount > 0)
    if (ongoing && !confirm(`Spelet ${ongoing.code} med ${ongoing.playerCount} deltagare är inte avslutat. Ett nytt spel börjar om utan deltagare och poäng. Starta ett nytt ändå?`)) return
    void run(async () => {
      const code = await rpc<string>('admin_game_create', { p_key: adminKey, p_quiz: quiz.id })
      location.hash = `#/spelledare/spel/${code}`
    })
  }

  return (
    <main className="desk">
      <header className="desk-top">
        <h1>Quizmaskinen</h1>
        <button className="primary" disabled={busy} onClick={() => void create()}>Nytt quiz</button>
        <button className="plain" onClick={onLogout}>Logga ut</button>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {list?.length === 0 && <p className="empty">Här är tomt. Skapa ditt första quiz med knappen uppe till höger.</p>}
      {list?.map((q) => (
        <section key={q.id} className="quiz-row">
          <div>
            <h2><a href={`#/spelledare/quiz/${q.id}`}>{q.title}</a></h2>
            <p>{q.questionCount} {q.questionCount === 1 ? 'fråga' : 'frågor'}</p>
          </div>
          <div className="row">
            <a className="button" href={`#/spelledare/quiz/${q.id}`}>Redigera</a>
            <button disabled={busy} onClick={() => void duplicate(q.id)}>Kopiera</button>
            <button disabled={busy} className="danger" onClick={() => {
              if (confirm(`Ta bort "${q.title}" med alla frågor, spel och poäng? Det går inte att ångra.`)) {
                void run(async () => { await rpc('admin_quiz_delete', { p_key: adminKey, p_id: q.id }); await load() })
              }
            }}>Ta bort</button>
            <button disabled={busy || !q.questionCount} className="primary" onClick={() => start(q)}>Starta nytt spel</button>
          </div>
          {q.games.length > 0 && (
            <ul className="games">
              {q.games.map((g) => (
                <li key={g.code}>
                  <a href={`#/spelledare/spel/${g.code}`}>{g.phase === 'finished' ? 'Öppna' : 'Fortsätt'} {g.code}</a>
                  <span>{phaseName[g.phase]}</span>
                  <span>{g.playerCount} deltagare</span>
                  <span>{new Date(g.createdAt).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  <button className="plain danger" disabled={busy} onClick={() => {
                    if (confirm(`Ta bort spelet ${g.code} med deltagare, bilder och poäng? Det går inte att ångra.`)) {
                      void run(async () => { await rpc('admin_game_delete', { p_key: adminKey, p_code: g.code }); await load() })
                    }
                  }}>Ta bort</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </main>
  )
}
