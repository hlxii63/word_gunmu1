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
  const MAX_BOARD = 99;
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
      if (c === '*' && text[i + 1] === '*') { tokens.push({ t: 'op', v: '^', pos: i }); i += 2; continue; }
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
   * 取值集合：区间 / 整数集 / 离散点的并交运算
   *
   *   [a, b]  (a, b]  [a, b)  (a, b)      单边写成 [2, ) 或 (, 3]
   *   ℤ   ℝ   ∅                            整数集 / 全体实数 / 空集
   *   {1, 3, 5}   {1..99}                  离散取值；{a..b} 表示整数区间
   *   A ∪ B   A ∩ C   (A ∪ B) ∩ C          并、交与分组
   * ------------------------------------------------------------------ */

  const INT_EPS = 1e-7;
  const setCache = new Map();

  function setError(message, pos) {
    const err = new Error('集合有误：' + message + (pos === undefined ? '' : '（第 ' + (pos + 1) + ' 个字符）'));
    err.name = 'SetError';
    err.pos = pos;
    return err;
  }

  function tokenizeSet(src) {
    const text = String(src == null ? '' : src);
    const tokens = [];
    let i = 0;
    while (i < text.length) {
      const c = text[i];
      if (/\s/.test(c)) { i++; continue; }
      if (text.startsWith('..', i)) { tokens.push({ t: 'op', v: '..', pos: i }); i += 2; continue; }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(text[i + 1] || ''))) {
        const m = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(text.slice(i));
        let raw = m[0];
        if (raw.endsWith('.') && text[i + raw.length] === '.') raw = raw.slice(0, -1);
        tokens.push({ t: 'num', v: parseFloat(raw), pos: i });
        i += raw.length;
        continue;
      }
      if ('[](){},'.includes(c)) { tokens.push({ t: 'op', v: c, pos: i }); i += 1; continue; }
      if (c === '-' || c === '−') { tokens.push({ t: 'op', v: '-', pos: i }); i += 1; continue; }
      if (c === '∪' || c === '∨' || c === '|' || c === '+') { tokens.push({ t: 'uop', pos: i }); i += 1; continue; }
      if (c === '∩' || c === '∧' || c === '&') { tokens.push({ t: 'iop', pos: i }); i += 1; continue; }
      if (c === 'ℤ' || c === 'ℕ') { tokens.push({ t: 'idset', v: 'z', pos: i }); i += 1; continue; }
      if (c === 'ℝ') { tokens.push({ t: 'idset', v: 'r', pos: i }); i += 1; continue; }
      if (c === '∅') { tokens.push({ t: 'idset', v: 'e', pos: i }); i += 1; continue; }
      if (/[A-Za-z]/.test(c)) {
        const m = /^[A-Za-z]+/.exec(text.slice(i));
        const word = m[0];
        const pos = i;
        i += word.length;
        const low = word.toLowerCase();
        if (low === 'and') { tokens.push({ t: 'iop', pos }); continue; }
        if (low === 'or') { tokens.push({ t: 'uop', pos }); continue; }
        if (low === 'z' || low === 'int' || low === 'ints' || low === 'integer' || low === 'zint') {
          tokens.push({ t: 'idset', v: 'z', pos });
          continue;
        }
        if (low === 'r' || low === 'real' || low === 'reals') { tokens.push({ t: 'idset', v: 'r', pos }); continue; }
        throw setError('无法识别的写法「' + word + '」', pos);
      }
      if (text.startsWith('整数', i)) { tokens.push({ t: 'idset', v: 'z', pos: i }); i += 2; continue; }
      if (text.startsWith('实数', i)) { tokens.push({ t: 'idset', v: 'r', pos: i }); i += 2; continue; }
      if (text.startsWith('任意', i)) { tokens.push({ t: 'idset', v: 'r', pos: i }); i += 2; continue; }
      if (c === '或') { tokens.push({ t: 'uop', pos: i }); i += 1; continue; }
      if (c === '且') { tokens.push({ t: 'iop', pos: i }); i += 1; continue; }
      throw setError('无法识别的字符「' + c + '」', i);
    }
    tokens.push({ t: 'eof', pos: text.length });
    return tokens;
  }

  function parseSet(src) {
    const key = String(src == null ? '' : src).trim();
    if (!key) throw setError('集合为空，请写明确的取值范围', 0);
    if (setCache.has(key)) return setCache.get(key);
    const tokens = tokenizeSet(key);
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];
    const isOp = v => peek().t === 'op' && peek().v === v;

    function readNumber() {
      let sign = 1;
      if (isOp('-')) { next(); sign = -1; }
      const tk = peek();
      if (tk.t !== 'num') return null;
      next();
      return sign * tk.v;
    }

    function rangeComp(a, b, openA, openB) {
      if (a > b + EPS) return [];
      if (Math.abs(a - b) <= EPS) {
        return (openA || openB) ? [] : [{ t: 'p', vs: [a] }];
      }
      return [{ t: 'i', a, b, openA, openB }];
    }

    function parseInterval() {
      const open = next().v;
      const a = readNumber();
      if (!isOp(',')) throw setError('区间里用逗号分隔上下界，例如 [1, 2]', peek().pos);
      next();
      const b = readNumber();
      const tk = peek();
      if (!(tk.t === 'op' && (tk.v === ']' || tk.v === ')'))) throw setError('区间缺少右括号', tk.pos);
      next();
      return normalizeSet({
        comps: rangeComp(
          a === null ? -Infinity : a,
          b === null ? Infinity : b,
          open === '(',
          tk.v === ')'
        )
      });
    }

    function parseBraces() {
      next();
      const comps = [];
      if (isOp('}')) { next(); return normalizeSet({ comps }); }
      while (true) {
        const start = readNumber();
        if (start === null) throw setError('大括号里需要一个数字，例如 {1, 3, 5}', peek().pos);
        if (isOp('..')) {
          next();
          const end = readNumber();
          if (end === null) throw setError('「..」后面需要一个数字，例如 {1..9}', peek().pos);
          const lo = Math.ceil(Math.min(start, end) - EPS);
          const hi = Math.floor(Math.max(start, end) + EPS);
          if (lo <= hi) comps.push({ t: 'z', lo, hi });
        } else {
          comps.push({ t: 'p', vs: [start] });
        }
        if (isOp(',')) { next(); continue; }
        break;
      }
      if (!isOp('}')) throw setError('缺少右大括号「}」', peek().pos);
      next();
      return normalizeSet({ comps });
    }

    function parseAtom() {
      const tk = peek();
      if (tk.t === 'idset') {
        next();
        if (tk.v === 'e') return normalizeSet({ comps: [] });
        if (tk.v === 'z') return normalizeSet({ comps: [{ t: 'z', lo: -Infinity, hi: Infinity }] });
        return normalizeSet({ comps: [{ t: 'r' }] });
      }
      if (tk.t === 'op' && (tk.v === '[' || tk.v === '(')) {
        if (tk.v === '[') return parseInterval();
        const after = tokens[pos + 1];
        const groupAhead = after && (
          (after.t === 'op' && (after.v === '[' || after.v === '{' || after.v === '(')) ||
          after.t === 'idset'
        );
        if (groupAhead) {
          next();
          const node = parseUnion();
          if (!isOp(')')) throw setError('缺少右括号「)」', peek().pos);
          next();
          return node;
        }
        return parseInterval();
      }
      if (tk.t === 'op' && tk.v === '{') return parseBraces();
      throw setError('这里需要一个区间、整数集或大括号集合', tk.pos);
    }

    function parseIntersect() {
      let node = parseAtom();
      while (peek().t === 'iop') { next(); node = setIntersect(node, parseAtom()); }
      return node;
    }

    function parseUnion() {
      let node = parseIntersect();
      while (peek().t === 'uop') { next(); node = setUnion(node, parseIntersect()); }
      return node;
    }

    const result = parseUnion();
    if (peek().t !== 'eof') throw setError('集合末尾有多余内容', peek().pos);
    if (setCache.size > 240) setCache.clear();
    setCache.set(key, result);
    return result;
  }

  function normalizeSet(input) {
    const comps = (input && input.comps) || [];
    const intervals = [];
    const ints = [];
    const points = [];
    let all = false;
    comps.forEach(c => {
      if (!c) return;
      if (c.t === 'r') { all = true; return; }
      if (c.t === 'i') {
        if (!(c.a < c.b)) {
          if (Math.abs(c.a - c.b) <= EPS && !c.openA && !c.openB && Number.isFinite(c.a)) points.push(c.a);
          return;
        }
        intervals.push({ t: 'i', a: c.a, b: c.b, openA: !!c.openA, openB: !!c.openB });
        return;
      }
      if (c.t === 'z') {
        const lo = c.lo === -Infinity ? -Infinity : Math.round(c.lo);
        const hi = c.hi === Infinity ? Infinity : Math.round(c.hi);
        if (lo <= hi) ints.push({ t: 'z', lo, hi });
        return;
      }
      if (c.t === 'p') {
        (c.vs || []).forEach(v => { if (Number.isFinite(v)) points.push(v); });
      }
    });
    if (all) return { comps: [{ t: 'r' }] };

    intervals.sort((x, y) => (x.a - y.a) || (Number(x.openA) - Number(y.openA)));
    const merged = [];
    intervals.forEach(iv => {
      const last = merged[merged.length - 1];
      if (!last) { merged.push(iv); return; }
      const overlap = iv.a < last.b - EPS;
      const touch = Math.abs(iv.a - last.b) <= EPS;
      if (overlap || (touch && !(last.openB && iv.openA))) {
        if (iv.b > last.b + EPS) { last.b = iv.b; last.openB = iv.openB; }
        else if (Math.abs(iv.b - last.b) <= EPS) last.openB = last.openB && iv.openB;
        return;
      }
      merged.push(iv);
    });

    ints.sort((x, y) => x.lo - y.lo);
    const mergedInts = [];
    ints.forEach(z => {
      const last = mergedInts[mergedInts.length - 1];
      if (last && z.lo <= last.hi + 1) {
        if (z.hi > last.hi) last.hi = z.hi;
        return;
      }
      mergedInts.push({ t: 'z', lo: z.lo, hi: z.hi });
    });

    const uniq = [];
    points.sort((a, b) => a - b).forEach(v => {
      if (uniq.length && Math.abs(uniq[uniq.length - 1] - v) <= EPS) return;
      uniq.push(v);
    });
    const kept = uniq.filter(v =>
      !merged.some(iv => intervalHas(iv, v)) && !mergedInts.some(z => compContains(z, v))
    );
    const out = merged.concat(mergedInts);
    if (kept.length) out.push({ t: 'p', vs: kept });
    return { comps: out };
  }

  function intervalHas(iv, v) {
    if (iv.openA ? v <= iv.a + EPS : v < iv.a - EPS) return false;
    if (iv.openB ? v >= iv.b - EPS : v > iv.b + EPS) return false;
    return true;
  }

  function compContains(c, v) {
    if (c.t === 'r') return true;
    if (c.t === 'i') return intervalHas(c, v);
    if (c.t === 'z') {
      if (Math.abs(v - Math.round(v)) > INT_EPS) return false;
      const k = Math.round(v);
      return k >= c.lo && k <= c.hi;
    }
    if (c.t === 'p') return c.vs.some(p => Math.abs(p - v) <= EPS);
    return false;
  }

  function setContains(input, value) {
    const s = input && input.comps ? input : normalizeSet(input);
    const v = Number(value);
    if (!Number.isFinite(v)) return false;
    return s.comps.some(c => compContains(c, v));
  }

  function setIsEmpty(input) {
    return !input || !input.comps || input.comps.length === 0;
  }

  function setIsAll(input) {
    return !!(input && input.comps && input.comps.length === 1 && input.comps[0].t === 'r');
  }

  function setUnion(a, b) {
    return normalizeSet({
      comps: normalizeSet(a).comps.concat(normalizeSet(b).comps)
    });
  }

  function setIntersect(a, b) {
    const left = normalizeSet(a).comps;
    const right = normalizeSet(b).comps;
    const out = [];
    left.forEach(x => {
      right.forEach(y => {
        compIntersect(x, y).forEach(c => out.push(c));
      });
    });
    return normalizeSet({ comps: out });
  }

  function intCeil(a, open) {
    if (a === -Infinity) return -Infinity;
    if (a === Infinity) return Infinity;
    return open ? Math.floor(a + INT_EPS) + 1 : Math.ceil(a - INT_EPS);
  }

  function intFloor(b, open) {
    if (b === Infinity) return Infinity;
    if (b === -Infinity) return -Infinity;
    return open ? Math.ceil(b - INT_EPS) - 1 : Math.floor(b + INT_EPS);
  }

  function intsInInterval(iv, z) {
    const lo = Math.max(z.lo, intCeil(iv.a, iv.openA));
    const hi = Math.min(z.hi, intFloor(iv.b, iv.openB));
    return lo <= hi ? [{ t: 'z', lo, hi }] : [];
  }

  function compIntersect(x, y) {
    if (x.t === 'r') return [y];
    if (y.t === 'r') return [x];
    if (x.t === 'i' && y.t === 'i') {
      let a = x.a;
      let openA = x.openA;
      if (y.a > x.a + EPS) { a = y.a; openA = y.openA; }
      else if (Math.abs(y.a - x.a) <= EPS) openA = x.openA || y.openA;
      let b = x.b;
      let openB = x.openB;
      if (y.b < x.b - EPS) { b = y.b; openB = y.openB; }
      else if (Math.abs(y.b - x.b) <= EPS) openB = x.openB || y.openB;
      return rangeCompLocal(a, b, openA, openB);
    }
    if (x.t === 'z' && y.t === 'z') {
      const lo = Math.max(x.lo, y.lo);
      const hi = Math.min(x.hi, y.hi);
      return lo <= hi ? [{ t: 'z', lo, hi }] : [];
    }
    if (x.t === 'i' && y.t === 'z') return intsInInterval(x, y);
    if (x.t === 'z' && y.t === 'i') return intsInInterval(y, x);
    if (x.t === 'p' && y.t === 'p') {
      const vs = x.vs.filter(v => y.vs.some(w => Math.abs(v - w) <= EPS));
      return vs.length ? [{ t: 'p', vs }] : [];
    }
    if (x.t === 'p') return x.vs.filter(v => compContains(y, v)).map(v => ({ t: 'p', vs: [v] }));
    if (y.t === 'p') return y.vs.filter(v => compContains(x, v)).map(v => ({ t: 'p', vs: [v] }));
    return [];
  }

  function rangeCompLocal(a, b, openA, openB) {
    if (a > b + EPS) return [];
    if (Math.abs(a - b) <= EPS) return (openA || openB) ? [] : [{ t: 'p', vs: [a] }];
    return [{ t: 'i', a, b, openA, openB }];
  }

  function fmtSetNum(v) {
    if (v === Infinity) return '∞';
    if (v === -Infinity) return '-∞';
    if (Math.abs(v - Math.round(v)) <= 1e-9) return String(Math.round(v));
    return String(Number(v.toFixed(4)));
  }

  function formatComp(c) {
    if (c.t === 'r') return 'ℝ';
    if (c.t === 'i') {
      if (c.a === -Infinity && c.b === Infinity) return 'ℝ';
      return (c.openA ? '(' : '[') +
        (c.a === -Infinity ? '' : fmtSetNum(c.a)) + ', ' +
        (c.b === Infinity ? '' : fmtSetNum(c.b)) + (c.openB ? ')' : ']');
    }
    if (c.t === 'z') {
      if (c.lo === -Infinity && c.hi === Infinity) return 'ℤ';
      if (c.lo === -Infinity) return 'ℤ ≤ ' + fmtSetNum(c.hi);
      if (c.hi === Infinity) return 'ℤ ≥ ' + fmtSetNum(c.lo);
      if (c.hi - c.lo <= 8) {
        const list = [];
        for (let k = c.lo; k <= c.hi; k++) list.push(k);
        return '{' + list.join(', ') + '}';
      }
      return 'ℤ ∩ [' + fmtSetNum(c.lo) + ', ' + fmtSetNum(c.hi) + ']';
    }
    if (c.t === 'p') return '{' + c.vs.map(fmtSetNum).join(', ') + '}';
    return '∅';
  }

  function formatSet(input) {
    const s = normalizeSet(input);
    if (setIsEmpty(s)) return '∅';
    return s.comps.map(formatComp).join(' ∪ ');
  }

  /* ------------------------------------------------------------------ *
   * 判定条件：表达式 ∈ 取值集合
   *   condition = { expr: 'n', set: '[1, 1]' }
   * expr 是由 n / n2 / dx / dy 等变量组成的数值表达式；
   * set 是区间、整数集与离散点的并 / 交组合。
   * 旧版（basis + intervals + extras）在读取时转换成集合，附加公式继续生效。
   * ------------------------------------------------------------------ */

  function defaultCondition() {
    return normalizeCondition({ expr: 'n', set: '[1, 1]' });
  }

  function legacySetText(c) {
    const items = Array.isArray(c.intervals) ? c.intervals : [];
    const parts = [];
    items.forEach(iv => {
      if (!iv || typeof iv !== 'object') return;
      if (iv.kind === 'integer') { parts.push('ℤ'); return; }
      let a = numOrNull(iv.a);
      let b = numOrNull(iv.b);
      if (a !== null && b !== null && a > b) { const t = a; a = b; b = t; }
      if (a === null && b === null) { parts.push('ℝ'); return; }
      parts.push(
        (iv.openA ? '(' : '[') +
        (a === null ? '' : fmtSetNum(a)) + ', ' +
        (b === null ? '' : fmtSetNum(b)) + (iv.openB ? ')' : ']')
      );
    });
    if (!parts.length) return 'ℝ';
    return parts.join(c.intervalOp === 'or' ? ' ∪ ' : ' ∩ ');
  }

  function normalizeCondition(input) {
    if (input && input[NORM]) return input;
    const c = input && typeof input === 'object' ? input : {};
    const legacy = Array.isArray(c.intervals) || c.basis === 'n' || c.basis === 'n2';
    let expr;
    let setText;
    let hasBase = true;
    if (legacy) {
      expr = c.basis === 'n2' ? 'n2' : 'n';
      setText = legacySetText(c);
      hasBase = Array.isArray(c.intervals) && c.intervals.length > 0;
    } else {
      expr = String(c.expr == null ? '' : c.expr).trim();
      if (c.set && typeof c.set === 'object' && Array.isArray(c.set.comps)) {
        setText = formatSet(c.set);
      } else {
        setText = String(c.set == null ? '' : c.set).trim();
      }
      if (!expr) expr = 'n';
      if (!setText) setText = 'ℝ';
      if (c.hasBase === false) hasBase = false;
    }
    const extras = Array.isArray(c.extras)
      ? c.extras.map(s => String(s == null ? '' : s).trim()).filter(Boolean)
      : [];
    let set = { comps: [] };
    let setErrorText = '';
    try {
      set = parseSet(setText);
    } catch (err) {
      setErrorText = err.message;
    }
    let exprErrorText = '';
    try {
      compileExpr(expr);
    } catch (err) {
      exprErrorText = err.message;
    }
    const out = {
      expr,
      setText,
      set,
      setError: setErrorText,
      exprError: exprErrorText,
      extras,
      extraOp: c.extraOp === 'or' ? 'or' : 'and',
      combine: c.combine === 'or' ? 'or' : 'and',
      legacy,
      hasBase
    };
    Object.defineProperty(out, NORM, { value: true, enumerable: false });
    Object.defineProperty(out, 'toJSON', {
      value: function () {
        const json = { expr: out.expr, set: out.setError ? out.setText : formatSet(out.set) };
        if (out.extras.length) {
          json.extras = out.extras.slice();
          json.extraOp = out.extraOp;
          json.combine = out.combine;
        }
        if (!out.hasBase) json.hasBase = false;
        return json;
      },
      enumerable: false
    });
    return out;
  }

  function exprVarsFromMetrics(m) {
    return {
      dx: m.dx, dy: m.dy, adx: m.adx, ady: m.ady,
      n: m.n, n2: m.n2,
      x1: m.x1, y1: m.y1, x2: m.x2, y2: m.y2,
      w: m.W, h: m.H
    };
  }

  const SUP_DIGITS = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

  function exprLabel(expr) {
    const e = String(expr == null ? 'n' : expr).trim() || 'n';
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(e)) return e;
    // 简单幂写成上标，n ^ 2 / n ** 2 都显示成 n²。
    const power = /^([A-Za-z_][A-Za-z0-9_]*)\s*(?:\^|\*\*)\s*(\d+)$/.exec(e);
    if (power) return power[1] + power[2].split('').map(d => SUP_DIGITS[d] || d).join('');
    return '（' + e + '）';
  }

  // 对整数多项式直接计算余数。n 的偶次幂从精确的距离平方开始，避免先开方再乘方。
  // 限制中间值和指数大小，其他表达式仍由通用求值器处理。
  function exactInteger(node, vars) {
    if (node.type === 'num' || node.type === 'var') {
      const v = node.type === 'num' ? node.value : vars[node.name];
      return Number.isSafeInteger(v) ? BigInt(v) : null;
    }
    if (node.type === 'unary' && node.op !== '!') {
      const v = exactInteger(node.arg, vars);
      return v !== null && node.op === '-' ? -v : v;
    }
    if (node.type !== 'binary') return null;
    let b = exactInteger(node.right, vars);
    if (b === null) return null;
    let a;
    if (node.op === '^' && node.left.type === 'var' && node.left.name === 'n' &&
        b % 2n === 0n && Number.isSafeInteger(vars.n2)) {
      a = BigInt(vars.n2);
      b /= 2n;
    } else a = exactInteger(node.left, vars);
    if (a === null) return null;
    switch (node.op) {
      case '+': return a + b;
      case '-': return a - b;
      case '*': return a.toString(2).length + b.toString(2).length <= 4096 ? a * b : null;
      case '/': return b && a % b === 0n ? a / b : null;
      case '%': return b ? a % b : null;
      case '^': return b >= 0n && b <= 4096n && a.toString(2).length * Number(b) <= 4096 ? a ** b : null;
      default: return null;
    }
  }

  function expressionInSet(expr, set, vars) {
    const ast = compileExpr(expr);
    if (set.comps.some(c => c.t === 'z') && ast.type === 'binary') {
      const quotient = ast.op === '/';
      const a = exactInteger(quotient ? ast.left : ast, vars);
      const b = quotient ? exactInteger(ast.right, vars) : 1n;
      if (a !== null && b !== null) {
        if (!b) return false;
        return set.comps.some(c => c.t === 'z'
          ? a % b === 0n && a / b >= c.lo && a / b <= c.hi
          : compContains(c, Number(a) / Number(b)));
      }
    }
    const value = evalAst(ast, vars);
    return typeof value === 'number' && setContains(set, value);
  }

  function evalCondition(input, metrics) {
    const cond = normalizeCondition(input);
    const vars = exprVarsFromMetrics(metrics);
    let base = null;
    if (cond.hasBase) {
      if (cond.exprError || cond.setError) base = false;
      else base = expressionInSet(cond.expr, cond.set, vars);
    }
    let extraResult = null;
    if (cond.extras.length) {
      const results = cond.extras.map(src => {
        try { return truthy(evaluateExpression(src, vars)); } catch (_) { return false; }
      });
      extraResult = cond.extraOp === 'or' ? results.some(Boolean) : results.every(Boolean);
    }
    if (base === null && extraResult === null) return true;
    if (base === null) return extraResult;
    if (extraResult === null) return base;
    return cond.combine === 'or' ? (base || extraResult) : (base && extraResult);
  }

  function describeCondition(input) {
    const cond = normalizeCondition(input);
    let base;
    if (cond.exprError) {
      base = '条件无效';
    } else if (cond.setError) {
      base = '条件无效（' + cond.setError.replace(/^集合有误：/, '') + '）';
    } else if (setIsEmpty(cond.set)) {
      base = exprLabel(cond.expr) + ' ∈ ∅';
    } else if (setIsAll(cond.set)) {
      base = '任意距离';
    } else {
      const comps = cond.set.comps;
      if (comps.length === 1 && comps[0].t === 'p' && comps[0].vs.length === 1) {
        base = exprLabel(cond.expr) + ' = ' + fmtSetNum(comps[0].vs[0]);
      } else {
        base = exprLabel(cond.expr) + ' ∈ ' + formatSet(cond.set);
      }
    }
    if (!cond.extras.length) {
      return (cond.legacy && !cond.hasBase) ? '任意距离' : base;
    }
    const extra = cond.extras.map(e => '(' + e + ')').join(cond.extraOp === 'or' ? ' 或 ' : ' 且 ');
    if (!cond.hasBase) return extra;
    return base + (cond.combine === 'or' ? ' 或 ' : ' 且 ') + extra;
  }

  function conditionIsPermissive(input) {
    const cond = normalizeCondition(input);
    if (cond.extras.length) return false;
    if (cond.exprError || cond.setError) return false;
    return setIsAll(cond.set) || !cond.hasBase;
  }

  function conditionWarnings(input) {
    const cond = normalizeCondition(input);
    const warnings = [];
    if (cond.exprError) {
      warnings.push(cond.exprError);
    } else {
      const vars = {};
      EXPR_VARS.forEach(k => { vars[k] = 1; });
      try {
        const v = evaluateExpression(cond.expr, vars);
        if (typeof v !== 'number') warnings.push('取值表达式必须是一个数值，不能是比较或逻辑式。');
        else if (!Number.isFinite(v)) warnings.push('取值表达式在这些变量下算不出有限数值，请检查除零等情况。');
      } catch (err) {
        warnings.push(err.message);
      }
    }
    if (cond.setError) {
      warnings.push(cond.setError);
    } else if (setIsEmpty(cond.set)) {
      warnings.push('这个集合没有任何取值，会没有任何合法位移。');
    } else if (setIsAll(cond.set)) {
      warnings.push('集合是全体实数，等同于不限距离。');
    }
    cond.set.comps.forEach(c => {
      if (c.t === 'i' && (c.a === -Infinity || c.b === Infinity)) {
        warnings.push('区间有一端没有边界，接近不限距离。');
      }
      if (c.t === 'z') {
        warnings.push('整数集只接受恰好为整数的取值，例如 √5 不算整数。');
      }
    });
    cond.extras.forEach(src => {
      const res = validateExpression(src);
      if (!res.ok) warnings.push(res.error);
      else if (!expressionIsBoolean(src)) warnings.push('附加公式「' + src + '」不是布尔比较式，可能不会按预期筛选。');
    });
    return warnings;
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

  /**
   * 取某个单词自己的「能否穿越边界」设置。旧数据把关卡级 wrap 迁移到每个单词。
   */
  function wordWrap(puzzle, wordOrId) {
    const word = typeof wordOrId === 'string'
      ? ((puzzle && puzzle.words) || []).find(w => w.id === wordOrId)
      : wordOrId;
    if (word && typeof word.wrap === 'boolean') return word.wrap;
    return !!(puzzle && puzzle.wrap);
  }

  function puzzleHasWrap(puzzle) {
    return ((puzzle && puzzle.words) || []).some(word => wordWrap(puzzle, word));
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
    if (wordId && checks[wordId] !== undefined && checks[wordId] !== '') return checks[wordId];
    return answer.check || '';
  }

  function normalizeCheck(input) {
    if (input == null || input === '') return null;
    if (typeof input === 'object') {
      const expr = String(input.expr == null ? 'n' : input.expr).trim() || 'n';
      const setText = String(input.set == null ? '' : input.set).trim() || 'ℝ';
      let set = { comps: [] };
      let error = '';
      try {
        set = parseSet(setText);
      } catch (err) {
        error = err.message;
      }
      return { kind: 'set', expr, setText, set, error };
    }
    const text = String(input).trim();
    return text ? { kind: 'bool', text } : null;
  }

  function checkText(value) {
    const spec = normalizeCheck(value);
    if (!spec) return '';
    if (spec.kind === 'bool') return spec.text;
    return describeCondition({ expr: spec.expr, set: spec.setText });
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

  // 同一个词的不同合法路径按提交顺序占用小题，编号不对应作者标答的排列。
  function questionName(word, index) {
    return word.repeat > 1 ? word.text + '-' + (index + 1) : word.text;
  }

  function solveEntries(level, stats, word) {
    const list = stats.solves?.[word.id];
    if (Array.isArray(list)) return list.filter(s => s.id && s.id !== level.authorId).slice(0, word.repeat || 1);
    const old = stats.firstSolves?.[word.id];
    if (old?.id) return old.id === level.authorId ? [] : [old];
    return Number(stats.wordFound?.[word.id]) > 0 ? [{id: 'legacy', displayName: '历史匿名'}] : [];
  }

  function recordFirstSolve(level, stats, wordId, player, path) {
    const word = level.puzzle.words.find(w => w.id === wordId);
    if (!word || player.id === level.authorId) return false;
    const list = solveEntries(level, stats, word);
    if (list.length >= (word.repeat || 1) || list.some(s => !path || (s.path && pathKey(s.path) === pathKey(path)))) return false;
    stats.solves ||= {};
    stats.sequence = (stats.sequence || 0) + 1;
    stats.solves[wordId] = [...list, {
      id: player.id, displayName: player.displayName || player.username, at: nowIso(), path, seq: stats.sequence
    }];
    return true;
  }

  function communityStats(level, stats = {}) {
    const players = Math.max(0, Number(stats.players) || 0);
    const counts = new Map();
    const start = Date.parse(level.publishedAt || level.createdAt);
    const now = Date.now();
    const lifetime = end => Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, Math.floor((end - start) / 1000)) : null;
    const percent = (n, total) => !total ? 0 : n === total ? 100 : Math.min(99, Math.round(n * 100 / total));
    const words = level.puzzle.words.flatMap(word => {
      const entries = solveEntries(level, stats, word);
      return Array.from({length: word.repeat || 1}, (_, index) => {
        const entry = entries[index];
        const solver = entry ? {id: entry.id, displayName: entry.displayName, at: entry.at || null} : null;
        if (solver) {
          if (!counts.has(solver.id)) counts.set(solver.id, {id: solver.id, displayName: solver.displayName, count: 0});
          counts.get(solver.id).count++;
        }
        return {id: word.repeat > 1 ? word.id + ':' + (index + 1) : word.id, wordId: word.id, index,
          text: questionName(word, index), repeat: 1, category: categoryName(word), solver,
          path: entry?.path || null, example: !!entry?.example, order: null, sequence: entry?.seq || 0,
          survivalSeconds: lifetime(solver ? Date.parse(solver.at) : now), found: solver ? 1 : 0, rate: solver ? 100 : 0};
      });
    });
    const solved = words.filter(w => w.solver);
    const timed = solved.filter(w => Number.isFinite(Date.parse(w.solver.at)))
      .sort((a,b) => Date.parse(a.solver.at) - Date.parse(b.solver.at) || a.sequence - b.sequence);
    timed.forEach((w,i) => { w.order = i + 1; });
    const categories = categoriesInOrder(level.puzzle).map(name => {
      const list = words.filter(w => w.category === name);
      const found = list.filter(w => w.solver).length;
      return {name, words: list.length, slots: list.length, found, rate: percent(found, list.length)};
    });
    const required = words.length;
    const totalFound = solved.length;
    const completed = required && totalFound === required ? 1 : 0;
    const last = timed.at(-1);
    // 缺少时间的历史解可能晚于有时间的旧记录，但一定早于本版新增的首解。
    const finishedAt = timed.length === required || last?.sequence ? last?.solver.at : stats.firstCompletedAt;
    const first = completed ? finishedAt || null : null;
    return {
      players, completed, required, totalFound, words, categories,
      contributors: [...counts.values()].sort((a,b) => b.count - a.count),
      completionRate: completed * 100, progressRate: percent(totalFound, required),
      firstCompletedAt: first, lastCompletedAt: first,
      survivalSeconds: lifetime(completed ? Date.parse(first) : now)
    };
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
    // 旧版本只有一个「整关能否穿越边界」的开关；读入时迁移到每个单词。
    const legacyWrap = !!input.wrap || !!(input.condition && input.condition.wrap);
    const puzzle = {
      format: 'word-gunmu',
      version: VERSION,
      id: safeId(input.id, 'lvl'),
      name: String(input.name == null ? '未命名关卡' : input.name).slice(0, 40) || '未命名关卡',
      difficulty: clamp(Number(input.difficulty) || 1, 1, 10),
      width: W,
      height: H,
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
        // 能否穿越边界是每个单词自己的设置；旧数据沿用整关开关的值。
        wrap: w.wrap === undefined || w.wrap === null ? legacyWrap : !!w.wrap,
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
      const raw = rawChecks[wordId];
      if (raw && typeof raw === 'object') {
        const expr = String(raw.expr == null ? 'n' : raw.expr).trim().slice(0, 200) || 'n';
        const setText = String(raw.set == null ? '' : raw.set).trim().slice(0, 200) || 'ℝ';
        checks[wordId] = { expr, set: setText };
      } else {
        const text = String(raw == null ? '' : raw).trim().slice(0, 200);
        if (text) checks[wordId] = text;
      }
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
    // 99×99 下全连接有近一亿条边。仅计算实际访问的起点，限制缓存的边数。
    const adjacency = new Array(N);
    const positional = /\b[xy][12]\b/i.test([cond.expr, ...cond.extras].join(' '));
    const offsets = !positional && N > 576 ? allowedOffsets({width: W, height: H, wrap}, cond) : null;
    let budget = 30000;
    function row(from) {
      const src = { x: from % W, y: Math.floor(from / W) };
      const edges = [];
      if (offsets) {
        for (const {dx, dy} of offsets) {
          let x = src.x + dx, y = src.y + dy;
          if (wrap) { x = (x + W) % W; y = (y + H) % H; }
          if (x < 0 || x >= W || y < 0 || y >= H) continue;
          edges.push({to: y * W + x, m: stepMetrics(src, {x, y}, W, H, wrap)});
        }
      } else {
        for (let to = 0; to < N; to++) {
          if (to === from) continue;
          const m = stepMetrics(src, {x: to % W, y: Math.floor(to / W)}, W, H, wrap);
          if (evalCondition(cond, m)) edges.push({to, m});
        }
      }
      if (edges.length <= budget) {
        budget -= edges.length;
        Object.defineProperty(adjacency, from, {value: edges});
      }
      return edges;
    }
    for (let i = 0; i < N; i++) {
      Object.defineProperty(adjacency, i, {configurable: true, enumerable: true, get: () => row(i)});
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
        timeUp();
        if (stop) break;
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
          condition: wordCondition(puzzle, word), wrap: wordWrap(puzzle, word),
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
   * 开发端“等价关系”校验：把作者写的等价条件与判定条件在所有可达位移上逐一比较。
   */
  // 每个位移只访问一次。环面偶数边长的半程取正方向。
  function* boardOffsets({ width: W, height: H, wrap }) {
    const xMax = wrap ? Math.floor(W / 2) : W - 1;
    const yMax = wrap ? Math.floor(H / 2) : H - 1;
    for (let dy = wrap ? yMax - H + 1 : -yMax; dy <= yMax; dy++) {
      for (let dx = wrap ? xMax - W + 1 : -xMax; dx <= xMax; dx++) {
        if (!dx && !dy) continue;
        const x = wrap ? 0 : Math.max(0, -dx);
        const y = wrap ? 0 : Math.max(0, -dy);
        yield stepMetrics({x, y}, {x: (x + dx + W) % W, y: (y + dy + H) % H}, W, H, wrap);
      }
    }
  }

  function checkEquivalence(puzzle, checkValue, condition) {
    const spec = normalizeCheck(checkValue);
    if (!spec) return { ok: false, error: '未填写等价条件。' };
    if (spec.kind === 'set') {
      if (spec.error) return { ok: false, error: spec.error };
      try {
        compileExpr(spec.expr);
      } catch (err) {
        return { ok: false, error: err.message };
      }
    } else {
      try {
        compileExpr(spec.text);
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }
    const cond = normalizeCondition(condition || puzzle.condition);
    const mismatches = [];
    let total = 0;
    for (const m of boardOffsets(puzzle)) {
      total++;
      const actual = !!evalCondition(cond, m);
      let expected = false;
      let error = null;
      try {
        const vars = exprVarsFromMetrics(m);
        expected = spec.kind === 'set' ? expressionInSet(spec.expr, spec.set, vars)
          : truthy(evaluateExpression(spec.text, vars));
      } catch (err) { error = err.message; }
      if (error || actual !== expected) {
        mismatches.push({ dx: m.dx, dy: m.dy, n: m.n, n2: m.n2, condition: actual, check: expected, error });
        if (mismatches.length >= 200) break;
      }
    }
    return {
      ok: mismatches.length === 0,
      total,
      mismatches,
      message: mismatches.length === 0
        ? '等价条件与判定条件在 ' + total + ' 种位移上完全等价。'
        : '发现 ' + mismatches.length + (mismatches.length >= 200 ? '（已达上限）' : '') + ' 种位移不一致。'
    };
  }

  /**
   * 列出当前棋盘上所有可能的不同位移（含穿越后的等价位移）。
   */
  function allowedOffsets(puzzle, condition) {
    const cond = normalizeCondition(condition || puzzle.condition);
    const offsets = [];
    for (const m of boardOffsets(puzzle)) {
      if (evalCondition(cond, m)) offsets.push({ dx: m.dx, dy: m.dy, n: m.n, n2: m.n2 });
    }
    return offsets.sort((a, b) => {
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
        condition: wordCondition(puzzle, word), wrap: wordWrap(puzzle, word),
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
    VERSION, MAX_BOARD, EPS, communityStats, recordFirstSolve, solveEntries, questionName,
    deepClone, nowIso, newId, clamp, fmtNum, formatDistance, formatDuration,
    safeFileName, normalizeWordText, isValidWordText, safeId,
    wrapDelta, stepMetrics, lineSegments, pathKey, pointKey, pathsEqual, coords,
    sameDirection, firstTurnIndex, pathIsStraight,
    compileExpr, evaluateExpression, validateExpression, expressionIsBoolean,
    normalizeCondition, defaultCondition, evalCondition, describeCondition,
    conditionIsPermissive, conditionWarnings, parseSet, formatSet, setContains,
    normalizeSet, setUnion, setIntersect, setIsEmpty, setIsAll, fmtSetNum,
    normalizeCheck, checkText,
    wordCondition, wordWrap, puzzleHasWrap, categoryName, categoriesInOrder, groupWordsByCategory, answerCheck,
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
