import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { deploy } from '../scripts/deployment.mjs'

const config = { d1_databases: [{ binding: 'DB', database_name: 'example-db', migrations_dir: 'worker/migrations' }] }
const database = { name: config.d1_databases[0].database_name, uuid: 'b642e42d-d9b4-4bed-9f90-69c01e6965ca' }

test('the deployment template builds assets and never passes a placeholder ID to Wrangler', () => {
  const template = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))
  const db = template.d1_databases.find(item => item.binding === 'DB')
  assert.ok(db.database_name || db.database_id)
  assert.doesNotMatch(db.database_id || '', /^0{8}-0{4}-0{4}-0{4}-0{12}$/)
  assert.equal(template.build.command, 'node scripts/build.mjs')
})

function simulate({ databases = [], failure } = {}) {
  const calls = []
  const options = {
    wrangler(args, json) {
      const command = args.join(' ')
      calls.push(command)
      if (failure && command.startsWith(failure)) throw new Error('command failed')
      if (json) return databases
      if (command.startsWith('d1 create ')) databases.push(database)
    },
    saveConfig(resolved) {
      assert.equal(resolved.d1_databases[0].database_id, database.uuid)
      assert.equal(resolved.d1_databases[0].migrations_dir, 'worker/migrations')
      return 'temporary.json'
    }
  }
  return { calls, options }
}

test('the deploy button uses its selected DB without listing or creating other databases', () => {
  const selected = structuredClone(config)
  selected.d1_databases[0].database_name = 'custom-name'
  selected.d1_databases[0].database_id = database.uuid
  const { calls, options } = simulate()
  deploy(selected, options)
  assert.deepEqual(calls, [
    'd1 migrations apply DB --remote --force --config wrangler.jsonc',
    'deploy --config wrangler.jsonc'
  ])
})

test('direct Git import creates the named database once and reuses it on updates', () => {
  const { calls, options } = simulate({ databases: [{ name: 'other', uuid: 'unrelated' }] })
  const original = structuredClone(config)
  deploy(config, options)
  deploy(config, options)
  assert.deepEqual(config, original)
  const release = ['d1 migrations apply DB --remote --force --config temporary.json', 'deploy --config temporary.json']
  assert.deepEqual(calls, [
    'd1 list --json', `d1 create ${database.name} --update-config=false`, 'd1 list --json', ...release,
    'd1 list --json', ...release
  ])
})

test('a failed lookup, creation or migration stops the release', () => {
  for (const failure of ['d1 list', 'd1 create', 'd1 migrations']) {
    const { calls, options } = simulate({ failure })
    assert.throws(() => deploy(config, options), /command failed/)
    assert.ok(calls.at(-1).startsWith(failure))
    assert.ok(!calls.some(command => command.startsWith('deploy')))
  }
})

test('a dry run cannot modify D1 or publish the Worker', () => {
  const { calls, options } = simulate()
  deploy(config, { ...options, dryRun: true })
  assert.deepEqual(calls, ['deploy --dry-run'])
})
