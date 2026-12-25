'use strict';

const test = require('node:test');
const { RegexCore, checkMatches, checkReplace, checkSplit } = require('../unit/native.js');

const ROUNDS = 50_000; // Per file.
// Repeat a failure with FUZZ_SEED=<seed from the message>.
const SEED = Number(process.env.FUZZ_SEED ?? Date.now() % 2 ** 32);

// Mulberry32, a small seeded random generator.
function randomizer(seed) {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

// \p{ASCII} rather than \p{L}, whose large table makes every pattern slow to
// compile. The unit tests cover \p{L}.
const ATOMS = ['a', 'b', 'c', '.', '\\w', '\\W', '\\d', '\\b', '\\B', '^', '$', '[ab]', '[^a]', '[]', '[^]', '😀', '[😀a]',
  '\\n', '\\1', '\\2', '\\k<n>', '\\u{1F600}', '\\p{ASCII}', '\\P{ASCII}', '[\\w--a]', '[\\w&&[ab]]', '\\ud83d', ''];
const QUANTIFIERS = ['*', '+', '?', '*?', '+?', '??', '{2}', '{1,2}', '{0}', '{0,1}?'];
const GROUPS = ['(', '(', '(?:', '(?<n>', '(?<m>', '(?=', '(?!', '(?<=', '(?<!'];
const LETTERS = ['a', 'b', 'c', 'A', '1', ' ', '\n', '😀', '\ud83d', '\ude00', 'é'];
const TEMPLATES = ['$', '$$', '$&', '$`', "$'", '$0', '$1', '$2', '$01', '$10', '$11', '$<n>', '$<m>', '$<x>', '$<', '>', '0', '-'];

// Compares RegexCore with JavaScript on random patterns, with `unicodeFlag`
// always set. Split over several files because those run in parallel.
function fuzz(name, unicodeFlag) {
  test(`agrees with JavaScript on random patterns, ${name} (seed ${SEED})`, () => compare(unicodeFlag));
}

function compare(unicodeFlag) {
  const random = randomizer(SEED);
  const pick = (list) => list[random(list.length)];
  const many = (list, most) => Array.from({ length: random(most + 1) }, () => pick(list)).join('');

  // The V8 in Node 24 accepts some patterns that use a name twice in the same
  // alternative, inside or after the first group, though the standard and
  // current browsers do not, and then its own methods disagree. So a name is
  // repeated only in another alternative. `outer` lists the names to avoid.
  const pattern = (depth, outer = []) => {
    const group = (used) => {
      const open = pick(GROUPS.filter((start) => !used.includes(start)));
      return `${open}${pattern(depth - 1, open.endsWith('>') ? [...used, open] : used)})`;
    };
    const sequence = () => {
      let source = '';
      for (let left = 1 + random(3); left > 0; left--) {
        const used = [...outer, ...(source.match(/\(\?<\w>/g) ?? [])];
        source += depth && random(3) === 0 ? group(used) : pick(ATOMS);
        if (random(3) === 0) source += pick(QUANTIFIERS);
      }
      return source;
    };
    return random(4) === 0 ? `${sequence()}|${sequence()}` : sequence();
  };

  let valid = 0;
  while (valid < ROUNDS) {
    const source = pattern(2);
    const flags = [...'gimsy'].filter(() => random(3) === 0).join('') + unicodeFlag;
    if (RegexCore.compile(source, flags).error) continue;
    valid++;
    const text = many(LETTERS, 10);
    const replacement = many(TEMPLATES, 4);
    const limit = pick([undefined, undefined, 0, 1, 2, 5]);
    try {
      checkMatches(source, flags, text);
      checkReplace(source, flags, text, replacement);
      checkSplit(source, flags, text, limit);
    } catch (error) {
      const failing = JSON.stringify({ seed: SEED, source, flags, text, replacement, limit });
      throw new Error(`Differs from JavaScript for ${failing}`, { cause: error });
    }
  }
}

module.exports = { fuzz, randomizer, SEED };
