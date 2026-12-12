/* 字格 · 开发者后台 */
(function () {
  'use strict';
  const UI = window.WGUI;
  const API = window.WGAPI;

  const state = {
    me: null,
    tab: 'pending',
    users: [],
    levels: [],
    audit: [],
    overview: null,
    loading: false
  };

  let els = {};

  document.addEventListener('DOMContentLoaded', boot);

  async function boot() {
    els = {
      gate: document.getElementById('gate'),
      gateText: document.getElementById('gateText'),
      content: document.getElementById('adminContent'),
      authSlot: document.getElementById('authSlot'),
      panel: document.getElementById('adminPanel'),
      refresh: document.getElementById('refreshBtn'),
      statPending: document.getElementById('statPending'),
      statUsers: document.getElementById('statUsers'),
      statLevels: document.getElementById('statLevels'),
      statCompletions: document.getElementById('statCompletions'),
      pendingCount: document.getElementById('pendingCount')
    };
    const host = await WGHost.probe();
    if (host.static) {
      WGHost.banner();
      const foot = document.querySelector('.foot-note');
      if (foot) foot.classList.add('hide');
      els.gate.hidden = false;
      els.gateText.textContent = '纯静态版没有后端，开发者后台不可用。' +
        (host.reason ? '（' + host.reason + '）' : '');
      return;
    }
    if (host.mode === 'gitee') {
      els.gate.hidden = false;
      els.gateText.textContent = '共享令牌模式没有账号系统，也就没有后台：审核、封禁这类操作请直接在 Gitee 仓库里改数据，' +
        '或者换成真正的社区后端（EdgeOne）。';
      return;
    }
    state.me = await API.me(true);
    renderAuth();
    if (!state.me || state.me.role !== 'developer' || state.me.status !== 'active') {
      els.gate.hidden = false;
      els.gateText.textContent = state.me ? '当前账号不是开发者，或已被限制。' : '请使用开发者账号登录。';
      return;
    }
    els.content.hidden = false;
    bind();
    await loadAll();
  }

  function renderAuth() {
    if (!state.me) {
      els.authSlot.innerHTML = '<a class="btn btn-primary" href="account.html?next=admin.html">登录</a>';
      return;
    }
    els.authSlot.innerHTML = '<a class="user-chip" href="account.html"><span class="user-avatar">' +
      UI.escapeHtml((state.me.displayName || state.me.username).slice(0, 1).toUpperCase()) +
      '</span><span class="user-chip-text"><strong>' + UI.escapeHtml(state.me.displayName || state.me.username) +
      '</strong><small>开发者</small></span></a>';
  }

  function bind() {
    els.refresh.addEventListener('click', loadAll);
    document.querySelector('.admin-tabs').addEventListener('click', event => {
      const tab = event.target.closest('[data-tab]');
      if (!tab) return;
      state.tab = tab.dataset.tab;
      document.querySelectorAll('.admin-tab').forEach(el => el.classList.toggle('active', el.dataset.tab === state.tab));
      renderPanel();
    });
    els.panel.addEventListener('click', onPanelClick);
  }

  async function loadAll() {
    if (state.loading) return;
    state.loading = true;
    UI.setBusy(els.refresh, true, '刷新中');
    try {
      const [overview, users, levels, audit] = await Promise.all([
        API.adminOverview(),
        API.adminUsers({}),
        API.adminLevels(),
        API.adminAudit()
      ]);
      state.overview = overview;
      state.users = users.users || [];
      state.levels = levels.items || [];
      state.audit = audit.logs || [];
      renderStats();
      renderPanel();
    } catch (err) {
      els.panel.innerHTML = '<div class="callout callout-warn">' + UI.icon('info', 17) + '<span>' + UI.escapeHtml(err.message || '后台读取失败。') + '</span></div>';
      UI.toast(err.message || '后台读取失败', 'error', 4600);
    } finally {
      state.loading = false;
      UI.setBusy(els.refresh, false);
    }
  }

  function renderStats() {
    const o = state.overview || {};
    els.statPending.textContent = o.pendingUsers == null ? '–' : o.pendingUsers;
    els.statUsers.textContent = o.users == null ? '–' : o.users;
    els.statLevels.textContent = o.levels == null ? '–' : o.levels;
    els.statCompletions.textContent = o.completions == null ? '–' : o.completions;
    els.pendingCount.textContent = o.pendingUsers || 0;
  }

  function renderPanel() {
    if (state.tab === 'pending') els.panel.innerHTML = renderPending();
    else if (state.tab === 'users') els.panel.innerHTML = renderUsers();
    else if (state.tab === 'levels') els.panel.innerHTML = renderLevels();
    else els.panel.innerHTML = renderAudit();
  }

  function renderPending() {
    const rows = state.users.filter(user => user.status === 'pending');
    if (!rows.length) return empty('没有待审核的注册申请', '新账号提交注册后会出现在这里。');
    return '<div class="admin-list">' + rows.map(user =>
      '<div class="admin-row">' +
        '<div class="admin-row-main">' +
          '<div class="admin-row-title">' + UI.escapeHtml(user.displayName || user.username) +
            ' <span class="muted mono">@' + UI.escapeHtml(user.username) + '</span></div>' +
          '<div class="admin-row-meta">提交于 ' + UI.formatDate(user.createdAt) + ' · 角色 ' + roleLabel(user.role) + '</div>' +
        '</div>' +
        '<div class="btn-row">' +
          '<button class="btn btn-primary btn-sm" data-act="approve" data-id="' + user.id + '">通过</button>' +
          '<button class="btn btn-ghost btn-sm" data-act="reject" data-id="' + user.id + '">拒绝</button>' +
        '</div>' +
      '</div>'
    ).join('') + '</div>';
  }

  function renderUsers() {
    if (!state.users.length) return empty('还没有注册账号', '第一个开发者账号由服务端初始化。');
    return '<div class="admin-list">' + state.users.map(user => {
      const isSelf = state.me && state.me.id === user.id;
      const actions = [];
      if (user.status === 'pending') {
        actions.push('<button class="btn btn-primary btn-sm" data-act="approve" data-id="' + user.id + '">通过</button>');
        actions.push('<button class="btn btn-ghost btn-sm" data-act="reject" data-id="' + user.id + '">拒绝</button>');
      } else if (user.status === 'restricted') {
        actions.push('<button class="btn btn-primary btn-sm" data-act="unrestrict" data-id="' + user.id + '">解除限制</button>');
      } else if (user.status === 'active') {
        actions.push('<button class="btn btn-ghost btn-sm" data-act="restrict" data-id="' + user.id + '">限制</button>');
      } else if (user.status === 'rejected') {
        actions.push('<button class="btn btn-primary btn-sm" data-act="approve" data-id="' + user.id + '">重新通过</button>');
      }
      if (!isSelf && user.status === 'active') {
        actions.push('<button class="btn btn-ghost btn-sm" data-act="role" data-id="' + user.id + '">' +
          (user.role === 'developer' ? '设为玩家' : '设为开发者') + '</button>');
      }
      return '<div class="admin-row">' +
        '<div class="admin-row-main">' +
          '<div class="admin-row-title">' + UI.escapeHtml(user.displayName || user.username) +
            ' <span class="muted mono">@' + UI.escapeHtml(user.username) + '</span>' +
            (isSelf ? ' <span class="chip ghost">你</span>' : '') + '</div>' +
          '<div class="admin-row-meta">' +
            '<span class="status-pill ' + statusClass(user.status) + '">' + statusLabel(user.status) + '</span>' +
            '<span class="chip ghost">' + roleLabel(user.role) + '</span>' +
            '加入 ' + UI.formatDate(user.createdAt) +
            (user.restrictedReason ? ' · ' + UI.escapeHtml(user.restrictedReason) : '') +
          '</div>' +
        '</div>' +
        '<div class="btn-row">' + actions.join('') + '</div>' +
      '</div>';
    }).join('') + '</div>';
  }

  function renderLevels() {
    if (!state.levels.length) return empty('还没有社区关卡', '作者上传并通过服务端校验后会出现在这里。');
    return '<div class="admin-list">' + state.levels.map(level =>
      '<div class="admin-row">' +
        '<div class="admin-row-main">' +
          '<div class="admin-row-title">' + UI.escapeHtml(level.title) +
            ' <span class="status-pill ' + (level.status === 'published' ? 'good' : 'warn') + '">' + (level.status === 'published' ? '已发布' : '已下架') + '</span></div>' +
          '<div class="admin-row-meta">' +
            '作者 ' + UI.escapeHtml(level.author.displayName) +
            ' · ' + level.wordCount + ' 词 · 难度 ' + level.difficulty +
            ' · ' + level.stats.players + ' 人挑战 · ' + level.stats.completed + ' 人通关' +
            ' · 发布 ' + UI.formatDate(level.publishedAt) +
          '</div>' +
        '</div>' +
        '<div class="btn-row">' +
          (level.status === 'published'
            ? '<button class="btn btn-ghost btn-sm" data-act="hide" data-id="' + level.id + '">下架</button>'
            : '<button class="btn btn-primary btn-sm" data-act="publish" data-id="' + level.id + '">恢复</button>') +
          '<button class="btn btn-ghost btn-sm" data-act="delete-level" data-id="' + level.id + '" data-title="' + UI.escapeHtml(level.title) + '">删除</button>' +
        '</div>' +
      '</div>'
    ).join('') + '</div>';
  }

  function renderAudit() {
    if (!state.audit.length) return empty('还没有审计记录', '审核、限制、删除等操作会记录在这里。');
    return '<div class="admin-list">' + state.audit.map(log =>
      '<div class="admin-row">' +
        '<div class="admin-row-main">' +
          '<div class="admin-row-title">' + UI.escapeHtml(actionLabel(log.action)) +
            ' <span class="muted small">' + UI.escapeHtml(log.actorName || 'system') + '</span></div>' +
          '<div class="admin-row-meta">' +
            UI.formatDate(log.createdAt) +
            (log.targetId ? ' · ' + UI.escapeHtml(log.targetType + ' ' + log.targetId) : '') +
            (log.detail && log.detail.title ? ' · ' + UI.escapeHtml(log.detail.title) : '') +
            (log.detail && log.detail.username ? ' · @' + UI.escapeHtml(log.detail.username) : '') +
          '</div>' +
        '</div>' +
      '</div>'
    ).join('') + '</div>';
  }

  function empty(title, text) {
    return '<div class="empty-state" style="padding:40px 18px"><h3>' + UI.escapeHtml(title) + '</h3><p>' + UI.escapeHtml(text) + '</p></div>';
  }

  async function onPanelClick(event) {
    const btn = event.target.closest('[data-act]');
    if (!btn) return;
    event.preventDefault();
    const act = btn.dataset.act;
    const id = btn.dataset.id;
    if (act === 'approve') return run(() => API.adminUserAction(id, 'approve', {}), btn, '已通过审核。');
    if (act === 'reject') {
      const reason = await askReason('拒绝注册申请', '可以写一句原因，留空也可以。', '拒绝', true);
      if (reason === null) return;
      return run(() => API.adminUserAction(id, 'reject', { reason }), btn, '已拒绝该申请。');
    }
    if (act === 'restrict') {
      const reason = await askReason('限制账号', '限制后该账号可以浏览，但不能上传或保存进度。', '限制', true);
      if (reason === null) return;
      return run(() => API.adminUserAction(id, 'restrict', { reason }), btn, '账号已限制。');
    }
    if (act === 'unrestrict') return run(() => API.adminUserAction(id, 'unrestrict', {}), btn, '账号已解除限制。');
    if (act === 'role') {
      const user = state.users.find(item => item.id === id);
      if (!user) return;
      const toDev = user.role !== 'developer';
      const ok = await UI.confirm({
        title: toDev ? '设为开发者' : '设为玩家',
        message: toDev ? '将「' + user.username + '」设为开发者？' : '将「' + user.username + '」设为普通玩家？',
        detail: toDev ? '开发者可以审核注册、限制账号、下架关卡；仍然看不到别人的标答。' : '对方将失去开发者后台权限。',
        danger: !toDev,
        okLabel: toDev ? '设为开发者' : '设为玩家'
      });
      if (!ok) return;
      return run(() => API.adminUserAction(id, 'role', { role: toDev ? 'developer' : 'player' }), btn, '角色已更新。');
    }
    if (act === 'hide') return run(() => API.adminLevelAction(id, 'hide'), btn, '关卡已下架。');
    if (act === 'publish') return run(() => API.adminLevelAction(id, 'publish'), btn, '关卡已恢复发布。');
    if (act === 'delete-level') {
      const title = btn.dataset.title || '这个关卡';
      const ok = await UI.confirm({
        title: '删除社区关卡',
        message: '确定删除「' + title + '」吗？',
        detail: '会同时移除标答和所有人的进度，无法恢复。',
        danger: true,
        okLabel: '删除'
      });
      if (!ok) return;
      return run(() => API.adminLevelAction(id, 'delete'), btn, '关卡已删除。');
    }
  }

  async function run(fn, btn, message) {
    UI.setBusy(btn, true, '处理中');
    try {
      await fn();
      UI.toast(message, 'success');
      await loadAll();
    } catch (err) {
      UI.toast(err.message || '操作失败', 'error', 4600);
      UI.setBusy(btn, false);
    }
  }

  function askReason(title, hint, okLabel, danger) {
    return new Promise(resolve => {
      let settled = false;
      const finish = value => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      UI.openModal({
        title,
        eyebrow: 'Admin action',
        body: '<div class="field"><label for="adminReason">原因</label>' +
          '<textarea class="input textarea" id="adminReason" rows="3" maxlength="200" placeholder="' + UI.escapeHtml(hint) + '"></textarea>' +
          '<p class="field-hint">会写入审计日志，只有开发者能看到。</p></div>',
        actions: [
          { label: '取消' },
          {
            label: okLabel,
            primary: true,
            danger: !!danger,
            onClick: ctx => {
              finish(String(ctx.body.querySelector('#adminReason').value || '').trim());
            }
          }
        ],
        onClose: () => finish(null)
      });
    });
  }

  function statusLabel(status) {
    return ({ active: '正常', pending: '待审核', restricted: '已限制', rejected: '未通过' })[status] || status;
  }
  function statusClass(status) {
    return status === 'active' ? 'good' : status === 'pending' ? 'accent' : 'warn';
  }
  function roleLabel(role) {
    return role === 'developer' ? '开发者' : '玩家';
  }
  function actionLabel(action) {
    return ({
      'user.register': '提交注册',
      'user.login': '登录',
      'user.logout': '退出',
      'user.approve': '通过注册',
      'user.reject': '拒绝注册',
      'user.restrict': '限制账号',
      'user.unrestrict': '解除限制',
      'user.role': '修改角色',
      'level.create': '发布关卡',
      'level.delete': '删除关卡',
      'level.hidden': '下架关卡',
      'level.published': '恢复关卡',
      'answer.view': '作者查看标答'
    })[action] || action;
  }
})();
