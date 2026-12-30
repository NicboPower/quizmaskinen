import { useEffect, useState } from 'react'
import { rpc, useLive } from './api.ts'
import { AdminImage, HostBuzz } from './Blur.tsx'
import { Headline } from './Headline.tsx'
import { describe, gradedParts, isOral, parseMedia, problems, questionTypes, ranking, suggest, toResult } from './questions.ts'
import { type HostState, type Media, type Moment, type Question, type Quiz, type ResultDetail, respondentsOf } from './types.ts'
import { Avatar, Message, playerUrl, useAction } from './ui.tsx'

type Call = (fn: string, args?: Record<string, unknown>) => Promise<boolean>

export function HostGame({ adminKey, code }: { adminKey: string; code: string }) {
  const live = useLive<HostState>('host_state', { p_key: adminKey, p_code: code }, code)
  const { state, refresh } = live
  const [quiz, setQuiz] = useState<Quiz | null>(null)
  /** Frågan som förbereds i spelledarvyn men ännu inte visas för någon annan. */
  const [preview, setPreview] = useState<string | null>(null)
  const { busy, error, run } = useAction()

  const quizId = state?.quizId
  const updated = state?.quizUpdated
  useEffect(() => {
    if (quizId) void run(async () => setQuiz(await rpc<Quiz>('admin_quiz_get', { p_key: adminKey, p_id: quizId })))
  }, [adminKey, quizId, updated, run])

  if (live.error) return <Message title={live.error.message}><a className="button" href="#/spelledare">Till alla quiz</a></Message>
  if (!state || !quiz) return <Message title={live.offline ? 'Ingen kontakt med servern' : 'Hämtar spelet …'} />

  const call: Call = (fn, args = {}) =>
    run(async () => {
      await rpc(fn, { p_key: adminKey, p_code: code, ...args })
      await refresh()
    })

  const liveQuestion = ['open', 'closed', 'reveal'].includes(state.phase) ? state.questionId : null
  const shownId = preview ?? liveQuestion
  const shownMoment = quiz.moments.find((m) => m.questions.some((q) => q.id === shownId))
  const shown = shownMoment?.questions.find((q) => q.id === shownId)
  const revealed = new Set(state.played.filter((p) => p.revealed).map((p) => p.questionId))

  const moment = quiz.moments.find((m) => m.id === state.moment?.id)
  const nextQuestion = moment?.questions.find((q) => !revealed.has(q.id) && q.id !== liveQuestion)
  const nextMoment = quiz.moments.find((m) => m.id !== moment?.id && m.questions.length > 0 && m.questions.every((q) => !revealed.has(q.id)))

  const startMoment = (m: Moment) => {
    setPreview(null)
    return m.mode === 'team'
      ? call('host_teams', { p_moment: m.id, p_count: m.config.teamCount ?? 2 })
      : call('host_phase', { p_phase: 'teams', p_moment: m.id })
  }

  const forward = nextQuestion ? (
    <button className="primary" onClick={() => setPreview(nextQuestion.id)}>
      {revealed.size && moment?.questions.some((q) => revealed.has(q.id)) ? 'Nästa fråga' : 'Till första frågan'}
    </button>
  ) : nextMoment ? (
    <button className="primary" disabled={busy || !state.players.length} onClick={() => void startMoment(nextMoment)}>Starta {nextMoment.title}</button>
  ) : (
    state.phase !== 'finished' && <button className="primary" disabled={busy} onClick={() => void call('host_phase', { p_phase: 'finished' })}>Avsluta och visa slutställning</button>
  )
  const showScores = (
    <button disabled={busy} onClick={() => { setPreview(null); void call('host_phase', { p_phase: 'scores' }) }}>Visa ställningen</button>
  )

  return (
    <main className="desk host">
      <header className="desk-top">
        <a className="button" href="#/spelledare">← Alla quiz</a>
        <h1>{quiz.title}</h1>
        <span className="code-badge">Kod <strong>{code}</strong></span>
        <button disabled={busy || ['lobby', 'open', 'closed'].includes(state.phase)}
          onClick={() => { setPreview(null); void call('host_phase', { p_phase: 'lobby' }) }}>Visa QR-koden på TV:n</button>
        <button onClick={() => void run(() => navigator.clipboard.writeText(playerUrl(code)))}>Kopiera länk till mobilen</button>
        <a className="button" href={`#/tv/${code}`} target="_blank" rel="noreferrer">Öppna TV-vyn</a>
      </header>
      {live.offline && <p className="offline" role="status">Tappade kontakten, försöker igen …</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <div className="host-grid">
        <nav className="run-order" aria-label="Deltävlingar">
          {quiz.moments.map((m, i) => (
            <section key={m.id}>
              <h2>{i + 1}. {m.title}</h2>
              <p>{m.mode === 'team' ? 'Lagtävling' : 'Individuell'}</p>
              <ol>
                {m.questions.map((q) => (
                  <li key={q.id}>
                    <button aria-current={q.id === shownId} data-done={revealed.has(q.id)} onClick={() => {
                      if (q.id === liveQuestion) return setPreview(null)
                      setPreview(q.id)
                    }}>
                      <span>{q.prompt || 'Fråga utan text'}</span>
                      <small>{questionTypes[q.type].name}{revealed.has(q.id) ? ', spelad' : ''}</small>
                    </button>
                  </li>
                ))}
              </ol>
              <button className="plain" disabled={busy || !state.players.length} onClick={() => {
                const started = state.moment?.id === m.id && state.teams.length > 0
                if (!started || confirm('Slumpa nya lag? Poäng som redan delats ut ligger kvar på personerna.')) void startMoment(m)
              }}>{m.mode === 'team' ? (state.moment?.id === m.id ? 'Slumpa nya lag' : 'Starta deltävlingen') : 'Starta deltävlingen'}</button>
            </section>
          ))}
          <a href={`#/spelledare/quiz/${quiz.id}`}>Redigera frågorna</a>
        </nav>

        <section className="stage">
          {shown && shownMoment ? (
            <QuestionStage key={shown.id} adminKey={adminKey} question={shown} moment={shownMoment} state={state} busy={busy} call={call}
              preview={preview !== null} closePreview={() => setPreview(null)}
              needsTeams={shownMoment.mode === 'team' && (state.moment?.id !== shownMoment.id || !state.teams.length)}
              after={<>{showScores}{forward}</>} />
          ) : state.phase === 'lobby' ? (
            <>
              <h2>{state.players.length ? `${state.players.length} har anslutit` : 'Väntar på deltagare'}</h2>
              <p>Öppna TV-vyn och dra fönstret till TV:n. Deltagarna skannar QR-koden där. Starta när alla är med.</p>
              <div className="actions">{forward}</div>
            </>
          ) : state.phase === 'teams' ? (
            <Teams state={state} busy={busy} call={call} next={forward} />
          ) : (
            <>
              <h2>{state.phase === 'finished' ? 'Quizet är slut' : 'Ställningen visas på TV:n'}</h2>
              <div className="actions">
                {state.phase === 'finished' && showScores}
                {forward}
              </div>
            </>
          )}
        </section>

        <Players state={state} busy={busy} call={call} />
      </div>
    </main>
  )
}

// ---------------------------------------------------------------- lag och deltagare

function Teams({ state, busy, call, next }: { state: HostState; busy: boolean; call: Call; next: React.ReactNode }) {
  if (state.moment?.mode === 'individual') {
    return <><h2>{state.moment.title}</h2><p>Alla tävlar var för sig.</p><div className="actions">{next}</div></>
  }
  return (
    <>
      <h2>Lagen i {state.moment?.title}</h2>
      <table className="team-table">
        <tbody>
          {state.players.map((p) => {
            const team = state.teams.find((t) => t.playerIds.includes(p.id))
            return (
              <tr key={p.id}>
                <th scope="row">{p.name}</th>
                <td>
                  <select aria-label={`Lag för ${p.name}`} value={team?.id ?? ''} disabled={busy} data-team={team?.color}
                    onChange={(e) => void call('host_team_move', { p_player: p.id, p_team: e.target.value })}>
                    {!team && <option value="">Välj lag</option>}
                    {state.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="actions">
        <button disabled={busy} onClick={() => void call('host_teams', { p_moment: state.moment!.id, p_count: state.teams.length })}>Slumpa om</button>
        {next}
      </div>
    </>
  )
}

/** Ställningen. Poängen går att ändra när som helst, oavsett vad som visas på TV:n. */
function Players({ state, busy, call }: { state: HostState; busy: boolean; call: Call }) {
  const [amount, setAmount] = useState(1)
  const adjust = (name: string, change: (points: number) => void) => (
    <span className="adjust">
      <button disabled={busy} aria-label={`Dra av ${amount} poäng för ${name}`} onClick={() => change(-amount)}>−</button>
      <button disabled={busy} aria-label={`Lägg till ${amount} poäng för ${name}`} onClick={() => change(amount)}>+</button>
    </span>
  )
  return (
    <aside className="players">
      <h2>Ställning</h2>
      <ol>
        {ranking(state).map((p) => (
          <li key={p.id}>
            <Avatar code={state.code} player={p} size={36} />
            <span className="name">
              {p.name}
              {!p.hasSong && <small>Har inte valt låt</small>}
            </span>
            <b>{p.score}</b>
            {adjust(p.name, (n) => void call('host_adjust', { p_player: p.id, p_points: n }))}
            <button className="plain danger" disabled={busy} aria-label={`Ta bort ${p.name}`} onClick={() => {
              if (confirm(`Ta bort ${p.name} och alla personens poäng? Det går inte att ångra.`)) {
                void call('host_player', { p_player: p.id, p_action: 'remove' })
              }
            }}>✕</button>
          </li>
        ))}
      </ol>
      {state.players.length > 0 && (
        <>
          {state.teams.length > 0 && (
            <>
              <h2>Hela laget</h2>
              <ul>
                {state.teams.map((t) => (
                  <li key={t.id} className="team-adjust" data-team={t.color}>
                    <span className="name">{t.name}</span>
                    {adjust(t.name, (n) => void call('host_adjust_team', { p_team: t.id, p_points: n }))}
                  </li>
                ))}
              </ul>
            </>
          )}
          <label className="amount">
            − och + ändrar med
            <select value={amount} onChange={(e) => setAmount(Number(e.target.value))}>
              {[1, 2, 3, 5, 10].map((n) => <option key={n} value={n}>{n} poäng</option>)}
            </select>
          </label>
          <p className="hint">Tappar någon anslutningen eller byter mobil: skanna QR-koden igen och välj sig själv i listan.</p>
        </>
      )}
    </aside>
  )
}

// ---------------------------------------------------------------- en fråga

function QuestionStage({ adminKey, question: q, moment, state, busy, call, preview, closePreview, needsTeams, after }: {
  adminKey: string; question: Question; moment: Moment; state: HostState; busy: boolean; call: Call
  preview: boolean; closePreview: () => void; needsTeams: boolean; after: React.ReactNode
}) {
  const played = state.played.find((p) => p.questionId === q.id)
  const usedOwners = new Set(state.played.filter((p) => p.questionId !== q.id).map((p) => p.playerId))
  const [owner, setOwner] = useState<string | null>(played?.playerId ?? null)
  const [overrides, setOverrides] = useState<Record<string, ResultDetail>>({})

  const phase = preview ? 'preview' : state.phase
  const ownerId = preview ? owner : (played?.playerId ?? null)
  const correct = { ...q.secret.answer, ...(q.type === 'whose' && ownerId ? { playerId: ownerId } : {}) }
  const respondents = respondentsOf(state)
  const suggested = suggest({ question: q, correct, respondents, answers: state.answers })
  const detail = (id: string): ResultDetail => ({
    ...suggested.get(id),
    ...(state.phase === 'reveal' ? state.answers.find((a) => a.id === id)?.detail : null),
    ...overrides[id],
  })
  const oral = isOral(q)
  const live = state.question?.id === q.id ? state.question : null
  /** Suddig bild spelas i ett svep: buzzarna avgör, och svaren stängs aldrig för sig. */
  const buzzing = phase === 'open' && live?.buzz ? { live, buzz: live.buzz } : null

  const open = async () => {
    if (played?.revealed && !confirm('Frågan är redan spelad. Spela den igen? Poängen för den räknas då om.')) return
    setOverrides({})
    if (await call('host_phase', { p_phase: 'open', p_question: q.id, p_player: q.type === 'whose' ? owner : null })) closePreview()
  }
  const grade = async (marks = detail) => {
    const results = respondents.map((r) => toResult(r.id, marks(r.id)))
    if (await call('host_grade', { p_question: q.id, p_results: results })) setOverrides({})
  }
  const song = ownerId ? state.songs[ownerId] : undefined
  // Låtarna i "Sätt i ordning" spelas i samma blandade ordning som deltagarna ser.
  const media = q.type === 'order'
    ? (q.config.options ?? []).flatMap((o) => q.secret.media?.find((m) => m.id === o.id) ?? [])
    : (q.secret.media ?? [])
  const missing = problems(q)

  return (
    <>
      <p className="kicker">{moment.title}, {questionTypes[q.type].name.toLowerCase()}</p>
      <h2>{q.prompt}</h2>
      {q.config.emoji && <p className="emoji">{q.config.emoji}</p>}
      {q.config.headline && <Headline text={q.config.headline} />}
      {q.config.imageId && <AdminImage adminKey={adminKey} id={q.config.imageId} />}
      {preview && missing.length > 0 && <p className="missing">{missing.join(', ')}</p>}

      {q.type === 'whose' && preview && (
        <fieldset>
          <legend>Vems låt ska spelas?</legend>
          {Object.keys(state.songs).length === 0 && <p>Ingen deltagare har angett en låt.</p>}
          {state.players.filter((p) => state.songs[p.id]).map((p) => (
            <label key={p.id} className="owner">
              <input type="radio" name="owner" checked={owner === p.id} onChange={() => setOwner(p.id)} />
              <span>{p.name}: {state.songs[p.id].title}{state.songs[p.id].artist && ` – ${state.songs[p.id].artist}`}</span>
              {usedOwners.has(p.id) && <small>redan spelad</small>}
            </label>
          ))}
        </fieldset>
      )}
      {song && <SongSearch query={`${song.artist} ${song.title}`.trim()} />}
      <MediaLinks media={media} />

      {q.type !== 'whose' && (
        <p className="facit"><span>Facit</span> <strong>{describe(q, correct, state.players) || 'saknas'}</strong></p>
      )}
      {q.type === 'whose' && ownerId && (
        <p className="facit"><span>Facit</span> <strong>{describe(q, correct, state.players)}</strong> <small>{moment.mode === 'team' ? 'Eget lag får inga poäng' : 'Den som valt låten får inga poäng'}</small></p>
      )}

      {(q.secret.answer?.fact || q.secret.note) && (
        <div className="host-notes">
          {q.secret.answer?.fact && <p>{q.secret.answer.fact}</p>}
          {q.secret.note && <Note text={q.secret.note} />}
        </div>
      )}

      {buzzing && (
        <HostBuzz state={state} question={buzzing.live} buzz={buzzing.buzz} busy={busy}
          onRight={(winner) => void grade((id) => ({ correct: id === winner }))}
          onResume={(lock) => void call('host_buzz_resume', { p_question: q.id, p_lock: lock })}
          onGiveUp={() => void grade(() => ({ correct: false }))} />
      )}

      {phase !== 'preview' && !buzzing && (
        <table className="answers">
          <tbody>
            {respondents.map((r) => {
              const a = state.answers.find((x) => x.id === r.id)
              const marks = detail(r.id)
              return (
                <tr key={r.id}>
                  <th scope="row" data-team={r.color ?? undefined}>{r.name}</th>
                  <td>
                    {a?.value ? describe(q, a.value, state.players) : <em>{oral ? 'Svarar muntligt' : 'Inget svar än'}</em>}
                    {a?.by && moment.mode === 'team' && <small>av {a.by}</small>}
                  </td>
                  {(phase !== 'open' || oral) && (
                    <td className="marks">
                      {gradedParts(q.type).map(({ key, label }) => (
                        <label key={key} data-ok={!!marks[key]}>
                          <input type="checkbox" checked={!!marks[key]}
                            onChange={(e) => setOverrides({ ...overrides, [r.id]: { ...overrides[r.id], [key]: e.target.checked } })} />
                          {label}
                        </label>
                      ))}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      <div className="actions">
        {phase === 'preview' && (
          <>
            <button onClick={closePreview}>Tillbaka</button>
            {needsTeams ? (
              <p>Starta {moment.title} i listan till vänster först, så att lagen slumpas.</p>
            ) : (
              <button className="primary" disabled={busy || (q.type === 'whose' && !owner)} onClick={() => void open()}>
                {q.type === 'whose' && !owner ? 'Välj en låt först' : 'Visa frågan för alla'}
              </button>
            )}
          </>
        )}
        {phase === 'open' && !oral && (
          <button className="primary" disabled={busy} onClick={() => void call('host_phase', { p_phase: 'closed' })}>Stäng svaren</button>
        )}
        {phase === 'closed' && <button disabled={busy} onClick={() => void open()}>Öppna svaren igen</button>}
        {(phase === 'closed' || (phase === 'open' && oral && !buzzing)) && (
          <button className="primary" disabled={busy} onClick={() => void grade()}>Dela ut poäng och visa facit</button>
        )}
        {phase === 'reveal' && Object.keys(overrides).length > 0 && (
          <button className="primary" disabled={busy} onClick={() => void grade()}>Spara ändrad rättning</button>
        )}
        {phase === 'reveal' && after}
      </div>
    </>
  )
}

/** Adresser i anteckningen blir länkar. */
function Note({ text }: { text: string }) {
  return (
    <p className="note">
      {text.split(/(https?:\/\/\S+)/).map((part, i) =>
        i % 2 ? <a key={i} href={part} target="_blank" rel="noreferrer">{part.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]}</a> : part)}
    </p>
  )
}

/**
 * Alla låtlänkar öppnas i samma flik, så att nästa låt ersätter den förra i stället för att spela samtidigt.
 * Därför inget rel="noopener": då skulle webbläsaren öppna en ny flik varje gång.
 */
const MUSIC_TAB = 'quiz-musik'

function SongSearch({ query }: { query: string }) {
  const q = encodeURIComponent(query)
  return (
    <div className="media">
      <span className="media-label">{query}</span>
      <a className="button" href={`https://open.spotify.com/search/${q}/tracks`} target={MUSIC_TAB}>Sök i Spotify</a>
      <a href={`https://www.youtube.com/results?search_query=${q}`} target={MUSIC_TAB}>Sök på YouTube</a>
    </div>
  )
}

function MediaLinks({ media }: { media: Media[] }) {
  return media.map((m, i) => {
    const parsed = parseMedia(m.url)
    return parsed && (
      <div className="media" key={m.id}>
        <span className="media-label">{m.label || (media.length > 1 ? `Låt ${i + 1}` : 'Låten')}</span>
        {parsed.kind === 'spotify' ? (
          <>
            <a className="button" href={parsed.web} target={MUSIC_TAB}>Spela i Spotify</a>
            <a href={parsed.app}>Spela i Spotify-appen</a>
          </>
        ) : (
          <a className="button" href={parsed.web} target={MUSIC_TAB}>{parsed.kind === 'youtube' ? 'Öppna på YouTube' : 'Öppna länken'}</a>
        )}
      </div>
    )
  })
}
