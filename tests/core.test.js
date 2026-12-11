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
  assert.ok(answer.check);
  const p = C.normalizePuzzle(puzzle);
  const a = C.normalizeAnswer(answer, p.id);
  const check = C.validateSolutions(p, a);
  p.words.forEach(w => {
    assert.ok(check.valid[w.id].length >= w.repeat, w.text + ' 应有足够标答');
    assert.strictEqual(check.invalid[w.id].length, 0, w.text + ' 不能有失效标答');
  });
  assert.strictEqual(C.checkEquivalence(p, a.check).ok, true);
});

test('穿越示例的每条标答都共线', () => {
  const p = C.normalizePuzzle(JSON.parse(fs.readFileSync(path.join(__dirname, '../data/demo-wrap.puzzle.json'), 'utf8')));
  const a = C.normalizeAnswer(JSON.parse(fs.readFileSync(path.join(__dirname, '../data/demo-wrap.answer.json'), 'utf8')), p.id);
  p.words.forEach(w => {
    a.solutions[w.id].forEach(path => {
      const v = C.validatePath({
        letters: p.letters, W: p.width, H: p.height,
        condition: p.condition, wrap: p.wrap, word: w.text, path
      });
      assert.strictEqual(v.ok, true, w.text + ' ' + C.pathKey(path));
    });
  });
});

console.log('\nall tests passed.');
