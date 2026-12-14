/* Gitee 社区后端测试：用内存里的假 fetch 模拟 Gitee contents 接口。 */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

/* ---------------- 假 localStorage ---------------- */
const storage = new Map();
globalThis.localStorage = {
  getItem: key => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key)
};

/* ---------------- 假 Gitee contents 接口 ---------------- */
const files = new Map();
let shaCounter = 0;
let conflictOnce = false;

function nextSha() { shaCounter += 1; return 'sha' + shaCounter; }

function b64(text) {
  return Buffer.from(String(text), 'utf8').toString('base64');
}

function json(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body)
  };
}

globalThis.fetch = async (url, options) => {
  const opts = options || {};
  const u = new URL(url);
  const method = (opts.method || 'GET').toUpperCase();
  assert.equal(u.host, 'gitee.com');
  assert.ok(u.searchParams.get('access_token'), '每次请求都要带令牌');
  const key = decodeURIComponent(u.pathname.replace('/api/v5/repos/hlxii63/word_gunmu/contents/', ''));
  assert.equal(key, 'community/db.json');

  if (method === 'GET') {
    const entry = files.get(key);
    if (!entry) return json(404, { message: 'Not Found' });
    return json(200, { sha: entry.sha, content: b64(entry.content), type: 'file' });
  }
  if (method === 'POST' || method === 'PUT') {
    const body = JSON.parse(opts.body);
    const entry = files.get(key);
    const given = body.sha;
    if (conflictOnce) {
      conflictOnce = false;
      return json(409, { message: 'sha 不匹配' });
    }
    if (method === 'POST' && entry) return json(400, { message: '文件已存在' });
    if (method === 'PUT' && entry && given !== entry.sha) return json(409, { message: 'sha 不匹配' });
    if (method === 'PUT' && !entry) return json(400, { message: 'sha is empty' });
    const sha = nextSha();
    files.set(key, { content: Buffer.from(body.content, 'base64').toString('utf8'), sha });
    return json(201, { content: { sha } });
  }
  throw new Error('未预期的请求：' + method + ' ' + url);
};

/* ---------------- 加载被测代码 ---------------- */
globalThis.WGCOMMUNITY = {
  mode: 'gitee',
  owner: 'hlxii63',
  ownerName: '贺泺羲',
  repo: 'word_gunmu',
  branch: 'community',
  dbPath: 'community/db.json',
  token: 'test-token'
};

const C = require(path.join(ROOT, 'js/core.js'));
require(path.join(ROOT, 'js/api-gitee.js'));
const API = globalThis.WGAPI;

async function main() {
  assert.equal(API.backend, 'gitee');

  const me = await API.me(true);
  assert.match(me.id, /^player/);
  assert.equal(me.status, 'active');

  const empty = await API.listLevels({});
  assert.equal(empty.total, 0);

  /* 投稿一道示例关卡 */
  const puzzle = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/demo-neighbor.puzzle.json'), 'utf8'));
  const answer = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/demo-neighbor.answer.json'), 'utf8'));
  const uploaded = await API.uploadLevel({ title: '邻格测试', description: '测试用', puzzle, answer });
  assert.match(uploaded.levelId, /^lvl/);

  const list = await API.listLevels({ sort: 'latest' });
  assert.equal(list.total, 1);
  const card = list.items[0];
  assert.equal(card.title, '邻格测试');
  assert.equal(card.author.id, me.id);
  assert.equal(card.canViewAnswers, true);
  assert.ok(card.categories.length > 0);

  const detail = await API.getLevel(uploaded.levelId);
  assert.equal(detail.level.id, uploaded.levelId);
  assert.equal(detail.myProgress, null);

  const started = await API.startLevel(uploaded.levelId);
  assert.equal(started.progress.completed, false);
  assert.equal(started.stats.players, 0);

  /* 用标答里的第一条线验证进度 */
  const solutions = answer.solutions;
  const firstWordId = Object.keys(solutions)[0];
  assert.ok(firstWordId, '标答里要有单词');
  const firstPath = solutions[firstWordId][0];
  const verified = await API.verifyPath(uploaded.levelId, firstWordId, firstPath, 4200);
  assert.equal(verified.progress.found[firstWordId].length, 1);
  assert.equal(verified.stats.totalFound, 0);

  await assert.rejects(
    () => API.verifyPath(uploaded.levelId, firstWordId, firstPath, 4200),
    err => err.code === 'duplicate_path'
  );
  await assert.rejects(
    () => API.verifyPath(uploaded.levelId, firstWordId, [[0, 0]], 4200),
    err => err.code === 'invalid_path'
  );

  /* 标答可以读回 */
  const answers = await API.getAnswers(uploaded.levelId);
  assert.deepEqual(Object.keys(answers.solutions).sort(), Object.keys(solutions).sort());

  storage.clear();
  await API.me(true);
  const alice = API.setNickname('甲');
  await API.startLevel(uploaded.levelId);
  conflictOnce = true;
  const one = await API.verifyPath(uploaded.levelId, firstWordId, firstPath, 100);
  assert.equal(one.stats.totalFound, 1);
  storage.clear();
  await API.me(true);
  API.setNickname('乙');
  const two = await API.startLevel(uploaded.levelId);
  assert.equal(two.stats.progressRate, one.stats.progressRate);
  const again = await API.verifyPath(uploaded.levelId, firstWordId, firstPath, 100);
  assert.equal(again.stats.totalFound, 1);
  assert.equal(again.stats.contributors[0].id, alice.id);
  const second = Object.keys(solutions)[1];
  const next = await API.verifyPath(uploaded.levelId, second, solutions[second][0], 200);
  assert.equal(next.stats.totalFound, 2);
  assert.deepEqual(next.stats.contributors.map(c => c.count), [1,1]);
  assert.equal(next.stats.words.find(w => w.id === second).solver.displayName, '乙');
  API.resetCache();
  assert.equal((await API.getStats(uploaded.levelId)).stats.totalFound, 2);

  /* 写冲突时自动重试 */
  conflictOnce = true;
  await API.deleteLevel(uploaded.levelId);
  const after = await API.listLevels({});
  assert.equal(after.total, 0);

  /* 损坏的答案会被挡下 */
  await assert.rejects(
    () => API.uploadLevel({ title: '坏答案', puzzle, answer: { solutions: {}, checks: {} } }),
    err => err.code === 'answer_invalid' && /有效标答/.test(err.message + JSON.stringify(err.details))
  );

  console.log('gitee community ok');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
