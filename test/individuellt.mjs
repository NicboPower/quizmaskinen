// Spelar alla tolv frågetyperna individuellt med sex mobiler. Går att köra samtidigt som spelomgang.mjs.
// Kräver en lokal Postgres (PG_URL) och Playwright. Bilder sparas om BILDER=<mapp> anges.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { startApi } from './lokal-api.mjs'

const { chromium, devices } = createRequire(import.meta.url)('playwright')
const API = 54322
const api = await startApi(API)
process.env.VITE_SUPABASE_URL = `http://localhost:${API}`
const vite = await createServer({ server: { port: 5198 }, cacheDir: 'node_modules/.vite-individuellt', logLevel: 'error' })
await vite.listen()
const base = 'http://localhost:5198/'
const browser = await chromium.launch()
const errors = []
const open = async (options, hash, name) => {
  const page = await (await browser.newContext(options)).newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  page.on('dialog', (d) => d.accept())
  await page.goto(base + hash)
  return page
}
const shot = (page, name) => process.env.BILDER && page.screenshot({ path: `${process.env.BILDER}/${name}.png` })
const rpc = async (name, args) => {
  const res = await fetch(`http://localhost:${API}/rest/v1/rpc/${name}`, { method: 'POST', body: JSON.stringify(args) })
  const body = await res.json()
  if (!res.ok) throw new Error(`${name}: ${body.message}`)
  return body
}

