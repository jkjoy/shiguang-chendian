import blog from './index.js'
import migrations from '../.wrangler/blog/migrations.json'
import { initializeEmptyDatabase } from '../worker/bootstrap.js'

const ready = new WeakSet()

export default {
  async fetch(request, env) {
    if (env.DB && !ready.has(env.DB)) {
      try {
        await initializeEmptyDatabase(env.DB, migrations)
        ready.add(env.DB)
      } catch (error) {
        console.error('D1 initialization failed', error)
        return new Response('数据库初始化失败，请检查 D1 绑定和迁移日志。', { status: 503 })
      }
    }
    return blog.fetch(request, env)
  }
}
