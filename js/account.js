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
    const host = await WGHost.probe();
    if (host.static) { renderStatic(host); return; }
    if (host.mode === 'gitee') { renderShared(); return; }
    me = await API.me(true);
    bind();
    if (me) renderSignedIn();
    else { first = !!host.firstRegistration; renderForms(first ? 'register' : 'login'); }
  }

  function renderStatic(host) {
    WGHost.banner();
    const foot = document.querySelector('.foot-note');
    if (foot) foot.classList.add('hide');
    document.getElementById('authTabs').classList.add('hidden');
    document.getElementById('loginForm').classList.add('hidden');
    document.getElementById('registerForm').classList.add('hidden');
    document.getElementById('signedIn').classList.add('hidden');
    document.getElementById('signedInActions').classList.add('hidden');
    document.getElementById('accountTitle').textContent = '纯静态版没有账号';
    document.getElementById('accountSub').textContent = '当前托管环境（如 GitHub Pages）只有静态文件，没有后端，所以注册、登录和社区进度都用不了。';
    const status = document.getElementById('accountStatus');
    status.className = 'account-status';
    status.innerHTML = '本机关卡库、编辑器和试玩不依赖账号，可以直接使用。' +
      (host && host.reason ? '（' + UI.escapeHtml(host.reason) + '）' : '') +
      '<div class="btn-row" style="margin-top:12px"><a class="btn btn-primary" href="index.html">进入本机关卡库</a>' +
      '<a class="btn btn-ghost" href="editor.html">出题</a></div>';
    status.classList.remove('hidden');
  }

  // 共享令牌模式：没有账号，只有一枚写进社区的 Gitee 令牌。
  function renderShared() {
    document.getElementById('authTabs').classList.add('hidden');
    document.getElementById('loginForm').classList.add('hidden');
    document.getElementById('registerForm').classList.add('hidden');
    document.getElementById('signedIn').classList.add('hidden');
    document.getElementById('signedInActions').classList.add('hidden');
    document.getElementById('accountTitle').textContent = '社区身份';
    document.getElementById('accountSub').textContent = '当前用 Gitee 仓库当社区后端：所有人共用配置里的那一枚令牌。';
    const status = document.getElementById('accountStatus');
    const current = API.token();
    const builtin = current && API.config && current === API.config.token;
    status.className = 'account-status';
    status.innerHTML =
      '<p>现在' + (current
        ? (builtin
          ? '用的是打包在网页里的<strong>共享令牌</strong>：任何打开这个网页的人都能看到它，也都能投稿和删除。'
          : '用的是<strong>本机粘贴的令牌</strong>，只存在这台设备的浏览器里（localStorage）。')
        : '<strong>没有配置令牌</strong>，社区只能浏览和试玩。') + '</p>' +
      '<p class="muted small">想换身份或收回权限：在这里粘一枚自己的 Gitee 私人令牌（只存本机）；留空保存＝回到内置共享令牌。' +
        '要彻底关掉写入，把 <span class="mono">js/community-config.js</span> 里的 token 删掉再重新部署。</p>' +
      '<div class="formula-row" style="margin-top:10px">' +
        '<input id="giteeTokenInput" class="input mono" type="password" autocomplete="off" spellcheck="false" placeholder="粘贴自己的 Gitee 私人令牌">' +
        '<button id="giteeTokenSave" class="btn btn-primary" type="button">保存</button>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:12px">' +
        '<a class="btn btn-soft" href="community.html">去社区题库</a>' +
        '<a class="btn btn-ghost" href="upload.html">投稿关卡</a>' +
        '<a class="btn btn-ghost" href="https://gitee.com/profile/personal_access_tokens" target="_blank" rel="noopener">管理 Gitee 令牌</a>' +
      '</div>';
    status.classList.remove('hidden');
    const input = document.getElementById('giteeTokenInput');
    const save = document.getElementById('giteeTokenSave');
    save.addEventListener('click', () => {
      const value = input.value.trim();
      API.setToken(value);
      input.value = '';
      UI.toast(value ? '已换用本机令牌。' : '已恢复内置共享令牌。', 'success');
      setTimeout(() => location.reload(), 320);
    });
  }

  function safeNext(value) {
    if (!value) return 'community.html';
    try {
      const url = new URL(value, location.href);
      if (url.origin !== location.origin) return 'community.html';
      if (!/\.html?$/.test(url.pathname)) return 'community.html';
      return url.pathname.replace(/^\//, '') + url.search + url.hash;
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
    document.getElementById('registerHint').textContent = first ? '创建后，其他玩家需经你审核才能登录。' : '审核通过后即可登录。等待期间可作为游客浏览和试玩。';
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
      setTimeout(() => { location.href = nextUrl; }, 380);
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
      location.href = 'community.html';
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
