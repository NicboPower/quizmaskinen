export type Phase = 'lobby' | 'teams' | 'open' | 'closed' | 'reveal' | 'scores' | 'finished'

export type QuestionType =
  | 'artist_title' | 'week' | 'choice' | 'order' | 'emoji' | 'common' | 'whose'
  | 'blur' | 'when' | 'truth' | 'headline' | 'number'

export type Option = { id: string; text: string }
export type Song = { artist: string; title: string }

/** Syns för deltagarna. */
export type QuestionConfig = {
  /** 'options' finns bara för "Fyll i rubriken". */
  mode?: 'written' | 'oral' | 'options'
  min?: number
  max?: number
  unit?: 'week' | 'month' | 'year'
  year?: number
  options?: Option[]
  emoji?: string
  /** Rubriken i "Fyll i rubriken" (luckan skrivs ___) och "Sant eller påhittat?". */
  headline?: string
  /** Det som räknas i "Närmast vinner", t.ex. "km". */
  suffix?: string
  imageId?: string
  /** Sekunder tills bilden är helt skarp. */
  seconds?: number
  /** Så länge är laget utelåst efter fel svar. */
  lockSeconds?: number
}

/** Det ett lag eller en deltagare skickar in. */
export type AnswerValue = {
  artist?: string
  title?: string
  text?: string
  value?: number
  optionId?: string
  order?: string[]
  playerId?: string
}

/** Facit. Skickas till mobiler och TV först när spelledaren visar det. */
export type CorrectAnswer = AnswerValue & {
  scoring?: 'closest' | 'within'
  tolerance?: number
  /** Visas på TV:n tillsammans med facit. */
  fact?: string
  /** Fotograf och licens. */
  credit?: string
}

export type Media = { id: string; label: string; url: string }

/** Syns bara för spelledaren. */
export type QuestionSecret = {
  answer?: CorrectAnswer
  /** Låtlänkar. För "Sätt i ordning" är det också låtarna, i rätt ordning. */
  media?: Media[]
  /** Källa eller anteckning. */
  note?: string
}

export type Question = {
  id: string
  type: QuestionType
  prompt: string
  config: QuestionConfig
  secret: QuestionSecret
}

/** En deltävling. */
export type Moment = {
  id: string
  kind: string
  title: string
  mode: 'team' | 'individual'
  config: { teamCount?: number }
  questions: Question[]
}

export type Quiz = { id: string; title: string; moments: Moment[] }

export type Player = { id: string; name: string; hasPhoto: boolean; hasSong: boolean; score: number }
export type Team = { id: string; name: string; color: string; playerIds: string[] }

export type ResultDetail = Record<string, boolean>
export type Result = { id: string; points: number; detail: ResultDetail | null }

/** Läget för den suddiga bilden. Tider i millisekunder på bildens egen klocka, som står still efter en buzz. */
export type Buzz = {
  elapsed: number
  running: boolean
  by: string | null
  playerId: string | null
  locked: Record<string, number>
}

export type LiveQuestion = Omit<Question, 'secret'> & { number: number; answered: string[]; buzz: Buzz | null }

export type GameState = {
  code: string
  rev: number
  phase: Phase
  title: string
  players: Player[]
  /** number och count: vilken deltävling i ordningen, och hur många quizet har. */
  moment: {
    id: string; title: string; mode: 'team' | 'individual'; kind: string; questionCount: number; number: number; count: number
  } | null
  teams: Team[]
  question: LiveQuestion | null
  reveal: { answer: CorrectAnswer; results: (Result & { value: AnswerValue | null })[] } | null
}

export type PlayerState = GameState & {
  me: { id: string; name: string; song: Song | null; respondentId: string | null }
  myAnswer: { value: AnswerValue; by: string | null } | null
}

export type HostState = GameState & {
  quizId: string
  quizUpdated: string
  questionId: string | null
  songs: Record<string, Song>
  /** Deltagarkoder. Visas bara för spelledaren. */
  playerCodes: Record<string, string>
  played: { questionId: string; playerId: string | null; revealed: boolean }[]
  answers: { id: string; value: AnswerValue | null; points: number | null; detail: ResultDetail | null; by: string | null }[]
}

export type QuizSummary = {
  id: string
  title: string
  questionCount: number
  games: { code: string; phase: Phase; createdAt: string; playerCount: number }[]
}

/** Den som svarar: ett lag i lagtävlingar, en deltagare i individuella. */
export type Respondent = { id: string; name: string; color: string | null; playerIds: string[] }

export function respondentsOf(state: GameState): Respondent[] {
  if (state.moment?.mode === 'individual') {
    return state.players.map((p) => ({ id: p.id, name: p.name, color: null, playerIds: [p.id] }))
  }
  return state.teams
}
