'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { loadScripts } = require('../unit/helpers.js');
const { randomizer, SEED } = require('./fuzz.js');

const { RegexCore, RegexParse, CodeSnippets } = loadScripts(['RegexCore', 'RegexParse', 'RegexPort', 'CodeSnippets']);

const RANDOM_CASES = 4000;

// Runs each program with print() replaced, and gives back what it printed. A
// match is printed as its text and its groups.
const HARNESS = `
import json, sys
results = []
for code in json.load(sys.stdin.buffer):
    printed = []
    try:
        exec(code, {"print": lambda *values: printed.append(values)})
        results.append({"printed": printed})
    except Exception as error:
        results.append({"error": f"{type(error).__name__}: {error}"})
sys.stdout.write(json.dumps(results))
`;

const PYTHON = ['python3', 'python'].find((name) => {
  const { stdout } = spawnSync(name, ['-c', 'import sys; print(sys.version_info >= (3, 9))'], { encoding: 'utf8' });
  return stdout?.trim() === 'True';
});
// CI must not skip this without anyone noticing.
const options = { skip: PYTHON || process.env.CI ? false : 'Python 3.9 or later is not installed' };

function runPython(programs) {
  const { stdout, stderr, error } = spawnSync(PYTHON ?? 'python3', ['-I', '-W', 'error', '-c', HARNESS], {
    input: JSON.stringify(programs),
    encoding: 'utf8',
    maxBuffer: 2 ** 28,
  });
  assert.ok(stdout, error ?? stderr);
  return JSON.parse(stdout);
}

// What the Python program should print, worked out with JavaScript.
function expected({ source, flags, text, replacement, parsed }) {
  const regex = new RegExp(source, flags);
  const matches = regex.global ? [...text.matchAll(regex)] : [text.match(regex)].filter(Boolean);
  const { groupLabels: names } = parsed;
  const groups = (match) => match.slice(1).map((value) => value ?? null);
  const byName = (match) => Object.fromEntries(names.map((name, i) => [name, groups(match)[i]]));
  const named = names.length > 0 && names.every(Boolean);
  return [
    [text.search(regex) !== -1],
    ...matches.map((match) => [match[0], named ? byName(match) : groups(match)]),
    [text.replace(regex, replacement)],
    [text.split(regex).map((part) => part ?? null)],
  ];
}

function compare(cases) {
  const created = cases.map((each) => CodeSnippets.create('python', each));
  const results = runPython(created.map(({ code }) => code));
  results.forEach(({ printed, error }, i) => {
    const { source, flags, text, replacement } = cases[i];
    const about = JSON.stringify({ seed: SEED, source, flags, text, replacement });
    const { notes } = created[i];
    const has = (...kinds) => notes.some(({ kind }) => kinds.includes(kind));
    if (has('missing')) return;
    assert.equal(error, undefined, about);
    // Without a listed difference everything must be the same.
    if (!has('differs', 'check')) assert.deepEqual(printed, expected(cases[i]), about);
  });
  return created.filter(({ notes }) => notes.every(({ kind }) => kind === 'changed')).length;
}

const parse = (each) => ({ ...each, parsed: RegexParse.parse(each.source, each.flags) });

test('generated Python finds the same as JavaScript for usual patterns', options, () => {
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
  const cases = patterns.flatMap(([source, flags]) => ['', '[$&]', '$1\\$$', "<$`|$'>"].map((replacement) => parse({ source, flags, text, replacement })));
  assert.equal(compare(cases), cases.length, 'none of these has a difference');
});

test(`generated Python has no difference that is not listed (seed ${SEED})`, options, (t) => {
  const random = randomizer(SEED);
  const pick = (list) => list[random(list.length)];
  const many = (list, most) => Array.from({ length: random(most + 1) }, () => pick(list)).join('');
  const ATOMS = ['a', 'b', '1', '-', 'é', '😀', '.', '\\d', '\\w', '\\s', '\\W', '\\D', '\\b', '\\B', '^', '$', '[ab]', '[^a]', '[\\w-]', '[-a]', '[[a]',
    '[&&a]', '[]', '[^]', '\\/', '"', "'", '#', '\\n', '\\v', '\\0', '\\x61', '\\u0061', '\\cA', '{', '}', ']', 'a{,2}', '\\1', '\\2', '\\k<n>', '\\a', '\\u{61}',
    '\\u{1F600}', '\\p{L}', '[\\b]', '[é]', '[😀a]', '(?i:A)', '(?s:.)', '(?m:^)', '\\ud83d\\ude00', '\\141', '[a[b1]]'];
  const QUANTIFIERS = ['*', '+', '?', '*?', '+?', '??', '{2}', '{1,2}', '{0}'];
  const GROUPS = ['(', '(', '(?:', '(?<n>', '(?<m>', '(?=', '(?!', '(?<=', '(?<!'];
  const LETTERS = ['a', 'a', 'b', '1', '-', ' ', '\n', '_', 'A', 'é', '😀', '\r', '"', "'", '\\', '{'];
  const TEMPLATES = ['$&', '$1', '$2', '$<n>', '$$', '$', 'x', '0', '\\', '\\1', "'", '"', '\n', '$`', "$'"];
  const pattern = (depth) =>
    Array.from({ length: 1 + random(3) }, () => {
      const part = depth && random(4) === 0 ? `${pick(GROUPS)}${pattern(depth - 1)})` : pick(ATOMS);
      return part + (random(3) ? '' : pick(QUANTIFIERS));
    }).join('') + (random(6) ? '' : `|${pick(ATOMS)}`);

  const cases = [];
  while (cases.length < RANDOM_CASES) {
    const source = pattern(2);
    const flags = [...'gims'].filter((flag) => (flag === 'g' ? random(5) : !random(3))).join('') + pick(['', '', 'u', 'v']);
    if (RegexCore.compile(source, flags).error) continue;
    const each = parse({ source, flags, text: many(LETTERS, 8), replacement: many(TEMPLATES, 3) });
    if (each.parsed.tree) cases.push(each);
  }
  const same = compare(cases);
  t.diagnostic(`${same} of ${cases.length} without a difference`);
  assert.ok(same > RANDOM_CASES / 5);
});
