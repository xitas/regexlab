'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { CheatSheet } = loadScripts(['CheatSheet']);

test('every example is true', () => {
  for (const { kind, entries } of CheatSheet.GROUPS) {
    for (const [token, , sample] of entries) {
      const [pattern, text, third, fourth = ''] = sample;
      if (kind === 'replacement') {
        assert.equal(text.replace(new RegExp(pattern), third), fourth, token);
      } else {
        const regex = new RegExp(pattern, fourth);
        const found = fourth.includes('g') ? [...text.matchAll(regex)] : [regex.exec(text)];
        assert.equal(found.map((match) => match?.[0]).join(', '), third, token);
      }
    }
  }
});

test('has every flag and searches by words', () => {
  const flags = CheatSheet.GROUPS.find(({ kind }) => kind === 'flag').entries.map(([flag]) => flag);
  assert.equal(flags.sort().join(''), 'dgimsuvy');
  const tokens = (query) => CheatSheet.search(query).flatMap(({ entries }) => entries.map(({ token }) => token));
  assert.deepEqual(tokens('NOT followed'), ['(?!…)']);
  assert.deepEqual(tokens('\\d digit'), ['\\d', '\\D'].filter((token) => tokens('digit').includes(token)));
  assert.deepEqual(tokens('nothing like this'), []);
  assert.equal(CheatSheet.search('').length, CheatSheet.GROUPS.length);
});
