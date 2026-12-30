# Quizmaskinen

Quizspel med tre vyer: deltagarnas mobiler, en TV-skärm och en spelledarvy på datorn.

| Vy | Adress |
| --- | --- |
| Gå med | `#/` eller QR-koden på TV:n |
| Spelledare | `#/spelledare`, kräver spelledarkoden |
| TV | `#/tv/SPELKOD`, öppnas från spelledarvyn |

**Repot är publikt.** Lägg aldrig frågor, svar, namn, bilder eller spelledarkoden här. Allt sådant ligger i Supabase.

## Så hänger det ihop

- `src/` är webbsidan (React). Den publiceras på GitHub Pages när något läggs in på `main`.
- `supabase/migrations/` är databasen. Tabellerna går inte att nå direkt. Appen anropar funktioner som `player_answer` och `host_grade`, och de släpper aldrig ut facit förrän spelledaren visar det.
- Skärmarna får en signal via Supabase Realtime när något ändras och frågar dessutom servern var 2,5:e sekund.
- Ett quiz består av deltävlingar (tabellen `quiz.moment`), och en deltävling av frågor. Varje deltävling är lag eller individuell. Individuell är standard. En lagtävling börjar med att `host_teams` slumpar nya lag, helst med andra lagkamrater än tidigare. Poängen sparas per person och följer med mellan deltävlingarna.
- Den som skannar QR-koden väljer sig själv bland de registrerade (`player_pick`) eller registrerar sig som ny. Mobilen minns valet. Den som väljs på en annan mobil kopplas bort från den förra.
- Suddig bild har en egen klocka på servern. En buzz stoppar den, och `player_buzz` avgör vem som var först. Spelledaren släpper den igen med `host_buzz_resume` eller delar ut poäng med `host_grade`.
- TV och mobiler laddar om sig själva när en ny version publicerats (`src/update.ts`). Spelledaren får en knapp.
- TV:ns kulisser, ridå och övergångar finns i `src/Stage.tsx`. `useStage` håller kvar den gamla scenen tills ridån täcker skärmen. Övergångarna stängs av om datorn är inställd på minskad rörelse.
- En ny frågetyp läggs till i `src/questions.ts` och får sin vy i `AnswerForm.tsx`, `Tv.tsx` och `Editor.tsx`.

## Utveckling

```sh
npm install
npm test             # rättningen
npm run test:spel    # hel spelomgång i webbläsare, kräver lokal Postgres (PG_URL) och Playwright
npm run test:individuellt    # alla frågetyper individuellt med sex mobiler, samma krav
npm run dev
```

## Byta spelledarkod

Kör i Supabase SQL Editor. Använd en lång slumpad kod, den är det enda skyddet för spelledarvyn.

```sql
update quiz.admin_secret set key_hash = encode(sha256('NY-KOD'), 'hex');
```

Supabase pausar gratisprojekt som inte används på en vecka. Väck projektet i Supabase några dagar före nästa quiz.
