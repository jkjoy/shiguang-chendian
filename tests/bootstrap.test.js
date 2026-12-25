import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { getPlatformProxy } from 'wrangler'
import pages from '../pages/index.js'
import { readMigrations } from '../scripts/migrations.mjs'
import { initializeEmptyDatabase } from '../worker/bootstrap.js'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'blog-test-'))
  const configPath = join(dir, 'wrangler.json')
  await writeFile(configPath, JSON.stringify({
    name: 'test-blog', compatibility_date: '2026-06-01',
    d1_databases: [{ binding: 'DB', database_name: 'test-blog-db' }]
  }))
  const { env, dispose } = await getPlatformProxy({ configPath, persist: false, envFiles: [] })
  t.after(async () => {
    await dispose()
    await rm(dir, { recursive: true, force: true })
  })
  return env.DB
}

test('concurrent first visits initialize an empty D1 once and preserve existing content', async t => {
  const db = await fixture(t)
  const migrations = await readMigrations()
  await Promise.all([initializeEmptyDatabase(db, migrations), initializeEmptyDatabase(db, migrations)])
  const history = await db.prepare('SELECT name FROM d1_migrations ORDER BY id').all()
  assert.deepEqual(history.results.map(row => row.name), migrations.map(row => row.name))
  await db.prepare("INSERT INTO settings (key, value) VALUES ('title', '自定义站名')").run()
  await initializeEmptyDatabase(db, migrations)
  assert.equal(await db.prepare("SELECT value FROM settings WHERE key = 'title'").first('value'), '自定义站名')
  const response = await pages.fetch(new Request('https://blog.test/'), { DB: db })
  assert.equal(response.status, 200)
  assert.match(await response.text(), /自定义站名/)
})

test('an invalid migration rolls back the entire first-run batch', async t => {
  const db = await fixture(t)
  const migrations = await readMigrations()
  const invalid = { name: 'invalid.sql', statements: ['INSERT INTO missing_table VALUES (1)'] }
  await assert.rejects(initializeEmptyDatabase(db, [...migrations, invalid]), /missing_table/)
  await initializeEmptyDatabase(db, migrations)
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM d1_migrations').first('count'), migrations.length)
})

test('admin login requires a configured secret and defaults to admin without an account row', async t => {
  const DB = await fixture(t)
  await initializeEmptyDatabase(DB, await readMigrations())
  const password = crypto.randomUUID()
  const login = secret => pages.fetch(new Request('https://blog.test/api/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password })
  }), { DB, ADMIN_PASSWORD: secret })
  const unconfigured = await login(undefined)
  assert.equal(unconfigured.status, 503)
  assert.match((await unconfigured.json()).error, /ADMIN_PASSWORD/)
  assert.equal((await login('short')).status, 503)
  const response = await login(password)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { authenticated: true, username: 'admin' })
})
