import { type ReactNode, useEffect, useRef, useState } from 'react'
import { rpc } from './api.ts'
import { AdminImage } from './Blur.tsx'
import { photo } from './image.ts'
import {
  DEFAULT_BLUR_SECONDS, DEFAULT_LOCK_SECONDS, formatNumber, hasOptions, hasSlider, hasTextAnswer, newQuestion, problems, questionTypes,
  sliderLabel, weekDates, withOrderItems,
} from './questions.ts'
import type { CorrectAnswer, Media, Moment, Question, QuestionConfig, QuestionType, Quiz } from './types.ts'
import { Message, useAction } from './ui.tsx'

type SaveStatus = 'saved' | 'waiting' | 'failed'

/** Sparar en stund efter senaste ändringen, en sparning i taget, och direkt när man lämnar sidan. */
function useAutosave(adminKey: string) {
  const [status, setStatus] = useState<SaveStatus>('saved')
  const pending = useRef<Quiz | null>(null)
  const saving = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const flush = async () => {
    clearTimeout(timer.current)
    if (saving.current || !pending.current) return
    saving.current = true
    const quiz = pending.current
    try {
      await rpc('admin_quiz_save', { p_key: adminKey, p_quiz: quiz })
      if (pending.current === quiz) {
        pending.current = null
        setStatus('saved')
      }
    } catch {
      setStatus('failed')
    }
    saving.current = false
    if (pending.current) timer.current = setTimeout(flush, pending.current === quiz ? 4000 : 0)
  }
  const flushRef = useRef(flush)
  flushRef.current = flush

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!pending.current) return
      void flushRef.current()
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      void flushRef.current()
    }
  }, [])

  const save = (quiz: Quiz) => {
    pending.current = quiz
    setStatus('waiting')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flushRef.current(), 700)
  }
  return { status, save }
}

