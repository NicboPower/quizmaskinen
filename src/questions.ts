import type {
  AnswerValue, CorrectAnswer, GameState, Media, Question, QuestionConfig, QuestionType, Respondent, Result, ResultDetail,
} from './types.ts'

export const questionTypes: Record<QuestionType, { name: string; help: string; prompt: string; group: 'Musik' | 'Nyheter och bilder' }> = {
  artist_title: {
    group: 'Musik',
    name: 'Artist och titel',
    help: 'En låt spelas. Laget anger artist och titel, 1 poäng för vardera.',
    prompt: 'Vilken artist och låt hör ni?',
  },
  week: {
    group: 'Musik',
    name: 'När kom den?',
    help: 'En låt spelas. Laget drar ett reglage till rätt vecka eller årtal.',
    prompt: 'Vilken vecka släpptes låten?',
  },
  choice: {
    group: 'Musik',
    name: 'Alternativfråga',
    help: 'Fri fråga med 2 till 6 alternativ, till exempel "Vilken film?".',
    prompt: 'Vilken film är låten från?',
  },
  order: {
    group: 'Musik',
    name: 'Sätt i ordning',
    help: 'Låtarna spelas i blandad ordning. Laget drar dem i släppordning.',
    prompt: 'Sätt låtarna i den ordning de släpptes, äldst först',
  },
  emoji: { group: 'Musik', name: 'Emoji-låten', help: 'TV:n visar en låttitel som emojis.', prompt: 'Vilken låt är det?' },
  common: {
    group: 'Musik',
    name: 'Gemensam nämnare',
    help: 'Flera låtar spelas. Laget svarar vad som förenar dem.',
    prompt: 'Vad har låtarna gemensamt?',
  },
  whose: {
    group: 'Musik',
    name: 'Vems låt?',
    help: 'Spelar en låt som någon angav när de anslöt. Du väljer vems när frågan ska spelas.',
    prompt: 'Vems låt är det här?',
  },
  blur: {
    group: 'Nyheter och bilder',
    name: 'Suddig bild',
    help: 'Bilden blir skarpare och mobilen är buzzer. Den som buzzar svarar högt.',
    prompt: 'Vem är på bilden?',
  },
  when: {
    group: 'Nyheter och bilder',
    name: 'När hände det?',
    help: 'Laget drar ett reglage till rätt månad, vecka eller årtal.',
    prompt: 'När hände det?',
  },
  truth: { group: 'Nyheter och bilder', name: 'Sant eller påhittat?', help: 'En märklig rubrik visas. Är den äkta?', prompt: 'Sant eller påhittat?' },
  headline: {
    group: 'Nyheter och bilder',
    name: 'Fyll i rubriken',
    help: 'Ett ord saknas i rubriken. Laget väljer bland alternativ eller skriver själv.',
    prompt: 'Vilket ord saknas i rubriken?',
  },
  number: { group: 'Nyheter och bilder', name: 'Närmast vinner', help: 'Laget gissar en siffra. Närmast får poängen.', prompt: 'Hur många?' },
}

type Typed = { type: QuestionType; config: QuestionConfig }

/** Frågor där svaret är text, skrivet i mobilen eller sagt högt. */
export const hasTextAnswer = ({ type, config }: Typed) =>
  type === 'artist_title' || type === 'emoji' || type === 'common' || (type === 'headline' && config.mode !== 'options')
export const isOral = (q: Typed) => q.type === 'blur' || (hasTextAnswer(q) && q.config.mode === 'oral')
export const hasOptions = ({ type, config }: Typed) =>
  type === 'choice' || type === 'truth' || (type === 'headline' && config.mode === 'options')
export const hasSlider = (t: QuestionType) => t === 'week' || t === 'when'

export const DEFAULT_BLUR_SECONDS = 30
export const DEFAULT_LOCK_SECONDS = 5

/** Det som rättas var för sig. Varje rätt del ger 1 poäng. */
export const gradedParts = (t: QuestionType): { key: string; label: string }[] =>
  t === 'artist_title' ? [{ key: 'artist', label: 'Artist' }, { key: 'title', label: 'Titel' }] : [{ key: 'correct', label: 'Rätt' }]

