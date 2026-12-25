'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { RegexCore, checkMatches, checkReplace, checkSplit } = require('./native.js');

function supports(pattern, flags) {
  try {
    new RegExp(pattern, flags);
    return true;
  } catch {
    return false;
  }
}

test('accepts every flag and names what is wrong with invalid ones', () => {
  for (const flags of ['', 'dgimsuy', 'dgimsvy', 'yg']) assert.equal(RegexCore.checkFlags(flags), null, flags);
  assert.match(RegexCore.checkFlags('gx').message, /^Unknown flag "x"/);
  assert.match(RegexCore.checkFlags('G').message, /^Unknown flag "G"/);
  assert.match(RegexCore.checkFlags('g😀').message, /^Unknown flag "😀"/);
  assert.equal(RegexCore.checkFlags('gig').message, 'Flag "g" is repeated.');
  assert.equal(RegexCore.checkFlags('uv').message, 'Flags "u" and "v" can\'t be used together.');
});

test('compile returns the regex or a cleaned-up message', () => {
  assert.equal(String(RegexCore.compile('a/b', 'gi').regex), '/a\\/b/gi');
  assert.match(RegexCore.compile('a', 'z').error.message, /^Unknown flag/);
  // The second pattern imitates the end of the browser's own prefix.
  for (const [pattern, flags] of [['(', ''], ['/g: (', 'g'], ['a\n(', 'm'], ['[b-a]', 'u'], ['\\p{Nope}', 'v'], ['(?<a>.)(?<a>.)', '']]) {
    const { regex, error } = RegexCore.compile(pattern, flags);
    assert.equal(regex, undefined);
    assert.match(error.message, /^[A-Z][\w ,-]+$/, pattern);
  }
});

for (const [name, pattern, flags, text] of [
  ['an empty pattern', '', 'g', 'abc'],
  ['an empty pattern on empty text', '', 'g', ''],
  ['an empty pattern without g', '', '', 'abc'],
  ['no match', 'x', 'g', 'abc'],
  ['no match without g', 'x', '', 'abc'],
  ['zero-length and longer matches mixed', 'a*', 'g', 'baaac'],
  ['line starts', '^', 'gm', 'a\nb\r\n\nc'],
  ['word boundaries', '\\b', 'g', 'one two'],
  ['sticky from the start', 'a', 'y', 'aaba'],
  ['sticky and global', 'a', 'gy', 'aaba'],
  ['sticky that fails at the start', 'a', 'y', 'ba'],
  ['sticky with zero-length matches', 'a?', 'y', 'aab'],
  ['sticky with the u flag on emoji', '', 'uy', '😀a'],
  ['a group that is skipped or empty', '(a)?(b*)', 'g', 'abc'],
  ['a group reset by repetition', '(?:(a)|b)*', 'g', 'ab'],
  ['named groups', '(?<year>\\d{4})-(?<month>\\d\\d)?', 'g', '2024-05 2025-'],
  ['a named group called __proto__', '(?<__proto__>a)', 'g', 'aa'],
  ['a name written with an escape', '(?<\\u0061b>x)', 'g', 'x'],
  ['named and numbered back references', '(?<q>[\'"]).*?\\k<q>(x)\\2', 'g', '"a"xx \'b\'xx'],
  ['parentheses that are not groups', '\\((?:[(](a))', 'g', '((a'],
  ['lookahead with a group', 'a(?=(b))', 'g', 'abab'],
  ['lookbehind', '(?<=\\$)\\d+(?:\\.\\d+)?', 'g', '$1.50 €2 $3'],
  ['negative lookbehind', '(?<!\\$)\\b\\d+', 'g', '$1 2 $3 4'],
  ['groups inside lookbehind, matched right to left', '(?<=(\\d+)(\\d+))$', 'g', '1053'],
  ['dot with and without line breaks', 'a.b', 'gs', 'a\nb a b'],
  ['case folding with u', '\\u212a', 'giu', 'kK\u212a'],
  ['unicode properties', '\\p{Lu}\\p{Ll}+', 'gu', 'Émile Čapek'],
  ['negated unicode properties', '\\P{L}+', 'gu', 'a1 ñ😀b'],
  ['u without the flag', '\\p{L}', 'g', 'p{L} é'],
  ['a dot on emoji without u', '.', 'g', 'a😀'],
  ['a dot on emoji with u', '.', 'gu', 'a😀'],
  ['lone surrogates with u', '.?', 'gu', '\ud83d😀\ude00'],
  ['the user setting d', '(a)(b)?', 'dg', 'aab'],
]) {
  test(`matches like JavaScript: ${name}`, () => void checkMatches(pattern, flags, text));
}

test('zero-length matches never split a character with u or v', () => {
  const at = (flags) => checkMatches('', flags, 'a😀b').matches.map((match) => match.index);
  assert.deepEqual(at('g'), [0, 1, 2, 3, 4]);
  assert.deepEqual(at('gu'), [0, 1, 3, 4]);
  if (supports('', 'v')) assert.deepEqual(at('gv'), [0, 1, 3, 4]);
});

