import { cleanText, first, HttpError, json, readJson, run, statement } from './shared.js';

const SESSION_SECONDS = 60 * 60 * 24 * 7;
const COOKIE = 'sunny_admin';
const encoder = new TextEncoder();
const ITERATIONS = 100_000;
const DEFAULT_PASSWORD = 'password';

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
  if (typeof password !== 'string' || password.length > 4096 || Array.from(password).length < 8 || !password.trim()) {
    throw new HttpError(400, '密码须为 8 至 4096 个字符，不能全为空格。');
  }
}

async function matchesPassword(account, password) {
  if (typeof password !== 'string' || !password || password.length > 4096) return false;
  const hash = await passwordHash(password, account.salt, account.iterations);
  return equalSecret(hash, account.password_hash);
}

async function readAccount(request, env) {
  const load = () => first(env.DB, 'SELECT username, salt, password_hash, iterations, must_change_password FROM admin_account WHERE id = 1');
  const account = await load();
  if (!account) throw new HttpError(503, '管理员记录缺失，请检查 D1 迁移。');
  if (account.password_hash) return account;

  // Only an uninitialized account can use the public default. Never fall back
  // to it when a private password was configured for a different hostname.
  let username = 'admin';
  let { salt, passwordHash: hash } = env.initialAdmin || {};
  let temporary = 1;
  if (env.ADMIN_PASSWORD != null || !env.initialAdmin) {
    const password = env.ADMIN_PASSWORD ?? DEFAULT_PASSWORD;
    checkPassword(password);
    username = cleanText(env.ADMIN_USERNAME || 'admin', '用户名', 64, true);
    salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    hash = await passwordHash(password, salt, ITERATIONS);
    temporary = Number(password === DEFAULT_PASSWORD);
  } else if (env.initialAdmin.hostname && env.initialAdmin.hostname !== new URL(request.url).hostname) {
    throw new HttpError(409, '请使用生成临时密码时指定的域名首次登录。');
  } else if (!/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{64}$/.test(hash)) {
    throw new HttpError(503, '临时密码配置无效，请检查部署配置。');
  }
  // The first initializer wins. Never replace a password on subsequent deploys.
  await run(env.DB, 'UPDATE admin_account SET username = ?, password_hash = ?, salt = ?, iterations = ?, ' +
    'must_change_password = ?, setup_code = NULL WHERE id = 1 AND password_hash IS NULL',
    username, hash, salt, ITERATIONS, temporary);
  return load();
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

async function currentSession(request, env) {
  const cookies = request.headers.get('cookie') || '';
  const match = /(?:^|;\s*)sunny_admin=([a-f0-9]{64})(?:;|$)/.exec(cookies);
  if (!match) return null;
  const hash = await digest(match[1]);
  return first(env.DB, 'SELECT token_hash, must_change_password FROM admin_sessions JOIN admin_account ON admin_account.id = 1 ' +
    'WHERE token_hash = ? AND expires_at > ?', hash, Date.now());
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
  const duration = account.must_change_password ? 10 * 60 : SESSION_SECONDS;
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await digest(token);
  const now = Date.now();
  const results = await db.batch([
    statement(db, 'DELETE FROM rate_limits WHERE key = ?', rateKey),
    // Keep only the newest first-login session. A concurrent password change
    // must not revoke a later regular login.
    statement(db, 'DELETE FROM admin_sessions WHERE expires_at <= ? OR EXISTS (' +
      'SELECT 1 FROM admin_account WHERE id = 1 AND must_change_password = 1 AND salt = ?)', now, account.salt),
    // Do not create a session if the password was changed during verification.
    statement(db, 'INSERT INTO admin_sessions(token_hash, expires_at) ' +
      'SELECT ?, ? FROM admin_account WHERE id = 1 AND salt = ? AND username = ?',
      hash, now + duration * 1000, account.salt, account.username),
  ]);
  if (!results[2].meta.changes) throw new HttpError(409, '账号已更新，请重新登录。');
  return json({ authenticated: true, username: account.username, mustChangePassword: Boolean(account.must_change_password) },
    200, { 'set-cookie': cookie(request, token, duration) });
}

async function changeAccount(request, env) {
  const tokenHash = await requireAdmin(request, env, { changingPassword: true });
  const rateKey = await throttle(env.DB, request, 'admin-change', 8, 15 * 60, '尝试过多，请稍后再试。');
  const input = await readJson(request);
  const username = cleanText(input.username, '用户名', 64, true);
  const account = await readAccount(request, env);
  // A short, restricted session already verified the temporary password.
  let password = input.newPassword;
  if (!account.must_change_password) {
    if (!await matchesPassword(account, input.currentPassword)) throw new HttpError(403, '当前密码错误。');
    if (password === '' || password == null) password = input.currentPassword;
  }
  checkPassword(password);
  if (password === DEFAULT_PASSWORD) throw new HttpError(400, '新密码不能使用默认密码。');
  if (account.must_change_password && await matchesPassword(account, password)) throw new HttpError(400, '请设置与临时密码不同的新密码。');
  if (!account.must_change_password && username === account.username && password === input.currentPassword) throw new HttpError(400, '请修改用户名或设置新密码。');
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await passwordHash(password, salt, ITERATIONS);
  // The migration's update trigger revokes all sessions atomically.
  const result = await run(env.DB,
    'UPDATE admin_account SET username = ?, password_hash = ?, salt = ?, iterations = ?, must_change_password = 0 ' +
    'WHERE id = 1 AND salt = ? AND EXISTS (SELECT 1 FROM admin_sessions WHERE token_hash = ? AND expires_at > ?)',
    username, hash, salt, ITERATIONS, account.salt, tokenHash, Date.now());
  if (!result.meta.changes) throw new HttpError(401, '登录状态已失效，请重新登录。');
  await run(env.DB, 'DELETE FROM rate_limits WHERE key = ?', rateKey);
  return json({ ok: true }, 200, { 'set-cookie': cookie(request, '', 0) });
}

export async function authRoute(request, env, resource) {
  if (resource === 'session' && request.method === 'GET') {
    const account = await readAccount(request, env);
    const session = await currentSession(request, env);
    return json({ authenticated: Boolean(session), username: session ? account.username : null,
      needsSetup: false, mustChangePassword: Boolean(session?.must_change_password) });
  }
  if (resource === 'account' && request.method === 'PUT') return changeAccount(request, env);
  if (resource === 'login' && request.method === 'POST') {
    const rateKey = await throttle(env.DB, request, 'admin-login', 8, 15 * 60, '登录尝试过多，请稍后再试。');
    const input = await readJson(request);
    const account = await readAccount(request, env);
    if (!await matchesPassword(account, input.password) || input.username !== account.username) {
      throw new HttpError(401, '用户名或密码错误。');
    }
    return createSession(request, env.DB, account, rateKey);
  }
  if (resource === 'logout' && request.method === 'POST') {
    const session = await currentSession(request, env);
    if (session) await run(env.DB, 'DELETE FROM admin_sessions WHERE token_hash = ?', session.token_hash);
    return json({ ok: true }, 200, { 'set-cookie': cookie(request, '', 0) });
  }
  throw new HttpError(405, '请求方式不受支持。');
}

export async function requireAdmin(request, env, { changingPassword = false } = {}) {
  const session = await currentSession(request, env);
  if (!session) throw new HttpError(401, '请先登录管理后台。');
  if (session.must_change_password && !changingPassword) throw new HttpError(403, '请先修改临时密码。');
  return session.token_hash;
}
