const defaults = {
  title: '时光沉淀',
  subtitle: '记录日常，也记录闪闪发光的小事。',
  description: '关于生活、技术与随想的个人博客。',
  author: '林间',
  avatar: '',
  announcement: '',
  footer: '',
  hero_title: '',
  hero_subtitle: '',
  hero_image: '',
  hero_secondary_image: '',
  hero_primary_label: '',
  hero_primary_url: '',
  hero_secondary_label: '',
  hero_secondary_url: '',
  social_github: '',
  social_email: '',
  music_title: '',
  music_url: '',
  site_url: '',
  homepage_layout: 'feed',
  page_size: '8',
};

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function statement(db, sql, ...values) {
  const prepared = db.prepare(sql);
  return values.length ? prepared.bind(...values) : prepared;
}

export async function all(db, sql, ...values) {
  return (await statement(db, sql, ...values).all()).results;
}

export function first(db, sql, ...values) {
  return statement(db, sql, ...values).first();
}

export function run(db, sql, ...values) {
  return statement(db, sql, ...values).run();
}

export function json(value, status = 200, headers = {}) {
  return Response.json(value, {
    status,
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });
}

export async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || '')) {
    throw new HttpError(415, '请提交 JSON 数据。');
  }
  const reader = request.body?.getReader();
  let size = 0;
  let input = '';
  if (reader) {
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 750000) {
        await reader.cancel();
        throw new HttpError(413, '提交内容过长。');
      }
      input += decoder.decode(value, { stream: true });
    }
    input += decoder.decode();
  }
  try {
    const parsed = JSON.parse(input);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {
    // A malformed request receives the same error as a non-object JSON value.
  }
  throw new HttpError(400, '请求格式有误。');
}

export function cleanText(value, label, max, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string') throw new HttpError(400, label + '格式有误。');
  const result = value.trim();
  if (required && !result) throw new HttpError(400, '请填写' + label + '。');
  if (result.length > max) throw new HttpError(400, label + '过长，最多 ' + max + ' 个字符。');
  return result;
}

export function cleanUrl(value, label, { required = false, relative = true } = {}) {
  const result = cleanText(value, label, 2048, required);
  if (!result) return '';
  if (relative && /^\/(?![\\/])/.test(result) && !/[\s\\\u0000-\u001f]/.test(result)) return result;
  try {
    if (/^https?:\/\//i.test(result) && !/[\s\\\u0000-\u001f]/.test(result)) {
      const url = new URL(result);
      if (!url.username && !url.password) return url.href;
    }
  } catch {
    // A bad URL receives the common validation error.
  }
  throw new HttpError(400, label + '须为 HTTP 或 HTTPS 网址' + (relative ? '，也可以使用站内路径。' : '。'));
}

export function cleanEmail(value) {
  const email = cleanText(value, '邮箱', 254);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, '邮箱格式有误。');
  }
  return email;
}

export function id(value) {
  const parsed = typeof value === 'string' && /^[1-9]\d*$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new HttpError(400, '记录编号有误。');
  return parsed;
}

export function nullableId(value) {
  return value == null || value === '' ? null : id(value);
}

export function settingsFromRows(rows) {
  return { ...defaults, ...Object.fromEntries(rows.map(row => [row.key, row.value])) };
}

export async function settings(db) {
  return settingsFromRows(await all(db, 'SELECT key, value FROM settings'));
}

export function validateSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new HttpError(400, '请提供站点设置。');
  }
  return Object.entries(input).filter(([key]) => Object.hasOwn(defaults, key)).map(([key, value]) => {
    if (key === 'page_size') {
      const size = Number(value);
      if (!Number.isInteger(size) || size < 4 || size > 24) {
        throw new HttpError(400, '每页文章数须为 4 至 24 的整数。');
      }
      return [key, String(size)];
    }
    if (key === 'homepage_layout') {
      if (!['feed', 'grid', 'compact'].includes(value)) throw new HttpError(400, '首页布局无效。');
      return [key, value];
    }
    if (key === 'social_email') return [key, cleanEmail(value)];
    if (key === 'site_url') {
      const url = cleanUrl(value, '站点地址', { relative: false });
      return [key, url ? new URL(url).origin : ''];
    }
    if (key === 'social_github' || key === 'avatar' || /(_url|_image)$/.test(key)) {
      return [key, cleanUrl(value, '链接')];
    }
    return [key, cleanText(value, '站点设置', 1000, key === 'title')];
  });
}

export function decodeMoment(moment) {
  return { ...moment, images: JSON.parse(moment.images) };
}
