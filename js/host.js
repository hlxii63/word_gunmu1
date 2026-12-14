/* 字格 · 运行环境探测（区分 EdgeOne 社区版 / 纯静态版） */
(function (root) {
  'use strict';

  const state = { checked: false, ok: false, reason: '', mode: '' };
  let inflight = null;

  // 探测同源 /api/health。纯静态托管（GitHub Pages / 本机 http.server）没有这个接口，
  // 返回 404 HTML；用超时兜底，避免离线时一直转圈。
  function probe() {
    if (state.checked) return Promise.resolve(snapshot());
    if (inflight) return inflight;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 6000) : null;
    const options = {
      method: 'GET',
      headers: { 'Accept': 'application/json' },
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller ? controller.signal : undefined
    };
    // 与 API 客户端使用同一个根路径。健康检查单独失效时仍允许访客注册。
    inflight = fetch('/api/health', options)
      .then(async response => {
        let data = null;
        try {
          data = await response.json();
        } catch (_) {
          data = null;
        }
        state.ok = response.ok && !!data && data.ok === true;
        state.firstRegistration = state.ok && data.firstRegistration === true;
        if (!state.ok) {
          state.reason = response.status === 404
            ? '当前托管环境没有社区接口'
            : '社区接口返回 ' + response.status;
        }
      })
      .catch(() => {
        state.ok = false;
        state.reason = '连接不到社区接口';
      })
      .then(async () => {
        if (timer) clearTimeout(timer);
        if (!state.ok && !location.hostname.endsWith('.github.io')) {
          const fallback = typeof AbortController === 'function' ? new AbortController() : null;
          const deadline = fallback ? setTimeout(() => fallback.abort(), 5000) : null;
          try {
            const res = await fetch('/api/auth/me', { ...options, signal: fallback?.signal });
            const data = await res.json();
            if (res.ok && data?.ok === true && Object.hasOwn(data, 'user')) {
              state.ok = true;
              state.reason = '';
            }
          } catch (_) { /* 保留原错误供页面重试 */ }
          finally { if (deadline) clearTimeout(deadline); }
        }
        state.checked = true;
        return snapshot();
      });
    return inflight;
  }

  function snapshot() {
    return { firstRegistration: state.firstRegistration, ok: state.ok, static: state.checked && !state.ok, reason: state.reason, mode: state.mode || '' };
  }

  function isStatic() {
    return state.checked && !state.ok;
  }

  // 顶部细条：告诉访客这里是纯静态版，并给出还能用的入口。
  function banner(options) {
    const opts = options || {};
    if (document.getElementById('staticBanner')) return;
    const bar = document.createElement('div');
    bar.id = 'staticBanner';
    bar.className = 'static-banner';
    bar.innerHTML =
      '<span class="static-banner-dot" aria-hidden="true"></span>' +
      '<span class="static-banner-text">' + (opts.text || '这是纯静态版：社区账号、上传和全站进度未启用，本机关卡库、编辑器和试玩正常。') + '</span>' +
      '<span class="static-banner-links">' +
        '<a href="index.html">本机关卡库</a>' +
        '<a href="editor.html">出题</a>' +
      '</span>';
    const topbar = document.querySelector('.topbar');
    if (topbar && topbar.parentNode) topbar.parentNode.insertBefore(bar, topbar.nextSibling);
    else document.body.insertBefore(bar, document.body.firstChild);
    document.body.classList.add('static-mode');
    return bar;
  }

  function login() {
    const next = location.pathname.split('/').pop() + location.search;
    location.replace('account.html?next=' + encodeURIComponent(next));
  }

  async function member() {
    // 静态站只记住用户选择的入口。登录状态仍由账号站的同源会话决定。
    if (location.hostname.endsWith('.github.io') && !root.WGCOMMUNITY?.accountSite) {
      try {
        if (localStorage.getItem('wg.useLocalCommunity') === '1') {
          location.replace('http://127.0.0.1:8787/' + location.pathname.split('/').pop() + location.search);
          return null;
        }
      } catch (_) { /* 使用登录页的手动入口 */ }
    }
    const host = await probe();
    const user = host.ok && await root.WGAPI.me(true);
    if (!user || user.status !== 'active') { login(); return null; }
    addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
    return user;
  }

  root.WGHost = { member, login, probe, isStatic, banner, state };
})(typeof globalThis !== 'undefined' ? globalThis : this);
