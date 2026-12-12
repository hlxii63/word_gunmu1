/* 字格 · 社区后端（Gitee 仓库版）
 *
 * 纯静态托管（GitHub Pages）也能有社区：题库和统计直接存成 Gitee 仓库里的一个
 * JSON 文件，浏览器通过 Gitee 开放接口读写。接口名字和 ../api.js 完全一致，
 * 页面代码不用改。
 */
(function (root) {
  'use strict';

  const C = root.WGCore;
  const cfg = root.WGCOMMUNITY;
  if (!cfg || cfg.mode !== 'gitee') return;
  if (!C) {
    console.warn('[gitee] 需要先加载 js/core.js');
    return;
  }

  const API_BASE = 'https://gitee.com/api/v5';
  const OWNER = cfg.owner;
  const REPO = cfg.repo;
  const BRANCH = cfg.branch || 'community';
  const DB_PATH = cfg.dbPath || 'community/db.json';
  const CACHE_MS = 15000;
  const MAX_WORDS = 120;

  class ApiError extends Error {
    constructor(message, options) {
      super(message);
      this.name = 'ApiError';
      this.status = (options && options.status) || 0;
      this.code = (options && options.code) || 'request_failed';
      this.details = options && options.details;
    }
  }

  /* ---------------- 令牌 & 身份 ---------------- */

  function storedToken() {
    try {
      const value = localStorage.getItem('wg.gitee.token');
      if (value) return value;
    } catch (_) { /* 隐私模式下没有 localStorage */ }
    return cfg.token || '';
  }

  function token() {
    return storedToken();
  }

  function setToken(value) {
    try {
      if (value) localStorage.setItem('wg.gitee.token', String(value));
      else localStorage.removeItem('wg.gitee.token');
    } catch (_) { /* 忽略 */ }
    dbCache = null;
    meLoaded = false;
    cachedMe = null;
  }

  function ownerUser() {
    return {
      id: 'owner',
      username: OWNER,
      displayName: cfg.ownerName || OWNER,
      status: 'active',
      role: 'user',
      createdAt: null,
      shared: true
    };
  }

  let cachedMe = null;
  let meLoaded = false;

  /* ---------------- 基础请求 ---------------- */

  function joinQuery(params) {
    const q = new URLSearchParams();
    Object.keys(params || {}).forEach(key => {
      const value = params[key];
      if (value !== undefined && value !== null && value !== '') q.set(key, String(value));
    });
    return q.toString();
  }

  async function request(method, path, options) {
    const opts = options || {};
    const query = Object.assign({}, opts.query);
    const t = opts.auth === false ? '' : token();
    if (t) query.access_token = t;
    const qs = joinQuery(query);
    const url = API_BASE + '/' + path.replace(/^\/+/, '') + (qs ? '?' + qs : '');
    const headers = { 'Accept': 'application/json' };
    let body;
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      body = JSON.stringify(opts.body);
    }
    let response;
    try {
      response = await fetch(url, { method, headers, body, cache: 'no-store' });
    } catch (_) {
      throw new ApiError('连接不到 Gitee，请检查网络后重试。', { code: 'network_error' });
    }
    let data = null;
    const text = await response.text().catch(() => '');
    try {
      data = text ? JSON.parse(text) : null;
    } catch (_) {
      data = null;
    }
    if (!response.ok) {
      if (response.status === 404 && opts.allow404) return null;
      const message = (data && (data.message || data.error)) || ('Gitee 返回 ' + response.status);
      const code = response.status === 401 ? 'bad_token'
        : response.status === 403 ? 'forbidden'
        : response.status === 404 ? 'not_found'
        : response.status === 409 || response.status === 422 ? 'conflict'
        : 'request_failed';
      throw new ApiError(code === 'bad_token' ? 'Gitee 令牌无效或已过期。' : message, {
        status: response.status,
        code
      });
    }
    return data;
  }

  /* ---------------- 文件编解码 ---------------- */

  function b64encode(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(binary);
  }

  function b64decode(text) {
    const clean = String(text || '').replace(/\s+/g, '');
    if (!clean) return '';
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  /* ---------------- 题库快照 ---------------- */

  let dbCache = null;

  function emptyDB() {
    return { version: 1, updatedAt: C.nowIso(), levels: {} };
  }

  async function fetchSnapshot() {
    const file = await request('GET', 'repos/' + OWNER + '/' + REPO + '/contents/' + encodePath(DB_PATH), {
      query: { ref: BRANCH },
      allow404: true
    });
    if (!file || !file.content) return { data: emptyDB(), sha: null };
    let data;
    try {
      data = JSON.parse(b64decode(file.content));
    } catch (_) {
      throw new ApiError('社区数据文件损坏了。', { code: 'bad_db' });
    }
    if (!data || typeof data !== 'object') data = emptyDB();
    if (!data.levels || typeof data.levels !== 'object') data.levels = {};
    return { data, sha: file.sha || null };
  }

  function encodePath(path) {
    return String(path).split('/').map(encodeURIComponent).join('/');
  }

  async function loadDB(force) {
    if (!force && dbCache && Date.now() - dbCache.at < CACHE_MS) return dbCache.data;
    const snapshot = await fetchSnapshot();
    dbCache = { data: snapshot.data, sha: snapshot.sha, at: Date.now() };
    return dbCache.data;
  }

  async function writeSnapshot(data, sha) {
    data.updatedAt = C.nowIso();
    const body = {
      content: b64encode(JSON.stringify(data)),
      message: '字格社区：' + C.nowIso(),
      branch: BRANCH
    };
    // Gitee 新建文件用 POST，覆盖已有文件用 PUT + sha。
    if (sha) body.sha = sha;
    const file = await request(sha ? 'PUT' : 'POST', 'repos/' + OWNER + '/' + REPO + '/contents/' + encodePath(DB_PATH), { body });
    return { sha: (file && file.content && file.content.sha) || null };
  }

  let chain = Promise.resolve();

  function isConflict(err) {
    return !!err && (err.status === 409 || err.status === 422 || err.code === 'conflict');
  }

  function mutate(fn) {
    const run = chain.then(async () => {
      let lastError = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const snapshot = await fetchSnapshot();
        const draft = JSON.parse(JSON.stringify(snapshot.data));
        const result = await fn(draft);
        try {
          const saved = await writeSnapshot(draft, snapshot.sha);
          dbCache = { data: draft, sha: saved.sha, at: Date.now() };
          return result === undefined ? draft : result;
        } catch (err) {
          lastError = err;
          if (!isConflict(err)) throw err;
          await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
        }
      }
      throw lastError || new ApiError('社区写入冲突，请稍后重试。', { code: 'conflict' });
    });
    chain = run.catch(() => {});
    return run;
  }

  /* ---------------- 关卡公共视图 ---------------- */

  function emptyStats() {
    return {
      players: 0,
      completed: 0,
      totalFound: 0,
      totalElapsedMs: 0,
      wordFound: {},
      firstCompletedAt: null,
      lastCompletedAt: null,
      updatedAt: C.nowIso()
    };
  }

  function requiredCount(puzzle) {
    return (puzzle.words || []).reduce((n, word) => n + Math.max(1, Number(word.repeat) || 1), 0);
  }

  function publicStats(level, stats) {
    const raw = stats || emptyStats();
    const players = Math.max(0, Number(raw.players) || 0);
    const completed = Math.min(players, Math.max(0, Number(raw.completed) || 0));
    const required = Math.max(1, Number(level.requiredCount) || requiredCount(level.puzzle));
    const totalFound = Math.max(0, Number(raw.totalFound) || 0);
    const wordFound = raw.wordFound && typeof raw.wordFound === 'object' ? raw.wordFound : {};
    const words = (level.puzzle.words || []).map(word => {
      const found = Math.max(0, Number(wordFound[word.id]) || 0);
      const slots = players * Math.max(1, Number(word.repeat) || 1);
      return {
        id: word.id,
        text: word.text,
        repeat: Math.max(1, Number(word.repeat) || 1),
        found,
        rate: slots ? Math.round((found / slots) * 100) : 0
      };
    });
    const categories = C.categoriesInOrder(level.puzzle).map(name => {
      const list = (level.puzzle.words || []).filter(word => C.categoryName(word) === name);
      const slots = players * list.reduce((n, word) => n + Math.max(1, Number(word.repeat) || 1), 0);
      const found = list.reduce((n, word) => n + Math.max(0, Number(wordFound[word.id]) || 0), 0);
      return { name, words: list.length, found, slots, rate: slots ? Math.round((found / slots) * 100) : 0 };
    });
    const first = raw.firstCompletedAt || null;
    const start = level.publishedAt ? new Date(level.publishedAt).getTime() : Date.now();
    const survivalEnd = first ? new Date(first).getTime() : Date.now();
    return {
      players,
      completed,
      completionRate: players ? Math.round((completed / players) * 100) : 0,
      progressRate: players && required ? Math.round((totalFound / (players * required)) * 100) : 0,
      totalFound,
      avgSeconds: completed ? Math.round((Number(raw.totalElapsedMs) || 0) / completed / 1000) : 0,
      firstCompletedAt: first,
      lastCompletedAt: raw.lastCompletedAt || null,
      survivalSeconds: Math.max(0, Math.round((survivalEnd - start) / 1000)),
      required,
      words,
      categories
    };
  }

  function authorOf(level) {
    return {
      id: level.authorId,
      username: level.authorUsername,
      displayName: level.authorName || level.authorUsername
    };
  }

  function prefixCategories(puzzle) {
    return C.categoriesInOrder(puzzle).map(name => {
      const list = (puzzle.words || []).filter(word => C.categoryName(word) === name);
      return {
        name,
        words: list.length,
        required: list.reduce((n, word) => n + Math.max(1, Number(word.repeat) || 1), 0)
      };
    });
  }

  function publicLevel(level, viewer) {
    const stats = publicStats(level, level.stats);
    return {
      id: level.id,
      title: level.title,
      description: level.description || '',
      author: authorOf(level),
      puzzle: level.puzzle,
      difficulty: level.puzzle.difficulty,
      width: level.puzzle.width,
      height: level.puzzle.height,
      wrap: C.puzzleHasWrap(level.puzzle),
      categories: prefixCategories(level.puzzle),
      wordCount: level.wordCount,
      requiredCount: level.requiredCount,
      status: level.status,
      createdAt: level.createdAt,
      publishedAt: level.publishedAt,
      updatedAt: level.updatedAt,
      stats,
      isOwner: !!viewer && viewer.id === level.authorId,
      canDelete: !!viewer,
      canViewAnswers: !!viewer,
      canManage: false
    };
  }

  function publicProgress(progress) {
    if (!progress) return null;
    return {
      found: progress.found || {},
      elapsedMs: Math.max(0, Number(progress.elapsedMs) || 0),
      completed: !!progress.completed,
      startedAt: progress.startedAt || null,
      completedAt: progress.completedAt || null,
      updatedAt: progress.updatedAt || null
    };
  }

  function visibleLevels(db) {
    return Object.keys(db.levels || {}).map(id => db.levels[id]).filter(level => level && level.status !== 'deleted');
  }

  /* ---------------- 本机进度 ---------------- */

  function progressKey(levelId) { return 'wg.gg.progress.' + levelId; }

  function readLocalProgress(levelId) {
    try {
      const raw = localStorage.getItem(progressKey(levelId));
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function writeLocalProgress(progress) {
    try {
      localStorage.setItem(progressKey(progress.levelId), JSON.stringify(progress));
    } catch (_) { /* 忽略 */ }
    return progress;
  }

  function readStarted(levelId) {
    try { return localStorage.getItem('wg.gg.started.' + levelId) === '1'; } catch (_) { return false; }
  }

  function markStarted(levelId) {
    try { localStorage.setItem('wg.gg.started.' + levelId, '1'); } catch (_) { /* 忽略 */ }
  }

  /* ---------------- 统计批量回写 ---------------- */

  const pendingStats = new Map();
  let flushTimer = null;

  function mergeStats(base, patch) {
    const merged = Object.assign({}, base || emptyStats(), { wordFound: Object.assign({}, (base && base.wordFound) || {}) });
    merged.players = (Number(merged.players) || 0) + (Number(patch.players) || 0);
    merged.completed = (Number(merged.completed) || 0) + (Number(patch.completed) || 0);
    merged.totalFound = (Number(merged.totalFound) || 0) + (Number(patch.totalFound) || 0);
    merged.totalElapsedMs = (Number(merged.totalElapsedMs) || 0) + (Number(patch.totalElapsedMs) || 0);
    Object.keys(patch.wordFound || {}).forEach(wordId => {
      merged.wordFound[wordId] = (Number(merged.wordFound[wordId]) || 0) + Number(patch.wordFound[wordId] || 0);
    });
    if (patch.firstCompletedAt && !merged.firstCompletedAt) merged.firstCompletedAt = patch.firstCompletedAt;
    if (patch.lastCompletedAt) merged.lastCompletedAt = patch.lastCompletedAt;
    return merged;
  }

  function viewStats(level) {
    return publicStats(level, mergeStats(level.stats, pendingStats.get(level.id) || {}));
  }

  function queueStats(levelId, patch) {
    const current = pendingStats.get(levelId) || {};
    const next = {
      players: (current.players || 0) + (patch.players || 0),
      completed: (current.completed || 0) + (patch.completed || 0),
      totalFound: (current.totalFound || 0) + (patch.totalFound || 0),
      totalElapsedMs: (current.totalElapsedMs || 0) + (patch.totalElapsedMs || 0),
      wordFound: Object.assign({}, current.wordFound || {}),
      firstCompletedAt: current.firstCompletedAt || patch.firstCompletedAt || null,
      lastCompletedAt: patch.lastCompletedAt || current.lastCompletedAt || null
    };
    Object.keys(patch.wordFound || {}).forEach(wordId => {
      next.wordFound[wordId] = (next.wordFound[wordId] || 0) + patch.wordFound[wordId];
    });
    pendingStats.set(levelId, next);
    if (!flushTimer) flushTimer = setTimeout(flushStats, 1800);
  }

  async function flushStats() {
    flushTimer = null;
    const entries = [...pendingStats.entries()];
    if (!entries.length) return;
    pendingStats.clear();
    try {
      await mutate(db => {
        entries.forEach(([levelId, patch]) => {
          const level = db.levels[levelId];
          if (!level) return;
          level.stats = mergeStats(level.stats, patch);
          level.stats.updatedAt = C.nowIso();
        });
      });
    } catch (_) {
      // 统计只是锦上添花，失败就算了，下次再写。
    }
  }

  /* ---------------- 校验 ---------------- */

  function validateUpload(puzzleInput, answerInput) {
    let puzzle;
    try {
      puzzle = C.normalizePuzzle(puzzleInput);
    } catch (err) {
      throw new ApiError(err.message || '题目格式不正确。', { status: 400, code: 'invalid_puzzle' });
    }
    if (puzzle.width > 16 || puzzle.height > 16) {
      throw new ApiError('社区关卡最大 16 × 16。', { status: 400, code: 'invalid_puzzle' });
    }
    if (!puzzle.words.length) throw new ApiError('关卡还没有单词。', { status: 400, code: 'no_words' });
    if (puzzle.words.length > MAX_WORDS) {
      throw new ApiError('单关最多 ' + MAX_WORDS + ' 个单词。', { status: 400, code: 'too_many_words' });
    }
    let answer;
    try {
      answer = C.normalizeAnswer(answerInput, puzzle.id);
    } catch (err) {
      throw new ApiError(err.message || '答案格式不正确。', { status: 400, code: 'invalid_answer' });
    }
    const check = C.validateSolutions(puzzle, answer);
    const errors = [];
    const knownIds = new Set(puzzle.words.map(word => word.id));
    Object.keys(answer.solutions).forEach(wordId => {
      if (!knownIds.has(wordId)) errors.push('答案里出现了未知单词 id：' + wordId);
    });
    puzzle.words.forEach(word => {
      const valid = (check.valid[word.id] || []).length;
      const invalid = (check.invalid[word.id] || []).length;
      const need = Math.max(1, Number(word.repeat) || 1);
      if (valid < need) errors.push('「' + word.text + '」需要 ' + need + ' 条有效标答，当前只有 ' + valid + ' 条。');
      if (invalid > 0) errors.push('「' + word.text + '」有 ' + invalid + ' 条标答未通过校验。');
      const expr = answer.checks[word.id];
      if (expr) {
        const eq = C.checkEquivalence(
          { width: puzzle.width, height: puzzle.height, wrap: C.wordWrap(puzzle, word) },
          expr, C.wordCondition(puzzle, word)
        );
        if (!eq.ok) errors.push('「' + word.text + '」的等价条件与判定条件不一致：' + (eq.error || '存在差异'));
      }
    });
    if (errors.length) {
      throw new ApiError('答案校验未通过。', { status: 422, code: 'answer_invalid', details: { errors: errors.slice(0, 20) } });
    }
    return { puzzle, answer };
  }

  function validateWordPath(level, word, path) {
    if (!Array.isArray(path) || path.length !== word.text.length) {
      throw new ApiError('连线长度不正确。', { status: 400, code: 'invalid_path' });
    }
    if (path.length > 24) throw new ApiError('连线过长。', { status: 400, code: 'invalid_path' });
    const clean = path.map(point => {
      if (!Array.isArray(point) || point.length !== 2) {
        throw new ApiError('连线坐标格式不正确。', { status: 400, code: 'invalid_path' });
      }
      const x = Number(point[0]);
      const y = Number(point[1]);
      if (!Number.isInteger(x) || !Number.isInteger(y)) {
        throw new ApiError('连线坐标必须是整数。', { status: 400, code: 'invalid_path' });
      }
      return [x, y];
    });
    const result = C.validatePath({
      letters: level.puzzle.letters,
      W: level.puzzle.width,
      H: level.puzzle.height,
      condition: C.wordCondition(level.puzzle, word),
      wrap: C.wordWrap(level.puzzle, word),
      word: word.text,
      path: clean
    });
    if (!result.ok) {
      const first = result.errors[0];
      throw new ApiError(first ? first.message : '这条连线不符合条件。', {
        status: 422,
        code: 'path_rejected',
        details: { errors: result.errors.slice(0, 6) }
      });
    }
    return clean;
  }

  /* ---------------- 对外接口 ---------------- */

  function me(force) {
    if (meLoaded && !force) return Promise.resolve(cachedMe);
    const t = token();
    cachedMe = t ? ownerUser() : null;
    meLoaded = true;
    return Promise.resolve(cachedMe);
  }

  function setMe(user) {
    cachedMe = user || null;
    meLoaded = true;
  }

  async function login() {
    throw new ApiError('共享令牌模式没有账号系统：社区身份直接由配置里的令牌决定。', { code: 'unsupported' });
  }

  async function register() {
    throw new ApiError('共享令牌模式没有账号系统，不能注册。', { code: 'unsupported' });
  }

  async function logout() {
    setToken('');
    setMe(null);
    return { ok: true };
  }

  async function overview() {
    const db = await loadDB();
    const levels = visibleLevels(db).filter(level => level.status === 'published');
    let starts = 0;
    let completions = 0;
    let words = 0;
    let progressSum = 0;
    levels.forEach(level => {
      const stats = viewStats(level);
      starts += stats.players;
      completions += stats.completed;
      words += level.wordCount || 0;
      progressSum += stats.progressRate;
    });
    return {
      overview: {
        levels: levels.length,
        starts,
        completions,
        words,
        avgProgress: levels.length ? Math.round(progressSum / levels.length) : 0
      }
    };
  }

  async function listLevels(params) {
    const opts = params || {};
    const db = await loadDB();
    const viewer = cachedMe;
    let rows = visibleLevels(db).filter(level => level.status === 'published');
    const q = String(opts.q || '').trim().toLowerCase();
    rows = rows.filter(level => {
      if (opts.author && level.authorId !== opts.author) return false;
      if (q) {
        const hay = [level.title, level.authorName, level.authorUsername, level.searchWords, level.description]
          .join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const items = rows.map(level => publicLevel(level, viewer));
    const sort = String(opts.sort || 'latest');
    items.sort((a, b) => {
      if (sort === 'popular') return b.stats.players - a.stats.players || String(b.publishedAt).localeCompare(String(a.publishedAt));
      if (sort === 'difficult') return b.difficulty - a.difficulty || String(b.publishedAt).localeCompare(String(a.publishedAt));
      if (sort === 'words') return b.requiredCount - a.requiredCount || String(b.publishedAt).localeCompare(String(a.publishedAt));
      if (sort === 'progress') return b.stats.progressRate - a.stats.progressRate || String(b.publishedAt).localeCompare(String(a.publishedAt));
      return String(b.publishedAt || b.createdAt).localeCompare(String(a.publishedAt || a.createdAt));
    });
    const page = Math.max(1, Math.min(1000, Number(opts.page) || 1));
    const limit = Math.max(1, Math.min(30, Number(opts.limit) || 12));
    return { items: items.slice((page - 1) * limit, page * limit), total: items.length, page, limit };
  }

  async function getLevel(id) {
    const db = await loadDB();
    const level = db.levels[id];
    if (!level || level.status === 'deleted') {
      throw new ApiError('这道题不存在或已经下架。', { status: 404, code: 'level_not_found' });
    }
    return { level: publicLevel(level, cachedMe), myProgress: publicProgress(readLocalProgress(id)) };
  }

  async function startLevel(id) {
    const db = await loadDB();
    const level = db.levels[id];
    if (!level || level.status !== 'published') {
      throw new ApiError('这道题不存在或已经下架。', { status: 404, code: 'level_not_found' });
    }
    let progress = readLocalProgress(id);
    const at = C.nowIso();
    if (!progress) {
      progress = {
        levelId: id, userId: 'owner', found: {}, elapsedMs: 0, completed: false,
        startedAt: at, completedAt: null, updatedAt: at
      };
      writeLocalProgress(progress);
    }
    if (!readStarted(id)) {
      markStarted(id);
      queueStats(id, { players: 1 });
    }
    return { progress: publicProgress(progress), stats: viewStats(level) };
  }

  function findWord(level, wordId) {
    const word = (level.puzzle.words || []).find(item => item.id === wordId);
    if (!word) throw new ApiError('这个单词不存在。', { status: 404, code: 'word_not_found' });
    return word;
  }

  async function checkPath(id, wordId, path) {
    const db = await loadDB();
    const level = db.levels[id];
    if (!level) throw new ApiError('这道题不存在或已经下架。', { status: 404, code: 'level_not_found' });
    const word = findWord(level, wordId);
    validateWordPath(level, word, path);
    return { ok: true };
  }

  async function verifyPath(id, wordId, rawPath, elapsedMs) {
    const db = await loadDB();
    const level = db.levels[id];
    if (!level) throw new ApiError('这道题不存在或已经下架。', { status: 404, code: 'level_not_found' });
    const word = findWord(level, wordId);
    const path = validateWordPath(level, word, rawPath);
    const pathKey = C.pathKey(path);
    const current = readLocalProgress(id) || {
      levelId: id, userId: 'owner', found: {}, elapsedMs: 0, completed: false,
      startedAt: C.nowIso(), completedAt: null, updatedAt: C.nowIso()
    };
    current.found = current.found && typeof current.found === 'object' ? current.found : {};
    const list = Array.isArray(current.found[word.id]) ? current.found[word.id] : [];
    if (list.some(item => C.pathKey(item) === pathKey)) {
      throw new ApiError('这条线已经找到过了，换一条吧。', { status: 409, code: 'duplicate_path' });
    }
    if (list.length >= Math.max(1, Number(word.repeat) || 1)) {
      throw new ApiError('这个单词已经找齐了。', { status: 409, code: 'word_complete' });
    }
    list.push(path);
    current.found[word.id] = list;
    current.elapsedMs = Math.max(Number(current.elapsedMs) || 0, Math.min(86400000, Math.max(0, Number(elapsedMs) || 0)));
    const patch = { totalFound: 1, wordFound: { [word.id]: 1 } };
    const allDone = (level.puzzle.words || []).every(item => {
      const found = Array.isArray(current.found[item.id]) ? current.found[item.id].length : 0;
      return found >= Math.max(1, Number(item.repeat) || 1);
    });
    if (allDone && !current.completed) {
      current.completed = true;
      current.completedAt = C.nowIso();
      patch.completed = 1;
      patch.totalElapsedMs = current.elapsedMs;
      patch.firstCompletedAt = current.completedAt;
      patch.lastCompletedAt = current.completedAt;
    }
    current.updatedAt = C.nowIso();
    writeLocalProgress(current);
    if (!readStarted(id)) {
      markStarted(id);
      patch.players = 1;
    }
    queueStats(id, patch);
    return { progress: publicProgress(current), stats: publicStats(level, mergeStats(level.stats, pendingStats.get(id) || {})) };
  }

  async function saveElapsed(id, elapsedMs) {
    const progress = readLocalProgress(id);
    if (!progress) return { ok: true };
    progress.elapsedMs = Math.max(Number(progress.elapsedMs) || 0, Math.min(86400000, Math.max(0, Number(elapsedMs) || 0)));
    progress.updatedAt = C.nowIso();
    writeLocalProgress(progress);
    return { ok: true };
  }

  async function getProgress(id) {
    return { progress: publicProgress(readLocalProgress(id)) };
  }

  async function getStats(id) {
    const db = await loadDB();
    const level = db.levels[id];
    if (!level) throw new ApiError('这道题不存在或已经下架。', { status: 404, code: 'level_not_found' });
    return { stats: viewStats(level) };
  }

  async function getAnswers(id) {
    const db = await loadDB();
    const level = db.levels[id];
    if (!level || !level.answers) throw new ApiError('这道题的标答不存在。', { status: 404, code: 'answer_missing' });
    return { solutions: level.answers.solutions || {}, checks: level.answers.checks || {} };
  }

  async function uploadLevel(payload) {
    if (!token()) {
      throw new ApiError('没有配置 Gitee 令牌，暂时不能投稿。', { status: 401, code: 'bad_token' });
    }
    const title = String((payload && payload.title) == null ? '' : payload.title).trim().slice(0, 40);
    const description = String((payload && payload.description) == null ? '' : payload.description).trim().slice(0, 400);
    if (!title) throw new ApiError('请填写关卡标题。', { status: 400, code: 'title_required' });
    const { puzzle, answer } = validateUpload(payload && payload.puzzle, payload && payload.answer);
    const id = C.newId('lvl');
    const created = C.nowIso();
    puzzle.id = id;
    puzzle.name = title;
    puzzle.meta = puzzle.meta || {};
    puzzle.meta.createdAt = created;
    puzzle.meta.updatedAt = created;
    const level = {
      id,
      authorId: 'owner',
      authorUsername: OWNER,
      authorName: cfg.ownerName || OWNER,
      title,
      description,
      puzzle,
      status: 'published',
      version: 1,
      wordCount: puzzle.words.length,
      requiredCount: requiredCount(puzzle),
      createdAt: created,
      updatedAt: created,
      publishedAt: created,
      searchWords: puzzle.words.map(word => word.text).join(' '),
      stats: emptyStats(),
      answers: { solutions: answer.solutions, checks: answer.checks, updatedAt: created }
    };
    await mutate(db => { db.levels[id] = level; });
    return { levelId: id, level: publicLevel(level, cachedMe) };
  }

  async function deleteLevel(id) {
    if (!token()) throw new ApiError('没有配置 Gitee 令牌，暂时不能删除。', { status: 401, code: 'bad_token' });
    await mutate(db => {
      if (!db.levels[id]) throw new ApiError('这道题不存在。', { status: 404, code: 'level_not_found' });
      delete db.levels[id];
    });
    try { localStorage.removeItem(progressKey(id)); } catch (_) { /* 忽略 */ }
    return { ok: true };
  }

  async function listPlayers(q) {
    const db = await loadDB();
    const levels = visibleLevels(db).filter(level => level.status === 'published');
    if (!levels.length) return { items: [], total: 0 };
    const user = ownerUser();
    const publishedLevels = levels.filter(level => level.authorId === user.id).length;
    const profile = {
      user,
      publishedLevels,
      completedLevels: 0,
      lastCompletedAt: null
    };
    const keyword = String(q || '').trim().toLowerCase();
    if (keyword && ![user.username, user.displayName].join(' ').toLowerCase().includes(keyword)) {
      return { items: [], total: 0 };
    }
    return { items: [profile.user], total: 1 };
  }

  async function getPlayer(id) {
    const db = await loadDB();
    const user = ownerUser();
    if (id !== user.id && id !== user.username) {
      throw new ApiError('找不到这个玩家。', { status: 404, code: 'player_not_found' });
    }
    const levels = visibleLevels(db).filter(level => level.status === 'published' && level.authorId === user.id);
    return { user, publishedLevels: levels.length, completedLevels: 0, lastCompletedAt: null };
  }

  async function adminOverview() {
    const data = await overview();
    return { overview: Object.assign({ users: 1, pending: 0, audit: 0 }, data.overview) };
  }

  async function adminUsers() {
    return { items: [ownerUser()], total: 1 };
  }

  async function adminLevels() {
    const db = await loadDB();
    return { items: visibleLevels(db).map(level => publicLevel(level, cachedMe)), total: Object.keys(db.levels).length };
  }

  async function adminAudit() {
    return { items: [], total: 0 };
  }

  function adminUnsupported() {
    throw new ApiError('共享令牌模式没有账号和管理后台，请直接在 Gitee 仓库里改数据。', { code: 'unsupported' });
  }

  // 接口名、参数与同源版 ../api.js 保持一致，页面代码不用改。
  const shim = {
    backend: 'gitee',
    config: cfg,
    ApiError,
    token,
    setToken,
    resetCache() { dbCache = null; },
    me, setMe, login, register, logout,
    overview, listLevels, getLevel, startLevel, checkPath, verifyPath, saveElapsed,
    getProgress, getStats, getAnswers, uploadLevel, deleteLevel,
    listPlayers, getPlayer,
    adminUsers, adminOverview, adminLevels, adminAudit,
    adminUserAction: adminUnsupported,
    adminLevelAction: adminUnsupported
  };

  root.WGAPI = shim;
})(typeof globalThis !== 'undefined' ? globalThis : this);
