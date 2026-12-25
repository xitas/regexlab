'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { RegexParse, RegexExplain } = loadScripts(['RegexParse', 'RegexExplain']);

const explain = (source, flags = '') => RegexExplain.pattern(RegexParse.parse(source, flags).tree);
// Items as text; one with children is [text, ...children].
const words = (items) => items.map(({ text, children }) => (children ? [text, ...words(children)] : text));

test('puts single parts into words', () => {
  for (const [source, flags, expected] of [
    ['ERROR', '', '“ERROR”'],
    ['a b', '', '“a b”'],
    [' ', '', 'a space'],
    ['\\t', '', 'a tab'],
    ['\\u200b', '', 'the character U+200B'],
    ['\\d', '', 'a digit'],
    ['\\D', '', 'any character except a digit'],
    ['\\w', '', 'a letter, digit or _'],
    ['\\S', '', 'any character except a whitespace character'],
    ['\\b', '', 'the edge of a word'],
    ['\\B', '', 'not at the edge of a word'],
    ['\\p{Lu}', 'u', 'an uppercase letter'],
    ['\\P{L}', 'u', 'any character except a letter'],
    ['\\p{Script=Greek}', 'u', 'a character with the property Script=Greek'],
    ['[abc]', '', 'one of: “a”, “b” or “c”'],
    ['[a-z\\d]', '', 'one of: a to z or digits'],
    ['[^"\\n]', '', 'any character except “"” or a line break (\\n)'],
    ['[\\d]', '', 'a digit'],
    ['[]', '', 'no character at all, so this never matches'],
    ['[^]', '', 'any character, also a line break'],
    ['[\\p{L}--[a-z]]', 'v', 'one of: letters, but not a to z'],
    ['[\\w&&\\d]', 'v', 'one of: letters, digits or _ and also digits'],
    ['[\\q{ab|c}]', 'v', 'one of: “ab” or “c”'],
    ['ERROR|WARN', '', 'either “ERROR” or “WARN”'],
    ['a|b|', '', 'either “a”, “b” or nothing'],
    ['(?:ab)', '', '“ab”'],
    ['(?=ab)', '', 'followed by “ab” (not part of the match)'],
    ['(?!a)', '', 'not followed by “a” (not part of the match)'],
    ['(?<=a)', '', 'after “a” (not part of the match)'],
    ['(?<!a)', '', 'not after “a” (not part of the match)'],
  ]) {
    assert.deepEqual(words(explain(source, flags)), [expected], source);
  }
  assert.deepEqual(explain(''), []);
});

test('puts repeats into words', () => {
  for (const [source, expected] of [
    ['\\d{4}', '4 digits'],
    ['\\d+', 'one or more digits'],
    ['\\s*', 'zero or more whitespace characters'],
    ['\\d{2,}', '2 or more digits'],
    ['\\d{2,5}', '2 to 5 digits'],
    ['\\d?', 'optional: a digit'],
    ['\\d??', 'optional: a digit, as few as possible'],
    ['[\\w-]+?', 'one or more of: letters, digits or _ or “-”, as few as possible'],
    ['.+', 'one or more characters except line breaks'],
    ['[^"]*', 'zero or more characters except “"”'],
    ['a{3}', '“a”, 3 times'],
    ['(?:ab)+', '“ab”, one or more times'],
    ['(?:ab)?', 'optional: “ab”'],
    ['(?:a|b)*', 'either “a” or “b”, zero or more times'],
  ]) {
    assert.deepEqual(words(explain(source)), [expected], source);
  }
});

test('flags change the words where they change the meaning', () => {
  for (const [source, flags, expected] of [
    ['.', '', 'any character except a line break'],
    ['.', 's', 'any character, also a line break'],
    ['^', '', 'the start of the text'],
    ['^', 'm', 'the start of a line'],
    ['$', '', 'the end of the text'],
    ['$', 'm', 'the end of a line (also before \\r)'],
    ['ab1', 'i', '“ab1” (upper or lower case)'],
    ['12', 'i', '“12”'],
    ['[a-z]', 'i', 'one of: a to z (upper or lower case)'],
    ['(a)\\1', 'i', 'the same text as group 1 (upper or lower case)'],
    ['\\p{L}', '', '“p{L}”'],
    ['\\p{L}', 'u', 'a letter'],
    ['😀', '', '“😀”'],
    ['[😀]', 'u', '“😀”'],
    ['\\ud83d', '', 'half of a character (U+D83D, add flag u to match whole ones)'],
  ]) {
    assert.equal(words(explain(source, flags)).at(-1), expected, `${source} with ${flags}`);
  }
});

test('explains groups as a tree', () => {
  assert.deepEqual(words(explain('(?<date>\\d{4}-\\d{2}) (?<level>ERROR|WARN)\\s+(.+)', 'g')), [
    ['Group “date”', '4 digits', '“-”', '2 digits'],
    'a space',
    ['Group “level”', 'either “ERROR” or “WARN”'],
    'one or more whitespace characters',
    ['Group 3', 'one or more characters except line breaks'],
  ]);
  assert.deepEqual(words(explain('(a)+()(?:\\d-)*')), [
    ['Group 1, one or more times (the last one is kept)', '“a”'],
    ['Group 2', 'nothing'],
    ['zero or more times', 'a digit', '“-”'],
  ]);
  assert.deepEqual(words(explain('a\\d|(b)')), [['one of these', ['all of these, in order', '“a”', 'a digit'], ['Group 1', '“b”']]]);
  assert.deepEqual(words(explain('(?=a\\d)')), [['followed by … (not part of the match)', '“a”', 'a digit']]);
  assert.deepEqual(words(explain('(?i-s:a.)')), [
    ['upper and lower case are the same, . does not match line breaks', '“a” (upper or lower case)', 'any character except a line break'],
  ]);
});

test('finds the item at a position', () => {
  const source = 'ab(\\d+c)';
  const items = explain(source);
  const at = (position) => RegexExplain.itemAt(items, position)?.text;
  assert.deepEqual([0, 1, 2, 3, 5, 6, 7, 8].map(at), [
    '“ab”', '“ab”', 'Group 1', 'one or more digits', 'one or more digits', '“c”', 'Group 1', undefined,
  ]);
  assert.equal(items[1].group, 1);
});
