import QRCode from 'qrcode'
import { type CSSProperties, useEffect, useState } from 'react'
import { useLive } from './api.ts'
import { BlurImage, TvBuzzStatus } from './Blur.tsx'
import { Headline } from './Headline.tsx'
import { describe, hasOptions, hasSlider, isOral, ranking, sliderLabel } from './questions.ts'
import { Backdrop, Bulbs, Confetti, Curtain, Fit, useStage } from './Stage.tsx'
import { type GameState, type LiveQuestion, respondentsOf } from './types.ts'
import { useAutoReload } from './update.ts'
import { Avatar, Message, playerUrl, Round, TeamCards, useWakeLock } from './ui.tsx'

export function Tv({ code }: { code: string }) {
  const { state, error, offline } = useLive<GameState>('game_state', { p_code: code }, code)
  useWakeLock()
  useAutoReload(state?.question?.id)
  const { shown, cue } = useStage(state)
  if (error) return <Message title={error.message} />
  if (!state || !shown) return <Message title={offline ? 'Ingen kontakt med servern' : 'Ansluter …'} />
  return (
    <main className="tv" data-phase={shown.phase} data-held={cue?.kind === 'curtain' && cue.step !== 'leave'}>
      <Backdrop phase={shown.phase} />
      {offline && <p className="offline" role="status">Tappade kontakten, försöker igen …</p>}
      <Fit><TvPhase state={shown} /></Fit>
      {shown.phase !== 'lobby' && <footer>Gå med: {shown.code}</footer>}
      <Curtain cue={cue} />
      <Confetti {...confettiFor(shown, cue?.step === 'hold')} />
    </main>
  )
}

/** Konfetti när någon får poäng på en fråga och när vinnaren visas, men först när ridån gått upp. */
function confettiFor(state: GameState, covered: boolean) {
  if (covered) return { trigger: null }
  if (state.phase === 'finished' && champions(state).length) {
    return { trigger: 'finished', salvos: 5, delay: 700 + state.players.length * 350 }
  }
  const scored = state.phase === 'reveal' && state.reveal?.results.some((r) => r.points > 0)
  return { trigger: scored ? `question ${state.question?.id}` : null }
}

/** Den eller de som vunnit. Tomt om ingen har poäng eller om fler än tre delar på segern. */
function champions(state: GameState) {
  const first = ranking(state).filter((p) => p.place === 1 && p.score > 0)
  return first.length <= 3 ? first : []
}

function Qr({ code }: { code: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    void QRCode.toDataURL(playerUrl(code), { width: 900, margin: 2, color: { dark: '#0a0f2c', light: '#ffffff' } }).then(setSrc)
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
        <div className="join-card"><Bulbs /><Qr code={state.code} /><p>{state.code}</p></div>
      </div>
    )
  }
  if (state.phase === 'teams') {
    return (
      <>
        <Round state={state} />
        <h1>{moment?.title}</h1>
        {moment?.mode === 'individual' ? (
          <>
            <p className="lead">Nu tävlar alla var för sig</p>
            <ul className="faces">
              {state.players.map((p) => <li key={p.id}><Avatar code={state.code} player={p} size={112} />{p.name}</li>)}
            </ul>
          </>
        ) : <TeamCards key={state.teams.map((t) => t.playerIds.join()).join('|')} state={state} />}
      </>
    )
  }
  if (question) return <TvQuestion key={question.id} state={state} question={question} />
  return <Scoreboard state={state} />
}

