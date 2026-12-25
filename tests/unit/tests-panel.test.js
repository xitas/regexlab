'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { RegexCore, TestsPanel } = loadScripts(['RegexCore', 'TestsPanel']);

function check(pattern, flags, text, { match = true, whole = false } = {}) {
  const { tests } = RegexCore.run({ pattern, flags, tests: [{ text, whole }] });
  return TestsPanel.verdict({ match, whole }, tests[0]);
}

test('a test passes when what is found is what was expected', () => {
  assert.equal(check('\\d', 'g', 'a1'), true);
  assert.equal(check('\\d', 'g', 'a'), false);
  assert.equal(check('\\d', 'g', 'a1', { match: false }), false);
  assert.equal(check('\\d', '', 'a', { match: false }), true);
});

test('with “whole string” the pattern must be able to match all of it', () => {
  const passes = (pattern, flags, text) => check(pattern, flags, text, { whole: true });
  assert.equal(passes('\\d+', 'g', '123'), true);
  assert.equal(passes('\\d+', 'g', '123a'), false, 'only the start matches');
  assert.equal(passes('\\d+', 'g', 'a123'), false, 'only the end matches');
  assert.equal(check('\\d+', 'g', '123a', { whole: true, match: false }), true);
  assert.equal(passes('\\d', 'g', '12'), false, 'two matches together do not count');
  assert.equal(passes('a|ab', 'g', 'ab'), true, 'also when another match comes first');
  assert.equal(passes('a+?', '', 'aaa'), true);
  assert.equal(passes('.', 'gu', '😀'), true);
  assert.equal(passes('.', 'g', '😀'), false);
});

test('“whole string” means the ends of the text, not of a line', () => {
  const passes = (pattern, flags, text) => check(pattern, flags, text, { whole: true });
  assert.equal(passes('^a$', 'gm', 'a\nb'), false);
  assert.equal(passes('^a$', 'm', 'a\n'), false);
  assert.equal(passes('^a$\n^b$', 'm', 'a\nb'), true);
  assert.equal(passes('^a$\n^b$', '', 'a\nb'), false);
  assert.equal(passes('a(?<=a)', '', 'a'), true);
  assert.equal(passes('(?<=a)b', '', 'ab'), false, 'nothing comes before the text');
  assert.equal(passes('[\\w--b]+', 'v', 'ac'), true);
  assert.equal(passes('[\\w--b]+', 'v', 'abc'), false);
  assert.equal(passes('A', 'yi', 'a'), true);
});

test('“whole string” keeps the groups, and shows another match when it fails', () => {
  const run = (pattern, text) => RegexCore.run({ pattern, flags: 'g', tests: [{ text, whole: true }] }).tests[0];
  // Each group by its number, and then each name.
  const whole = run('(?<x>a|ab)(c|\\1)?', 'ab');
  assert.deepEqual([whole.covers, whole.count, [...whole.positions]], [true, 1, [0, 2, 0, 2, -1, -1, 0, 2]]);
  assert.deepEqual(whole.groupLabels, ['x', null]);
  const other = run('(b)', 'abb');
  assert.deepEqual([other.covers, other.count, [...other.positions]], [false, 2, [1, 2, 1, 2, 2, 3, 2, 3]]);
});

test('a match of nothing is a match', () => {
  assert.equal(check('x*', 'g', 'abc'), true);
  assert.equal(check('x*', 'g', 'abc', { whole: true }), false);
  assert.equal(check('x*', 'g', '', { whole: true }), true);
  assert.equal(check('^$', 'm', '\n', { whole: true }), false);
  assert.equal(check('|a', '', 'a', { whole: true }), true);
  assert.equal(check('^$', '', '', { match: false }), false);
  assert.equal(check('a', 'y', 'ba'), false);
});

test('the engine runs all tests in one request', () => {
  const { tests } = RegexCore.run({ pattern: '(a)', flags: 'g', tests: ['a', '', 'ba'].map((text) => ({ text, whole: false })) });
  assert.deepEqual(tests.map(({ count, positions }) => [count, ...positions]), [[1, 0, 1, 0, 1], [0], [1, 1, 2, 1, 2]]);
  assert.match(RegexCore.run({ pattern: '(', flags: '', tests: [{ text: 'a', whole: false }] }).error.message, /group/i);
});

test('sums up the results', () => {
  const { summary } = TestsPanel;
  assert.deepEqual(summary([]), { label: '', status: '' });
  assert.deepEqual(summary([true, true, false, true, true]), { label: '4/5', status: '4 of 5 tests pass' });
  assert.deepEqual(summary([true]), { label: '1/1', status: '1 of 1 test passes' });
  assert.deepEqual(summary([null, null]), { label: '2', status: '2 tests not run' });
});
