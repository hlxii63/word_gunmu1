import C from './core.cjs';
import { readJson, writeJson, remove, listKeys, withLock } from './store.js';
import { HttpError, newId, nowIso, sha256, isDeveloper, publicUser, userById, audit } from './util.js';

export const MAX_LEVELS_PAGE = 30;
export const MAX_WORDS = 120;

export function levelKey(id) { return 'levels/' + id + '.json'; }
export function answerKey(id) { return 'answers/' + id + '.json'; }
export function statsKey(id) { return 'stats/' + id + '.json'; }
export function progressKey(levelId, userId) { return 'progress/' + levelId + '/' + userId + '.json'; }
export function userStatsKey(userId) { return 'userstats/' + userId + '.json'; }

export function emptyStats() {
  return {
    players: 0,
    completed: 0,
    totalFound: 0,
    totalElapsedMs: 0,
    solves: {},
    firstCompletedAt: null,
    lastCompletedAt: null,
    updatedAt: nowIso()
  };
}

export async function loadLevel(id, opts = {}) {
  const level = await readJson(levelKey(id));
  if (!level) return null;
  if (level.status === 'deleted' && !opts.includeDeleted) return null;
  return level;
}

// 旧版只记首解人，路径保存在各账号的个人进度里。迁移时保留原始记录。
async function upgradeStats(level, stats) {
  const keys = await listKeys('progress/' + level.id + '/');
  const records = (await Promise.all(keys.map(key => readJson(key))))
    .filter(p => p && p.userId !== level.authorId);
  let answers;
  const solves = {};
  for (const word of level.puzzle.words) {
    const [old] = C.solveEntries(level, stats, word);
    if (!old) continue;
    const paths = new Map();
    const add = path => { if (path) paths.set(C.pathKey(path), path); };
    add(old.path);
    add(records.find(p => p.userId === old.id)?.found?.[word.id]?.[0]);
    for (const record of records) {
      for (const path of record.found?.[word.id] || []) add(path);
    }
    // 匿名导入数据可能只剩计数。只取这道已解小题的一条示例，不公开其余标答。
    const example = !paths.size;
    if (example) {
      answers ??= await readJson(answerKey(level.id));
      add(answers?.solutions?.[word.id]?.[0]);
    }
    const list = [...paths.values()].slice(0, word.repeat || 1);
    solves[word.id] = [{...old, path: list[0] || null, example}];
    for (const path of list.slice(1)) {
      const owners = records.filter(p => p.found?.[word.id]?.some(line => C.pathKey(line) === C.pathKey(path)));
      const user = owners.length === 1 ? await userById(owners[0].userId) : null;
      solves[word.id].push({id: user?.id || 'legacy', displayName: user?.displayName || user?.username || '历史匿名', path});
    }
  }
  stats.solves = solves;
  return writeJson(statsKey(level.id), stats);
}

export async function loadStats(id, locked = false) {
  const stats = (await readJson(statsKey(id))) || emptyStats();
  if (stats.solves) return stats;
  if (!locked) return withLock(statsKey(id), () => loadStats(id, true));
  const level = await loadLevel(id);
  return level ? upgradeStats(level, stats) : stats;
}

export function requiredCount(puzzle) {
  return (puzzle.words || []).reduce((n, word) => n + Math.max(1, Number(word.repeat) || 1), 0);
}

export function canViewAnswer(user, level) {
  return !!user && !!level && level.authorId === user.id;
}

export function canManageLevel(user, level) {
  return !!user && (isDeveloper(user) || (!!level && level.authorId === user.id));
}

export async function needsAuthor(level) {
  const author = await userById(level.authorId);
  return !author || ['deleted', 'cancelled', 'deactivated'].includes(author.status);
}

