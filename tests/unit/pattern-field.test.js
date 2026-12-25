'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { PatternField, RegexParse } = loadScripts(['Highlight', 'PatternField', 'RegexParse']);

const draw = (source, look = {}) =>
  PatternField.pieces(source, { tokens: RegexParse.parse(source, '').tokens, tintOf: (group) => group + 1, ...look }).map(
    ({ start, end, classes }) => `${source.slice(start, end)}${classes.length ? `<${classes.join(' ')}>` : ''}`,
  );

test('colors the parts of a pattern', () => {
  assert.deepEqual(draw('ab(\\d+)'), ['ab', '(<p-group tint-2>', '\\d<p-set>', '+<p-quantifier>', ')<p-group tint-2>']);
  assert.deepEqual(PatternField.pieces('', {}), []);
  assert.deepEqual(PatternField.pieces('a(', {}).length, 1);
});

test('marks ranges over the parts', () => {
  const ranges = [{ start: 1, end: 3, className: 'p-slow' }];
  assert.deepEqual(draw('ab+c', { ranges }), ['a', 'b<p-slow>', '+<p-quantifier p-slow>', 'c']);
});

test('keeps a surrogate pair whole and items apart', () => {
  assert.deepEqual(draw('😀+'), ['😀', '+<p-quantifier>']);
  assert.deepEqual(draw('😀', { ranges: [{ start: 1, end: 2, className: 'p-pointed' }] }), ['😀<p-pointed>']);
  assert.deepEqual(draw('aab+', { itemAt: (position) => (position < 2 ? 'x' : 'y') }), ['aa', 'b', '+<p-quantifier>']);
});
