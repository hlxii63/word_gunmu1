/* 字格 · 社区 API 客户端（同源 cookie 会话） */
(function (root) {
  'use strict';

  class ApiError extends Error {
    constructor(message, options) {
      super(message);
      this.name = 'ApiError';
      this.status = (options && options.status) || 0;
      this.code = (options && options.code) || 'request_failed';
      this.details = options && options.details;
    }
  }

  let cachedMe = null;
  let meLoaded = false;

  async function request(path, options) {
    const opts = options || {};
    const method = String(opts.method || 'GET').toUpperCase();
    const headers = { 'Accept': 'application/json' };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json; charset=utf-8';
    if (method !== 'GET' && method !== 'HEAD') headers['X-WG-Request'] = '1';
    let response;
    try {
      response = await fetch('/api/' + path.replace(/^\/+/, ''), {
        method,
        headers,
        credentials: 'same-origin',
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        keepalive: !!opts.keepalive
      });
    } catch (_) {
      throw new ApiError('连接不到社区服务，请检查网络后重试。', { code: 'network_error' });
    }
    let data = null;
    try {
      data = await response.json();
    } catch (_) {
      throw new ApiError('社区服务返回了无法解析的内容。', { status: response.status, code: 'bad_response' });
    }
    if (!response.ok || !data || data.ok === false) {
      const err = (data && data.error) || {};
      if (!path.startsWith('auth/') && (response.status === 401 || err.code === 'account_restricted')) root.WGHost.login();
      throw new ApiError(err.message || '请求失败。', {
        status: response.status,
        code: err.code || 'request_failed',
        details: err.details
      });
    }
    return data;
  }

  async function me(force) {
    if (meLoaded && !force) return cachedMe;
    try {
      const data = await request('auth/me');
      cachedMe = data.user || null;
    } catch (_) {
      cachedMe = null;
    }
    meLoaded = true;
    return cachedMe;
  }

  function setMe(user) {
    cachedMe = user || null;
    meLoaded = true;
  }

  async function login(username, password) {
    const data = await request('auth/login', { method: 'POST', body: { username, password } });
    setMe(data.user);
    return data;
  }

  async function register(username, password, reason) {
    const data = await request('auth/register', { method: 'POST', body: { username, password, reason } });
    setMe(data.user);
    return data;
  }

  async function logout() {
    await request('auth/logout', { method: 'POST', body: {} });
    setMe(null);
  }

  function overview() {
    return request('community');
  }

  function listLevels(params) {
    const q = new URLSearchParams();
    Object.keys(params || {}).forEach(key => {
      const value = params[key];
      if (value !== undefined && value !== null && value !== '') q.set(key, value);
    });
    return request('levels?' + q.toString());
  }

  function getLevel(id) {
    return request('levels/' + encodeURIComponent(id));
  }

  function startLevel(id) {
    return request('levels/' + encodeURIComponent(id) + '/start', { method: 'POST', body: {} });
  }

  function checkPath(id, wordId, path) {
    return request('levels/' + encodeURIComponent(id) + '/check', {
      method: 'POST',
      body: { wordId, path }
    });
  }

  function verifyPath(id, wordId, path, elapsedMs) {
    return request('levels/' + encodeURIComponent(id) + '/verify', {
      method: 'POST',
      body: { wordId, path, elapsedMs }
    });
  }

  function saveElapsed(id, elapsedMs) {
    return request('levels/' + encodeURIComponent(id) + '/progress', {
      method: 'POST',
      body: { elapsedMs },
      keepalive: true
    });
  }

  function getProgress(id) {
    return request('levels/' + encodeURIComponent(id) + '/progress');
  }

  function getStats(id) {
    return request('levels/' + encodeURIComponent(id) + '/stats');
  }

  function getAnswers(id) {
    return request('levels/' + encodeURIComponent(id) + '/answers');
  }

  function uploadLevel(payload) {
    return request('levels', { method: 'POST', body: payload });
  }

  function deleteLevel(id) {
    return request('levels/' + encodeURIComponent(id), { method: 'DELETE' });
  }

  function listPlayers(q) {
    return request('players?q=' + encodeURIComponent(q || ''));
  }

  function getPlayer(id) {
    return request('players/' + encodeURIComponent(id));
  }

  function adminUsers(params) {
    const q = new URLSearchParams();
    Object.keys(params || {}).forEach(key => {
      if (params[key]) q.set(key, params[key]);
    });
    return request('admin/users?' + q.toString());
  }

  function adminUserAction(id, action, body) {
    return request('admin/users/' + encodeURIComponent(id) + '/' + action, {
      method: 'POST',
      body: body || {}
    });
  }

  function adminLevels() {
    return request('admin/levels');
  }

  function adminLevelAction(id, action, body) {
    return request('admin/levels/' + encodeURIComponent(id) + '/' + action, {
      method: 'POST',
      body: body || {}
    });
  }

  function adminAudit() {
    return request('admin/audit');
  }

  function adminOverview() {
    return request('admin/overview');
  }

  root.WGAPI = {
    ApiError, request, me, setMe, login, register, logout,
    overview, listLevels, getLevel, startLevel, checkPath, verifyPath, saveElapsed,
    getProgress, getStats, getAnswers, uploadLevel, deleteLevel,
    listPlayers, getPlayer, adminUsers, adminUserAction, adminLevels,
    adminLevelAction, adminAudit, adminOverview
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
