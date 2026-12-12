/*
 * 字格 Word Gunmu · 本地关卡库
 * 题目与答案分两个 key 保存，试玩页永远不会读取答案。
 */
(function (root) {
  'use strict';

  const C = root.WGCore;
  const PREFIX = 'wordgunmu.v1.';
  const KEY_META = PREFIX + 'meta';
  const KEY_PUZZLE = id => PREFIX + 'puzzle.' + id;
  const KEY_ANSWER = id => PREFIX + 'answer.' + id;
  const KEY_PROGRESS = id => PREFIX + 'progress.' + id;

  const memory = new Map();
  let storageOk = true;
  try {
    const probe = PREFIX + 'probe';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
  } catch (err) {
    storageOk = false;
  }

  function getRaw(key) {
    if (!storageOk) return memory.has(key) ? memory.get(key) : null;
    try { return localStorage.getItem(key); } catch (err) { return memory.has(key) ? memory.get(key) : null; }
  }

  function setRaw(key, value) {
    if (storageOk) {
      try {
        localStorage.setItem(key, value);
        return true;
      } catch (err) {
        // 空间不足时退回内存，至少不丢当前会话的数据
        memory.set(key, value);
        return false;
      }
    }
    memory.set(key, value);
    return false;
  }

  function removeRaw(key) {
    memory.delete(key);
    if (storageOk) {
      try { localStorage.removeItem(key); } catch (_) { /* ignore */ }
    }
  }

  function readJSON(key, fallback) {
    const raw = getRaw(key);
    if (!raw) return fallback;
    try { return JSON.parse(raw); } catch (_) { return fallback; }
  }

  function writeJSON(key, value) {
    return setRaw(key, JSON.stringify(value));
  }

  function available() {
    return storageOk;
  }

  function getMeta() {
    return Object.assign({ seeded: false, rulesSeen: false }, readJSON(KEY_META, {}));
  }

  function setMeta(patch) {
    const meta = Object.assign(getMeta(), patch || {});
    writeJSON(KEY_META, meta);
    return meta;
  }

  function markRulesSeen() {
    const meta = getMeta();
    if (!meta.rulesSeen) setMeta({ rulesSeen: true });
  }

  function savePuzzle(puzzle) {
    const normalized = C.normalizePuzzle(puzzle);
    normalized.meta = normalized.meta || {};
    normalized.meta.updatedAt = C.nowIso();
    if (!normalized.meta.createdAt) normalized.meta.createdAt = normalized.meta.updatedAt;
    const ok = writeJSON(KEY_PUZZLE(normalized.id), normalized);
    return { puzzle: normalized, ok };
  }

  function getPuzzle(id) {
    if (!id) return null;
    const raw = readJSON(KEY_PUZZLE(id), null);
    if (!raw) return null;
    try { return C.normalizePuzzle(raw); } catch (err) { return null; }
  }

  function deletePuzzle(id) {
    removeRaw(KEY_PUZZLE(id));
    removeRaw(KEY_ANSWER(id));
    removeRaw(KEY_PROGRESS(id));
  }

  function saveAnswer(answer) {
    const normalized = C.normalizeAnswer(answer);
    normalized.updatedAt = C.nowIso();
    return { answer: normalized, ok: writeJSON(KEY_ANSWER(normalized.puzzleId), normalized) };
  }

  function getAnswer(id) {
    if (!id) return null;
    const raw = readJSON(KEY_ANSWER(id), null);
    if (!raw) return null;
    try { return C.normalizeAnswer(raw, id); } catch (err) { return null; }
  }

  function saveProgress(id, progress) {
    return writeJSON(KEY_PROGRESS(id), progress);
  }

  function getProgress(id) {
    return readJSON(KEY_PROGRESS(id), null);
  }

  function clearProgress(id) {
    removeRaw(KEY_PROGRESS(id));
  }

  function listPuzzles() {
    const ids = new Set();
    if (storageOk) {
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith(PREFIX + 'puzzle.')) ids.add(key.slice((PREFIX + 'puzzle.').length));
        }
      } catch (_) { /* ignore */ }
    }
    for (const key of memory.keys()) {
      if (key.startsWith(PREFIX + 'puzzle.')) ids.add(key.slice((PREFIX + 'puzzle.').length));
    }
    const list = [];
    ids.forEach(id => {
      const puzzle = getPuzzle(id);
      if (!puzzle) return;
      const answer = getAnswer(id);
      let answerCount = 0;
      let completeWords = 0;
      if (answer) {
        puzzle.words.forEach(w => {
          const list = (answer.solutions && answer.solutions[w.id]) || [];
          if (list.length) completeWords++;
          answerCount += list.length;
        });
      }
      list.push({
        puzzle,
        hasAnswer: answerCount > 0,
        answerCount,
        completeWords,
        required: C.totalRequired(puzzle)
      });
    });
    list.sort((a, b) => {
      const at = Date.parse(a.puzzle.meta.updatedAt || 0) || 0;
      const bt = Date.parse(b.puzzle.meta.updatedAt || 0) || 0;
      return bt - at;
    });
    return list;
  }

  function uniqueId(base) {
    let id = base || C.newId('lvl');
    if (getPuzzle(id)) id = C.newId('lvl');
    return id;
  }

  /**
   * 导入题目。遇到同 id 时自动生成新 id（答案文件需重新匹配）。
   */
  function importPuzzle(raw) {
    const puzzle = C.normalizePuzzle(raw);
    const hadId = !!getPuzzle(puzzle.id);
    if (hadId) puzzle.id = C.newId('lvl');
    puzzle.meta = puzzle.meta || {};
    const now = C.nowIso();
    puzzle.meta.createdAt = now;
    puzzle.meta.updatedAt = now;
    const res = savePuzzle(puzzle);
    return { puzzle: res.puzzle, renamed: hadId, ok: res.ok };
  }

  function importAnswer(raw, puzzleId) {
    const answer = C.normalizeAnswer(raw, puzzleId);
    const existing = getAnswer(answer.puzzleId);
    if (existing) {
      Object.assign(existing.solutions, answer.solutions);
      existing.checks = existing.checks || {};
      Object.assign(existing.checks, answer.checks || {});
      if (answer.check) existing.check = answer.check;
      return saveAnswer(existing);
    }
    return saveAnswer(answer);
  }

  function seedDemoLevels(demoLevels) {
    const meta = getMeta();
    if (meta.seeded) return { seeded: false };
    let added = 0;
    (demoLevels || []).forEach(item => {
      try {
        const puzzle = C.normalizePuzzle(item.puzzle);
        if (!getPuzzle(puzzle.id)) {
          puzzle.meta = puzzle.meta || {};
          const now = C.nowIso();
          puzzle.meta.createdAt = puzzle.meta.createdAt || now;
          puzzle.meta.updatedAt = puzzle.meta.updatedAt || now;
          writeJSON(KEY_PUZZLE(puzzle.id), puzzle);
          if (item.answer) {
            const answer = C.normalizeAnswer(item.answer, puzzle.id);
            writeJSON(KEY_ANSWER(puzzle.id), answer);
          }
          added++;
        }
      } catch (err) {
        if (typeof console !== 'undefined') console.warn('示例关卡加载失败', err);
      }
    });
    setMeta({ seeded: true });
    return { seeded: true, added };
  }

  function exportPuzzle(puzzle) {
    const copy = C.deepClone(puzzle);
    copy.format = 'word-gunmu';
    copy.version = C.VERSION;
    // 能否穿越边界只存在于每个单词上；旧关卡导出一律写成单词级字段。
    delete copy.wrap;
    (copy.words || []).forEach(word => {
      if (typeof word.wrap !== 'boolean') word.wrap = false;
    });
    return JSON.stringify(copy, null, 2);
  }

  function exportAnswer(answer) {
    const copy = C.normalizeAnswer(answer);
    return JSON.stringify(copy, null, 2);
  }

  function stats() {
    const list = listPuzzles();
    let words = 0, required = 0, filled = 0, cells = 0;
    list.forEach(({ puzzle }) => {
      words += puzzle.words.length;
      required += C.totalRequired(puzzle);
      filled += puzzle.letters.filter(Boolean).length;
      cells += puzzle.width * puzzle.height;
    });
    return { levels: list.length, words, required, filled, cells };
  }

  root.WGStore = {
    PREFIX, available, getMeta, setMeta, markRulesSeen,
    savePuzzle, getPuzzle, deletePuzzle,
    saveAnswer, getAnswer,
    saveProgress, getProgress, clearProgress,
    listPuzzles, importPuzzle, importAnswer,
    seedDemoLevels, exportPuzzle, exportAnswer, stats,
    uniqueId
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
