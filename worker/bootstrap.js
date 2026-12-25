// Direct Wrangler deploys skip the CLI migration step. On existing blog
// installations only apply the additive account migration, never replay content migrations.
export async function initializeDatabase(db, migrations) {
  const existing = await db.prepare(
    `SELECT count(*) AS tables, max(name = 'admin_sessions') AS blog,
            max(name = 'admin_account') AS account FROM sqlite_master WHERE type = 'table'
     AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'
     AND name <> 'd1_migrations'`
  ).first()
  if (existing.tables) {
    if (!existing.blog || existing.account) return
    migrations = migrations.filter(m => m.name === '0005_admin_account.sql')
    if (!migrations.length) return
  }

  const statements = [db.prepare(`CREATE TABLE IF NOT EXISTS d1_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE,
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
  )`)]
  for (const migration of migrations) {
    for (const sql of migration.statements) statements.push(db.prepare(sql))
    statements.push(db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').bind(migration.name))
  }

  try {
    // D1 commits the schema and its migration history in a single transaction.
    await db.batch(statements)
  } catch (error) {
    // Two isolates can both observe an empty DB. Only accept a completed batch.
    if (!/already exists|UNIQUE constraint failed/i.test(error.message)) throw error
    const applied = await db.prepare('SELECT 1 FROM d1_migrations WHERE name = ?')
      .bind(migrations.at(-1).name).first()
    if (!applied) throw error
  }
}