test('v flag: set operations and strings', { skip: !supports('', 'v') && 'needs the v flag' }, () => {
  const texts = (pattern, text) => checkMatches(pattern, 'gv', text).matches.map((match) => match.text);
  assert.deepEqual(texts('[\\p{L}--[a-z]]', 'aBcÉ'), ['B', 'É']);
  assert.deepEqual(texts('[\\w&&\\d]', 'a1_2'), ['1', '2']);
  assert.deepEqual(texts('^\\p{RGI_Emoji}$', '👨‍👩‍👧'), ['👨‍👩‍👧']);
  assert.deepEqual(texts('[\\q{abc|d}]', 'abcd'), ['abc', 'd']);
});

test('duplicate named groups', { skip: !supports('(?<a>x)|(?<a>y)', '') && 'needs duplicate names' }, () => {
  const { matches } = checkMatches('(?<a>x)|(?<a>y)|z', 'g', 'xyz');
  assert.deepEqual(matches.map((match) => match.named.a?.index), [0, 1, undefined]);
  assert.deepEqual(matches[1].groups, [undefined, { index: 1, end: 2, text: 'y' }]);
  checkReplace('(?<a>x)|(?<a>y)|z', 'g', 'xyz', '[$<a>|$1|$2]');
});

test('tells a group that matched nothing from one that did not take part', () => {
  const { matches } = checkMatches('(a)?(b*)(?<n>c)?', '', 'x');
  assert.deepEqual(matches[0].groups, [undefined, { index: 0, end: 0, text: '' }, undefined]);
  assert.ok('n' in matches[0].named);
  assert.equal(matches[0].named.n, undefined);
});

test('Windows line endings: \\r ends a line too, and positions count it', () => {
  const spans = (pattern, flags, text = 'foo\r\nbar\r\n') => checkMatches(pattern, flags, text).matches.map((match) => [match.index, match.end]);
  assert.deepEqual(spans('foo$', 'gm'), [[0, 3]]);
  assert.deepEqual(spans('bar$', 'gm'), [[5, 8]]);
  assert.deepEqual(spans('foo\\r?$', 'gm'), [[0, 4]], '\\r becomes part of the match');
  assert.deepEqual(spans('bar$', 'g'), [], '$ without m is the end of the text');
  assert.deepEqual(spans('foo.', 'g'), [], '. does not match \\r');
  // There is a line end before \r and another between \r and \n.
  assert.deepEqual(spans('$', 'gm'), [[3, 3], [4, 4], [8, 8], [9, 9], [10, 10]]);
  assert.deepEqual(spans('^', 'gm'), [[0, 0], [4, 4], [5, 5], [9, 9], [10, 10]]);
  assert.deepEqual(spans('$', 'gm', 'foo\nbar\n'), [[3, 3], [7, 7], [8, 8]]);
  checkReplace('$', 'gm', 'a\r\nb', ';');
  checkSplit('\\n', '', 'a\r\nb');
});

test('labels groups with their names by number', () => {
  const labels = (pattern, flags = '') => RegexCore.match(new RegExp(pattern, flags), '').groupLabels;
  assert.deepEqual(labels('(a)(b)'), [null, null]);
  assert.deepEqual(labels('(?:x)(a)(?<n>b(c))(?=d)(?<!e)(?<=f)(?<\\u{61}\\u0062>g)'), [null, 'n', null, 'ab']);
  assert.deepEqual(labels('\\((?<n>a)[(](?:[^\\](]|[[])(b)'), ['n', null]);
  if (supports('', 'v')) assert.deepEqual(labels(String.raw`[\w--[\(]](?<n>a)[\q{\(|x}](b)`, 'v'), ['n', null]);
});

test('explains that only the first match was looked for', () => {
  const note = (pattern, flags) => checkMatches(pattern, flags, 'aa').result.note;
  assert.equal(note('a', ''), 'Only the first match — add g for all');
  assert.equal(note('a', 'g'), null);
  assert.equal(note('a', 'y'), null);
  assert.equal(note('b', ''), null);
});

test('neither uses nor changes lastIndex, so runs are independent', () => {
  for (const flags of ['g', 'y', 'gy']) {
    const { regex } = RegexCore.compile('a', flags);
    regex.lastIndex = 2;
    for (let round = 0; round < 2; round++) {
      assert.equal(RegexCore.match(regex, 'aaa').count, 3);
      assert.equal(RegexCore.replace(regex, 'aaa', 'b').text, flags === 'y' ? 'baa' : 'bbb');
      assert.equal(RegexCore.split(regex, 'aaa').parts.length, 4);
      assert.equal(regex.lastIndex, 2);
    }
  }
});

