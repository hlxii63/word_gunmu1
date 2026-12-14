import C from '../_lib/core.cjs';
import {
  HttpError, fail, json, readBody, assertSameOrigin, assertWriteHeader,
  ensureSeed, currentSession, requireUser, publicUser, createSession, sessionCookie,
  clearSessionCookie, hashPassword, verifyPassword, validUsername, validPassword,
  usernameKey, userByName, userById,
  audit, nowIso, newId, isDeveloper, clientIpHash
} from '../_lib/util.js';
import { dataStore, readJson, writeJson, remove, withLock } from '../_lib/store.js';
import {
  loadLevel, loadStats, publicLevel, publicStats, publicProgress,
  recordStart, verifyPath, touchProgress, getLevelAnswer, createLevel,
  bindAuthor, needsAuthor, deleteLevel, setLevelStatus, listLevels, listUsers, listAudit,
  playerProfile, progressKey, userStatsKey, communityOverview
} from '../_lib/service.js';

const buckets = new Map();

function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const entry = buckets.get(key);
  if (!entry || entry.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return;
  }
  entry.count++;
  if (entry.count > max) {
    throw new HttpError(429, 'rate_limited', '操作太频繁，请稍后再试。');
  }
}

function clientKey(request) {
  return clientIpHash(request) || 'local';
}

async function route(ctx) {
  const { request } = ctx;
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/?/, '').replace(/\/+$/, '');
  const parts = path ? path.split('/') : [];
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }

  if (parts[0] === 'health' && method === 'GET') {
    const seed = await readJson('meta/seed-v1.json');
    return json({ ok: true, service: 'word-gunmu', version: 3, seeded: !!seed, firstRegistration: !seed && !!dataStore().registerUser, now: nowIso() });
  }

  if (parts[0] === 'auth') {
    return authRoute(ctx, parts.slice(1), method);
  }

  const current = await requireUser(request, { active: true });
  if (parts[0] === 'community' && parts.length === 1 && method === 'GET') {
    return json({ ok: true, overview: await communityOverview() });
  }

  if (parts[0] === 'levels') {
    return levelRoute(ctx, parts.slice(1), method, current.user);
  }

  if (parts[0] === 'players') {
    return playerRoute(ctx, parts.slice(1), method);
  }

  if (parts[0] === 'admin') {
    return adminRoute(ctx, parts.slice(1), method);
  }

  throw new HttpError(404, 'not_found', '接口不存在。');
}

