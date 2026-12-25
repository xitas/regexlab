'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { RegexParse, RegexSlow } = loadScripts(['RegexParse', 'RegexSlow']);

const slowParts = (source, flags = '') =>
  RegexSlow.scan(flags, RegexParse.parse(source, flags).tree).map(({ start, end }) => source.slice(start, end));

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

// Without u and v, browsers read incomplete escapes and lone brackets as plain
// characters. Each is paired with a branch for the same characters, so it is
// only found when its characters are the right ones.
test('reads old ways to write characters as the browser does', () => {
  const same = [
    ['\\c', '\\\\c'], ['\\c1', '\\\\c1'], ['\\c{', '\\\\c\\{'], ['\\k', 'k'], ['\\k<n>', 'k<n>'], ['\\u', 'u'], ['\\u12', 'u12'],
    ['\\u{b}', 'u\\{b\\}'], ['\\x', 'x'], ['\\x4', 'x4'], ['\\xg1', 'xg1'], ['\\p{L}', 'p\\{L\\}'], ['\\q{ab|c}', 'q\\{ab'],
    [']', '\\]'], ['{', '\\{'], ['}', '\\}'], ['{a}', '\\{a\\}'], ['{,2}', '\\{,2\\}'],
    ['\\1', '\\x01'], ['\\07', '\\x07'], ['\\012', '\\n'], ['\\377', '\\xff'], ['\\400', '\\x200'], ['\\8', '8'], ['\\08', '\\x008'], ['\\a', 'a'],
    ['[\\c]', '\\\\'], ['[\\c]', 'c'], ['[\\c1]', '\\x11'], ['[\\c*]', '\\*'], ['[\\k]', 'k'], ['[\\u]', 'u'], ['[\\x]', 'x'], ['[\\07]', '\\x07'],
    ['[\\8]', '8'], ['[\\b]', '\\x08'], ['[\\d-z]', '-'], ['[a-\\d]', '-'],
  ];
  for (const [old, plain] of same) {
    const source = `(?:${old}|${plain})+`;
    assert.deepEqual(slowParts(source), [source], source);
  }
  for (const [old] of same) {
    const source = `(?:${old}|~)+`;
    assert.deepEqual(slowParts(source), [], source);
  }
  assert.deepEqual(slowParts('(?<\\u{62}>\\c\\q{ab|c}){1,}&b'), []);
  // The two halves of a character stay apart, and so do halves with u.
  assert.deepEqual(slowParts('(?:[😀]|\\ud83d)+'), ['(?:[😀]|\\ud83d)+']);
  assert.deepEqual(slowParts('(?:[\\ud83d\\u{de00}]|😀)+', 'u'), []);
});

test('reads classes and properties with u and v', () => {
  for (const [source, flags] of [
    ['(?:\\p{Lu}|A)+', 'u'],
    ['(?:\\P{Script=Latin}|1)+', 'u'],
    ['(?:[\\w--[a-c]]|d)+', 'v'],
    ['(?:[\\w&&\\d]|1)+', 'v'],
    ['(?:[^\\&\\-]|a)+', 'v'],
    ['(?:[\\q{ab|c}&&[a-c]]|c)+', 'v'],
  ]) {
    assert.deepEqual(slowParts(source, flags), [source], source);
  }
  for (const source of ['(?:[\\w--[a-c]]|a)+', '(?:[\\w&&\\d]|a)+', '(?:[^\\&\\-]|&)+']) {
    assert.deepEqual(slowParts(source, 'v'), [], source);
  }
});

test('a mistake in the check means no warning and no suggestion', () => {
  const broken = loadScripts(['RegexParse', 'RegexSlow']);
  const { tree } = broken.RegexParse.parse('(a+)+', '');
  assert.equal(broken.RegexSlow.find('', tree).length, 1);
  broken.RegexParse.walk = () => {
    throw new SyntaxError('broken');
  };
  assert.throws(() => broken.RegexSlow.scan('', tree), /broken/);
  assert.equal(broken.RegexSlow.find('', tree).length, 0);
  assert.equal(Object.keys(broken.RegexSlow.suggest('(a+)+', '')).length, 0);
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
