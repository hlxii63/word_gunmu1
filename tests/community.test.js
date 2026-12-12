/* 社区 API 集成测试：使用内存 Blob，不依赖 EdgeOne 网络。 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const data = new Map();

globalThis.__WORDGUNMU_TEST_STORE__ = {
  async get(key) { return data.has(key) ? JSON.parse(JSON.stringify(data.get(key))) : null; },
  async setJSON(key, value) { data.set(key, JSON.parse(JSON.stringify(value))); },
  async delete(key) { data.delete(key); },
  async list({ prefix = '' } = {}) {
    const keys = [...data.keys()].filter(k => k.startsWith(prefix)).sort();
    return { blobs: keys.map(key => ({ key, etag: 'test' })), cursor: null };
  }
};

const ENV = { SEED_ADMIN_PASSWORD: 'test-password-123' };
const ORIGIN = 'https://word-gunmu.edgeone.run';
let cookie = '';

async function api(method, route, body) {
  const headers = { 'content-type': 'application/json', origin: ORIGIN };
  if (cookie) headers.cookie = cookie;
  if (method !== 'GET') headers['x-wg-request'] = '1';
  const request = new Request(ORIGIN + '/api/' + route, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const { onRequest } = await import(pathToFileURL(path.join(ROOT, 'cloud-functions/api/[[default]].js')).href);
  const response = await onRequest({ request, env: ENV });
  const text = await response.text();
  const setCookie = response.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  let json;
  try { json = JSON.parse(text); } catch (_) { json = text; }
  return { status: response.status, json };
}

async function main() {
  let res = await api('GET', 'health');
  assert.equal(res.status, 200);
  assert.equal(res.json.seeded, true);

  cookie = '';
  res = await api('POST', 'auth/register', { username: 'tester', password: 'password-123', displayName: '测试玩家' });
  assert.equal(res.status, 201);
  assert.equal(res.json.user.status, 'pending');
  const pendingId = res.json.user.id;

  cookie = '';
  res = await api('POST', 'auth/login', { username: 'hlxii63', password: ENV.SEED_ADMIN_PASSWORD });
  assert.equal(res.status, 200);
  assert.equal(res.json.user.role, 'developer');

  res = await api('GET', 'admin/users?status=pending');
  assert.ok(res.json.users.some(user => user.id === pendingId));

  res = await api('POST', 'admin/users/' + pendingId + '/approve', {});
  assert.equal(res.status, 200);
  assert.equal(res.json.user.status, 'active');

  const puzzle = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/demo-neighbor.puzzle.json'), 'utf8'));
  const answer = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/demo-neighbor.answer.json'), 'utf8'));
  // 新版等价条件写法也要能上传：表达式 ∈ 集合
  answer.checks.w1 = { expr: 'n', set: '{1}' };
  res = await api('POST', 'levels', { title: '社区测试关', description: '集成测试', puzzle, answer });
  assert.equal(res.status, 201);
  const levelId = res.json.levelId;

  res = await api('GET', 'levels/' + levelId);
  assert.equal(res.status, 200);
  assert.equal(res.json.level.puzzle.solutions, undefined);
  assert.equal(res.json.level.puzzle.checks, undefined);

  res = await api('GET', 'levels?sort=latest');
  assert.ok(res.json.items.some(level => level.id === levelId));

  cookie = '';
  res = await api('POST', 'auth/login', { username: 'tester', password: 'password-123' });
  assert.equal(res.status, 200);

  res = await api('POST', 'levels/' + levelId + '/start', {});
  assert.equal(res.status, 200);
  assert.equal(res.json.stats.players, 1);

  for (const [wordId, paths] of Object.entries(answer.solutions)) {
    for (const solution of paths) {
      res = await api('POST', 'levels/' + levelId + '/verify', { wordId, path: solution, elapsedMs: 12345 });
      assert.equal(res.status, 200);
    }
  }

  res = await api('GET', 'levels/' + levelId + '/stats');
  assert.equal(res.json.stats.completed, 1);
  assert.equal(res.json.stats.progressRate, 100);

  res = await api('GET', 'levels/' + levelId + '/answers');
  assert.equal(res.status, 403, '非作者不能读取标答');

  cookie = '';
  res = await api('POST', 'auth/login', { username: 'hlxii63', password: ENV.SEED_ADMIN_PASSWORD });
  assert.equal(res.status, 200);
  res = await api('GET', 'levels/' + levelId + '/answers');
  assert.equal(res.status, 200);
  assert.ok(res.json.solutions.w1);

  res = await api('GET', 'community');
  assert.equal(res.status, 200);
  assert.equal(res.json.overview.levels, 1);

  res = await api('DELETE', 'levels/' + levelId);
  assert.equal(res.status, 200);
  res = await api('GET', 'levels/' + levelId);
  assert.equal(res.status, 404);

  console.log('community API tests passed');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
