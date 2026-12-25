'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('../unit/helpers.js');
const { randomizer, SEED } = require('./fuzz.js');

const { RegexCore, RegexParse, RegexExplain, RegexSlow } = loadScripts(['RegexCore', 'RegexParse', 'RegexExplain', 'RegexSlow']);

const ROUNDS = 60_000; // Per set of flags.

// Pieces of patterns, right and wrong ones.
const PIECES = ['a', 'b', 'é', '😀', '\n', '1', '0', '8', '-', '^', '$', '.', '|', '(', ')', '(?:', '(?=', '(?!', '(?<=', '(?<!', '(?<n>', '(?<m>',
  '(?<\\u0061>', '(?<\\u{62}>', '(?i:', '(?-s:', '(?i-m:', '(?', '<', '>', '[', '[^', ']', '{', '}', '{2}', '{1,2}', '{2,1}', '{1,}', '{,2}', ',', '*',
  '+', '?', '\\', '\\d', '\\W', '\\b', '\\B', '\\k<n>', '\\k<x>', '\\k', '\\1', '\\2', '\\0', '\\07', '\\8', '\\c', '\\cA', '\\c1', '\\x', '\\x41', '\\u',
  '\\u0041', '\\u{41}', '\\u{110000}', '\\ud83d', '\\ude00', '\\p{L}', '\\P{Lu}', '\\p{Nope}', '\\p', '\\p{RGI_Emoji}', '\\P{RGI_Emoji}', '\\q{ab|c}',
  '\\q{a}', '\\q{', '&&', '--', '&', '!!', '/', '\\/', '\\-', '\\&', '\\_', '=', '\\\n'];

function native(source, flags) {
  try {
    return { regex: new RegExp(source, flags) };
  } catch (error) {
    return { error };
  }
}

// Everything that a valid pattern's result promises.
function checkTree(source, flags, parsed) {
  let at = 0;
  for (const token of parsed.tokens) {
    assert.equal(token.start, at, 'tokens cover the pattern without gaps');
    assert.ok(token.end > token.start);
    at = token.end;
  }
  assert.equal(at, source.length);
  RegexParse.walk(parsed.tree, (node, parent) => {
    assert.ok(node.start <= node.end);
    if (parent) assert.ok(node.start >= parent.start && node.end <= parent.end, `${node.type} is inside ${parent.type}`);
  });
  for (const { open, close } of parsed.brackets) assert.ok(open.end <= close.start);
  const { groupLabels } = RegexCore.match(new RegExp(source, flags), '');
  assert.deepEqual(parsed.groupLabels, groupLabels);

  const checkItems = (items, start, end) => {
    for (const item of items) {
      assert.ok(item.text && !/undefined|null,|NaN/.test(item.text), item.text);
      assert.ok(item.start >= start && item.end <= end);
      if (item.children) checkItems(item.children, item.start, item.end);
    }
  };
  checkItems(RegexExplain.pattern(parsed.tree), 0, source.length);
  // Not find(), which hides mistakes from the page.
  RegexSlow.scan(flags, parsed.tree);
}

function fuzzParser(flags) {
  test(`the parser agrees with JavaScript, flags "${flags}" (seed ${SEED})`, (t) => {
    const random = randomizer(SEED);
    let valid = 0;
    let skipped = 0;
    for (let round = 0; round < ROUNDS; round++) {
      const source = Array.from({ length: 1 + random(9) }, () => PIECES[random(PIECES.length)]).join('');
      const { regex, error } = native(source, flags);
      const parsed = RegexParse.parse(source, flags);
      // The V8 in Node 24 accepts some patterns that use a name twice, though
      // the standard and current browsers do not.
      if (regex && /already named/.test(parsed.error?.message)) {
        skipped++;
        continue;
      }
      try {
        assert.equal(Boolean(parsed.tree), Boolean(regex), parsed.error?.message ?? error?.message);
        if (regex) {
          valid++;
          checkTree(source, flags, parsed);
        } else {
          const { start, end, message } = parsed.error;
          assert.ok(message && start >= 0 && start < end && end <= source.length, 'an error has a position');
        }
      } catch (failure) {
        throw new Error(`Wrong for ${JSON.stringify({ seed: SEED, source, flags })}`, { cause: failure });
      }
    }
    assert.ok(valid > ROUNDS / 20, `only ${valid} valid patterns`);
    t.diagnostic(`${valid} valid of ${ROUNDS}, ${skipped} skipped`);
  });
}

module.exports = { fuzzParser };
