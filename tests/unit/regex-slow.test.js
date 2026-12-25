'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { RegexParse, RegexSlow } = loadScripts(['RegexParse', 'RegexSlow']);

const slowParts = (source, flags = '') =>
  RegexSlow.find(source, flags, RegexParse.parse(source, flags).tree).map(({ start, end }) => source.slice(start, end));

test('finds repeats that can be slow', () => {
  for (const [source, part = source, flags] of [
    ['(a+)+'],
    ['(.*)*'],
    ['(a|a)*'],
    ['(\\w|\\d)+'],
    ['^(\\w+\\s?)+$', '(\\w+\\s?)+'],
    ['x(a*)*b', '(a*)*'],
    ['(?:a|ab|b)*c', '(?:a|ab|b)*'],
    ['(\\s*\\w+\\s*)+'],
    ['(x+x+)+y', '(x+x+)+'],
    ['(?:\\/[\\w.\\/-]*)*'],
    ['(a{1,3})*'],
    ['(\\w+){12,}'],
    ['(?=(a+)+b)', '(a+)+'],
    ['([a-z]|[A-Z])+', undefined, 'i'],
    ['(?i:([a-z]|[A-Z])+)', '([a-z]|[A-Z])+'],
    ['(.|\\n)*', undefined, 's'],
  ]) {
    assert.deepEqual(slowParts(source, flags), [part], source);
  }
  assert.deepEqual(slowParts('(a+)+-(b+)+'), ['(a+)+', '(b+)+']);
});

test('gives no false alarms', () => {
  for (const source of [
    '\\d+',
    '[^"]*',
    '.*',
    '^[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+$',
    '\\d{4}-\\d{2}-\\d{2}',
    'https?:\\/\\/[^\\s/$.?#].[^\\s]*',
    '(\\/\\w+)*\\/?',
    '"(?:[^"\\\\]|\\\\.)*"',
    '(?:\\d{1,3}\\.){3}\\d{1,3}',
    '(\\d+,)*\\d+',
    '(\\w+\\s)*\\w+',
    '(?:\\b\\w+\\b\\s*)+',
    '(?:foo|bar|baz)+',
    '[a-z0-9]+(?:-[a-z0-9]+)*',
    '<([a-z]+)[^>]*>.*?<\\/\\1>',
    '(?:(?!-->)[^])*',
    '(?:[A-Z][a-z]+ ?)+',
    '(\\r?\\n)+',
    '(?:%[0-9a-f]{2}|[\\w.-])+',
    '(?:a?)*',
    '(.|\\n)*',
    '([a-z]|[A-Z])+',
    '[+-]?(\\d+(\\.\\d*)?|\\.\\d+)([eE][+-]?\\d+)?',
  ]) {
    assert.deepEqual(slowParts(source), [], source);
  }
});

test('stays quick for big patterns', () => {
  const words = Array.from({ length: 900 }, (_, i) => `w${i}`).join('|');
  const started = performance.now();
  slowParts(`(?:${words})*`);
  slowParts(`(?:${'\\w?'.repeat(75)})*`);
  assert.ok(performance.now() - started < 1000);
});

test('rewrites only what matches the same', () => {
  for (const [source, expected] of [
    ['(?:a+)+$', 'a+$'],
    ['(?:a*)*', 'a*'],
    ['(?:[ab]+)*c', '[ab]*c'],
    ['(?:a*)+', 'a*'],
    // A capturing group stays, so $1 and the group numbers stay the same.
    ['(a+)+$', '(a+)$'],
    ['(?<x>\\w+)*b', '(?<x>\\w+)?b'],
    ['(a*)+', '(a*)'],
    ['(a|a)*', '(a)*'],
    ['(?:ab|c|ab)+', '(?:ab|c)+'],
    ['(?:(?:a+)+)+', 'a+'],
    // Not the same, or not known to be.
    ['(a+)+\\1', null],
    ['(?<x>a+)+\\k<x>', null],
    ['(a+?)+', null],
    ['(a+)+?', null],
    ['(ab+)+', null],
    ['((a)|(a))*', null],
    ['(\\w|\\d)+', null],
    // 1+ would join \2 into \21.
    ['(a)(b)\\2(?:1+)+', null],
  ]) {
    assert.equal(RegexSlow.rewrite(source, ''), expected, source);
  }
});

test('suggests a rewrite only when it helps, and otherwise a tip', () => {
  assert.deepEqual(RegexSlow.suggest('^(a+)+$', ''), { pattern: '^(a+)$' });
  assert.match(RegexSlow.suggest('(\\w+\\s?)+$', '').tip, /^Tip: \(\\w\+\\s\?\)\+ repeats something that repeats itself/);
  assert.match(RegexSlow.suggest('(\\w|\\d)+$', '').tip, /can match the same text in several ways/);
  // One part gets better, but another one stays slow.
  assert.ok(RegexSlow.suggest('(a+)+(\\w|\\d)+$', '').tip);
  assert.match(RegexSlow.suggest('.*.*.*x', '').tip, /replace \. by the characters you expect/);
});
