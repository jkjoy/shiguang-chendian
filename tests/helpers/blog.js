import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import pages from '../../pages/index.js'

const migrations = new URL('../../worker/migrations/', import.meta.url)

// Exercise the real Worker SQL in memory, including the migrations and demo data.
export function createBlog({ seed = true } = {}) {
  const db = new DatabaseSync(':memory:')
  for (const file of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
    db.exec(readFileSync(new URL(file, migrations), 'utf8'))
  }
  if (seed) db.exec(readFileSync(new URL('../../seed/demo.sql', import.meta.url), 'utf8'))

  const queries = []
  const DB = {
    prepare(sql) {
      const statement = db.prepare(sql)
      const execute = values => {
        queries.push(sql)
        return statement.all(...values)
      }
      const bind = (...values) => ({
        bind,
        all: async () => ({ results: execute(values) }),
        first: async () => execute(values)[0] ?? null
      })
      return bind()
    },
    batch: statements => Promise.all(statements.map(statement => statement.all()))
  }
  const fetch = (path, options) => pages.fetch(new Request(new URL(path, 'https://blog.test'), options), { DB })
  return { db, fetch, queries }
}
