const placeholder = '00000000-0000-0000-0000-000000000000'

export function deploy(config, { dryRun, wrangler, saveConfig }) {
  // A preview must never create, query or migrate a production database.
  if (dryRun) return wrangler(['deploy', '--dry-run'])

  const db = config.d1_databases?.find(item => item.binding === 'DB')
  if (!db) throw new Error('wrangler.jsonc 缺少 DB 绑定。')

  // The deploy button supplies an ID. A direct Git import only has the template.
  let path = 'wrangler.jsonc'
  if (!db.database_id || db.database_id === placeholder) {
    const name = db.database_name
    if (!name) throw new Error('首次部署需要指定 database_name。')
    const find = () => wrangler(['d1', 'list', '--json'], true).find(item => item.name === name)
    let database = find()
    if (!database) {
      wrangler(['d1', 'create', name, '--update-config=false'])
      database = find()
    }
    if (!database?.uuid) throw new Error(`无法确认 D1 数据库 ${name} 的 ID，已停止部署。`)
    const bindings = config.d1_databases.map(item => item === db ? { ...item, database_id: database.uuid } : item)
    path = saveConfig({ ...config, d1_databases: bindings })
  }

  wrangler(['d1', 'migrations', 'apply', 'DB', '--remote', '--force', '--config', path])
  wrangler(['deploy', '--config', path])
}