export function newQuestion(type: QuestionType): Question {
  const media = (n: number): Media[] => Array.from({ length: n }, () => ({ id: crypto.randomUUID(), label: '', url: '' }))
  const base = { id: crypto.randomUUID(), type, prompt: questionTypes[type].prompt }
  switch (type) {
    case 'artist_title':
      return { ...base, config: { mode: 'written' }, secret: { answer: { artist: '', title: '' }, media: media(1) } }
    case 'week':
      return {
        ...base,
        config: { unit: 'week', year: 2026, min: 1, max: 53 },
        secret: { answer: { scoring: 'closest', tolerance: 0 }, media: media(1) },
      }
    case 'choice':
      return {
        ...base,
        config: { options: Array.from({ length: 4 }, () => ({ id: crypto.randomUUID(), text: '' })) },
        secret: { answer: {}, media: media(1) },
      }
    case 'order':
      return withOrderItems({ ...base, config: {}, secret: {} }, media(4))
    case 'emoji':
      return { ...base, config: { mode: 'written', emoji: '' }, secret: { answer: { text: '' }, media: [] } }
    case 'common':
      return { ...base, config: { mode: 'written' }, secret: { answer: { text: '' }, media: media(3) } }
    case 'whose':
      return { ...base, config: {}, secret: {} }
    case 'blur':
      return { ...base, config: { seconds: DEFAULT_BLUR_SECONDS, lockSeconds: DEFAULT_LOCK_SECONDS }, secret: { answer: { text: '' } } }
    case 'when':
      return { ...base, config: { unit: 'month', year: 2026, min: 1, max: 12 }, secret: { answer: { scoring: 'closest', tolerance: 0 } } }
    case 'truth':
      return {
        ...base,
        config: { headline: '', options: [{ id: 'true', text: 'Sant' }, { id: 'false', text: 'Påhittat' }] },
        secret: { answer: {} },
      }
    case 'headline':
      return {
        ...base,
        config: { mode: 'options', headline: '', options: Array.from({ length: 4 }, () => ({ id: crypto.randomUUID(), text: '' })) },
        secret: { answer: {} },
      }
    case 'number':
      return { ...base, config: { suffix: '' }, secret: { answer: { scoring: 'closest', tolerance: 0 } } }
  }
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1)

/**
 * items ligger i rätt ordning. Deltagarna ser dem sorterade på det slumpade id:t,
 * så id:na byts om den visade ordningen råkar bli facit.
 */
export function withOrderItems(q: Question, items: Media[]): Question {
  let list = items
  while (list.length > 1 && [...list].sort(byId).every((m, i) => m.id === list[i].id)) {
    list = list.map((m) => ({ ...m, id: crypto.randomUUID() }))
  }
  return {
    ...q,
    config: { ...q.config, options: [...list].sort(byId).map((m) => ({ id: m.id, text: m.label })) },
    secret: { ...q.secret, media: list, answer: { order: list.map((m) => m.id) } },
  }
}

/** Luckan i en rubrik. */
export const gap = /_{2,}/

/** Det som saknas för att frågan ska gå att spela. */
export function problems(q: Question): string[] {
  const out: string[] = []
  const a = q.secret.answer ?? {}
  const media = q.secret.media ?? []
  const answerMissing =
    (q.type === 'artist_title' && (!a.artist?.trim() || !a.title?.trim())) ||
    ((hasSlider(q.type) || q.type === 'number') && a.value == null) ||
    (hasOptions(q) && !q.config.options?.some((o) => o.id === a.optionId)) ||
    ((q.type === 'blur' || (hasTextAnswer(q) && q.type !== 'artist_title')) && !a.text?.trim())
  if (answerMissing) out.push('Facit saknas')
  if (hasOptions(q) && q.config.options?.some((o) => !o.text.trim())) out.push('Tomt alternativ')
  if ((q.type === 'truth' || q.type === 'headline') && !q.config.headline?.trim()) out.push('Rubrik saknas')
  else if (q.type === 'headline' && !gap.test(q.config.headline!)) out.push('Lucka (___) saknas')
  if (q.type === 'blur' && !q.config.imageId) out.push('Bild saknas')
  if (q.type === 'order' && media.some((m) => !m.label.trim())) out.push('Låtnamn saknas')
  if (q.type === 'emoji' && !q.config.emoji?.trim()) out.push('Emojis saknas')
  if (media.some((m) => !m.url.trim())) out.push('Låtlänk saknas')
  else if (media.some((m) => !parseMedia(m.url))) out.push('Okänd länk')
  return out
}

