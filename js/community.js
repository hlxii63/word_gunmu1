/* 字格 · 社区题库 */
(function () {
  'use strict';
  const C = window.WGCore;
  const UI = window.WGUI;
  const API = window.WGAPI;

  const state = {
    me: null,
    items: [],
    total: 0,
    page: 1,
    limit: 12,
    q: '',
    sort: 'latest',
    loading: false,
    overview: null
  };

  let els = {};
  let searchTimer = null;

  document.addEventListener('DOMContentLoaded', boot);

  async function boot() {
    els = {
      grid: document.getElementById('communityGrid'),
      empty: document.getElementById('communityEmpty'),
      emptyTitle: document.getElementById('emptyTitle'),
      emptyText: document.getElementById('emptyText'),
      listSub: document.getElementById('listSub'),
      listCount: document.getElementById('listCount'),
      loadMore: document.getElementById('loadMoreBtn'),
      search: document.getElementById('searchInput'),
      sort: document.getElementById('sortSelect'),
      refresh: document.getElementById('refreshBtn'),
      notice: document.getElementById('communityNotice'),
      authSlot: document.getElementById('authSlot'),
      statLevels: document.getElementById('statLevels'),
      statPlayers: document.getElementById('statPlayers'),
      statCompletions: document.getElementById('statCompletions'),
      statWords: document.getElementById('statWords'),
      heroUpload: document.getElementById('heroUploadBtn'),
      uploadLink: document.getElementById('uploadLink')
    };
    const host = await WGHost.probe();
    if (host.static) { renderStatic(host); return; }
    state.me = await API.me();
    renderAuth();
    if (host.mode === 'gitee') {
      if (els.notice && els.notice.classList.contains('hide')) {
        showNotice('info', '社区数据存在 Gitee 仓库里：所有人都用同一枚令牌，投稿和删除会直接写进仓库，没有审核环节。');
      }
      const desc = document.querySelector('.community-hero-copy .hero-desc');
      if (desc) {
        desc.textContent = '社区题库存在 Gitee 仓库里：关卡、标答和进度都由浏览器直接读写仓库，所以没有账号也没有审核。' +
          '浏览和试玩对所有人生效，投稿会立刻出现在这里。';
      }
    }
    bindEvents();
    await load(1, true);
    setInterval(() => {
      if (state.items.length) renderList();
    }, 30000);
  }

  function renderStatic(host) {
    WGHost.banner();
    const stats = document.getElementById('communityStats');
    if (stats) stats.classList.add('hide');
    const toolbar = document.querySelector('.community-toolbar');
    if (toolbar) toolbar.classList.add('hide');
    const listHead = document.querySelector('.community-list-head');
    if (listHead) listHead.classList.add('hide');
    const footNote = document.querySelector('.foot-note');
    if (footNote) footNote.firstElementChild.textContent = '纯静态版 · 本机关卡库、编辑器和试玩可直接使用';
    els.listSub.textContent = '纯静态版 · 社区接口未连接';
    els.listCount.textContent = '0';
    els.loadMore.classList.add('hide');
    els.grid.innerHTML = '';
    els.empty.classList.remove('hide');
    els.emptyTitle.textContent = '这是纯静态版';
    els.emptyText.textContent = 'GitHub Pages 这类静态托管没有后端，所以社区题库、账号和全站进度都用不了。' +
      (host && host.reason ? '（' + host.reason + '）' : '') +
      '本机关卡库、编辑器和试玩都正常，可以先用它们出题和练手。';
    const actions = els.empty.querySelector('.btn-row');
    if (actions) {
      actions.innerHTML =
        '<a class="btn btn-primary" href="index.html">进入本机关卡库</a>' +
        '<a class="btn btn-ghost" href="editor.html">出题</a>';
    }
    els.authSlot.innerHTML = '<span class="chip ghost">纯静态版</span>';
    if (els.uploadLink) els.uploadLink.href = 'index.html';
    const desc = document.querySelector('.community-hero-copy .hero-desc');
    if (desc) desc.textContent = '当前是纯静态版：这张页面需要社区后端，所以题库和进度都读不到。本机关卡库、出题编辑器和试玩不受影响，可以先用它们。';
    if (els.heroUpload) {
      els.heroUpload.href = 'index.html';
      els.heroUpload.textContent = '进入本机关卡库';
    }
    const heroGhost = document.querySelector('.community-hero-actions .btn-ghost');
    if (heroGhost) {
      heroGhost.href = 'editor.html';
      heroGhost.textContent = '去出题';
    }
  }

  function bindEvents() {
    els.search.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.q = els.search.value.trim();
        load(1, true);
      }, 260);
    });
    els.sort.addEventListener('change', () => {
      state.sort = els.sort.value || 'latest';
      load(1, true);
    });
    els.refresh.addEventListener('click', () => load(1, true));
    els.loadMore.addEventListener('click', () => load(state.page + 1, false));
    els.grid.addEventListener('click', onGridClick);
  }

  function renderAuth() {
    const user = state.me;
    const active = user && user.status === 'active';
    if (!user) {
      els.authSlot.innerHTML = '<a class="btn btn-primary" href="account.html?next=community.html">登录 / 注册</a>';
      if (els.uploadLink) els.uploadLink.href = 'account.html?next=upload.html';
      if (els.heroUpload) els.heroUpload.href = 'account.html?next=upload.html';
      showNotice('info', '游客可以浏览和试玩所有社区关卡。注册并通过开发者审核后，才能上传关卡、保存进度并计入全站统计。');
      return;
    }
    if (user.shared) {
      els.authSlot.innerHTML = '<button class="btn btn-soft btn-sm" type="button">' + UI.escapeHtml(user.displayName) + ' · 改昵称</button>';
      els.authSlot.querySelector('button').onclick = () => {
        const name = window.prompt('公开昵称（最多 20 字）。身份保存在本浏览器，修改昵称不改变已有署名。', user.displayName);
        if (name !== null) {
          state.me = API.setNickname(name);
          renderAuth();
        }
      };
      return;
    }
    const initial = (user.displayName || user.username || '字').slice(0, 1).toUpperCase();
    const role = user.role === 'developer' ? '开发者' : user.status === 'pending' ? '待审核' : user.status === 'restricted' ? '已限制' : '玩家';
    els.authSlot.innerHTML =
      '<a class="user-chip" href="account.html?next=community.html" title="账号与审核状态">' +
        '<span class="user-avatar">' + UI.escapeHtml(initial) + '</span>' +
        '<span class="user-chip-text"><strong>' + UI.escapeHtml(user.displayName || user.username) + '</strong><small>' + role + '</small></span>' +
      '</a>';
    if (user.role === 'developer' && active) els.authSlot.insertAdjacentHTML('beforeend', '<a class="btn btn-soft btn-sm" href="admin.html">审核注册</a>');
    if (els.uploadLink) els.uploadLink.href = active ? 'upload.html' : 'account.html?next=upload.html';
    if (els.heroUpload) els.heroUpload.href = active ? 'upload.html' : 'account.html?next=upload.html';
    if (user.status === 'pending') {
      showNotice('info', '账号「' + user.username + '」正在等待开发者审核。通过后上传关卡和保存进度会自动解锁；现在可以先浏览社区。');
    } else if (user.status === 'restricted') {
      showNotice('warn', '账号当前被限制，暂时不能上传关卡或保存社区进度。' + (user.restrictedReason ? '原因：' + user.restrictedReason : ''));
    } else if (user.status === 'rejected') {
      showNotice('warn', '这个账号的注册申请未通过，暂时不能使用社区功能。');
    } else {
      hideNotice();
    }
  }

  function showNotice(tone, text) {
    if (!els.notice) return;
    els.notice.className = 'callout ' + (tone === 'warn' ? 'callout-warn' : 'callout-info');
    els.notice.innerHTML = UI.icon(tone === 'warn' ? 'info' : 'info', 17) + '<span>' + UI.escapeHtml(text) + '</span>';
    els.notice.classList.remove('hide');
  }

  function hideNotice() {
    if (els.notice) els.notice.classList.add('hide');
  }

  async function load(page, replace) {
    if (state.loading) return;
    state.loading = true;
    if (replace) {
      els.listSub.textContent = '正在读取社区题库…';
      els.empty.classList.add('hide');
    }
    UI.setBusy(els.refresh, true, '读取中');
    try {
      const [overview, data] = await Promise.all([
        API.overview(),
        API.listLevels({ q: state.q, sort: state.sort, page, limit: state.limit })
      ]);
      state.overview = overview.overview;
      state.total = data.total;
      state.page = data.page;
      state.items = replace ? data.items : state.items.concat(data.items);
      renderStats();
      renderList();
      renderLoadMore();
      els.listSub.textContent = state.q
        ? '搜索「' + state.q + '」 · 共 ' + state.total + ' 个结果'
        : '共 ' + state.total + ' 个关卡 · 按' + sortLabel(state.sort);
    } catch (err) {
      els.listSub.textContent = '读取失败：' + (err.message || '未知错误');
      if (!state.items.length) {
        els.empty.classList.remove('hide');
        els.emptyTitle.textContent = '暂时读不到社区';
        els.emptyText.textContent = err.message || '请检查网络后重试。';
      }
      UI.toast(err.message || '社区读取失败', 'error', 4600);
    } finally {
      state.loading = false;
      UI.setBusy(els.refresh, false);
    }
  }

  function renderStats() {
    const o = state.overview;
    if (!o) return;
    els.statLevels.textContent = o.levels;
    els.statPlayers.textContent = o.starts;
    els.statCompletions.textContent = o.completions;
    els.statWords.textContent = o.words;
  }

  function sortLabel(sort) {
    return ({ latest: '最新发布', popular: '最多人玩', progress: '全站完成度', difficult: '难度', words: '单词数' })[sort] || '最新发布';
  }

  function renderList() {
    if (!state.items.length) {
      els.grid.innerHTML = '';
      els.empty.classList.remove('hide');
      els.emptyTitle.textContent = state.q ? '没有找到匹配的关卡' : '还没有社区关卡';
      els.emptyText.textContent = state.q
        ? '换一个关键词，或者清空搜索看看全部关卡。'
        : '成为第一个上传关卡的人。注册并通过开发者审核后即可发布。';
      return;
    }
    els.empty.classList.add('hide');
    els.grid.innerHTML = state.items.map(cardHtml).join('');
    els.listCount.textContent = state.items.length + ' / ' + state.total;
  }

  function renderLoadMore() {
    if (!els.loadMore) return;
    els.loadMore.classList.toggle('hide', state.items.length >= state.total);
  }

  function cardHtml(level) {
    const stats = level.stats || {};
    const categories = Array.isArray(level.categories) ? level.categories : [];
    const chips = categories.slice(0, 4).map(cat =>
      '<span class="chip ghost">' + UI.escapeHtml(cat.name || '未分类') + ' <span class="muted">' + cat.words + '</span></span>'
    ).join('') + (categories.length > 4 ? '<span class="more">+' + (categories.length - 4) + '</span>' : '');
    const diff = Number.isInteger(level.difficulty) ? level.difficulty : Number(level.difficulty || 1).toFixed(1);
    const rate = Math.max(0, Math.min(100, Number(stats.progressRate) || 0));
    const first = stats.firstCompletedAt
      ? UI.formatDate(stats.firstCompletedAt)
      : '尚未完成';
    const startTime = Date.parse(level.publishedAt || level.createdAt || '');
    const endTime = stats.firstCompletedAt ? Date.parse(stats.firstCompletedAt) : Date.now();
    const alive = formatSpan(startTime ? (endTime - startTime) / 1000 : 0);
    const survival = stats.firstCompletedAt ? '完成前 ' + alive : '已存活 ' + alive;
    const metaLine = stats.players
      ? stats.players + ' 人挑战 · ' + stats.completed + ' 人通关' +
        (stats.avgSeconds ? ' · 平均 ' + C.formatDuration(stats.avgSeconds * 1000) : '')
      : '还没有人挑战';
    const authorHref = 'player.html?id=' + encodeURIComponent(level.author.id);
    const actions = [
      '<a class="btn btn-soft btn-sm" href="play.html?community=' + encodeURIComponent(level.id) + '">' + UI.icon('play', 14) + '试玩</a>'
    ];
    if (API.markLegacyAuthor && level.author.id === 'owner' && !level.isOwner) {
      actions.push('<button type="button" class="btn btn-ghost btn-sm" data-act="legacy" data-id="' + UI.escapeHtml(level.id) + '">我是原作者</button>');
    }
    if (level.canViewAnswers) {
      actions.push('<a class="btn btn-ghost btn-sm" href="play.html?community=' + encodeURIComponent(level.id) + '&answers=1" title="只有作者可以查看标答">' + UI.icon('flag', 14) + '标答对照</a>');
    }
    if (level.canDelete) {
      actions.push('<button class="icon-btn danger" type="button" title="删除关卡" aria-label="删除关卡" data-act="delete" data-id="' + UI.escapeHtml(level.id) + '" data-title="' + UI.escapeHtml(level.title) + '">' + UI.icon('trash', 16) + '</button>');
    }
    return '<article class="community-card" data-id="' + UI.escapeHtml(level.id) + '">' +
      '<div class="community-card-top">' +
        '<div style="min-width:0">' +
          '<div class="community-card-title">' + UI.escapeHtml(level.title) + '</div>' +
          '<div class="community-card-author">作者 <a href="' + authorHref + '">' + UI.escapeHtml(level.author.displayName) + '</a>' +
            '<span class="dot"></span><span>' + UI.formatDate(level.publishedAt) + '</span>' +
            '<span class="dot"></span><span class="mono">' + level.width + ' × ' + level.height + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="level-diff" title="预估难度"><strong>' + diff + '</strong><span>难度</span></div>' +
      '</div>' +
      (level.description ? '<p class="community-card-desc">' + UI.escapeHtml(level.description) + '</p>' : '') +
      '<div class="level-words">' + (chips || '<span class="muted small">未分类</span>') + '</div>' +
      '<div class="community-progress">' +
        '<div class="community-progress-head"><span>社区完成 ' + stats.totalFound + '/' + stats.required + ' 题</span><strong>' + rate + '%</strong></div>' +
        '<div class="community-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + rate + '"><i style="width:' + rate + '%"></i></div>' +
        '<div class="community-progress-sub"><span>' + UI.escapeHtml(metaLine) + '</span><span>' + level.wordCount + ' 个单词 · ' + level.requiredCount + ' 条线</span></div>' +
      '</div>' +
      UI.contributionChart(stats) +
      '<div class="community-times">' +
        '<div><span>创建时间</span><strong>' + UI.formatDate(level.publishedAt) + '</strong></div>' +
        '<div><span>完成时间</span><strong>' + first + '</strong></div>' +
        '<div><span>存活时长</span><strong>' + survival + '</strong></div>' +
      '</div>' +
      '<div class="community-card-foot">' +
        '<span class="level-status ' + (rate === 100 ? 'good' : stats.players ? 'warn' : '') + '"><span class="badge-dot"></span>' +
          (rate === 100 ? '全部小题已解出' : stats.players ? '等待更多首解' : '等待挑战') + '</span>' +
        '<div class="btn-row" style="gap:4px">' + actions.join('') + '</div>' +
      '</div>' +
    '</article>';
  }

  function formatSpan(seconds) {
    const s = Math.max(0, Number(seconds) || 0);
    if (s < 60) return '不到 1 分钟';
    const minutes = Math.floor(s / 60);
    if (minutes < 60) return minutes + ' 分钟';
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + ' 小时';
    const days = Math.floor(hours / 24);
    if (days < 30) return days + ' 天' + (hours % 24 ? ' ' + (hours % 24) + ' 小时' : '');
    const months = Math.floor(days / 30);
    return months + ' 个月' + (days % 30 ? ' ' + (days % 30) + ' 天' : '');
  }

  async function onGridClick(event) {
    const legacy = event.target.closest('[data-act="legacy"]');
    if (legacy) {
      if (await UI.confirm({title:'在本机启用作者试玩？', message:'旧版没有保存个人身份。确认后，此浏览器在本关的解答将不再增加社区进度。', okLabel:'我是原作者'})) {
        API.markLegacyAuthor(legacy.dataset.id);
        await load(1, true);
      }
      return;
    }
    const btn = event.target.closest('[data-act="delete"]');
    if (!btn) return;
    event.preventDefault();
    const id = btn.dataset.id;
    const title = btn.dataset.title || '这个关卡';
    const isDeveloper = state.me && state.me.role === 'developer';
    const ok = await UI.confirm({
      title: '删除社区关卡',
      message: '确定删除「' + title + '」吗？',
      detail: isDeveloper ? '开发者删除会同时移除标答和所有人的进度，无法恢复。' : '会同时移除标答和所有人的进度，无法恢复。',
      danger: true,
      okLabel: '删除'
    });
    if (!ok) return;
    UI.setBusy(btn, true, '删除中');
    try {
      await API.deleteLevel(id);
      UI.toast('已删除「' + title + '」。', 'success');
      await load(1, true);
    } catch (err) {
      UI.toast(err.message || '删除失败', 'error', 4600);
      UI.setBusy(btn, false);
    }
  }
})();
