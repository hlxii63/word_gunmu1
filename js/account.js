/* 字格 · 社区账号 */
(function () {
  'use strict';
  const UI = window.WGUI;
  const API = window.WGAPI;

  let me = null;
  let first = false;
  let nextUrl = 'community.html';

  document.addEventListener('DOMContentLoaded', boot);

  async function boot() {
    nextUrl = safeNext(UI.getParam('next'));
    const site = window.WGCOMMUNITY?.accountSite;
    if (site) {
      const target = new URL('/account.html', site);
      if (target.protocol === 'https:' && target.origin !== location.origin) {
        target.searchParams.set('next', nextUrl);
        if (UI.getParam('tab') === 'register') target.searchParams.set('tab', 'register');
        location.replace(target.href);
        return;
      }
    }
    const host = await WGHost.probe();
    if (host.static) { renderStatic(host); return; }
    me = await API.me(true);
    if (me?.status === 'active' && UI.getParam('tab') !== 'profile') {
      location.replace(nextUrl);
      return;
    }
    bind();
    if (me) renderSignedIn();
    else {
      first = !!host.firstRegistration;
      renderForms(first || UI.getParam('tab') === 'register' ? 'register' : 'login');
    }
  }

  function renderStatic(host) {
    document.querySelector('.foot-note')?.classList.add('hide');
    document.getElementById('authTabs').classList.add('hidden');
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    document.getElementById('accountTitle').textContent = '社区登录 / 注册';
    document.getElementById('accountSub').textContent = local
      ? '账号服务暂时没有响应，请确认服务正在运行后重试。'
      : '此站点只提供本地游戏。若这台设备正在运行字格账号服务，可从下方进入。其他玩家请使用开发者提供的社区网址。';
    const status = document.getElementById('accountStatus');
    status.className = 'account-status';
    const actions = document.createElement('div');
    actions.className = 'btn-row';
    if (!local) {
      try {
        if (!window.WGCOMMUNITY?.accountSite && localStorage.getItem('wg.useLocalCommunity') === '1') {
          const target = new URL('http://127.0.0.1:8787/' + nextUrl);
          if (UI.getParam('tab') === 'register') {
            target.pathname = '/account.html';
            target.search = new URLSearchParams({tab: 'register', next: nextUrl});
          }
          location.replace(target.href);
          return;
        }
      } catch (_) { /* 禁用存储时保留手动入口 */ }
      for (const [tab, text] of [['register', '在本机注册'], ['login', '在本机登录']]) {
        const link = document.createElement('a');
        const target = new URL('http://127.0.0.1:8787/account.html');
        target.searchParams.set('tab', tab);
        target.searchParams.set('next', nextUrl);
        link.href = target.href;
        link.addEventListener('click', () => {
          try { localStorage.setItem('wg.useLocalCommunity', '1'); } catch (_) { /* optional */ }
        });
        link.referrerPolicy = 'no-referrer';
        link.className = tab === 'register' ? 'btn btn-primary' : 'btn btn-soft';
        link.textContent = text;
        actions.append(link);
      }
    }
    const retry = document.createElement('button');
    retry.className = 'btn btn-ghost';
    retry.textContent = '重新连接';
    retry.onclick = () => location.reload();
    actions.append(retry);
    status.replaceChildren(actions);
  }

  function safeNext(value) {
    if (!value) return 'community.html';
    try {
      const url = new URL(value, location.href);
      if (url.origin !== location.origin) return 'community.html';
      const page = url.pathname.split('/').pop();
      if (!/^(community|upload|admin|player|play|index|editor)\.html$/.test(page)) return 'community.html';
      return page + url.search + url.hash;
    } catch (_) {
      return 'community.html';
    }
  }

  function bind() {
    document.getElementById('authTabs').addEventListener('click', event => {
      const tab = event.target.closest('[data-tab]');
      if (!tab) return;
      renderForms(tab.dataset.tab);
    });
    document.querySelectorAll('[data-goto]').forEach(btn => {
      btn.addEventListener('click', () => renderForms(btn.dataset.goto));
    });
    document.getElementById('loginForm').addEventListener('submit', onLogin);
    document.getElementById('registerForm').addEventListener('submit', onRegister);
    document.getElementById('logoutBtn').addEventListener('click', onLogout);
  }

  function renderForms(tab) {
    document.getElementById('authTabs').classList.remove('hidden');
    const login = tab !== 'register';
    document.getElementById('loginTab').classList.toggle('active', login);
    document.getElementById('registerTab').classList.toggle('active', !login);
    document.getElementById('loginTab').setAttribute('aria-selected', String(login));
    document.getElementById('registerTab').setAttribute('aria-selected', String(!login));
    document.getElementById('loginForm').classList.toggle('hidden', !login);
    document.getElementById('registerForm').classList.toggle('hidden', login);
    document.getElementById('accountTitle').textContent = login ? '登录字格社区' : '注册字格社区';
    document.getElementById('accountSub').textContent = login
      ? '登录后可以保存进度、上传关卡和管理自己的作品。'
      : '注册申请会进入开发者审核名单。通过后即可上传关卡、保存进度并参与全站统计。';
    document.getElementById('reasonField').hidden = first;
    document.getElementById('registerReason').required = !first;
    document.getElementById('registerBtn').textContent = first ? '创建开发者账号' : '提交注册申请';
    document.getElementById('registerHint').textContent = first ? '创建后，其他玩家需经你审核才能登录。' : '审核通过后即可登录。请先登录再进入社区。';
    if (first && !login) document.getElementById('accountSub').textContent = '社区还没有账号。首位注册者将成为唯一开发者，无需填写理由。';
    document.getElementById('accountStatus').classList.add('hidden');
    document.getElementById('accountTitle').scrollIntoView({ block: 'nearest', behavior: UI.prefersReducedMotion() ? 'auto' : 'smooth' });
  }

  function setStatus(text, tone) {
    const el = document.getElementById('accountStatus');
    el.className = 'account-status ' + (tone || '');
    el.textContent = text;
    el.classList.remove('hidden');
  }

  function setBusy(form, busy, label) {
    const btn = form.querySelector('button[type="submit"]');
    UI.setBusy(btn, busy, label);
  }

  async function onLogin(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const username = form.querySelector('#loginUsername').value.trim();
    const password = form.querySelector('#loginPassword').value;
    if (!username || !password) {
      setStatus('请输入用户名和密码。', 'error');
      return;
    }
    setBusy(form, true, '登录中');
    try {
      const data = await API.login(username, password);
      me = data.user;
      setStatus('登录成功，正在进入…', 'success');
      UI.toast('欢迎回来，' + (me.displayName || me.username) + '。', 'success');
      setTimeout(() => { location.replace(nextUrl); }, 380);
    } catch (err) {
      setStatus(err.message || '登录失败。', 'error');
      UI.setBusy(form.querySelector('button[type="submit"]'), false);
    }
  }

  async function onRegister(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const username = form.querySelector('#registerUsername').value.trim();
    const reason = form.querySelector('#registerReason').value.trim();
    const password = form.querySelector('#registerPassword').value;
    const password2 = form.querySelector('#registerPassword2').value;
    if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
      setStatus('用户名需为 3–24 位字母、数字或下划线。', 'error');
      return;
    }
    if (password.length < 8) {
      setStatus('密码至少 8 位。', 'error');
      return;
    }
    if (password !== password2) {
      setStatus('两次输入的密码不一致。', 'error');
      return;
    }
    setBusy(form, true, '提交中');
    try {
      const data = await API.register(username, password, reason);
      form.reset();
      first = false;
      me = data.user || null;
      if (me) renderSignedIn();
      else {
        renderForms('login');
        document.getElementById('loginUsername').value = username;
      }
      setStatus(data.message, 'success');
      setBusy(form, false);
    } catch (err) {
      if (err.code === 'missing_reason') { first = false; renderForms('register'); }
      setStatus(err.message || '注册失败。', 'error');
      UI.setBusy(form.querySelector('button[type="submit"]'), false);
    }
  }

  async function onLogout() {
    const btn = document.getElementById('logoutBtn');
    UI.setBusy(btn, true, '退出中');
    try {
      await API.logout();
      me = null;
      location.replace('account.html');
    } catch (err) {
      UI.toast(err.message || '退出失败', 'error');
      UI.setBusy(btn, false);
    }
  }

  function renderSignedIn() {
    document.getElementById('authTabs').classList.add('hidden');
    document.getElementById('loginForm').classList.add('hidden');
    document.getElementById('registerForm').classList.add('hidden');
    document.getElementById('signedIn').classList.remove('hidden');
    document.getElementById('signedInActions').classList.remove('hidden');
    document.getElementById('accountTitle').textContent = '账号';
    document.getElementById('accountSub').textContent = '查看审核状态、进入社区或上传关卡。';
    const name = me.displayName || me.username;
    document.getElementById('accountName').textContent = name;
    document.getElementById('accountMeta').textContent = '@' + me.username + ' · ' + (me.createdAt ? UI.formatDate(me.createdAt) + ' 加入' : '');
    document.getElementById('accountAvatar').textContent = name.slice(0, 1).toUpperCase();
    const role = me.role === 'developer' ? '开发者' : me.status === 'pending' ? '待审核' : me.status === 'restricted' ? '已限制' : me.status === 'rejected' ? '未通过' : '玩家';
    const roleEl = document.getElementById('accountRole');
    roleEl.textContent = role;
    roleEl.className = 'chip ' + (me.status === 'active' ? (me.role === 'developer' ? 'gold' : 'green') : me.status === 'pending' ? 'accent' : 'ghost');
    document.getElementById('adminLink').classList.toggle('hidden', me.role !== 'developer' || me.status !== 'active');
    document.getElementById('pendingNotice').hidden = me.status !== 'pending';
    const restricted = me.status === 'restricted' || me.status === 'rejected';
    document.getElementById('restrictedNotice').hidden = !restricted;
    if (me.status === 'restricted') {
      document.getElementById('restrictedText').textContent = '账号当前被限制，暂时不能上传关卡或保存进度。' + (me.restrictedReason ? '原因：' + me.restrictedReason : '');
    } else if (me.status === 'rejected') {
      document.getElementById('restrictedText').textContent = '这个账号的注册申请未通过。如有疑问，请联系开发者。';
    }
  }
})();
