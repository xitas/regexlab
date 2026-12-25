'use strict';

const { loadScripts } = require('../unit/helpers.js');
const { randomizer } = require('../slow/fuzz.js');

const { RegexCore, RegexParse } = loadScripts(['RegexCore', 'RegexParse']);

const parse = (each) => ({ ...each, parsed: RegexParse.parse(each.source, each.flags) });

// Patterns as people write them, none with a difference in Python.
function usualCases() {
  const text = 'Order 12-345 on 2026-12-24 costs $5.00, "it\'s" a\\b/c\nMail ann@example.org and bob@example.com now\n';
  const patterns = [
    ['\\d+', 'g'],
    ['\\d+', ''],
    ['(?<year>\\d{4})-(?<month>\\d\\d)-(?<day>\\d\\d)', 'g'],
    ['(?<user>[a-z]+)@([\\w-]+\\.)+[a-z]{2,}', 'gi'],
    ['\\b[A-Z][a-z]*\\b', 'g'],
    ['order (\\d+)-(\\d+)', 'i'],
    ['"[\\w\' ]*"|\'', 'g'],
    ['\\$\\d+(?:\\.\\d\\d)?', 'g'],
    ['a\\\\b/c$', 'g'],
    ['now$', 'g'],
    ['now\\n$', 'g'],
    ['(\\w)\\1', 'g'],
    ['(?<=\\$)\\d', 'g'],
    ['\\d(?!\\d)', 'g'],
    ['[-/\\\\]', 'g'],
  ];
  return patterns.flatMap(([source, flags]) => ['', '[$&]', '$1\\$$', "<$`|$'>"].map((replacement) => parse({ source, flags, text, replacement })));
}

function randomCases(count, seed) {
  const random = randomizer(seed);
  const pick = (list) => list[random(list.length)];
  const many = (list, most) => Array.from({ length: random(most + 1) }, () => pick(list)).join('');
  const ATOMS = ['a', 'b', '1', '-', 'é', '😀', '.', '\\d', '\\w', '\\s', '\\W', '\\D', '\\S', '\\b', '\\B', '^', '$', '$', '[ab]', '[^a]', '[a-c1]',
    '[\\w-]', '[-a]', '[a\\-b]', '[[a]', '[&&a]', '[]', '[^]', '\\/', '/', '"', "'", '`', '#', '~', '\\n', '\\t', '\\r', '\\v', '\\0', '\\x61',
    '\\u0061', '\\cA', '{', '}', ']', 'a{,2}', '\\1', '\\2', '\\k<n_1>', '\\-', '\\.', '\\@', '\\a', '\\u{61}', '\\u{1F600}', '\\p{L}', '\\p{Lu}',
    '\\P{L}', '\\p{Letter}', '\\p{Script=Greek}', '\\p{ASCII}', '[\\p{L}1]', '[\\b]', '[é]', '[😀a]', '[a^]', '(?i:A)', '(?s:.)', '(?m:^)',
    '(?-i:a)', '\\ud83d\\ude00', ' ', '\\w\\b', 'ab', '\\141', '[\\d--1]', '[\\w&&[ab]]', '[a[b1]]', '[\\s\\S]'];
  const QUANTIFIERS = ['*', '+', '?', '*?', '+?', '??', '{2}', '{1,2}', '{0}', '{1,}?'];
  const GROUPS = ['(', '(', '(?:', '(?<n_1>', '(?<m>', '(?=', '(?!', '(?<=', '(?<!'];
  const SIMPLE = ['a', 'a', 'b', '1', '-', ' ', '_', 'A', '"', '/'];
  const SPECIAL = [...SIMPLE, '\n', 'é', '😀', '\r', '\u00a0', '\u0085', "'", 'α', '`', '$', '\\', '\0', '\x01', '{', '#', '~'];
  const TEMPLATES = ['$&', '$1', '$2', '$<n_1>', '$<m>', '$$', '$', 'x', '0', '1', '\\', '\\1', '$0', '${1}', "'", '"', '`', '\n', '$_', '{', 'é', '$`', "$'"];
  const pattern = (depth) =>
    Array.from({ length: 1 + random(3) }, () => {
      const part = depth && random(4) === 0 ? `${pick(GROUPS)}${pattern(depth - 1)})` : pick(ATOMS);
      return part + (random(3) ? '' : pick(QUANTIFIERS));
    }).join('') + (random(6) ? '' : `|${pattern(0)}`);

  const cases = [];
  while (cases.length < count) {
    const source = pattern(2);
    const flags = [...'gims'].filter((flag) => (flag === 'g' ? random(6) : !random(3))).join('') + pick(['', '', 'u', 'v']) + (random(12) ? '' : 'y');
    if (RegexCore.compile(source, flags).error) continue;
    const each = parse({ source, flags, text: many(random(2) ? SIMPLE : SPECIAL, 8), replacement: many(TEMPLATES, 3) });
    if (each.parsed.tree) cases.push(each);
  }
  return cases;
}

module.exports = { usualCases, randomCases };
