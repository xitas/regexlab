'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { RegexCore, RegexParse } = loadScripts(['RegexCore', 'RegexParse']);

// A node as short text: its type and its part of the pattern, then its children.
function show(source, node) {
  const inside = RegexParse.children(node).map((child) => show(source, child));
  const name = node.type === 'char' ? node.value.toString(16) : node.type;
  return inside.length ? `${name}(${inside.join(' ')})` : `${name}:${source.slice(node.start, node.end)}`;
}

function parse(source, flags = '') {
  assert.equal(RegexCore.compile(source, flags).error, undefined, `${source} is valid`);
  const parsed = RegexParse.parse(source, flags);
  assert.equal(parsed.error, undefined, source);
  return parsed;
}

test('reads every form without flags', () => {
  for (const [source, expected] of [
    ['', 'sequence:'],
    ['a.', 'sequence(61:a dot:.)'],
    ['^$', 'sequence(anchor:^ anchor:$)'],
    ['\\b\\B', 'sequence(boundary:\\b boundary:\\B)'],
    ['a|b|', 'alternation(sequence(61:a) sequence(62:b) sequence:)'],
    ['(a)', 'sequence(group(sequence(61:a)))'],
    ['(?:a)', 'sequence(group(sequence(61:a)))'],
    ['(?<n>a)\\k<n>', 'sequence(group(sequence(61:a)) reference:\\k<n>)'],
    ['(?=a)(?!b)', 'sequence(look(sequence(61:a)) look(sequence(62:b)))'],
    ['(?<=a)(?<!b)', 'sequence(look(sequence(61:a)) look(sequence(62:b)))'],
    ['(?=a)*', 'sequence(quantifier(look(sequence(61:a))))'],
    ['a+?', 'sequence(quantifier(61:a))'],
    ['[a-c\\d.]', 'sequence(class(range(61:a 63:c) set:\\d 2e:.))'],
    ['[\\w-a]', 'sequence(class(set:\\w 2d:- 61:a))'],
    ['[a-]', 'sequence(class(61:a 2d:-))'],
    ['[^]', 'sequence(class:[^])'],
    ['[\\b\\B]', 'sequence(class(8:\\b 42:\\B))'],
    ['\\t\\n\\v\\f\\r\\0', 'sequence(9:\\t a:\\n b:\\v c:\\f d:\\r 0:\\0)'],
    ['\\x41\\u0041\\cA', 'sequence(41:\\x41 41:\\u0041 1:\\cA)'],
    // What browsers keep for old pages.
    ['(a)\\1\\2', 'sequence(group(sequence(61:a)) reference:\\1 2:\\2)'],
    ['\\101\\8\\400', 'sequence(41:\\101 38:\\8 20:\\40 30:0)'],
    ['\\x4\\u{2}', 'sequence(78:\\x 34:4 quantifier(75:\\u))'],
    ['\\c\\k\\p{L}', 'sequence(5c:\\ 63:c 6b:\\k 70:\\p 7b:{ 4c:L 7d:})'],
    ['{]}a{,2}', 'sequence(7b:{ 5d:] 7d:} 61:a 7b:{ 2c:, 32:2 7d:})'],
    ['[\\c1\\c]', 'sequence(class(11:\\c1 5c:\\ 63:c))'],
    ['😀', 'sequence(d83d:\ud83d de00:\ude00)'],
  ]) {
    assert.equal(show(source, parse(source).tree), expected, source);
  }
});

test('reads every form with u and v', () => {
  for (const [source, flags, expected] of [
    ['😀\\u{1F600}\\ud83d\\ude00', 'u', 'sequence(1f600:😀 1f600:\\u{1F600} 1f600:\\ud83d\\ude00)'],
    ['\\p{L}\\P{Script=Greek}', 'u', 'sequence(property:\\p{L} property:\\P{Script=Greek})'],
    ['[\\-\\/]\\/', 'u', 'sequence(class(2d:\\- 2f:\\/) 2f:\\/)'],
    ['[a[b-c]]', 'v', 'sequence(class(61:a class(range(62:b 63:c))))'],
    ['[\\w--\\d--a]', 'v', 'sequence(class(set:\\w set:\\d 61:a))'],
    ['[\\w&&[a]]', 'v', 'sequence(class(set:\\w class(61:a)))'],
    ['[\\q{ab|c|}\\&]', 'v', 'sequence(class(strings(61:a 62:b 63:c) 26:\\&))'],
    ['\\p{RGI_Emoji}', 'v', 'sequence(property:\\p{RGI_Emoji})'],
  ]) {
    assert.equal(show(source, parse(source, flags).tree), expected, source);
  }
  assert.equal(parse('[\\w--\\d]', 'v').tree.items[0].operation, 'subtraction');
  assert.equal(parse('[\\w&&\\d]', 'v').tree.items[0].operation, 'intersection');
});

