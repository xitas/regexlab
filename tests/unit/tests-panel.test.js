'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { RegexCore, TestsPanel } = loadScripts(['RegexCore', 'TestsPanel']);

function check(pattern, flags, text, { match = true, whole = false } = {}) {
  const { tests } = RegexCore.run({ pattern, flags, tests: [text] });
  return TestsPanel.verdict({ text, match, whole }, tests[0]);
}

test('a test passes when what is found is what was expected', () => {
  assert.equal(check('\\d', 'g', 'a1'), true);
  assert.equal(check('\\d', 'g', 'a'), false);
  assert.equal(check('\\d', 'g', 'a1', { match: false }), false);
  assert.equal(check('\\d', '', 'a', { match: false }), true);
});

test('with “whole string” the first match must cover the text', () => {
  const whole = { whole: true };
  assert.equal(check('\\d+', 'g', '123', whole), true);
  assert.equal(check('\\d+', 'g', '123a', whole), false);
  assert.equal(check('\\d+', 'g', 'a123', whole), false);
  assert.equal(check('\\d+', 'g', '123a', { whole: true, match: false }), true);
  assert.equal(check('\\d', 'g', '12', whole), false, 'two matches together do not count');
  assert.equal(check('a|ab', 'g', 'ab', whole), false, 'JavaScript finds "a" here');
  assert.equal(check('^a$', 'gm', 'a\nb', whole), false);
  assert.equal(check('.', 'gu', '😀', whole), true);
});

test('a match of nothing is a match', () => {
  assert.equal(check('x*', 'g', 'abc'), true);
  assert.equal(check('x*', 'g', 'abc', { whole: true }), false);
  assert.equal(check('x*', 'g', '', { whole: true }), true);
  assert.equal(check('^$', '', '', { match: false }), false);
  assert.equal(check('a', 'y', 'ba'), false);
});

test('the engine runs all tests in one request', () => {
  const { tests } = RegexCore.run({ pattern: '(a)', flags: 'g', tests: ['a', '', 'ba'] });
  assert.deepEqual(tests.map(({ count, positions }) => [count, ...positions]), [[1, 0, 1, 0, 1], [0], [1, 1, 2, 1, 2]]);
  assert.match(RegexCore.run({ pattern: '(', flags: '', tests: ['a'] }).error.message, /group/i);
});

test('sums up the results', () => {
  const { summary } = TestsPanel;
  assert.deepEqual(summary([]), { label: '', status: '' });
  assert.deepEqual(summary([true, true, false, true, true]), { label: '4/5', status: '4 of 5 tests pass' });
  assert.deepEqual(summary([true]), { label: '1/1', status: '1 of 1 test passes' });
  assert.deepEqual(summary([null, null]), { label: '2', status: '2 tests not run' });
});
