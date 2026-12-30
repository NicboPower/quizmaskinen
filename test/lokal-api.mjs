// Lokal ersättare för Supabase i testerna: tar emot /rest/v1/rpc/<funktion> och kör den i en lokal Postgres.
// Varje start skapar en ny databas med schemat från supabase/migrations. Spelledarkoden blir "test".
import http from 'node:http'
import { readdirSync, readFileSync } from 'node:fs'
import pg from 'pg'

const migrations = new URL('../supabase/migrations/', import.meta.url)

async function newDatabase(serverUrl) {
  const name = `quiz_${Date.now()}_${process.pid}`
  const admin = new pg.Client({ connectionString: `${serverUrl}/postgres` })
  await admin.connect()
  await admin.query(`create database ${name}`)
  for (const role of ['anon', 'authenticated']) {
    await admin.query(`create role ${role}`).catch((e) => {
      if (e.code !== '42710') throw e // finns redan
    })
  }
  await admin.end()
  const db = new pg.Client({ connectionString: `${serverUrl}/${name}` })
  await db.connect()
  for (const file of readdirSync(migrations).sort()) {
    await db.query(readFileSync(new URL(file, migrations), 'utf8'))
  }
  await db.query(`insert into quiz.admin_secret (key_hash) values (encode(sha256('test'), 'hex'))`)
  await db.end()
  return `${serverUrl}/${name}`
}

export async function startApi(port, serverUrl = process.env.PG_URL ?? 'postgres://postgres@localhost:5499') {
  const pool = new pg.Pool({ connectionString: await newDatabase(serverUrl) })
  const { rows } = await pool.query(`select proname, proargnames as names,
    array(select format_type(t, null) from unnest(proargtypes) t) as types
    from pg_proc where pronamespace = 'public'::regnamespace and prosecdef`)
  const functions = new Map(rows.map((r) => [r.proname, r]))
  const server = http.createServer(async (req, res) => {
    const reply = (status, body) => {
      res.writeHead(status, {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'content-type': 'application/json',
      })
      res.end(JSON.stringify(body))
    }
    if (req.method === 'OPTIONS') return reply(200, {})
    const fn = functions.get(req.url.replace('/rest/v1/rpc/', ''))
    if (!fn) return reply(404, { message: 'Okänd funktion' })
    let raw = ''
    for await (const chunk of req) raw += chunk
    const args = Object.entries(JSON.parse(raw || '{}'))
    const list = args.map(([name], i) => `${name} => $${i + 1}::${fn.types[fn.names.indexOf(name)]}`).join(', ')
    const values = args.map(([, v]) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v))
    const client = await pool.connect()
    try {
      await client.query('set role anon')
      const result = await client.query(`select public.${fn.proname}(${list}) as v`, values)
      const v = result.rows[0].v
      reply(200, v === '' ? null : v)
    } catch (e) {
      reply(400, { message: e.message, code: e.code })
    } finally {
      await client.query('reset role')
      client.release()
    }
  })
  await new Promise((ok) => server.listen(port, ok))
  return {
    pool,
    close() {
      server.closeAllConnections()
      server.close()
      return pool.end()
    },
  }
}

if (process.argv[1] === import.meta.filename) {
  await startApi(54321)
  console.log('Lokalt API på http://localhost:54321, spelledarkod "test"')
}
