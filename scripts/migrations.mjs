import { readFile, readdir } from 'node:fs/promises'
import { unstable_splitSqlQuery } from 'wrangler'

export async function readMigrations() {
  const source = new URL('../worker/migrations/', import.meta.url)
  const files = (await readdir(source)).filter(name => name.endsWith('.sql')).sort()
  // Use Wrangler's parser so that semicolons inside SQL triggers stay intact.
  return Promise.all(files.map(async name => ({
    name,
    statements: unstable_splitSqlQuery(await readFile(new URL(name, source), 'utf8'))
  })))
}
