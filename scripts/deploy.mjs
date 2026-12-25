import { execFileSync } from 'node:child_process'
import { writeFileSync, unlinkSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { experimental_readRawConfig } from 'wrangler'
import { deploy } from './deployment.mjs'

const cli = fileURLToPath(new URL('bin/wrangler.js', import.meta.resolve('wrangler/package.json')))
const args = process.argv.slice(2)
if (args.length > 1 || (args.length && args[0] !== '--dry-run')) {
  throw new Error('仅支持 npm run deploy 或 npm run deploy:check。')
}

function wrangler(args, json = false) {
  const output = execFileSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    stdio: ['inherit', json ? 'pipe' : 'inherit', 'inherit']
  })
  if (json) return JSON.parse(output)
}

const { rawConfig } = experimental_readRawConfig({ config: 'wrangler.jsonc' })
const path = `.wrangler.deploy-${process.pid}.json`
let created = false
try {
  deploy(rawConfig, {
    dryRun: args.includes('--dry-run'),
    wrangler,
    saveConfig(config) {
      // Keep paths relative to the repository and never write account IDs to the template.
      writeFileSync(path, JSON.stringify(config), { flag: 'wx', mode: 0o600 })
      created = true
      return path
    }
  })
} finally {
  if (created) unlinkSync(path)
}