async function authRoute(ctx, parts, method) {
  const { request, env } = ctx;
  const action = parts[0] || '';

  if (action === 'me' && method === 'GET') {
    const current = await currentSession(request);
    if (!current) return json({ ok: true, user: null });
    return json({ ok: true, user: publicUser(current.user) });
  }

  if (action === 'register' && method === 'POST') {
    assertSameOrigin(request);
    assertWriteHeader(request);
    rateLimit('register:' + clientKey(request), 8, 60 * 60 * 1000);
    const body = await readBody(request);
    const username = String(body.username == null ? '' : body.username).trim();
    const password = String(body.password == null ? '' : body.password);
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!validUsername(username)) throw new HttpError(400, 'invalid_username', '用户名需为 3–24 位字母、数字或下划线。');
    if (!validPassword(password)) throw new HttpError(400, 'invalid_password', '密码需为 8–128 位。');
    if (reason.length > 500) throw new HttpError(400, 'invalid_reason', '注册理由最多 500 字。');
    const user = {
      id: newId('usr'), username, usernameLower: usernameKey(username), displayName: username,
      passwordHash: await hashPassword(password), registrationReason: reason,
      role: 'player', status: 'pending', bio: '', createdAt: nowIso(), approvedAt: null, approvedBy: null
    };
    // SQLite 在同一个写事务内决定首号、校验重名并保存账号。旧 Blob 部署保留原开发者。
    const store = dataStore();
    if (store.registerUser) store.registerUser(user);
    else await withLock('register:' + user.usernameLower, async () => {
      if (!reason) throw new HttpError(400, 'missing_reason', '请填写注册理由。');
      if (await userByName(username)) throw new HttpError(409, 'username_taken', '这个用户名已被使用。');
      await writeJson('users/' + user.id + '.json', user);
      await writeJson('users/by-name/' + user.usernameLower + '.json', { id: user.id });
    });
    await audit(request, user, 'user.register', 'user', user.id, { username });
    if (user.status === 'pending') return json({ ok: true, pending: true,
      message: '申请已提交。请在开发者审核通过后用此账号登录。' }, 202);
    const { token } = await createSession(user, request);
    return json({ ok: true, user: publicUser(user), pending: false,
      message: '已创建唯一开发者账号。' }, 201, { 'Set-Cookie': sessionCookie(token, request) });
  }

  if (action === 'login' && method === 'POST') {
    assertSameOrigin(request);
    assertWriteHeader(request);
    const body = await readBody(request);
    const username = String(body.username == null ? '' : body.username).trim();
    const password = String(body.password == null ? '' : body.password);
    if (!username || !password) throw new HttpError(400, 'missing_credentials', '请输入用户名和密码。');
    rateLimit('login:' + clientKey(request) + ':' + usernameKey(username), 12, 10 * 60 * 1000);
    const user = await userByName(username);
    const ok = !!user && await verifyPassword(password, user.passwordHash);
    if (!ok) throw new HttpError(401, 'bad_credentials', '用户名或密码不正确。');
    if (user.status === 'pending') throw new HttpError(403, 'approval_pending', '注册申请正在等待开发者审核。');
    if (user.status === 'rejected') throw new HttpError(403, 'account_rejected', '这个账号的申请未通过。');
    if (user.status !== 'active') throw new HttpError(403, 'account_inactive', '此账号已停用。');
    const { token } = await createSession(user, request);
    await audit(request, user, 'user.login', 'user', user.id, {});
    return json({ ok: true, user: publicUser(user) }, 200, { 'Set-Cookie': sessionCookie(token, request) });
  }

  if (action === 'logout' && method === 'POST') {
    assertSameOrigin(request);
    assertWriteHeader(request);
    const current = await currentSession(request);
    if (current) {
      await remove('sessions/' + current.tokenHash + '.json');
      await audit(request, current.user, 'user.logout', 'user', current.user.id, {});
    }
    return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie(request) });
  }

  throw new HttpError(404, 'not_found', '接口不存在。');
}