test('knows the details of quantifiers, groups and flags in groups', () => {
  const counts = (source) => {
    const { min, max, lazy } = parse(source).tree.items[0];
    return [min, max, lazy];
  };
  assert.deepEqual(['a*', 'a+', 'a?', 'a{3}', 'a{3,}', 'a{3,5}?'].map(counts), [
    [0, Infinity, false], [1, Infinity, false], [0, 1, false], [3, 3, false], [3, Infinity, false], [3, 5, true],
  ]);
  const { groups, groupLabels, brackets } = parse('(a(?<x>b))|(?<x>[c])(?:d)');
  assert.deepEqual(groupLabels, [null, 'x', 'x']);
  assert.deepEqual(groups.map(({ node }) => [node.number, node.start, node.end]), [[1, 0, 10], [2, 2, 9], [3, 11, 20]]);
  assert.deepEqual(brackets.map(({ open, close }) => [open.start, open.end, close.start]), [[2, 7, 8], [0, 1, 9], [16, 17, 18], [11, 16, 19], [20, 23, 24]]);
  assert.deepEqual(parse('(?<\\u0061\\u{62}>a)').groupLabels, ['ab']);

  const [group, after] = RegexParse.parse('(?i-s:.).', 's').tree.items;
  assert.deepEqual(group.body.items[0].modes, { i: true, m: false, s: false });
  assert.deepEqual(after.modes, { i: false, m: false, s: true });
});

test('names every part for coloring', () => {
  const { tokens } = parse('^(a|\\d+)[b-c]\\1.');
  assert.deepEqual(tokens.map(({ start, end, kind }) => `${start}-${end} ${kind}`), [
    '0-1 anchor', '1-2 group', '2-3 char', '3-4 bar', '4-6 set', '6-7 quantifier', '7-8 group',
    '8-9 class', '9-10 char', '10-11 class', '11-12 char', '12-13 class', '13-15 reference', '15-16 set',
  ]);
});

test('points at mistakes', () => {
  for (const [source, flags, message, start, end] of [
    ['abc (d', '', 'Unclosed group opened at 4', 4, 5],
    ['(?<name>a', '', 'Unclosed group opened at 0', 0, 8],
    ['ab)', '', ') without an opening ( at 2', 2, 3],
    ['a[bc', '', 'Unclosed class opened at 1', 1, 2],
    ['a(b|*)', '', 'Nothing to repeat at 4', 4, 5],
    ['a**', '', 'Nothing to repeat at 2', 2, 3],
    ['^+', '', 'Nothing to repeat at 1', 1, 2],
    ['x{2}{3}', '', 'Nothing to repeat at 4', 4, 7],
    ['(?<=a)*', '', 'Nothing to repeat at 6', 6, 7],
    ['(?=a)*', 'u', 'Nothing to repeat at 5', 5, 6],
    ['a{3,1}', '', 'Numbers out of order at 1: 3 is more than 1', 1, 6],
    ['[a-cz-x]', '', 'Range out of order in class at 4', 4, 7],
    ['a\\', '', '\\ at the end of the pattern, at 1', 1, 2],
    ['(?<1a>b)', '', 'Invalid group name at 3: use letters, digits and _, not starting with a digit', 3, 4],
    ['(?<a>b)(?<a>c)', '', 'Another group is already named “a” at 10', 10, 11],
    ['(?<a>b)\\k<c>', '', 'There is no group named “c” at 7', 7, 12],
    ['(?#a)', '', 'Unknown kind of group at 0: after (? comes one of : = ! <= <! or <name>', 0, 3],
    ['(?g:a)', '', '“g” can’t be changed inside a pattern at 0: only i, m and s can', 0, 4],
    ['(?i-i:a)', '', 'A flag is repeated at 0', 0, 6],
    ['(a)\\2', 'u', 'There is no group 2 for the reference at 3', 3, 5],
    ['a\\_', 'u', 'Invalid escape \\_ at 1', 1, 3],
    ['\\p{Nope}', 'u', 'Unknown property “Nope” at 0', 0, 8],
    ['\\x4', 'u', '\\x needs two digits, as in \\x41, at 0', 0, 2],
    ['\\u{110000}', 'u', 'No such character at 2: the last is 10FFFF', 2, 10],
    ['a]', 'u', '] must be escaped as \\] at 1', 1, 2],
    ['[\\d-z]', 'u', 'A range needs single characters at 1', 1, 5],
    ['[a(]', 'v', '( must be escaped as \\( in a class with flag v at 2', 2, 3],
    ['[a!!]', 'v', '!! can’t be used in a class with flag v at 2', 2, 4],
    ['[ab--c]', 'v', '-- can’t be mixed with other parts of a class at 3: put them in [ ]', 3, 5],
    ['[^\\q{ab}]', 'v', 'A class with [^ can’t have texts of several characters at 0', 0, 9],
  ]) {
    const { error } = RegexParse.parse(source, flags);
    assert.deepEqual(error, { message, start, end }, source);
    assert.ok(RegexCore.compile(source, flags).error, `${source} is invalid`);
  }
});

test('leaves the verdict to the browser', () => {
  const broken = { error: { message: 'Something else' } };
  // Only the browser finds a mistake: its message, without a position.
  assert.deepEqual(RegexParse.check('a', '', broken), { parsed: null, error: { message: 'Something else' } });
  // Only the parser finds one: nothing is shown.
  assert.deepEqual(RegexParse.check('(', '', { regex: /x/ }), { parsed: null, error: null });
  // Both do: the parser says where. What came before keeps its colors.
  const { parsed, error } = RegexParse.check('a(', '', broken);
  assert.equal(error.start, 1);
  assert.equal(parsed.tokens.length, 2);
});

test('gives up on patterns that are too long or too deep', () => {
  assert.equal(RegexParse.parse('a'.repeat(RegexParse.MAX_LENGTH + 1)), null);
  assert.equal(RegexParse.parse('('.repeat(5000) + ')'.repeat(5000)), null);
  assert.deepEqual(RegexParse.check('('.repeat(5000), '', { error: { message: 'Bad' } }), { parsed: null, error: { message: 'Bad' } });
});
