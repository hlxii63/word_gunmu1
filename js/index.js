/* 字格 · 首页 / 本地关卡库 */
(function () {
  'use strict';
  const C = window.WGCore;
  const S = window.WGStore;
  const UI = window.WGUI;
  const D = window.WGDemo;

  let levels = [];

  function boot() {
    if (D && D.levels) S.seedDemoLevels(D.levels);
    renderMiniBoard();
    bindEvents();
    if (!S.available()) {
      UI.toast('浏览器不允许本地存储，本页的修改可能无法保留。', 'warn', 6000);
    }
    refresh();
  }

  function renderMiniBoard() {
    const host = UI.qs('#miniBoard');
    if (!host) return;
    let letters;
    try {
      letters = C.normalizePuzzle(D.levels[0].puzzle).letters;
    } catch (_) {
      letters = ['S','K','C','A','T','U','R','D','L','M','N','P','E','N','O','B','E','Q','E','W','F','E','L','E','L'];
    }
    const lit = new Set(['2,0', '3,0', '4,0', '0,0', '0,1', '0,2']);
    host.innerHTML = letters.map((ch, i) => {
      const x = i % 5;
      const y = Math.floor(i / 5);
      const cls = 'mini-cell' + ((x + y) % 2 ? ' alt' : '') + (lit.has(x + ',' + y) ? ' lit' : '');
      return '<span class="' + cls + '">' + UI.escapeHtml(ch || '') + '</span>';
    }).join('');
  }

  function refresh() {
    levels = S.listPuzzles();
    renderLevels();
    renderStats();
  }

  function renderStats() {
    const stats = S.stats();
    let completeWords = 0;
    levels.forEach(item => {
      const answer = S.getAnswer(item.puzzle.id);
      if (!answer) return;
      try {
        const check = C.validateSolutions(item.puzzle, answer);
        item.puzzle.words.forEach(w => {
          if ((check.valid[w.id] || []).length >= w.repeat) completeWords++;
        });
      } catch (_) { /* ignore */ }
    });
    const set = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.textContent = value;
    };
    set('statLevels', stats.levels);
    set('statWords', stats.words);
    set('statCells', stats.cells);
    set('statAnswers', completeWords);
  }

  function renderLevels() {
    const grid = UI.qs('#levelGrid');
    const empty = UI.qs('#emptyState');
    if (!grid) return;
    if (!levels.length) {
      grid.innerHTML = '';
      empty.classList.remove('hide');
      return;
    }
    empty.classList.add('hide');
    grid.innerHTML = levels.map(item => cardHtml(item)).join('');
  }

  function answerInfo(puzzle) {
    const answer = S.getAnswer(puzzle.id);
    if (!answer) {
      return { has: false, completeWords: 0, validPaths: 0, invalidPaths: 0, total: 0 };
    }
    try {
      const check = C.validateSolutions(puzzle, answer);
      let completeWords = 0;
      let validPaths = 0;
      let invalidPaths = 0;
      puzzle.words.forEach(w => {
        const valid = (check.valid[w.id] || []).length;
        const invalid = (check.invalid[w.id] || []).length;
        validPaths += valid;
        invalidPaths += invalid;
        if (valid >= w.repeat) completeWords++;
      });
      return { has: true, completeWords, validPaths, invalidPaths, total: puzzle.words.length, check };
    } catch (_) {
      return { has: true, completeWords: 0, validPaths: 0, invalidPaths: 0, total: puzzle.words.length };
    }
  }

  function cardHtml(item) {
    const p = item.puzzle;
    const info = answerInfo(p);
    const diff = Number.isInteger(p.difficulty) ? p.difficulty : Number(p.difficulty).toFixed(1);
    const words = p.words || [];
    const shown = words.slice(0, 4);
    const more = words.length - shown.length;
    const wordChips = shown.map(w =>
      '<span class="chip ghost" title="' + UI.escapeHtml(w.text + (w.category ? ' · ' + w.category : '') + (w.repeat > 1 ? ' ×' + w.repeat : '')) + '">' +
      UI.escapeHtml(w.text) + (w.repeat > 1 ? '<span class="muted">×' + w.repeat + '</span>' : '') + '</span>'
    ).join('') + (more > 0 ? '<span class="more">+' + more + '</span>' : '');
    const wordRules = Array.from(new Set(p.words.map(w => C.describeCondition(C.wordCondition(p, w)))));
    const rule = wordRules.length > 1
      ? wordRules.length + ' 种每词条件'
      : (wordRules[0] || '每个单词独立条件');
    let statusClass = '';
    let statusText = '';
    if (!words.length) {
      statusClass = 'warn';
      statusText = '尚未添加单词';
    } else if (info.completeWords >= words.length) {
      statusClass = 'good';
      statusText = '标答完整 · ' + words.length + ' 词';
    } else if (info.completeWords > 0) {
      statusClass = 'warn';
      statusText = '标答 ' + info.completeWords + '/' + words.length + ' 词' + (info.invalidPaths ? ' · ' + info.invalidPaths + ' 条失效' : '');
    } else if (info.has && info.invalidPaths) {
      statusClass = 'warn';
      statusText = '标答需重新校验';
    } else {
      statusText = '尚未录入标答';
    }
    const answerBtn = info.validPaths > 0
      ? '<button class="icon-btn" type="button" title="导出答案 JSON" aria-label="导出答案 JSON" data-act="export-answer" data-id="' + UI.escapeHtml(p.id) + '">' +
        UI.icon('flag', 16) + '</button>'
      : '';
    return '<article class="level-card">' +
      '<div class="level-card-top">' +
        '<div style="min-width:0">' +
          '<div class="level-name">' + UI.escapeHtml(p.name) + (p.wrap ? '<span class="wrap-star" title="可穿越边界">*</span>' : '') + '</div>' +
          '<div class="meta-line" style="margin-top:6px">' +
            '<span>' + p.width + ' × ' + p.height + '</span><span class="dot"></span>' +
            '<span>' + words.length + ' 个单词</span><span class="dot"></span>' +
            '<span>' + UI.relTime(p.meta && p.meta.updatedAt) + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="level-diff" title="预估难度"><strong>' + diff + '</strong><span>难度</span></div>' +
      '</div>' +
      '<div class="level-words">' + (wordChips || '<span class="muted small">点击编辑添加单词</span>') + '</div>' +
      '<div class="level-rule">' + UI.icon('target', 14) + '<span class="mono">' + UI.escapeHtml(rule) + '</span>' +
        (p.wrap ? '<span class="chip gold" style="height:21px;font-size:10px">穿越</span>' : '') +
      '</div>' +
      '<div class="level-foot">' +
        '<span class="level-status ' + statusClass + '"><span class="badge-dot"></span>' + UI.escapeHtml(statusText) + '</span>' +
        '<div class="btn-row" style="gap:4px">' +
          '<a class="btn btn-soft btn-sm" href="play.html?id=' + encodeURIComponent(p.id) + '">' + UI.icon('play', 14) + '试玩</a>' +
          '<a class="btn btn-ghost btn-sm" href="editor.html?id=' + encodeURIComponent(p.id) + '">' + UI.icon('edit', 14) + '编辑</a>' +
          '<div class="level-menu">' +
            '<button class="icon-btn" type="button" title="导出题目 JSON" aria-label="导出题目 JSON" data-act="export-puzzle" data-id="' + UI.escapeHtml(p.id) + '">' + UI.icon('download', 16) + '</button>' +
            answerBtn +
            '<button class="icon-btn danger" type="button" title="删除关卡" aria-label="删除关卡" data-act="delete" data-id="' + UI.escapeHtml(p.id) + '">' + UI.icon('trash', 16) + '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function bindEvents() {
    UI.qs('#newBtn').addEventListener('click', openNewLevel);
    UI.qs('#heroNewBtn').addEventListener('click', openNewLevel);
    UI.qs('#emptyNewBtn').addEventListener('click', openNewLevel);
    UI.qs('#rulesBtn').addEventListener('click', () => WGRules.show());
    ['importBtn', 'heroImportBtn', 'importBtn2', 'emptyImportBtn'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', importJson);
    });
    UI.qs('#levelGrid').addEventListener('click', onGridClick);
  }

  function openNewLevel() {
    const body =
      '<div class="field">' +
        '<label for="newName">关卡名称</label>' +
        '<input class="input" id="newName" maxlength="40" value="我的关卡 ' + (levels.length + 1) + '" autocomplete="off">' +
      '</div>' +
      '<div class="input-row">' +
        '<div class="field"><label for="newW">列数（x）</label><input class="input" id="newW" type="number" min="3" max="16" value="6" inputmode="numeric"></div>' +
        '<div class="field"><label for="newH">行数（y）</label><input class="input" id="newH" type="number" min="3" max="16" value="6" inputmode="numeric"></div>' +
        '<div class="field"><label for="newDiff">预估难度</label><input class="input" id="newDiff" type="number" min="1" max="10" value="3" inputmode="numeric"></div>' +
      '</div>' +
      '<label class="check" style="margin-top:2px">' +
        '<input type="checkbox" id="newWrap">' +
        '<span>允许穿越边界 <small>连线从棋盘一边穿出、从对边继续。会在线索名称旁标记 *。</small></span>' +
      '</label>' +
      '<div class="callout callout-info">' + UI.icon('info', 17) +
        '<span>创建后可以先放字母、再加单词。棋盘尺寸最大 16 × 16；标答需要之后逐条录入。</span>' +
      '</div>';
    UI.openModal({
      title: '新建关卡',
      eyebrow: 'New level',
      body,
      actions: [
        { label: '取消' },
        {
          label: '创建并编辑',
          primary: true,
          icon: 'arrowRight',
          onClick: ctx => {
            const name = String(ctx.body.querySelector('#newName').value || '').trim() || '未命名关卡';
            const width = Math.max(3, Math.min(16, Math.round(Number(ctx.body.querySelector('#newW').value) || 6)));
            const height = Math.max(3, Math.min(16, Math.round(Number(ctx.body.querySelector('#newH').value) || 6)));
            const difficulty = Math.max(1, Math.min(10, Math.round(Number(ctx.body.querySelector('#newDiff').value) || 3)));
            const wrap = ctx.body.querySelector('#newWrap').checked;
            const puzzle = C.newPuzzle({ name, width, height, difficulty, wrap });
            const saved = S.savePuzzle(puzzle);
            if (!saved.ok) UI.toast('本地存储空间不足，关卡可能无法保留。', 'warn', 5000);
            location.href = 'editor.html?id=' + encodeURIComponent(puzzle.id);
          }
        }
      ]
    });
  }

  async function importJson() {
    const file = await UI.pickTextFile('.json,application/json');
    if (!file) return;
    let data;
    try {
      data = JSON.parse(file.text);
    } catch (err) {
      UI.toast('JSON 解析失败：' + err.message, 'error');
      return;
    }
    try {
      const isAnswer = data.format === 'word-gunmu-answer' || (data.puzzleId && data.solutions && !data.width);
      if (isAnswer) {
        const puzzleId = data.puzzleId;
        if (!puzzleId || !S.getPuzzle(puzzleId)) {
          UI.toast('找不到这道题（puzzleId 不匹配）。请先导入题目 JSON。', 'error', 5200);
          return;
        }
        const res = S.importAnswer(data, puzzleId);
        if (!res.ok) UI.toast('答案已载入，但浏览器存储空间不足。', 'warn');
        else UI.toast('答案 JSON 已导入，合并到对应关卡。', 'success');
        refresh();
        return;
      }
      const normalized = C.normalizePuzzle(data);
      const existing = S.getPuzzle(normalized.id);
      if (existing) {
        const overwrite = await UI.confirm({
          title: '关卡已存在',
          message: '本地已有 id 相同的关卡「' + existing.name + '」。',
          detail: '覆盖会保留原有的答案数据，适合恢复备份；作为新关卡导入会分配新 id。',
          okLabel: '覆盖',
          cancelLabel: '作为新关卡'
        });
        if (overwrite) {
          normalized.meta = normalized.meta || {};
          normalized.meta.updatedAt = C.nowIso();
          S.savePuzzle(normalized);
          refresh();
          UI.toast('已覆盖关卡「' + normalized.name + '」。', 'success');
          return;
        }
      }
      const res = S.importPuzzle(data);
      refresh();
      UI.toast(res.renamed
        ? '已作为新关卡导入（原 id 已存在，已重新分配）。'
        : '题目「' + res.puzzle.name + '」已导入。', 'success');
    } catch (err) {
      UI.toast(err.message || '导入失败', 'error', 5000);
    }
  }

  async function onGridClick(event) {
    const btn = event.target.closest('[data-act]');
    if (!btn) return;
    event.preventDefault();
    const id = btn.dataset.id;
    const item = levels.find(x => x.puzzle.id === id);
    if (!item) return;
    const p = item.puzzle;
    if (btn.dataset.act === 'export-puzzle') {
      UI.download(C.safeFileName(p.name) + '.puzzle.json', S.exportPuzzle(p));
      UI.toast('题目 JSON 已导出（不含答案）。', 'success');
      return;
    }
    if (btn.dataset.act === 'export-answer') {
      const answer = S.getAnswer(id);
      if (!answer) {
        UI.toast('这道题还没有标答。', 'warn');
        return;
      }
      UI.download(C.safeFileName(p.name) + '.answer.json', S.exportAnswer(answer));
      UI.toast('答案 JSON 已单独导出，请妥善保管。', 'success');
      return;
    }
    if (btn.dataset.act === 'delete') {
      const ok = await UI.confirm({
        title: '删除关卡',
        message: '确定删除「' + p.name + '」吗？',
        detail: '题目、标答与试玩进度都会从本浏览器移除，无法撤销。导出过的文件不受影响。',
        danger: true,
        okLabel: '删除'
      });
      if (!ok) return;
      S.deletePuzzle(id);
      refresh();
      UI.toast('已删除「' + p.name + '」。', 'success');
    }
  }

  boot();
})();
