import { type PointerEvent, useRef, useState } from 'react'
import { rpc } from './api.ts'
import { describe, hasOptions, hasSlider, isOral, parseNumber, sliderLabel, weekDates } from './questions.ts'
import type { AnswerValue, LiveQuestion, Option, PlayerState } from './types.ts'
import { Avatar, useAction } from './ui.tsx'

type Props = { state: PlayerState; question: LiveQuestion; token: string; refresh: () => Promise<void> }

export function AnswerForm({ state, question, token, refresh }: Props) {
  const { busy, error, run } = useAction()
  const sent = state.myAnswer
  const [draft, setDraft] = useState<AnswerValue>(sent?.value ?? {})
  const [number, setNumber] = useState<string | null>(null)
  const { config, type } = question
  const inTeam = state.moment?.mode === 'team'

  if (isOral(question)) {
    return <p className="oral"><span aria-hidden>🗣️</span>Svara högt. Spelledaren registrerar svaret.</p>
  }

  const send = (value: AnswerValue) =>
    run(async () => {
      await rpc('player_answer', { p_token: token, p_question: question.id, p_value: value })
      await refresh()
    })

  const status = (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      {sent && (
        <p className="sent" role="status">
          {inTeam ? 'Lagets svar' : 'Ditt svar'}: <strong>{describe(question, sent.value, state.players)}</strong>
          {inTeam && sent.by && <small>Skickat av {sent.by}. Det senaste svaret gäller.</small>}
        </p>
      )}
    </>
  )
  const sendButton = (value: AnswerValue, ready: boolean) => (
    <button className="primary" disabled={busy || !ready} onClick={() => void send(value)}>
      {sent ? 'Ändra svaret' : 'Skicka svaret'}
    </button>
  )

  if (hasOptions(question) || type === 'whose') {
    const chosen = sent?.value.optionId ?? sent?.value.playerId
    return (
      <>
        <div className="options" data-count={config.options?.length}>
          {type !== 'whose'
            ? config.options?.map((o) => (
                <button key={o.id} aria-pressed={chosen === o.id} disabled={busy}
                  onClick={() => void send({ optionId: o.id })}>{o.text}</button>
              ))
            : state.players.filter((p) => p.hasSong).map((p) => (
                <button key={p.id} aria-pressed={chosen === p.id} disabled={busy}
                  onClick={() => void send({ playerId: p.id })}>
                  <Avatar code={state.code} player={p} size={56} />{p.name}
                </button>
              ))}
        </div>
        {status}
      </>
    )
  }

  if (hasSlider(type)) {
    const min = config.min ?? 1
    const max = config.max ?? 53
    const value = draft.value ?? Math.round((min + max) / 2)
    const step = (d: number) => setDraft({ value: Math.min(max, Math.max(min, value + d)) })
    return (
      <>
        <div className="slider">
          <output>
            {sliderLabel(config, value)}
            {(config.unit ?? 'week') === 'week' && <small>{weekDates(config.year ?? 2026, value)}</small>}
          </output>
          <input type="range" min={min} max={max} value={value} aria-label={{ year: 'Årtal', month: 'Månad', week: 'Vecka' }[config.unit ?? 'week']}
            onChange={(e) => setDraft({ value: Number(e.target.value) })} />
          <div className="slider-steps">
            <button onClick={() => step(-1)} aria-label="Ett steg tidigare">−</button>
            <button onClick={() => step(1)} aria-label="Ett steg senare">+</button>
          </div>
        </div>
        {sendButton({ value }, true)}
        {status}
      </>
    )
  }

  if (type === 'order') {
    const options = config.options ?? []
    const order = draft.order ?? options.map((o) => o.id)
    return (
      <>
        <p className="hint">Dra i raderna. Äldst överst.</p>
        <SortList items={order.flatMap((id) => options.find((o) => o.id === id) ?? [])}
          onChange={(items) => setDraft({ order: items.map((o) => o.id) })} />
        {sendButton({ order }, true)}
        {status}
      </>
    )
  }

  if (type === 'number') {
    const typed = number ?? (sent?.value.value?.toString().replace('.', ',') ?? '')
    const value = parseNumber(typed)
    return (
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (value !== null && !busy) void send({ value }) }}>
        <label className="field">
          {config.suffix ? `Gissning (${config.suffix})` : 'Gissning'}
          <input className="number-input" value={typed} inputMode="decimal" maxLength={16} autoComplete="off" enterKeyHint="send"
            onChange={(e) => setNumber(e.target.value)} />
        </label>
        {typed.trim() && value === null && <p className="hint">Skriv bara siffror, till exempel 1250 eller 12,5.</p>}
        <button className="primary" disabled={busy || value === null}>{sent ? 'Ändra svaret' : 'Skicka svaret'}</button>
        {status}
      </form>
    )
  }

  const text = (key: 'artist' | 'title' | 'text', label: string) => (
    <label className="field">
      {label}
      <input value={draft[key] ?? ''} maxLength={120} autoComplete="off" autoCorrect="off" spellCheck={false}
        enterKeyHint="send" onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} />
    </label>
  )
  const value: AnswerValue = type === 'artist_title' ? { artist: draft.artist, title: draft.title } : { text: draft.text }
  const ready = Object.values(value).some((v) => String(v ?? '').trim())
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void send(value) }}>
      {type === 'artist_title' ? <>{text('artist', 'Artist')}{text('title', 'Låttitel')}</> : text('text', 'Svar')}
      <button className="primary" disabled={busy || !ready}>{sent ? 'Ändra svaret' : 'Skicka svaret'}</button>
      {status}
    </form>
  )
}

/** Drag med finger eller mus. Pilarna gör samma sak för den som hellre trycker. */
function SortList({ items, onChange }: { items: Option[]; onChange: (items: Option[]) => void }) {
  const list = useRef<HTMLOListElement>(null)
  const [dragging, setDragging] = useState<string | null>(null)

  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return
    const next = [...items]
    next.splice(to, 0, ...next.splice(from, 1))
    onChange(next)
  }
  const onMove = (e: PointerEvent) => {
    if (!dragging || !list.current) return
    const from = items.findIndex((i) => i.id === dragging)
    const rows = [...list.current.children].map((el) => el.getBoundingClientRect())
    const to = rows.findIndex((r) => e.clientY < r.bottom)
    move(from, to === -1 ? items.length - 1 : to)
  }
  return (
    <ol className="sort" ref={list}>
      {items.map((item, i) => (
        <li key={item.id} data-dragging={dragging === item.id}
          onPointerDown={(e) => {
            if ((e.target as Element).closest('button')) return
            e.currentTarget.setPointerCapture(e.pointerId)
            setDragging(item.id)
          }}
          onPointerMove={onMove} onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)}
        >
          <span className="sort-number">{i + 1}</span>
          <span className="sort-text">{item.text}</span>
          <button disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Flytta upp ${item.text}`}>↑</button>
          <button disabled={i === items.length - 1} onClick={() => move(i, i + 1)} aria-label={`Flytta ner ${item.text}`}>↓</button>
        </li>
      ))}
    </ol>
  )
}
