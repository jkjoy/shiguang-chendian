import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { getPlatformProxy } from 'wrangler'
import pages from '../pages/index.js'
import { readMigrations } from '../scripts/migrations.mjs'
import { initializeDatabase } from '../worker/bootstrap.js'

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
  await Promise.all([initializeDatabase(db, migrations), initializeDatabase(db, migrations)])
  const history = await db.prepare('SELECT name FROM d1_migrations ORDER BY id').all()
  assert.deepEqual(history.results.map(row => row.name), migrations.map(row => row.name))
  await db.prepare("INSERT INTO settings (key, value) VALUES ('title', '自定义站名')").run()
  await initializeDatabase(db, migrations)
  assert.equal(await db.prepare("SELECT value FROM settings WHERE key = 'title'").first('value'), '自定义站名')
  const response = await pages.fetch(new Request('https://blog.test/'), { DB: db })
  assert.equal(response.status, 200)
  assert.match(await response.text(), /自定义站名/)
})

test('an invalid migration rolls back the entire first-run batch', async t => {
  const db = await fixture(t)
  const migrations = await readMigrations()
  const invalid = { name: 'invalid.sql', statements: ['INSERT INTO missing_table VALUES (1)'] }
  await assert.rejects(initializeDatabase(db, [...migrations, invalid]), /missing_table/)
  await initializeDatabase(db, migrations)
  assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM d1_migrations').first('count'), migrations.length)
})

function admin(DB, action, { env = {}, cookie = '', body, method = body ? 'POST' : 'GET' } = {}) {
  return pages.fetch(new Request('https://blog.test/api/admin/' + action, {
    method, headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body)
  }), { DB, ...env })
}

const cookieOf = response => response.headers.get('set-cookie').split(';')[0]

test('a v4 blog upgrades once and imports the old account before environment variables disappear', async t => {
  const DB = await fixture(t)
  const migrations = await readMigrations()
  await initializeDatabase(DB, migrations.slice(0, 4))
  await DB.prepare("INSERT INTO settings (key, value) VALUES ('title', '我的站点')").run()
  await Promise.all([initializeDatabase(DB, migrations), initializeDatabase(DB, migrations)])
  assert.equal(await DB.prepare('SELECT count(*) AS total FROM d1_migrations').first('total'), 5)
  assert.equal(await DB.prepare('SELECT value FROM settings').first('value'), '我的站点')
  const body = { username: '旧账号', password: crypto.randomUUID() }
  const env = { ADMIN_USERNAME: body.username, ADMIN_PASSWORD: body.password }
  const initial = await admin(DB, 'session', { env })
  assert.deepEqual(await initial.json(), { authenticated: false, username: null, needsSetup: false })
  const record = await DB.prepare('SELECT * FROM admin_account').first()
  assert.equal(record.username, body.username)
  assert.equal(record.setup_code, null)
  assert.equal(record.password_hash.length, 64)
  assert.ok(!JSON.stringify(record).includes(body.password))
  await initializeDatabase(DB, migrations)
  const response = await admin(DB, 'login', { body })
  assert.equal(response.status, 200)
  const changed = { ADMIN_USERNAME: 'different', ADMIN_PASSWORD: crypto.randomUUID() }
  const session = await admin(DB, 'session', { env: changed, cookie: cookieOf(response) })
  assert.deepEqual(await session.json(), { authenticated: true, username: body.username, needsSetup: false })
  assert.equal((await admin(DB, 'login', { env: changed, body })).status, 200)
  const publicData = await (await pages.fetch(new Request('https://blog.test/api/site'), { DB })).text()
  for (const value of [record.username, record.password_hash, record.salt]) assert.ok(!publicData.includes(value))
})

test('only the D1 setup code can claim the account and it can only be consumed once', async t => {
  const DB = await fixture(t)
  await initializeDatabase(DB, await readMigrations())
  const initial = await admin(DB, 'session')
  assert.deepEqual(await initial.json(), { authenticated: false, username: null, needsSetup: true })
  const code = await DB.prepare('SELECT setup_code FROM admin_account').first('setup_code')
  assert.match(code, /^[a-f0-9]{32}$/)
  const body = { username: '新账号', password: crypto.randomUUID() }
  assert.equal((await admin(DB, 'setup', { body })).status, 403)
  assert.equal((await admin(DB, 'setup', { body: { ...body, code, password: 'short' } })).status, 400)
  const setup = () => admin(DB, 'setup', { body: { ...body, code } })
  const results = await Promise.all([setup(), setup()])
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
  assert.equal(await DB.prepare('SELECT setup_code FROM admin_account').first('setup_code'), null)
  assert.equal((await setup()).status, 409)
  const cookie = cookieOf(results.find(r => r.ok))
  assert.equal((await admin(DB, 'dashboard', { cookie })).status, 200)
  assert.equal((await admin(DB, 'login', { body })).status, 200)
})

test('account changes require current credentials, preserve password spaces and end old sessions', async t => {
  const DB = await fixture(t)
  await initializeDatabase(DB, await readMigrations())
  const password = crypto.randomUUID()
  const env = { ADMIN_PASSWORD: password }
  const login = () => admin(DB, 'login', { env, body: { username: 'admin', password } })
  const first = cookieOf(await login())
  const second = cookieOf(await login())
  const body = { username: '新版账号', currentPassword: password, newPassword: ' ' + crypto.randomUUID() + ' ' }
  const change = (cookie, data) => admin(DB, 'account', { cookie, method: 'PUT', body: data })
  assert.equal((await change('', body)).status, 401)
  assert.equal((await change(first, { ...body, currentPassword: 'incorrect' })).status, 403)
  assert.equal((await change(first, body)).status, 200)
  for (const cookie of [first, second]) assert.equal((await admin(DB, 'dashboard', { cookie })).status, 401)
  assert.equal((await login()).status, 401)
  const updated = await admin(DB, 'login', { body: { username: body.username, password: body.newPassword } })
  assert.equal(updated.status, 200)
  assert.equal((await change(cookieOf(updated), { username: '改名', currentPassword: body.newPassword })).status, 200)
  assert.equal((await admin(DB, 'login', { body: { username: '改名', password: body.newPassword } })).status, 200)
})
