// Spelar en hel omgång i riktiga webbläsarfönster: spelledare, TV och fem mobiler, alla sju frågetyperna.
// Kräver en lokal Postgres (PG_URL) och Playwright. Bilder sparas om BILDER=<mapp> anges.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { startApi } from './lokal-api.mjs'

const { chromium, devices } = createRequire(import.meta.url)('playwright')
const api = await startApi(54321)
process.env.VITE_SUPABASE_URL = 'http://localhost:54321'
const vite = await createServer({ server: { port: 5199 }, logLevel: 'error' })
await vite.listen()
const base = 'http://localhost:5199/'
const browser = await chromium.launch()
const problems = []
const watch = (page, name) => {
  page.setDefaultTimeout(10000)
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`))
  page.on('dialog', (d) => d.accept())
  return page
}
const shot = (page, name) => process.env.BILDER && page.screenshot({ path: `${process.env.BILDER}/${name}.png` })

try {
  const desk = await browser.newContext({ viewport: { width: 1360, height: 850 } })
  const host = watch(await desk.newPage(), 'spelledare')

  // Fel kod släpper inte in någon.
  await host.goto(`${base}#/spelledare`)
  await host.getByLabel('Spelledarkod').fill('fel')
  await host.getByRole('button', { name: 'Logga in' }).click()
  await host.getByText('Fel spelledarkod').waitFor()
  await host.getByLabel('Spelledarkod').fill('test')
  await host.getByRole('button', { name: 'Logga in' }).click()

  // Skapa ett quiz med alla frågetyper.
  await host.getByRole('button', { name: 'Nytt quiz' }).click()
  await host.getByLabel('Quizets namn').fill('Testquiz')
  const add = (name) => host.locator('.type-grid').getByRole('button', { name }).click()
  const link = 'https://open.spotify.com/track/0GjEhVFGZW8afUYGChu3Rr'
  await add('Artist och titel')
  await host.getByLabel('Rätt artist').fill('ABBA')
  await host.getByLabel('Rätt titel').fill('Dancing Queen')
  await host.getByLabel('Länk till låt 1').fill(link)
  await add('När kom den?')
  await host.getByLabel('Rätt vecka').fill('20')
  await host.getByLabel('Länk till låt 1').fill('https://youtu.be/xFrGuyw1V8s')
  await add('Alternativfråga')
  for (const [i, t] of ['Shrek', 'Grease', 'Titanic', 'Rocky'].entries()) {
    await host.getByRole('textbox', { name: `Alternativ ${i + 1}` }).fill(t)
  }
  await host.getByLabel('Alternativ 2 är rätt').check()
  await add('Sätt i ordning')
  for (const [i, t] of ['Alfa', 'Beta', 'Gamma', 'Delta'].entries()) {
    await host.getByLabel(`Artist och titel, låt ${i + 1}`).fill(t)
  }
  await add('Emoji-låten')
  await host.getByLabel('Emojis').fill('💃👑')
  await host.getByLabel('Rätt svar').fill('Dancing Queen; Dansande drottningen')
  await add('Gemensam nämnare')
  await host.getByLabel('Laget svarar').selectOption('oral')
  await host.getByLabel('Rätt svar').fill('Alla vann Eurovision')
  await add('Vems låt?')
  await shot(host, 'redigera')
  await host.getByText('Sparat', { exact: true }).waitFor()
  await host.reload()
  await host.locator('.questions > li').first().waitFor()
  assert.equal(await host.locator('.questions > li').count(), 7)
  await host.getByRole('link', { name: '← Alla quiz' }).click()
  await host.getByRole('button', { name: 'Starta nytt spel' }).click()
  await host.waitForURL(/spel\//)
  const code = host.url().split('/').pop()

  const tv = watch(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage(), 'tv')
  await tv.goto(`${base}#/tv/${code}`)
  await tv.getByAltText('QR-kod för att gå med').waitFor()

  // Fem deltagare ansluter med selfie. Den sista har ingen låt.
  const selfie = await tv.screenshot({ type: 'jpeg' })
  const phones = []
  const join = async (name, song) => {
    const context = await browser.newContext(devices['iPhone 13'])
    const page = watch(await context.newPage(), name)
    await page.goto(`${base}#/g/${code}`)
    await page.getByLabel('Namn').fill(name)
    await page.locator('input[type=file]').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: selfie })
    if (song) await page.getByLabel('Låt', { exact: true }).fill(song)
    await page.getByRole('button', { name: 'Gå med' }).click()
    return { page, name, context }
  }
  for (const [i, name] of ['Anna', 'Bo', 'Cilla', 'David', 'Eva'].entries()) {
    const p = await join(name, i < 4 && `Låt ${name}`)
    await p.page.getByText('Du är med!').waitFor()
    phones.push(p)
  }
  await tv.getByText('5 är med').waitFor()
  await shot(tv, 'tv-start')
  await shot(phones[0].page, 'mobil-start')

  // Upptaget namn stoppas tills spelledaren släpper in personen.
  const dup = await join('anna')
  await dup.page.getByText('Namnet är upptaget').waitFor()
  await host.getByLabel('Fler val för Anna').click()
  await host.getByRole('button', { name: 'Byt mobil' }).click()
  await host.getByText('Kan nu gå med på nytt').waitFor()
  await dup.page.getByRole('button', { name: 'Gå med' }).click()
  await dup.page.getByText('Låt Anna').waitFor()
  await phones[0].page.getByText('Du är inte med i spelet längre').waitFor()
  phones[0] = { ...dup, name: 'Anna' }
  await host.getByLabel('Fler val för Anna').click()

  await host.getByRole('button', { name: 'Starta Musik' }).click()
  await tv.locator('.team-card').nth(1).waitFor()
  await shot(tv, 'tv-lag')
  const teams = { gul: [], bla: [] }
  for (const p of phones) {
    await p.page.getByText('Du är med i').waitFor()
    teams[await p.page.locator('main').getAttribute('data-team')].push(p)
  }
  assert.deepEqual([teams.gul.length, teams.bla.length].sort(), [2, 3])
  await shot(teams.gul[0].page, 'mobil-lag')
  const gul = teams.gul[0].page
  const bla = teams.bla[0].page

  const publicState = async (rpc, args) =>
    (await fetch(`http://localhost:54321/rest/v1/rpc/${rpc}`, { method: 'POST', body: JSON.stringify(args) })).text()
  const open = async (first) => {
    await host.getByRole('button', { name: first ? 'Till första frågan' : 'Nästa fråga' }).click()
    await host.getByRole('button', { name: 'Visa frågan för alla' }).click()
  }
  const close = () => host.getByRole('button', { name: 'Stäng svaren' }).click()
  const reveal = async () => {
    await host.getByRole('button', { name: 'Dela ut poäng och visa facit' }).click()
    await host.getByRole('button', { name: 'Visa ställningen' }).waitFor()
  }
  const send = (page) => page.getByRole('button', { name: 'Skicka svaret' }).click()

  // 1. Artist och titel: gemensamt svar, det senaste gäller, och inget facit läcker.
  await open(true)
  await gul.getByLabel('Artist').fill('Aba')
  await gul.getByLabel('Låttitel').fill('dancin queen')
  await send(gul)
  await teams.gul[1].page.getByText(`Skickat av ${teams.gul[0].name}`).waitFor()
  await teams.gul[1].page.getByLabel('Artist').fill('abba')
  await teams.gul[1].page.getByLabel('Låttitel').fill('dancin queen')
  await teams.gul[1].page.getByRole('button', { name: 'Ändra svaret' }).click()
  await gul.getByText(`Skickat av ${teams.gul[1].name}`).waitFor()
  await bla.getByLabel('Artist').fill('Abba')
  await bla.getByLabel('Låttitel').fill('Waterloo')
  await send(bla)
  await tv.getByText('Har svarat').nth(1).waitFor()
  await shot(gul, 'mobil-skriv')
  const token = await gul.evaluate((c) => localStorage.getItem(`quiz-token-${c}`), code)
  for (const s of [await publicState('game_state', { p_code: code }), await publicState('player_state', { p_token: token })]) {
    assert.ok(s.includes('"phase":"open"'), s)
    assert.ok(!/Dancing Queen|spotify|"secret"/.test(s), 'facit läcker')
    assert.ok(!s.includes('Waterloo'), 'motståndarlagets svar läcker')
  }
  await close()
  await bla.getByText('Svaren är stängda').waitFor()
  await shot(host, 'spelledare-ratta')
  assert.equal(await host.getByRole('link', { name: 'Spela i Spotify', exact: true }).getAttribute('href'), link)
  await reveal()
  await tv.getByText('+2').waitFor()
  await shot(tv, 'tv-facit')
  await gul.getByText('Rätt!').waitFor()
  // Ändrad rättning räknar om poängen i stället för att lägga på.
  await host.getByRole('row', { name: /Lag Gul/ }).getByLabel('Artist').uncheck()
  await host.getByRole('button', { name: 'Spara ändrad rättning' }).click()
  await gul.locator('.phone-top .score', { hasText: '1 p' }).waitFor()

  // 2. Vecka: närmast vinner.
  await open()
  await gul.getByLabel('Vecka').fill('24')
  await shot(gul, 'mobil-vecka')
  await send(gul)
  await bla.getByLabel('Vecka').fill('18')
  await send(bla)
  await tv.getByText('Har svarat').nth(1).waitFor()
  await close()
  await reveal()
  await bla.locator('.phone-top .score', { hasText: '2 p' }).waitFor()

  // 3. Alternativ.
  await open()
  await gul.getByRole('button', { name: 'Grease' }).click()
  await gul.getByText('Lagets svar').waitFor()
  await shot(gul, 'mobil-alternativ')
  await shot(tv, 'tv-alternativ')
  await close()
  await reveal()
  await gul.locator('.phone-top .score', { hasText: '2 p' }).waitFor()

  // 4. Sätt i ordning: dra raderna på plats med fingret.
  await open()
  await gul.locator('.sort li').first().waitFor()
  for (const [i, t] of ['Alfa', 'Beta', 'Gamma', 'Delta'].entries()) {
    const from = await gul.locator('.sort li', { hasText: t }).boundingBox()
    const to = await gul.locator('.sort li').nth(i).boundingBox()
    await gul.mouse.move(from.x + 90, from.y + from.height / 2)
    await gul.mouse.down()
    await gul.mouse.move(to.x + 90, to.y + to.height / 2, { steps: 12 })
    await gul.mouse.up()
  }
  assert.deepEqual(await gul.locator('.sort-text').allTextContents(), ['Alfa', 'Beta', 'Gamma', 'Delta'])
  await shot(gul, 'mobil-ordning')
  await send(gul)
  await send(bla)
  await tv.getByText('Har svarat').nth(1).waitFor()
  await close()
  await reveal()
  await gul.locator('.phone-top .score', { hasText: '3 p' }).waitFor()

  // 5. Emoji, med det andra godkända svaret.
  await open()
  await tv.getByText('💃👑').waitFor()
  await bla.getByLabel('Svar', { exact: true }).fill('dansande drottningen')
  await send(bla)
  await tv.getByText('Har svarat').waitFor()
  await shot(tv, 'tv-emoji')
  await close()
  await reveal()
  await bla.locator('.phone-top .score', { hasText: '3 p' }).waitFor()

  // 6. Gemensam nämnare, muntligt: spelledaren kryssar i.
  await open()
  await gul.getByText('Svara högt').waitFor()
  await host.getByRole('row', { name: /Lag Blå/ }).getByLabel('Rätt').check()
  await reveal()
  await bla.locator('.phone-top .score', { hasText: '4 p' }).waitFor()

  // 7. Vems låt: ägarens lag får inga poäng.
  const owner = teams.gul.find((p) => p.name !== 'Eva').name
  await host.getByRole('button', { name: 'Nästa fråga' }).click()
  await host.getByText(`${owner}: Låt ${owner}`).click()
  await shot(host, 'spelledare-vems')
  await host.getByRole('button', { name: 'Visa frågan för alla' }).click()
  for (const page of [gul, bla]) {
    await page.locator('.options').getByRole('button', { name: owner }).click()
    await page.getByText('Lagets svar').waitFor()
  }
  assert.ok(!(await publicState('game_state', { p_code: code })).includes(`Låt ${owner}`), 'låten läcker')
  await close()
  await reveal()
  await bla.locator('.phone-top .score', { hasText: '5 p' }).waitFor()
  await gul.locator('.phone-top .score', { hasText: '3 p' }).waitFor()
  await shot(tv, 'tv-vems')

  // Sent svar avvisas även om någon går förbi appen.
  const late = await publicState('player_answer', {
    p_token: token, p_question: JSON.parse(await publicState('game_state', { p_code: code })).question.id, p_value: { text: 'x' },
  })
  assert.match(late, /Frågan är stängd/)
  for (const fn of ['host_state', 'admin_list']) {
    assert.match(await publicState(fn, { p_key: 'gissning', ...(fn === 'host_state' && { p_code: code }) }), /Fel spelledarkod/)
  }

  await host.getByRole('button', { name: 'Avsluta och visa slutställning' }).click()
  await tv.getByText('Slutställning').waitFor()
  await tv.waitForTimeout(900)
  await shot(tv, 'tv-slut')
  await gul.getByText('Du slutade på plats').waitFor()
  assert.deepEqual(problems, [])
  console.log('OK: hel spelomgång med alla sju frågetyperna')
} finally {
  await browser.close()
  await vite.close()
  await api.close()
}
