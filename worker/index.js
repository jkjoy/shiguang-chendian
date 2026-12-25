import { adminRoute } from './admin.js';
import { publicMedia } from './media.js';
import { publicRoute } from './public.js';
import { HttpError, json } from './shared.js';

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const [prefix, ...parts] = url.pathname.split('/').slice(1).filter(Boolean).map(decodeURIComponent);
      if (prefix !== 'api' || !parts.length || parts.length > 3) {
        throw new HttpError(404, '找不到请求的接口。');
      }
      if (!env.DB) throw new HttpError(503, '数据库尚未配置。');
      if (parts[0] === 'admin') return await adminRoute(request, env, parts.slice(1));
      if (parts[0] === 'media' && parts.length === 2) return await publicMedia(request, env.DB, parts[1]);
      return await publicRoute(request, env.DB, parts, url.searchParams);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      if (error instanceof URIError) return json({ error: '链接格式有误。' }, 400);
      const message = error?.message || '';
      if (/UNIQUE constraint failed/i.test(message)) return json({ error: '此链接别名已存在。' }, 409);
      if (/FOREIGN KEY constraint failed/i.test(message)) return json({ error: '关联记录已删除或不存在。' }, 409);
      if (/category depth|CHECK constraint failed: parent_id/i.test(message)) {
        return json({ error: '分类最多支持两级，请选择有效的上级分类。' }, 400);
      }
      console.error(error);
      return json({ error: '服务暂时不可用，请稍后再试。' }, 500);
    }
  },
};