async function levelRoute(ctx, parts, method, viewer) {
  const { request } = ctx;

  if (parts.length === 0) {
    if (method === 'GET') {
      const q = new URL(request.url).searchParams;
      const result = await listLevels({
        viewer,
        q: q.get('q') || '',
        sort: q.get('sort') || 'latest',
        page: q.get('page') || 1,
        limit: q.get('limit') || 12,
        mine: q.get('mine') === '1',
        author: q.get('author') || '',
        includeAll: q.get('all') === '1'
      });
      return json({ ok: true, ...result });
    }
    if (method === 'POST') {
      const current = await requireUser(request, { active: true });
      assertSameOrigin(request);
      assertWriteHeader(request);
      rateLimit('upload:' + current.user.id, 12, 60 * 60 * 1000);
      const body = await readBody(request);
      const level = await createLevel(current.user, body, request);
      return json({ ok: true, levelId: level.id, title: level.title }, 201);
    }
    throw new HttpError(405, 'method_not_allowed', '不支持的请求方法。');
  }

  const id = parts[0];
  const sub = parts[1] || '';
  if (!/^lvl_[A-Za-z0-9]{6,40}$/.test(id)) {
    throw new HttpError(404, 'level_not_found', '关卡不存在。');
  }
  const level = await loadLevel(id);

  if (sub === '' && method === 'GET') {
    if (!level) throw new HttpError(404, 'level_not_found', '关卡不存在。');
    if (level.status !== 'published' && !canViewUnpublished(viewer, level)) {
      throw new HttpError(404, 'level_not_found', '关卡不存在。');
    }
    const stats = await loadStats(id);
    let myProgress = null;
    if (viewer) {
      myProgress = publicProgress(await readJson(progressKey(id, viewer.id)) || null);
    }
    const data = publicLevel(level, stats, viewer);
    return json({ ok: true, level: data, myProgress });
  }

  if (sub === 'answers' && method === 'GET') {
    if (!level) throw new HttpError(404, 'level_not_found', '关卡不存在。');
    const current = await requireUser(request);
    const answer = await getLevelAnswer(level, current.user, request);
    return json({
      ok: true,
      puzzleId: answer.puzzleId,
      solutions: answer.solutions || {},
      checks: answer.checks || {}
    });
  }

  if (sub === 'stats' && method === 'GET') {
    if (!level) throw new HttpError(404, 'level_not_found', '关卡不存在。');
    assertPlayable(level, viewer);
    return json({ ok: true, stats: publicStats(level, await loadStats(id)) });
  }

  if (sub === 'start' && method === 'POST') {
    if (!level) throw new HttpError(404, 'level_not_found', '关卡不存在。');
    assertPlayable(level, viewer);
    const current = await requireUser(request, { active: true });
    assertSameOrigin(request);
    assertWriteHeader(request);
    const progress = await recordStart(level, current.user.id);
    return json({ ok: true, progress: publicProgress(progress), stats: publicStats(level, await loadStats(id)) });
  }

  if (sub === 'progress') {
    if (!level) throw new HttpError(404, 'level_not_found', '关卡不存在。');
    assertPlayable(level, viewer);
    const current = await requireUser(request);
    if (method === 'GET') {
      const progress = await readJson(progressKey(id, current.user.id));
      return json({ ok: true, progress: publicProgress(progress), stats: publicStats(level, await loadStats(id)) });
    }
    if (method === 'POST') {
      if (current.user.status !== 'active') {
        throw new HttpError(403, 'approval_pending', '通过审核后才能保存进度。');
      }
      assertSameOrigin(request);
      assertWriteHeader(request);
      const body = await readBody(request);
      const progress = await touchProgress(level, current.user.id, body.elapsedMs);
      return json({ ok: true, progress: publicProgress(progress) });
    }
    throw new HttpError(405, 'method_not_allowed', '不支持的请求方法。');
  }

  if (sub === 'check' && method === 'POST') {
    if (!level) throw new HttpError(404, 'level_not_found', '关卡不存在。');
    assertPlayable(level, viewer);
    assertSameOrigin(request);
    assertWriteHeader(request);
    rateLimit('check:' + clientKey(request), 120, 60 * 1000);
    const body = await readBody(request);
    const word = (level.puzzle.words || []).find(item => item.id === body.wordId);
    if (!word) throw new HttpError(404, 'word_not_found', '这个单词不存在。');
    const path = validatePathForLevel(level, word, body.path);
    return json({ ok: true, path, pathKey: C.pathKey(path) });
  }

  if (sub === 'verify' && method === 'POST') {
    if (!level) throw new HttpError(404, 'level_not_found', '关卡不存在。');
    assertPlayable(level, viewer);
    const current = await requireUser(request, { active: true });
    assertSameOrigin(request);
    assertWriteHeader(request);
    rateLimit('verify:' + current.user.id, 300, 60 * 1000);
    const body = await readBody(request);
    const result = await verifyPath(level, current.user.id, body.wordId, body.path, body.elapsedMs, current.user.displayName || current.user.username);
    return json({ ok: true, ...result });
  }

  if (sub === '' && method === 'DELETE') {
    if (!level) throw new HttpError(404, 'level_not_found', '关卡不存在。');
    const current = await requireUser(request, { active: true });
    assertSameOrigin(request);
    assertWriteHeader(request);
    if (level.authorId !== current.user.id) {
      throw new HttpError(403, 'not_owner', '只能删除自己的关卡。');
    }
    await deleteLevel(level, current.user, request);
    return json({ ok: true });
  }

  throw new HttpError(404, 'not_found', '接口不存在。');
}

