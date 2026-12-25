import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { readMigrations } from './migrations.mjs'

const dist = new URL('../dist/', import.meta.url)
await rm(dist, { recursive: true, force: true })
await mkdir(dist, { recursive: true })
await cp(new URL('../public/', import.meta.url), dist, { recursive: true })
await mkdir(new URL('assets/', dist), { recursive: true })
await Promise.all([
  cp(new URL('../node_modules/markdown-it/dist/browser/markdown-it.umd.min.js', import.meta.url), new URL('assets/markdown-it.min.js', dist)),
  cp(new URL('../node_modules/@phosphor-icons/web/src/regular/', import.meta.url), new URL('assets/icons/', dist), {
    recursive: true,
    filter: (source) => !source.endsWith('selection.json')
  })
])

// Keep the Worker-only migration bundle outside the public assets directory.
const generated = new URL('../.wrangler/blog/', import.meta.url)
await mkdir(generated, { recursive: true })
await writeFile(new URL('migrations.json', generated), JSON.stringify(await readMigrations()))
