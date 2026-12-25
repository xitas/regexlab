'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { MatchesPanel, RegexCore } = loadScripts(['Highlight', 'RegexCore', 'TextView', 'VirtualList', 'MatchesPanel']);

test('copies matches as text and as JSON with groups', () => {
  const text = 'a1 b';
  const match = RegexCore.match(/(?<letter>[a-z])(\d)?()/g, text);
  assert.equal(MatchesPanel.toText(match, text), 'a1\nb');
  assert.equal(MatchesPanel.toText(match, text, '\r\n'), 'a1\r\nb');
  assert.deepEqual(JSON.parse(MatchesPanel.toJson(match, text)), [
    {
      text: 'a1',
      index: 0,
      end: 2,
      groups: [
        { number: 1, name: 'letter', text: 'a', index: 0, end: 1 },
        { number: 2, text: '1', index: 1, end: 2 },
        { number: 3, text: '', index: 2, end: 2 },
      ],
    },
    {
      text: 'b',
      index: 3,
      end: 4,
      groups: [
        { number: 1, name: 'letter', text: 'b', index: 3, end: 4 },
        { number: 2, text: null },
        { number: 3, text: '', index: 4, end: 4 },
      ],
    },
  ]);
});

test('refuses to copy groups that repeat a long text too often', () => {
  const text = 'a'.repeat(10_000);
  const match = RegexCore.match(/(?=(.*))/g, text);
  assert.equal(MatchesPanel.toText(match, text), null);
  assert.equal(MatchesPanel.toJson(match, text), null);
});