const replaceAt = <T,>(list: T[], i: number, item: T) => list.map((x, n) => (n === i ? item : x))
const without = <T,>(list: T[], i: number) => list.filter((_, n) => n !== i)
function moved<T>(list: T[], from: number, to: number): T[] {
  const next = [...list]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

export function Editor({ adminKey, id }: { adminKey: string; id: string }) {
  const [quiz, setQuiz] = useState<Quiz | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { status, save } = useAutosave(adminKey)
  const [openId, setOpenId] = useState<string | null>(null)

  useEffect(() => {
    rpc<Quiz>('admin_quiz_get', { p_key: adminKey, p_id: id }).then(setQuiz, (e: Error) => setError(e.message))
  }, [adminKey, id])

  if (error) return <Message title={error}><a className="button" href="#/spelledare">Till alla quiz</a></Message>
  if (!quiz) return <Message title="Hämtar quizet …" />

  const change = (next: Quiz) => {
    setQuiz(next)
    save(next)
  }
  const setMoments = (moments: Moment[]) => change({ ...quiz, moments })
  return (
    <main className="desk">
      <header className="desk-top">
        <a className="button" href="#/spelledare">← Alla quiz</a>
        <input className="title-input" aria-label="Quizets namn" value={quiz.title} maxLength={80}
          onChange={(e) => change({ ...quiz, title: e.target.value })} />
        <span className="save-status" role="status" data-status={status}>
          {{ saved: 'Sparat', waiting: 'Sparar …', failed: 'Kunde inte spara, försöker igen' }[status]}
        </span>
      </header>
      {quiz.moments.map((m, i) => (
        <MomentEditor key={m.id} adminKey={adminKey} moment={m} openId={openId} setOpenId={setOpenId}
          onChange={(x) => setMoments(replaceAt(quiz.moments, i, x))}
          onMove={(d) => setMoments(moved(quiz.moments, i, i + d))}
          first={i === 0} last={i === quiz.moments.length - 1}
          onRemove={() => {
            if (!m.questions.length || confirm(`Ta bort momentet "${m.title}" och dess ${m.questions.length} frågor?`)) {
              setMoments(without(quiz.moments, i))
            }
          }} />
      ))}
      <button onClick={() => setMoments([...quiz.moments, {
        id: crypto.randomUUID(), kind: 'questions', title: 'Nytt moment', mode: 'team',
        config: { teamMethod: 'random', teamCount: 2 }, questions: [],
      }])}>Lägg till moment</button>
    </main>
  )
}

function MomentEditor({ adminKey, moment, onChange, onMove, onRemove, first, last, openId, setOpenId }: {
  adminKey: string; moment: Moment; onChange: (m: Moment) => void; onMove: (d: number) => void; onRemove: () => void
  first: boolean; last: boolean; openId: string | null; setOpenId: (id: string | null) => void
}) {
  const { config, questions } = moment
  const setQuestions = (q: Question[]) => onChange({ ...moment, questions: q })
  const add = (type: QuestionType) => {
    const q = newQuestion(type)
    setQuestions([...questions, q])
    setOpenId(q.id)
  }
  return (
    <section className="moment">
      <div className="moment-head">
        <input className="title-input" aria-label="Momentets namn" value={moment.title} maxLength={60}
          onChange={(e) => onChange({ ...moment, title: e.target.value })} />
        <button className="plain" disabled={first} onClick={() => onMove(-1)} aria-label="Flytta upp momentet">↑</button>
        <button className="plain" disabled={last} onClick={() => onMove(1)} aria-label="Flytta ner momentet">↓</button>
        <button className="plain danger" onClick={onRemove}>Ta bort momentet</button>
      </div>
      <div className="row fields">
        <label className="field">
          Tävlar
          <select value={moment.mode} onChange={(e) => onChange({ ...moment, mode: e.target.value as Moment['mode'] })}>
            <option value="team">I lag</option>
            <option value="individual">Individuellt</option>
          </select>
        </label>
        {moment.mode === 'team' && (
          <>
            <label className="field">
              Lagindelning
              <select value={config.teamMethod ?? 'random'}
                onChange={(e) => onChange({ ...moment, config: { ...config, teamMethod: e.target.value as 'random' | 'manual' } })}>
                <option value="random">Appen slumpar</option>
                <option value="manual">Spelledaren väljer</option>
              </select>
            </label>
            <label className="field">
              Antal lag
              <select value={config.teamCount ?? 2}
                onChange={(e) => onChange({ ...moment, config: { ...config, teamCount: Number(e.target.value) } })}>
                {[2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}
              </select>
            </label>
          </>
        )}
      </div>
      <ol className="questions">
        {questions.map((q, i) => {
          const open = openId === q.id
          const missing = problems(q)
          return (
            <li key={q.id} data-open={open}>
              <div className="question-head">
                <button className="question-toggle" aria-expanded={open} onClick={() => setOpenId(open ? null : q.id)}>
                  <span className="number">{i + 1}</span>
                  <span><strong>{q.prompt || 'Fråga utan text'}</strong><small>{questionTypes[q.type].name}</small></span>
                </button>
                {missing.length > 0 && <span className="missing">{missing.join(', ')}</span>}
                <button className="plain" disabled={i === 0} onClick={() => setQuestions(moved(questions, i, i - 1))} aria-label={`Flytta upp fråga ${i + 1}`}>↑</button>
                <button className="plain" disabled={i === questions.length - 1} onClick={() => setQuestions(moved(questions, i, i + 1))} aria-label={`Flytta ner fråga ${i + 1}`}>↓</button>
                <button className="plain danger" onClick={() => {
                  if (confirm(`Ta bort fråga ${i + 1}?`)) setQuestions(without(questions, i))
                }}>Ta bort</button>
              </div>
              {open && <QuestionEditor adminKey={adminKey} question={q} onChange={(x) => setQuestions(replaceAt(questions, i, x))} />}
            </li>
          )
        })}
      </ol>
      <div className="add-question">
        <h3>Lägg till fråga</h3>
        {(['Musik', 'Nyheter och bilder'] as const).map((group) => (
          <section key={group}>
            <h4>{group}</h4>
            <div className="type-grid">
              {(Object.keys(questionTypes) as QuestionType[]).filter((t) => questionTypes[t].group === group).map((t) => (
                <button key={t} onClick={() => add(t)}>
                  <strong>{questionTypes[t].name}</strong>
                  <small>{questionTypes[t].help}</small>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </section>
  )
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="field">{label}{children}{hint && <small>{hint}</small>}</label>
}

function QuestionEditor({ adminKey, question: q, onChange }: { adminKey: string; question: Question; onChange: (q: Question) => void }) {
  const { config, secret } = q
  const answer = secret.answer ?? {}
  const media = secret.media ?? []
  const setConfig = (c: Partial<QuestionConfig>) => onChange({ ...q, config: { ...config, ...c } })
  const setAnswer = (a: Partial<CorrectAnswer>) => onChange({ ...q, secret: { ...secret, answer: { ...answer, ...a } } })
  const setMedia = (m: Media[]) => onChange({ ...q, secret: { ...secret, media: m } })
  const number = (v: string) => (v === '' ? undefined : Number(v))

  return (
    <div className="question-editor">
      <Field label="Fråga på TV:n och i mobilen">
        <input value={q.prompt} maxLength={200} onChange={(e) => onChange({ ...q, prompt: e.target.value })} />
      </Field>

      {q.type === 'blur' && (
        <>
          <ImagePicker adminKey={adminKey} id={config.imageId} onChange={(imageId) => setConfig({ imageId })} />
          <div className="row fields">
            <Field label="Helt skarp efter" hint="sekunder">
              <input type="number" min={5} max={300} value={config.seconds ?? ''} placeholder={String(DEFAULT_BLUR_SECONDS)}
                onChange={(e) => setConfig({ seconds: number(e.target.value) })} />
            </Field>
            <Field label="Utelåsning vid fel svar" hint="sekunder, gäller hela laget">
              <input type="number" min={0} max={120} value={config.lockSeconds ?? ''} placeholder={String(DEFAULT_LOCK_SECONDS)}
                onChange={(e) => setConfig({ lockSeconds: number(e.target.value) })} />
            </Field>
          </div>
        </>
      )}

      {(q.type === 'truth' || q.type === 'headline') && (
        <Field label={q.type === 'truth' ? 'Rubriken' : 'Rubriken, skriv ___ där ordet saknas'}>
          <input value={config.headline ?? ''} maxLength={200} onChange={(e) => setConfig({ headline: e.target.value })} />
        </Field>
      )}

      {(hasTextAnswer(q) || q.type === 'headline') && (
        <Field label="Laget svarar">
          <select value={config.mode} onChange={(e) => {
            const mode = e.target.value as QuestionConfig['mode']
            setConfig({ mode, ...(mode === 'options' && !config.options && { options: newQuestion('headline').config.options }) })
          }}>
            {q.type === 'headline' && <option value="options">Väljer bland alternativ</option>}
            <option value="written">Skriftligt i mobilen</option>
            <option value="oral">Muntligt</option>
          </select>
        </Field>
      )}

      {q.type === 'artist_title' && (
        <div className="row fields">
          <Field label="Rätt artist"><input value={answer.artist ?? ''} onChange={(e) => setAnswer({ artist: e.target.value })} /></Field>
          <Field label="Rätt titel"><input value={answer.title ?? ''} onChange={(e) => setAnswer({ title: e.target.value })} /></Field>
        </div>
      )}

      {q.type === 'emoji' && (
        <Field label="Emojis"><input className="emoji-input" value={config.emoji ?? ''} onChange={(e) => setConfig({ emoji: e.target.value })} /></Field>
      )}
      {(q.type === 'blur' || (hasTextAnswer(q) && q.type !== 'artist_title')) && (
        <Field label="Rätt svar" hint="Flera godkända svar skiljs åt med semikolon. Det första visas på TV:n.">
          <input value={answer.text ?? ''} onChange={(e) => setAnswer({ text: e.target.value })} />
        </Field>
      )}

      {hasSlider(q.type) && (
        <>
          <div className="row fields">
            <Field label="Reglaget visar">
              <select value={config.unit} onChange={(e) => {
                const unit = e.target.value as 'week' | 'month' | 'year'
                onChange({
                  ...q,
                  prompt: q.prompt === questionTypes.week.prompt && unit === 'year' ? 'Vilket år släpptes låten?' : q.prompt,
                  config: unit === 'year' ? { unit, min: 1960, max: 2026 } : { unit, year: config.year ?? 2026, min: 1, max: unit === 'week' ? 53 : 12 },
                  secret: { ...secret, answer: { ...answer, value: undefined } },
                })
              }}>
                <option value="month">Månader</option>
                <option value="week">Veckor</option>
                <option value="year">Årtal</option>
              </select>
            </Field>
            {config.unit === 'week' && (
              <Field label="År"><input type="number" value={config.year ?? ''} onChange={(e) => setConfig({ year: number(e.target.value) })} /></Field>
            )}
            <Field label="Från"><input type="number" value={config.min ?? ''} onChange={(e) => setConfig({ min: number(e.target.value) })} /></Field>
            <Field label="Till"><input type="number" value={config.max ?? ''} onChange={(e) => setConfig({ max: number(e.target.value) })} /></Field>
          </div>
          <div className="row fields">
            <Field label={{ week: 'Rätt vecka', month: 'Rätt månad (1–12)', year: 'Rätt årtal' }[config.unit ?? 'week']}
              hint={!answer.value || config.unit === 'year' ? undefined
                : config.unit === 'month' ? sliderLabel(config, answer.value) : weekDates(config.year ?? 2026, answer.value)}>
              <input type="number" min={config.min} max={config.max} value={answer.value ?? ''}
                onChange={(e) => setAnswer({ value: number(e.target.value) })} />
            </Field>
            <Field label="Poäng får">
              <select value={answer.scoring} onChange={(e) => setAnswer({ scoring: e.target.value as 'closest' | 'within' })}>
                <option value="closest">Den som är närmast</option>
                <option value="within">Alla inom marginalen</option>
              </select>
            </Field>
            {answer.scoring === 'within' && (
              <Field label="Marginal" hint={{ week: 'veckor', month: 'månader', year: 'år' }[config.unit ?? 'week'] + ' åt varje håll'}>
                <input type="number" min={0} value={answer.tolerance ?? 0} onChange={(e) => setAnswer({ tolerance: number(e.target.value) ?? 0 })} />
              </Field>
            )}
          </div>
        </>
      )}

      {q.type === 'number' && (
        <div className="row fields">
          <Field label="Rätt siffra" hint={answer.value == null ? undefined : formatNumber(answer.value, config.suffix)}>
            <input type="number" step="any" value={answer.value ?? ''} onChange={(e) => setAnswer({ value: number(e.target.value) })} />
          </Field>
          <Field label="Enhet" hint="till exempel km eller procent">
            <input value={config.suffix ?? ''} maxLength={20} onChange={(e) => setConfig({ suffix: e.target.value })} />
          </Field>
        </div>
      )}

      {q.type === 'truth' && (
        <fieldset>
          <legend>Rubriken är</legend>
          {config.options?.map((o) => (
            <label key={o.id} className="owner">
              <input type="radio" name={`correct-${q.id}`} checked={answer.optionId === o.id} onChange={() => setAnswer({ optionId: o.id })} />
              {o.text}
            </label>
          ))}
        </fieldset>
      )}

      {hasOptions(q) && q.type !== 'truth' && (
        <fieldset>
          <legend>Alternativ, markera det rätta</legend>
          {config.options?.map((o, i) => (
            <div className="option-row" key={o.id}>
              <input type="radio" name={`correct-${q.id}`} checked={answer.optionId === o.id}
                aria-label={`Alternativ ${i + 1} är rätt`} onChange={() => setAnswer({ optionId: o.id })} />
              <input value={o.text} maxLength={80} aria-label={`Alternativ ${i + 1}`} placeholder={`Alternativ ${i + 1}`}
                onChange={(e) => setConfig({ options: replaceAt(config.options!, i, { ...o, text: e.target.value }) })} />
              <button className="plain" disabled={config.options!.length <= 2}
                onClick={() => setConfig({ options: without(config.options!, i) })} aria-label={`Ta bort alternativ ${i + 1}`}>✕</button>
            </div>
          ))}
          <button disabled={(config.options?.length ?? 0) >= 6}
            onClick={() => setConfig({ options: [...(config.options ?? []), { id: crypto.randomUUID(), text: '' }] })}>Lägg till alternativ</button>
        </fieldset>
      )}

      {q.type === 'order' && (
        <fieldset>
          <legend>Låtar i rätt ordning, äldst överst</legend>
          <p className="hint">Deltagarna ser namnen i blandad ordning.</p>
          <MediaRows media={media} onChange={(m) => onChange(withOrderItems(q, m))} min={2} max={8} sortable label="Artist och titel" />
        </fieldset>
      )}

      {questionTypes[q.type].group === 'Nyheter och bilder' && (
        <>
          <Field label="Fakta som visas med facit">
            <textarea rows={2} maxLength={300} value={answer.fact ?? ''} onChange={(e) => setAnswer({ fact: e.target.value })} />
          </Field>
          {q.type === 'blur' && (
            <Field label="Fotograf och licens" hint="Visas med facit. Krävs för de flesta fria bilder.">
              <input value={answer.credit ?? ''} maxLength={160} onChange={(e) => setAnswer({ credit: e.target.value })} />
            </Field>
          )}
          <Field label="Källa eller anteckning, syns bara för dig">
            <input value={secret.note ?? ''} maxLength={500} onChange={(e) => onChange({ ...q, secret: { ...secret, note: e.target.value } })} />
          </Field>
        </>
      )}

      {questionTypes[q.type].group === 'Musik' && q.type !== 'order' && q.type !== 'whose' && (
        <fieldset>
          <legend>Musik</legend>
          <p className="hint">I Spotify: högerklicka på låten, välj Dela och Kopiera låtlänk. Klistra in den här. Bara du ser länkarna.</p>
          <MediaRows media={media} onChange={setMedia} min={0} max={8} label="Anteckning, syns bara för dig" />
        </fieldset>
      )}

      {q.type === 'whose' && (
        <p className="hint">Inget att fylla i. När frågan ska spelas väljer du bland låtarna som deltagarna angav när de anslöt. Låtägarens eget lag får inga poäng, eftersom de vet svaret.</p>
      )}
    </div>
  )
}

function ImagePicker({ adminKey, id, onChange }: { adminKey: string; id?: string; onChange: (id: string) => void }) {
  const { busy, error, run } = useAction()
  return (
    <fieldset>
      <legend>Bild</legend>
      {id && <AdminImage adminKey={adminKey} id={id} />}
      <input type="file" accept="image/*" aria-label="Välj bild" disabled={busy} onChange={(e) => {
        const file = e.target.files?.[0]
        if (file) void run(async () => onChange(await rpc<string>('admin_image_save', { p_key: adminKey, p_data: await photo(file) })))
      }} />
      {error && <p className="error" role="alert">{error}</p>}
    </fieldset>
  )
}

function MediaRows({ media, onChange, min, max, label, sortable }: {
  media: Media[]; onChange: (m: Media[]) => void; min: number; max: number; label: string; sortable?: boolean
}) {
  return (
    <>
      {media.map((m, i) => (
        <div className="media-row" key={sortable ? i : m.id}>
          {sortable && <span className="number">{i + 1}</span>}
          <input value={m.label} maxLength={80} placeholder={label} aria-label={`${label}, låt ${i + 1}`}
            onChange={(e) => onChange(replaceAt(media, i, { ...m, label: e.target.value }))} />
          <input value={m.url} type="url" placeholder="https://open.spotify.com/track/…" aria-label={`Länk till låt ${i + 1}`}
            onChange={(e) => onChange(replaceAt(media, i, { ...m, url: e.target.value }))} />
          {sortable && <button className="plain" disabled={i === 0} onClick={() => onChange(moved(media, i, i - 1))} aria-label={`Flytta upp låt ${i + 1}`}>↑</button>}
          {sortable && <button className="plain" disabled={i === media.length - 1} onClick={() => onChange(moved(media, i, i + 1))} aria-label={`Flytta ner låt ${i + 1}`}>↓</button>}
          <button className="plain" disabled={media.length <= min} onClick={() => onChange(without(media, i))} aria-label={`Ta bort låt ${i + 1}`}>✕</button>
        </div>
      ))}
      <button disabled={media.length >= max} onClick={() => onChange([...media, { id: crypto.randomUUID(), label: '', url: '' }])}>Lägg till låt</button>
    </>
  )
}