export async function bindAuthor(level, actor, userId, request) {
  if (!isDeveloper(actor)) throw new HttpError(403, 'developer_only', '只有开发者可以绑定作者。');
  if (!await needsAuthor(level)) throw new HttpError(409, 'has_author', '关卡已有作者，不能改绑。');
  const author = await userById(userId);
  if (!author || author.status !== 'active') throw new HttpError(400, 'invalid_author', '请选择已通过审核的账号。');
  const previous = level.authorId || null;
  Object.assign(level, { authorId: author.id, authorName: author.displayName || author.username,
    authorUsername: author.username, updatedAt: nowIso() });
  await writeJson(levelKey(level.id), level);
  await audit(request, actor, 'level.bind', 'level', level.id, { previous, username: author.username, title: level.title });
}

export function publicStats(level, stats) {
  return C.communityStats(level, stats);
}

export function publicLevel(level, stats, viewer) {
  const author = {
    id: level.authorId,
    username: level.authorUsername,
    displayName: level.authorName || level.authorUsername
  };
  return {
    id: level.id,
    title: level.title,
    description: level.description || '',
    author,
    puzzle: level.puzzle,
    difficulty: level.puzzle.difficulty,
    width: level.puzzle.width,
    height: level.puzzle.height,
    wrap: C.puzzleHasWrap(level.puzzle),
    categories: prefixCategories(level.puzzle),
    wordCount: requiredCount(level.puzzle),
    requiredCount: requiredCount(level.puzzle),
    status: level.status,
    createdAt: level.createdAt,
    publishedAt: level.publishedAt,
    updatedAt: level.updatedAt,
    stats: publicStats(level, stats),
    isOwner: !!viewer && viewer.id === level.authorId,
    canDelete: !!viewer && viewer.id === level.authorId,
    canViewAnswers: canViewAnswer(viewer, level),
    canManage: !!viewer && isDeveloper(viewer)
  };
}

function prefixCategories(puzzle) {
  return C.categoriesInOrder(puzzle).map(name => {
    const list = (puzzle.words || []).filter(word => C.categoryName(word) === name);
    return {
      name,
      words: C.totalRequired({words: list}),
      required: C.totalRequired({words: list})
    };
  });
}

