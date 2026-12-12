/* 字格 · 关卡编辑器 */
(function () {
  'use strict';

  const C = window.WGCore;
  const S = window.WGStore;
  const UI = window.WGUI;
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

  const state = {
    puzzle: null,
    answer: null,
    selectedWordId: null,
    mode: 'letter',          // letter | line | smart
    brush: 'A',
    eraser: false,
    linePath: [],
    lineWordId: null,
    smart: { wordId: null, cells: [], busy: false },
    zoom: 1,
    baseCell: 56,
    undoStack: [],
    redoStack: [],
    adjacencyCache: new Map(),
    collapsedCategories: new Set(),
    saveTimer: null,
    saveState: 'load',
    savedAt: '',
    focusCell: null,
    storageWarned: false
  };

  let els = {};

  document.addEventListener('DOMContentLoaded', boot);

  function boot() {
    const id = UI.getParam('id');
    if (!id) return showMissing('缺少关卡 id。请从关卡库进入编辑器。');
    const puzzle = S.getPuzzle(id);
    if (!puzzle) return showMissing('没有找到这个关卡，可能已被删除。');
    const answer = S.getAnswer(id) || C.emptyAnswer(id);
    answer.puzzleId = id;
    if (!answer.check && puzzle.validation) answer.check = puzzle.validation;
    state.puzzle = puzzle;
    state.answer = answer;
    state.selectedWordId = puzzle.words.length ? puzzle.words[0].id : null;
    state.saveState = 'load';
    const publishLink = document.getElementById('publishLink');
    if (publishLink) publishLink.href = 'upload.html?local=' + encodeURIComponent(puzzle.id);

    cacheEls();
    buildAlphabet();
    bindEvents();
    renderAll();
    requestAnimationFrame(fitBoard);
    els.saveStatus.className = 'save-status';
    els.saveStatus.innerHTML = '<span class="badge-dot"></span><span>已载入 · 自动保存</span>';

    const invalid = countInvalidSolutions();
    if (invalid > 0) {
      setTimeout(() => UI.toast('有 ' + invalid + ' 条旧标答不符合当前条件，可在「求解 / 校验」里处理。', 'warn', 5600), 700);
    }
  }

  function showMissing(message) {
    const main = document.getElementById('main');
    if (!main) return;
    main.innerHTML =
      '<section class="empty-state" style="margin-top:10vh">' +
        '<div class="empty-icon">' + UI.icon('info', 26) + '</div>' +
        '<h3>无法打开编辑器</h3>' +
        '<p>' + UI.escapeHtml(message) + '</p>' +
        '<div class="btn-row" style="justify-content:center">' +
          '<a class="btn btn-primary" href="index.html">返回关卡库</a>' +
        '</div>' +
      '</section>';
    const save = document.getElementById('saveBtn');
    if (save) save.style.display = 'none';
    const play = document.getElementById('playLink');
    if (play) play.style.display = 'none';
    const publish = document.getElementById('publishLink');
    if (publish) publish.style.display = 'none';
  }

  function cacheEls() {
    els = {
      main: document.getElementById('main'),
      nameInput: document.getElementById('nameInput'),
      diffInput: document.getElementById('diffInput'),
      statsStrip: document.getElementById('statsStrip'),
      saveStatus: document.getElementById('saveStatus'),
      playLink: document.getElementById('playLink'),
      saveBtn: document.getElementById('saveBtn'),
      rulesBtn: document.getElementById('rulesBtn'),
      undoBtn: document.getElementById('undoBtn'),
      redoBtn: document.getElementById('redoBtn'),
      randomBtn: document.getElementById('randomBtn'),
      sizeBtn: document.getElementById('sizeBtn'),
      condBtn: document.getElementById('condBtn'),
      condBtnText: document.getElementById('condBtnText'),
      solveBtn: document.getElementById('solveBtn'),
      ioBtn: document.getElementById('ioBtn'),
      alphabet: document.getElementById('alphabet'),
      modeBanner: document.getElementById('modeBanner'),
      boardCard: document.getElementById('boardCard'),
      boardViewport: document.getElementById('boardViewport'),
      board: document.getElementById('board'),
      boardCells: document.getElementById('boardCells'),
      boardSvg: document.getElementById('boardSvg'),
      boardSizeChip: document.getElementById('boardSizeChip'),
      boardFillChip: document.getElementById('boardFillChip'),
      boardWrapChip: document.getElementById('boardWrapChip'),
      zoomInBtn: document.getElementById('zoomInBtn'),
      zoomOutBtn: document.getElementById('zoomOutBtn'),
      zoomValue: document.getElementById('zoomValue'),
      wordsSub: document.getElementById('wordsSub'),
      wordGrid: document.getElementById('wordGrid'),
      addWordBtn: document.getElementById('addWordBtn'),
      footCond: document.getElementById('footCond')
    };
  }

  function buildAlphabet() {
    els.alphabet.innerHTML = ALPHABET.map(ch =>
      '<button class="letter-btn" type="button" data-letter="' + ch + '" aria-pressed="' + (ch === state.brush && !state.eraser) + '" aria-label="字母 ' + ch + '">' + ch + '</button>'
    ).join('') +
      '<button class="letter-btn eraser" type="button" data-eraser="1" aria-pressed="' + state.eraser + '" aria-label="橡皮擦">' +
        UI.icon('eraser', 15) + '橡皮' +
      '</button>';
  }

  function bindEvents() {
    els.playLink.href = 'play.html?id=' + encodeURIComponent(state.puzzle.id);
    els.saveBtn.addEventListener('click', () => {
      persist();
      if (state.saveState === 'saved') UI.toast('已保存到本地关卡库。', 'success', 1800);
    });
    els.rulesBtn.addEventListener('click', () => WGRules.show({ mode: 'editor' }));

    els.nameInput.addEventListener('input', () => {
      const name = els.nameInput.value.slice(0, 40);
      state.puzzle.name = name;
      document.title = (name || '未命名关卡') + ' · 编辑 · 字格 Word Gunmu';
      scheduleSave();
    });
    els.nameInput.addEventListener('blur', () => {
      if (!els.nameInput.value.trim()) {
        els.nameInput.value = '未命名关卡';
        state.puzzle.name = '未命名关卡';
      } else {
        state.puzzle.name = els.nameInput.value.trim();
      }
      renderStats();
      scheduleSave();
    });
    els.diffInput.addEventListener('change', () => {
      const n = Math.max(1, Math.min(10, Math.round(Number(els.diffInput.value) || 3)));
      els.diffInput.value = n;
      state.puzzle.difficulty = n;
      renderStats();
      scheduleSave();
    });

    els.undoBtn.addEventListener('click', undo);
    els.redoBtn.addEventListener('click', redo);
    els.randomBtn.addEventListener('click', openRandomFill);
    els.sizeBtn.addEventListener('click', openSizeModal);
    els.condBtn.addEventListener('click', () => openConditionModal(state.selectedWordId));
    els.solveBtn.addEventListener('click', openSolveModal);
    els.ioBtn.addEventListener('click', openIOModal);
    els.addWordBtn.addEventListener('click', () => openWordModal(null));

    els.alphabet.addEventListener('click', event => {
      const btn = event.target.closest('button');
      if (!btn) return;
      if (btn.dataset.eraser) {
        cancelSpecialMode(true);
        state.eraser = true;
        updateAlphabetState();
      } else if (btn.dataset.letter) {
        cancelSpecialMode(true);
        state.brush = btn.dataset.letter;
        state.eraser = false;
        updateAlphabetState();
      }
    });

    els.boardCells.addEventListener('click', event => {
      const cell = event.target.closest('.cell');
      if (!cell) return;
      const x = Number(cell.dataset.x);
      const y = Number(cell.dataset.y);
      state.focusCell = { x, y };
      onCellClick(x, y);
    });

    els.wordGrid.addEventListener('click', onWordGridClick);
    els.modeBanner.addEventListener('click', onBannerClick);

    els.zoomInBtn.addEventListener('click', () => setZoom(state.zoom + 0.15));
    els.zoomOutBtn.addEventListener('click', () => setZoom(state.zoom - 0.15));

    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', UI.debounce(() => {
      fitBoard();
    }, 160));
    window.addEventListener('pagehide', () => {
      if (state.saveTimer) persist();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && state.saveTimer) persist();
    });
  }

  /* ------------------------------------------------------------------ *
   * 渲染
   * ------------------------------------------------------------------ */

  function renderAll() {
    renderHeader();
    renderStats();
    renderToolbar();
    renderBoard();
    renderWords();
    renderModeBanner();
  }

  function renderHeader() {
    if (document.activeElement !== els.nameInput) els.nameInput.value = state.puzzle.name;
    if (document.activeElement !== els.diffInput) els.diffInput.value = state.puzzle.difficulty;
    document.title = state.puzzle.name + ' · 编辑 · 字格 Word Gunmu';
    els.playLink.href = 'play.html?id=' + encodeURIComponent(state.puzzle.id);
  }

  function invalidatedCounts() {
    const check = C.validateSolutions(state.puzzle, state.answer);
    let invalid = 0;
    let valid = 0;
    state.puzzle.words.forEach(w => {
      valid += (check.valid[w.id] || []).length;
      invalid += (check.invalid[w.id] || []).length;
    });
    return { check, invalid, valid };
  }

  function renderStats() {
    const p = state.puzzle;
    const stats = C.puzzleStats(p);
    const validation = invalidatedCounts();
    let completeWords = 0;
    p.words.forEach(w => {
      if ((validation.check.valid[w.id] || []).length >= w.repeat) completeWords++;
    });
    const wrapHtml = p.wrap ? ' <span class="chip gold" style="height:19px;font-size:10px">穿越</span>' : '';
    const selected = p.words.find(w => w.id === state.selectedWordId) || null;
    const selectedCond = selected ? C.wordCondition(p, selected) : null;
    els.statsStrip.innerHTML =
      '<span>棋盘 <strong>' + p.width + ' × ' + p.height + '</strong></span>' +
      '<span>已填 <strong>' + stats.filled + ' / ' + stats.cells + '</strong></span>' +
      '<span>标答 <strong>' + completeWords + ' / ' + p.words.length + ' 词</strong></span>' +
      (validation.invalid ? '<span style="color:var(--red)">失效 <strong style="color:var(--red)">' + validation.invalid + '</strong> 条</span>' : '') +
      '<span class="mono" style="color:var(--accent-strong)">' +
        (selected ? UI.escapeHtml(selected.text + '：' + C.describeCondition(selectedCond)) : '每个单词独立条件') +
      '</span>' + wrapHtml;
    els.boardSizeChip.textContent = p.width + ' × ' + p.height;
    els.boardFillChip.textContent = stats.filled + ' 格';
    els.boardWrapChip.hidden = !p.wrap;
    els.condBtnText.textContent = selected
      ? selected.text + ' · ' + C.describeCondition(selectedCond) + (p.wrap ? ' · 穿越' : '')
      : '先选单词';
    els.condBtn.disabled = !selected;
    els.footCond.textContent = '每个单词独立距离条件 · 选中单词后可修改';
    const categoryCount = C.categoriesInOrder(p).length;
    els.wordsSub.textContent = p.words.length
      ? p.words.length + ' 个单词 · ' + categoryCount + ' 个分类 · 共需找出 ' + stats.required + ' 次' + (validation.invalid ? ' · ' + validation.invalid + ' 条标答失效' : '')
      : '还没有单词，先添加一个吧。';
  }

  function renderToolbar() {
    els.undoBtn.disabled = !state.undoStack.length;
    els.redoBtn.disabled = !state.redoStack.length;
    updateAlphabetState();
    els.alphabet.hidden = state.mode !== 'letter';
  }

  function updateAlphabetState() {
    if (!els.alphabet) return;
    Array.from(els.alphabet.querySelectorAll('[data-letter]')).forEach(btn => {
      btn.setAttribute('aria-pressed', String(!state.eraser && btn.dataset.letter === state.brush));
    });
    const eraser = els.alphabet.querySelector('[data-eraser]');
    if (eraser) eraser.setAttribute('aria-pressed', String(state.eraser));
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

    const lineSet = new Set(state.linePath.map(k => k[0] + ',' + k[1]));
    const smartSet = new Set(state.smart.cells.map(k => k[0] + ',' + k[1]));
    const savedSet = new Set();
    const selected = state.selectedWordId;
    if (selected && state.answer.solutions[selected]) {
      state.answer.solutions[selected].forEach(path => {
        path.forEach(([x, y]) => savedSet.add(x + ',' + y));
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
        if (savedSet.has(key)) classes.push('in-saved');
        if (lineSet.has(key)) classes.push('in-path');
        if (smartSet.has(key)) classes.push('smart-first');
        html += '<button class="' + classes.join(' ') + '" type="button" role="gridcell" data-x="' + x + '" data-y="' + y + '" ' +
          'aria-label="' + UI.cellName(x, y) + ' ' + (ch ? '字母 ' + ch : '空格') + '">' + UI.escapeHtml(ch) + '</button>';
      }
    }
    els.boardCells.innerHTML = html;
    els.boardSvg.innerHTML = buildSvg();
    els.boardViewport.style.opacity = '1';

    if (hadFocus && focusX !== null && focusY !== null) {
      const cell = els.boardCells.querySelector('.cell[data-x="' + focusX + '"][data-y="' + focusY + '"]');
      if (cell) cell.focus({ preventScroll: true });
    }
  }

  function buildSvg() {
    const p = state.puzzle;
    const parts = [];
    const selected = state.selectedWordId;
    const validation = C.validateSolutions(p, state.answer);
    p.words.forEach(word => {
      const paths = state.answer.solutions[word.id] || [];
      const invalidSet = new Set((validation.invalid[word.id] || []).map(item => C.pathKey(item.path)));
      paths.forEach(path => {
        const d = pathD(path);
        if (!d) return;
        const cls = ['line'];
        if (word.id === selected) {
          cls.push('line-target');
        } else {
          cls.push('line-other');
        }
        if (invalidSet.has(C.pathKey(path))) cls.push('line-invalid');
        parts.push('<path class="' + cls.join(' ') + '" d="' + d + '"></path>');
        if (word.id === selected) {
          path.forEach(([x, y]) => {
            parts.push('<circle class="line-dot" cx="' + (x + 0.5) + '" cy="' + (y + 0.5) + '" r="0.055"></circle>');
          });
        }
      });
    });
    if (state.linePath.length > 1) {
      const d = pathD(state.linePath);
      if (d) parts.push('<path class="line line-draft" d="' + d + '"></path>');
      state.linePath.forEach(([x, y], idx) => {
        parts.push('<circle class="line-dot" cx="' + (x + 0.5) + '" cy="' + (y + 0.5) + '" r="0.055"></circle>');
        if (idx === 0) parts.push('<text x="' + (x + 0.5) + '" y="' + (y + 0.5) + '" text-anchor="middle" dominant-baseline="central" fill="white" font-size="0.18" font-weight="700">1</text>');
      });
    }
    return parts.join('');
  }

  function pathD(path) {
    if (!path || path.length < 2) return '';
    const p = state.puzzle;
    let d = '';
    for (let i = 0; i + 1 < path.length; i++) {
      const [x1, y1] = path[i];
      const [x2, y2] = path[i + 1];
      const segs = C.lineSegments({ x: x1, y: y1 }, { x: x2, y: y2 }, p.width, p.height, p.wrap);
      segs.forEach(s => {
        d += 'M' + round4(s.x1) + ' ' + round4(s.y1) + 'L' + round4(s.x2) + ' ' + round4(s.y2);
      });
    }
    return d;
  }

  function round4(n) {
    return Math.round(n * 10000) / 10000;
  }

  function renderWords() {
    const p = state.puzzle;
    if (!p.words.length) {
      els.wordGrid.innerHTML = '<div class="word-groups">' +
        '<div class="words-empty">' +
          '<strong>还没有单词。</strong><br>点击右下角「添加单词」，写下要玩家寻找的目标。' +
        '</div>' +
        '<button class="add-word-card" type="button" data-act="add-word">' + UI.icon('plus', 17) + '添加单词</button>' +
      '</div>';
      return;
    }
    const validation = C.validateSolutions(p, state.answer);
    const groups = C.groupWordsByCategory(p);
    const categoryNames = groups.filter(g => g.name).map(g => g.name);
    let html = '<div class="word-groups">';
    groups.forEach(group => {
      const collapsed = state.collapsedCategories.has(group.name);
      const totalRequired = group.words.reduce((sum, w) => sum + w.repeat, 0);
      const doneRequired = group.words.reduce((sum, w) => {
        return sum + Math.min(w.repeat, (validation.valid[w.id] || []).length);
      }, 0);
      const pct = totalRequired ? Math.round((doneRequired / totalRequired) * 100) : 0;
      const categoryIndex = group.name ? categoryNames.indexOf(group.name) : -1;
      const canMoveCategory = !!group.name && categoryNames.length > 1;
      const categoryActions = group.name
        ? '<div class="word-group-actions">' +
            '<button class="icon-btn sm" type="button" data-act="move-category-up" data-category="' + UI.escapeHtml(group.name) + '" title="分类上移" aria-label="分类上移"' + (canMoveCategory && categoryIndex > 0 ? '' : ' disabled') + '>↑</button>' +
            '<button class="icon-btn sm" type="button" data-act="move-category-down" data-category="' + UI.escapeHtml(group.name) + '" title="分类下移" aria-label="分类下移"' + (canMoveCategory && categoryIndex < categoryNames.length - 1 ? '' : ' disabled') + '>↓</button>' +
            '<button class="icon-btn sm" type="button" data-act="rename-category" data-category="' + UI.escapeHtml(group.name) + '" title="重命名分类" aria-label="重命名分类">' + UI.icon('edit', 13) + '</button>' +
          '</div>'
        : '';
      const cards = group.words.map((word, index) => wordCardHtml(word, index, group.words, validation)).join('');
      html += '<section class="word-group' + (collapsed ? ' collapsed' : '') + '" data-group="' + UI.escapeHtml(group.name) + '">' +
        '<div class="word-group-head">' +
          '<button class="word-group-toggle" type="button" data-act="toggle-category" data-category="' + UI.escapeHtml(group.name) + '" aria-expanded="' + String(!collapsed) + '">' +
            '<span class="group-chevron">' + UI.icon('chevronDown', 14) + '</span>' +
            '<span class="word-group-title">' + (group.name ? UI.escapeHtml(group.name) : '<span class="muted">未分类</span>') + '</span>' +
            '<span class="chip ghost">' + group.words.length + ' 题</span>' +
          '</button>' +
          '<div class="word-group-progress" title="' + doneRequired + ' / ' + totalRequired + ' 次连线">' +
            '<div class="word-group-bar"><i style="width:' + pct + '%"></i></div>' +
            '<span class="mono">' + doneRequired + ' / ' + totalRequired + '</span>' +
          '</div>' +
          categoryActions +
        '</div>' +
        '<div class="word-grid"' + (collapsed ? ' hidden' : '') + '>' + cards + '</div>' +
      '</section>';
    });
    html += '<button class="add-word-card" type="button" data-act="add-word">' + UI.icon('plus', 17) + '添加单词</button>' +
      '</div>';
    els.wordGrid.innerHTML = html;
  }

  function wordCardHtml(word, index, groupWords, validation) {
    const p = state.puzzle;
    const paths = state.answer.solutions[word.id] || [];
    let validCount = 0;
    let invalidCount = 0;
    const condition = C.wordCondition(p, word);
    const pathRows = paths.map((path, pathIndex) => {
      const ok = C.validatePath({
        letters: p.letters, W: p.width, H: p.height,
        condition, wrap: p.wrap, word: word.text, path
      }).ok;
      if (ok) validCount++; else invalidCount++;
      return '<div class="solution-chip ' + (ok ? '' : 'invalid') + '">' +
        '<span class="path-text" title="' + UI.escapeHtml(UI.pathLabel(path)) + '">' +
          (pathIndex + 1) + '. ' + UI.escapeHtml(UI.pathLabel(path)) +
        '</span>' +
        '<button class="icon-btn" type="button" data-act="del-solution" data-word="' + UI.escapeHtml(word.id) + '" data-index="' + pathIndex + '" title="删除这条连线" aria-label="删除这条连线">' +
          UI.icon('x', 13) +
        '</button>' +
      '</div>';
    }).join('');
    const complete = validCount >= word.repeat;
    const pct = validCount ? Math.min(100, Math.round((validCount / word.repeat) * 100)) : 0;
    const textStyle = pct > 0 ? ' style="background-image:linear-gradient(90deg, var(--green) ' + pct + '%, var(--ink) ' + pct + '%)"' : '';
    const classes = ['word-card', 'selectable'];
    if (word.id === state.selectedWordId) classes.push('selected');
    if (complete) classes.push('complete');
    if (state.mode === 'line' && state.lineWordId === word.id) classes.push('editing-word');
    if (state.mode === 'smart' && state.smart.wordId === word.id) classes.push('editing-word');
    const dots = word.repeat <= 8
      ? Array.from({ length: word.repeat }, (_, i) => '<i class="' + (i < validCount ? 'on' : '') + '"></i>').join('')
      : '';
    return '<article class="' + classes.join(' ') + '" data-word="' + UI.escapeHtml(word.id) + '">' +
      '<div class="word-card-main">' +
        '<div style="min-width:0">' +
          '<div class="' + (pct ? 'word-text' : 'word-text plain') + '"' + textStyle + '>' + UI.escapeHtml(word.text) + '</div>' +
          '<div class="word-meta">' +
            '<span class="chip ghost cond-chip" title="此单词的距离条件：' + UI.escapeHtml(C.describeCondition(condition)) + '">' + UI.escapeHtml(C.describeCondition(condition)) + '</span>' +
            (word.repeat > 1 ? '<span class="chip gold">×' + word.repeat + '</span>' : '') +
            (invalidCount ? '<span class="chip red">' + invalidCount + ' 条失效</span>' : '') +
          '</div>' +
        '</div>' +
        '<div class="word-progress">' +
          '<span class="word-fraction"><strong>' + Math.min(validCount, word.repeat) + '</strong> / ' + word.repeat + '</span>' +
          (dots ? '<span class="progress-dots">' + dots + '</span>' : '') +
          (complete ? '<span class="word-check">' + UI.icon('check', 15) + '</span>' : '') +
        '</div>' +
      '</div>' +
      '<div class="word-actions">' +
        '<button class="btn btn-soft" type="button" data-act="line" data-word="' + UI.escapeHtml(word.id) + '">' + UI.icon('edit', 14) + '连线</button>' +
        '<button class="btn btn-ghost" type="button" data-act="smart" data-word="' + UI.escapeHtml(word.id) + '">' + UI.icon('sparkles', 14) + '智能填词</button>' +
        '<button class="btn btn-ghost" type="button" data-act="word-condition" data-word="' + UI.escapeHtml(word.id) + '">' + UI.icon('target', 14) + '条件</button>' +
        '<button class="btn btn-ghost" type="button" data-act="edit-word" data-word="' + UI.escapeHtml(word.id) + '">' + UI.icon('list', 14) + '编辑</button>' +
        '<button class="icon-btn sm" type="button" data-act="move-word-up" data-word="' + UI.escapeHtml(word.id) + '" title="题目上移" aria-label="题目上移"' + (index > 0 ? '' : ' disabled') + '>↑</button>' +
        '<button class="icon-btn sm" type="button" data-act="move-word-down" data-word="' + UI.escapeHtml(word.id) + '" title="题目下移" aria-label="题目下移"' + (index < groupWords.length - 1 ? '' : ' disabled') + '>↓</button>' +
        '<button class="icon-btn danger" style="margin-left:auto" type="button" data-act="del-word" data-word="' + UI.escapeHtml(word.id) + '" title="删除单词" aria-label="删除单词">' + UI.icon('trash', 15) + '</button>' +
      '</div>' +
      '<div class="word-solutions">' +
        (pathRows || '<span class="muted tiny">还没有标答连线</span>') +
      '</div>' +
    '</article>';
  }

  function renderModeBanner() {
    if (state.mode === 'line' && state.lineWordId) {
      const word = state.puzzle.words.find(w => w.id === state.lineWordId);
      if (!word) { state.mode = 'letter'; return renderModeBanner(); }
      const chain = word.text.split('').map((ch, i) => {
        if (i < state.linePath.length) return '<span class="letter-done">' + ch + '</span>';
        if (i === state.linePath.length) return '<span class="letter-now">' + ch + '</span>';
        return '<span class="letter-todo">' + ch + '</span>';
      }).join(' ');
      els.modeBanner.hidden = false;
      els.modeBanner.className = 'edit-mode-banner';
      els.modeBanner.innerHTML =
        '<span>正在连线</span><strong>' + UI.escapeHtml(word.text) + '</strong>' +
        '<span class="banner-chain">' + chain + '</span>' +
        '<span class="target-caption">' + state.linePath.length + ' / ' + word.text.length + ' 格 · 保持同一直线，空位会自动填入</span>' +
        '<span style="display:flex;gap:6px;margin-left:auto">' +
          '<button class="btn btn-ghost btn-sm" type="button" data-banner="undo">撤销一格</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-banner="cancel">取消</button>' +
        '</span>';
      return;
    }
    if (state.mode === 'smart' && state.smart.wordId) {
      const word = state.puzzle.words.find(w => w.id === state.smart.wordId);
      if (!word) { state.mode = 'letter'; return renderModeBanner(); }
      els.modeBanner.hidden = false;
      els.modeBanner.className = 'edit-mode-banner gold';
      const clicked = state.smart.cells.length;
      els.modeBanner.innerHTML =
        '<span>智能填词</span><strong>' + UI.escapeHtml(word.text) + '</strong>' +
        '<span class="banner-chain">' + (state.smart.busy
          ? '正在求解…'
          : clicked === 0 ? '请点击第一个格子（' + word.text[0] + '）'
          : clicked === 1 ? '再点击第二个格子（' + word.text[1] + '）'
          : '正在补全…') + '</span>' +
        '<span class="target-caption">只填空白格，不改动其它单词</span>' +
        '<button class="btn btn-ghost btn-sm" style="margin-left:auto" type="button" data-banner="cancel" aria-label="取消智能填词">取消</button>';
      return;
    }
    els.modeBanner.hidden = true;
    els.modeBanner.innerHTML = '';
  }

  function onBannerClick(event) {
    const btn = event.target.closest('[data-banner]');
    if (!btn) return;
    if (btn.dataset.banner === 'cancel') {
      cancelSpecialMode();
      return;
    }
    if (btn.dataset.banner === 'undo' && state.mode === 'line') {
      state.linePath.pop();
      renderBoard();
      renderModeBanner();
    }
  }

  /* ------------------------------------------------------------------ *
   * 撤销 / 保存
   * ------------------------------------------------------------------ */

  function snapshot(label) {
    return {
      label,
      puzzle: C.deepClone(state.puzzle),
      answer: C.deepClone(state.answer),
      selectedWordId: state.selectedWordId
    };
  }

  function pushUndo(label) {
    state.undoStack.push(snapshot(label));
    if (state.undoStack.length > 80) state.undoStack.shift();
    state.redoStack = [];
  }

  function commit(label, fn, opts) {
    pushUndo(label);
    try {
      fn();
    } catch (err) {
      state.undoStack.pop();
      throw err;
    }
    if (!opts || opts.invalidate !== false) invalidateAdjacency();
    renderAll();
    scheduleSave();
  }

  function restoreSnapshot(snap) {
    state.puzzle = C.deepClone(snap.puzzle);
    state.answer = C.deepClone(snap.answer);
    state.selectedWordId = snap.selectedWordId && state.puzzle.words.some(w => w.id === snap.selectedWordId)
      ? snap.selectedWordId
      : (state.puzzle.words[0] ? state.puzzle.words[0].id : null);
    state.mode = 'letter';
    state.linePath = [];
    state.lineWordId = null;
    state.smart = { wordId: null, cells: [], busy: false };
    state.focusCell = null;
    invalidateAdjacency();
    renderAll();
    scheduleSave();
    requestAnimationFrame(fitBoard);
  }

  function undo() {
    if (!state.undoStack.length) return;
    const current = snapshot('重做');
    const snap = state.undoStack.pop();
    state.redoStack.push(current);
    restoreSnapshot(snap);
    UI.toast('已撤销：' + snap.label, 'info', 1800);
  }

  function redo() {
    if (!state.redoStack.length) return;
    const current = snapshot('撤销');
    const snap = state.redoStack.pop();
    state.undoStack.push(current);
    restoreSnapshot(snap);
    UI.toast('已重做', 'info', 1400);
  }

  function scheduleSave() {
    state.saveState = 'saving';
    renderSaveStatus();
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(persist, 650);
  }

  function renderSaveStatus() {
    if (!els.saveStatus) return;
    const cls = state.saveState === 'saved' ? 'save-status saved'
      : state.saveState === 'error' ? 'save-status error'
      : state.saveState === 'load' ? 'save-status'
      : 'save-status saving';
    els.saveStatus.className = cls;
    let text = '保存中…';
    if (state.saveState === 'saved') text = '已保存 ' + (state.savedAt ? state.savedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '');
    if (state.saveState === 'error') text = '保存失败，请导出备份';
    if (state.saveState === 'load') text = '已载入 · 自动保存';
    els.saveStatus.innerHTML = '<span class="badge-dot"></span><span>' + UI.escapeHtml(text) + '</span>';
  }

  function persist() {
    if (!state.puzzle) return;
    clearTimeout(state.saveTimer);
    state.saveTimer = null;
    state.saveState = 'saving';
    renderSaveStatus();
    try {
      pruneOrphanSolutions();
      syncCategories();
      state.puzzle.meta = state.puzzle.meta || {};
      const res = S.savePuzzle(state.puzzle);
      state.puzzle.meta = res.puzzle.meta;
      state.answer.puzzleId = state.puzzle.id;
      const ares = S.saveAnswer(state.answer);
      state.savedAt = new Date();
      state.saveState = 'saved';
      renderSaveStatus();
      if ((!res.ok || !ares.ok) && !state.storageWarned) {
        state.storageWarned = true;
        UI.toast('浏览器存储空间不足，建议立即导出 JSON 备份。', 'warn', 6000);
      }
    } catch (err) {
      state.saveState = 'error';
      renderSaveStatus();
      UI.toast('保存失败：' + (err.message || err), 'error', 5000);
    }
  }

  function pruneOrphanSolutions() {
    const ids = new Set(state.puzzle.words.map(w => w.id));
    Object.keys(state.answer.solutions || {}).forEach(id => {
      if (!ids.has(id)) delete state.answer.solutions[id];
    });
    Object.keys(state.answer.checks || {}).forEach(id => {
      if (!ids.has(id)) delete state.answer.checks[id];
    });
  }

  /* ------------------------------------------------------------------ *
   * 棋盘格子操作
   * ------------------------------------------------------------------ */

  function letterAt(x, y) {
    return state.puzzle.letters[y * state.puzzle.width + x] || '';
  }

  function setLetterRaw(x, y, ch) {
    state.puzzle.letters[y * state.puzzle.width + x] = ch;
  }

  function onCellClick(x, y) {
    if (state.mode === 'line') return lineClick(x, y);
    if (state.mode === 'smart') return smartClick(x, y);
    if (state.eraser) return eraseCell(x, y);
    placeLetter(x, y, state.brush);
  }

  function placeLetter(x, y, ch) {
    const p = state.puzzle;
    if (x < 0 || y < 0 || x >= p.width || y >= p.height) return;
    const idx = y * p.width + x;
    if (p.letters[idx] === ch) return;
    cancelSpecialMode(true);
    pushUndo('放置字母 ' + ch);
    p.letters[idx] = ch;
    const removed = prunePathsAffectedByCell(x, y);
    invalidateAdjacency();
    state.focusCell = { x, y };
    renderAll();
    scheduleSave();
    if (removed > 0) UI.toast('字母变更使 ' + removed + ' 条标答失效，已一并移除（可撤销）。', 'warn', 3800);
  }

  async function eraseCell(x, y) {
    const p = state.puzzle;
    const idx = y * p.width + x;
    if (!p.letters[idx]) return;
    cancelSpecialMode(true);
    const using = countPathsUsingCell(x, y);
    if (using > 0) {
      const ok = await UI.confirm({
        title: '删除这个字母？',
        message: '「' + UI.cellName(x, y) + '」被 ' + using + ' 条标答连线使用。',
        detail: '删除字母会连带删除这些连线，操作可以撤销。',
        danger: true,
        okLabel: '删除字母与连线'
      });
      if (!ok) return;
    }
    pushUndo('擦除字母');
    p.letters[idx] = '';
    removePathsUsingCell(x, y);
    invalidateAdjacency();
    state.focusCell = { x, y };
    renderAll();
    scheduleSave();
    if (using > 0) UI.toast('已删除字母和 ' + using + ' 条相连的标答。', 'info', 2200);
  }

  function countPathsUsingCell(x, y) {
    let count = 0;
    Object.keys(state.answer.solutions || {}).forEach(wordId => {
      (state.answer.solutions[wordId] || []).forEach(path => {
        if (path.some(([px, py]) => px === x && py === y)) count++;
      });
    });
    return count;
  }

  function removePathsUsingCell(x, y) {
    const solutions = state.answer.solutions || {};
    Object.keys(solutions).forEach(wordId => {
      solutions[wordId] = (solutions[wordId] || []).filter(path => !path.some(([px, py]) => px === x && py === y));
    });
  }

  function prunePathsAffectedByCell(x, y) {
    const p = state.puzzle;
    const solutions = state.answer.solutions || {};
    let removed = 0;
    p.words.forEach(word => {
      const list = solutions[word.id];
      if (!list) return;
      solutions[word.id] = list.filter(path => {
        const uses = path.some(([px, py]) => px === x && py === y);
        if (!uses) return true;
        const ok = C.validatePath({
          letters: p.letters, W: p.width, H: p.height,
          condition: C.wordCondition(p, word), wrap: p.wrap, word: word.text, path
        }).ok;
        if (!ok) removed++;
        return ok;
      });
    });
    return removed;
  }

  function shakeCell(x, y) {
    const cell = els.boardCells.querySelector('.cell[data-x="' + x + '"][data-y="' + y + '"]');
    if (cell) {
      cell.classList.add('shake-cell');
      setTimeout(() => cell.classList.remove('shake-cell'), 400);
    }
  }

  /* ------------------------------------------------------------------ *
   * 手动连线 / 智能填词
   * ------------------------------------------------------------------ */

  function startLine(wordId) {
    const word = state.puzzle.words.find(w => w.id === wordId);
    if (!word) return;
    state.mode = 'line';
    state.lineWordId = word.id;
    state.linePath = [];
    state.smart = { wordId: null, cells: [], busy: false };
    state.selectedWordId = word.id;
    state.eraser = false;
    renderAll();
    UI.scrollToEl(els.boardCard, 68);
    UI.toast('点击棋盘格依次连出「' + word.text + '」。空位会自动填字母。', 'info', 3200);
  }

  function lineClick(x, y) {
    const word = state.puzzle.words.find(w => w.id === state.lineWordId);
    if (!word) return cancelSpecialMode();
    const p = state.puzzle;
    const existing = state.linePath.findIndex(([px, py]) => px === x && py === y);
    if (existing >= 0) {
      state.linePath = state.linePath.slice(0, existing + 1);
      renderBoard();
      renderModeBanner();
      return;
    }
    const expected = word.text[state.linePath.length];
    if (!expected) return;
    const current = letterAt(x, y);
    if (current && current !== expected) {
      UI.toast('这里需要「' + expected + '」，当前格是「' + current + '」。', 'error', 2600);
      shakeCell(x, y);
      return;
    }
    if (state.linePath.length) {
      const [px, py] = state.linePath[state.linePath.length - 1];
      const m = C.stepMetrics({ x: px, y: py }, { x, y }, p.width, p.height, p.wrap);
      if (!C.evalCondition(C.wordCondition(p, word), m)) {
        UI.toast('第 ' + state.linePath.length + ' 步距离为 ' + C.formatDistance(m.n2) + '，不符合「' + word.text + '」的条件。', 'error', 3600);
        shakeCell(x, y);
        return;
      }
      if (state.linePath.length >= 2) {
        const [ax, ay] = state.linePath[0];
        const [bx, by] = state.linePath[1];
        const first = C.stepMetrics({ x: ax, y: ay }, { x: bx, y: by }, p.width, p.height, p.wrap);
        if (!C.sameDirection(first, m)) {
          UI.toast('连线必须是一条直线，不能在这里转弯。', 'error', 3200);
          shakeCell(x, y);
          return;
        }
      }
    }
    if (!current) setLetterRaw(x, y, expected);
    state.linePath.push([x, y]);
    invalidateAdjacency();
    renderStats();
    renderBoard();
    renderModeBanner();
    scheduleSave();
    if (state.linePath.length === word.text.length) completeLine(word);
  }

  function completeLine(word) {
    const p = state.puzzle;
    const path = state.linePath.slice();
    const check = C.validatePath({
      letters: p.letters, W: p.width, H: p.height,
      condition: C.wordCondition(p, word), wrap: p.wrap, word: word.text, path
    });
    if (!check.ok) {
      UI.toast(check.errors[0].message, 'error', 4200);
      return;
    }
    const list = state.answer.solutions[word.id] || [];
    if (list.some(existing => C.pathsEqual(existing, path))) {
      UI.toast('这条连线已经录过了。', 'warn');
      state.mode = 'letter';
      state.linePath = [];
      state.lineWordId = null;
      renderAll();
      return;
    }
    pushUndo('录入标答 ' + word.text);
    if (!state.answer.solutions[word.id]) state.answer.solutions[word.id] = [];
    state.answer.solutions[word.id].push(path);
    state.mode = 'letter';
    state.linePath = [];
    state.lineWordId = null;
    renderAll();
    scheduleSave();
    const count = state.answer.solutions[word.id].length;
    UI.toast('已录入「' + word.text + '」第 ' + count + ' 条标答。', 'success', 2400);
  }

  function startSmart(wordId) {
    const word = state.puzzle.words.find(w => w.id === wordId);
    if (!word) return;
    state.mode = 'smart';
    state.smart = { wordId: word.id, cells: [], busy: false };
    state.lineWordId = null;
    state.linePath = [];
    state.selectedWordId = word.id;
    state.eraser = false;
    renderAll();
    UI.scrollToEl(els.boardCard, 68);
    UI.toast('智能填词「' + word.text + '」：先点第一个格子，再点第二个格子。', 'info', 3800);
  }

  async function smartClick(x, y) {
    if (state.smart.busy) return;
    const word = state.puzzle.words.find(w => w.id === state.smart.wordId);
    if (!word) return cancelSpecialMode();
    const idx = state.smart.cells.length;
    const expected = word.text[idx];
    if (!expected) return;
    const current = letterAt(x, y);
    if (current && current !== expected) {
      UI.toast('第一个/下一个字母需要「' + expected + '」，这里是「' + current + '」。', 'error', 2800);
      shakeCell(x, y);
      return;
    }
    if (idx === 0) {
      state.smart.cells = [[x, y]];
      renderBoard();
      renderModeBanner();
      return;
    }
    if (state.smart.cells[0][0] === x && state.smart.cells[0][1] === y) {
      UI.toast('第二个格子不能和第一个相同。', 'warn');
      return;
    }
    const [px, py] = state.smart.cells[0];
    const m = C.stepMetrics({ x: px, y: py }, { x, y }, state.puzzle.width, state.puzzle.height, state.puzzle.wrap);
    if (!C.evalCondition(C.wordCondition(state.puzzle, word), m)) {
      UI.toast('这两个格子的距离是 ' + C.formatDistance(m.n2) + '，不符合「' + word.text + '」的条件。', 'error', 3400);
      shakeCell(x, y);
      return;
    }
    state.smart.cells.push([x, y]);
    state.smart.busy = true;
    renderBoard();
    renderModeBanner();
    await new Promise(resolve => setTimeout(resolve, 40));
    try {
      const p = state.puzzle;
      const existing = state.answer.solutions[word.id] || [];
      const condition = C.wordCondition(p, word);
      const adjacency = getAdjacency(condition);
      const res = C.findPaths({
        letters: p.letters, W: p.width, H: p.height,
        condition, wrap: p.wrap, adjacency,
        word: word.text, firstTwo: state.smart.cells,
        allowEmpty: true,
        excludePaths: existing,
        limit: 80, maxNodes: 220000, timeMs: 900
      });
      if (!res.paths.length) {
        state.smart.busy = false;
        state.smart.cells = [];
        renderBoard();
        renderModeBanner();
        UI.toast('从这两个格子起头没有找到合法连线。换两个格子试试。', 'warn', 4200);
        return;
      }
      const ctx = {
        otherCells: C.collectOtherCells(p, state.answer, word.id),
        letters: p.letters,
        W: p.width
      };
      const best = C.choosePath(res.paths, ctx);
      if (!best) {
        UI.toast('没有可用的连线。', 'error');
        return;
      }
      const path = best.path;
      // 智能填词会补全空格；用“补全后”的字母副本做完整校验
      const filledLetters = p.letters.slice();
      path.forEach(([cx, cy], index) => { filledLetters[cy * p.width + cx] = word.text[index]; });
      const check = C.validatePath({
        letters: filledLetters, W: p.width, H: p.height,
        condition: C.wordCondition(p, word), wrap: p.wrap, word: word.text, path
      });
      if (!check.ok) {
        state.smart.busy = false;
        state.smart.cells = [];
        renderBoard();
        renderModeBanner();
        UI.toast('求解结果未通过校验：' + check.errors[0].message, 'error', 4200);
        return;
      }
      pushUndo('智能填词 ' + word.text);
      path.forEach(([cx, cy], index) => {
        if (!letterAt(cx, cy)) setLetterRaw(cx, cy, word.text[index]);
      });
      if (!state.answer.solutions[word.id]) state.answer.solutions[word.id] = [];
      state.answer.solutions[word.id].push(path);
      invalidateAdjacency();
      state.mode = 'letter';
      state.smart = { wordId: null, cells: [], busy: false };
      renderAll();
      scheduleSave();
      const overlapNote = best.conflict > 0 ? '（与其它单词共用 ' + best.conflict + ' 格，字母没有被改动）' : '';
      UI.toast('已自动填入「' + word.text + '」的一条连线' + overlapNote + '。', 'success', 3800);
    } catch (err) {
      state.smart.busy = false;
      renderModeBanner();
      UI.toast('智能填词失败：' + (err.message || err), 'error', 4200);
    }
  }

  function cancelSpecialMode(silent) {
    if (state.mode === 'letter') return;
    const was = state.mode;
    state.mode = 'letter';
    state.linePath = [];
    state.lineWordId = null;
    state.smart = { wordId: null, cells: [], busy: false };
    if (!silent) {
      renderAll();
      UI.toast(was === 'line' ? '已取消连线。' : '已取消智能填词。', 'info', 1600);
    } else {
      renderModeBanner();
      renderBoard();
      renderToolbar();
      renderWords();
    }
  }

  /* ------------------------------------------------------------------ *
   * 单词列表
   * ------------------------------------------------------------------ */

  function onWordGridClick(event) {
    const actionBtn = event.target.closest('[data-act]');
    if (actionBtn) {
      event.stopPropagation();
      const act = actionBtn.dataset.act;
      const wordId = actionBtn.dataset.word;
      const category = actionBtn.dataset.category;
      if (act === 'add-word') return openWordModal(null);
      if (act === 'line') return startLine(wordId);
      if (act === 'smart') return startSmart(wordId);
      if (act === 'edit-word') return openWordModal(wordId);
      if (act === 'word-condition') return openConditionModal(wordId);
      if (act === 'del-word') return deleteWord(wordId);
      if (act === 'del-solution') return deleteSolution(wordId, Number(actionBtn.dataset.index));
      if (act === 'toggle-category') return toggleCategory(category);
      if (act === 'move-category-up') return moveCategory(category, -1);
      if (act === 'move-category-down') return moveCategory(category, 1);
      if (act === 'rename-category') return renameCategory(category);
      if (act === 'move-word-up') return moveWord(wordId, -1);
      if (act === 'move-word-down') return moveWord(wordId, 1);
      return;
    }
    const card = event.target.closest('.word-card');
    if (card && card.dataset.word) selectWord(card.dataset.word);
  }

  function selectWord(wordId) {
    if (state.mode !== 'letter') cancelSpecialMode(true);
    state.selectedWordId = wordId;
    const word = state.puzzle.words.find(w => w.id === wordId);
    if (word) state.collapsedCategories.delete(C.categoryName(word));
    renderAll();
  }

  function syncCategories() {
    const used = new Set(state.puzzle.words.map(w => C.categoryName(w)).filter(Boolean));
    state.puzzle.categories = C.categoriesInOrder(state.puzzle).filter(name => used.has(name));
    return state.puzzle.categories;
  }

  function toggleCategory(category) {
    const name = String(category || '');
    if (state.collapsedCategories.has(name)) state.collapsedCategories.delete(name);
    else state.collapsedCategories.add(name);
    renderWords();
  }

  function moveCategory(category, direction) {
    const name = String(category || '');
    const order = syncCategories().slice();
    const index = order.indexOf(name);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= order.length) return;
    pushUndo('调整分类顺序');
    [order[index], order[target]] = [order[target], order[index]];
    state.puzzle.categories = order;
    renderStats();
    renderWords();
    scheduleSave();
  }

  function moveWord(wordId, direction) {
    const word = state.puzzle.words.find(w => w.id === wordId);
    if (!word) return;
    const group = C.groupWordsByCategory(state.puzzle).find(g => g.words.some(w => w.id === wordId));
    if (!group) return;
    const localIndex = group.words.findIndex(w => w.id === wordId);
    const neighbor = group.words[localIndex + direction];
    if (!neighbor) return;
    const all = state.puzzle.words;
    const a = all.findIndex(w => w.id === word.id);
    const b = all.findIndex(w => w.id === neighbor.id);
    if (a < 0 || b < 0) return;
    pushUndo('调整题目顺序');
    [all[a], all[b]] = [all[b], all[a]];
    state.selectedWordId = word.id;
    renderStats();
    renderWords();
    scheduleSave();
  }

  function renameCategory(category) {
    const oldName = String(category || '');
    if (!oldName) return;
    const body =
      '<div class="field">' +
        '<label for="categoryName">分类名称</label>' +
        '<input class="input" id="categoryName" maxlength="24" autocomplete="off" value="' + UI.escapeHtml(oldName) + '">' +
        '<div class="field-hint">这个分类下的所有单词会一起改名，题目顺序不变。</div>' +
      '</div>' +
      '<div class="callout callout-info">' + UI.icon('info', 17) +
        '<span>分类名称会显示在试玩页的题目分组上。留空会取消分类。</span>' +
      '</div>';
    UI.openModal({
      title: '重命名分类',
      eyebrow: 'Category',
      body,
      actions: [
        { label: '取消' },
        {
          label: '保存',
          primary: true,
          icon: 'check',
          onClick: ctx => {
            const nextName = String(ctx.body.querySelector('#categoryName').value || '').trim().slice(0, 24);
            if (nextName === oldName) return true;
            if (nextName && state.puzzle.words.some(w => w.id !== undefined && C.categoryName(w) === nextName && C.categoryName(w) !== oldName)) {
              UI.toast('已经有同名分类了，请换一个名称。', 'error');
              return false;
            }
            pushUndo('重命名分类');
            const beforeOrder = C.categoriesInOrder(state.puzzle);
            const beforeIndex = beforeOrder.indexOf(oldName);
            state.puzzle.words.forEach(w => {
              if (C.categoryName(w) === oldName) w.category = nextName;
            });
            const order = beforeOrder.filter(name => name !== oldName && name !== nextName);
            if (nextName) {
              const at = beforeIndex < 0 ? order.length : Math.min(beforeIndex, order.length);
              order.splice(at, 0, nextName);
            }
            const used = new Set(state.puzzle.words.map(w => C.categoryName(w)).filter(Boolean));
            state.puzzle.categories = order.filter(name => used.has(name));
            if (state.collapsedCategories.has(oldName)) {
              state.collapsedCategories.delete(oldName);
              if (nextName) state.collapsedCategories.add(nextName);
            }
            renderAll();
            scheduleSave();
            UI.toast(nextName ? '分类已重命名为「' + nextName + '」。' : '已取消这个分类。', 'success', 2200);
            return true;
          }
        }
      ],
      onMount: ctx => {
        const input = ctx.body.querySelector('#categoryName');
        if (input) setTimeout(() => { input.focus(); input.select(); }, 60);
      }
    });
  }

  async function deleteSolution(wordId, index) {
    const word = state.puzzle.words.find(w => w.id === wordId);
    if (!word) return;
    const list = state.answer.solutions[wordId] || [];
    if (index < 0 || index >= list.length) return;
    pushUndo('删除标答连线');
    list.splice(index, 1);
    if (!list.length) delete state.answer.solutions[wordId];
    renderAll();
    scheduleSave();
    UI.toast('已删除「' + word.text + '」的一条标答连线。', 'info', 2000);
  }

  async function deleteWord(wordId) {
    const word = state.puzzle.words.find(w => w.id === wordId);
    if (!word) return;
    const paths = (state.answer.solutions[wordId] || []).length;
    const ok = await UI.confirm({
      title: '删除单词',
      message: '确定删除「' + word.text + '」吗？',
      detail: paths ? '它的 ' + paths + ' 条标答连线也会一起删除，操作可撤销。' : '操作可以撤销。',
      danger: true,
      okLabel: '删除单词'
    });
    if (!ok) return;
    cancelSpecialMode(true);
    pushUndo('删除单词 ' + word.text);
    state.puzzle.words = state.puzzle.words.filter(w => w.id !== wordId);
    delete state.answer.solutions[wordId];
    if (state.answer.checks) delete state.answer.checks[wordId];
    syncCategories();
    if (state.selectedWordId === wordId) {
      state.selectedWordId = state.puzzle.words[0] ? state.puzzle.words[0].id : null;
    }
    renderAll();
    scheduleSave();
    UI.toast('已删除「' + word.text + '」。', 'info', 2000);
  }

  function openWordModal(wordId) {
    const editing = wordId ? state.puzzle.words.find(w => w.id === wordId) : null;
    if (wordId && !editing) return;
    const selected = state.puzzle.words.find(w => w.id === state.selectedWordId) || null;
    const templateWord = editing || selected || state.puzzle.words[0] || null;
    const defaultCategory = editing
      ? editing.category
      : (selected ? selected.category : (C.categoriesInOrder(state.puzzle)[0] || ''));
    const body =
      '<div class="field">' +
        '<label for="wordText">单词</label>' +
        '<input class="input" id="wordText" maxlength="24" autocomplete="off" spellcheck="false" placeholder="例如 MOON" style="text-transform:uppercase;letter-spacing:.12em;font-family:var(--serif);font-size:19px;font-weight:650" value="' + UI.escapeHtml(editing ? editing.text : '') + '">' +
        '<div class="field-hint">仅英文字母，2–24 个字符；不允许与已有单词重复。</div>' +
      '</div>' +
      '<div class="input-row">' +
        '<div class="field" style="flex:1.4">' +
          '<label for="wordCategory">分类（玩家可见）</label>' +
          '<input class="input" id="wordCategory" maxlength="24" autocomplete="off" placeholder="例如 动物 / 自然" value="' + UI.escapeHtml(defaultCategory || '') + '">' +
        '</div>' +
        '<div class="field" style="flex:.7">' +
          '<label for="wordRepeat">出现次数 m</label>' +
          '<input class="input" id="wordRepeat" type="number" min="1" max="20" inputmode="numeric" value="' + (editing ? editing.repeat : 1) + '">' +
        '</div>' +
      '</div>' +
      '<div class="callout callout-info">' + UI.icon('info', 17) +
        '<span>出现次数 m 表示玩家必须找到 m 条<strong>不同</strong>的连线才算完成这个单词。分类会用于题目分组和进度条。</span>' +
      '</div>' +
      '<div class="callout callout-tip">' + UI.icon('target', 17) +
        '<span>' + (editing
          ? '这个单词的距离条件是 <strong class="mono">' + UI.escapeHtml(C.describeCondition(C.wordCondition(state.puzzle, editing))) + '</strong>，可在题目卡上单独修改。'
          : '新单词会复制 <strong>' + UI.escapeHtml(templateWord ? templateWord.text : '默认') + '</strong> 的距离条件：<strong class="mono">' + UI.escapeHtml(C.describeCondition(templateWord ? C.wordCondition(state.puzzle, templateWord) : state.puzzle.condition)) + '</strong>。') +
        '</span>' +
      '</div>';

    UI.openModal({
      title: editing ? '编辑单词' : '添加单词',
      eyebrow: editing ? 'Edit word' : 'New word',
      body,
      actions: [
        { label: '取消' },
        {
          label: editing ? '保存单词' : '添加单词',
          primary: true,
          icon: 'check',
          onClick: async ctx => {
            const textInput = ctx.body.querySelector('#wordText');
            const text = C.normalizeWordText(textInput.value);
            if (!C.isValidWordText(text)) {
              UI.toast('单词需要 2–24 个英文字母。', 'error');
              textInput.focus();
              return false;
            }
            const duplicate = state.puzzle.words.find(w => w.text === text && w.id !== wordId);
            if (duplicate) {
              UI.toast('已经有单词「' + text + '」了，请合并为同一道题。', 'error');
              return false;
            }
            const category = String(ctx.body.querySelector('#wordCategory').value || '').trim().slice(0, 24);
            const repeat = Math.max(1, Math.min(20, Math.round(Number(ctx.body.querySelector('#wordRepeat').value) || 1)));
            if (editing) {
              const oldText = editing.text;
              const paths = state.answer.solutions[wordId] || [];
              if (oldText !== text && paths.length) {
                const ok = await UI.confirm({
                  title: '修改单词会清空标答',
                  message: '「' + oldText + '」已有 ' + paths.length + ' 条标答连线。',
                  detail: '修改为「' + text + '」后，原连线不再匹配，将被清空。操作可以撤销。',
                  danger: true,
                  okLabel: '修改并清空'
                });
                if (!ok) return false;
              }
              pushUndo('编辑单词 ' + oldText);
              editing.text = text;
              editing.category = category;
              editing.repeat = repeat;
              if (oldText !== text) delete state.answer.solutions[wordId];
              else if (paths.length > repeat) {
                state.answer.solutions[wordId] = paths.slice(0, repeat);
              }
              syncCategories();
              renderAll();
              scheduleSave();
              UI.toast('已更新单词「' + text + '」。', 'success', 2200);
            } else {
              pushUndo('添加单词 ' + text);
              const condition = C.deepClone(templateWord ? C.wordCondition(state.puzzle, templateWord) : state.puzzle.condition);
              const word = { id: C.newId('w'), text, category, repeat, condition };
              state.puzzle.words.push(word);
              state.selectedWordId = word.id;
              state.collapsedCategories.delete(category);
              syncCategories();
              renderAll();
              scheduleSave();
              UI.toast('已添加「' + text + '」，可以点「连线」录入标答。', 'success', 2800);
            }
          }
        }
      ],
      onMount: ctx => {
        const input = ctx.body.querySelector('#wordText');
        if (input) {
          input.addEventListener('input', () => {
            const pos = input.selectionStart;
            input.value = input.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 24);
            try { input.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
          });
          setTimeout(() => input.focus(), 60);
        }
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 棋盘尺寸
   * ------------------------------------------------------------------ */

  function openSizeModal() {
    const p = state.puzzle;
    const body =
      '<div class="input-row">' +
        '<div class="field"><label for="sizeW">列数（x）</label><input class="input" id="sizeW" type="number" min="3" max="16" value="' + p.width + '" inputmode="numeric"></div>' +
        '<div class="field"><label for="sizeH">行数（y）</label><input class="input" id="sizeH" type="number" min="3" max="16" value="' + p.height + '" inputmode="numeric"></div>' +
      '</div>' +
      '<div class="callout callout-info">' + UI.icon('info', 17) +
        '<span>调整尺寸会保留范围内的字母；越出边界的字母与失效标答会被移除。穿越边界时，棋盘尺寸改变会重新计算距离。</span>' +
      '</div>';
    UI.openModal({
      title: '棋盘尺寸',
      eyebrow: 'Board size',
      className: 'modal-small',
      body,
      actions: [
        { label: '取消' },
        {
          label: '应用尺寸',
          primary: true,
          onClick: async ctx => {
            const W = Math.max(3, Math.min(16, Math.round(Number(ctx.body.querySelector('#sizeW').value) || p.width)));
            const H = Math.max(3, Math.min(16, Math.round(Number(ctx.body.querySelector('#sizeH').value) || p.height)));
            if (W === p.width && H === p.height) return;
            let lost = 0;
            for (let y = 0; y < p.height; y++) {
              for (let x = 0; x < p.width; x++) {
                if (p.letters[y * p.width + x] && (x >= W || y >= H)) lost++;
              }
            }
            if (lost > 0) {
              const ok = await UI.confirm({
                title: '缩小棋盘',
                message: '有 ' + lost + ' 个字母会落在新棋盘之外。',
                detail: '这些字母会被删除，相关标答也会失效。操作可以撤销。',
                danger: true,
                okLabel: '继续调整'
              });
              if (!ok) return false;
            }
            pushUndo('调整棋盘尺寸');
            const newLetters = new Array(W * H).fill('');
            for (let y = 0; y < Math.min(H, p.height); y++) {
              for (let x = 0; x < Math.min(W, p.width); x++) {
                newLetters[y * W + x] = p.letters[y * p.width + x];
              }
            }
            p.width = W;
            p.height = H;
            p.letters = newLetters;
            let removed = 0;
            Object.keys(state.answer.solutions || {}).forEach(wordId => {
              const word = p.words.find(w => w.id === wordId);
              if (!word) { delete state.answer.solutions[wordId]; return; }
              const before = (state.answer.solutions[wordId] || []).length;
              state.answer.solutions[wordId] = (state.answer.solutions[wordId] || []).filter(path => C.validatePath({
                letters: p.letters, W: p.width, H: p.height,
                condition: C.wordCondition(p, word), wrap: p.wrap, word: word.text, path
              }).ok);
              removed += before - state.answer.solutions[wordId].length;
              if (!state.answer.solutions[wordId].length) delete state.answer.solutions[wordId];
            });
            invalidateAdjacency();
            state.mode = 'letter';
            state.linePath = [];
            state.lineWordId = null;
            state.smart = { wordId: null, cells: [], busy: false };
            renderAll();
            scheduleSave();
            requestAnimationFrame(fitBoard);
            UI.toast('尺寸已改为 ' + W + ' × ' + H + (removed ? '，移除 ' + removed + ' 条失效标答' : '') + '。', 'success', 3000);
          }
        }
      ]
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
    const vh = Math.max(240, Math.min(window.innerHeight * 0.58, 640));
    const base = Math.floor(Math.min(vw / p.width, vh / p.height, 64));
    state.baseCell = Math.max(20, base);
    applyZoom();
  }

  /* ------------------------------------------------------------------ *
   * 随机填字
   * ------------------------------------------------------------------ */

  function openRandomFill() {
    const p = state.puzzle;
    const empty = p.letters.reduce((n, ch) => n + (ch ? 0 : 1), 0);
    if (!empty) {
      UI.toast('棋盘已经填满了，没有空格。', 'info');
      return;
    }
    const weights = {};
    ALPHABET.forEach(ch => { weights[ch] = Number(C.LETTER_FREQ[ch].toFixed(2)); });
    const grid = ALPHABET.map(ch =>
      '<label class="weight-cell"><span>' + ch + '</span><input type="number" min="0" step="0.01" data-weight="' + ch + '" value="' + weights[ch] + '" aria-label="' + ch + ' 权重"></label>'
    ).join('');
    const body =
      '<p class="muted small" style="margin-bottom:12px">棋盘上还有 <strong>' + empty + '</strong> 个空格。可填满，也可只填一部分。</p>' +
      '<div class="field">' +
        '<label for="fillCount">填充数量</label>' +
        '<input class="input" id="fillCount" type="number" min="1" max="' + empty + '" value="' + empty + '" inputmode="numeric">' +
        '<div class="field-hint">不能超过空格数量；留空表示全部填满。</div>' +
      '</div>' +
      '<div class="field">' +
        '<div class="btn-row" style="justify-content:space-between;margin-bottom:6px">' +
          '<span class="field-label">字母权重</span>' +
          '<span class="btn-row">' +
            '<button class="btn btn-ghost btn-sm" type="button" id="presetFreq">英文频率</button>' +
            '<button class="btn btn-ghost btn-sm" type="button" id="presetEqual">等权重</button>' +
          '</span>' +
        '</div>' +
        '<div class="weight-grid" id="weightGrid">' + grid + '</div>' +
        '<div class="field-hint">权重为 0 的字母不会被选中。只会写入空格，不会覆盖已有字母。</div>' +
      '</div>' +
      '<div class="callout callout-info">' + UI.icon('info', 17) +
        '<span>随机字母可能改变可解性。填完后建议用「求解 / 校验」检查一遍。</span>' +
      '</div>';
    UI.openModal({
      title: '随机填字',
      eyebrow: 'Fill letters',
      className: 'modal-wide',
      body,
      actions: [
        { label: '取消' },
        {
          label: '填充',
          primary: true,
          icon: 'sparkles',
          onClick: ctx => {
            const inputs = Array.from(ctx.body.querySelectorAll('[data-weight]'));
            const weightMap = {};
            let total = 0;
            inputs.forEach(input => {
              const value = Math.max(0, Number(input.value) || 0);
              weightMap[input.dataset.weight] = value;
              total += value;
            });
            if (total <= 0) {
              UI.toast('至少给一个字母设置大于 0 的权重。', 'error');
              return false;
            }
            const countInput = ctx.body.querySelector('#fillCount');
            let count = countInput.value === '' ? empty : Math.round(Number(countInput.value) || 0);
            count = Math.max(1, Math.min(empty, count));
            const cells = [];
            for (let i = 0; i < p.letters.length; i++) if (!p.letters[i]) cells.push(i);
            for (let i = cells.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              const t = cells[i]; cells[i] = cells[j]; cells[j] = t;
            }
            pushUndo('随机填入 ' + count + ' 个字母');
            for (let i = 0; i < count; i++) {
              const ch = C.pickWeighted(weightMap);
              if (ch) p.letters[cells[i]] = ch;
            }
            invalidateAdjacency();
            renderAll();
            scheduleSave();
            UI.toast('已随机填入 ' + count + ' 个字母。', 'success', 2400);
          }
        }
      ],
      onMount: ctx => {
        ctx.body.querySelector('#presetFreq').addEventListener('click', () => {
          ctx.body.querySelectorAll('[data-weight]').forEach(input => {
            input.value = Number(C.LETTER_FREQ[input.dataset.weight].toFixed(2));
          });
        });
        ctx.body.querySelector('#presetEqual').addEventListener('click', () => {
          ctx.body.querySelectorAll('[data-weight]').forEach(input => { input.value = '1'; });
        });
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 条件编辑器
   * ------------------------------------------------------------------ */

  function openConditionModal(wordId) {
    const p = state.puzzle;
    const word = p.words.find(w => w.id === wordId) || p.words.find(w => w.id === state.selectedWordId);
    if (!word) {
      UI.toast('请先添加并选择一个单词，再设置它自己的距离条件。', 'warn');
      return;
    }
    state.selectedWordId = word.id;
    // 必须深拷贝：normalizeCondition 对已归一化对象会原样返回，
    // 直接编辑 draft 会在“取消”时也悄悄改掉当前单词。
    let draft = C.deepClone(C.wordCondition(p, word));
    let wrapDraft = p.wrap;
    let checkExpr = C.answerCheck(state.answer, word.id);
    const originalCondition = C.normalizeCondition(draft);

    const body =
      '<div class="callout callout-info" style="margin:0 0 14px">' + UI.icon('info', 17) +
        '<span>这里只设置 <strong class="mono">' + UI.escapeHtml(word.text) + '</strong> 的距离条件；其它单词的条件互不影响。</span>' +
      '</div>' +
      '<div class="cond-section">' +
        '<h3><span class="num">1</span>距离基准与边界</h3>' +
        '<div class="desc">区间和公式都会按这个基准计算。选择 n² 时可以直接写 5、8 这类整数。</div>' +
        '<div class="callout callout-tip" style="margin:0 0 12px">' + UI.icon('info', 17) +
          '<span>「' + UI.escapeHtml(word.text) + '」必须是<strong>直线连法</strong>，不能转弯；这里设置的是它每一步距离要满足的条件。</span>' +
        '</div>' +
        '<div class="btn-row" style="justify-content:space-between">' +
          '<div class="btn-group" id="basisGroup">' +
            '<button class="btn" type="button" data-basis="n" aria-pressed="' + (draft.basis === 'n') + '">距离 n</button>' +
            '<button class="btn" type="button" data-basis="n2" aria-pressed="' + (draft.basis === 'n2') + '">距离平方 n²</button>' +
          '</div>' +
          '<label class="check"><input type="checkbox" id="wrapToggle" ' + (wrapDraft ? 'checked' : '') + '><span>允许穿越边界 <small>整关共用，取绝对值最小的等价位移</small></span></label>' +
        '</div>' +
      '</div>' +
      '<div class="cond-section">' +
        '<h3><span class="num">2</span>距离区间</h3>' +
        '<div class="desc">支持闭/开区间与单边区间；「' + UI.escapeHtml(word.text) + '」的每一步都必须满足这里的整体条件。</div>' +
        '<div class="template-row">' +
          '<button class="template-btn" type="button" data-template="n1">n = 1</button>' +
          '<button class="template-btn" type="button" data-template="n2_5">n² = 5</button>' +
          '<button class="template-btn" type="button" data-template="range">n ∈ [2, 3]</button>' +
          '<button class="template-btn" type="button" data-template="any">不限距离</button>' +
        '</div>' +
        '<div class="interval-list" id="intervalList"></div>' +
        '<div class="cond-add-row">' +
          '<button class="btn btn-ghost btn-sm" type="button" data-cact="add-interval">' + UI.icon('plus', 14) + '添加区间</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-cact="add-integer">' + UI.icon('plus', 14) + '整数距离 Z</button>' +
          '<span class="btn-group" id="intervalOp" style="margin-left:auto">' +
            '<button class="btn" type="button" data-iop="and" aria-pressed="' + (draft.intervalOp === 'and') + '">全部满足</button>' +
            '<button class="btn" type="button" data-iop="or" aria-pressed="' + (draft.intervalOp === 'or') + '">任一满足</button>' +
          '</span>' +
        '</div>' +
      '</div>' +
      '<div class="cond-section">' +
        '<h3><span class="num">3</span>附加算术条件</h3>' +
        '<div class="desc">可用变量：<span class="mono">dx, dy, adx, ady, n, n2</span>；运算符 <span class="mono">+ - * / % ^ &lt; &lt;= &gt; &gt;= == != &amp;&amp; || !</span>；函数 <span class="mono">abs, sqrt, min, max, floor, ceil, round, sign</span>。用公式可以做奇偶、方向、步长等额外限制。</div>' +
        '<div class="formula-list" id="extraList"></div>' +
        '<div class="cond-add-row">' +
          '<button class="btn btn-ghost btn-sm" type="button" data-cact="add-extra">' + UI.icon('plus', 14) + '添加公式</button>' +
          '<span class="btn-group" id="extraOp">' +
            '<button class="btn" type="button" data-eop="and" aria-pressed="' + (draft.extraOp === 'and') + '">全部满足</button>' +
            '<button class="btn" type="button" data-eop="or" aria-pressed="' + (draft.extraOp === 'or') + '">任一满足</button>' +
          '</span>' +
        '</div>' +
      '</div>' +
      '<div class="cond-section">' +
        '<h3><span class="num">4</span>区间与公式的组合</h3>' +
        '<div class="desc">决定距离区间与附加公式之间是交集还是并集。</div>' +
        '<div class="btn-group" id="combineGroup">' +
          '<button class="btn" type="button" data-combine="and" aria-pressed="' + (draft.combine === 'and') + '">同时满足（且）</button>' +
          '<button class="btn" type="button" data-combine="or" aria-pressed="' + (draft.combine === 'or') + '">任一满足（或）</button>' +
        '</div>' +
      '</div>' +
      '<div class="summary-box" id="condPreview"></div>' +
      '<ul class="warn-list" id="condWarnings"></ul>' +
      '<div class="cond-section">' +
        '<h3>允许位移预览</h3>' +
        '<div class="desc" id="offsetCaption"></div>' +
        '<div class="offset-preview" id="offsetPreview"></div>' +
      '</div>' +
      '<div class="cond-section">' +
        '<h3><span class="num">5</span>内部校验公式（玩家不可见）</h3>' +
        '<div class="desc">可选。写一个与「' + UI.escapeHtml(word.text) + '」条件等价的公式，例如 <span class="mono">dx*dx + dy*dy == 5</span>；系统会在所有可能位移上逐一比对，帮助检查 n 的计算是否正确。试玩页不会显示这里的内容。</div>' +
        '<input class="input formula-input" id="checkExpr" value="' + UI.escapeHtml(checkExpr) + '" placeholder="例如 dx*dx + dy*dy == 5" spellcheck="false">' +
        '<div class="btn-row" style="margin-top:8px">' +
          '<button class="btn btn-ghost btn-sm" type="button" data-cact="check-equiv">' + UI.icon('target', 15) + '校验等价性</button>' +
        '</div>' +
        '<div id="equivResult" style="margin-top:8px"></div>' +
      '</div>';

    let previewTimer = null;
    const modal = UI.openModal({
      title: '判定条件 · ' + word.text,
      eyebrow: word.text + ' 的距离规则',
      className: 'modal-wide',
      body,
      actions: [
        { label: '取消' },
        {
          label: '应用条件',
          primary: true,
          icon: 'check',
          onClick: () => applyCondition()
        }
      ],
      onMount: ctx => {
        const bodyEl = ctx.body;
        renderIntervalList(bodyEl);
        renderExtraList(bodyEl);
        refreshSummary(bodyEl);
        bindConditionEvents(bodyEl);
      }
    });

    function renderIntervalList(bodyEl) {
      const host = bodyEl.querySelector('#intervalList');
      if (!draft.intervals.length) {
        host.innerHTML = '<div class="interval-empty">还没有距离区间。不加区间时只看附加公式；两者都为空则允许任意距离。</div>';
        return;
      }
      host.innerHTML = draft.intervals.map((iv, index) => {
        if (iv.kind === 'integer') {
          return '<div class="interval-row integer-row" data-index="' + index + '">' +
            '<span class="row-label">#' + (index + 1) + '</span>' +
            '<span class="mono">' + (draft.basis === 'n2' ? 'n² ∈ ℤ' : 'n ∈ ℤ') + '</span>' +
            '<span class="muted tiny">' + (draft.basis === 'n2' ? '（n² 总是整数，此条件恒真）' : '只接受整数距离，例如 1、2、3') + '</span>' +
            '<button class="icon-btn sm danger" type="button" style="margin-left:auto" data-cact="remove-interval" data-index="' + index + '" aria-label="删除区间">' + UI.icon('x', 14) + '</button>' +
          '</div>';
        }
        return '<div class="interval-row" data-index="' + index + '">' +
          '<span class="row-label">#' + (index + 1) + '</span>' +
          '<input class="input" type="number" step="0.1" data-iv-field="a" value="' + (iv.a === null ? '' : iv.a) + '" placeholder="下界" aria-label="区间下界">' +
          '<span class="sep">～</span>' +
          '<input class="input" type="number" step="0.1" data-iv-field="b" value="' + (iv.b === null ? '' : iv.b) + '" placeholder="上界" aria-label="区间上界">' +
          '<label class="open-toggle" title="下界是否开放"><input type="checkbox" data-iv-field="openA" ' + (iv.openA ? 'checked' : '') + '>开</label>' +
          '<label class="open-toggle" title="上界是否开放"><input type="checkbox" data-iv-field="openB" ' + (iv.openB ? 'checked' : '') + '>开</label>' +
          '<button class="icon-btn sm danger" type="button" style="margin-left:auto" data-cact="remove-interval" data-index="' + index + '" aria-label="删除区间">' + UI.icon('x', 14) + '</button>' +
        '</div>';
      }).join('');
    }

    function renderExtraList(bodyEl) {
      const host = bodyEl.querySelector('#extraList');
      if (!draft.extras.length) {
        host.innerHTML = '<div class="interval-empty">没有附加公式。只靠上面的距离区间也可以。</div>';
        return;
      }
      host.innerHTML = draft.extras.map((src, index) =>
        '<div class="formula-row" data-extra-index="' + index + '">' +
          '<input class="input" data-extra-input="1" value="' + UI.escapeHtml(src) + '" placeholder="例如 dx % 2 == 0" spellcheck="false">' +
          '<button class="icon-btn sm danger" type="button" data-cact="remove-extra" data-index="' + index + '" aria-label="删除公式">' + UI.icon('x', 14) + '</button>' +
        '</div>'
      ).join('');
    }

    function readDraft(bodyEl) {
      bodyEl.querySelectorAll('#intervalList [data-index]').forEach(row => {
        const index = Number(row.dataset.index);
        const iv = draft.intervals[index];
        if (!iv || iv.kind === 'integer') return;
        const a = row.querySelector('[data-iv-field="a"]');
        const b = row.querySelector('[data-iv-field="b"]');
        const oa = row.querySelector('[data-iv-field="openA"]');
        const ob = row.querySelector('[data-iv-field="openB"]');
        if (a) iv.a = a.value === '' ? null : Number(a.value);
        if (b) iv.b = b.value === '' ? null : Number(b.value);
        if (oa) iv.openA = oa.checked;
        if (ob) iv.openB = ob.checked;
      });
      bodyEl.querySelectorAll('[data-extra-index]').forEach(row => {
        const index = Number(row.dataset.extraIndex);
        const input = row.querySelector('[data-extra-input]');
        if (input) draft.extras[index] = input.value;
      });
    }

    function updateToggles(bodyEl) {
      bodyEl.querySelectorAll('[data-basis]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.basis === draft.basis)));
      bodyEl.querySelectorAll('[data-iop]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.iop === draft.intervalOp)));
      bodyEl.querySelectorAll('[data-eop]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.eop === draft.extraOp)));
      bodyEl.querySelectorAll('[data-combine]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.combine === draft.combine)));
    }

    function refreshSummary(bodyEl) {
      const normalized = C.normalizeCondition({
        basis: draft.basis,
        intervals: draft.intervals,
        intervalOp: draft.intervalOp,
        extras: draft.extras.filter(Boolean),
        extraOp: draft.extraOp,
        combine: draft.combine
      });
      bodyEl.querySelector('#condPreview').innerHTML =
        '<span class="label">玩家将看到</span>' +
        UI.escapeHtml(C.describeCondition(normalized)) +
        (wrapDraft ? ' <span class="chip gold" style="height:20px;font-size:10px;margin-left:4px">可穿越边界 *</span>' : '');
      const warnings = C.conditionWarnings(normalized);
      bodyEl.querySelector('#condWarnings').innerHTML = warnings.map(w => '<li>' + UI.escapeHtml(w) + '</li>').join('');
      updateToggles(bodyEl);
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => {
        if (!document.body.contains(bodyEl)) return;
        readDraft(bodyEl);
        renderOffsetPreview(bodyEl);
      }, 120);
    }

    function renderOffsetPreview(bodyEl) {
      const normalized = C.normalizeCondition({
        basis: draft.basis,
        intervals: draft.intervals,
        intervalOp: draft.intervalOp,
        extras: draft.extras.filter(Boolean),
        extraOp: draft.extraOp,
        combine: draft.combine
      });
      let offsets = [];
      try {
        offsets = C.allowedOffsets({
          width: p.width, height: p.height, wrap: wrapDraft, condition: normalized
        });
      } catch (_) { offsets = []; }
      const set = new Set(offsets.map(o => o.dx + ',' + o.dy));
      let r = 4;
      if (!offsets.length) r = 2;
      else {
        const maxAbs = Math.max(...offsets.map(o => Math.max(Math.abs(o.dx), Math.abs(o.dy))));
        if (maxAbs > 4) r = Math.min(6, maxAbs);
      }
      const n = r * 2 + 1;
      let html = '';
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx === 0 && dy === 0) {
            html += '<span class="offset-cell center" title="起点">•</span>';
          } else if (set.has(dx + ',' + dy)) {
            const n2 = dx * dx + dy * dy;
            html += '<span class="offset-cell on" title="dx=' + dx + ', dy=' + dy + ' · n=' + C.formatDistance(n2) + '">' + C.formatDistance(n2) + '</span>';
          } else {
            html += '<span class="offset-cell" title="dx=' + dx + ', dy=' + dy + '"></span>';
          }
        }
      }
      const host = bodyEl.querySelector('#offsetPreview');
      host.style.setProperty('--n', n);
      host.innerHTML = html;
      bodyEl.querySelector('#offsetCaption').innerHTML =
        '横轴为 dx、纵轴为 dy（单位：格），绿色表示允许。当前共 <strong>' + offsets.length + '</strong> 种不同位移' +
        (r > 4 ? '；预览只显示 ±' + r + ' 格，超出的位移仍然有效。' : '。');
    }

    function bindConditionEvents(bodyEl) {
      bodyEl.addEventListener('click', async event => {
        const basisBtn = event.target.closest('[data-basis]');
        if (basisBtn) {
          readDraft(bodyEl);
          draft.basis = basisBtn.dataset.basis === 'n2' ? 'n2' : 'n';
          renderIntervalList(bodyEl);
          refreshSummary(bodyEl);
          return;
        }
        const iop = event.target.closest('[data-iop]');
        if (iop) { draft.intervalOp = iop.dataset.iop === 'or' ? 'or' : 'and'; refreshSummary(bodyEl); return; }
        const eop = event.target.closest('[data-eop]');
        if (eop) { draft.extraOp = eop.dataset.eop === 'or' ? 'or' : 'and'; refreshSummary(bodyEl); return; }
        const comb = event.target.closest('[data-combine]');
        if (comb) { draft.combine = comb.dataset.combine === 'or' ? 'or' : 'and'; refreshSummary(bodyEl); return; }
        const template = event.target.closest('[data-template]');
        if (template) {
          if (template.dataset.template === 'n1') { draft.basis = 'n'; draft.intervals = [{ kind: 'interval', a: 1, b: 1, openA: false, openB: false }]; }
          if (template.dataset.template === 'n2_5') { draft.basis = 'n2'; draft.intervals = [{ kind: 'interval', a: 5, b: 5, openA: false, openB: false }]; }
          if (template.dataset.template === 'range') { draft.basis = 'n'; draft.intervals = [{ kind: 'interval', a: 2, b: 3, openA: false, openB: false }]; }
          if (template.dataset.template === 'any') { draft.intervals = []; draft.extras = []; }
          renderIntervalList(bodyEl);
          renderExtraList(bodyEl);
          refreshSummary(bodyEl);
          return;
        }
        const cact = event.target.closest('[data-cact]');
        if (!cact) return;
        const act = cact.dataset.cact;
        if (act === 'add-interval') {
          readDraft(bodyEl);
          draft.intervals.push({ kind: 'interval', a: 1, b: 2, openA: false, openB: false });
          renderIntervalList(bodyEl);
          refreshSummary(bodyEl);
        } else if (act === 'add-integer') {
          readDraft(bodyEl);
          draft.intervals.push({ kind: 'integer' });
          renderIntervalList(bodyEl);
          refreshSummary(bodyEl);
        } else if (act === 'remove-interval') {
          readDraft(bodyEl);
          draft.intervals.splice(Number(cact.dataset.index), 1);
          renderIntervalList(bodyEl);
          refreshSummary(bodyEl);
        } else if (act === 'add-extra') {
          readDraft(bodyEl);
          draft.extras.push('');
          renderExtraList(bodyEl);
          refreshSummary(bodyEl);
          const inputs = bodyEl.querySelectorAll('[data-extra-input]');
          if (inputs.length) inputs[inputs.length - 1].focus();
        } else if (act === 'remove-extra') {
          readDraft(bodyEl);
          draft.extras.splice(Number(cact.dataset.index), 1);
          renderExtraList(bodyEl);
          refreshSummary(bodyEl);
        } else if (act === 'check-equiv') {
          readCheckExpr();
          const result = C.checkEquivalence({
            width: p.width, height: p.height, wrap: wrapDraft,
            condition: C.normalizeCondition(draft)
          }, checkExpr, C.normalizeCondition(draft));
          const host = bodyEl.querySelector('#equivResult');
          if (result.ok) {
            host.innerHTML = '<div class="check-result ok">' + UI.escapeHtml(result.message) + '</div>';
          } else if (result.error) {
            host.innerHTML = '<div class="check-result bad">' + UI.escapeHtml(result.error) + '</div>';
          } else {
            host.innerHTML = '<div class="check-result bad">' + UI.escapeHtml(result.message) +
              '<ul>' + result.mismatches.slice(0, 6).map(m =>
                '<li class="mono">dx=' + m.dx + ', dy=' + m.dy + ' → 条件 ' + (m.condition ? '通过' : '拒绝') + '，公式 ' + (m.check ? '通过' : '拒绝') + '</li>'
              ).join('') + '</ul></div>';
          }
        }
      });
      bodyEl.addEventListener('input', event => {
        if (event.target.id === 'wrapToggle') { wrapDraft = event.target.checked; refreshSummary(bodyEl); return; }
        if (event.target.id === 'checkExpr') { checkExpr = event.target.value; return; }
        if (event.target.closest('#intervalList') || event.target.closest('#extraList')) {
          readDraft(bodyEl);
          refreshSummary(bodyEl);
        }
      });
      bodyEl.addEventListener('change', event => {
        if (event.target.id === 'wrapToggle') { wrapDraft = event.target.checked; refreshSummary(bodyEl); return; }
        if (event.target.closest('#intervalList')) { readDraft(bodyEl); refreshSummary(bodyEl); }
      });
    }

    function readCheckExpr() {
      const input = document.body.querySelector('#checkExpr');
      if (input) checkExpr = input.value;
    }

    function applyCondition() {
      const bodyEl = document.querySelector('dialog[open] .modal-body');
      if (!bodyEl) return false;
      readDraft(bodyEl);
      readCheckExpr();
      const normalized = C.normalizeCondition({
        basis: draft.basis,
        intervals: draft.intervals,
        intervalOp: draft.intervalOp,
        extras: draft.extras.filter(Boolean),
        extraOp: draft.extraOp,
        combine: draft.combine
      });
      for (const iv of normalized.intervals) {
        if (iv.kind === 'interval' && iv.a === null && iv.b === null) {
          UI.toast('距离区间至少需要填写一个边界。', 'error');
          return false;
        }
      }
      for (const src of normalized.extras) {
        const res = C.validateExpression(src);
        if (!res.ok) {
          UI.toast('附加公式「' + src + '」不可用：' + res.error.replace(/^公式有误：/, ''), 'error', 4800);
          return false;
        }
        if (!C.expressionIsBoolean(src)) {
          UI.toast('附加公式「' + src + '」不是比较式，无法用于判定。', 'error', 4400);
          return false;
        }
      }
      const conditionChanged = state.puzzle.wrap !== wrapDraft ||
        JSON.stringify(originalCondition) !== JSON.stringify(normalized) ||
        C.answerCheck(state.answer, word.id) !== checkExpr.trim();
      if (conditionChanged) {
        pushUndo('修改「' + word.text + '」的条件');
        word.condition = normalized;
        state.puzzle.wrap = wrapDraft;
        if (!state.answer.checks) state.answer.checks = {};
        if (checkExpr.trim()) state.answer.checks[word.id] = checkExpr.trim();
        else delete state.answer.checks[word.id];
        state.mode = 'letter';
        state.linePath = [];
        state.lineWordId = null;
        state.smart = { wordId: null, cells: [], busy: false };
        invalidateAdjacency();
        renderAll();
        scheduleSave();
        const invalid = countInvalidSolutions();
        requestAnimationFrame(fitBoard);
        UI.toast(invalid
          ? '「' + word.text + '」的条件已更新；有 ' + invalid + ' 条旧标答不再符合条件，已保留待处理。'
          : '「' + word.text + '」的判定条件已更新。', invalid ? 'warn' : 'success', 4200);
      }
      return true;
    }

    function countInvalid() {
      return invalidatedCounts().invalid;
    }
  }

  /* ------------------------------------------------------------------ *
   * 求解 / 校验
   * ------------------------------------------------------------------ */

  function openSolveModal() {
    const p = state.puzzle;
    let solveData = null;
    const checkRows = p.words.map(w => {
      const expr = C.answerCheck(state.answer, w.id);
      return '<div class="equiv-word">' +
        '<div class="equiv-word-head">' +
          '<span class="mono" style="color:var(--ink);font-weight:700">' + UI.escapeHtml(w.text) + '</span>' +
          '<span class="chip ghost">' + UI.escapeHtml(C.describeCondition(C.wordCondition(p, w))) + '</span>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-equiv-word="' + UI.escapeHtml(w.id) + '"' + (expr ? '' : ' disabled') + '>' +
            UI.icon('target', 14) + '校验' +
          '</button>' +
        '</div>' +
        '<div class="muted tiny mono" style="margin:3px 0 0">' + (expr ? UI.escapeHtml(expr) : '未填写校验公式') + '</div>' +
        '<div data-equiv-out="' + UI.escapeHtml(w.id) + '"></div>' +
      '</div>';
    }).join('') || '<div class="muted small">还没有单词。</div>';
    const body =
      '<div class="summary-box"><span class="label">距离条件</span>' +
        '每个单词独立设置 · 只枚举直线连法' + (p.wrap ? ' · 可穿越边界' : '') +
      '</div>' +
      '<div class="btn-row" style="gap:5px;margin-top:8px">' +
        p.words.map(w => '<span class="chip ghost">' + UI.escapeHtml(w.text) + ' · ' + UI.escapeHtml(C.describeCondition(C.wordCondition(p, w))) + '</span>').join('') +
      '</div>' +
      '<div class="btn-row" style="margin:12px 0">' +
        '<button class="btn btn-primary btn-sm" type="button" data-solve-act="run">' + UI.icon('refresh', 15) + '重新求解</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-solve-act="autofill">' + UI.icon('check', 15) + '自动补全缺失标答</button>' +
      '</div>' +
      '<div id="solveResults"><div class="solve-loading"><span class="spinner"></span>正在枚举可能的连法…</div></div>' +
      '<hr class="divider">' +
      '<h3 style="font-size:14px;margin-bottom:4px">标答校验</h3>' +
      '<div class="muted small" style="margin-bottom:9px">检查已录入的每条线是否满足当前单词、字母和距离条件。</div>' +
      '<div id="solutionCheck"></div>' +
      '<hr class="divider">' +
      '<h3 style="font-size:14px;margin-bottom:4px">内部等价校验</h3>' +
      '<div class="muted small" style="margin-bottom:8px">每个单词可以有一条独立的校验公式，只保存在答案文件中。' +
        (state.answer.check ? ' 旧版通用公式：<span class="mono">' + UI.escapeHtml(state.answer.check) + '</span>' : '') +
      '</div>' +
      '<div class="equiv-list">' + checkRows + '</div>';

    const modal = UI.openModal({
      title: '求解 / 校验',
      eyebrow: 'Solve & verify',
      className: 'modal-wide',
      body,
      actions: [{ label: '关闭' }],
      onMount: ctx => {
        const bodyEl = ctx.body;
        renderSolutionCheck(bodyEl);
        bodyEl.addEventListener('click', async event => {
          const act = event.target.closest('[data-solve-act]');
          if (act) {
            if (act.dataset.solveAct === 'run') runSolve(bodyEl);
            if (act.dataset.solveAct === 'autofill') autoFill(bodyEl);
            return;
          }
          const adopt = event.target.closest('[data-adopt]');
          if (adopt) {
            const wordId = adopt.dataset.word;
            const index = Number(adopt.dataset.index);
            const item = solveData && solveData.find(x => x.word.id === wordId);
            if (!item || !item.paths[index]) return;
            const path = item.paths[index];
            const existing = state.answer.solutions[wordId] || [];
            if (existing.some(old => C.pathsEqual(old, path))) {
              UI.toast('这条连线已经存在。', 'warn');
              return;
            }
            pushUndo('采用求解连线');
            if (!state.answer.solutions[wordId]) state.answer.solutions[wordId] = [];
            state.answer.solutions[wordId].push(path);
            renderAll();
            scheduleSave();
            UI.toast('已采用一条求解结果。', 'success', 2200);
            modal.close();
            return;
          }
          const clean = event.target.closest('[data-clean-invalid]');
          if (clean) {
            const ok = await UI.confirm({
              title: '清理失效标答',
              message: '将移除所有不符合当前条件的标答连线。',
              detail: '操作可以撤销。',
              danger: true,
              okLabel: '清理'
            });
            if (!ok) return;
            const validation = C.validateSolutions(state.puzzle, state.answer);
            let removed = 0;
            const invalidWordIds = [];
            state.puzzle.words.forEach(w => {
              const invalid = validation.invalid[w.id] || [];
              if (!invalid.length) return;
              invalidWordIds.push({ word: w, keys: new Set(invalid.map(item => C.pathKey(item.path))) });
            });
            if (!invalidWordIds.length) return;
            pushUndo('清理失效标答');
            invalidWordIds.forEach(({ word, keys }) => {
              const before = (state.answer.solutions[word.id] || []).length;
              state.answer.solutions[word.id] = (state.answer.solutions[word.id] || []).filter(path => !keys.has(C.pathKey(path)));
              removed += before - state.answer.solutions[word.id].length;
              if (!state.answer.solutions[word.id].length) delete state.answer.solutions[word.id];
            });
            renderAll();
            scheduleSave();
            UI.toast('已清理 ' + removed + ' 条失效标答。', 'success');
            modal.close();
            return;
          }
          const equiv = event.target.closest('[data-equiv-word]');
          if (equiv) {
            const word = p.words.find(w => w.id === equiv.dataset.equivWord);
            if (!word) return;
            const expr = C.answerCheck(state.answer, word.id);
            const result = C.checkEquivalence(p, expr, C.wordCondition(p, word));
            const host = bodyEl.querySelector('[data-equiv-out="' + word.id + '"]');
            if (!host) return;
            if (result.ok) {
              host.innerHTML = '<div class="check-result ok">' + UI.escapeHtml(result.message) + '</div>';
            } else if (result.error) {
              host.innerHTML = '<div class="check-result bad">' + UI.escapeHtml(result.error) + '</div>';
            } else {
              host.innerHTML = '<div class="check-result bad">' + UI.escapeHtml(result.message) +
                '<ul>' + result.mismatches.slice(0, 8).map(m =>
                  '<li class="mono">dx=' + m.dx + ', dy=' + m.dy + ' → 条件 ' + (m.condition ? '通过' : '拒绝') + '，公式 ' + (m.check ? '通过' : '拒绝') + '</li>'
                ).join('') + '</ul></div>';
            }
          }
        });
        runSolve(bodyEl);
      }
    });

    function renderSolutionCheck(bodyEl) {
      const validation = C.validateSolutions(p, state.answer);
      let invalidTotal = 0;
      const rows = p.words.map(w => {
        const valid = (validation.valid[w.id] || []).length;
        const invalid = (validation.invalid[w.id] || []).length;
        invalidTotal += invalid;
        const complete = valid >= w.repeat;
        return '<div class="solve-path" style="padding:6px 0;border-bottom:1px dashed var(--line)">' +
          '<strong class="mono" style="color:var(--ink)">' + UI.escapeHtml(w.text) + '</strong>' +
          '<span class="chip ghost" style="height:20px;font-size:10px">' + UI.escapeHtml(C.describeCondition(C.wordCondition(p, w))) + '</span>' +
          '<span class="chip ' + (complete ? 'green' : 'gold') + '" style="height:20px;font-size:10px">' +
            (complete ? '完成' : '缺少') + ' ' + Math.min(valid, w.repeat) + '/' + w.repeat +
          '</span>' +
          (invalid ? '<span class="chip red" style="height:20px;font-size:10px">' + invalid + ' 条失效</span>' : '') +
          '<span class="muted tiny" style="margin-left:auto">' + (invalid ? '需要修正' : '') + '</span>' +
        '</div>';
      }).join('');
      const host = bodyEl.querySelector('#solutionCheck');
      host.innerHTML = (rows || '<div class="muted small">还没有单词。</div>') +
        (invalidTotal ? '<div class="btn-row" style="margin-top:9px"><button class="btn btn-danger btn-sm" type="button" data-clean-invalid>清理失效标答</button></div>' : '');
    }

    async function runSolve(bodyEl) {
      const host = bodyEl.querySelector('#solveResults');
      const runBtn = bodyEl.querySelector('[data-solve-act="run"]');
      const autoBtn = bodyEl.querySelector('[data-solve-act="autofill"]');
      host.innerHTML = '<div class="solve-loading"><span class="spinner"></span>正在枚举可能的连法…（最多几秒）</div>';
      if (runBtn) runBtn.disabled = true;
      if (autoBtn) autoBtn.disabled = true;
      await new Promise(resolve => setTimeout(resolve, 30));
      const validation = C.validateSolutions(p, state.answer);
      const results = [];
      for (const word of p.words) {
        const stored = state.answer.solutions[word.id] || [];
        const condition = C.wordCondition(p, word);
        const adjacency = getAdjacency(condition);
        const res = C.findPaths({
          letters: p.letters, W: p.width, H: p.height,
          condition, wrap: p.wrap, adjacency,
          word: word.text,
          excludePaths: stored,
          limit: 24, maxNodes: 130000, timeMs: 320
        });
        results.push({
          word,
          validCount: (validation.valid[word.id] || []).length,
          invalidCount: (validation.invalid[word.id] || []).length,
          paths: res.paths,
          truncated: res.truncated
        });
      }
      solveData = results;
      if (!document.body.contains(host)) return;
      host.innerHTML = '<div class="solve-list">' + results.map(item => {
        const storedValid = Math.min(item.validCount, item.word.repeat);
        const complete = item.validCount >= item.word.repeat;
        const pathRows = item.paths.slice(0, 6).map((path, index) =>
          '<div class="solve-path">' +
            '<span class="path-text" title="' + UI.escapeHtml(UI.pathLabel(path)) + '">' +
              UI.escapeHtml(UI.pathLabel(path)) +
            '</span>' +
            '<button class="btn btn-ghost" type="button" data-adopt data-word="' + UI.escapeHtml(item.word.id) + '" data-index="' + index + '">采用</button>' +
          '</div>'
        ).join('');
        return '<div class="solve-word">' +
          '<div class="solve-word-head">' +
            '<span class="word">' + UI.escapeHtml(item.word.text) + '</span>' +
            '<span class="chip ghost">' + UI.escapeHtml(C.describeCondition(C.wordCondition(p, item.word))) + '</span>' +
            '<span class="chip ' + (complete ? 'green' : 'ghost') + '">标答 ' + storedValid + '/' + item.word.repeat + '</span>' +
            (item.invalidCount ? '<span class="chip red">' + item.invalidCount + ' 失效</span>' : '') +
            '<span class="meta">' +
              '<span class="chip ' + (item.paths.length ? 'accent' : 'ghost') + '">' + (item.paths.length ? '另有 ' + item.paths.length + ' 种连法' : '没有其它连法') + '</span>' +
              (item.truncated ? '<span class="chip gold">搜索已达上限</span>' : '') +
            '</span>' +
          '</div>' +
          (pathRows
            ? '<div class="solve-paths">' + pathRows + (item.paths.length > 6 ? '<div class="muted tiny">还有 ' + (item.paths.length - 6) + ' 种未列出…</div>' : '') + '</div>'
            : '<div class="solve-empty">' + (item.validCount ? '没有找到其它合法连法。' : '当前没有找到解；可能是棋盘空缺、字母不足或搜索被截断。') + '</div>') +
        '</div>';
      }).join('') + '</div>';
      const rBtn = bodyEl.querySelector('[data-solve-act="run"]');
      const aBtn = bodyEl.querySelector('[data-solve-act="autofill"]');
      if (rBtn) rBtn.disabled = false;
      if (aBtn) aBtn.disabled = false;
    }

    async function autoFill(bodyEl) {
      if (!solveData) {
        UI.toast('请先等待求解完成。', 'warn');
        return;
      }
      const additions = [];
      solveData.forEach(item => {
        const existing = state.answer.solutions[item.word.id] || [];
        let need = item.word.repeat - item.validCount;
        if (need <= 0) return;
        for (const path of item.paths) {
          if (need <= 0) break;
          if (existing.some(old => C.pathsEqual(old, path))) continue;
          if (additions.some(a => a.wordId === item.word.id && C.pathsEqual(a.path, path))) continue;
          additions.push({ wordId: item.word.id, path });
          need--;
        }
      });
      if (!additions.length) {
        UI.toast('没有可以自动补全的标答；可能需要先填字母或放宽条件。', 'warn', 4000);
        return;
      }
      const ok = await UI.confirm({
        title: '自动补全标答',
        message: '将采用 ' + additions.length + ' 条求解结果补全缺失的标答。',
        detail: '这些连线都符合当前条件；操作可以撤销。',
        okLabel: '补全',
        primary: true
      });
      if (!ok) return;
      pushUndo('自动补全标答');
      additions.forEach(({ wordId, path }) => {
        if (!state.answer.solutions[wordId]) state.answer.solutions[wordId] = [];
        state.answer.solutions[wordId].push(path);
      });
      renderAll();
      scheduleSave();
      modal.close();
      const stillMissing = state.puzzle.words.filter(w => {
        const v = C.validateSolutions(state.puzzle, state.answer);
        return (v.valid[w.id] || []).length < w.repeat;
      });
      UI.toast('已补全 ' + additions.length + ' 条标答' + (stillMissing.length ? '；仍有 ' + stillMissing.length + ' 个单词未完成。' : '。'), stillMissing.length ? 'warn' : 'success', 4200);
    }
  }

  /* ------------------------------------------------------------------ *
   * 导入 / 导出
   * ------------------------------------------------------------------ */

  function openIOModal() {
    const body =
      '<div class="callout callout-info" style="margin-top:2px">' + UI.icon('info', 17) +
        '<span>题目文件和答案文件必须分开保存。题目 JSON 不包含标答；答案 JSON 只包含连线路径。</span>' +
      '</div>' +
      '<div class="cond-section">' +
        '<h3>导出</h3>' +
        '<div class="desc">导出的文件名会自动带上关卡名称。</div>' +
        '<div class="btn-row">' +
          '<button class="btn btn-primary btn-sm" type="button" id="exportPuzzleBtn">' + UI.icon('download', 15) + '导出题目 JSON</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" id="exportAnswerBtn">' + UI.icon('flag', 15) + '导出答案 JSON</button>' +
        '</div>' +
      '</div>' +
      '<div class="cond-section">' +
        '<h3>导入</h3>' +
        '<div class="desc">导入题目会作为新关卡打开；导入答案只会合并到当前关卡。</div>' +
        '<div class="btn-row">' +
          '<button class="btn btn-ghost btn-sm" type="button" id="importPuzzleBtn">' + UI.icon('upload', 15) + '导入题目 JSON</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" id="importAnswerBtn">' + UI.icon('upload', 15) + '导入答案 JSON</button>' +
        '</div>' +
      '</div>' +
      '<div class="cond-section">' +
        '<h3>本地保存</h3>' +
        '<div class="desc">当前关卡与答案分别保存在浏览器 localStorage 中；清理浏览器数据会丢失，请定期导出备份。</div>' +
      '</div>';
    const modal = UI.openModal({
      title: '导入 / 导出',
      eyebrow: 'JSON data',
      className: 'modal-small',
      body,
      actions: [{ label: '关闭' }],
      onMount: ctx => {
        ctx.body.querySelector('#exportPuzzleBtn').addEventListener('click', () => {
          UI.download(C.safeFileName(state.puzzle.name) + '.puzzle.json', S.exportPuzzle(state.puzzle));
          UI.toast('题目 JSON 已导出（不含答案）。', 'success');
        });
        ctx.body.querySelector('#exportAnswerBtn').addEventListener('click', () => {
          const count = Object.values(state.answer.solutions || {}).reduce((n, list) => n + list.length, 0);
          if (!count) {
            UI.toast('当前还没有录入标答连线。', 'warn');
            return;
          }
          UI.download(C.safeFileName(state.puzzle.name) + '.answer.json', S.exportAnswer(state.answer));
          UI.toast('答案 JSON 已单独导出。', 'success');
        });
        ctx.body.querySelector('#importPuzzleBtn').addEventListener('click', async () => {
          persist();
          const file = await UI.pickTextFile();
          if (!file) return;
          try {
            const data = JSON.parse(file.text);
            const res = S.importPuzzle(data);
            UI.toast('已导入为新关卡，正在打开…', 'success', 1800);
            modal.close();
            setTimeout(() => {
              location.href = 'editor.html?id=' + encodeURIComponent(res.puzzle.id);
            }, 220);
          } catch (err) {
            UI.toast('导入题目失败：' + (err.message || err), 'error', 4800);
          }
        });
        ctx.body.querySelector('#importAnswerBtn').addEventListener('click', async () => {
          const file = await UI.pickTextFile();
          if (!file) return;
          try {
            const data = JSON.parse(file.text);
            let payload = data;
            if (data.puzzleId && data.puzzleId !== state.puzzle.id) {
              const ok = await UI.confirm({
                title: '答案文件属于另一个 id',
                message: '这个答案的 puzzleId 与当前关卡不一致。',
                detail: '如果它是当前关卡的备份或副本，可以继续导入；连线路径会按单词 id 合并，不符合当前条件的线会被标记。',
                okLabel: '仍然导入',
                cancelLabel: '取消'
              });
              if (!ok) return;
              payload = Object.assign({}, data, { puzzleId: state.puzzle.id });
            }
            const res = S.importAnswer(payload, state.puzzle.id);
            if (!res.ok) UI.toast('答案已载入，但存储空间不足。', 'warn');
            const loaded = S.getAnswer(state.puzzle.id);
            if (loaded) state.answer = loaded;
            renderAll();
            scheduleSave();
            modal.close();
            UI.toast('答案 JSON 已合并到当前关卡。', 'success', 2600);
          } catch (err) {
            UI.toast('导入答案失败：' + (err.message || err), 'error', 4800);
          }
        });
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 缓存与键盘
   * ------------------------------------------------------------------ */

  function invalidateAdjacency() {
    if (state.adjacencyCache) state.adjacencyCache.clear();
  }

  function getAdjacency(condition) {
    const p = state.puzzle;
    const cond = C.normalizeCondition(condition || p.condition);
    const key = p.width + 'x' + p.height + ':' + (p.wrap ? 1 : 0) + ':' + JSON.stringify(cond);
    if (!state.adjacencyCache) state.adjacencyCache = new Map();
    if (!state.adjacencyCache.has(key)) {
      state.adjacencyCache.set(key, C.buildAdjacency(p.letters, p.width, p.height, cond, p.wrap));
    }
    return state.adjacencyCache.get(key);
  }

  function countInvalidSolutions() {
    return invalidatedCounts().invalid;
  }

  function onKeyDown(event) {
    const target = event.target;
    const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
    const editing = tag === 'input' || tag === 'textarea' || tag === 'select' || (target && target.isContentEditable);
    if (editing) return;
    const hasDialog = !!document.querySelector('dialog[open]');
    if (hasDialog) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) redo(); else undo();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      redo();
      return;
    }
    if (event.key === 'Escape') {
      if (state.mode !== 'letter') {
        event.preventDefault();
        cancelSpecialMode();
      }
      return;
    }
    const cell = target && target.classList && target.classList.contains('cell') ? target : null;
    if (/^[a-zA-Z]$/.test(event.key)) {
      event.preventDefault();
      state.brush = event.key.toUpperCase();
      state.eraser = false;
      if (state.mode !== 'letter') cancelSpecialMode(true);
      updateAlphabetState();
      if (cell) {
        placeLetter(Number(cell.dataset.x), Number(cell.dataset.y), state.brush);
      }
      return;
    }
    if ((event.key === 'Backspace' || event.key === 'Delete') && cell) {
      event.preventDefault();
      eraseCell(Number(cell.dataset.x), Number(cell.dataset.y));
    }
  }
})();
