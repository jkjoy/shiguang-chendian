import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

// Git deployments can carry a site-specific verifier for a random temporary
// password. Never accept a user-chosen password or print one in build logs.
const host = process.argv[2]?.toLowerCase()
if (!host || !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(host) || new URL('https://' + host).hostname !== host) {
  throw new Error('请指定站点域名，例如 npm run admin:prepare -- blog.example.com')
}
const password = randomBytes(24).toString('base64url')
const salt = randomBytes(16).toString('hex')
const passwordHash = pbkdf2Sync(password, salt, 100_000, 32, 'sha256').toString('hex')
const directory = join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'share'), 'shiguang-chendian')
const file = join(directory, host + '-' + salt.slice(0, 8) + '.txt')
await mkdir(directory, { recursive: true, mode: 0o700 })
await writeFile(file, password + '\n', { mode: 0o600, flag: 'wx' })
const verifier = { hostname: host, salt, passwordHash }
await writeFile(new URL('../worker/initial-admin.json', import.meta.url), JSON.stringify(verifier, null, 2) + '\n')
console.log('临时密码仅保存在本机文件', file)
console.log('部署 worker/initial-admin.json 后，使用 admin 登录并修改密码。已有管理员时不会重置账号。')