// ---------------------------------------------------------------- länkar

export type ParsedMedia =
  | { kind: 'spotify'; app: string; web: string }
  | { kind: 'youtube'; web: string }
  | { kind: 'link'; web: string }

export function parseMedia(raw: string): ParsedMedia | null {
  const text = raw.trim()
  const uri = text.match(/^spotify:(track|album|episode):([A-Za-z0-9]+)$/)
  if (uri) return spotify(uri[1], uri[2])
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.replace(/^(www|m|music)\./, '')
  if (host === 'open.spotify.com') {
    const m = url.pathname.match(/\/(track|album|episode)\/([A-Za-z0-9]+)/)
    if (m) return spotify(m[1], m[2])
  }
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') {
    const id =
      host === 'youtu.be'
        ? url.pathname.slice(1)
        : (url.searchParams.get('v') ?? url.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/)?.[1])
    if (id && /^[\w-]{11}$/.test(id)) return { kind: 'youtube', web: url.href }
  }
  return { kind: 'link', web: url.href }
}

/** play=true ber Spotify-appen starta låten direkt. Webbspelaren gör det ändå. */
const spotify = (kind: string, id: string): ParsedMedia => ({
  kind: 'spotify',
  app: `spotify:${kind}:${id}?play=true`,
  web: `https://open.spotify.com/${kind}/${id}`,
})

// ---------------------------------------------------------------- veckor

const months = ['jan', 'feb', 'mars', 'april', 'maj', 'juni', 'juli', 'aug', 'sep', 'okt', 'nov', 'dec']
const longMonths = [
  'Januari', 'Februari', 'Mars', 'April', 'Maj', 'Juni', 'Juli', 'Augusti', 'September', 'Oktober', 'November', 'December',
]

/** ISO-vecka som datum, t.ex. "1–7 juni". */
export function weekDates(year: number, week: number): string {
  const jan4 = new Date(Date.UTC(year, 0, 4))
  const monday = new Date(jan4)
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7) + (week - 1) * 7)
  const sunday = new Date(monday)
  sunday.setUTCDate(monday.getUTCDate() + 6)
  const end = `${sunday.getUTCDate()} ${months[sunday.getUTCMonth()]}`
  return monday.getUTCMonth() === sunday.getUTCMonth()
    ? `${monday.getUTCDate()}–${end}`
    : `${monday.getUTCDate()} ${months[monday.getUTCMonth()]}–${end}`
}

export const sliderLabel = (c: QuestionConfig, v: number) =>
  c.unit === 'year' ? String(v) : c.unit === 'month' ? (longMonths[v - 1] ?? '') : `Vecka ${v}`

/** Läser en siffra som den skrivs på svenska: "1 250,5". */
export function parseNumber(s: string): number | null {
  const cleaned = s.replace(/\s/g, '').replace(',', '.')
  return /^[-−]?\d+(\.\d+)?$/.test(cleaned) ? Number(cleaned.replace('−', '-')) : null
}
export const formatNumber = (v: number, suffix?: string) =>
  [v.toLocaleString('sv-SE', { maximumFractionDigits: 6 }), suffix?.trim()].filter(Boolean).join(' ')

// ---------------------------------------------------------------- visa svar

type Named = { id: string; name: string }

/** Ett svar eller ett facit som läsbar text. */
export function describe(
  q: { type: QuestionType; config: QuestionConfig },
  v: AnswerValue | null | undefined,
  players: Named[],
): string {
  if (!v) return ''
  const option = (id?: string) => q.config.options?.find((o) => o.id === id)?.text ?? ''
  switch (q.type) {
    case 'artist_title':
      return [v.artist?.trim() || '?', v.title?.trim() || '?'].join(' – ')
    case 'week':
    case 'when':
      return v.value == null ? '' : sliderLabel(q.config, v.value)
    case 'number':
      return v.value == null ? '' : formatNumber(v.value, q.config.suffix)
    case 'choice':
    case 'truth':
      return option(v.optionId)
    case 'headline':
      return q.config.mode === 'options' ? option(v.optionId) : (variants(v.text)[0] ?? '')
    case 'order':
      return (v.order ?? []).map((id, i) => `${i + 1}. ${option(id)}`).join('  ')
    case 'emoji':
    case 'common':
    case 'blur':
      return variants(v.text)[0] ?? ''
    case 'whose':
      return players.find((p) => p.id === v.playerId)?.name ?? ''
  }
}