export function publicProgress(progress) {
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

export async function recordStart(level, userId) {
  const key = progressKey(level.id, userId);
  return withLock(key, async () => {
    const existing = await readJson(key);
    if (existing) return existing;
    const created = nowIso();
    const progress = {
      userId,
      levelId: level.id,
      found: {},
      elapsedMs: 0,
      completed: false,
      startedAt: created,
      completedAt: null,
      updatedAt: created
    };
    await writeJson(key, progress);
    if (userId === level.authorId) return progress;
    await withLock(statsKey(level.id), async () => {
      const stats = await loadStats(level.id, true);
      stats.players = (Number(stats.players) || 0) + 1;
      stats.updatedAt = created;
      await writeJson(statsKey(level.id), stats);
    });
    return progress;
  });
}

export async function touchProgress(level, userId, elapsedMs) {
  const key = progressKey(level.id, userId);
  let created = false;
  const progress = await withLock(key, async () => {
    let current = await readJson(key);
    if (!current) {
      created = true;
      const at = nowIso();
      current = {
        userId, levelId: level.id, found: {}, elapsedMs: 0,
        completed: false, startedAt: at, completedAt: null, updatedAt: at
      };
    }
    current.elapsedMs = Math.max(Number(current.elapsedMs) || 0, Math.min(86400000, Math.max(0, Number(elapsedMs) || 0)));
    current.updatedAt = nowIso();
    await writeJson(key, current);
    return current;
  });
  if (created && userId !== level.authorId) {
    await withLock(statsKey(level.id), async () => {
      const stats = await loadStats(level.id, true);
      stats.players = (Number(stats.players) || 0) + 1;
      stats.updatedAt = nowIso();
      await writeJson(statsKey(level.id), stats);
    });
  }
  return progress;
}

function validateWordPath(level, word, path) {
  if (!Array.isArray(path) || path.length !== word.text.length) {
    throw new HttpError(400, 'invalid_path', '连线长度不正确。');
  }
  if (path.length > 24) throw new HttpError(400, 'invalid_path', '连线过长。');
  const clean = path.map(point => {
    if (!Array.isArray(point) || point.length !== 2) {
      throw new HttpError(400, 'invalid_path', '连线坐标格式不正确。');
    }
    const x = Number(point[0]);
    const y = Number(point[1]);
    if (!Number.isInteger(x) || !Number.isInteger(y)) {
      throw new HttpError(400, 'invalid_path', '连线坐标必须是整数。');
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
    throw new HttpError(422, 'path_rejected', first ? first.message : '这条连线不符合条件。', {
      errors: result.errors.slice(0, 6)
    });
  }
  return clean;
}

export async function verifyPath(level, userId, wordId, rawPath, elapsedMs, displayName) {
  const word = (level.puzzle.words || []).find(item => item.id === wordId);
  if (!word) throw new HttpError(404, 'word_not_found', '这个单词不存在。');
  const path = validateWordPath(level, word, rawPath);
  const pathKey = C.pathKey(path);
  const key = progressKey(level.id, userId);
  const author = userId === level.authorId;
  // 与 recordStart 保持相同锁顺序。同一小题只能由一个非作者占用。
  return withLock(key, () => withLock(statsKey(level.id), async () => {
    const stats = await loadStats(level.id, true);
    const existing = await readJson(key);
    const at = nowIso();
    const current = existing || {userId, levelId: level.id, found: {}, startedAt: at, completedAt: null};
    const personal = Array.isArray(current.found[wordId]) ? current.found[wordId] : [];
    const shared = C.solveEntries(level, stats, word);
    if (personal.some(line => C.pathKey(line) === pathKey) || shared.some(s => s.path && C.pathKey(s.path) === pathKey)) {
      throw new HttpError(409, 'duplicate_path', '这条线已经找到过了，换一条吧。');
    }
    if (personal.length >= word.repeat || shared.length >= word.repeat) {
      throw new HttpError(409, 'word_complete', '这个单词已经找齐了。');
    }
    current.found[wordId] = [...personal, path];
    current.elapsedMs = Math.max(Number(current.elapsedMs) || 0, Math.min(86400000, Math.max(0, Number(elapsedMs) || 0)));
    current.updatedAt = at;
    if (!author) {
      if (!existing) stats.players = (Number(stats.players) || 0) + 1;
      C.recordFirstSolve(level, stats, wordId, {id: userId, displayName}, path);
      stats.updatedAt = at;
      await writeJson(statsKey(level.id), stats);
    }
    const summary = publicStats(level, stats);
    current.completed = author ? level.puzzle.words.every(w => (current.found[w.id]?.length || 0) >= w.repeat) : !!summary.completed;
    if (current.completed) current.completedAt = at;
    await writeJson(key, current);
    return {progress: publicProgress(current), stats: summary};
  }));
}

export function validateUpload(puzzleInput, answerInput) {
  let puzzle;
  try {
    puzzle = C.normalizePuzzle(puzzleInput);
  } catch (err) {
    throw new HttpError(400, 'invalid_puzzle', err.message || '题目格式不正确。');
  }
  if (puzzleInput.width > C.MAX_BOARD || puzzleInput.height > C.MAX_BOARD) {
    throw new HttpError(400, 'invalid_puzzle', '社区关卡最大 99 × 99。');
  }
  if (!puzzle.words.length) throw new HttpError(400, 'no_words', '关卡还没有单词。');
  if (puzzle.words.length > MAX_WORDS) throw new HttpError(400, 'too_many_words', '单关最多 ' + MAX_WORDS + ' 个单词。');
  let answer;
  try {
    answer = C.normalizeAnswer(answerInput, puzzle.id);
  } catch (err) {
    throw new HttpError(400, 'invalid_answer', err.message || '答案格式不正确。');
  }
  const check = C.validateSolutions(puzzle, answer);
  const errors = [];
  const knownIds = new Set(puzzle.words.map(word => word.id));
  for (const wordId of Object.keys(answer.solutions)) {
    if (!knownIds.has(wordId)) errors.push('答案里出现了未知单词 id：' + wordId);
  }
  for (const word of puzzle.words) {
    const valid = (check.valid[word.id] || []).length;
    const invalid = (check.invalid[word.id] || []).length;
    const need = Math.max(1, Number(word.repeat) || 1);
    if (valid < need) {
      errors.push('「' + word.text + '」需要 ' + need + ' 条有效标答，当前只有 ' + valid + ' 条。');
    }
    if (invalid > 0) {
      errors.push('「' + word.text + '」有 ' + invalid + ' 条标答未通过校验。');
    }
    const expr = answer.checks[word.id];
    if (expr) {
      const eq = C.checkEquivalence(
        { width: puzzle.width, height: puzzle.height, wrap: C.wordWrap(puzzle, word) },
        expr, C.wordCondition(puzzle, word)
      );
      if (!eq.ok) errors.push('「' + word.text + '」的等价条件与判定条件不一致：' + (eq.error || '存在差异'));
    }
  }
  if (errors.length) {
    throw new HttpError(422, 'answer_invalid', '答案校验未通过。', { errors: errors.slice(0, 20) });
  }
  return { puzzle, answer };
}

export async function createLevel(user, body, request) {
  const title = String(body.title == null ? '' : body.title).trim().slice(0, 40);
  const description = String(body.description == null ? '' : body.description).trim().slice(0, 400);
  if (!title) throw new HttpError(400, 'title_required', '请填写关卡标题。');
  const { puzzle, answer } = validateUpload(body.puzzle, body.answer);
  const id = newId('lvl');
  const created = nowIso();
  puzzle.id = id;
  puzzle.name = title;
  puzzle.meta = puzzle.meta || {};
  puzzle.meta.createdAt = created;
  puzzle.meta.updatedAt = created;
  answer.puzzleId = id;
  const level = {
    id,
    authorId: user.id,
    authorUsername: user.username,
    authorName: user.displayName || user.username,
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
    firstCompletedAt: null,
    searchWords: puzzle.words.map(word => word.text).join(' ')
  };
  await writeJson(levelKey(id), level);
  await writeJson(answerKey(id), {
    puzzleId: id,
    solutions: answer.solutions,
    checks: answer.checks,
    updatedAt: created
  });
  await writeJson(statsKey(id), emptyStats());
  await audit(request, user, 'level.create', 'level', id, { title, words: level.wordCount });
  return level;
}

export async function deleteLevel(level, actor, request) {
  if (!actor || actor.id !== level.authorId) throw new HttpError(403, 'not_owner', '只有作者可以删除关卡。');
  await remove(levelKey(level.id));
  await remove(answerKey(level.id));
  await remove(statsKey(level.id));
  const keys = await listKeys('progress/' + level.id + '/');
  await Promise.all(keys.map(key => remove(key)));
  await audit(request, actor, 'level.delete', 'level', level.id, { title: level.title, authorId: level.authorId });
}

export async function setLevelStatus(level, status, actor, request) {
  level.status = status;
  level.updatedAt = nowIso();
  await writeJson(levelKey(level.id), level);
  await audit(request, actor, 'level.' + status, 'level', level.id, { title: level.title });
  return level;
}

export async function getLevelAnswer(level, actor, request) {
  if (!canViewAnswer(actor, level)) {
    throw new HttpError(403, 'author_only', '只有关卡作者可以查看标答。');
  }
  const answer = await readJson(answerKey(level.id));
  if (!answer) throw new HttpError(404, 'answer_missing', '这道题的标答不存在。');
  await audit(request, actor, 'answer.view', 'level', level.id, { title: level.title });
  return answer;
}

export async function listLevels(opts = {}) {
  const viewer = opts.viewer || null;
  const includeAll = !!opts.includeAll && !!viewer && isDeveloper(viewer);
  const mine = !!opts.mine && !!viewer;
  const keys = await listKeys('levels/');
  const levels = (await Promise.all(keys.map(key => readJson(key).catch(() => null)))).filter(Boolean);
  const q = String(opts.q || '').trim().toLowerCase();
  let rows = levels.filter(level => {
    if (level.status === 'deleted') return false;
    if (mine) {
      if (level.authorId !== viewer.id) return false;
    } else if (!includeAll && level.status !== 'published') {
      return false;
    }
    if (opts.author && level.authorId !== opts.author) return false;
    if (q) {
      const hay = [level.title, level.authorName, level.authorUsername, level.searchWords, level.description]
        .join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const statsRows = await Promise.all(rows.map(level => loadStats(level.id)));
  const items = rows.map((level, i) => publicLevel(level, statsRows[i], viewer));
  const sort = String(opts.sort || 'latest');
  items.sort((a, b) => {
    if (sort === 'popular') return b.stats.players - a.stats.players || String(b.publishedAt).localeCompare(String(a.publishedAt));
    if (sort === 'difficult') return b.difficulty - a.difficulty || String(b.publishedAt).localeCompare(String(a.publishedAt));
    if (sort === 'words') return b.requiredCount - a.requiredCount || String(b.publishedAt).localeCompare(String(a.publishedAt));
    if (sort === 'progress') return b.stats.progressRate - a.stats.progressRate || String(b.publishedAt).localeCompare(String(a.publishedAt));
    return String(b.publishedAt || b.createdAt).localeCompare(String(a.publishedAt || a.createdAt));
  });
  const page = Math.max(1, Math.min(1000, Number(opts.page) || 1));
  const limit = opts.adminList && includeAll ? Math.max(items.length, 1) : Math.max(1, Math.min(MAX_LEVELS_PAGE, Number(opts.limit) || 12));
  const total = items.length;
  return { items: items.slice((page - 1) * limit, page * limit), total, page, limit };
}

export async function listUsers(opts = {}) {
  const keys = await listKeys('users/');
  const users = (await Promise.all(keys.map(key => readJson(key).catch(() => null))))
    .filter(Boolean)
    .filter(user => user.id && user.username);
  const q = String(opts.q || '').trim().toLowerCase();
  let rows = users.filter(user => {
    if (opts.status && user.status !== opts.status) return false;
    if (q && ![user.username, user.displayName].join(' ').toLowerCase().includes(q)) return false;
    return true;
  });
  rows.sort((a, b) => {
    const rank = s => s === 'pending' ? 0 : s === 'active' ? 1 : s === 'restricted' ? 2 : 3;
    return rank(a.status) - rank(b.status) || String(b.createdAt).localeCompare(String(a.createdAt));
  });
  return rows;
}

export async function listAudit(limit = 80) {
  const keys = await listKeys('audit/');
  keys.sort().reverse();
  const rows = await Promise.all(keys.slice(0, limit).map(key => readJson(key).catch(() => null)));
  return rows.filter(Boolean);
}

export async function playerProfile(user) {
  const keys = await listKeys('levels/');
  const published = (await Promise.all(keys.map(key => readJson(key)))).filter(level => level?.status === 'published');
  const results = await Promise.all(published.map(async level => publicStats(level, await loadStats(level.id))));
  const completed = results.filter(s => s.completed && s.contributors.some(c => c.id === user.id));
  return {
    user: publicUser(user), publishedLevels: published.filter(level => level.authorId === user.id).length, completedLevels: completed.length,
    lastCompletedAt: completed.map(s => s.firstCompletedAt).filter(Boolean).sort().pop() || null
  };
}

export function ipHash(request) {
  return sha256(request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || '').slice(0, 24);
}

export async function communityOverview() {
  const keys = await listKeys('levels/');
  const levels = (await Promise.all(keys.map(key => readJson(key).catch(() => null))))
    .filter(level => level && level.status === 'published');
  const stats = await Promise.all(levels.map(level => loadStats(level.id)));
  let starts = 0;
  let completions = 0;
  let words = 0;
  let progressSum = 0;
  levels.forEach((level, i) => {
    const s = publicStats(level, stats[i]);
    starts += s.players;
    completions += s.completed;
    words += s.required;
    progressSum += s.progressRate;
  });
  return {
    levels: levels.length,
    starts,
    completions,
    words,
    avgProgress: levels.length ? Math.round(progressSum / levels.length) : 0
  };
}
