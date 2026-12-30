// Spelar en hel omgång i riktiga webbläsarfönster: spelledare, TV och fem mobiler, alla tolv frågetyperna.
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
  await host.getByLabel('Deltävlingens namn').fill('Musik')
  await host.getByLabel('Tävlingsform').selectOption('team')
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
  await host.getByLabel('Svarssätt').selectOption('oral')
  await host.getByLabel('Rätt svar').fill('Alla vann Eurovision')
  await add('Vems låt?')

  // Nyheter, också i lag.
  await host.getByRole('button', { name: 'Lägg till deltävling' }).click()
  await host.getByLabel('Deltävlingens namn').nth(1).fill('Nyheter')
  await host.getByLabel('Tävlingsform').nth(1).selectOption('team')
  const addNews = (name) => host.locator('.moment').nth(1).locator('.type-grid').getByRole('button', { name }).click()
  await addNews('Suddig bild')
  const picture = await host.screenshot({ type: 'jpeg' })
  await host.getByLabel('Välj bild').setInputFiles(process.env.TESTBILD ?? { name: 'b.jpg', mimeType: 'image/jpeg', buffer: picture })
  await host.getByAltText('Bilden i frågan').waitFor()
  await host.getByLabel('Helt skarp efter').fill('20')
  await host.getByLabel('Utelåsning vid fel svar').fill('3')
  await host.getByLabel('Rätt svar').fill('Astrid Testsson')
  await host.getByLabel('Fakta som visas med facit').fill('Hon blev först i världen med något påhittat.')
  await host.getByLabel('Fotograf och licens').fill('Test Fotograf, CC BY 4.0')
  await shot(host, 'redigera-bild')
  await addNews('När hände det?')
  await host.getByLabel('Rätt månad').fill('4')
  await addNews('Sant eller påhittat?')
  await host.getByLabel('Rubriken', { exact: true }).fill('Katt valdes till borgmästare')
  await host.getByLabel('Påhittat').check()
  await addNews('Fyll i rubriken')
  await host.getByLabel('Rubriken, skriv').fill('Älg fastnade i ___ mitt i stan')
  await host.getByText('Facit saknas').waitFor()
  await host.getByLabel('Svarssätt').selectOption('written')
  await host.getByLabel('Rätt svar').fill('gunga')
  await addNews('Närmast vinner')
  await host.getByLabel('Rätt siffra').fill('1250.5')
  await host.getByLabel('Enhet').fill('km')
  await shot(host, 'redigera')

  // En individuell deltävling.
  await host.getByRole('button', { name: 'Lägg till deltävling' }).click()
  await host.getByLabel('Deltävlingens namn').nth(2).fill('Final')
  assert.equal(await host.getByLabel('Tävlingsform').nth(2).inputValue(), 'individual')
  await host.locator('.moment').nth(2).locator('.type-grid').getByRole('button', { name: 'Sant eller påhittat?' }).click()
  await host.getByLabel('Rubriken', { exact: true }).fill('Snö i juli')
  await host.getByLabel('Sant', { exact: true }).check()
  await shot(host, 'redigera-individuell')
  await host.getByText('Sparat', { exact: true }).waitFor()
  await host.reload()
  await host.locator('.questions > li').first().waitFor()
  assert.equal(await host.locator('.questions > li').count(), 13)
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
    const isNew = page.getByRole('button', { name: 'Jag är ny' })
    await isNew.or(page.getByLabel('Namn')).waitFor()
    if (await isNew.count()) await isNew.click()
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

  // Upptaget namn stoppas. Den som redan är med väljer sig själv, och den förra mobilen kopplas bort.
  const pick = async (page, name) => {
    await page.locator('.pick').getByRole('button', { name }).click()
    await page.getByRole('button', { name: 'Ja, det är jag' }).click()
  }
  const dup = await join('anna')
  await dup.page.getByText('Namnet är upptaget').waitFor()
  await dup.page.getByRole('button', { name: 'Jag är redan med' }).click()
  await shot(dup.page, 'mobil-valj')
  await dup.page.locator('.pick').getByRole('button', { name: 'Anna' }).click()
  await shot(dup.page, 'mobil-bekrafta')
  await dup.page.getByRole('button', { name: 'Ja, det är jag' }).click()
  await dup.page.getByText('Låt Anna').waitFor()
  await phones[0].page.getByText('Du är inte med på den här mobilen längre').waitFor()
  await phones[0].page.getByRole('button', { name: 'Välj deltagare' }).click()
  await phones[0].page.getByText('Vem är du?').waitFor()
  phones[0] = { ...dup, name: 'Anna' }
  // Den som valt fel byter själv.
  await phones[1].page.getByRole('button', { name: 'Inte Bo? Byt deltagare' }).click()
  await pick(phones[1].page, 'Bo')
  await phones[1].page.getByText('Låt Bo').waitFor()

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

  // ------------------------------------------------ nyheter
  await host.getByRole('button', { name: 'Starta Nyheter' }).click()
  await tv.getByRole('heading', { name: 'Nyheter' }).waitFor()
  await tv.locator('.team-card').nth(1).waitFor()
  await host.getByRole('button', { name: 'Till första frågan' }).waitFor()
  const score = async (p) => parseInt(await p.page.locator('.phone-top .score').textContent())
  const before = new Map()
  const news = { gul: [], bla: [] }
  for (const p of phones) {
    await p.page.getByText('Du är med i').waitFor()
    news[await p.page.locator('main').getAttribute('data-team')].push(p)
    before.set(p, await score(p))
  }
  // Nya lag: med fem personer behöver högst två av fyra par vara desamma som sist.
  const pairs = (t) => [t.gul, t.bla].flatMap((l) => {
    const n = l.map((p) => p.name).sort()
    return n.flatMap((a, i) => n.slice(i + 1).map((b) => a + b))
  })
  const old = new Set(pairs(teams))
  assert.ok(pairs(news).filter((p) => old.has(p)).length <= 2, 'lagen blandas inte om')
  const [g1, g2] = news.gul
  const [b1] = news.bla
  const gained = (p, n) => p.page.locator('.phone-top .score', { hasText: new RegExp(`^${before.get(p) + n} p$`) }).waitFor()
  const blur = () => tv.locator('.blur-frame img').evaluate((el) => parseFloat(el.style.filter.slice(5)) || 0)

  // 8. Suddig bild: buzz stoppar bilden, fel svar låser hela laget, rätt svar ger poäng.
  await open(true)
  await tv.getByAltText('Suddig bild').waitFor()
  await g1.page.getByRole('button', { name: 'Buzza!' }).waitFor()
  await shot(g1.page, 'mobil-buzzer')
  await tv.waitForTimeout(1500)
  const first = await blur()
  await shot(tv, 'tv-suddig')
  await tv.waitForTimeout(3500)
  assert.ok(await blur() < first, 'bilden blir inte skarpare')
  // Två lag trycker samtidigt: exakt ett kommer fram.
  await Promise.all([g1, b1].map((p) => p.page.getByRole('button', { name: 'Buzza!' }).click()))
  await tv.locator('.buzzed').waitFor()
  await shot(tv, 'tv-buzz')
  const [fast, slow, fastMate] = (await tv.locator('.buzzed').getAttribute('data-team')) === 'gul'
    ? [g1, b1, g2] : [b1, g1, news.bla[1]]
  await fast.page.getByText('Du buzzade!').waitFor()
  await slow.page.getByText('buzzade först').waitFor()
  await fastMate.page.getByText(`${fast.name} buzzade`).waitFor()
  await shot(fast.page, 'mobil-buzzat')
  const frozen = await blur()
  await tv.waitForTimeout(700)
  assert.equal(await blur(), frozen, 'bilden står inte still')
  const during = await publicState('game_state', { p_code: code })
  assert.ok(!/Testsson|Test Fotograf|först i världen/.test(during), 'facit läcker')
  assert.match(await publicState('player_answer', {
    p_token: token, p_question: JSON.parse(during).question.id, p_value: { text: 'x' },
  }), /svara muntligt/)
  await shot(host, 'spelledare-buzz')
  await host.getByRole('button', { name: 'Fel, lås ute i 3 s' }).click()
  await fastMate.page.locator('.buzzer[data-state=locked]').waitFor()
  await shot(fastMate.page, 'mobil-last')
  await shot(tv, 'tv-last')
  // Spärren gäller på servern, även om någon går förbi appen.
  const lockedToken = await fast.page.evaluate((c) => localStorage.getItem(`quiz-token-${c}`), code)
  await publicState('player_buzz', { p_token: lockedToken, p_question: JSON.parse(during).question.id })
  assert.equal(JSON.parse(await publicState('game_state', { p_code: code })).question.buzz.by, null)
  await fastMate.page.getByRole('button', { name: 'Buzza!' }).waitFor()
  await slow.page.getByRole('button', { name: 'Buzza!' }).click()
  await host.getByRole('button', { name: 'Rätt svar' }).click()
  await tv.getByText('Astrid Testsson').waitFor()
  await tv.getByText('Foto: Test Fotograf').waitFor()
  assert.equal(await blur(), 0)
  await gained(slow, 1)
  await gained(fast, 0)
  await shot(tv, 'tv-bildfacit')

  // 9. När hände det, i månader.
  await open()
  await g1.page.getByLabel('Månad').fill('4')
  await send(g1.page)
  await g1.page.getByText('Lagets svar').waitFor()
  await b1.page.getByLabel('Månad').fill('9')
  await send(b1.page)
  await b1.page.getByText('Lagets svar').waitFor()
  await close()
  await reveal()
  await tv.locator('.tv-answer', { hasText: 'April' }).waitFor()
  await tv.locator('.tv-status li', { hasText: 'Lag Gul' }).getByText('+1').waitFor()

  // 10. Sant eller påhittat.
  await open()
  await b1.page.getByText('Katt valdes till borgmästare').waitFor()
  await b1.page.getByRole('button', { name: 'Påhittat' }).click()
  await b1.page.getByText('Lagets svar').waitFor()
  await g1.page.getByRole('button', { name: 'Sant' }).click()
  await g1.page.getByText('Lagets svar').waitFor()
  await shot(b1.page, 'mobil-sant')
  await close()
  await reveal()
  await tv.locator('.tv-status li', { hasText: 'Lag Blå' }).getByText('+1').waitFor()
  await shot(tv, 'tv-sant')

  // 11. Fyll i rubriken, skriftligt.
  await open()
  await g1.page.getByLabel('Svar', { exact: true }).fill('Gunga')
  await shot(tv, 'tv-rubrik')
  await send(g1.page)
  await g1.page.getByText('Lagets svar').waitFor()
  await close()
  await reveal()
  await tv.locator('.headline mark', { hasText: 'gunga' }).waitFor()
  await tv.locator('.tv-status li', { hasText: 'Lag Gul' }).getByText('+1').waitFor()

  // 12. Närmast vinner, med svenskt decimalkomma och tusentalsmellanrum.
  await open()
  await g1.page.getByLabel('Gissning').fill('1 300,5')
  await send(g1.page)
  await g1.page.getByText('Lagets svar').waitFor()
  await b1.page.getByLabel('Gissning').fill('tusen')
  assert.ok(await b1.page.getByRole('button', { name: 'Skicka svaret' }).isDisabled())
  await b1.page.getByLabel('Gissning').fill('1000')
  await send(b1.page)
  await b1.page.getByText('Lagets svar').waitFor()
  await shot(b1.page, 'mobil-siffra')
  await close()
  await reveal()
  await tv.locator('.tv-status li', { hasText: 'Lag Gul' }).getByText('+1').waitFor()
  await shot(tv, 'tv-siffra')

  // Någon tappar bort sin mobil mitt i spelet: lag och poäng följer med.
  await g1.page.getByText('Rätt!').waitFor()
  const points = await score(g1)
  const fresh = await (await browser.newContext(devices['iPhone 13'])).newPage()
  watch(fresh, 'ny mobil')
  await fresh.goto(`${base}#/g/${code}`)
  await pick(fresh, g1.name)
  await fresh.locator('main[data-team=gul] .phone-top', { hasText: g1.name }).waitFor()
  g1.page = fresh
  assert.equal(await score(g1), points)

  // ------------------------------------------------ individuell final
  const all = [...news.gul, ...news.bla]
  const total = new Map()
  for (const p of news.bla) await p.page.getByText('Inga poäng den här gången').waitFor()
  for (const p of news.gul) await p.page.getByText('Rätt!').waitFor()
  for (const p of all) total.set(p, await score(p))
  const has = (p, n) => p.page.locator('.phone-top .score', { hasText: new RegExp(`^${total.get(p) + n} p$`) }).waitFor()
  await host.getByRole('button', { name: 'Starta Final' }).click()
  await tv.getByText('Deltävling 3 av 3').waitFor()
  await tv.getByText('Nu tävlar alla var för sig').waitFor()
  await shot(tv, 'tv-individuell')

  // Spelledaren ändrar poäng: en person, ett helt lag och mitt under en fråga.
  await open(true)
  for (const [i, p] of all.entries()) await p.page.getByRole('button', { name: i ? 'Påhittat' : 'Sant' }).click()
  await tv.getByText('Har svarat').nth(4).waitFor()
  await host.getByLabel('− och + ändrar med').selectOption('5')
  await host.getByRole('button', { name: `Lägg till 5 poäng för ${b1.name}` }).click()
  await has(b1, 5)
  await host.getByLabel('− och + ändrar med').selectOption('2')
  await host.getByRole('button', { name: `Dra av 2 poäng för ${b1.name}` }).click()
  await has(b1, 3)
  await close()
  await reveal()
  await has(all[0], 1)
  await has(all[1], 0)
  await has(b1, 3) // rättningen rör inte det spelledaren lagt till
  await shot(tv, 'tv-individuellt-facit')
  await host.getByRole('button', { name: 'Visa ställningen' }).click()
  await tv.getByText('Deltävling 3 av 3').waitFor()
  await shot(tv, 'tv-stallning')

  // QR-koden går att ta fram igen mellan deltävlingarna.
  await host.getByRole('button', { name: 'Visa QR-koden på TV:n' }).click()
  await tv.getByAltText('QR-kod för att gå med').waitFor()

  // Lagpoäng går att ändra i efterhand genom att gå till en lagtävling.
  await host.getByRole('button', { name: 'Starta deltävlingen' }).nth(1).click()
  await host.getByRole('button', { name: 'Lägg till 2 poäng för Lag Gul' }).waitFor()
  await shot(host, 'spelledare-lag')
  const lucky = []
  for (const p of all) if (await p.page.locator('main[data-team=gul]').count()) lucky.push(p)
  const lift = await Promise.all(lucky.map(score))
  await host.getByRole('button', { name: 'Lägg till 2 poäng för Lag Gul' }).click()
  for (const [i, p] of lucky.entries()) await p.page.locator('.phone-top .score', { hasText: new RegExp(`^${lift[i] + 2} p$`) }).waitFor()

  await host.getByRole('button', { name: 'Avsluta och visa slutställning' }).click()
  await tv.getByText('Slutställning').waitFor()
  await tv.waitForTimeout(900)
  await shot(tv, 'tv-slut')
  await g1.page.getByText('Du slutade på plats').waitFor()
  assert.deepEqual(problems, [])
  console.log('OK: hel spelomgång med alla tolv frågetyperna')
} finally {
  await browser.close()
  await vite.close()
  await api.close()
}
