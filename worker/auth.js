import { all, first, HttpError, json, readJson, run, statement } from './shared.js';

const SESSION_SECONDS = 60 * 60 * 24 * 7;
const COOKIE = 'sunny_admin';
const encoder = new TextEncoder();

async function digest(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function equalSecret(left, right) {
  const [a, b] = await Promise.all([digest(left), digest(right)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if ((origin && origin !== new URL(request.url).origin) || site === 'cross-site') {
    throw new HttpError(403, '请求来源无效。');
  }
}

function cookie(request, token, maxAge) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return COOKIE + '=' + token + '; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=' + maxAge + secure;
}

async function sessionHash(env, token) {
  return digest(JSON.stringify([token, env.ADMIN_USERNAME || 'admin', env.ADMIN_PASSWORD]));
}

async function currentToken(request, env) {
  if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12) return null;
  const cookies = request.headers.get('cookie') || '';
  const match = /(?:^|;\s*)sunny_admin=([a-f0-9]{64})(?:;|$)/.exec(cookies);
  if (!match) return null;
  const hash = await sessionHash(env, match[1]);
  const current = await first(env.DB, 'SELECT token_hash FROM admin_sessions WHERE token_hash = ? AND expires_at > ?', hash, Date.now());
  return current?.token_hash || null;
}

export async function throttle(db, request, scope, limit, windowSeconds, message) {
  const visitor = request.headers.get('cf-connecting-ip') || 'unknown';
  const key = await digest(scope + ':' + visitor);
  const now = Date.now();
  const result = await first(db, 'INSERT INTO rate_limits(key, expires_at, count) VALUES (?, ?, 1) ' +
    'ON CONFLICT(key) DO UPDATE SET ' +
    'count = CASE WHEN rate_limits.expires_at <= ? THEN 1 ELSE rate_limits.count + 1 END, ' +
    'expires_at = CASE WHEN rate_limits.expires_at <= ? THEN excluded.expires_at ELSE rate_limits.expires_at END ' +
    'RETURNING count', key, now + windowSeconds * 1000, now, now);
  if (result.count > limit) throw new HttpError(429, message);
  if (result.count === 1) {
    await run(db, 'DELETE FROM rate_limits WHERE key IN (SELECT key FROM rate_limits WHERE expires_at <= ? LIMIT 32)', now);
  }
  return key;
}

export async function authRoute(request, env, resource) {
  const username = env.ADMIN_USERNAME || 'admin';
  if (resource === 'session' && request.method === 'GET') {
    const authenticated = Boolean(await currentToken(request, env));
    return json({ authenticated, username: authenticated ? username : null });
  }
  if (resource === 'login' && request.method === 'POST') {
    if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12) {
      throw new HttpError(503, '请先在 Worker 的「变量和机密」中设置 ADMIN_PASSWORD（至少 12 个字符），并重新部署。');
    }
    const input = await readJson(request);
    const rateKey = await throttle(env.DB, request, 'admin-login', 8, 15 * 60, '登录尝试过多，请稍后再试。');
    const candidate = typeof input.password === 'string' ? input.password.slice(0, 4096) : '';
    if (!(await equalSecret(candidate, env.ADMIN_PASSWORD)) || input.username !== username) {
      throw new HttpError(401, '用户名或密码错误。');
    }
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, '0')).join('');
    const hash = await sessionHash(env, token);
    const now = Date.now();
    await env.DB.batch([
      statement(env.DB, 'DELETE FROM rate_limits WHERE key = ?', rateKey),
      statement(env.DB, 'DELETE FROM admin_sessions WHERE expires_at <= ?', now),
      statement(env.DB, 'INSERT INTO admin_sessions(token_hash, expires_at) VALUES (?, ?)', hash, now + SESSION_SECONDS * 1000),
    ]);
    return json({ authenticated: true, username }, 200, { 'set-cookie': cookie(request, token, SESSION_SECONDS) });
  }
  if (resource === 'logout' && request.method === 'POST') {
    const hash = await currentToken(request, env);
    if (hash) await run(env.DB, 'DELETE FROM admin_sessions WHERE token_hash = ?', hash);
    return json({ ok: true }, 200, { 'set-cookie': cookie(request, '', 0) });
  }
  throw new HttpError(405, '请求方式不受支持。');
}

export async function requireAdmin(request, env) {
  if (!await currentToken(request, env)) throw new HttpError(401, '请先登录管理后台。');
}
