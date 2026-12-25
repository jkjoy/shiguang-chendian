import assert from 'node:assert/strict'
import { pbkdf2Sync, randomBytes } from 'node:crypto'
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
  assert.equal(await DB.prepare('SELECT count(*) AS total FROM d1_migrations').first('total'), migrations.length)
  assert.equal(await DB.prepare('SELECT value FROM settings').first('value'), '我的站点')
  const body = { username: '旧账号', password: crypto.randomUUID() }
  const env = { ADMIN_USERNAME: body.username, ADMIN_PASSWORD: body.password }
  const initial = await admin(DB, 'session', { env })
  assert.deepEqual(await initial.json(), { authenticated: false, username: null, needsSetup: false, mustChangePassword: false })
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
  assert.deepEqual(await session.json(), { authenticated: true, username: body.username, needsSetup: false, mustChangePassword: false })
  assert.equal((await admin(DB, 'login', { env: changed, body })).status, 200)
  const publicData = await (await pages.fetch(new Request('https://blog.test/api/site'), { DB })).text()
  for (const value of [record.username, record.password_hash, record.salt]) assert.ok(!publicData.includes(value))
})

const defaultLogin = { username: 'admin', password: 'password' }

test('a fresh Git deployment uses the default only until the first password change', async t => {
  const DB = await fixture(t)
  const migrations = await readMigrations()
  await initializeDatabase(DB, migrations)
  const login = (body, env) => admin(DB, 'login', { body, env })
  const [initial, response] = await Promise.all([admin(DB, 'session'), login(defaultLogin)])
  assert.deepEqual(await initial.json(), { authenticated: false, username: null, needsSetup: false, mustChangePassword: false })
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { authenticated: true, username: 'admin', mustChangePassword: true })
  const record = await DB.prepare('SELECT * FROM admin_account').first()
  assert.equal(record.must_change_password, 1)
  assert.equal(record.setup_code, null)
  assert.match(record.password_hash, /^[a-f0-9]{64}$/)
  assert.ok(!Object.values(record).includes(defaultLogin.password))
  const cookie = cookieOf(response)
  assert.equal((await admin(DB, 'setup', { body: defaultLogin })).status, 401)
  assert.equal((await admin(DB, 'dashboard', { cookie })).status, 403)
  assert.equal((await admin(DB, 'posts', { cookie, body: {} })).status, 403)
  const username = 'admin'
  const change = newPassword => admin(DB, 'account', { method: 'PUT', cookie, body: { username, newPassword } })
  for (const value of [undefined, '', '1234567', '        ', '😀😀😀😀', 'password']) {
    assert.equal((await change(value)).status, 400)
  }
  const password = crypto.randomUUID().slice(0, 8)
  assert.equal((await change(password)).status, 200)
  assert.equal((await admin(DB, 'dashboard', { cookie })).status, 401)
  await initializeDatabase(DB, migrations)
  assert.equal((await login(defaultLogin, { ADMIN_PASSWORD: 'password' })).status, 401)
  const updated = await login({ username, password })
  assert.equal(updated.status, 200)
  assert.equal((await updated.json()).mustChangePassword, false)
  const update = newPassword => admin(DB, 'account', { method: 'PUT', cookie: cookieOf(updated),
    body: { username, currentPassword: password, newPassword } })
  assert.equal((await update('password')).status, 400)
  assert.equal((await update('1234567')).status, 400)
  assert.equal((await update('新的密码恰好八字')).status, 200)
  assert.equal((await login({ username, password: '新的密码恰好八字' })).status, 200)
})

test('explicit default still requires rotation, invalid private credentials do not use the fallback', async t => {
  const DB = await fixture(t)
  await initializeDatabase(DB, await readMigrations())
  const login = env => admin(DB, 'login', { body: defaultLogin, env })
  assert.equal((await login({ ADMIN_PASSWORD: '1234567' })).status, 400)
  assert.equal((await login({ initialAdmin: { hostname: 'other.example' } })).status, 409)
  assert.equal((await login({ initialAdmin: { hostname: 'blog.test' } })).status, 503)
  assert.equal(await DB.prepare('SELECT password_hash FROM admin_account').first('password_hash'), null)
  const first = await login({ ADMIN_PASSWORD: 'password' })
  assert.equal((await first.json()).mustChangePassword, true)
  await admin(DB, 'logout', { cookie: cookieOf(first), body: {} })
  assert.equal((await admin(DB, 'account', { method: 'PUT', cookie: cookieOf(first), body: {} })).status, 401)
})

