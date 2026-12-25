import assert from 'node:assert/strict'
import test from 'node:test'
import { newQuestion, parseMedia, suggest, textMatches, weekDates, withOrderItems } from '../src/questions.ts'
import type { AnswerValue, CorrectAnswer, QuestionType } from '../src/types.ts'

const respondents = [
  { id: 'A', name: 'A', color: null, playerIds: ['p1', 'p2'] },
  { id: 'B', name: 'B', color: null, playerIds: ['p3'] },
]
const grade = (type: QuestionType, correct: CorrectAnswer, a: AnswerValue | null, b: AnswerValue | null) => {
  const m = suggest({ question: { type, config: {} }, correct, respondents, answers: [{ id: 'A', value: a }, { id: 'B', value: b }] })
  return [m.get('A'), m.get('B')]
}

test('textsvar tål stavfel men inte fel svar', () => {
  assert.ok(textMatches('dansing queen', 'Dancing Queen'))
  assert.ok(textMatches('Beatles', 'The Beatles'))
  assert.ok(textMatches('Håkan Hellstrom', 'Håkan Hellström'))
  assert.ok(textMatches('Levitating', 'Levitating (feat. DaBaby)'))
  assert.ok(textMatches('färger', 'Alla har en färg i titeln; färger'))
  assert.ok(!textMatches('Waterloo', 'Dancing Queen'))
  assert.ok(!textMatches('', 'Dancing Queen'))
  assert.ok(!textMatches('U3', 'U2'))
  assert.ok(!textMatches('1988', '1989'))
})

test('artist och titel rättas var för sig', () => {
  assert.deepEqual(grade('artist_title', { artist: 'ABBA', title: 'Waterloo' }, { artist: 'abba', title: 'SOS' }, null), [
    { artist: true, title: false },
    { artist: false, title: false },
  ])
})

test('vecka: närmast vinner, lika ger båda poäng, inget svar ger inget', () => {
  const c: CorrectAnswer = { value: 20, scoring: 'closest' }
  assert.deepEqual(grade('week', c, { value: 25 }, { value: 18 }), [{ correct: false }, { correct: true }])
  assert.deepEqual(grade('week', c, { value: 22 }, { value: 18 }), [{ correct: true }, { correct: true }])
  assert.deepEqual(grade('week', c, null, null), [{ correct: false }, { correct: false }])
  assert.deepEqual(grade('week', { value: 20, scoring: 'within', tolerance: 2 }, { value: 23 }, { value: 18 }), [
    { correct: false },
    { correct: true },
  ])
})

test('vems låt: ägarens lag får inga poäng', () => {
  assert.deepEqual(grade('whose', { playerId: 'p1' }, { playerId: 'p1' }, { playerId: 'p1' }), [{ correct: false }, { correct: true }])
})

test('sätt i ordning visar aldrig facitordningen', () => {
  for (let i = 0; i < 200; i++) {
    const q = withOrderItems(newQuestion('order'), ['a', 'b'].map((label) => ({ id: crypto.randomUUID(), label, url: '' })))
    assert.deepEqual(q.config.options!.map((o) => o.text), ['b', 'a'])
  }
})

test('länkar', () => {
  assert.deepEqual(parseMedia('https://open.spotify.com/intl-sv/track/0GjEhVFGZW8afUYGChu3Rr?si=x'), {
    kind: 'spotify', app: 'spotify:track:0GjEhVFGZW8afUYGChu3Rr', web: 'https://open.spotify.com/track/0GjEhVFGZW8afUYGChu3Rr',
  })
  const yt = parseMedia('https://youtu.be/xFrGuyw1V8s?t=1m5s')
  assert.ok(yt?.kind === 'youtube' && yt.id === 'xFrGuyw1V8s' && yt.start === 65)
  assert.equal(parseMedia('javascript:alert(1)'), null)
})

test('ISO-veckor 2026', () => {
  assert.equal(weekDates(2026, 1), '29 dec–4 jan')
  assert.equal(weekDates(2026, 25), '15–21 juni')
  assert.equal(weekDates(2026, 53), '28 dec–3 jan')
})
