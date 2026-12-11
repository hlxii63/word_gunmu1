/*
 * 字格 Word Gunmu · 核心引擎
 * 纯浏览器 / Node 通用，无第三方依赖。
 *
 * 坐标：x 为列（0..W-1），y 为行（0..H-1）。
 * 一步距离：n = sqrt(dx² + dy²)。穿越边界时取绝对值最小的等价位移。
 * 同一个单词的所有步必须共线同向（整条线是一条直线），步长可以不同。
 */
(function (root) {
  'use strict';

  const VERSION = 1;
  const MAX_BOARD = 24;
  const EPS = 1e-9;
  const NORM = Symbol('conditionNormalized');

  /* ------------------------------------------------------------------ *
   * 基础工具
   * ------------------------------------------------------------------ */

  function deepClone(value) {
    if (value === undefined) return undefined;
    if (typeof structuredClone === 'function') {
      try { return structuredClone(value); } catch (_) { /* fallthrough */ }
    }
    return JSON.parse(JSON.stringify(value));
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function newId(prefix) {
    const rand = (typeof crypto !== 'undefined' && crypto.getRandomValues)
      ? Array.from(crypto.getRandomValues(new Uint8Array(4)), b => b.toString(16).padStart(2, '0')).join('')
      : Math.random().toString(16).slice(2, 10);
    return (prefix || 'id') + '_' + Date.now().toString(36) + rand.slice(0, 6);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function safeId(value, prefix) {
    const id = String(value == null ? '' : value).trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return newId(prefix || 'id');
    if (id === '__proto__' || id === 'prototype' || id === 'constructor') return newId(prefix || 'id');
    return id;
  }

  function numOrNull(value) {
    if (value === '' || value === null || value === undefined) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function fmtNum(value, digits) {
    if (!Number.isFinite(value)) return '—';
    const d = digits === undefined ? 3 : digits;
    const rounded = Number(value.toFixed(d));
    return String(rounded);
  }

  function formatDistance(n2) {
    if (!Number.isFinite(n2)) return '—';
    const root = Math.sqrt(n2);
    if (Math.abs(root - Math.round(root)) < 1e-7) return String(Math.round(root));
    if (Math.abs(n2 - Math.round(n2)) < 1e-7) return '\u221a' + Math.round(n2);
    return fmtNum(root);
  }

  function formatDuration(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }

  function safeFileName(name) {
    return String(name || 'word-gunmu')
      .trim()
      .replace(/[\\/:*?"<>|\n\r\t]+/g, '_')
      .replace(/\s+/g, ' ')
      .slice(0, 60) || 'word-gunmu';
  }

  function normalizeWordText(text) {
    return String(text == null ? '' : text)
      .trim()
      .toUpperCase()
      .replace(/[^A-Z]/g, '');
  }

  function isValidWordText(text) {
    return /^[A-Z]{2,24}$/.test(String(text || '').toUpperCase());
  }

  /* ------------------------------------------------------------------ *
   * 几何与距离
   * ------------------------------------------------------------------ */

  function wrapDelta(raw, size) {
    if (!size) return raw;
    let d = ((raw % size) + size) % size;
    if (d > size / 2 + EPS) d -= size;
    return d;
  }

  /**
   * 计算一步的度量。穿越时选用绝对值最小的等价位移；
   * 棋盘边长为偶数且正好一半时取正方向。
   */
  function stepMetrics(p, q, W, H, wrap) {
    const rawDx = q.x - p.x;
    const rawDy = q.y - p.y;
    let dx = rawDx;
    let dy = rawDy;
    let wrappedX = false;
    let wrappedY = false;
    if (wrap) {
      dx = wrapDelta(rawDx, W);
      dy = wrapDelta(rawDy, H);
      wrappedX = Math.abs(dx - rawDx) > EPS;
      wrappedY = Math.abs(dy - rawDy) > EPS;
    }
    const adx = Math.abs(dx);
    const ady = Math.abs(dy);
    const n2 = dx * dx + dy * dy;
    return {
      dx, dy, adx, ady, n: Math.sqrt(n2), n2,
      rawDx, rawDy,
      wrappedX, wrappedY,
      wrapped: wrappedX || wrappedY,
      x1: p.x, y1: p.y, x2: q.x, y2: q.y,
      W, H, wrap: !!wrap
    };
  }

  function pointKey(p) {
    return p.x + ',' + p.y;
  }

  function pathKey(path) {
    return path.map(p => (Array.isArray(p) ? p[0] + ',' + p[1] : p.x + ',' + p.y)).join(';');
  }

  function pathsEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false;
    }
    return true;
  }

  function coords(path) {
    return path.map(p => Array.isArray(p) ? { x: p[0], y: p[1] } : { x: p.x, y: p.y });
  }

  /**
   * 两段位移是否在同一条直线上、且方向相同。
   * 允许步长不同（例如 2,4 与 1,2 同向），但不允许转弯或折返。
   */
  function sameDirection(a, b) {
    if (!a || !b) return false;
    const cross = a.dx * b.dy - a.dy * b.dx;
    const dot = a.dx * b.dx + a.dy * b.dy;
    return cross === 0 && dot > 0;
  }

  function firstTurnIndex(steps) {
    if (!steps || steps.length < 2) return -1;
    for (let i = 1; i < steps.length; i++) {
      if (!sameDirection(steps[0], steps[i])) return i;
    }
    return -1;
  }

  function pathIsStraight(path, W, H, wrap) {
    if (!path || path.length < 3) return true;
    const steps = [];
    for (let i = 0; i + 1 < path.length; i++) {
      const p = path[i];
      const q = path[i + 1];
      const px = Array.isArray(p) ? p[0] : p.x;
      const py = Array.isArray(p) ? p[1] : p.y;
      const qx = Array.isArray(q) ? q[0] : q.x;
      const qy = Array.isArray(q) ? q[1] : q.y;
      steps.push(stepMetrics({ x: px, y: py }, { x: qx, y: qy }, W, H, wrap));
    }
    return firstTurnIndex(steps) < 0;
  }

  /**
   * 把一条穿越边界的线拆成棋盘内可见的若干段（单位：格）。
   * 返回 [{x1,y1,x2,y2}]，端点使用格子中心的连续坐标。
   */
  function lineSegments(p, q, W, H, wrap) {
    const m = stepMetrics(p, q, W, H, wrap);
    const x0 = p.x + 0.5;
    const y0 = p.y + 0.5;
    const x1 = x0 + m.dx;
    const y1 = y0 + m.dy;
    if (!m.wrapped) return [{ x1: x0, y1: y0, x2: x1, y2: y1 }];
    const cuts = [0, 1];
    if (m.wrappedX) {
      const lo = Math.min(x0, x1);
      const hi = Math.max(x0, x1);
      for (let k = -2; k <= 3; k++) {
        const bx = k * W;
        if (bx > lo + EPS && bx < hi - EPS) cuts.push((bx - x0) / (x1 - x0));
      }
    }
    if (m.wrappedY) {
      const lo = Math.min(y0, y1);
      const hi = Math.max(y0, y1);
      for (let k = -2; k <= 3; k++) {
        const by = k * H;
        if (by > lo + EPS && by < hi - EPS) cuts.push((by - y0) / (y1 - y0));
      }
    }
    cuts.sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < cuts.length - 1; i++) {
      const ta = cuts[i];
      const tb = cuts[i + 1];
      if (tb - ta < 1e-7) continue;
      const tm = (ta + tb) / 2;
      const mx = x0 + (x1 - x0) * tm;
      const my = y0 + (y1 - y0) * tm;
      const shiftX = m.wrappedX ? -Math.floor(mx / W) * W : 0;
      const shiftY = m.wrappedY ? -Math.floor(my / H) * H : 0;
      out.push({
        x1: x0 + (x1 - x0) * ta + shiftX,
        y1: y0 + (y1 - y0) * ta + shiftY,
        x2: x0 + (x1 - x0) * tb + shiftX,
        y2: y0 + (y1 - y0) * tb + shiftY
      });
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   * 公式解析：安全的小型表达式解释器（不使用 eval）
   * 支持 + - * / % ^、比较、&& || !、括号、函数。
   * ------------------------------------------------------------------ */

  const EXPR_VARS = ['dx', 'dy', 'adx', 'ady', 'n', 'n2', 'x1', 'y1', 'x2', 'y2', 'w', 'h'];
  const EXPR_FUNCS = {
    abs: 1, sqrt: 1, floor: 1, ceil: 1, round: 1, sign: 1,
    min: 2, max: 2, pow: 2, mod: 2
  };
  const EXPR_CONSTS = { pi: Math.PI, e: Math.E };
  const exprCache = new Map();

  function exprError(message, pos) {
    const err = new Error('公式有误：' + message + (pos === undefined ? '' : '（第 ' + (pos + 1) + ' 个字符）'));
    err.name = 'ExprError';
    err.pos = pos;
    return err;
  }

  function tokenizeExpr(src) {
    const text = String(src || '');
    const tokens = [];
    let i = 0;
    while (i < text.length) {
      const c = text[i];
      if (/\s/.test(c)) { i++; continue; }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(text[i + 1] || ''))) {
        const m = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(text.slice(i));
        tokens.push({ t: 'num', v: parseFloat(m[0]), pos: i });
        i += m[0].length;
        continue;
      }
      if (/[A-Za-z_]/.test(c)) {
        const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i));
        const raw = m[0];
        const low = raw.toLowerCase();
        const pos = i;
        i += raw.length;
        if (low === 'and') { tokens.push({ t: 'op', v: '&&', pos }); continue; }
        if (low === 'or') { tokens.push({ t: 'op', v: '||', pos }); continue; }
        if (low === 'not') { tokens.push({ t: 'op', v: '!', pos }); continue; }
        if (low === 'true') { tokens.push({ t: 'bool', v: true, pos }); continue; }
        if (low === 'false') { tokens.push({ t: 'bool', v: false, pos }); continue; }
        tokens.push({ t: 'ident', v: low, pos });
        continue;
      }
      const two = text.slice(i, i + 2);
      if (['==', '!=', '<=', '>=', '&&', '||'].includes(two)) {
        tokens.push({ t: 'op', v: two, pos: i });
        i += 2;
        continue;
      }
      if (c === '=') { tokens.push({ t: 'op', v: '==', pos: i }); i++; continue; }
      if (c === '×' || c === '·') { tokens.push({ t: 'op', v: '*', pos: i }); i++; continue; }
      if (c === '÷') { tokens.push({ t: 'op', v: '/', pos: i }); i++; continue; }
      if (c === '−') { tokens.push({ t: 'op', v: '-', pos: i }); i++; continue; }
      if (c === '≤') { tokens.push({ t: 'op', v: '<=', pos: i }); i++; continue; }
      if (c === '≥') { tokens.push({ t: 'op', v: '>=', pos: i }); i++; continue; }
      if (c === '≠') { tokens.push({ t: 'op', v: '!=', pos: i }); i++; continue; }
      if (c === '∧') { tokens.push({ t: 'op', v: '&&', pos: i }); i++; continue; }
      if (c === '∨') { tokens.push({ t: 'op', v: '||', pos: i }); i++; continue; }
      if (c === '¬') { tokens.push({ t: 'op', v: '!', pos: i }); i++; continue; }
      if ('+-*/%^<>!(),'.includes(c)) {
        tokens.push({ t: 'op', v: c, pos: i });
        i++;
        continue;
      }
      throw exprError('无法识别的字符「' + c + '」', i);
    }
    tokens.push({ t: 'eof', v: null, pos: text.length });
    return tokens;
  }

  function parseExpr(src) {
    const tokens = tokenizeExpr(src);
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];
    const isOp = (v) => peek().t === 'op' && peek().v === v;
    const expect = (v) => {
      if (!isOp(v)) throw exprError('缺少「' + v + '」', peek().pos);
      return next();
    };

    function parseOr() {
      let node = parseAnd();
      while (isOp('||')) {
        next();
        node = { type: 'logic', op: 'or', left: node, right: parseAnd() };
      }
      return node;
    }

    function parseAnd() {
      let node = parseCompare();
      while (isOp('&&')) {
        next();
        node = { type: 'logic', op: 'and', left: node, right: parseCompare() };
      }
      return node;
    }

    function parseCompare() {
      let left = parseAdd();
      let chain = null;
      const ops = ['==', '!=', '<=', '>=', '<', '>'];
      while (peek().t === 'op' && ops.includes(peek().v)) {
        const op = next().v;
        const right = parseAdd();
        const cmp = { type: 'compare', op, left, right };
        if (!chain) chain = [];
        chain.push(cmp);
        left = right;
      }
      if (!chain) return left;
      if (chain.length === 1) return chain[0];
      return chain.reduce((a, b) => ({ type: 'logic', op: 'and', left: a, right: b }));
    }

    function parseAdd() {
      let node = parseMul();
      while (isOp('+') || isOp('-')) {
        const op = next().v;
        node = { type: 'binary', op, left: node, right: parseMul() };
      }
      return node;
    }

    function parseMul() {
      let node = parseUnary();
      while (isOp('*') || isOp('/') || isOp('%')) {
        const op = next().v;
        node = { type: 'binary', op, left: node, right: parseUnary() };
      }
      return node;
    }

    function parseUnary() {
      if (isOp('-') || isOp('+') || isOp('!')) {
        const op = next().v;
        return { type: 'unary', op, arg: parseUnary() };
      }
      return parsePower();
    }

    function parsePower() {
      const base = parsePrimary();
      if (isOp('^')) {
        next();
        return { type: 'binary', op: '^', left: base, right: parseUnary() };
      }
      return base;
    }

    function parsePrimary() {
      const tk = peek();
      if (tk.t === 'num') { next(); return { type: 'num', value: tk.v }; }
      if (tk.t === 'bool') { next(); return { type: 'bool', value: tk.v }; }
      if (tk.t === 'ident') {
        const name = tk.v;
        next();
        if (isOp('(')) {
          if (!Object.prototype.hasOwnProperty.call(EXPR_FUNCS, name)) {
            throw exprError('未知函数「' + name + '」', tk.pos);
          }
          next();
          const args = [];
          if (!isOp(')')) {
            args.push(parseOr());
            while (isOp(',')) { next(); args.push(parseOr()); }
          }
          expect(')');
          if (args.length !== EXPR_FUNCS[name]) {
            throw exprError('函数「' + name + '」需要 ' + EXPR_FUNCS[name] + ' 个参数', tk.pos);
          }
          return { type: 'call', name, args };
        }
        if (Object.prototype.hasOwnProperty.call(EXPR_CONSTS, name)) {
          return { type: 'num', value: EXPR_CONSTS[name] };
        }
        if (!EXPR_VARS.includes(name)) {
          throw exprError('未知变量「' + name + '」', tk.pos);
        }
        return { type: 'var', name };
      }
      if (isOp('(')) {
        next();
        const node = parseOr();
        expect(')');
        return node;
      }
      throw exprError('这里需要一个数字、变量或括号', tk.pos);
    }

    if (tokens.length === 1) throw exprError('公式为空', 0);
    const ast = parseOr();
    if (peek().t !== 'eof') throw exprError('公式末尾有多余内容', peek().pos);
    return ast;
  }

  function compileExpr(src) {
    const key = String(src || '').trim();
    if (!key) throw exprError('公式为空', 0);
    if (exprCache.has(key)) return exprCache.get(key);
    const ast = parseExpr(key);
    exprCache.set(key, ast);
    if (exprCache.size > 240) {
      const first = exprCache.keys().next().value;
      exprCache.delete(first);
    }
    return ast;
  }

  function truthy(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) && Math.abs(value) > 1e-12;
    return !!value;
  }

  function asNumber(value) {
    if (typeof value === 'boolean') return value ? 1 : 0;
    const n = Number(value);
    return n;
  }

  function evalAst(node, vars) {
    switch (node.type) {
      case 'num': return node.value;
      case 'bool': return node.value;
      case 'var': {
        if (!(node.name in vars)) throw exprError('变量「' + node.name + '」在当前上下文中不可用');
        return vars[node.name];
      }
      case 'unary': {
        const v = evalAst(node.arg, vars);
        if (node.op === '-') return -asNumber(v);
        if (node.op === '+') return asNumber(v);
        return !truthy(v);
      }
      case 'logic': {
        if (node.op === 'and') return truthy(evalAst(node.left, vars)) && truthy(evalAst(node.right, vars));
        return truthy(evalAst(node.left, vars)) || truthy(evalAst(node.right, vars));
      }
      case 'compare': {
        const a = asNumber(evalAst(node.left, vars));
        const b = asNumber(evalAst(node.right, vars));
        switch (node.op) {
          case '==': return Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-8;
          case '!=': return !(Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-8);
          case '<': return a < b - 1e-10;
          case '<=': return a <= b + 1e-10;
          case '>': return a > b + 1e-10;
          case '>=': return a >= b - 1e-10;
          default: return false;
        }
      }
      case 'binary': {
        const a = asNumber(evalAst(node.left, vars));
        const b = asNumber(evalAst(node.right, vars));
        switch (node.op) {
          case '+': return a + b;
          case '-': return a - b;
          case '*': return a * b;
          case '/': return b === 0 ? NaN : a / b;
          case '%': return b === 0 ? NaN : a % b;
          case '^': {
            const r = Math.pow(a, b);
            return Number.isFinite(r) ? r : NaN;
          }
          default: return NaN;
        }
      }
      case 'call': {
        const args = node.args.map(arg => asNumber(evalAst(arg, vars)));
        switch (node.name) {
          case 'abs': return Math.abs(args[0]);
          case 'sqrt': return args[0] < 0 ? NaN : Math.sqrt(args[0]);
          case 'floor': return Math.floor(args[0]);
          case 'ceil': return Math.ceil(args[0]);
          case 'round': return Math.round(args[0]);
          case 'sign': return Math.sign(args[0]);
          case 'min': return Math.min(args[0], args[1]);
          case 'max': return Math.max(args[0], args[1]);
          case 'pow': return Math.pow(args[0], args[1]);
          case 'mod': return args[1] === 0 ? NaN : args[0] % args[1];
          default: return NaN;
        }
      }
      default: return NaN;
    }
  }

  function evaluateExpression(src, vars) {
    const ast = compileExpr(src);
    return evalAst(ast, vars || {});
  }

  function expressionIsBoolean(src) {
    try {
      const ast = compileExpr(src);
      const vars = {};
      EXPR_VARS.forEach(k => { vars[k] = 1; });
      const v = evalAst(ast, vars);
      return typeof v === 'boolean';
    } catch (_) {
      return false;
    }
  }

  function validateExpression(src) {
    try {
      compileExpr(src);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /* ------------------------------------------------------------------ *
   * 判定条件
   * ------------------------------------------------------------------ */

  function defaultCondition() {
    return normalizeCondition({
      basis: 'n',
      intervals: [{ kind: 'interval', a: 1, b: 1, openA: false, openB: false }],
      intervalOp: 'and',
      extras: [],
      extraOp: 'and',
      combine: 'and'
    });
  }

  function normalizeCondition(input) {
    if (input && input[NORM]) return input;
    const c = input || {};
    const intervals = Array.isArray(c.intervals) ? c.intervals.map(iv => {
      if (!iv || typeof iv !== 'object') return null;
      if (iv.kind === 'integer') return { kind: 'integer' };
      let a = numOrNull(iv.a);
      let b = numOrNull(iv.b);
      if (a !== null && b !== null && a > b) { const t = a; a = b; b = t; }
      return {
        kind: 'interval',
        a,
        b,
        openA: !!iv.openA,
        openB: !!iv.openB
      };
    }).filter(Boolean) : [];
    const extras = Array.isArray(c.extras)
      ? c.extras.map(s => String(s == null ? '' : s).trim()).filter(Boolean)
      : [];
    const out = {
      basis: c.basis === 'n2' ? 'n2' : 'n',
      intervals,
      intervalOp: c.intervalOp === 'or' ? 'or' : 'and',
      extras,
      extraOp: c.extraOp === 'or' ? 'or' : 'and',
      combine: c.combine === 'or' ? 'or' : 'and'
    };
    Object.defineProperty(out, NORM, { value: true, enumerable: false });
    return out;
  }

  function intervalMatches(iv, value) {
    if (iv.kind === 'integer') {
      return Math.abs(value - Math.round(value)) < 1e-7;
    }
    const a = iv.a;
    const b = iv.b;
    if (a === null && b === null) return true;
    if (a !== null) {
      if (iv.openA ? value <= a + EPS : value < a - EPS) return false;
    }
    if (b !== null) {
      if (iv.openB ? value >= b - EPS : value > b + EPS) return false;
    }
    return true;
  }

  function exprVarsFromMetrics(m) {
    return {
      dx: m.dx, dy: m.dy, adx: m.adx, ady: m.ady,
      n: m.n, n2: m.n2,
      x1: m.x1, y1: m.y1, x2: m.x2, y2: m.y2,
      w: m.W, h: m.H
    };
  }

  function evalCondition(input, metrics) {
    const cond = normalizeCondition(input);
    const value = cond.basis === 'n2' ? metrics.n2 : metrics.n;
    let intervalResult = null;
    if (cond.intervals.length) {
      const results = cond.intervals.map(iv => intervalMatches(iv, value));
      intervalResult = cond.intervalOp === 'or' ? results.some(Boolean) : results.every(Boolean);
    }
    let extraResult = null;
    if (cond.extras.length) {
      const vars = exprVarsFromMetrics(metrics);
      const results = cond.extras.map(src => {
        const v = evaluateExpression(src, vars);
        return truthy(v);
      });
      extraResult = cond.extraOp === 'or' ? results.some(Boolean) : results.every(Boolean);
    }
    if (intervalResult === null && extraResult === null) return true;
    if (intervalResult === null) return extraResult;
    if (extraResult === null) return intervalResult;
    return cond.combine === 'or' ? (intervalResult || extraResult) : (intervalResult && extraResult);
  }

  function intervalLabel(iv, basis) {
    const v = basis === 'n2' ? 'n²' : 'n';
    if (iv.kind === 'integer') return v + ' ∈ ℤ';
    const a = iv.a;
    const b = iv.b;
    if (a === null && b === null) return v + ' ∈ ℝ';
    if (a === null) return v + ' ' + (iv.openB ? '<' : '≤') + ' ' + fmtNum(b);
    if (b === null) return v + ' ' + (iv.openA ? '>' : '≥') + ' ' + fmtNum(a);
    if (Math.abs(a - b) < 1e-12 && !iv.openA && !iv.openB) return v + ' = ' + fmtNum(a);
    return v + ' ∈ ' + (iv.openA ? '(' : '[') + fmtNum(a) + ', ' + fmtNum(b) + (iv.openB ? ')' : ']');
  }

  function describeCondition(input) {
    const cond = normalizeCondition(input);
    const parts = cond.intervals.map(iv => intervalLabel(iv, cond.basis));
    let base = parts.join(cond.intervalOp === 'or' ? ' 或 ' : ' 且 ');
    let extra = cond.extras.map(e => '(' + e + ')').join(cond.extraOp === 'or' ? ' 或 ' : ' 且 ');
    if (base && extra) return base + (cond.combine === 'or' ? ' 或 ' : ' 且 ') + extra;
    return base || extra || '任意距离';
  }

  function conditionIsPermissive(input) {
    const cond = normalizeCondition(input);
    if (!cond.intervals.length && !cond.extras.length) return true;
    return false;
  }

  /**
   * 取某个单词自己的距离条件；旧数据没有 per-word 条件时回退到关卡条件。
   */
  function wordCondition(puzzle, wordOrId) {
    const word = typeof wordOrId === 'string'
      ? ((puzzle && puzzle.words) || []).find(w => w.id === wordOrId)
      : wordOrId;
    return normalizeCondition(
      (word && word.condition) ||
      (puzzle && puzzle.condition) ||
      defaultCondition()
    );
  }

  function categoryName(word) {
    return String((word && word.category) || '').trim().slice(0, 24);
  }

  /**
   * 分类顺序：优先使用 puzzle.categories，再补上单词里出现但尚未登记的分类。
   * 空字符串代表“未分类”，始终排在最后。
   */
  function categoriesInOrder(puzzle) {
    const out = [];
    const add = value => {
      const name = String(value == null ? '' : value).trim().slice(0, 24);
      if (name && !out.includes(name)) out.push(name);
    };
    if (puzzle && Array.isArray(puzzle.categories)) puzzle.categories.forEach(add);
    ((puzzle && puzzle.words) || []).forEach(w => add(categoryName(w)));
    return out;
  }

  function groupWordsByCategory(puzzle) {
    const order = categoriesInOrder(puzzle);
    const groups = order.map(name => ({ name, words: [] }));
    const byName = new Map(groups.map(g => [g.name, g]));
    const uncategorized = { name: '', words: [] };
    ((puzzle && puzzle.words) || []).forEach(word => {
      const name = categoryName(word);
      if (!name) uncategorized.words.push(word);
      else byName.get(name).words.push(word);
    });
    if (uncategorized.words.length) groups.push(uncategorized);
    return groups.filter(group => group.words.length > 0);
  }

  function answerCheck(answer, wordId) {
    if (!answer) return '';
    const checks = answer.checks && typeof answer.checks === 'object' ? answer.checks : {};
    if (wordId && checks[wordId]) return String(checks[wordId]).trim();
    return String(answer.check || '').trim();
  }

  function conditionWarnings(input) {
    const cond = normalizeCondition(input);
    const warnings = [];
    if (!cond.intervals.length && !cond.extras.length) warnings.push('当前条件允许任意距离。');
    cond.intervals.forEach(iv => {
      if (iv.kind === 'integer' && cond.basis === 'n2') {
        warnings.push('在 n² 模式下，“整数距离”条件恒为真。');
      }
      if (iv.kind === 'integer' && cond.basis === 'n') {
        warnings.push('“n 为整数”只接受完全平方距离，例如 1、4、9。');
      }
      if (iv.kind !== 'integer' && iv.a === null && iv.b === null) warnings.push('有一个区间没有任何边界，等同于不限距离。');
      if (iv.kind !== 'integer' && iv.a !== null && iv.b !== null && iv.a === iv.b && (iv.openA || iv.openB)) {
        warnings.push('同一个端点同时开区间会排除所有值。');
      }
    });
    cond.extras.forEach(src => {
      const res = validateExpression(src);
      if (!res.ok) warnings.push(res.error);
      else if (!expressionIsBoolean(src)) warnings.push('附加公式「' + src + '」不是布尔比较式，可能不会按预期筛选。');
    });
    return warnings;
  }

  /* ------------------------------------------------------------------ *
   * 关卡数据
   * ------------------------------------------------------------------ */

  function emptyLetters(W, H) {
    return new Array(W * H).fill('');
  }

  function normalizeLetters(input, W, H) {
    const out = emptyLetters(W, H);
    if (Array.isArray(input)) {
      for (let i = 0; i < out.length && i < input.length; i++) {
        const v = String(input[i] == null ? '' : input[i]).trim().toUpperCase();
        out[i] = /^[A-Z]$/.test(v) ? v : '';
      }
    } else if (typeof input === 'string') {
      for (let i = 0; i < out.length && i < input.length; i++) {
        const v = input[i].toUpperCase();
        out[i] = /^[A-Z]$/.test(v) ? v : '';
      }
    }
    return out;
  }

  function newPuzzle(overrides) {
    const W = clamp(parseInt((overrides && overrides.width) || 6, 10) || 6, 2, MAX_BOARD);
    const H = clamp(parseInt((overrides && overrides.height) || 6, 10) || 6, 2, MAX_BOARD);
    const now = nowIso();
    return normalizePuzzle(Object.assign({
      format: 'word-gunmu',
      version: VERSION,
      id: newId('lvl'),
      name: '未命名关卡',
      difficulty: 3,
      width: W,
      height: H,
      wrap: false,
      condition: defaultCondition(),
      letters: emptyLetters(W, H),
      words: [],
      meta: { createdAt: now, updatedAt: now }
    }, overrides || {}));
  }

  function normalizePuzzle(input) {
    if (!input || typeof input !== 'object') throw new Error('关卡数据不是有效的 JSON 对象。');
    const W = clamp(Math.round(Number(input.width) || 0), 2, MAX_BOARD);
    const H = clamp(Math.round(Number(input.height) || 0), 2, MAX_BOARD);
    if (!W || !H) throw new Error('关卡缺少有效的 width / height。');
    const now = nowIso();
    const meta = Object.assign({}, input.meta || {});
    const legacyCondition = normalizeCondition(input.condition);
    const puzzle = {
      format: 'word-gunmu',
      version: VERSION,
      id: safeId(input.id, 'lvl'),
      name: String(input.name == null ? '未命名关卡' : input.name).slice(0, 40) || '未命名关卡',
      difficulty: clamp(Number(input.difficulty) || 1, 1, 10),
      width: W,
      height: H,
      wrap: !!input.wrap || !!(input.condition && input.condition.wrap),
      // 顶层 condition 仅用于兼容旧数据；每个单词自己保存一份条件。
      condition: legacyCondition,
      letters: normalizeLetters(input.letters, W, H),
      categories: [],
      words: [],
      meta: {
        createdAt: meta.createdAt || input.createdAt || now,
        updatedAt: meta.updatedAt || input.updatedAt || now
      }
    };
    const seen = new Set();
    const rawWords = Array.isArray(input.words) ? input.words : [];
    rawWords.forEach((w, idx) => {
      if (!w || typeof w !== 'object') return;
      const text = normalizeWordText(w.text);
      if (!isValidWordText(text)) {
        throw new Error('第 ' + (idx + 1) + ' 个单词「' + (w.text || '') + '」无效：仅支持 2–24 个英文字母。');
      }
      if (seen.has(text)) throw new Error('单词「' + text + '」重复了，请合并为同一道题。');
      seen.add(text);
      puzzle.words.push({
        id: safeId(w.id, 'w'),
        text,
        category: String(w.category == null ? '' : w.category).trim().slice(0, 24),
        repeat: clamp(Math.round(Number(w.repeat) || 1), 1, 30),
        condition: normalizeCondition(w.condition || legacyCondition)
      });
    });
    const ids = new Set();
    puzzle.words.forEach(w => {
      if (ids.has(w.id)) w.id = newId('w');
      ids.add(w.id);
    });
    // 分类顺序独立保存；未登记但被单词使用的分类自动补到末尾。
    const categories = [];
    const addCategory = value => {
      const name = String(value == null ? '' : value).trim().slice(0, 24);
      if (name && !categories.includes(name)) categories.push(name);
    };
    if (Array.isArray(input.categories)) input.categories.forEach(addCategory);
    puzzle.words.forEach(w => addCategory(w.category));
    puzzle.categories = categories;
    return puzzle;
  }

  function normalizeAnswer(input, puzzleId) {
    if (!input || typeof input !== 'object') throw new Error('答案数据不是有效的 JSON 对象。');
    const pid = String(input.puzzleId || puzzleId || '');
    if (!pid) throw new Error('答案文件缺少 puzzleId。');
    if (puzzleId && input.puzzleId && String(input.puzzleId) !== String(puzzleId)) {
      throw new Error('答案文件属于另一个关卡（puzzleId 不匹配）。');
    }
    const solutions = {};
    const src = input.solutions && typeof input.solutions === 'object' ? input.solutions : {};
    Object.keys(src).forEach(wordId => {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(wordId) || wordId === '__proto__' || wordId === 'prototype' || wordId === 'constructor') return;
      const list = Array.isArray(src[wordId]) ? src[wordId] : [];
      const paths = [];
      const seen = new Set();
      list.forEach(rawPath => {
        if (!Array.isArray(rawPath) || rawPath.length < 2) return;
        let valid = true;
        const path = rawPath.map(p => {
          let x, y;
          if (Array.isArray(p)) { x = Number(p[0]); y = Number(p[1]); }
          else if (p && typeof p === 'object') { x = Number(p.x); y = Number(p.y); }
          else { valid = false; return [0, 0]; }
          if (!Number.isInteger(x) || !Number.isInteger(y)) valid = false;
          return [x, y];
        });
        if (!valid) return;
        const key = pathKey(path);
        if (seen.has(key)) return;
        seen.add(key);
        paths.push(path);
      });
      if (paths.length) solutions[wordId] = paths;
    });
    const checks = {};
    const rawChecks = input.checks && typeof input.checks === 'object' ? input.checks : {};
    Object.keys(rawChecks).forEach(wordId => {
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(wordId) || wordId === '__proto__' || wordId === 'prototype' || wordId === 'constructor') return;
      const expr = String(rawChecks[wordId] == null ? '' : rawChecks[wordId]).trim();
      if (expr) checks[wordId] = expr;
    });
    return {
      format: 'word-gunmu-answer',
      version: VERSION,
      puzzleId: pid,
      solutions,
      checks,
      // 旧版答案文件只有一个 check；保留读取兼容，新版按单词写入 checks。
      check: String(input.check || input.validation || '').trim(),
      updatedAt: input.updatedAt || nowIso()
    };
  }

  function emptyAnswer(puzzleId) {
    return {
      format: 'word-gunmu-answer',
      version: VERSION,
      puzzleId,
      solutions: {},
      checks: {},
      check: '',
      updatedAt: nowIso()
    };
  }

  function totalRequired(puzzle) {
    return (puzzle.words || []).reduce((sum, w) => sum + (w.repeat || 1), 0);
  }

  function puzzleStats(puzzle) {
    const filled = (puzzle.letters || []).filter(Boolean).length;
    const cells = puzzle.width * puzzle.height;
    return {
      words: (puzzle.words || []).length,
      required: totalRequired(puzzle),
      filled,
      cells,
      empty: cells - filled
    };
  }

  /* ------------------------------------------------------------------ *
   * 邻接表与求解
   * ------------------------------------------------------------------ */

  function buildAdjacency(letters, W, H, condition, wrap) {
    const cond = normalizeCondition(condition);
    const N = W * H;
    const empty = !letters || letters.length === 0;
    const adjacency = Array.from({ length: N }, () => []);
    if (empty) letters = new Array(N).fill('');
    for (let y1 = 0; y1 < H; y1++) {
      for (let x1 = 0; x1 < W; x1++) {
        const from = y1 * W + x1;
        for (let y2 = 0; y2 < H; y2++) {
          for (let x2 = 0; x2 < W; x2++) {
            if (x1 === x2 && y1 === y2) continue;
            const to = y2 * W + x2;
            const m = stepMetrics({ x: x1, y: y1 }, { x: x2, y: y2 }, W, H, wrap);
            if (evalCondition(cond, m)) adjacency[from].push({ to, m });
          }
        }
      }
    }
    return adjacency;
  }

  function buildCellGrid(letters, W, H) {
    const grid = [];
    for (let y = 0; y < H; y++) {
      const row = [];
      for (let x = 0; x < W; x++) row.push(String(letters[y * W + x] || '').toUpperCase());
      grid.push(row);
    }
    return grid;
  }

  /**
   * 搜索单词连线。
   * opts: { letters, W, H, condition, wrap, adjacency, word, limit, maxNodes, timeMs,
   *         allowEmpty, firstTwo, excludePaths }
   */
  function findPaths(opts) {
    const word = normalizeWordText(opts.word);
    const W = opts.W;
    const H = opts.H;
    const N = W * H;
    const cond = normalizeCondition(opts.condition);
    const adjacency = opts.adjacency || buildAdjacency(opts.letters, W, H, cond, opts.wrap);
    const allowEmpty = !!opts.allowEmpty;
    const limit = Math.max(1, Math.min(opts.limit || 100, 500));
    const maxNodes = opts.maxNodes || 200000;
    const timeMs = opts.timeMs || 1500;
    const started = Date.now();
    const exclude = new Set((opts.excludePaths || []).map(pathKey));
    const paths = [];
    const reasons = new Set();
    let nodes = 0;
    let stop = false;

    if (!word) return { paths, truncated: false, reasons: ['empty-word'], nodes, elapsed: 0 };
    const L = word.length;
    if (L > N) return { paths, truncated: false, reasons: ['too-long'], nodes, elapsed: 0 };

    const letters = opts.letters || new Array(N).fill('');
    const visited = new Uint8Array(N);
    const path = [];
    let firstStep = null;

    function letterAt(i) {
      return String(letters[i] || '').toUpperCase();
    }

    function matchesLetter(i, ch) {
      if (allowEmpty) return !letterAt(i) || letterAt(i) === ch;
      return letterAt(i) === ch;
    }

    function record() {
      const coordsPath = path.map(i => [i % W, Math.floor(i / W)]);
      const key = pathKey(coordsPath);
      if (exclude.has(key)) return;
      paths.push(coordsPath);
      if (paths.length >= limit) {
        reasons.add('limit');
        stop = true;
      }
    }

    function timeUp() {
      if ((nodes & 1023) === 0) {
        if (nodes > maxNodes) { reasons.add('nodes'); stop = true; }
        if (Date.now() - started > timeMs) { reasons.add('time'); stop = true; }
      }
    }

    function dfs(depth) {
      if (stop) return;
      timeUp();
      if (stop) return;
      if (depth === L) { record(); return; }
      const current = path[depth - 1];
      const nextChar = word[depth];
      const edges = adjacency[current];
      for (let e = 0; e < edges.length; e++) {
        if (stop) break;
        const edge = edges[e];
        const idx = edge.to;
        nodes++;
        if (visited[idx]) continue;
        if (!matchesLetter(idx, nextChar)) continue;
        if (depth >= 2 && firstStep) {
          const step = edge.m || stepMetrics({ x: current % W, y: Math.floor(current / W) }, { x: idx % W, y: Math.floor(idx / W) }, W, H, opts.wrap);
          if (!sameDirection(firstStep, step)) continue;
        }
        visited[idx] = 1;
        path.push(idx);
        const isSecond = depth === 1;
        if (isSecond) firstStep = edge.m || stepMetrics({ x: current % W, y: Math.floor(current / W) }, { x: idx % W, y: Math.floor(idx / W) }, W, H, opts.wrap);
        dfs(depth + 1);
        if (isSecond) firstStep = null;
        path.pop();
        visited[idx] = 0;
      }
    }

    let starts = [];
    const firstTwo = opts.firstTwo;
    if (Array.isArray(firstTwo) && firstTwo.length === 2) {
      const a = firstTwo[0];
      const b = firstTwo[1];
      if (a && b) {
        const ia = Number(a[1]) * W + Number(a[0]);
        if (Number.isInteger(ia) && ia >= 0 && ia < N && matchesLetter(ia, word[0])) {
          visited[ia] = 1;
          path.push(ia);
          if (L > 1) {
            const ib = Number(b[1]) * W + Number(b[0]);
            if (Number.isInteger(ib) && ib >= 0 && ib < N && !visited[ib] && matchesLetter(ib, word[1])) {
              const okEdge = adjacency[ia].find(edge => edge.to === ib);
              if (okEdge) {
                visited[ib] = 1;
                path.push(ib);
                firstStep = okEdge.m || stepMetrics({ x: ia % W, y: Math.floor(ia / W) }, { x: ib % W, y: Math.floor(ib / W) }, W, H, opts.wrap);
                if (L === 2) record(); else dfs(2);
                firstStep = null;
                path.pop();
                visited[ib] = 0;
              }
            }
          }
          path.pop();
          visited[ia] = 0;
        }
      }
    } else {
      for (let i = 0; i < N; i++) {
        if (matchesLetter(i, word[0])) starts.push(i);
      }
      for (let s = 0; s < starts.length && !stop; s++) {
        const i = starts[s];
        visited[i] = 1;
        path.push(i);
        if (L === 1) record(); else dfs(1);
        path.pop();
        visited[i] = 0;
      }
    }

    // 让结果更稳定：按路径首次出现的格子排序
    paths.sort((a, b) => {
      if (a[0][1] !== b[0][1]) return a[0][1] - b[0][1];
      if (a[0][0] !== b[0][0]) return a[0][0] - b[0][0];
      return pathKey(a).localeCompare(pathKey(b));
    });

    return {
      paths,
      truncated: reasons.size > 0,
      reasons: Array.from(reasons),
      nodes,
      elapsed: Date.now() - started
    };
  }

  function errorStepMessage(stepIndex, m, condition) {
    return '第 ' + (stepIndex + 1) + ' 步距离为 ' + formatDistance(m.n2) +
      '，不符合判定条件（' + describeCondition(condition) + '）';
  }

  function validatePath(opts) {
    const word = normalizeWordText(opts.word);
    const W = opts.W;
    const H = opts.H;
    const path = opts.path || [];
    const letters = opts.letters || [];
    const cond = normalizeCondition(opts.condition);
    const errors = [];
    const steps = [];
    if (!word) errors.push({ kind: 'word', message: '单词为空。' });
    if (path.length !== word.length) {
      errors.push({
        kind: 'length',
        message: '连线长度是 ' + path.length + ' 格，但「' + word + '」需要 ' + word.length + ' 格。'
      });
    }
    const seen = new Map();
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      const x = Array.isArray(p) ? p[0] : p.x;
      const y = Array.isArray(p) ? p[1] : p.y;
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= W || y >= H) {
        errors.push({ kind: 'bounds', step: i, message: '第 ' + (i + 1) + ' 个格子超出了棋盘范围。' });
        continue;
      }
      const key = x + ',' + y;
      if (seen.has(key)) {
        errors.push({ kind: 'repeat', step: i, message: '同一格不能在一个单词中重复使用。' });
      }
      seen.set(key, i);
      const ch = String(letters[y * W + x] || '').toUpperCase();
      if (word[i] && ch !== word[i]) {
        errors.push({
          kind: 'letter', step: i,
          message: '第 ' + (i + 1) + ' 格是「' + (ch || '空') + '」，但这里需要「' + word[i] + '」。'
        });
      }
    }
    for (let i = 0; i + 1 < path.length; i++) {
      const p = path[i];
      const q = path[i + 1];
      const px = Array.isArray(p) ? p[0] : p.x;
      const py = Array.isArray(p) ? p[1] : p.y;
      const qx = Array.isArray(q) ? q[0] : q.x;
      const qy = Array.isArray(q) ? q[1] : q.y;
      if (![px, py, qx, qy].every(Number.isInteger)) continue;
      if (px < 0 || py < 0 || qx < 0 || qy < 0 || px >= W || py >= H || qx >= W || qy >= H) continue;
      steps.push(stepMetrics({ x: px, y: py }, { x: qx, y: qy }, W, H, opts.wrap));
    }
    const turn = firstTurnIndex(steps);
    if (turn >= 0) {
      errors.push({
        kind: 'straight',
        step: turn,
        message: '连线必须是一条直线：第 ' + (turn + 1) + ' 段开始转弯了。'
      });
    }
    steps.forEach((m, i) => {
      if (!evalCondition(cond, m)) {
        errors.push({
          kind: 'distance',
          step: i,
          metrics: m,
          message: errorStepMessage(i, m, cond)
        });
      }
    });
    return { ok: errors.length === 0, errors, steps };
  }

  /**
   * 校验标答连线是否都符合当前条件。返回按单词分组的有效/无效路径。
   */
  function validateSolutions(puzzle, answer) {
    const out = { valid: {}, invalid: {}, counts: {} };
    const solutions = (answer && answer.solutions) || {};
    puzzle.words.forEach(word => {
      const list = Array.isArray(solutions[word.id]) ? solutions[word.id] : [];
      out.valid[word.id] = [];
      out.invalid[word.id] = [];
      list.forEach(path => {
        const res = validatePath({
          letters: puzzle.letters, W: puzzle.width, H: puzzle.height,
          condition: wordCondition(puzzle, word), wrap: puzzle.wrap,
          word: word.text, path
        });
        if (res.ok) out.valid[word.id].push(path);
        else out.invalid[word.id].push({ path, errors: res.errors });
      });
      out.counts[word.id] = { valid: out.valid[word.id].length, invalid: out.invalid[word.id].length, required: word.repeat };
    });
    return out;
  }

  /**
   * 开发端“等价整数关系”校验：把校验公式和判定条件在所有可达位移上逐一比较。
   */
  function checkEquivalence(puzzle, checkExpr, condition) {
    const expr = String(checkExpr || '').trim();
    if (!expr) return { ok: false, error: '未填写校验公式。' };
    try {
      compileExpr(expr);
    } catch (err) {
      return { ok: false, error: err.message };
    }
    const W = puzzle.width;
    const H = puzzle.height;
    const cond = normalizeCondition(condition || puzzle.condition);
    const seen = new Set();
    const mismatches = [];
    let total = 0;
    for (let y1 = 0; y1 < H; y1++) {
      for (let x1 = 0; x1 < W; x1++) {
        for (let y2 = 0; y2 < H; y2++) {
          for (let x2 = 0; x2 < W; x2++) {
            if (x1 === x2 && y1 === y2) continue;
            const m = stepMetrics({ x: x1, y: y1 }, { x: x2, y: y2 }, W, H, puzzle.wrap);
            const key = m.dx + ',' + m.dy;
            if (seen.has(key)) continue;
            seen.add(key);
            total++;
            const actual = !!evalCondition(cond, m);
            let expected = false;
            let error = null;
            try {
              expected = truthy(evaluateExpression(expr, exprVarsFromMetrics(m)));
            } catch (err) {
              error = err.message;
            }
            if (error || actual !== expected) {
              mismatches.push({
                dx: m.dx, dy: m.dy, n: m.n, n2: m.n2,
                condition: actual, check: expected, error
              });
              if (mismatches.length >= 200) break;
            }
          }
          if (mismatches.length >= 200) break;
        }
        if (mismatches.length >= 200) break;
      }
      if (mismatches.length >= 200) break;
    }
    return {
      ok: mismatches.length === 0,
      total,
      mismatches,
      message: mismatches.length === 0
        ? '校验公式与判定条件在 ' + total + ' 种位移上完全等价。'
        : '发现 ' + mismatches.length + (mismatches.length >= 200 ? '（已达上限）' : '') + ' 种位移不一致。'
    };
  }

  /**
   * 列出当前棋盘上所有可能的不同位移（含穿越后的等价位移）。
   */
  function allowedOffsets(puzzle, condition) {
    const W = puzzle.width;
    const H = puzzle.height;
    const cond = normalizeCondition(condition || puzzle.condition);
    const map = new Map();
    for (let y1 = 0; y1 < H; y1++) {
      for (let x1 = 0; x1 < W; x1++) {
        for (let y2 = 0; y2 < H; y2++) {
          for (let x2 = 0; x2 < W; x2++) {
            if (x1 === x2 && y1 === y2) continue;
            const m = stepMetrics({ x: x1, y: y1 }, { x: x2, y: y2 }, W, H, puzzle.wrap);
            if (!evalCondition(cond, m)) continue;
            const key = m.dx + ',' + m.dy;
            if (!map.has(key)) {
              map.set(key, { dx: m.dx, dy: m.dy, n: m.n, n2: m.n2 });
            }
          }
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.n2 !== b.n2) return a.n2 - b.n2;
      if (a.dx !== b.dx) return a.dx - b.dx;
      return a.dy - b.dy;
    });
  }

  /**
   * 在已有的其他单词标答之间挑选冲突最少的路径。
   */
  function scorePath(path, ctx) {
    const always = new Set();
    const other = ctx.otherCells || new Map();
    const existingLetters = ctx.letters || [];
    const W = ctx.W;
    let conflict = 0;
    let empty = 0;
    let existing = 0;
    path.forEach(([x, y]) => {
      const idx = y * W + x;
      always.add(idx);
      if (other.has(idx)) conflict += other.get(idx);
      if (String(existingLetters[idx] || '')) existing++; else empty++;
    });
    return { score: conflict * 1000 + empty * 3 - existing, conflict, empty, existing };
  }

  /**
   * 从候选解中选一条“对其它单词影响最小”的路径。
   */
  function choosePath(paths, ctx) {
    let best = null;
    let bestScore = Infinity;
    paths.forEach(path => {
      const s = scorePath(path, ctx);
      if (s.score < bestScore) { bestScore = s.score; best = { path, ...s }; }
    });
    return best;
  }

  function collectOtherCells(puzzle, answer, excludeWordId) {
    const map = new Map();
    puzzle.words.forEach(word => {
      if (word.id === excludeWordId) return;
      const list = (answer.solutions && answer.solutions[word.id]) || [];
      list.forEach(path => {
        path.forEach(([x, y]) => {
          const idx = y * puzzle.width + x;
          map.set(idx, (map.get(idx) || 0) + 1);
        });
      });
    });
    return map;
  }

  /**
   * 给出一个用于开场动画的解（优先最短单词）。
   */
  function findDemoPath(puzzle, opts) {
    const words = (puzzle.words || []).slice().sort((a, b) => a.text.length - b.text.length);
    for (const word of words) {
      const res = findPaths({
        letters: puzzle.letters, W: puzzle.width, H: puzzle.height,
        condition: wordCondition(puzzle, word), wrap: puzzle.wrap,
        word: word.text,
        limit: 1,
        maxNodes: 80000,
        timeMs: (opts && opts.timeMs) || 450
      });
      if (res.paths.length) return { word, path: res.paths[0] };
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * 随机填字
   * ------------------------------------------------------------------ */

  const LETTER_FREQ = {
    A: 8.2, B: 1.5, C: 2.8, D: 4.3, E: 12.7, F: 2.2, G: 2.0,
    H: 6.1, I: 7.0, J: 0.15, K: 0.77, L: 4.0, M: 2.4, N: 6.7,
    O: 7.5, P: 1.9, Q: 0.095, R: 6.0, S: 6.3, T: 9.1, U: 2.8,
    V: 0.98, W: 2.4, X: 0.15, Y: 2.0, Z: 0.074
  };

  function normalizeWeights(weights) {
    const out = {};
    for (let i = 0; i < 26; i++) {
      const ch = String.fromCharCode(65 + i);
      const value = weights && weights[ch];
      const w = Number(value);
      out[ch] = Number.isFinite(w) && w > 0 ? w : 0;
    }
    return out;
  }

  function pickWeighted(weights, rng) {
    const rand = rng || Math.random;
    const entries = Object.keys(weights).filter(k => weights[k] > 0);
    if (!entries.length) return null;
    const total = entries.reduce((s, k) => s + weights[k], 0);
    let r = rand() * total;
    for (const k of entries) {
      r -= weights[k];
      if (r <= 0) return k;
    }
    return entries[entries.length - 1];
  }

  /* ------------------------------------------------------------------ *
   * 导出
   * ------------------------------------------------------------------ */

  const api = {
    VERSION, MAX_BOARD, EPS,
    deepClone, nowIso, newId, clamp, fmtNum, formatDistance, formatDuration,
    safeFileName, normalizeWordText, isValidWordText, safeId,
    wrapDelta, stepMetrics, lineSegments, pathKey, pointKey, pathsEqual, coords,
    sameDirection, firstTurnIndex, pathIsStraight,
    compileExpr, evaluateExpression, validateExpression, expressionIsBoolean,
    normalizeCondition, defaultCondition, evalCondition, describeCondition,
    conditionIsPermissive, conditionWarnings, intervalMatches,
    wordCondition, categoryName, categoriesInOrder, groupWordsByCategory, answerCheck,
    emptyLetters, normalizeLetters, newPuzzle, normalizePuzzle,
    normalizeAnswer, emptyAnswer, totalRequired, puzzleStats,
    buildAdjacency, buildCellGrid, findPaths, validatePath, validateSolutions,
    checkEquivalence, allowedOffsets, scorePath, choosePath, collectOtherCells,
    findDemoPath, LETTER_FREQ, normalizeWeights, pickWeighted,
    EXPR_VARS, EXPR_FUNCS
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.WGCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