function TvQuestion({ state, question }: { state: GameState; question: LiveQuestion }) {
  const { reveal, phase } = state
  const respondents = respondentsOf(state)
  const { config, type, buzz } = question
  const oral = isOral(question)
  if (buzz) {
    const winner = respondents.find((r) => reveal?.results.some((x) => x.id === r.id && x.points > 0))
    return (
      <div className="tv-blur">
        <BlurImage code={state.code} question={{ ...question, buzz }} sharp={!!reveal} />
        <div>
          <p className="kicker">{state.moment?.title}, fråga {question.number} av {state.moment?.questionCount}</p>
          <h1>{question.prompt}</h1>
          {reveal ? (
            <>
              <TvAnswer state={state} question={question} />
              {winner
                ? <div className="buzzed" data-team={winner.color ?? undefined}><strong>+1</strong><span>{winner.name}</span></div>
                : <p className="lead">Ingen kom på det</p>}
              <Fact state={state} />
            </>
          ) : <TvBuzzStatus state={state} buzz={buzz} />}
        </div>
      </div>
    )
  }
  return (
    <>
      <p className="kicker">{state.moment?.title}, fråga {question.number} av {state.moment?.questionCount}</p>
      <h1 className="tv-prompt">{question.prompt}</h1>
      {config.emoji && <p className="emoji">{config.emoji}</p>}
      {config.headline && <Headline text={config.headline} fill={reveal && type === 'headline' ? describe(question, reveal.answer, []) : undefined} />}
      {hasOptions(question) && !(reveal && type === 'headline') && (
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
      {hasSlider(type) && !reveal && (
        <p className="lead">{sliderLabel(config, config.min ?? 1)} till {sliderLabel(config, config.max ?? 53).toLowerCase()}</p>
      )}
      {reveal && !hasOptions(question) && type !== 'headline' && <TvAnswer state={state} question={question} />}
      <Fact state={state} />
      <ul className="tv-status">
        {respondents.map((r) => {
          const result = reveal?.results.find((x) => x.id === r.id)
          const answered = question.answered.includes(r.id)
          return (
            <li key={r.id} data-team={r.color ?? undefined} data-answered={answered || !!reveal}>
              <strong>{r.name}</strong>
              {reveal ? (
                <>
                  <span>{describe(question, result?.value, state.players) || (oral ? 'Svarade muntligt' : 'Inget svar')}</span>
                  <b>{result?.points ? `+${result.points}` : '0'}</b>
                </>
              ) : (
                <span>{oral ? 'Svara högt' : answered ? 'Har svarat' : phase === 'closed' ? 'Inget svar' : 'Funderar …'}</span>
              )}
            </li>
          )
        })}
      </ul>
      {phase === 'closed' && <p className="stamp">Svaren är stängda</p>}
    </>
  )
}

function Fact({ state }: { state: GameState }) {
  const { fact, credit } = state.reveal?.answer ?? {}
  return (
    <>
      {fact && <p className="fact">{fact}</p>}
      {credit && <p className="credit">Foto: {credit}</p>}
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
  const finished = state.phase === 'finished'
  const winners = finished ? champions(state) : []
  const order = (i: number) => ({ '--order': i }) as CSSProperties
  return (
    <div className="standing" data-count={list.length} data-champion={winners.length > 0}>
      {winners.length > 0 && (
        <div className="champion" style={order(list.length)}>
          <div className="champion-faces" data-count={winners.length}>
            {winners.map((p) => <span key={p.id}><Avatar code={state.code} player={p} size={200} /><Bulbs round /></span>)}
          </div>
          <strong style={{ '--length': Math.max(...winners.map((p) => p.name.length)) } as CSSProperties}>
            {winners.map((p) => p.name).join(' & ')}
          </strong>
          <p>{winners.length > 1 ? 'Delad seger på' : 'Vinner på'} {winners[0].score} poäng</p>
        </div>
      )}
      <div>
        {!finished && <Round state={state} />}
        <h1>{finished ? 'Slutställning' : 'Ställning'}</h1>
        <ol className="scoreboard">
          {list.map((p, i) => (
            <li key={p.id} data-first={p.place === 1 && p.score > 0} style={order(list.length - 1 - i)}>
              <span className="place">{p.place}</span>
              <Avatar code={state.code} player={p} size={72} />
              <span className="name">{p.name}</span>
              <span className="bar"><i style={{ width: `${Math.max(0, p.score / top) * 100}%` }} /></span>
              <b>{p.score}</b>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}