function canViewUnpublished(user, level) {
  return !!user && (isDeveloper(user) || user.id === level.authorId);
}

function assertPlayable(level, viewer) {
  if (level.status !== 'published' && !canViewUnpublished(viewer, level)) {
    throw new HttpError(404, 'level_not_found', '关卡不存在。');
  }
}

function validatePathForLevel(level, word, path) {
  if (!Array.isArray(path)) throw new HttpError(400, 'invalid_path', '连线格式不正确。');
  const clean = path.map(point => {
    if (!Array.isArray(point) || point.length !== 2) {
      throw new HttpError(400, 'invalid_path', '连线坐标格式不正确。');
    }
    const x = Number(point[0]);
    const y = Number(point[1]);
    if (!Number.isInteger(x) || !Number.isInteger(y)) throw new HttpError(400, 'invalid_path', '连线坐标必须是整数。');
    return [x, y];
  });
  const res = C.validatePath({
    letters: level.puzzle.letters,
    W: level.puzzle.width,
    H: level.puzzle.height,
    condition: C.wordCondition(level.puzzle, word),
    wrap: C.wordWrap(level.puzzle, word),
    word: word.text,
    path: clean
  });
  if (!res.ok) throw new HttpError(422, 'path_rejected', (res.errors[0] && res.errors[0].message) || '这条连线不符合条件。');
  return clean;
}

async function playerRoute(ctx, parts, method) {
  const { request } = ctx;
  if (method !== 'GET') throw new HttpError(405, 'method_not_allowed', '不支持的请求方法。');
  if (parts.length === 0) {
    const q = new URL(request.url).searchParams;
    const rows = (await listUsers({ status: 'active', q: q.get('q') || '' })).slice(0, 50);
    return json({ ok: true, players: rows.map(publicUser) });
  }
  const user = await userById(parts[0]);
  if (!user || (user.status !== 'active' && user.status !== 'restricted')) {
    throw new HttpError(404, 'player_not_found', '玩家不存在。');
  }
  return json({ ok: true, ...(await playerProfile(user)) });
}