// ---------------------------------------------------------------- rättning

/** Facit kan ange flera godkända svar med semikolon. Det första är det som visas. */
const variants = (s?: string) => (s ?? '').split(';').map((x) => x.trim()).filter(Boolean)

export function normalize(s: string): string {
  const cleaned = s
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\b(feat|ft|featuring)\b.*$/, ' ')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\b(och|and)\b|&/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/^\s*(the|den|det)\s+(?=\S)/, '')
    .replace(/\s+/g, '')
  return cleaned || s.toLowerCase().replace(/\s+/g, '')
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    row = next
  }
  return row[b.length]
}

/** Förslag: tål stavfel på ungefär vart femte tecken. Spelledaren avgör. */
export function textMatches(given: string | undefined, correct: string | undefined): boolean {
  const g = normalize(given ?? '')
  if (!g) return false
  return variants(correct).some((v) => {
    const c = normalize(v)
    if (g === c) return true
    if (/^\d+$/.test(c)) return false
    return (c.length >= 5 && g.includes(c)) || distance(g, c) <= Math.floor(c.length / 5)
  })
}

export type Grading = {
  question: { type: QuestionType; config: QuestionConfig }
  correct: CorrectAnswer
  respondents: Respondent[]
  answers: { id: string; value: AnswerValue | null }[]
}

/** Föreslagen rättning per lag. */
export function suggest({ question, correct, respondents, answers }: Grading): Map<string, ResultDetail> {
  const value = (id: string) => answers.find((a) => a.id === id)?.value ?? null
  const off = (v: AnswerValue | null) =>
    v?.value == null || correct.value == null ? Infinity : Math.abs(v.value - correct.value)
  const closest = Math.min(...respondents.map((r) => off(value(r.id))))

  return new Map(
    respondents.map((r): [string, ResultDetail] => {
      const v = value(r.id)
      switch (question.type) {
        case 'artist_title':
          return [r.id, { artist: textMatches(v?.artist, correct.artist), title: textMatches(v?.title, correct.title) }]
        case 'emoji':
        case 'common':
          return [r.id, { correct: textMatches(v?.text, correct.text) }]
        case 'headline':
          return [r.id, {
            correct: question.config.mode === 'options'
              ? !!v?.optionId && v.optionId === correct.optionId
              : textMatches(v?.text, correct.text),
          }]
        case 'blur':
          return [r.id, { correct: false }] // spelledaren avgör vid buzzen
        case 'choice':
        case 'truth':
          return [r.id, { correct: !!v?.optionId && v.optionId === correct.optionId }]
        case 'order':
          return [r.id, { correct: !!v?.order && v.order.join() === correct.order?.join() }]
        case 'week':
        case 'when':
        case 'number': {
          const d = off(v)
          const ok = correct.scoring === 'within' ? d <= (correct.tolerance ?? 0) : d === closest
          return [r.id, { correct: Number.isFinite(d) && ok }]
        }
        case 'whose':
          // Låtägarens eget lag vet svaret och får därför inga poäng.
          return [
            r.id,
            { correct: !!v?.playerId && v.playerId === correct.playerId && !r.playerIds.includes(correct.playerId) },
          ]
      }
    }),
  )
}

export const toResult = (id: string, detail: ResultDetail): Result => ({
  id,
  detail,
  points: Object.values(detail).filter(Boolean).length,
})

/** Deltagare i poängordning. Lika poäng ger samma placering. */
export function ranking(state: GameState) {
  const sorted = [...state.players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'sv'))
  return sorted.map((p) => ({ ...p, place: sorted.findIndex((x) => x.score === p.score) + 1 }))
}
