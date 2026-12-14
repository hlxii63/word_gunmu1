import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readJson, writeJson, remove, withLock } from './store.js';

const scrypt = promisify(scryptCb);

export const SEED_USERNAME = 'hlxii63';
export const SESSION_COOKIE = 'wg_session';
export const SESSION_DAYS = 14;

export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function nowIso() {
  return new Date().toISOString();
}

export function sha256(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex');
}

export function newId(prefix) {
  return prefix + '_' + randomUUID().replace(/-/g, '').slice(0, 18);
}

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      ...extraHeaders
    }
  });
}

export function fail(status, code, message, details) {
  return json({ ok: false, error: { code, message, ...(details ? { details } : {}) } }, status);
}

export async function readBody(request) {
  const type = request.headers.get('content-type') || '';
  if (!type.includes('application/json')) {
    throw new HttpError(415, 'unsupported_media_type', '请求体必须是 JSON。');
  }
  const text = await request.text();
  if (text.length > 5 * 1024 * 1024) {
    throw new HttpError(413, 'payload_too_large', '上传内容超过 5 MB。');
  }
  try {
    return JSON.parse(text || '{}');
  } catch (_) {
    throw new HttpError(400, 'invalid_json', 'JSON 格式不正确。');
  }
}

export function assertSameOrigin(request) {
  const origin = request.headers.get('origin');
  if (!origin) return;
  let expected;
  try { expected = new URL(request.url).origin; } catch (_) { return; }
  if (origin !== expected) {
    throw new HttpError(403, 'cross_origin', '跨站写入已被拒绝。');
  }
}

export function assertWriteHeader(request) {
  if (request.headers.get('x-wg-request') !== '1') {
    throw new HttpError(403, 'missing_request_header', '缺少请求标记，请刷新页面后重试。');
  }
}

export function parseCookies(request) {
  const out = {};
  const header = request.headers.get('cookie') || '';
  header.split(';').forEach(part => {
    const idx = part.indexOf('=');
    if (idx < 0) return;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  });
  return out;
}

export function isHttps(request) {
  try {
    if (new URL(request.url).protocol === 'https:') return true;
  } catch (_) { /* ignore */ }
  return (request.headers.get('x-forwarded-proto') || '').split(',')[0].trim() === 'https';
}

export function sessionCookie(token, request, maxAge = SESSION_DAYS * 86400) {
  const parts = [
    SESSION_COOKIE + '=' + encodeURIComponent(token),
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + maxAge
  ];
  if (isHttps(request)) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie(request) {
  return sessionCookie('', request, 0);
}

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  return 'scrypt$16384$8$1$' + salt + '$' + Buffer.from(key).toString('hex');
}

export async function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (N !== 16384 || r !== 8 || p !== 1) return false;
    const salt = parts[4];
    const expected = Buffer.from(parts[5], 'hex');
    const actual = await scrypt(String(password), salt, expected.length, { N, r, p });
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch (_) {
    return false;
  }
}

export function normalizeUsername(value) {
  return String(value == null ? '' : value).trim();
}

export function usernameKey(username) {
  return normalizeUsername(username).toLowerCase();
}

export function validUsername(username) {
  return /^[A-Za-z0-9_]{3,24}$/.test(username);
}

export function validPassword(password) {
  const s = String(password == null ? '' : password);
  return s.length >= 8 && s.length <= 128;
}

export async function userByName(username) {
  if (!validUsername(username)) return null;
  const index = await readJson('users/by-name/' + usernameKey(username) + '.json');
  if (!index || !index.id) return null;
  return readJson('users/' + index.id + '.json');
}

export async function userById(id) {
  if (typeof id !== 'string' || !/^usr_[a-z0-9]+$/i.test(id)) return null;
  return readJson('users/' + id + '.json');
}

export function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role,
    status: user.status,
    bio: user.bio || '',
    createdAt: user.createdAt,
    approvedAt: user.approvedAt || null,
    restrictedReason: user.status === 'restricted' ? (user.restrictedReason || '') : ''
  };
}