async function adminRoute(ctx, parts, method) {
  const { request } = ctx;
  const current = await requireUser(request, { developer: true });
  if (parts[0] === 'users') {
    if (parts.length === 1 && method === 'GET') {
      const q = new URL(request.url).searchParams;
      const rows = await listUsers({ status: q.get('status') || '', q: q.get('q') || '' });
      return json({ ok: true, users: rows.map(user => ({ ...publicUser(user), registrationReason: user.status === 'pending' ? user.registrationReason || '' : '' })) });
    }
    const targetId = parts[1];
    const action = parts[2];
    if (!targetId || !action) throw new HttpError(404, 'not_found', '接口不存在。');
    return withLock('review:' + targetId, async () => {
      const target = await userById(targetId);
      if (!target) throw new HttpError(404, 'user_not_found', '用户不存在。');
      if (target.role === 'developer' || action === 'role') {
        throw new HttpError(400, 'self_action', '不能对自己执行这个操作。');
      }
      assertSameOrigin(request);
      assertWriteHeader(request);
      if (method !== 'POST') throw new HttpError(405, 'method_not_allowed', '不支持的请求方法。');
      const body = await readBody(request);
      const allowed = { approve: ['pending', 'rejected'], reject: ['pending'], restrict: ['active'], unrestrict: ['restricted'] };
      if (!Object.hasOwn(allowed, action) || !allowed[action].includes(target.status)) {
        throw new HttpError(409, 'invalid_transition', '账号状态已变化，请刷新。');
      }
      if (action === 'approve') {
        target.status = 'active';
        target.approvedAt = nowIso();
        target.approvedBy = current.user.username;
        target.restrictedReason = '';
        await writeJson('users/' + target.id + '.json', target);
        await audit(request, current.user, 'user.approve', 'user', target.id, { username: target.username });
        return json({ ok: true, user: publicUser(target) });
      }
      if (action === 'reject') {
        target.status = 'rejected';
        target.restrictedReason = String(body.reason || '').slice(0, 200);
        await writeJson('users/' + target.id + '.json', target);
        await audit(request, current.user, 'user.reject', 'user', target.id, { username: target.username });
        return json({ ok: true, user: publicUser(target) });
      }
      if (action === 'restrict') {
        target.status = 'restricted';
        target.restrictedReason = String(body.reason || '').slice(0, 200);
        await writeJson('users/' + target.id + '.json', target);
        await audit(request, current.user, 'user.restrict', 'user', target.id, { username: target.username, reason: target.restrictedReason });
        return json({ ok: true, user: publicUser(target) });
      }
      if (action === 'unrestrict') {
        target.status = 'active';
        target.restrictedReason = '';
        await writeJson('users/' + target.id + '.json', target);
        await audit(request, current.user, 'user.unrestrict', 'user', target.id, { username: target.username });
        return json({ ok: true, user: publicUser(target) });
      }
    });
  }

  if (parts[0] === 'levels') {
    if (parts.length === 1 && method === 'GET') {
      const result = await listLevels({ viewer: current.user, includeAll: true, adminList: true });
      await Promise.all(result.items.map(async row => {
        row.needsAuthor = await needsAuthor({ authorId: row.author.id });
      }));
      return json({ ok: true, ...result });
    }
    const id = parts[1];
    const action = parts[2];
    if (!id || !action) throw new HttpError(404, 'not_found', '接口不存在。');
    if (!/^lvl_[A-Za-z0-9]{6,40}$/.test(id)) throw new HttpError(404, 'not_found', '找不到关卡。');
    return withLock('admin-level:' + id, async () => {
      const level = await loadLevel(id);
      if (!level) throw new HttpError(404, 'level_not_found', '关卡不存在。');
      assertSameOrigin(request);
      assertWriteHeader(request);
      if (method !== 'POST') throw new HttpError(405, 'method_not_allowed', '不支持的请求方法。');
      if (action === 'bind') {
        const body = await readBody(request);
        await bindAuthor(level, current.user, body.userId, request);
        return json({ ok: true });
      }
      if (action === 'hide') {
        await setLevelStatus(level, 'hidden', current.user, request);
        return json({ ok: true });
      }
      if (action === 'publish') {
        await setLevelStatus(level, 'published', current.user, request);
        return json({ ok: true });
      }
      if (action === 'delete') {
        await deleteLevel(level, current.user, request);
        return json({ ok: true });
      }
      throw new HttpError(404, 'not_found', '接口不存在。');
    });
  }

  if (parts[0] === 'audit' && method === 'GET') {
    return json({ ok: true, logs: await listAudit(100) });
  }

  if (parts[0] === 'overview' && method === 'GET') {
    const users = await listUsers({});
    const levels = await listLevels({ viewer: current.user, includeAll: true, page: 1, limit: 100 });
    return json({
      ok: true,
      pendingUsers: users.filter(user => user.status === 'pending').length,
      users: users.filter(user => ['active', 'restricted'].includes(user.status)).length,
      levels: levels.total,
      completions: levels.items.reduce((n, level) => n + level.stats.completed, 0)
    });
  }

  throw new HttpError(404, 'not_found', '接口不存在。');
}

export async function onRequest(ctx) {
  try {
    if (!dataStore().registerUser) await ensureSeed(ctx.env);
    return await route(ctx);
  } catch (err) {
    if (err instanceof HttpError) {
      return fail(err.status, err.code, err.message, err.details);
    }
    console.error('[word-gunmu api]', err && err.stack ? err.stack : err);
    return fail(500, 'internal_error', '服务器暂时出错了，请稍后再试。');
  }
}
