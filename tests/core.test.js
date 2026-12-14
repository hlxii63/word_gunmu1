/*
 * 字格核心逻辑测试
 * 运行：node tests/core.test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../js/core.js');

function test(name, fn) {
  try {
    fn();
    console.log('  ✓ ' + name);
  } catch (err) {
    console.error('  ✗ ' + name);
    throw err;
  }
}

console.log('word-gunmu core');

test('两点距离与穿越取最短位移', () => {
  const m = C.stepMetrics({ x: 5, y: 1 }, { x: 1, y: 1 }, 6, 6, true);
  assert.strictEqual(m.dx, 2);
  assert.strictEqual(m.dy, 0);
  assert.strictEqual(m.n2, 4);
  assert.strictEqual(m.wrapped, true);
});

test('公式运算与优先级', () => {
  const vars = C.stepMetrics({ x: 0, y: 0 }, { x: 1, y: 2 }, 6, 6, false);
  assert.strictEqual(C.evaluateExpression('dx^2 + dy^2 == 5', vars), true);
  assert.strictEqual(C.evaluateExpression('-2^2 == -4', vars), true);
  assert.strictEqual(C.evaluateExpression('2^3^2 == 512', vars), true);
  assert.strictEqual(C.evaluateExpression('dx=1 && dy=2', vars), true);
  assert.strictEqual(C.evaluateExpression('1 < dx < 3', vars), false);
  assert.throws(() => C.compileExpr('foo + 1'));
});

test('距离区间、并集/交集、整数距离', () => {
  const cond = C.normalizeCondition({
    basis: 'n',
    intervals: [
      { kind: 'interval', a: 1, b: 2, openA: false, openB: false },
      { kind: 'integer' }
    ],
    intervalOp: 'or'
  });
  assert.strictEqual(C.evalCondition(cond, { n: 1.5, n2: 2.25 }), true);
  assert.strictEqual(C.evalCondition(cond, { n: 2.5, n2: 6.25 }), false);
  assert.strictEqual(C.evalCondition(cond, { n: 3, n2: 9 }), true);
});

test('直线判定：允许共线不同步长，拒绝折返与转弯', () => {
  assert.strictEqual(C.pathIsStraight([[0, 0], [0, 1], [0, 3]], 4, 4, false), true);
  assert.strictEqual(C.pathIsStraight([[0, 0], [0, 1], [1, 1]], 4, 4, false), false);
  assert.strictEqual(C.pathIsStraight([[0, 1], [0, 2], [0, 0]], 4, 4, false), false);
});

test('求解器只返回直线解，并能识别无解', () => {
  const cond = C.normalizeCondition({ basis: 'n', intervals: [{ a: 1, b: 1 }] });
  const straight = new Array(9).fill('');
  straight[0] = 'A'; straight[3] = 'B'; straight[6] = 'C';
  let res = C.findPaths({ letters: straight, W: 3, H: 3, condition: cond, wrap: false, word: 'ABC', timeMs: 500 });
  assert.strictEqual(res.paths.length, 1);

  const bent = new Array(9).fill('');
  bent[0] = 'A'; bent[3] = 'B'; bent[4] = 'C';
  res = C.findPaths({ letters: bent, W: 3, H: 3, condition: cond, wrap: false, word: 'ABC', timeMs: 500 });
  assert.strictEqual(res.paths.length, 0);

  const invalid = C.validatePath({
    letters: bent, W: 3, H: 3, condition: cond, wrap: false,
    word: 'ABC', path: [[0, 0], [0, 1], [1, 1]]
  });
  assert.strictEqual(invalid.ok, false);
  assert.ok(invalid.errors.some(e => e.kind === 'straight'));
});

test('示例题与答案分离且都满足直线规则', () => {
  const puzzle = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/demo-neighbor.puzzle.json'), 'utf8'));
  const answer = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/demo-neighbor.answer.json'), 'utf8'));
  assert.ok(!('solutions' in puzzle));
  assert.ok(!('validation' in puzzle));
  assert.ok(answer.checks && answer.checks.w1);
  const p = C.normalizePuzzle(puzzle);
  const a = C.normalizeAnswer(answer, p.id);
  const check = C.validateSolutions(p, a);
  p.words.forEach(w => {
    assert.ok(check.valid[w.id].length >= w.repeat, w.text + ' 应有足够标答');
    assert.strictEqual(check.invalid[w.id].length, 0, w.text + ' 不能有失效标答');
    assert.strictEqual(C.checkEquivalence(p, C.answerCheck(a, w.id), w.condition).ok, true);
  });
});

test('穿越示例的每条标答都共线', () => {
  const p = C.normalizePuzzle(JSON.parse(fs.readFileSync(path.join(__dirname, '../data/demo-wrap.puzzle.json'), 'utf8')));
  const a = C.normalizeAnswer(JSON.parse(fs.readFileSync(path.join(__dirname, '../data/demo-wrap.answer.json'), 'utf8')), p.id);
  p.words.forEach(w => {
    a.solutions[w.id].forEach(path => {
      const v = C.validatePath({
        letters: p.letters, W: p.width, H: p.height,
        condition: C.wordCondition(p, w), wrap: C.wordWrap(p, w), word: w.text, path
      });
      assert.strictEqual(v.ok, true, w.text + ' ' + C.pathKey(path));
    });
  });
});

test('每个单词可以有自己的距离条件', () => {
  const base = {
    width: 4, height: 4, wrap: false,
    condition: { basis: 'n', intervals: [{ a: 1, b: 1 }] },
    letters: ['A','B','C','D','E','F','G','H','I','J','K','L','M','N','O','P'],
    words: [
      { id: 'w1', text: 'ABC', category: '甲', repeat: 1 },
      { id: 'w2', text: 'CDE', category: '乙', repeat: 1 }
    ]
  };
  const p = C.normalizePuzzle(base);
  p.words[1].condition = C.normalizeCondition({ basis: 'n', intervals: [{ a: 2, b: 2 }] });
  assert.strictEqual(C.describeCondition(C.wordCondition(p, 'w1')), 'n = 1');
  assert.strictEqual(C.describeCondition(C.wordCondition(p, 'w2')), 'n = 2');
  assert.strictEqual(C.pathIsStraight([[0,0],[0,2],[0,3]], 4, 4, false), true);
});

test('分类顺序、分组和旧数据回退', () => {
  const p = C.normalizePuzzle({
    width: 3, height: 3,
    condition: { basis: 'n', intervals: [{ a: 1, b: 1 }] },
    words: [
      { id: 'a', text: 'AB', category: '动物' },
      { id: 'b', text: 'CD', category: '自然' },
      { id: 'c', text: 'EF', category: '动物' }
    ],
    categories: ['自然', '动物']
  });
  assert.deepStrictEqual(p.categories, ['自然', '动物']);
  const groups = C.groupWordsByCategory(p);
  assert.deepStrictEqual(groups.map(g => g.name), ['自然', '动物']);
  assert.deepStrictEqual(groups[1].words.map(w => w.text), ['AB', 'EF']);
  assert.strictEqual(C.describeCondition(C.wordCondition(p, 'a')), 'n = 1');
});

test('旧版答案的单一 check 仍可回退读取', () => {
  const a = C.normalizeAnswer({ puzzleId: 'x', solutions: {}, check: 'dx*dx + dy*dy == 1' });
  assert.strictEqual(C.answerCheck(a, 'any'), 'dx*dx + dy*dy == 1');
  a.checks.w1 = 'dx*dx + dy*dy == 4';
  assert.strictEqual(C.answerCheck(a, 'w1'), 'dx*dx + dy*dy == 4');
});


test('集合语法：区间、整数集、离散点与并交', () => {
  assert.strictEqual(C.formatSet(C.parseSet('([1, 2] ∪ {5}) ∩ ℤ')), '{1, 2} ∪ {5}');
  assert.strictEqual(C.setContains(C.parseSet('[1, 2) ∪ (2, 4]'), 2), false);
  assert.strictEqual(C.setContains(C.parseSet('[1, 2) ∪ (2, 4]'), 3), true);
  assert.strictEqual(C.setContains(C.parseSet('{1..3}'), 3), true);
  assert.strictEqual(C.setContains(C.parseSet('{1..3}'), 4), false);
  assert.strictEqual(C.setContains(C.parseSet('{1, 3, 5}'), 3), true);
  assert.strictEqual(C.setContains(C.parseSet('ℝ'), 3.3), true);
  assert.strictEqual(C.setContains(C.parseSet('∅'), 1), false);
  assert.strictEqual(C.setContains(C.parseSet('[2, )'), 100), true);
  assert.strictEqual(C.formatSet(C.setUnion(C.parseSet('[1, 2]'), C.parseSet('[3, 4]'))), '[1, 2] ∪ [3, 4]');
  assert.strictEqual(C.formatSet(C.setIntersect(C.parseSet('[1, 3]'), C.parseSet('[2, 4]'))), '[2, 3]');
  assert.strictEqual(C.formatSet(C.setUnion(C.parseSet('[1, 2]'), C.parseSet('[2, 3]'))), '[1, 3]');
  assert.strictEqual(C.formatSet(C.setUnion(C.parseSet('[0, 1)'), C.parseSet('(1, 2]'))), '[0, 1) ∪ (1, 2]');
  assert.throws(() => C.parseSet('[1 2]'), /集合有误/);
});

test('条件写成表达式 ∈ 集合', () => {
  const m = (dx, dy) => C.stepMetrics({ x: 0, y: 0 }, { x: dx, y: dy }, 12, 12, false);
  const even = C.normalizeCondition({ expr: '2 * n', set: '{2, 4, 6}' });
  assert.strictEqual(C.evalCondition(even, m(1, 0)), true);
  assert.strictEqual(C.evalCondition(even, m(2, 0)), true);
  assert.strictEqual(C.evalCondition(even, m(1, 1)), false);
  const vertical = C.normalizeCondition({ expr: 'dx', set: '{0}' });
  assert.strictEqual(C.evalCondition(vertical, m(0, 3)), true);
  assert.strictEqual(C.evalCondition(vertical, m(1, 0)), false);
  const ints = C.normalizeCondition({ expr: 'n', set: 'ℤ ∩ [2, 4]' });
  assert.strictEqual(C.evalCondition(ints, m(2, 0)), true);
  assert.strictEqual(C.evalCondition(ints, m(3, 0)), true);
  assert.strictEqual(C.evalCondition(ints, m(1, 2)), false);
  const anyDistance = C.normalizeCondition({ expr: 'n', set: 'ℝ' });
  assert.strictEqual(C.conditionIsPermissive(anyDistance), true);
  const empty = C.normalizeCondition({ expr: 'n', set: '∅' });
  assert.strictEqual(C.evalCondition(empty, m(1, 0)), false);
  assert.ok(C.conditionWarnings(empty).some(w => /没有任何取值/.test(w)));
  const broken = C.normalizeCondition({ expr: 'n >', set: '[1, 2]' });
  assert.strictEqual(C.evalCondition(broken, m(1, 0)), false);
  assert.ok(C.conditionWarnings(broken).length > 0);
});

test('旧版条件迁移成集合后语义不变', () => {
  const legacyOr = {
    basis: 'n',
    intervals: [{ kind: 'interval', a: 1, b: 2 }, { kind: 'integer' }],
    intervalOp: 'or'
  };
  const orCond = C.normalizeCondition(legacyOr);
  assert.strictEqual(JSON.parse(JSON.stringify(orCond)).set, '[1, 2] ∪ ℤ');
  const m = (dx, dy) => C.stepMetrics({ x: 0, y: 0 }, { x: dx, y: dy }, 12, 12, false);
  assert.strictEqual(C.evalCondition(orCond, m(1, 1)), true);
  assert.strictEqual(C.evalCondition(orCond, m(3, 0)), true);
  assert.strictEqual(C.evalCondition(orCond, m(2, 2)), false);

  const andCond = C.normalizeCondition({
    basis: 'n2',
    intervals: [{ a: 2, b: 3 }, { a: 3, b: 4 }],
    intervalOp: 'and'
  });
  assert.strictEqual(C.describeCondition(andCond), 'n2 = 3');
  assert.strictEqual(C.evalCondition(andCond, { n: Math.sqrt(3), n2: 3 }), true);
  assert.strictEqual(C.evalCondition(andCond, { n: Math.sqrt(2), n2: 2 }), false);

  const withExtras = C.normalizeCondition({
    basis: 'n',
    intervals: [{ a: 1, b: 3 }],
    extras: ['dx == 0'],
    combine: 'and'
  });
  assert.strictEqual(C.evalCondition(withExtras, m(0, 2)), true);
  assert.strictEqual(C.evalCondition(withExtras, m(1, 0)), false);
  assert.ok(/dx == 0/.test(C.describeCondition(withExtras)));
});

test('等价条件支持对象写法，旧布尔写法继续可用', () => {
  const p = C.normalizePuzzle({
    width: 3, height: 3, wrap: false,
    condition: { expr: 'n', set: '[1, 1]' },
    letters: new Array(9).fill(''),
    words: []
  });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(p.condition)), { expr: 'n', set: '{1}' });
  assert.strictEqual(C.checkEquivalence(p, { expr: 'n', set: '[1, 1]' }, p.condition).ok, true);
  assert.strictEqual(C.checkEquivalence(p, { expr: 'n', set: '[1, 2]' }, p.condition).ok, false);
  assert.strictEqual(C.checkEquivalence(p, { expr: 'n2', set: '{1}' }, p.condition).ok, true);
  assert.strictEqual(C.checkEquivalence(p, 'dx*dx + dy*dy == 1', p.condition).ok, true);
  assert.strictEqual(C.checkText({ expr: 'n2', set: '{5}' }), 'n2 = 5');
  assert.strictEqual(C.checkText('dx*dx + dy*dy == 1'), 'dx*dx + dy*dy == 1');
  const ans = C.normalizeAnswer({
    puzzleId: 'p',
    checks: { w1: { expr: 'n2', set: '{5}' }, w2: 'dx*dx + dy*dy == 4' }
  });
  assert.deepStrictEqual(ans.checks.w1, { expr: 'n2', set: '{5}' });
  assert.strictEqual(ans.checks.w2, 'dx*dx + dy*dy == 4');
});

test('取值表达式支持加减乘除与指数', () => {
  const vars = { n: 3, dx: 3, dy: 4, adx: 3, ady: 4, n2: 25 };
  const ev = expr => C.evaluateExpression(expr, vars);
  assert.strictEqual(ev('n + 1'), 4);
  assert.strictEqual(ev('n - 1'), 2);
  assert.strictEqual(ev('n * 2 + 1'), 7);
  assert.strictEqual(ev('(n + 1) / 2'), 2);
  assert.strictEqual(ev('n ^ 2'), 9);
  assert.strictEqual(ev('n ** 2'), 9);
  assert.strictEqual(ev('2 ^ n'), 8);
  assert.strictEqual(ev('2 ^ 3 ^ 2'), 512);
  assert.strictEqual(ev('-n ^ 2'), -9);
  assert.strictEqual(ev('n % 2'), 1);
  assert.strictEqual(ev('sqrt(n ^ 2)'), 3);
  const cond = C.normalizeCondition({ expr: 'n ^ 2', set: '{9, 16}' });
  assert.strictEqual(C.evalCondition(cond, vars), true);
  assert.strictEqual(C.describeCondition(cond), 'n² ∈ {9, 16}');
  assert.strictEqual(C.describeCondition(C.normalizeCondition({ expr: 'n ** 3', set: '[8, 27]' })), 'n³ ∈ [8, 27]');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(cond)), { expr: 'n ^ 2', set: '{9, 16}' });
});

test('穿越边界是每个单词自己的设置', () => {
  const letters = new Array(16).fill('');
  letters[0] = 'B'; letters[3] = 'A';
  letters[4] = 'B'; letters[7] = 'A';
  const mixed = C.normalizePuzzle({
    width: 4, height: 4,
    condition: { expr: 'n2', set: '{1}' },
    letters,
    words: [
      { id: 'w1', text: 'AB', wrap: true },
      { id: 'w2', text: 'BA', wrap: false }
    ]
  });
  assert.strictEqual(C.wordWrap(mixed, 'w1'), true);
  assert.strictEqual(C.wordWrap(mixed, 'w2'), false);
  assert.strictEqual(C.puzzleHasWrap(mixed), true);
  assert.strictEqual('wrap' in mixed, false, '整关不再保存 wrap');

  const crossing = [[3, 0], [0, 0]];
  const ok = C.validatePath({
    letters: mixed.letters, W: 4, H: 4,
    condition: C.wordCondition(mixed, 'w1'), wrap: C.wordWrap(mixed, 'w1'),
    word: 'AB', path: crossing
  });
  assert.strictEqual(ok.ok, true);
  const sameStep = [[0, 1], [3, 1]];
  const rejected = C.validatePath({
    letters: mixed.letters, W: 4, H: 4,
    condition: C.wordCondition(mixed, 'w2'), wrap: C.wordWrap(mixed, 'w2'),
    word: 'BA', path: sameStep
  });
  assert.strictEqual(rejected.ok, false);
  assert.ok(rejected.errors.some(e => e.kind === 'distance'));
});

test('旧版整关穿越开关会迁移到每个单词', () => {
  const legacy = C.normalizePuzzle({
    width: 4, height: 4, wrap: true,
    condition: { expr: 'n', set: '[1, 1]' },
    letters: new Array(16).fill(''),
    words: [
      { id: 'w1', text: 'AB' },
      { id: 'w2', text: 'BA', wrap: false }
    ]
  });
  assert.strictEqual(C.wordWrap(legacy, 'w1'), true);
  assert.strictEqual(C.wordWrap(legacy, 'w2'), false, '单词自己的设置优先');
  assert.strictEqual(C.puzzleHasWrap(legacy), true);
  const fresh = C.newPuzzle({ width: 4, height: 4, wrap: true });
  assert.strictEqual('wrap' in fresh, false);
  assert.strictEqual(C.puzzleHasWrap(fresh), false);
});

test('99×99 上高次幂整除精确等价，非整除不会被舍入', () => {
  const board = C.newPuzzle({width:99,height:99});
  assert.equal(board.letters.length, 9801);
  const a = {expr:'(n^14-n^2)/2016',set:'Z'};
  const b = {expr:'(n^6-n^2)/32',set:'ℤ'};
  const result = C.checkEquivalence(board, b, a);
  assert.equal(result.total, 38808);
  assert.ok(result.ok);
  assert.ok(C.evalCondition(a, C.stepMetrics({x:0,y:0},{x:8,y:1},99,99,false)));
  assert.ok(!C.evalCondition(a, C.stepMetrics({x:0,y:0},{x:98,y:98},99,99,false)));
  assert.equal(C.checkEquivalence({...board,wrap:true}, a, b).total, 9800);
  board.letters[0] = 'A'; board.letters[98] = 'B';
  const paths = C.findPaths({letters:board.letters,W:99,H:99,wrap:true,word:'AB',condition:{expr:'n',set:'{1}'}});
  assert.deepEqual(paths.paths, [[[0,0],[98,0]]]);
});

console.log('\nall tests passed.');