function temporaryAccount() {
  const password = randomBytes(24).toString('base64url')
  const salt = randomBytes(16).toString('hex')
  const passwordHash = pbkdf2Sync(password, salt, 100_000, 32, 'sha256').toString('hex')
  return { body: { username: 'admin', password }, env: { initialAdmin: { salt, passwordHash } } }
}

test('a pending v5 site accepts a private default once and only allows changing the password', async t => {
  const DB = await fixture(t)
  const migrations = await readMigrations()
  await initializeDatabase(DB, migrations.slice(0, 5))
  await Promise.all([initializeDatabase(DB, migrations), initializeDatabase(DB, migrations)])
  const { body, env } = temporaryAccount()
  const sessions = await Promise.all([admin(DB, 'session', { env }), admin(DB, 'session', { env })])
  for (const response of sessions) {
    assert.deepEqual(await response.json(), { authenticated: false, username: null, needsSetup: false, mustChangePassword: false })
  }
  const row = await DB.prepare('SELECT * FROM admin_account').first()
  assert.equal(row.username, 'admin')
  assert.equal(row.setup_code, null)
  assert.equal(row.must_change_password, 1)
  assert.ok(!JSON.stringify(row).includes(body.password))
  assert.equal((await admin(DB, 'login', { body: defaultLogin })).status, 401)
  const previous = cookieOf(await admin(DB, 'login', { body }))
  const login = await admin(DB, 'login', { body })
  assert.equal(login.status, 200)
  assert.match(login.headers.get('set-cookie'), /Max-Age=600/)
  assert.equal((await admin(DB, 'dashboard', { cookie: previous })).status, 401)
  const cookie = cookieOf(login)
  assert.equal((await login.json()).mustChangePassword, true)
  assert.equal((await (await admin(DB, 'session', { cookie })).json()).mustChangePassword, true)
  assert.equal((await admin(DB, 'dashboard', { cookie })).status, 403)
  assert.equal((await admin(DB, 'settings', { cookie, method: 'PUT', body: { settings: { title: 'test' } } })).status, 403)
  const username = '站长'
  const change = newPassword => admin(DB, 'account', { cookie, method: 'PUT', body: { username, newPassword } })
  for (const password of ['', 'short', 'password', body.password]) assert.equal((await change(password)).status, 400)
  const password = crypto.randomUUID()
  assert.equal((await change(password)).status, 200)
  assert.equal((await admin(DB, 'dashboard', { cookie })).status, 401)
  await initializeDatabase(DB, migrations)
  assert.equal((await admin(DB, 'login', { body, env })).status, 401)
  const updated = await admin(DB, 'login', { body: { username, password }, env })
  assert.equal((await updated.json()).mustChangePassword, false)
  assert.equal((await admin(DB, 'dashboard', { cookie: cookieOf(updated) })).status, 200)
})

test('configured v5 accounts and legacy Worker secrets take precedence over new defaults', async t => {
  const DB = await fixture(t)
  const migrations = await readMigrations()
  await initializeDatabase(DB, migrations.slice(0, 5))
  const old = temporaryAccount()
  await DB.prepare('UPDATE admin_account SET username = ?, salt = ?, password_hash = ?, iterations = 100000, setup_code = NULL')
    .bind('owner', old.env.initialAdmin.salt, old.env.initialAdmin.passwordHash).run()
  await initializeDatabase(DB, migrations)
  const { env } = temporaryAccount()
  const login = await admin(DB, 'login', { env, body: { username: 'owner', password: old.body.password } })
  assert.equal(login.status, 200)
  assert.equal((await login.json()).mustChangePassword, false)
  const fresh = await fixture(t)
  await initializeDatabase(fresh, migrations)
  const password = crypto.randomUUID().slice(0, 8)
  const migrated = await admin(fresh, 'login', { env: { ...env, ADMIN_PASSWORD: password }, body: { username: 'admin', password } })
  assert.equal(migrated.status, 200)
  assert.equal((await migrated.json()).mustChangePassword, false)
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
