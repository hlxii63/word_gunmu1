/* 字格 · 试玩页（不读取答案文件，验证只依据数学条件） */
(function () {
  'use strict';

  const C = window.WGCore;
  const S = window.WGStore;
  const UI = window.WGUI;
  const API = window.WGAPI;

  const state = {
    puzzle: null,
    found: {},             // wordId -> [path]
    draft: [],
    selectedWordId: null,
    startedAt: null,
    baseElapsed: 0,
    timerId: null,
    finished: false,
    completedShown: false,
    restored: false,
    lastFoundKey: '',
    badStep: null,
    demo: null,
    demoTimer: null,
    zoom: 1,
    baseCell: 56,
    focusCell: null,
    collapsedCategories: new Set(),
    community: null,
    me: null,
    stats: null,
    answers: null,
    answerVisible: false,
    answerWordId: null,
    preview: null,
    personal: {},
    verifying: false
  };

  let els = {};

  document.addEventListener('DOMContentLoaded', boot);

  async function boot() {
    const communityId = UI.getParam('community') || UI.getParam('c');
    if (communityId) {
      if (!await WGHost.member()) return;
      try {
        await bootCommunity(communityId);
      } catch (err) {
        showEmpty(err.message || '社区关卡读取失败。');
      }
      return;
    }
    const id = UI.getParam('id');
    if (!id) return showEmpty('没有指定关卡 id。请从关卡库进入，或导入一份题目 JSON。');
    const puzzle = S.getPuzzle(id);
    if (!puzzle) return showEmpty('没有找到这个关卡，可能已被删除。');
    if (!puzzle.words.length) return showEmpty('这个关卡还没有添加单词。请先回到编辑器完成出题。');
    state.puzzle = puzzle;
    cacheEls();
    bindEvents();
    restoreProgress();
    if (!state.selectedWordId) state.selectedWordId = firstIncompleteWord() ? firstIncompleteWord().id : null;
    renderAll();
    requestAnimationFrame(fitBoard);
    document.title = puzzle.name + ' · 试玩 · 字格 Word Gunmu';

    if (!S.available()) UI.toast('浏览器不允许本地存储，本局进度可能无法保留。', 'warn', 5000);
    if (state.restored) {
      setTimeout(() => {
        if (allComplete()) UI.toast('已恢复上次通关的进度。', 'info', 3000);
        else UI.toast('已恢复上次的进度。', 'success', 2400);
      }, 500);
    }

    setTimeout(afterBoot, 380);
  }

  async function bootCommunity(id) {
    state.community = { id };
    const [me, data] = await Promise.all([API.me(), API.getLevel(id)]);
    state.me = me;
    state.community = data.level;
    state.stats = data.level.stats;
    const puzzle = C.normalizePuzzle(data.level.puzzle);
    puzzle.id = data.level.id;
    puzzle.name = data.level.title;
    state.puzzle = puzzle;
    cacheEls();
    bindEvents();

    document.body.classList.add('community-game');
    document.getElementById('backCommunity').hidden = false;
    els.restartBtn.hidden = true;
    let progress = data.myProgress;
    try {
      const started = await API.startLevel(id);
      state.stats = started.stats;
      progress = started.progress;
    } catch (err) {
      UI.toast(err.message || '进度同步失败。', 'warn', 4200);
    }
    state.baseElapsed = progress?.elapsedMs || 0;
    applyShared(state.stats, progress);
    renderAll();
    renderCommunityPanel();
    setInterval(refreshShared, 15000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshShared(); });
    document.getElementById('closeShared').onclick = () => previewAnswer(null);
    if (state.community.canViewAnswers) {
      els.authorAnswersBtn.hidden = false;
      if (UI.getParam('answers') === '1') loadAnswers();
    }
    requestAnimationFrame(fitBoard);
    document.title = state.community.title + ' · 社区试玩 · 字格 Word Gunmu';

  }

  function cacheEls() {
    els = {
      content: document.getElementById('playContent'),
      empty: document.getElementById('emptyState'),
      emptyMessage: document.getElementById('emptyMessage'),
      title: document.getElementById('playTitle'),
      meta: document.getElementById('playMeta'),
      condText: document.getElementById('condText'),
      condExtra: document.getElementById('condExtra'),
      timerText: document.getElementById('timerText'),
      timerBox: document.getElementById('timerBox'),
      boardCard: document.getElementById('boardCard'),
      boardViewport: document.getElementById('boardViewport'),
      board: document.getElementById('board'),
      boardCells: document.getElementById('boardCells'),
      boardSvg: document.getElementById('boardSvg'),
      boardSizeChip: document.getElementById('playSizeChip'),
      progressChip: document.getElementById('playProgressChip'),
      demoChip: document.getElementById('demoChip'),
      zoomInBtn: document.getElementById('zoomInBtn'),
      zoomOutBtn: document.getElementById('zoomOutBtn'),
      zoomValue: document.getElementById('zoomValue'),
      targetWord: document.getElementById('targetWord'),
      targetCaption: document.getElementById('targetCaption'),
      undoBtn: document.getElementById('undoStepBtn'),
      clearBtn: document.getElementById('clearPathBtn'),
      verifyBtn: document.getElementById('verifyBtn'),
      wordsSub: document.getElementById('wordsSub'),
      wordsProgressChip: document.getElementById('wordsProgressChip'),
      wordGrid: document.getElementById('wordGrid'),
      rulesBtn: document.getElementById('rulesBtn'),
      lettersBtn: document.getElementById('lettersBtn'),
      restartBtn: document.getElementById('restartBtn'),
      communityPanel: document.getElementById('communityPanel'),
      authorAnswersBtn: document.getElementById('authorAnswersBtn'),
      authorPanel: document.getElementById('authorPanel'),
      authorWordList: document.getElementById('authorWordList'),
      hideAnswersBtn: document.getElementById('hideAnswersBtn')
    };
    els.content.hidden = false;
  }

  function showEmpty(message) {
    const content = document.getElementById('playContent');
    const empty = document.getElementById('emptyState');
    if (content) content.hidden = true;
    if (empty) empty.hidden = false;
    const msg = document.getElementById('emptyMessage');
    if (msg) msg.textContent = message;
    const icon = empty && empty.querySelector('.empty-icon');
    if (icon) icon.innerHTML = UI.icon('search', 26);
    const importBtn = document.getElementById('emptyImportBtn');
    if (importBtn) {
      importBtn.addEventListener('click', async () => {
        const file = await UI.pickTextFile();
        if (!file) return;
        try {
          const data = JSON.parse(file.text);
          const res = S.importPuzzle(data);
          UI.toast('题目已导入，正在打开…', 'success', 1800);
          setTimeout(() => {
            location.href = 'play.html?id=' + encodeURIComponent(res.puzzle.id);
          }, 250);
        } catch (err) {
          UI.toast('导入失败：' + (err.message || err), 'error', 4800);
        }
      });
    }
  }

  function bindEvents() {
    els.wordGrid.addEventListener('click', event => {
      const toggle = event.target.closest('[data-act="toggle-category"]');
      if (toggle) {
        const name = String(toggle.dataset.category || '');
        if (state.collapsedCategories.has(name)) state.collapsedCategories.delete(name);
        else state.collapsedCategories.add(name);
        renderWords();
        return;
      }
      const card = event.target.closest('.word-card');
      if (!card || state.verifying) return;
      const word = state.puzzle.words.find(w => w.id === card.dataset.word);
      if (!word) return;
      if (state.answerVisible && state.answers) {
        showAnswerForWord(word);
        return;
      }
      if (state.community) {
        const q = state.byWord.get(word.id)[Number(card.dataset.index)];
        const path = foundPaths(word.id)[q.index];
        if (path) return previewAnswer({...q, path});
        if (state.preview) {
          previewAnswer(null);
          if (word.id === state.selectedWordId) return;
        }
      }
      if (isWordComplete(word)) {
        UI.toast('「' + word.text + '」已经完成了。' + (state.community && state.community.canViewAnswers ? '点顶部的「标答」可以对照答案。' : ''), 'info', 2400);
        return;
      }
      selectWord(word.id);
    });

    els.boardCells.addEventListener('click', event => {
      const cell = event.target.closest('.cell');
      if (!cell) return;
      state.focusCell = { x: Number(cell.dataset.x), y: Number(cell.dataset.y) };
      onCellClick(Number(cell.dataset.x), Number(cell.dataset.y));
    });

    els.undoBtn.addEventListener('click', () => {
      if (!state.draft.length) return;
      cancelDemo();
      state.draft.pop();
      state.badStep = null;
      renderBoard();
      renderTarget();
    });
    els.clearBtn.addEventListener('click', () => {
      if (!state.draft.length) return;
      cancelDemo();
      state.draft = [];
      state.badStep = null;
      renderBoard();
      renderTarget();
    });
    els.verifyBtn.addEventListener('click', verify);
    els.zoomInBtn.addEventListener('click', () => setZoom(state.zoom + 0.15));
    els.zoomOutBtn.addEventListener('click', () => setZoom(state.zoom - 0.15));
    els.rulesBtn.addEventListener('click', () => WGRules.show({ mode: 'play' }));
    els.lettersBtn.addEventListener('click', openLettersModal);
    els.restartBtn.addEventListener('click', restart);
    if (els.authorAnswersBtn) els.authorAnswersBtn.addEventListener('click', toggleAnswers);
    if (els.hideAnswersBtn) els.hideAnswersBtn.addEventListener('click', hideAnswers);
    if (els.authorWordList) {
      els.authorWordList.addEventListener('click', event => {
        const btn = event.target.closest('[data-answer-word]');
        if (!btn) return;
        const word = wordById(btn.dataset.answerWord);
        if (word) showAnswerForWord(word);
      });
    }

    window.addEventListener('resize', UI.debounce(fitBoard, 160));
    window.addEventListener('pagehide', saveProgress);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') saveProgress();
    });
    window.addEventListener('pageshow', event => {
      if (event.persisted && !state.finished && !allComplete() && (state.baseElapsed > 0 || state.draft.length)) {
        startTimer();
      }
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        if (document.querySelector('dialog[open]')) return;
        if (state.draft.length) {
          state.draft = [];
          state.badStep = null;
          renderBoard();
          renderTarget();
        }
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 首次进入 / 演示
   * ------------------------------------------------------------------ */

  function afterBoot() {
    if (!S.getMeta().rulesSeen) {
      WGRules.show({ mode: 'play', onClose: afterRules });
    } else {
      afterRules();
    }
  }

  function afterRules() {
    if (state.restored) return;
    if (allComplete()) return;
    setTimeout(runDemo, 260);
  }

  async function runDemo() {
    if (state.restored || state.demo || state.finished) return;
    if (state.draft.length) return;
    let demo = null;
    try {
      demo = C.findDemoPath(state.puzzle, { timeMs: 420 });
    } catch (_) {
      demo = null;
    }
    if (!demo || !demo.path || document.querySelector('dialog[open]')) return;
    if (state.restored || state.draft.length) return;
    state.demo = { word: demo.word, path: demo.path };
    els.demoChip.hidden = false;
    renderBoard();
    clearTimeout(state.demoTimer);
    state.demoTimer = setTimeout(() => {
      cancelDemo();
    }, 4800);
    if (!UI.prefersReducedMotion()) {
      UI.toast('演示：' + demo.word.text + ' 的一种连法。它不计入你的进度。', 'info', 3200);
    }
  }

  function cancelDemo() {
    if (!state.demo) return;
    clearTimeout(state.demoTimer);
    state.demo = null;
    state.demoTimer = null;
    if (els.demoChip) els.demoChip.hidden = true;
    if (state.puzzle) renderBoard();
  }

  /* ------------------------------------------------------------------ *
   * 进度与计时
   * ------------------------------------------------------------------ */

  function startTimer() {
    if (state.finished || state.timerId) return;
    state.startedAt = Date.now();
    state.timerId = setInterval(renderTimer, 1000);
    renderTimer();
  }

  function elapsed() {
    return state.baseElapsed + (state.startedAt ? Date.now() - state.startedAt : 0);
  }

  function stopTimer() {
    if (state.startedAt) {
      state.baseElapsed = elapsed();
      state.startedAt = null;
    }
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
    renderTimer();
  }

  function renderTimer() {
    if (!els.timerText) return;
    els.timerText.textContent = C.formatDuration(elapsed());
    if (els.timerBox) {
      els.timerBox.classList.toggle('running', !!state.startedAt);
    }
  }

  function saveProgress() {
    if (!state.puzzle) return;
    if (state.community) {
      if (!state.me || state.me.status !== 'active') return;
      if (!state.restored && !totalFoundPaths() && !state.startedAt && !state.baseElapsed) return;
      API.saveElapsed(state.community.id, elapsed()).catch(() => { /* keepalive, best effort */ });
      return;
    }
    try {
      S.saveProgress(state.puzzle.id, {
        puzzleId: state.puzzle.id,
        puzzleUpdatedAt: (state.puzzle.meta && state.puzzle.meta.updatedAt) || '',
        found: state.found,
        elapsedMs: elapsed(),
        completed: allComplete(),
        updatedAt: C.nowIso()
      });
    } catch (_) { /* ignore */ }
  }

  function restoreProgress() {
    const saved = S.getProgress(state.puzzle.id);
    if (!saved) return;
    const savedStamp = saved.puzzleUpdatedAt || '';
    const currentStamp = (state.puzzle.meta && state.puzzle.meta.updatedAt) || '';
    if (savedStamp && currentStamp && savedStamp !== currentStamp) return;
    const found = {};
    let count = 0;
    state.puzzle.words.forEach(word => {
      const list = saved.found && Array.isArray(saved.found[word.id]) ? saved.found[word.id] : [];
      const seen = new Set();
      const valid = [];
      list.slice(0, word.repeat).forEach(path => {
        if (!Array.isArray(path)) return;
        const check = C.validatePath({
          letters: state.puzzle.letters, W: state.puzzle.width, H: state.puzzle.height,
          condition: C.wordCondition(state.puzzle, word), wrap: C.wordWrap(state.puzzle, word),
          word: word.text, path
        });
        if (!check.ok) return;
        const key = C.pathKey(path);
        if (seen.has(key)) return;
        seen.add(key);
        valid.push(path);
      });
      if (valid.length) {
        found[word.id] = valid;
        count += valid.length;
      }
    });
    state.found = found;
    state.baseElapsed = Math.max(0, Number(saved.elapsedMs) || 0);
    state.restored = count > 0 || state.baseElapsed > 0;
    state.selectedWordId = firstIncompleteWord() ? firstIncompleteWord().id : null;
    if (state.restored && !allComplete()) startTimer();
    if (allComplete() && state.restored) {
      state.finished = true;
      state.completedShown = true;
      stopTimer();
      saveProgress();
    }
  }

  function applyShared(stats, progress) {
    state.stats = stats;
    if (progress) state.personal = progress.found || {};
    state.byWord = new Map();
    const found = Object.create(null);
    for (const q of stats.words) {
      if (!state.byWord.has(q.wordId)) state.byWord.set(q.wordId, []);
      state.byWord.get(q.wordId).push(q);
      if (q.solver) (found[q.wordId] ||= []).push(q.path || []);
    }
    if (state.community.isOwner) {
      for (const word of state.puzzle.words) {
        const paths = found[word.id] ||= [];
        for (const line of state.personal[word.id] || []) {
          if (paths.length < word.repeat && !paths.some(p => C.pathsEqual(p, line))) paths.push(line);
        }
      }
    }
    state.found = found;
    const selected = wordById(state.selectedWordId);
    if (!selected || isWordComplete(selected)) {
      state.selectedWordId = firstIncompleteWord()?.id || null;
      state.draft = [];
    }
    state.finished = allComplete();
    if (state.finished) stopTimer();
  }

  let refreshing = false;
  async function refreshShared() {
    if (document.hidden || state.verifying || refreshing) return;
    refreshing = true;
    const before = state.stats;
    try {
      const {stats} = await API.getStats(state.community.id);
      if (state.verifying || state.stats !== before) return;
      if (stats.totalFound !== before.totalFound) {
        applyShared(stats);
        renderAll();
      } else state.stats = stats;
      renderCommunityPanel();
    } catch (_) { /* 网络恢复后继续同步 */ }
    finally { refreshing = false; }
  }

  function previewAnswer(q) {
    state.preview = q;
    const panel = document.getElementById('sharedAnswer');
    panel.hidden = !q;
    if (q) {
      document.getElementById('sharedName').textContent = q.text + ' · ' + (q.solver?.displayName || '作者试玩') + (q.example ? ' · 历史示例' : '');
      document.getElementById('sharedPath').textContent = UI.pathLabel(q.path) || '历史连线未保存';
      UI.scrollToEl(els.boardCard, 108);
    }
    renderBoard();
    renderWords();
    renderTarget();
  }

  /* ------------------------------------------------------------------ *
   * 查询
   * ------------------------------------------------------------------ */

  function wordById(id) {
    return state.puzzle.words.find(w => w.id === id) || null;
  }

  function foundPaths(wordId) {
    return state.found[wordId] || [];
  }

  function isWordComplete(word) {
    return foundPaths(word.id).length >= word.repeat;
  }

  function allComplete() {
    return state.puzzle.words.every(isWordComplete);
  }

  function firstIncompleteWord() {
    return state.puzzle.words.find(w => !isWordComplete(w)) || null;
  }

  function completeWordCount() {
    return state.puzzle.words.filter(isWordComplete).length;
  }

  function totalFoundPaths() {
    return Object.values(state.found).reduce((n, list) => n + list.length, 0);
  }

  /* ------------------------------------------------------------------ *
   * 渲染
   * ------------------------------------------------------------------ */

  function renderAll() {
    renderHead();
    renderBoard();
    renderWords();
    renderTarget();
    renderTimer();
    renderAuthorPanel();
  }

  function renderHead() {
    const p = state.puzzle;
    const wrapCount = p.words.filter(w => C.wordWrap(p, w)).length;
    const anyWrap = wrapCount > 0;
    const wrapChip = wrapCount === p.words.length ? '可穿越边界' : '部分单词可穿越';
    els.title.innerHTML = UI.escapeHtml(p.name);
    if (state.community) {
      const author = state.community.author;
      els.meta.innerHTML = (author.id ? '<a href="player.html?id=' + encodeURIComponent(author.id) + '">作者 ' + UI.escapeHtml(author.displayName) + '</a>' : '作者待绑定') +
        '<span>难度 ' + p.difficulty + '</span><span>' + p.width + ' × ' + p.height + '</span>' +
        (state.community.isOwner ? '<span>作者试玩不计首解</span>' : '');
      return;
    }
    const categories = C.categoriesInOrder(p);
    els.meta.innerHTML =
      '<span class="chip accent">难度 ' + (Number.isInteger(p.difficulty) ? p.difficulty : Number(p.difficulty).toFixed(1)) + '</span>' +
      '<span class="chip mono">' + p.width + ' × ' + p.height + '</span>' +
      '<span class="chip">' + p.words.length + ' 个单词</span>' +
      (state.community ? '<span class="chip accent">共享进度</span>' : '') +
      (state.community ? '<a class="chip ghost" href="player.html?id=' + encodeURIComponent(state.community.author.id) + '">作者 ' + UI.escapeHtml(state.community.author.displayName) + '</a>' : '') +
      (anyWrap ? '<span class="chip gold">' + UI.icon('refresh', 12) + wrapChip + '</span>' : '') +
      categories.slice(0, 3).map(c => '<span class="chip ghost">' + UI.escapeHtml(c) + '</span>').join('');
    els.condText.innerHTML = '每个单词有<strong>各自的距离条件</strong>，选中单词后会显示在这里。';
    els.condExtra.innerHTML =
      '<span class="chip accent">必须连成直线</span>' +
      (anyWrap ? '<span class="chip gold">' + (wrapCount === p.words.length ? '边界可穿越' : '部分单词可穿越') + '</span>' : '') +
      '<span class="chip ghost">n = √(Δx² + Δy²)</span>';
    els.boardSizeChip.textContent = p.width + ' × ' + p.height;
    updateProgressChips();
  }

  function updateProgressChips() {
    if (state.community) {
      const {totalFound, required} = state.stats;
      els.progressChip.textContent = '已解 ' + totalFound + ' / ' + required;
      els.wordsProgressChip.hidden = true;
      els.wordsSub.textContent = totalFound ? '点已解小题查看连线，点未解小题继续挑战。' : '选择小题后，在棋盘上依次点击字母。';
      return;
    }
    const done = completeWordCount();
    const total = state.puzzle.words.length;
    els.progressChip.textContent = done + ' / ' + total + ' 词';
    els.progressChip.className = 'chip ' + (done === total ? 'green' : '');
    if (els.wordsProgressChip) {
      els.wordsProgressChip.textContent = done + ' / ' + total;
      els.wordsProgressChip.className = 'chip ' + (done === total ? 'green' : 'accent');
    }
    if (els.wordsSub) {
      els.wordsSub.textContent = done + ' / ' + total + ' 词完成 · 共找到 ' + totalFoundPaths() + ' 条连线';
    }
    els.wordsSub.dataset.progress = String(done);
  }

  function renderBoard() {
    const p = state.puzzle;
    const hadFocus = document.activeElement && document.activeElement.classList &&
      document.activeElement.classList.contains('cell');
    const focusX = hadFocus ? Number(document.activeElement.dataset.x) : (state.focusCell ? state.focusCell.x : null);
    const focusY = hadFocus ? Number(document.activeElement.dataset.y) : (state.focusCell ? state.focusCell.y : null);

    els.board.style.setProperty('--cols', p.width);
    els.board.style.setProperty('--rows', p.height);
    els.boardSvg.setAttribute('viewBox', '0 0 ' + p.width + ' ' + p.height);
    applyZoom();

    const foundCells = new Set();
    Object.keys(state.found).forEach(wordId => {
      (state.found[wordId] || []).forEach(path => {
        path.forEach(([x, y]) => foundCells.add(x + ',' + y));
      });
    });
    if (state.preview) {
      foundCells.clear();
      state.preview.path.forEach(([x,y]) => foundCells.add(x + ',' + y));
    }
    const draftSet = new Set((state.preview ? [] : state.draft).map(([x, y]) => x + ',' + y));
    const demoSet = new Set(state.demo ? state.demo.path.map(([x, y]) => x + ',' + y) : []);
    const lastCells = new Set();
    if (state.lastFoundKey) {
      Object.keys(state.found).forEach(wordId => {
        (state.found[wordId] || []).forEach(path => {
          if (C.pathKey(path) === state.lastFoundKey) path.forEach(([x, y]) => lastCells.add(x + ',' + y));
        });
      });
    }

    let html = '';
    for (let y = 0; y < p.height; y++) {
      for (let x = 0; x < p.width; x++) {
        const ch = p.letters[y * p.width + x] || '';
        const key = x + ',' + y;
        const classes = ['cell'];
        if ((x + y) % 2) classes.push('alt');
        if (!ch) classes.push('is-empty');
        if (foundCells.has(key)) classes.push('in-found');
        if (draftSet.has(key)) classes.push('in-path');
        if (demoSet.has(key)) classes.push('in-demo');
        if (lastCells.has(key)) classes.push('pop');
        html += '<button class="' + classes.join(' ') + '" type="button" role="gridcell" data-x="' + x + '" data-y="' + y + '" ' +
          'aria-label="' + UI.cellName(x, y) + (ch ? ' ' + ch : ' 空格') + '">' + UI.escapeHtml(ch) + '</button>';
      }
    }
    els.boardCells.innerHTML = html;
    els.boardSvg.innerHTML = buildSvg();
    els.demoChip.hidden = !state.demo;

    if (hadFocus && focusX !== null && focusY !== null) {
      const cell = els.boardCells.querySelector('.cell[data-x="' + focusX + '"][data-y="' + focusY + '"]');
      if (cell) cell.focus({ preventScroll: true });
    }
  }

  function pathD(path, wrap) {
    if (!path || path.length < 2) return '';
    const p = state.puzzle;
    let d = '';
    for (let i = 0; i + 1 < path.length; i++) {
      const [x1, y1] = path[i];
      const [x2, y2] = path[i + 1];
      const segs = C.lineSegments({ x: x1, y: y1 }, { x: x2, y: y2 }, p.width, p.height, wrap);
      segs.forEach(s => {
        d += 'M' + r4(s.x1) + ' ' + r4(s.y1) + 'L' + r4(s.x2) + ' ' + r4(s.y2);
      });
    }
    return d;
  }

  function r4(n) { return Math.round(n * 10000) / 10000; }

  function buildSvg() {
    const p = state.puzzle;
    if (state.preview) {
      const d = pathD(state.preview.path, C.wordWrap(p, state.preview.wordId));
      return d ? '<path class="line line-found preview-line" d="' + d + '"></path>' : '';
    }
    const parts = [];
    Object.keys(state.found).forEach(wordId => {
      const word = wordById(wordId);
      const wrap = word ? C.wordWrap(p, word) : false;
      (state.found[wordId] || []).forEach(path => {
        const d = pathD(path, wrap);
        if (!d) return;
        const key = C.pathKey(path);
        const animate = key === state.lastFoundKey;
        parts.push('<path class="line line-found' + (animate ? ' line-animate' : '') + '" ' +
          (animate ? 'pathLength="1" style="--len:1;animation-duration:.65s"' : '') +
          ' d="' + d + '"></path>');
      });
    });
    if (state.answerVisible && state.answers && state.answers.solutions) {
      Object.keys(state.answers.solutions).forEach(wordId => {
        const foundKeys = new Set((state.found[wordId] || []).map(path => C.pathKey(path)));
        const answerWord = wordById(wordId);
        const answerWrap = answerWord ? C.wordWrap(p, answerWord) : false;
        (state.answers.solutions[wordId] || []).forEach(path => {
          const d = pathD(path, answerWrap);
          if (!d) return;
          const selected = state.answerWordId === wordId;
          const found = foundKeys.has(C.pathKey(path));
          parts.push('<path class="line line-solution' + (found ? ' solution-found' : '') + (selected ? ' solution-selected' : '') +
            '" data-answer-word="' + UI.escapeHtml(wordId) + '" d="' + d + '"></path>');
        });
      });
    }
    if (state.draft.length > 1) {
      const d = pathD(state.draft, C.wordWrap(p, state.selectedWordId));
      if (d) parts.push('<path class="line line-draft" d="' + d + '"></path>');
      state.draft.forEach(([x, y]) => {
        parts.push('<circle class="line-dot" cx="' + (x + 0.5) + '" cy="' + (y + 0.5) + '" r=".05"></circle>');
      });
    }
    if (state.badStep && Date.now() < state.badStep.until) {
      const segs = C.lineSegments(
        { x: state.badStep.from[0], y: state.badStep.from[1] },
        { x: state.badStep.to[0], y: state.badStep.to[1] },
        p.width, p.height, C.wordWrap(p, state.selectedWordId)
      );
      let d = '';
      segs.forEach(s => { d += 'M' + r4(s.x1) + ' ' + r4(s.y1) + 'L' + r4(s.x2) + ' ' + r4(s.y2); });
      if (d) parts.push('<path class="line line-bad" d="' + d + '"></path>');
    }
    if (state.demo) {
      const d = pathD(state.demo.path, C.wordWrap(p, state.demo.word));
      if (d) {
        parts.push('<path class="line line-demo line-animate" pathLength="1" style="--len:1;animation-duration:2.4s" d="' + d + '"></path>');
        state.demo.path.forEach(([x, y]) => {
          parts.push('<circle class="line-dot demo" cx="' + (x + 0.5) + '" cy="' + (y + 0.5) + '" r=".05"></circle>');
        });
      }
    }
    return parts.join('');
  }

  function questionCards(word) {
    const paths = foundPaths(word.id);
    const condition = UI.escapeHtml(C.describeCondition(C.wordCondition(state.puzzle, word)));
    return state.byWord.get(word.id).map(q => {
      const done = !!paths[q.index];
      const selected = state.preview ? state.preview.id === q.id : word.id === state.selectedWordId && q.index === paths.length;
      const status = q.solver ? '首解 · ' + UI.escapeHtml(q.solver.displayName) : done ? '作者试玩' : q.index > paths.length ? '待解 · 按顺序编号' : '待破解';
      return `<button class="word-card selectable${done ? ' complete' : ''}${selected ? ' selected' : ''}" type="button" data-word="${UI.escapeHtml(word.id)}" data-index="${q.index}">
        <span class="question-top"><strong>${UI.escapeHtml(q.text)}</strong><span>${done ? '查看答案' : selected ? '当前目标' : ''}</span></span>
        <span class="question-info">${condition}${C.wordWrap(state.puzzle, word) ? ' · 穿越' : ''}</span>
        <span class="question-info">${status}</span></button>`;
    }).join('');
  }

  function renderWords() {
    const p = state.puzzle;
    const selected = state.selectedWordId;
    const groups = C.groupWordsByCategory(p);
    els.wordGrid.innerHTML = '<div class="word-groups">' + groups.map(group => {
      const collapsed = state.collapsedCategories.has(group.name);
      const totalRequired = group.words.reduce((sum, w) => sum + w.repeat, 0);
      const doneRequired = group.words.reduce((sum, w) => {
        return sum + Math.min(w.repeat, foundPaths(w.id).length);
      }, 0);
      const pct = totalRequired ? Math.round((doneRequired / totalRequired) * 100) : 0;
      const cards = group.words.map(word => {
        if (state.community) return questionCards(word);
        const paths = foundPaths(word.id);
        const done = paths.length >= word.repeat;
        const count = Math.min(paths.length, word.repeat);
        const wordPct = Math.min(100, Math.round((paths.length / word.repeat) * 100));
        const textStyle = wordPct > 0 ? ' style="background-image:linear-gradient(90deg, var(--green) ' + wordPct + '%, var(--ink) ' + wordPct + '%)"' : '';
        const classes = ['word-card', 'selectable'];
        if (word.id === selected) classes.push('selected');
        if (done) classes.push('complete');
        if (state.answerVisible) classes.push('answer-mode');
        if (word.id === state.answerWordId) classes.push('answer-focus');
        const dots = word.repeat <= 8
          ? '<span class="progress-dots">' + Array.from({ length: word.repeat }, (_, i) => '<i class="' + (i < paths.length ? 'on' : '') + '"></i>').join('') + '</span>'
          : '';
        const answerCount = state.answerVisible && state.answers && state.answers.solutions &&
          Array.isArray(state.answers.solutions[word.id])
          ? state.answers.solutions[word.id].length : 0;
        const answerChip = answerCount ? '<span class="chip gold">标答 ' + answerCount + ' 条</span>' : '';
        return '<button class="' + classes.join(' ') + '" type="button" data-word="' + UI.escapeHtml(word.id) + '" aria-label="' +
            UI.escapeHtml(word.text + (done ? '，已完成' : '，' + count + ' / ' + word.repeat) + (state.answerVisible ? '，点击查看标答' : '')) + '">' +
          '<div class="word-card-main">' +
            '<div style="min-width:0">' +
              '<div class="' + (wordPct ? 'word-text' : 'word-text plain') + '"' + textStyle + '>' + UI.escapeHtml(word.text) + '</div>' +
              '<div class="word-meta">' +
                '<span class="chip ghost cond-chip" title="此单词的距离条件">' + UI.escapeHtml(C.describeCondition(C.wordCondition(p, word))) + '</span>' +
                (C.wordWrap(p, word) ? '<span class="chip gold" title="这个单词可以穿越边界">穿越</span>' : '') +
                (word.repeat > 1 ? '<span class="chip gold">需找 ' + word.repeat + ' 次</span>' : '') +
                answerChip +
                (done ? '<span class="chip green">' + UI.icon('check', 11) + '完成</span>' : '') +
              '</div>' +
            '</div>' +
            '<div class="word-progress">' +
              '<span class="word-fraction"><strong>' + count + '</strong> / ' + word.repeat + '</span>' +
              dots +
              (done ? '<span class="word-check">' + UI.icon('check', 15) + '</span>' : '') +
            '</div>' +
          '</div>' +
        '</button>';
      }).join('');
      return '<section class="word-group' + (collapsed ? ' collapsed' : '') + '" data-group="' + UI.escapeHtml(group.name) + '">' +
        '<div class="word-group-head">' +
          '<button class="word-group-toggle" type="button" data-act="toggle-category" data-category="' + UI.escapeHtml(group.name) + '" aria-expanded="' + String(!collapsed) + '">' +
            '<span class="group-chevron">' + UI.icon('chevronDown', 14) + '</span>' +
            '<span class="word-group-title">' + (group.name ? UI.escapeHtml(group.name) : '<span class="muted">未分类</span>') + '</span>' +
            '<span class="chip ghost">' + (state.community ? totalRequired : group.words.length) + ' 题</span>' +
          '</button>' +
          '<div class="word-group-progress" title="' + doneRequired + ' / ' + totalRequired + ' 次连线">' +
            '<div class="word-group-bar"><i style="width:' + pct + '%"></i></div>' +
            '<span class="mono">' + doneRequired + ' / ' + totalRequired + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="word-grid"' + (collapsed ? ' hidden' : '') + '>' + cards + '</div>' +
      '</section>';
    }).join('') + '</div>';
    updateProgressChips();
  }

  function ensureCategoryOpen(word) {
    if (!word) return;
    state.collapsedCategories.delete(C.categoryName(word));
  }

  function renderConditionBanner(word) {
    if (state.community && !word) {
      els.condText.textContent = state.stats.completed ? '社区已全部破解，点击下方小题查看答案。' : '作者试玩已完成。';
      return;
    }
    if (!word) {
      els.condText.innerHTML = '每个单词有<strong>各自的距离条件</strong>，选中单词后会显示在这里。';
      return;
    }
    els.condText.innerHTML = '「<strong>' + UI.escapeHtml(state.preview?.text || (state.community ? C.questionName(word, foundPaths(word.id).length) : word.text)) + '</strong>」每步距离需满足 ' +
      '<span class="mono">' + UI.escapeHtml(C.describeCondition(C.wordCondition(state.puzzle, word))) + '</span>' +
      (C.wordWrap(state.puzzle, word) ? '，<span class="chip gold" style="height:19px;font-size:10px">可穿越边界</span>' : '');
  }

  function renderTarget() {
    const word = wordById(state.selectedWordId);
    if (state.community) {
      els.targetWord.parentElement.hidden = !!state.preview || state.finished;
      if (state.preview) return renderConditionBanner(wordById(state.preview.wordId));
    }
    renderConditionBanner(word);
    els.targetWord.innerHTML = '';
    if (!word) {
      const remaining = firstIncompleteWord();
      if (!remaining && allComplete()) {
        els.targetWord.textContent = '全部完成';
        els.targetCaption.textContent = '所有单词都已找齐，查看通关结算吧。';
      } else {
        els.targetWord.textContent = '选择一个单词';
        els.targetCaption.textContent = '从下方题目列表中选择目标。';
      }
      els.undoBtn.disabled = true;
      els.clearBtn.disabled = true;
      els.verifyBtn.disabled = true;
      els.verifyBtn.classList.remove('ready');
      return;
    }
    if (word.id !== state.selectedWordId) {
      state.selectedWordId = word.id;
    }
    const done = isWordComplete(word);
    const pathLen = state.draft.length;
    const letters = word.text.split('').map((ch, i) => {
      if (i < pathLen) return '<span class="letter-done">' + ch + '</span>';
      if (i === pathLen && !done) return '<span class="letter-now">' + ch + '</span>';
      return '<span class="letter-todo">' + ch + '</span>';
    }).join(' ');
    els.targetWord.innerHTML = letters;
    const found = foundPaths(word.id).length;
    if (done) {
      els.targetCaption.textContent = '这个单词已完成' + (found < word.repeat ? '…' : '，选择下一个目标吧。');
    } else if (pathLen === 0) {
      els.targetCaption.textContent = '从首字母「' + word.text[0] + '」开始 · ' + (word.repeat > 1 ? '第 ' + (found + 1) + '/' + word.repeat + ' 次 · ' : '') + '沿同一条直线连接 ' + word.text.length + ' 格';
    } else if (pathLen < word.text.length) {
      els.targetCaption.textContent = '下一格：' + word.text[pathLen] + ' · 已连 ' + pathLen + ' / ' + word.text.length + ' 格 · 不能转弯';
    } else {
      els.targetCaption.textContent = '已连满 ' + word.text.length + ' 格，点击「验证」检查距离。';
    }
    els.undoBtn.disabled = done || !pathLen;
    els.clearBtn.disabled = done || !pathLen;
    els.verifyBtn.disabled = done || !pathLen;
    els.verifyBtn.classList.toggle('ready', !done && pathLen === word.text.length);
  }

  /* ------------------------------------------------------------------ *
   * 交互
   * ------------------------------------------------------------------ */

  function selectWord(wordId) {
    const word = wordById(wordId);
    if (!word || isWordComplete(word)) return;
    cancelDemo();
    ensureCategoryOpen(word);
    state.selectedWordId = wordId;
    state.draft = [];
    state.badStep = null;
    renderAll();
    if (window.innerWidth < 820) {
      UI.scrollToEl(els.boardCard, 108);
    }
  }

  function onCellClick(x, y) {
    if (state.preview || state.verifying) return;
    cancelDemo();
    if (state.finished || allComplete()) {
      UI.toast(state.community ? '点下方已解题目查看答案。' : '所有单词都已完成，可以重新开始或返回关卡库。', 'info', 2400);
      return;
    }
    startTimer();
    const p = state.puzzle;
    if (!state.selectedWordId) {
      const ch = (p.letters[y * p.width + x] || '').toUpperCase();
      const word = state.puzzle.words.find(w => !isWordComplete(w) && w.text[0] === ch);
      if (word) {
        state.selectedWordId = word.id;
        state.draft = [];
        renderWords();
        renderTarget();
        UI.toast('已选择「' + word.text + '」。', 'info', 1600);
      } else {
        UI.toast('先在下方选择一个单词，再点击棋盘。', 'warn', 2200);
        return;
      }
    }
    const word = wordById(state.selectedWordId);
    if (!word) return;
    if (isWordComplete(word)) {
      UI.toast('「' + word.text + '」已经完成了，选择其他单词吧。', 'info', 2200);
      return;
    }
    if (state.draft.length >= word.text.length) {
      UI.toast('这条线已经连满，点击「验证」或先撤销。', 'warn', 2200);
      return;
    }
    const idx = state.draft.findIndex(([px, py]) => px === x && py === y);
    if (idx >= 0) {
      if (idx === state.draft.length - 1) state.draft.pop();
      else state.draft = state.draft.slice(0, idx + 1);
      state.badStep = null;
      renderBoard();
      renderTarget();
      return;
    }
    const expected = word.text[state.draft.length];
    const actual = (p.letters[y * p.width + x] || '').toUpperCase();
    if (actual !== expected) {
      UI.toast('下一个字母应是「' + expected + '」，这里是「' + (actual || '空') + '」。', 'error', 2600);
      shakeCell(x, y);
      return;
    }
    if (state.draft.length >= 2) {
      const draftWrap = C.wordWrap(p, word);
      const first = C.stepMetrics(
        { x: state.draft[0][0], y: state.draft[0][1] },
        { x: state.draft[1][0], y: state.draft[1][1] },
        p.width, p.height, draftWrap
      );
      const next = C.stepMetrics(
        { x: state.draft[state.draft.length - 1][0], y: state.draft[state.draft.length - 1][1] },
        { x, y }, p.width, p.height, draftWrap
      );
      if (!C.sameDirection(first, next)) {
        UI.toast('一条单词必须连成直线，不能在这里转弯。', 'error', 3000);
        shakeCell(x, y);
        return;
      }
    }
    state.badStep = null;
    state.draft.push([x, y]);
    renderBoard();
    renderTarget();
    if (state.draft.length === word.text.length) {
      els.verifyBtn.classList.add('ready');
    }
  }

  async function verify() {
    const word = wordById(state.selectedWordId);
    if (!word || state.verifying) return;
    cancelDemo();
    startTimer();
    if (state.draft.length !== word.text.length) {
      UI.toast('还差 ' + (word.text.length - state.draft.length) + ' 个格子。', 'warn', 2200);
      return;
    }
    const res = C.validatePath({
      letters: state.puzzle.letters,
      W: state.puzzle.width,
      H: state.puzzle.height,
      condition: C.wordCondition(state.puzzle, word),
      wrap: C.wordWrap(state.puzzle, word),
      word: word.text,
      path: state.draft
    });
    if (!res.ok) {
      const straightErr = res.errors.find(e => e.kind === 'straight');
      if (straightErr) {
        UI.toast(straightErr.message, 'error', 4000);
        return;
      }
      const first = res.errors[0];
      if (first && first.kind === 'distance' && first.metrics) {
        const step = first.step;
        state.badStep = {
          from: state.draft[step],
          to: state.draft[step + 1],
          until: Date.now() + 1900
        };
        renderBoard();
        setTimeout(() => {
          state.badStep = null;
          renderBoard();
        }, 1950);
      }
      UI.toast(first ? first.message : '这条连线不符合要求。', 'error', 4600);
      return;
    }
    const pathKey = C.pathKey(state.draft);
    if (foundPaths(word.id).some(path => C.pathKey(path) === pathKey)) {
      UI.toast('这条线已经找到过了，换一条吧。', 'warn', 2600);
      state.draft = [];
      renderBoard();
      renderTarget();
      return;
    }
    const path = state.draft.slice();
    if (state.community) {
      state.verifying = true;
      UI.setBusy(els.verifyBtn, true, '验证中');
      try {
        const data = await API.verifyPath(state.community.id, word.id, path, elapsed());
        applyShared(data.stats, data.progress);
        renderCommunityPanel();
      } catch (err) {
        UI.toast(err.message || '这条连线没有通过服务端校验。', 'error', 4600);
        if (err.code === 'duplicate_path' || err.code === 'word_complete') {
          state.draft = [];
          renderBoard();
          renderTarget();
          setTimeout(refreshShared, 0);
        }
        return;
      } finally {
        state.verifying = false;
        UI.setBusy(els.verifyBtn, false);
      }
    } else {
      if (!state.found[word.id]) state.found[word.id] = [];
      state.found[word.id].push(path);
    }
    state.lastFoundKey = pathKey;
    state.draft = [];
    state.badStep = null;
    const count = foundPaths(word.id).length;
    const wordDone = count >= word.repeat;
    if (wordDone && allComplete()) {
      stopTimer();
      state.finished = true;
    }
    if (wordDone && !state.finished) {
      const next = firstIncompleteWord();
      if (next) {
        state.selectedWordId = next.id;
        ensureCategoryOpen(next);
      }
    }
    renderAll();
    if (!state.community) saveProgress();
    if (state.community) {
      UI.toast('找到「' + C.questionName(word, count - 1) + '」！', 'success', 2200);
    } else if (wordDone) {
      UI.toast(word.repeat > 1
        ? '完成「' + word.text + '」' + word.repeat + ' 次！'
        : '找到「' + word.text + '」！', 'success', 2400);
    } else {
      UI.toast('第 ' + count + ' / ' + word.repeat + ' 次找到「' + word.text + '」。', 'success', 2200);
    }
    if (state.finished) {
      setTimeout(showCompletion, 750);
    }
    setTimeout(() => {
      state.lastFoundKey = '';
    }, 900);
  }

  function shakeCell(x, y) {
    const cell = els.boardCells.querySelector('.cell[data-x="' + x + '"][data-y="' + y + '"]');
    if (!cell) return;
    cell.classList.add('shake-cell');
    setTimeout(() => cell.classList.remove('shake-cell'), 400);
  }

  /* ------------------------------------------------------------------ *
   * 通关 / 重开
   * ------------------------------------------------------------------ */

  function showCompletion() {
    if (state.completedShown) return;
    state.completedShown = true;
    const p = state.puzzle;
    const time = C.formatDuration(elapsed());
    const community = !!state.community;
    const callout = community
      ? state.community.isOwner ? '作者试玩不计入社区首解。' : '所有小题均已破解。你可以在题目列表查看每条答案。'
      : '所有判定都由距离条件实时计算，本页没有读取任何答案文件。';
    const body =
      '<div class="complete-screen">' +
        '<div class="complete-badge">' + UI.icon('check', 38) + '</div>' +
        '<h2 class="complete-title">通关</h2>' +
        '<p class="complete-sub">' + UI.escapeHtml(p.name) + '</p>' +
        '<div class="complete-stats">' +
          (community
            ? `<div class="complete-stat"><strong>${state.stats.totalFound} / ${state.stats.required}</strong><span>社区已解</span></div>
               <div class="complete-stat"><strong>${state.stats.contributors.length}</strong><span>首解玩家</span></div>
               <div class="complete-stat"><strong>${state.stats.progressRate}%</strong><span>完成度</span></div>`
            : `<div class="complete-stat"><strong>${time}</strong><span>用时</span></div>
               <div class="complete-stat"><strong>${p.words.length}</strong><span>单词</span></div>
               <div class="complete-stat"><strong>${totalFoundPaths()}</strong><span>连线</span></div>`) +
        '</div>' +
        '<div class="callout callout-info" style="text-align:left">' + UI.icon('info', 17) +
          '<span>' + UI.escapeHtml(callout) + '</span>' +
        '</div>' +
      '</div>';
    const actions = community
      ? [
          { label: '返回社区', primary: true, icon: 'arrowRight', onClick: () => { location.href = 'community.html'; } },
          ...(state.community.canViewAnswers ? [{
            label: '标答对照',
            icon: 'flag',
            onClick: () => { setTimeout(() => loadAnswers(), 80); }
          }] : [])
        ]
      : [
          { label: '再玩一次', onClick: () => { resetGame(); } },
          {
            label: '返回编辑器',
            primary: true,
            icon: 'edit',
            onClick: () => { location.href = 'editor.html?id=' + encodeURIComponent(p.id); }
          },
          { label: '返回关卡库', onClick: () => { location.href = 'index.html'; } }
        ];
    UI.openModal({
      title: community ? (state.community.isOwner ? '作者试玩完成' : '社区已通关') : '全部完成',
      eyebrow: community ? 'Community clear' : 'Level clear',
      body,
      className: 'modal-small',
      dismissable: true,
      actions
    });
  }

  async function restart() {
    if (state.community) {
      const ok = await UI.confirm({
        title: '重新载入本页',
        message: '清空当前页面上的连线并重新载入？',
        detail: '已经保存到社区的全站进度不会被删除。',
        okLabel: '重新载入'
      });
      if (ok) location.reload();
      return;
    }
    const ok = await UI.confirm({
      title: '重新开始',
      message: '清空本关已找到的连线与计时？',
      detail: '本关的本地进度会被清除，题目本身不受影响。',
      danger: true,
      okLabel: '重新开始'
    });
    if (!ok) return;
    resetGame();
    UI.toast('已重新开始。', 'success', 1800);
  }

  function resetGame() {
    stopTimer();
    try { S.clearProgress(state.puzzle.id); } catch (_) { /* ignore */ }
    state.found = {};
    state.draft = [];
    state.finished = false;
    state.completedShown = false;
    state.baseElapsed = 0;
    state.startedAt = null;
    state.lastFoundKey = '';
    state.badStep = null;
    state.demo = null;
    state.restored = false;
    state.selectedWordId = firstIncompleteWord() ? firstIncompleteWord().id : null;
    if (els.demoChip) els.demoChip.hidden = true;
    renderAll();
    requestAnimationFrame(fitBoard);
  }

  /* ------------------------------------------------------------------ *
   * 社区进度与作者标答
   * ------------------------------------------------------------------ */

  function spanText(seconds) {
    if (seconds == null) return '时间未知';
    const s = Math.floor(seconds);
    if (s < 60) return s + ' 秒';
    if (s < 3600) return Math.floor(s / 60) + ' 分 ' + s % 60 + ' 秒';
    if (s < 86400) return Math.floor(s / 3600) + ' 小时 ' + Math.floor(s / 60) % 60 + ' 分';
    return Math.floor(s / 86400) + ' 天 ' + Math.floor(s / 3600) % 24 + ' 小时';
  }

  function renderCommunityPanel() {
    const s = state.stats;
    const order = q => q.order ?? (q.solver ? s.required + 1 : s.required + 2);
    const rows = [...s.words].sort((a,b) => order(a) - order(b));
    const max = Math.max(1, ...rows.map(q => q.survivalSeconds || 0));
    const bars = rows.map(q => {
      const rank = q.order ? '#' + q.order : q.solver ? '历史' : '待解';
      const label = q.solver ? UI.escapeHtml(q.solver.displayName) : '仍在计时';
      const width = (q.survivalSeconds || 0) * 100 / max;
      return `<li class="life-row${q.solver ? '' : ' ongoing'}">
        <span class="life-rank">${rank}</span>
        <div class="life-detail"><div><strong>${UI.escapeHtml(q.text)}</strong><span>${label}</span></div>
        <div class="life-track">${q.survivalSeconds == null ? '' : `<i style="width:${width}%"></i>`}</div></div>
        <span class="life-time">${spanText(q.survivalSeconds)}</span></li>`;
    }).join('');
    els.communityPanel.hidden = false;
    els.communityPanel.innerHTML = `<div class="solve-summary"><h2>首解贡献</h2><strong>已解 ${s.totalFound} / ${s.required} · ${s.progressRate}%</strong></div>
      ${UI.contributionChart(s)}
      <div class="solve-summary"><h2>破解顺序与存活时间</h2></div>
      <p class="small muted">从 ${UI.formatDate(state.community.publishedAt)} 发布起计时，首解后停止。${rows.some(q => q.solver && !q.order) ? '历史题目缺少时间，不参与排序。' : ''}</p>
      <ol class="life-list">${bars}</ol>`;
  }

  function setAnswerButtonLabel(text) {
    if (!els.authorAnswersBtn) return;
    const label = els.authorAnswersBtn.querySelector('.btn-label');
    if (label) label.textContent = text;
  }

  async function toggleAnswers() {
    if (state.preview) previewAnswer(null);
    if (!state.answers) {
      await loadAnswers();
      return;
    }
    state.answerVisible = !state.answerVisible;
    if (!state.answerVisible) state.answerWordId = null;
    setAnswerButtonLabel(state.answerVisible ? '隐藏' : '标答');
    renderBoard();
    renderWords();
    renderAuthorPanel();
  }

  async function loadAnswers() {
    if (!state.community || !state.community.canViewAnswers) return;
    if (state.answers) {
      state.answerVisible = true;
      setAnswerButtonLabel('隐藏');
      renderBoard();
      renderWords();
      renderAuthorPanel();
      return;
    }
    UI.setBusy(els.authorAnswersBtn, true, '读取');
    try {
      const data = await API.getAnswers(state.community.id);
      state.answers = { solutions: data.solutions || {}, checks: data.checks || {} };
      state.answerVisible = true;
      setAnswerButtonLabel('隐藏');
      renderBoard();
      renderWords();
      renderAuthorPanel();
      UI.toast('标答已载入：金色虚线是未找到的标答，绿色虚线已在你进度中。', 'success', 4200);
    } catch (err) {
      UI.toast(err.message || '标答读取失败。', 'error', 4600);
    } finally {
      UI.setBusy(els.authorAnswersBtn, false);
      setAnswerButtonLabel(state.answerVisible ? '隐藏' : '标答');
    }
  }

  function hideAnswers() {
    state.answerVisible = false;
    state.answerWordId = null;
    setAnswerButtonLabel('标答');
    renderBoard();
    renderWords();
    renderAuthorPanel();
  }

  function renderAuthorPanel() {
    if (!els.authorPanel || !els.authorWordList) return;
    if (!state.answerVisible || !state.answers) {
      els.authorPanel.hidden = true;
      els.authorWordList.innerHTML = '';
      return;
    }
    const words = state.puzzle.words || [];
    els.authorPanel.hidden = false;
    els.authorWordList.innerHTML = words.map(word => {
      const paths = state.answers.solutions[word.id] || [];
      const progress = foundPaths(word.id).length;
      const keys = new Set(foundPaths(word.id).map(path => C.pathKey(path)));
      const matched = paths.filter(path => keys.has(C.pathKey(path))).length;
      const selected = state.answerWordId === word.id;
      const progressText = progress >= word.repeat
        ? '已完成 ' + progress + ' / ' + word.repeat + (matched ? ' · 标答命中 ' + matched : '')
        : progress
          ? '进度 ' + progress + ' / ' + word.repeat + ' · 标答命中 ' + matched
          : '未找到';
      return '<button class="author-word' + (selected ? ' selected' : '') + '" type="button" data-answer-word="' + UI.escapeHtml(word.id) + '">' +
        '<span class="author-word-text">' + UI.escapeHtml(word.text) + '</span>' +
        '<span class="chip ghost">' + paths.length + ' 条标答</span>' +
        '<span class="author-word-found">' + UI.escapeHtml(progressText) + '</span>' +
        '<span class="author-word-arrow">' + UI.icon('chevronDown', 14) + '</span>' +
      '</button>';
    }).join('');
  }

  function showAnswerForWord(word) {
    if (!state.answers) {
      loadAnswers().then(() => { if (state.answers) showAnswerForWord(word); });
      return;
    }
    state.answerVisible = true;
    state.answerWordId = word.id;
    setAnswerButtonLabel('隐藏');
    renderBoard();
    renderWords();
    renderAuthorPanel();
    const paths = state.answers.solutions[word.id] || [];
    const foundKeys = new Set(foundPaths(word.id).map(path => C.pathKey(path)));
    const rows = paths.length
      ? paths.map((path, index) => {
          const found = foundKeys.has(C.pathKey(path));
          return '<div class="answer-path-row' + (found ? ' found' : '') + '">' +
            '<div class="answer-path-head">' +
              '<strong>标答 ' + (index + 1) + '</strong>' +
              '<span class="chip ' + (found ? 'green' : 'gold') + '">' + (found ? '已在你进度中' : '尚未找到') + '</span>' +
            '</div>' +
            '<div class="answer-path-coords mono">' + UI.escapeHtml(UI.pathLabel(path)) + '</div>' +
          '</div>';
        }).join('')
      : '<div class="callout callout-warn">这个单词没有保存标答。</div>';
    UI.openModal({
      title: word.text + ' · 标答对照',
      eyebrow: 'Author answer',
      body:
        '<div class="summary-box" style="margin-bottom:12px">' +
          '<span class="label">条件</span>' + UI.escapeHtml(C.describeCondition(C.wordCondition(state.puzzle, word))) +
          ' · 需要 ' + word.repeat + ' 次 · 你已找到 ' + foundPaths(word.id).length + ' / ' + word.repeat +
        '</div>' +
        '<div class="answer-path-list">' + rows + '</div>' +
        '<div class="callout callout-info" style="margin-top:12px">' + UI.icon('info', 17) +
          '<span>棋盘上已经用虚线画出这个单词的全部标答；绿色虚线是已经命中你进度的标答，其他合法线仍会以实线显示。关闭弹窗后仍然保留，点「隐藏标答」可以回到普通试玩。</span>' +
        '</div>',
      actions: [
        { label: '关闭' },
        { label: '隐藏标答', onClick: () => { hideAnswers(); } }
      ]
    });
  }

  /* ------------------------------------------------------------------ *
   * 字母表
   * ------------------------------------------------------------------ */

  function openLettersModal() {
    const p = state.puzzle;
    const wrapCount = p.words.filter(w => C.wordWrap(p, w)).length;
    const counts = {};
    for (let i = 0; i < 26; i++) counts[String.fromCharCode(65 + i)] = 0;
    let blanks = 0;
    p.letters.forEach(ch => {
      if (!ch) blanks++;
      else if (counts[ch] != null) counts[ch]++;
    });
    const letters = Object.keys(counts).filter(ch => counts[ch] > 0)
      .sort((a, b) => counts[b] - counts[a] || a.localeCompare(b));
    const categories = C.categoriesInOrder(p);
    const body =
      '<div class="summary-box" style="margin-bottom:14px">' +
        '<span class="label">棋盘</span>' +
        p.width + ' × ' + p.height + ' 格 · 已填 ' + (p.width * p.height - blanks) + ' 格' +
        (wrapCount === p.words.length && wrapCount ? ' · 可穿越边界' : wrapCount ? ' · 部分单词可穿越边界' : '') +
      '</div>' +
      '<div class="field" style="margin-bottom:12px">' +
        '<span class="field-label">各词距离条件</span>' +
        '<div class="btn-row" style="gap:5px;margin-top:4px">' +
          p.words.map(w => '<span class="chip ghost mono" title="' + UI.escapeHtml(w.text + '：' + C.describeCondition(C.wordCondition(p, w))) + '">' +
            UI.escapeHtml(w.text + ' · ' + C.describeCondition(C.wordCondition(p, w))) + '</span>').join('') +
        '</div>' +
      '</div>' +
      '<div class="field" style="margin-bottom:12px">' +
        '<span class="field-label">字母数量</span>' +
        '<div class="btn-row" style="gap:5px;margin-top:4px">' +
          letters.map(ch => '<span class="chip mono" title="' + ch + ' 出现 ' + counts[ch] + ' 次"><strong>' + ch + '</strong> × ' + counts[ch] + '</span>').join('') +
          (blanks ? '<span class="chip ghost">空格 × ' + blanks + '</span>' : '') +
        '</div>' +
      '</div>' +
      '<div class="field" style="margin-bottom:12px">' +
        '<span class="field-label">单词与分类</span>' +
        (categories.length ? '<div class="btn-row" style="gap:5px;margin-top:4px">' + categories.map(c => '<span class="chip">' + UI.escapeHtml(c) + '</span>').join('') + '</div>' : '<div class="muted small" style="margin-top:3px">本关没有填写分类。</div>') +
      '</div>' +
      '<div class="callout callout-tip">' + UI.icon('sparkles', 17) +
        '<span>棋盘上重复的字母可以分别使用；同一个单词的连线不能踩到同一格两次。</span>' +
      '</div>';
    UI.openModal({
      title: '字母表',
      eyebrow: 'Board letters',
      body,
      actions: [{ label: '知道了' }]
    });
  }

  /* ------------------------------------------------------------------ *
   * 缩放
   * ------------------------------------------------------------------ */

  function setZoom(value) {
    state.zoom = Math.max(0.6, Math.min(2.4, Math.round(value * 100) / 100));
    applyZoom();
  }

  function applyZoom() {
    if (!state.puzzle) return;
    const px = Math.max(18, Math.round(state.baseCell * state.zoom));
    els.board.style.setProperty('--cell', px + 'px');
    els.zoomValue.textContent = Math.round(state.zoom * 100) + '%';
  }

  function fitBoard() {
    if (!state.puzzle) return;
    const p = state.puzzle;
    const vw = els.boardViewport.clientWidth - 28;
    const vh = Math.max(240, Math.min(window.innerHeight * 0.56, 620));
    const base = Math.floor(Math.min(vw / p.width, vh / p.height, 64));
    state.baseCell = Math.max(20, base);
    applyZoom();
  }
})();
