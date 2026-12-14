/*
 * 字格 Word Gunmu · 共享 UI 工具
 */
(function (root) {
  'use strict';

  const ICONS = {
    back: '<path d="M15 18l-6-6 6-6"/>',
    play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
    edit: '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/><path d="M13.5 6.5l4 4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    download: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 19h16"/>',
    upload: '<path d="M12 21V9"/><path d="M7 14l5-5 5 5"/><path d="M4 5h16"/>',
    trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M7 7l1 13h8l1-13"/><path d="M10 11v5M14 11v5"/>',
    rules: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M8 7h8M8 11h6"/>',
    grid: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
    zoomIn: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/><path d="M10.5 7.5v6M7.5 10.5h6"/>',
    zoomOut: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/><path d="M7.5 10.5h6"/>',
    undo: '<path d="M9 7H5v-4"/><path d="M5 7a8 8 0 1 1-1.2 8"/>',
    redo: '<path d="M15 7h4v4"/><path d="M19 7a8 8 0 1 0 1.2 8"/>',
    save: '<path d="M5 3h12l2 2v16H5z"/><path d="M8 3v6h8V3"/><path d="M8 15h8v6H8z"/>',
    sparkles: '<path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    chevronDown: '<path d="M6 9l6 6 6-6"/>',
    chevronRight: '<path d="M9 6l6 6-6 6"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    eraser: '<path d="M4 15l7-11 9 6-7 11z"/><path d="M9 20h11"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 6"/><path d="M20 4v7h-7"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
    keyboard: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M10 10h.01M13 10h.01M16 10h.01M7 13h.01M10 13h.01M13 13h.01M16 13h.01"/><path d="M8 16h8"/>',
    dots: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    flag: '<path d="M5 21V4"/><path d="M5 4c5-3 9 3 14 0v9c-5 3-9-3-14 0"/>',
    arrowRight: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>',
    book: '<path d="M4 4h6a3 3 0 0 1 3 3v13a3 3 0 0 0-3-3H4z"/><path d="M20 4h-5a3 3 0 0 0-3 3v13a3 3 0 0 1 3-3h5z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'
  };

  function icon(name, size) {
    const path = ICONS[name] || ICONS.info;
    const s = size || 20;
    return '<svg class="icon" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      path + '</svg>';
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function qs(selector, scope) {
    return (scope || document).querySelector(selector);
  }

  function qsa(selector, scope) {
    return Array.from((scope || document).querySelectorAll(selector));
  }

  let toastRoot = null;

  function ensureToastRoot() {
    const dialogs = document.querySelectorAll('dialog[open]');
    const parent = dialogs.length ? dialogs[dialogs.length - 1] : document.body;
    if (!toastRoot || toastRoot.parentNode !== parent) {
      if (toastRoot && toastRoot.parentNode) toastRoot.parentNode.removeChild(toastRoot);
      toastRoot = document.createElement('div');
      toastRoot.className = 'toast-root';
      toastRoot.setAttribute('aria-live', 'polite');
      parent.appendChild(toastRoot);
    }
    return toastRoot;
  }

  function toast(message, type, duration) {
    ensureToastRoot();
    const kind = type || 'info';
    const el = document.createElement('div');
    el.className = 'toast toast-' + kind;
    el.innerHTML = '<span class="toast-icon">' + icon(kind === 'success' ? 'check' : kind === 'error' ? 'x' : 'info', 18) + '</span><span class="toast-text"></span>';
    qs('.toast-text', el).textContent = message;
    toastRoot.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    const ms = duration || (kind === 'error' ? 4600 : 3200);
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 320);
    }, ms);
    return el;
  }

  function openModal(options) {
    const opts = options || {};
    const dialog = document.createElement('dialog');
    dialog.className = 'modal' + (opts.className ? ' ' + opts.className : '');
    const titleId = 'modal-title-' + Math.random().toString(36).slice(2);
    dialog.setAttribute('aria-labelledby', titleId);
    const closeBtn = opts.dismissable === false
      ? ''
      : '<button class="icon-btn modal-close" type="button" data-modal-close aria-label="关闭">' + icon('x', 20) + '</button>';
    dialog.innerHTML =
      '<div class="modal-head">' +
        '<div>' + (opts.eyebrow ? '<div class="modal-eyebrow">' + escapeHtml(opts.eyebrow) + '</div>' : '') +
        '<h2 class="modal-title" id="' + titleId + '">' + escapeHtml(opts.title || '') + '</h2></div>' +
        closeBtn +
      '</div>' +
      '<div class="modal-body"></div>' +
      '<div class="modal-foot"></div>';
    const body = qs('.modal-body', dialog);
    body.innerHTML = opts.body || '';
    if (opts.bodyClass) body.className += ' ' + opts.bodyClass;
    const foot = qs('.modal-foot', dialog);

    let settled = false;
    let closeValue;
    function close(value) {
      if (settled) return;
      settled = true;
      closeValue = value;
      // 弹窗内触发的 toast 在弹窗关闭后仍然保留
      if (toastRoot && toastRoot.parentNode === dialog && toastRoot.children.length) {
        const others = Array.from(document.querySelectorAll('dialog[open]')).filter(d => d !== dialog);
        const parent = others.length ? others[others.length - 1] : document.body;
        parent.appendChild(toastRoot);
      }
      if (dialog.open) {
        try { dialog.close(); } catch (_) { /* ignore */ }
      }
      dialog.remove();
      if (!document.querySelector('dialog[open]')) document.body.classList.remove('modal-open');
      if (typeof opts.onClose === 'function') opts.onClose(value);
    }

    const ctx = { dialog, body, foot, close, icon, escapeHtml };

    (opts.actions || []).forEach(action => {
      if (!action) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn ' + (action.primary ? 'btn-primary' : 'btn-ghost') + (action.danger ? ' btn-danger' : '');
      if (action.icon) btn.innerHTML = icon(action.icon, 18) + '<span>' + escapeHtml(action.label) + '</span>';
      else btn.textContent = action.label;
      btn.addEventListener('click', async () => {
        if (action.closeOnClick === false) {
          if (typeof action.onClick === 'function') await action.onClick(ctx);
          return;
        }
        btn.disabled = true;
        try {
          const result = typeof action.onClick === 'function' ? await action.onClick(ctx) : undefined;
          if (result === false) { btn.disabled = false; return; }
          close(action.value);
        } catch (err) {
          btn.disabled = false;
          toast(err && err.message ? err.message : '操作失败', 'error');
        }
      });
      foot.appendChild(btn);
    });
    if (!(opts.actions || []).length) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary';
      btn.textContent = '知道了';
      btn.addEventListener('click', () => close());
      foot.appendChild(btn);
    }

    if (opts.dismissable !== false) {
      dialog.addEventListener('click', event => {
        if (event.target === dialog) close();
      });
      dialog.addEventListener('cancel', event => {
        event.preventDefault();
        close();
      });
      qsa('[data-modal-close]', dialog).forEach(btn => btn.addEventListener('click', () => close()));
    } else {
      dialog.addEventListener('cancel', event => event.preventDefault());
    }

    document.body.appendChild(dialog);
    document.body.classList.add('modal-open');
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');

    if (typeof opts.onMount === 'function') {
      try { opts.onMount(ctx); } catch (err) {
        console.error(err);
        toast(err && err.message ? err.message : '弹窗初始化失败', 'error');
      }
    }
    return { dialog, body, foot, close, ctx };
  }

  function confirmDialog(options) {
    const opts = options || {};
    return new Promise(resolve => {
      let settled = false;
      const finish = value => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      const modal = openModal({
        title: opts.title || '确认',
        body: '<p class="confirm-text">' + escapeHtml(opts.message || '') + '</p>' +
          (opts.detail ? '<p class="muted small">' + escapeHtml(opts.detail) + '</p>' : ''),
        className: 'modal-small',
        actions: [
          { label: opts.cancelLabel || '取消', onClick: () => { finish(false); }, value: false },
          {
            label: opts.okLabel || '确定',
            primary: !opts.danger,
            danger: !!opts.danger,
            onClick: () => { finish(true); },
            value: true
          }
        ],
        onClose: () => finish(false)
      });
      return modal;
    });
  }

  function pickTextFile(accept) {
    return new Promise(resolve => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept || '.json,application/json';
      input.style.position = 'fixed';
      input.style.left = '-9999px';
      input.style.top = '0';
      document.body.appendChild(input);
      let done = false;
      const cleanup = () => {
        setTimeout(() => input.remove(), 500);
      };
      const finish = value => {
        if (done) return;
        done = true;
        cleanup();
        resolve(value);
      };
      input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        if (!file) { finish(null); return; }
        const reader = new FileReader();
        reader.onload = () => finish({ name: file.name, text: String(reader.result || '') });
        reader.onerror = () => finish(null);
        reader.readAsText(file, 'utf-8');
      });
      input.addEventListener('cancel', () => finish(null));
      input.click();
    });
  }

  function download(filename, text, mime) {
    const blob = new Blob([text], { type: mime || 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 800);
  }

  async function copyText(text) {
    const value = String(text == null ? '' : text);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
        return true;
      }
    } catch (_) { /* fallback */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (_) {
      return false;
    }
  }

  function shake(el) {
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
    setTimeout(() => el.classList.remove('shake'), 500);
  }

  function debounce(fn, wait) {
    let timer = null;
    return function (...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait);
    };
  }

  function formatDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    try {
      return new Intl.DateTimeFormat('zh-CN', {
        month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
      }).format(d);
    } catch (_) {
      return d.toLocaleString();
    }
  }

  function getParam(name) {
    try {
      return new URLSearchParams(location.search).get(name);
    } catch (_) {
      return null;
    }
  }

  function cellName(x, y) {
    let letters = '';
    let n = x;
    do {
      letters = String.fromCharCode(65 + (n % 26)) + letters;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return letters + (y + 1);
  }

  function pathLabel(path) {
    if (!path || !path.length) return '';
    return path.map(p => cellName(Array.isArray(p) ? p[0] : p.x, Array.isArray(p) ? p[1] : p.y)).join(' → ');
  }

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function setBusy(button, busy, busyLabel) {
    if (!button) return;
    if (busy) {
      if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
      button.disabled = true;
      button.classList.add('is-busy');
      button.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>' + escapeHtml(busyLabel || '处理中…') + '</span>';
    } else {
      button.disabled = false;
      button.classList.remove('is-busy');
      if (button.dataset.originalHtml) {
        button.innerHTML = button.dataset.originalHtml;
        delete button.dataset.originalHtml;
      }
    }
  }

  function scrollToEl(el, offset) {
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - (offset || 72);
    window.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }

  function relTime(iso) {
    const t = Date.parse(iso || '');
    if (!t) return '';
    const diff = Date.now() - t;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 86400000) return Math.floor(diff / 3600000) + ' 小时前';
    if (diff < 604800000) return Math.floor(diff / 86400000) + ' 天前';
    return formatDate(iso);
  }

  function contributionChart(stats) {
    const groups = [...(stats.contributors || [])];
    const total = stats.required || 0;
    if (!total) return '';
    if (total > stats.totalFound) groups.push({id: 'remaining', displayName: '未完成', count: total - stats.totalFound});
    let count = 0;
    const sectors = [];
    const rows = groups.map((group, i) => {
      const color = group.id === 'remaining' ? '#d9dedb' : group.id === 'legacy' ? '#939a98' : `hsl(${(172 + i * 137.5) % 360}, 54%, 41%)`;
      const start = count * 100 / total;
      count += group.count;
      sectors.push(`${color} ${start}% ${count * 100 / total}%`);
      const pct = Math.round(group.count * 1000 / total) / 10;
      return `<li><i style="background:${color}"></i><span>${escapeHtml(group.displayName)}</span><b>${group.count} 题 · ${pct}%</b></li>`;
    });
    return `<div class="solve-chart"><div aria-hidden="true" style="background:conic-gradient(${sectors.join(',')})"></div><ul aria-label="全部小题的首解与未完成占比">${rows.join('')}</ul></div>`;
  }

  root.WGUI = {
    contributionChart,
    icon, escapeHtml, qs, qsa, toast, openModal, confirm: confirmDialog,
    pickTextFile, download, copyText, shake, debounce, formatDate, relTime,
    getParam, cellName, pathLabel, prefersReducedMotion, setBusy, scrollToEl
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