export function isDeveloper(user) {
  return !!user && user.role === 'developer' && user.status === 'active';
}

export async function ensureSeed(env) {
  const existingMeta = await readJson('meta/seed-v1.json');
  if (existingMeta && existingMeta.done) return;
  await withLock('meta/seed-v1', async () => {
    const again = await readJson('meta/seed-v1.json');
    if (again && again.done) return;
    const password = String((env && env.SEED_ADMIN_PASSWORD) || '');
    if (!validPassword(password)) {
      throw new HttpError(503, 'seed_not_configured', '社区尚未初始化：请在 EdgeOne 项目环境变量中设置 SEED_ADMIN_PASSWORD。');
    }
    let user = await userByName(SEED_USERNAME);
    if (!user) {
      const id = newId('usr');
      const created = nowIso();
      user = {
        id,
        username: SEED_USERNAME,
        usernameLower: usernameKey(SEED_USERNAME),
        displayName: SEED_USERNAME,
        passwordHash: await hashPassword(password),
        role: 'developer',
        status: 'active',
        bio: '',
        createdAt: created,
        approvedAt: created,
        approvedBy: 'system',
        lastLoginAt: null
      };
      await writeJson('users/' + id + '.json', user);
      await writeJson('users/by-name/' + user.usernameLower + '.json', { id });
    } else if (user.role !== 'developer' || user.status !== 'active') {
      user.role = 'developer';
      user.status = 'active';
      user.approvedAt = user.approvedAt || nowIso();
      user.approvedBy = user.approvedBy || 'system';
      await writeJson('users/' + user.id + '.json', user);
    }
    await writeJson('meta/seed-v1.json', { done: true, username: SEED_USERNAME, at: nowIso() });
  });
}

export async function createSession(user, request) {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = sha256(token);
  const created = Date.now();
  const record = {
    userId: user.id,
    createdAt: new Date(created).toISOString(),
    expiresAt: new Date(created + SESSION_DAYS * 86400 * 1000).toISOString(),
    ua: sha256(request.headers.get('user-agent') || '').slice(0, 16)
  };
  await writeJson('sessions/' + tokenHash + '.json', record);
  return { token, record };
}

export async function currentSession(request) {
  const token = parseCookies(request)[SESSION_COOKIE];
  if (!token) return null;
  const tokenHash = sha256(token);
  const session = await readJson('sessions/' + tokenHash + '.json');
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    await remove('sessions/' + tokenHash + '.json');
    return null;
  }
  const user = await userById(session.userId);
  if (!user || !['active', 'restricted'].includes(user.status)) return null;
  return { session, tokenHash, user };
}

export async function requireUser(request, opts = {}) {
  const current = await currentSession(request);
  if (!current) throw new HttpError(401, 'login_required', '请先登录。');
  if (opts.active && current.user.status !== 'active') {
    if (current.user.status === 'pending') {
      throw new HttpError(403, 'approval_pending', '账号正在等待开发者审核，通过后才能使用社区功能。');
    }
    if (current.user.status === 'restricted') {
      throw new HttpError(403, 'account_restricted', '账号已被限制，暂时不能进行社区操作。');
    }
    throw new HttpError(403, 'account_inactive', '账号当前不可用。');
  }
  if (opts.developer && !isDeveloper(current.user)) {
    throw new HttpError(403, 'developer_only', '只有开发者可以进行此操作。');
  }
  return current;
}

export function clientIpHash(request) {
  const raw = String(request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '').split(',')[0].trim();
  return raw ? sha256(raw).slice(0, 24) : '';
}

export async function audit(request, actor, action, targetType, targetId, detail) {
  const id = newId('aud');
  await writeJson('audit/' + id + '.json', {
    id,
    actorId: actor ? actor.id : null,
    actorName: actor ? actor.username : 'system',
    action,
    targetType,
    targetId: targetId || null,
    detail: detail || {},
    ipHash: clientIpHash(request),
    createdAt: nowIso()
  });
}
