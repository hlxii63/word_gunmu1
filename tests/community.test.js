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

  delete globalThis.__WORDGUNMU_TEST_STORE__;
  const { openStore } = await import('../sqlite-store.mjs');
  const { useStore } = await import('../cloud-functions/_lib/store.js');
  const db = openStore(':memory:');
  useStore(db);
  assert.equal((await api('GET','health')).json.firstRegistration, true);
  const candidates = ['founder1','founder2'];
  const race = await Promise.all(candidates.map(username => api('POST','auth/register', {username, password: ENV.SEED_ADMIN_PASSWORD, reason: '竞选'})));
  assert.deepEqual(race.map(r => r.status).sort(), [201,202]);
  const founder = candidates[race.findIndex(r => r.status === 201)];
  assert.equal((await api('GET','health')).json.firstRegistration, false);
  const adminCookie = cookie;
  cookie = '';
  for (const route of ['community','levels','players','levels/lvl_abcdef/stats']) assert.equal((await api('GET', route)).status,401);
  const applicant = { username: 'tester', password: 'password-123' };
  assert.equal((await api('POST','auth/register',applicant)).status,400);
  res = await api('POST', 'auth/register', {...applicant, reason: '我要参加', role: 'developer'});
  assert.equal(res.status, 202);
  assert.equal(res.json.user, undefined);
  assert.equal(cookie,'');
  assert.equal((await api('POST','auth/login',applicant)).json.error.code,'approval_pending');
  assert.equal((await api('POST','auth/register',{...applicant,username:'TESTER',reason:'重复'})).status,409);
  assert.equal((await api('GET','admin/users')).status,401);
  cookie = adminCookie;
  res = await api('GET', 'admin/users?status=pending');
  const pending = res.json.users.find(u => u.username === 'tester');
  assert.equal(pending.registrationReason, '我要参加');
  assert.equal(pending.passwordHash, undefined);
  const other = res.json.users.find(u => u.username !== 'tester');
  assert.equal((await api('POST','admin/users/'+other.id+'/reject',{})).status,200);
  assert.equal((await api('POST','auth/login',{username:other.username,password:ENV.SEED_ADMIN_PASSWORD})).json.error.code,'account_rejected');
  res = await api('POST', 'admin/users/' + pending.id + '/approve', {});
  assert.equal(res.status, 200);
  assert.equal(res.json.user.status, 'active');
  assert.equal(res.json.user.role, 'player');
  assert.equal((await api('POST','admin/users/'+pending.id+'/role',{role:'developer'})).status,400);
  assert.equal((await api('GET','players/'+pending.id)).json.user.registrationReason, undefined);

  const puzzle = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/demo-neighbor.puzzle.json'), 'utf8'));
  const answer = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/demo-neighbor.answer.json'), 'utf8'));
  // 新版等价条件写法也要能上传：表达式 ∈ 集合
  answer.checks.w1 = { expr: 'n', set: '{1}' };
  res = await api('POST', 'levels', { title: '社区测试关', description: '集成测试', puzzle, answer });
  assert.equal(res.status, 201);
  const levelId = res.json.levelId;
  assert.equal((await api('GET','levels/'+levelId)).json.level.isOwner,true);
  assert.equal((await api('POST','levels/'+levelId+'/start',{})).json.stats.players,0);
  assert.equal((await api('POST','levels/'+levelId+'/verify',{ wordId:'w1',path:answer.solutions.w1[0] })).status,200);
  assert.equal((await api('GET','levels/'+levelId+'/stats')).json.stats.totalFound,0);

  res = await api('GET', 'levels/' + levelId);
  assert.equal(res.status, 200);
  assert.equal(res.json.level.puzzle.solutions, undefined);
  assert.equal(res.json.level.puzzle.checks, undefined);

  res = await api('GET', 'levels?sort=latest');
  assert.ok(res.json.items.some(level => level.id === levelId));

  cookie = '';
  for (const action of ['start','verify','check']) assert.equal((await api('POST','levels/'+levelId+'/'+action,{})).status,401);
  assert.equal((await api('DELETE','levels/'+levelId)).status,401);
  assert.equal((await api('GET','levels/'+levelId)).status,401);
  res = await api('POST', 'auth/login', { username: 'tester', password: 'password-123' });
  assert.equal(res.status, 200);

  assert.equal((await api('GET','admin/users')).status,403);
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
  const testerCookie = cookie;
  const adminPath = 'admin/levels/' + levelId + '/';
  assert.equal((await api('DELETE','levels/'+levelId)).status,403);
  assert.equal((await api('POST',adminPath+'bind',{userId:pending.id})).status,403);

  cookie = '';
  res = await api('POST', 'auth/login', { username: founder, password: ENV.SEED_ADMIN_PASSWORD });
  assert.equal(res.status, 200);
  res = await api('GET', 'levels/' + levelId + '/answers');
  assert.equal(res.status, 200);
  assert.ok(res.json.solutions.w1);

  res = await api('GET', 'community');
  assert.equal(res.status, 200);
  assert.equal(res.json.overview.levels, 1);

  const bind = id => api('POST',adminPath+'bind',{userId:id});
  assert.equal((await bind(pending.id)).status,409);
  const key = 'levels/'+levelId+'.json';
  const original = db.get(key);
  db.setJSON(key,{...original,authorId:null});
  assert.equal((await api('GET','admin/levels')).json.items[0].needsAuthor,true);
  assert.equal((await bind(other.id)).status,400);
  assert.equal((await bind(pending.id)).status,200);
  assert.equal((await bind(original.authorId)).status,409);
  assert.equal((await api('DELETE','levels/'+levelId)).status,403);
  assert.equal((await api('POST',adminPath+'delete',{})).status,403);
  db.setJSON('users/usr_former.json',{id:'usr_former',status:'deleted'});
  db.setJSON(key,{...original,authorId:'usr_former'});
  assert.equal((await bind(pending.id)).status,200);
  cookie = testerCookie;
  assert.equal((await api('GET','levels/'+levelId)).json.level.canDelete,true);
  assert.equal((await api('GET','levels/'+levelId+'/answers')).status,200);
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
