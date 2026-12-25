import blog from './index.js'
import migrations from '../.wrangler/blog/migrations.json'
import initialAdmin from '../worker/initial-admin.json'
import { initializeDatabase } from '../worker/bootstrap.js'

const ready = new WeakSet()

export default {
  async fetch(request, env) {
    if (env.DB && !ready.has(env.DB)) {
      try {
        await initializeDatabase(env.DB, migrations)
        ready.add(env.DB)
      } catch (error) {
        console.error('D1 initialization failed', error)
        return new Response('数据库初始化失败，请检查 D1 绑定和迁移日志。', { status: 503 })
      }
    }
    if (initialAdmin.hostname === new URL(request.url).hostname) {
      return blog.fetch(request, { ...env, initialAdmin })
    }
    return blog.fetch(request, env)
  }
}