test('returns at most 10,000 matches, replacements and parts', () => {
  const { regex } = RegexCore.compile('a', 'g');
  const exact = 'a'.repeat(10_000);
  assert.equal(RegexCore.match(regex, exact).capped, false);
  assert.equal(RegexCore.replace(regex, exact, 'b').capped, false);
  assert.equal(RegexCore.split(regex, exact.slice(1)).capped, false);

  const more = `${exact}a`;
  const match = RegexCore.match(regex, more);
  assert.equal(match.count, 10_000);
  assert.equal(match.capped, true);
  assert.equal(match.note, 'Showing first 10,000 of more');
  assert.equal(match.positions.length, 20_000);

  const replace = RegexCore.replace(regex, more, 'bb');
  assert.equal(replace.text, 'bb'.repeat(10_001));
  assert.equal(replace.count, 10_001);
  assert.equal(replace.capped, true);
  assert.equal(replace.positions.length, 20_000);

  const split = RegexCore.split(regex, more);
  assert.equal(split.parts.length, 10_000);
  assert.equal(split.capped, true);
  assert.equal(RegexCore.split(regex, more, 10_000).capped, false);
});

for (const replacement of [
  '', 'x', '$', '$$', '$$$', '$$1', '$&', '[$&$&]', '$`', "$'", "$`|$'", '$0', '$00', '$1', '$01', '$001', '$2', '$3',
  '$9', '$10', '$11', '$12', '$20', '$99', '$100', '$a', '$-1', '$<', '$<>', '$<n>', '$<n', '$<missing>', '$<n>>', '$ 1', 'a$1b$2c$$',
]) {
  test(`replaces like JavaScript: ${JSON.stringify(replacement)}`, () => {
    checkReplace('b', 'g', 'abcb', replacement);
    checkReplace('(b)', 'g', 'abcb', replacement);
    checkReplace('(a)|(b)', '', 'cab', replacement);
    checkReplace('(?<n>a)|(b)', 'g', 'abc', replacement);
    checkReplace('(.)(.)(.)(.)(.)(.)(.)(.)(.)(.)(.)', 'g', 'abcdefghijkl', replacement);
    checkReplace('', 'gu', '😀a', replacement);
    checkReplace('a', 'y', 'aab', replacement);
  });
}

test('reports the text of each replacement', () => {
  assert.deepEqual(checkReplace('(\\w)(\\d)?', 'g', 'a1-b', '<$2$1>').texts, ['<1a>', '<b>']);
  assert.deepEqual(checkReplace('(a)', 'g', 'a', '$10').texts, ['a0']);
});

test('refuses results that grow over the limit', () => {
  const { regex } = RegexCore.compile('a', 'g');
  const text = 'a'.repeat(100_000);
  assert.match(RegexCore.replace(regex, text, '$`').error.message, /over the 20 MB limit/);
  const lookahead = RegexCore.compile('(?=(.*))', 'g').regex;
  assert.match(RegexCore.split(lookahead, text).error.message, /over the 20 MB limit/);
});

for (const [name, pattern, flags, text] of [
  ['a separator', ',', '', 'a,b,,c'],
  ['separators at both ends', ',', 'g', ',a,'],
  ['no separator found', 'x', '', 'abc'],
  ['empty text', ',', '', ''],
  ['empty text that the pattern matches', '', '', ''],
  ['an empty pattern on emoji', '', '', 'a😀b'],
  ['an empty pattern on emoji with u', '', 'u', 'a😀b'],
  ['captured groups', '(,)(;)?', '', 'a,b,;c'],
  ['sticky, which split ignores', ',', 'y', 'a,b'],
]) {
  test(`splits like JavaScript: ${name}`, () => {
    for (const limit of [undefined, 0, 1, 2, 3, 100, -1, 1.9, 2 ** 32 + 1]) checkSplit(pattern, flags, text, limit);
  });
}

test('split keeps groups that did not take part as undefined', () => {
  const { parts, groupCount } = checkSplit('(,)(;)?', '', 'a,b');
  assert.deepEqual(parts, ['a', ',', undefined, 'b']);
  assert.equal(groupCount, 2);
});

test('run does what the request asks for', () => {
  const request = { pattern: 'b', flags: 'g', text: 'abc' };
  assert.deepEqual(Object.keys(RegexCore.run(request)), ['match']);
  const all = RegexCore.run({ ...request, replacement: '', split: { limit: 1 } });
  assert.equal(all.match.count, 1);
  assert.equal(all.replace.text, 'ac');
  assert.deepEqual(all.split.parts, ['a']);
  assert.ok(RegexCore.run({ ...request, pattern: '(' }).error.message);
});

test('accepts text up to 5 MB', () => {
  const text = 'a'.repeat(RegexCore.MAX_TEXT);
  assert.equal(RegexCore.run({ pattern: 'b', flags: 'g', text }).match.count, 0);
  assert.match(RegexCore.run({ pattern: 'b', flags: 'g', text: `${text}a` }).error.message, /over the 5 MB limit/);
});

test('source rebuilds a working copy', () => {
  const copy = new Function(`return ${RegexCore.source}`)();
  assert.equal(copy.run({ pattern: 'a', flags: 'g', text: 'aa' }).match.count, 2);
});
