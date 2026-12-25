import { cleanText, first, HttpError, json, readJson, run, statement } from './shared.js';

const SESSION_SECONDS = 60 * 60 * 24 * 7;
const COOKIE = 'sunny_admin';
const encoder = new TextEncoder();
const ITERATIONS = 100_000;

function hex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

async function digest(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
  return hex(bytes);
}

async function equalSecret(left, right) {
  const [a, b] = await Promise.all([digest(left), digest(right)]);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

async function passwordHash(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations,
  }, key, 256);
  return hex(new Uint8Array(bits));
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 4096 || !password.trim()) {
    throw new HttpError(400, '密码须为 12 至 4096 个字符，不能全为空格。');
  }
}

async function matchesPassword(account, password) {
  if (typeof password !== 'string' || !password || password.length > 4096) return false;
  const hash = await passwordHash(password, account.salt, account.iterations);
  return equalSecret(hash, account.password_hash);
}

// A conditional write consumes each setup code once, even across Worker isolates.
async function claimAccount(db, code, username, password) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await passwordHash(password, salt, ITERATIONS);
  return first(db, 'UPDATE admin_account SET username = ?, password_hash = ?, salt = ?, iterations = ?, setup_code = NULL ' +
    'WHERE id = 1 AND setup_code = ? RETURNING username, salt, password_hash, iterations',
    username, hash, salt, ITERATIONS, code);
}

async function readAccount(env) {
  const load = () => first(env.DB, 'SELECT username, salt, password_hash, iterations, setup_code FROM admin_account WHERE id = 1');
  const account = await load();
  if (!account) throw new HttpError(503, '管理员记录缺失，请检查 D1 迁移。');
  if (!account.setup_code) return account;
  // Import the legacy Worker settings once. Future deploys cannot overwrite D1.
  if (typeof env.ADMIN_PASSWORD === 'string' && env.ADMIN_PASSWORD.length >= 12 && env.ADMIN_PASSWORD.length <= 4096) {
    return await claimAccount(env.DB, account.setup_code, env.ADMIN_USERNAME || 'admin', env.ADMIN_PASSWORD) || await load();
  }
  return account;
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

async function currentToken(request, env) {
  const cookies = request.headers.get('cookie') || '';
  const match = /(?:^|;\s*)sunny_admin=([a-f0-9]{64})(?:;|$)/.exec(cookies);
  if (!match) return null;
  const hash = await digest(match[1]);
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

async function createSession(request, db, account, rateKey) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await digest(token);
  const now = Date.now();
  const results = await db.batch([
    statement(db, 'DELETE FROM rate_limits WHERE key = ?', rateKey),
    statement(db, 'DELETE FROM admin_sessions WHERE expires_at <= ?', now),
    // Do not create a session if the password was changed during verification.
    statement(db, 'INSERT INTO admin_sessions(token_hash, expires_at) ' +
      'SELECT ?, ? FROM admin_account WHERE id = 1 AND salt = ? AND username = ?',
      hash, now + SESSION_SECONDS * 1000, account.salt, account.username),
  ]);
  if (!results[2].meta.changes) throw new HttpError(409, '账号已更新，请重新登录。');
  return json({ authenticated: true, username: account.username }, 200, { 'set-cookie': cookie(request, token, SESSION_SECONDS) });
}

async function changeAccount(request, env) {
  const tokenHash = await requireAdmin(request, env);
  const rateKey = await throttle(env.DB, request, 'admin-change', 8, 15 * 60, '尝试过多，请稍后再试。');
  const input = await readJson(request);
  const username = cleanText(input.username, '用户名', 64, true);
  const account = await readAccount(env);
  if (!await matchesPassword(account, input.currentPassword)) throw new HttpError(403, '当前密码错误。');
  const password = input.newPassword === '' || input.newPassword == null ? input.currentPassword : input.newPassword;
  checkPassword(password);
  if (username === account.username && password === input.currentPassword) throw new HttpError(400, '请修改用户名或设置新密码。');
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await passwordHash(password, salt, ITERATIONS);
  // The migration's update trigger revokes all sessions atomically.
  const result = await run(env.DB,
    'UPDATE admin_account SET username = ?, password_hash = ?, salt = ?, iterations = ? ' +
    'WHERE id = 1 AND salt = ? AND EXISTS (SELECT 1 FROM admin_sessions WHERE token_hash = ? AND expires_at > ?)',
    username, hash, salt, ITERATIONS, account.salt, tokenHash, Date.now());
  if (!result.meta.changes) throw new HttpError(401, '登录状态已失效，请重新登录。');
  await run(env.DB, 'DELETE FROM rate_limits WHERE key = ?', rateKey);
  return json({ ok: true }, 200, { 'set-cookie': cookie(request, '', 0) });
}

export async function authRoute(request, env, resource) {
  if (resource === 'session' && request.method === 'GET') {
    const account = await readAccount(env);
    const needsSetup = Boolean(account.setup_code);
    const authenticated = !needsSetup && Boolean(await currentToken(request, env));
    return json({ authenticated, username: authenticated ? account.username : null, needsSetup });
  }
  if (resource === 'account' && request.method === 'PUT') return changeAccount(request, env);
  if ((resource === 'setup' || resource === 'login') && request.method === 'POST') {
    const rateKey = await throttle(env.DB, request, 'admin-login', 8, 15 * 60, '登录尝试过多，请稍后再试。');
    const input = await readJson(request);
    const account = await readAccount(env);
    if (resource === 'setup') {
      if (!account.setup_code) throw new HttpError(409, '管理员已设置，请刷新后登录。');
      const code = typeof input.code === 'string' ? input.code.trim().toLowerCase() : '';
      if (code.length !== 32 || !await equalSecret(code, account.setup_code)) throw new HttpError(403, '初始化码无效。');
      const username = cleanText(input.username, '用户名', 64, true);
      checkPassword(input.password);
      const created = await claimAccount(env.DB, code, username, input.password);
      if (!created) throw new HttpError(409, '初始化码已使用，请刷新后登录。');
      return createSession(request, env.DB, created, rateKey);
    }
    if (account.setup_code) throw new HttpError(409, '请刷新页面，先创建管理员。');
    if (!await matchesPassword(account, input.password) || input.username !== account.username) {
      throw new HttpError(401, '用户名或密码错误。');
    }
    return createSession(request, env.DB, account, rateKey);
  }
  if (resource === 'logout' && request.method === 'POST') {
    const hash = await currentToken(request, env);
    if (hash) await run(env.DB, 'DELETE FROM admin_sessions WHERE token_hash = ?', hash);
    return json({ ok: true }, 200, { 'set-cookie': cookie(request, '', 0) });
  }
  throw new HttpError(405, '请求方式不受支持。');
}

export async function requireAdmin(request, env) {
  const tokenHash = await currentToken(request, env);
  if (!tokenHash) throw new HttpError(401, '请先登录管理后台。');
  return tokenHash;
}
