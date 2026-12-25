import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { useLive } from './api.ts'
import { describe, ranking, sliderLabel } from './questions.ts'
import { type GameState, type LiveQuestion, respondentsOf } from './types.ts'
import { Avatar, Message, playerUrl, TeamCards, useWakeLock } from './ui.tsx'

export function Tv({ code }: { code: string }) {
  const { state, error, offline } = useLive<GameState>('game_state', { p_code: code }, code)
  useWakeLock()
  if (error) return <Message title={error.message} />
  if (!state) return <Message title={offline ? 'Ingen kontakt med servern' : 'Ansluter …'} />
  return (
    <main className="tv" data-phase={state.phase}>
      {offline && <p className="offline" role="status">Tappade kontakten, försöker igen …</p>}
      <TvPhase state={state} />
      {state.phase !== 'lobby' && <footer>Gå med: {state.code}</footer>}
    </main>
  )
}

function Qr({ code }: { code: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    void QRCode.toDataURL(playerUrl(code), { width: 900, margin: 2, color: { dark: '#0b2a25', light: '#ffffff' } }).then(setSrc)
  }, [code])
  return src ? <img className="qr" src={src} alt="QR-kod för att gå med" /> : null
}

function TvPhase({ state }: { state: GameState }) {
  const { question, moment } = state
  if (state.phase === 'lobby') {
    return (
      <div className="tv-lobby">
        <div>
          <h1>{state.title}</h1>
          <p className="lead">{state.players.length ? `${state.players.length} är med` : 'Skanna med mobilen för att gå med'}</p>
          <ul className="faces">
            {state.players.map((p) => <li key={p.id}><Avatar code={state.code} player={p} size={112} />{p.name}</li>)}
          </ul>
        </div>
        <div className="join-card"><Qr code={state.code} /><p>{state.code}</p></div>
      </div>
    )
  }
  if (state.phase === 'teams') {
    return (
      <>
        <h1>{moment?.title}</h1>
        {moment?.mode === 'individual' ? <p className="lead">Nu tävlar alla var för sig</p> : <TeamCards state={state} />}
      </>
    )
  }
  if (question) return <TvQuestion key={question.id} state={state} question={question} />
  return <Scoreboard state={state} />
}

function TvQuestion({ state, question }: { state: GameState; question: LiveQuestion }) {
  const { reveal, phase } = state
  const respondents = respondentsOf(state)
  const { config, type } = question
  return (
    <>
      <p className="kicker">{state.moment?.title}, fråga {question.number} av {state.moment?.questionCount}</p>
      <h1 className="tv-prompt">{question.prompt}</h1>
      {config.emoji && <p className="emoji">{config.emoji}</p>}
      {type === 'choice' && (
        <ul className="tv-options">
          {config.options?.map((o) => (
            <li key={o.id} data-correct={reveal ? reveal.answer.optionId === o.id : undefined}>{o.text}</li>
          ))}
        </ul>
      )}
      {type === 'order' && !reveal && (
        <ul className="tv-options">{config.options?.map((o) => <li key={o.id}>{o.text}</li>)}</ul>
      )}
      {type === 'whose' && !reveal && (
        <ul className="faces">
          {state.players.filter((p) => p.hasSong).map((p) => (
            <li key={p.id}><Avatar code={state.code} player={p} size={112} />{p.name}</li>
          ))}
        </ul>
      )}
      {type === 'week' && !reveal && (
        <p className="lead">{sliderLabel(config, config.min ?? 1)} till {sliderLabel(config, config.max ?? 53).toLowerCase()}</p>
      )}
      {reveal && type !== 'choice' && <TvAnswer state={state} question={question} />}
      <ul className="tv-status">
        {respondents.map((r) => {
          const result = reveal?.results.find((x) => x.id === r.id)
          const answered = question.answered.includes(r.id)
          return (
            <li key={r.id} data-team={r.color ?? undefined} data-answered={answered || !!reveal}>
              <strong>{r.name}</strong>
              {reveal ? (
                <>
                  <span>{describe(question, result?.value, state.players) || (config.mode === 'oral' ? 'Svarade muntligt' : 'Inget svar')}</span>
                  <b>{result?.points ? `+${result.points}` : '0'}</b>
                </>
              ) : (
                <span>{config.mode === 'oral' ? 'Svara högt' : answered ? 'Har svarat' : phase === 'closed' ? 'Inget svar' : 'Funderar …'}</span>
              )}
            </li>
          )
        })}
      </ul>
      {phase === 'closed' && <p className="stamp">Svaren är stängda</p>}
    </>
  )
}

function TvAnswer({ state, question }: { state: GameState; question: LiveQuestion }) {
  const answer = state.reveal!.answer
  if (question.type === 'order') {
    return (
      <ol className="tv-options" data-ordered>
        {answer.order?.map((id) => <li key={id} data-correct>{question.config.options?.find((o) => o.id === id)?.text}</li>)}
      </ol>
    )
  }
  const owner = question.type === 'whose' && state.players.find((p) => p.id === answer.playerId)
  return (
    <p className="tv-answer">
      {owner && <Avatar code={state.code} player={owner} size={160} />}
      {describe(question, answer, state.players)}
    </p>
  )
}

function Scoreboard({ state }: { state: GameState }) {
  const list = ranking(state)
  const top = Math.max(1, list[0]?.score ?? 0)
  return (
    <>
      <h1>{state.phase === 'finished' ? 'Slutställning' : 'Ställning'}</h1>
      <ol className="scoreboard">
        {list.map((p) => (
          <li key={p.id} data-first={p.place === 1 && p.score > 0}>
            <span className="place">{p.place}</span>
            <Avatar code={state.code} player={p} size={72} />
            <span className="name">{p.name}</span>
            <span className="bar"><i style={{ width: `${Math.max(0, p.score / top) * 100}%` }} /></span>
            <b>{p.score}</b>
          </li>
        ))}
      </ol>
    </>
  )
}
