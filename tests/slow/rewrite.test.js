'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('../unit/helpers.js');
const { randomizer, SEED } = require('./fuzz.js');

const { RegexCore, RegexSlow } = loadScripts(['RegexCore', 'RegexParse', 'RegexSlow']);

const PATTERNS = 6000;
const TEXTS = 6; // Per pattern. Short, so that even slow patterns finish.

const SINGLES = ['a', 'b', '1', '.', '\\w', '\\d', '[ab]', '[^a]', '\\W', '\\x61', '[]', ']', '{', '\\8', '[\\c]'];
const BEFORE = ['', '', '^', 'a', 'b', '\\b', '(b)', '(?:a|b)?', '(?=a)', 'a*', '\\2', '\\c', '\\x', '\\0', 'a{', 'a{1'];
const AFTER = ['', '', '$', 'a', 'b', '1', '\\b', '(a)', '(?!b)', 'a*b', '\\1', '\\2', '\\k<n>', '{2}', '*', '?', '|b', '}', '1}'];

// Applying a rule must find the same matches with the same groups.
test(`rewrites find the same matches (seed ${SEED})`, (t) => {
  const random = randomizer(SEED);
  const pick = (list) => list[random(list.length)];
  // Each rule by itself, around random characters.
  const rules = {
    '(x+)+': (open) => `${open}${pick(SINGLES)}+)+`,
    '(x*)*': (open) => `${open}${pick(SINGLES)}*)*`,
    '(x+)*': (open) => `${open}${pick(SINGLES)}+)*`,
    '(x*)+': (open) => `${open}${pick(SINGLES)}*)+`,
    '(a|a)': (open) => {
      const branch = pick(SINGLES) + pick(['', '+', '?', pick(SINGLES)]);
      return `${open}${[branch, ...pick([[], ['b']]), branch].join('|')})${pick(['', '*', '+', '{2}'])}`;
    },
  };
  const applied = {};
  for (let round = 0; round < PATTERNS; round++) {
    const rule = pick(Object.keys(rules));
    let source = rules[rule](pick(['(', '(?:', '(?<n>']));
    if (random(5) === 0) source = `(?:${source}${pick(SINGLES)})+`;
    source = pick(BEFORE) + source + pick(AFTER);
    const flags = pick(['g', 'g', 'gi', 'gu', 'gv', 'gy', 'gm', 'gs']);
    if (RegexCore.compile(source, flags).error) continue;
    const pattern = RegexSlow.rewrite(source, flags);
    if (pattern === null) continue;
    applied[rule] = (applied[rule] ?? 0) + 1;
    for (let i = 0; i < TEXTS; i++) {
      const text = Array.from({ length: random(9) }, () => pick(['a', 'a', 'a', 'b', '1', ' ', '\n'])).join('');
      const [before, after] = [source, pattern].map((each) => RegexCore.match(new RegExp(each, flags), text));
      assert.deepEqual(after, before, JSON.stringify({ seed: SEED, source, pattern, flags, text }));
    }
  }
  t.diagnostic(JSON.stringify(applied));
  for (const rule of Object.keys(rules)) assert.ok(applied[rule] > 100, `${rule} was applied ${applied[rule]} times`);
});