try {
  const plain = await open({ viewport: { width: 640, height: 480 } }, '', 'bild')
  const jpeg = await plain.screenshot({ type: 'jpeg' })
  const imageId = await rpc('admin_image_save', { p_key: 'test', p_data: `data:image/jpeg;base64,${jpeg.toString('base64')}` })

  // correct är det rätta svaret, wrong ett felaktigt. Anna och Bo svarar rätt, resten fel.
  const four = ['Shrek', 'Grease', 'Titanic', 'Rocky'].map((text, i) => ({ id: `o${i}`, text }))
  const tf = [{ id: 'true', text: 'Sant' }, { id: 'false', text: 'Påhittat' }]
  const choose = (name) => (page) => page.locator('.options').getByRole('button', { name }).click()
  const send = (page) => page.getByRole('button', { name: 'Skicka svaret' }).click()
  const write = (...fields) => async (page) => {
    for (const [label, text] of fields) await page.getByLabel(label, { exact: true }).fill(text)
    await send(page)
  }
  const slide = (label, value) => async (page) => { await page.getByLabel(label, { exact: true }).fill(value); await send(page) }
  const types = [
    { type: 'artist_title', config: { mode: 'written' }, answer: { artist: 'ABBA', title: 'Waterloo' }, points: 2,
      right: write(['Artist', 'abba'], ['Låttitel', 'waterloo']), wrong: write(['Artist', 'Roxette']) },
    { type: 'week', config: { unit: 'week', year: 2026, min: 1, max: 53 }, answer: { value: 20, scoring: 'closest' },
      right: slide('Vecka', '21'), wrong: slide('Vecka', '40') },
    { type: 'choice', config: { options: four }, answer: { optionId: 'o1' }, right: choose('Grease'), wrong: choose('Rocky') },
    { type: 'order', config: { options: four }, answer: { order: four.map((o) => o.id) }, right: send,
      wrong: async (page) => { await page.getByLabel('Flytta ner Shrek').click(); await send(page) } },
    { type: 'emoji', config: { mode: 'written', emoji: '💃👑' }, answer: { text: 'Dancing Queen' },
      right: write(['Svar', 'dancing queen']), wrong: write(['Svar', 'Fernando']) },
    { type: 'common', config: { mode: 'oral' }, answer: { text: 'Alla vann Eurovision' }, oral: true },
    { type: 'whose', config: {}, answer: {}, right: choose('Fia'), wrong: choose('Cilla'), owner: 'Fia' },
    { type: 'blur', config: { imageId, seconds: 20, lockSeconds: 3 }, answer: { text: 'Astrid Testsson' }, buzz: true },
    { type: 'when', config: { unit: 'month', year: 2026, min: 1, max: 12 }, answer: { value: 4, scoring: 'closest' },
      right: slide('Månad', '4'), wrong: slide('Månad', '9') },
    { type: 'truth', config: { headline: 'Katt valdes till borgmästare', options: tf }, answer: { optionId: 'false' },
      right: choose('Påhittat'), wrong: choose('Sant') },
    { type: 'headline', config: { mode: 'options', headline: 'Älg fastnade i ___', options: four }, answer: { optionId: 'o1' },
      right: choose('Grease'), wrong: choose('Shrek') },
    { type: 'number', config: { suffix: 'km' }, answer: { value: 1250, scoring: 'closest' },
      right: slide('Gissning (km)', '1 300'), wrong: slide('Gissning (km)', '10') },
  ]
  const quizId = crypto.randomUUID()
  await rpc('admin_quiz_save', {
    p_key: 'test',
    p_quiz: {
      id: quizId, title: 'Individuellt',
      moments: [{ id: crypto.randomUUID(), title: 'Allt', mode: 'individual', questions: types.map((t) => ({
        id: crypto.randomUUID(), type: t.type, prompt: `Fråga av typen ${t.type}?`, config: t.config, secret: { answer: t.answer },
      })) }],
    },
  })
  const code = await rpc('admin_game_create', { p_key: 'test', p_quiz: quizId })

  const host = await open({ viewport: { width: 1360, height: 850 } }, '#/spelledare', 'spelledare')
  await host.getByLabel('Spelledarkod').fill('test')
  await host.getByRole('button', { name: 'Logga in' }).click()
  await host.getByRole('link', { name: `Fortsätt ${code}` }).click()
  const tv = await open({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' }, `#/tv/${code}`, 'tv')

  const names = ['Anna', 'Bo', 'Cilla', 'David', 'Eva', 'Fia']
  const phones = await Promise.all(names.map(async (name) => {
    const token = await rpc('player_join', { p_code: code, p_name: name, p_song: { title: `Låt ${name}`, artist: '' } })
    assert.ok(token)
    const page = await open(devices['iPhone 13'], `#/g/${code}`, name)
    await page.locator('.pick').getByRole('button', { name }).click()
    await page.getByRole('button', { name: 'Ja, det är jag' }).click()
    await page.getByText('Du är med!').waitFor()
    return page
  }))
  const [anna, bo, cilla] = phones
  const total = names.map(() => 0)
  const checkScores = () => Promise.all(phones.map((page, i) =>
    page.locator('.phone-top .score', { hasText: new RegExp(`^${total[i]} p$`) }).waitFor()))

  await host.getByRole('button', { name: 'Starta Allt' }).click()
  await anna.getByText('Nu tävlar alla var för sig').waitFor()
  await tv.getByText('Nu tävlar alla var för sig').waitFor()

  for (const [n, t] of types.entries()) {
    await host.getByRole('button', { name: n ? 'Nästa fråga' : 'Till första frågan' }).click()
    if (t.owner) await host.getByText(`${t.owner}: Låt ${t.owner}`).click()
    await host.getByRole('button', { name: 'Visa frågan för alla' }).click()
    await Promise.all(phones.map((p) => p.getByText(`Fråga av typen ${t.type}?`).waitFor()))
    if (t.buzz) {
      // Fel svar låser bara den som buzzade. Alla andra kan fortsätta.
      await anna.waitForTimeout(1600)
      await shot(tv, `ind-tv-${t.type}`)
      await anna.getByRole('button', { name: 'Buzza!' }).click()
      await anna.getByText('Du buzzade!').waitFor()
      await bo.getByText('Anna buzzade först').waitFor()
      await host.getByRole('button', { name: 'Fel, lås ute i 3 s' }).click()
      await anna.locator('.buzzer[data-state=locked]').waitFor()
      await host.getByText('Anna är utelåst i').waitFor()
      await tv.getByText('Utelåst i').waitFor()
      assert.equal(await tv.getByText('Kan buzza').count(), 5)
      await shot(tv, 'ind-tv-last')
      await cilla.getByRole('button', { name: 'Buzza!' }).click()
      await host.getByRole('button', { name: 'Rätt svar' }).click()
      total[2] += 1
    } else if (t.oral) {
      await anna.getByText('Svara högt').waitFor()
      await shot(tv, `ind-tv-${t.type}`)
      await host.getByRole('row', { name: /Eva/ }).getByLabel('Rätt').check()
      await host.getByRole('button', { name: 'Dela ut poäng och visa facit' }).click()
      total[4] += 1
    } else {
      // Låtägaren svarar också rätt men får inga poäng.
      const right = (i) => i < 2 || names[i] === t.owner
      await Promise.all(phones.map(async (p, i) => {
        await (right(i) ? t.right : t.wrong)(p)
        await p.getByText('Ditt svar').waitFor()
      }))
      await tv.getByText('Har svarat').nth(5).waitFor()
      await shot(tv, `ind-tv-${t.type}`)
      await host.getByRole('button', { name: 'Stäng svaren' }).click()
      await host.getByRole('button', { name: 'Dela ut poäng och visa facit' }).click()
      total[0] += t.points ?? 1
      total[1] += t.points ?? 1
    }
    await host.getByRole('button', { name: 'Visa ställningen' }).waitFor()
    await checkScores()
    await tv.getByText('+').first().waitFor()
    await shot(tv, `ind-tv-${t.type}-facit`)
    if (n === 0) await shot(host, 'ind-spelledare')
  }
  await host.getByRole('button', { name: 'Avsluta och visa slutställning' }).click()
  await anna.getByText('Du slutade på plats').waitFor()
  await shot(anna, 'ind-mobil-slut')
  assert.deepEqual(errors, [])
  console.log('OK: alla tolv frågetyperna individuellt')
} finally {
  await browser.close()
  await vite.close()
  await api.close()
}
