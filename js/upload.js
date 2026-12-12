/* 字格 · 上传社区关卡 */
(function () {
  'use strict';
  const C = window.WGCore;
  const S = window.WGStore;
  const UI = window.WGUI;
  const API = window.WGAPI;

  const state = {
    me: null,
    rawPuzzle: null,
    rawAnswer: null,
    puzzle: null,
    answer: null,
    check: null,
    sourceName: '',
    publishing: false
  };

  let els = {};

  document.addEventListener('DOMContentLoaded', boot);

  async function boot() {
    els = {
      gate: document.getElementById('gate'),
      gateTitle: document.getElementById('gateTitle'),
      gateText: document.getElementById('gateText'),
      gateLogin: document.getElementById('gateLogin'),
      content: document.getElementById('uploadContent'),
      authSlot: document.getElementById('authSlot'),
      localSelect: document.getElementById('localSelect'),
      puzzleFile: document.getElementById('puzzleFile'),
      answerFile: document.getElementById('answerFile'),
      previewCard: document.getElementById('previewCard'),
      previewBadge: document.getElementById('previewBadge'),
      previewBody: document.getElementById('previewBody'),
      metaCard: document.getElementById('metaCard'),
      title: document.getElementById('titleInput'),
      description: document.getElementById('descriptionInput'),
      publish: document.getElementById('publishBtn'),
      status: document.getElementById('publishStatus')
    };
    const host = await WGHost.probe();
    if (host.static) {
      WGHost.banner();
      const foot = document.querySelector('.foot-note');
      if (foot) foot.classList.add('hide');
      els.gate.hidden = false;
      els.gateTitle.textContent = '纯静态版不能上传';
      els.gateText.textContent = 'GitHub Pages 这类静态托管没有后端，上传和社区题库都用不了。' +
        (host.reason ? '（' + host.reason + '）' : '') + '可以在本机关卡库出题、导出 JSON 备份。';
      els.gateLogin.textContent = '进入本机关卡库';
      els.gateLogin.href = 'index.html';
      return;
    }
    state.me = await API.me(true);
    renderAuth();
    if (!state.me || state.me.status !== 'active') {
      renderGate();
      return;
    }
    els.content.hidden = false;
    fillLocalSelect();
    bindEvents();
    const localId = UI.getParam('local');
    if (localId) {
      els.localSelect.value = localId;
      loadLocal(localId);
    }
  }

  function renderAuth() {
    const user = state.me;
    if (!user) {
      els.authSlot.innerHTML = '<a class="btn btn-primary" href="account.html?next=upload.html">登录 / 注册</a>';
      return;
    }
    els.authSlot.innerHTML = '<a class="user-chip" href="account.html?next=upload.html"><span class="user-avatar">' +
      UI.escapeHtml((user.displayName || user.username).slice(0, 1).toUpperCase()) +
      '</span><span class="user-chip-text"><strong>' + UI.escapeHtml(user.displayName || user.username) +
      '</strong><small>' + (user.status === 'pending' ? '待审核' : user.status === 'restricted' ? '已限制' : '已登录') +
      '</small></span></a>';
  }

  function renderGate() {
    const user = state.me;
    let title = '需要登录';
    let text = '注册并通过开发者审核后，才能上传社区关卡。';
    if (user && user.status === 'pending') {
      title = '正在等待审核';
      text = '你的注册申请已提交。开发者通过后，这个页面会自动解锁。';
    } else if (user && user.status === 'restricted') {
      title = '账号已被限制';
      text = '当前账号不能上传关卡。' + (user.restrictedReason ? '原因：' + user.restrictedReason : '');
    } else if (user && user.status === 'rejected') {
      title = '注册申请未通过';
      text = '这个账号暂时不能使用社区上传功能。';
    }
    els.gate.hidden = false;
    els.gateTitle.textContent = title;
    els.gateText.textContent = text;
    if (user) {
      els.gateLogin.textContent = '查看账号状态';
      els.gateLogin.href = 'account.html?next=upload.html';
    }
  }

  function fillLocalSelect() {
    let levels = [];
    try { levels = S.listPuzzles(); } catch (_) { levels = []; }
    els.localSelect.innerHTML = '<option value="">— 不载入，手动选择文件 —</option>' +
      levels.map(item => {
        const has = !!S.getAnswer(item.puzzle.id);
        return '<option value="' + UI.escapeHtml(item.puzzle.id) + '">' +
          UI.escapeHtml(item.puzzle.name) + ' · ' + item.puzzle.words.length + ' 词' +
          (has ? ' · 有标答' : ' · 无标答') + '</option>';
      }).join('');
  }

  function bindEvents() {
    els.localSelect.addEventListener('change', () => loadLocal(els.localSelect.value));
    els.puzzleFile.addEventListener('change', () => readFile(els.puzzleFile, 'puzzle'));
    els.answerFile.addEventListener('change', () => readFile(els.answerFile, 'answer'));
    els.publish.addEventListener('click', publish);
  }

  function loadLocal(id) {
    if (!id) return;
    const puzzle = S.getPuzzle(id);
    if (!puzzle) return;
    const answer = S.getAnswer(id);
    state.rawPuzzle = C.deepClone(puzzle);
    state.rawAnswer = answer ? C.deepClone(answer) : null;
    state.sourceName = '本机关卡库 · ' + puzzle.name;
    setData();
    if (!answer) UI.toast('这个本机关卡还没有录入标答，请再选择答案 JSON。', 'warn', 4200);
  }

  async function readFile(input, kind) {
    const file = input.files && input.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (kind === 'puzzle') {
        state.rawPuzzle = data;
        state.sourceName = file.name;
      } else {
        state.rawAnswer = data;
      }
      setData();
    } catch (err) {
      UI.toast('JSON 读取失败：' + (err.message || err), 'error', 4800);
      input.value = '';
    }
  }

  function setData() {
    state.puzzle = null;
    state.answer = null;
    state.check = null;
    if (!state.rawPuzzle) {
      els.previewCard.hidden = true;
      els.metaCard.hidden = true;
      return;
    }
    try {
      state.puzzle = C.normalizePuzzle(state.rawPuzzle);
    } catch (err) {
      els.previewCard.hidden = false;
      els.metaCard.hidden = true;
      els.previewBadge.textContent = '题目有问题';
      els.previewBody.innerHTML = '<div class="callout callout-warn">' + UI.icon('info', 17) + '<span>' + UI.escapeHtml(err.message || '题目格式不正确。') + '</span></div>';
      return;
    }
    if (state.rawAnswer) {
      try {
        state.answer = C.normalizeAnswer(state.rawAnswer, state.puzzle.id);
        state.check = C.validateSolutions(state.puzzle, state.answer);
      } catch (err) {
        state.answer = null;
        state.check = null;
        els.previewCard.hidden = false;
        els.metaCard.hidden = true;
        els.previewBadge.textContent = '答案有问题';
        els.previewBody.innerHTML = '<div class="callout callout-warn">' + UI.icon('info', 17) + '<span>' + UI.escapeHtml(err.message || '答案格式不正确。') + '</span></div>';
        return;
      }
    }
    els.previewCard.hidden = false;
    els.metaCard.hidden = false;
    els.title.value = state.puzzle.name || '';
    renderPreview();
  }

  function renderPreview() {
    const p = state.puzzle;
    const check = state.check;
    let complete = 0;
    let invalid = 0;
    p.words.forEach(word => {
      if (check) {
        const valid = (check.valid[word.id] || []).length;
        if (valid >= word.repeat) complete++;
        invalid += (check.invalid[word.id] || []).length;
      }
    });
    const allGood = !!check && complete === p.words.length && invalid === 0;
    els.previewBadge.textContent = !check
      ? '还缺答案'
      : allGood ? '校验通过' : (complete + ' / ' + p.words.length + ' 词通过');
    els.previewBadge.className = 'chip ' + (allGood ? 'green' : 'gold');
    const categories = C.categoriesInOrder(p);
    const rows = p.words.map(word => {
      const valid = check ? (check.valid[word.id] || []).length : 0;
      const bad = check ? (check.invalid[word.id] || []).length : 0;
      const ok = check && valid >= word.repeat && bad === 0;
      return '<div class="upload-word">' +
        '<span class="upload-word-name">' + UI.escapeHtml(word.text) + '</span>' +
        '<span class="chip ghost">' + UI.escapeHtml(C.describeCondition(C.wordCondition(p, word))) + '</span>' +
        '<span class="muted small">' + (word.category || '未分类') + '</span>' +
        '<span class="upload-word-status ' + (ok ? 'good' : 'warn') + '">' +
          (check ? valid + ' / ' + word.repeat + ' 条标答' + (bad ? ' · ' + bad + ' 条失效' : '') : '缺答案') +
        '</span>' +
      '</div>';
    }).join('');
    els.previewBody.innerHTML =
      '<div class="upload-summary">' +
        '<div><strong>' + p.width + ' × ' + p.height + '</strong><span>棋盘</span></div>' +
        '<div><strong>' + p.words.length + '</strong><span>单词</span></div>' +
        '<div><strong>' + categories.length + '</strong><span>分类</span></div>' +
        '<div><strong>' + p.words.reduce((n, w) => n + w.repeat, 0) + '</strong><span>需要连线</span></div>' +
      '</div>' +
      (!check ? '<div class="callout callout-warn">' + UI.icon('info', 17) + '<span>还没有载入答案 JSON。发布前需要为每个单词准备足够数量的有效标答。</span></div>' : '') +
      (check && invalid ? '<div class="callout callout-warn">' + UI.icon('info', 17) + '<span>有 ' + invalid + ' 条标答未通过校验，服务端会拒绝发布。请回到编辑器重新求解并导出答案。</span></div>' : '') +
      '<div class="upload-words">' + rows + '</div>' +
      '<p class="field-hint">预览只检查结构和标答；最终由服务端再次校验直线、字母和每个单词的距离条件。</p>';
  }

  async function publish() {
    if (state.publishing) return;
    if (!state.puzzle || !state.answer) {
      setStatus('请先载入题目和答案 JSON。', 'error');
      return;
    }
    if (!els.title.value.trim()) {
      setStatus('请填写关卡标题。', 'error');
      els.title.focus();
      return;
    }
    state.publishing = true;
    UI.setBusy(els.publish, true, '发布中');
    setStatus('服务端正在校验答案…', '');
    try {
      const data = await API.uploadLevel({
        title: els.title.value.trim(),
        description: els.description.value.trim(),
        puzzle: state.puzzle,
        answer: state.answer
      });
      setStatus('发布成功。', 'success');
      UI.openModal({
        title: '关卡已发布',
        eyebrow: 'Published',
        body: '<p class="muted" style="margin-bottom:14px">「' + UI.escapeHtml(els.title.value.trim()) + '」已经进入社区题库。' +
          (API.backend === 'gitee' ? '标答跟着题库一起存在仓库里，访客在「标答对照」里能看到。' : '标答只有你自己能查看。') + '</p>' +
          '<div class="callout callout-info">' + UI.icon('info', 17) + '<span>在社区或试玩页点击「标答对照」，可以把标答和当前进度画在棋盘上；点击小题查看对应的答案线。</span></div>',
        actions: [
          { label: '留在本页' },
          { label: '去试玩', icon: 'play', onClick: () => { location.href = 'play.html?community=' + encodeURIComponent(data.levelId); } },
          { label: '查看社区', primary: true, icon: 'arrowRight', onClick: () => { location.href = 'community.html'; } }
        ]
      });
    } catch (err) {
      const details = err.details && Array.isArray(err.details.errors) ? err.details.errors : [];
      setStatus((err.message || '发布失败。') + (details.length ? '\n' + details.join('\n') : ''), 'error');
      UI.toast(err.message || '发布失败', 'error', 5200);
    } finally {
      state.publishing = false;
      UI.setBusy(els.publish, false);
    }
  }

  function setStatus(text, tone) {
    els.status.className = 'account-status ' + (tone || '');
    els.status.textContent = text;
    els.status.classList.remove('hidden');
  }
})();
