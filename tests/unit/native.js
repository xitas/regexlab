'use strict';

const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { RegexCore } = loadScripts(['RegexCore']);

// What JavaScript itself finds, using neither the d flag nor RegexCore.
function nativeMatches(pattern, flags, text) {
  if (/[gy]/.test(flags)) {
    const all = new RegExp(pattern, flags.includes('g') ? flags : `${flags}g`);
    return [...text.matchAll(all)];
  }
  const first = new RegExp(pattern, flags).exec(text);
  return first ? [first] : [];
}

const textOf = (group) => group?.text;

// Checks every match, and that every reported position holds the right text.
function checkMatches(pattern, flags, text) {
  const { regex, error } = RegexCore.compile(pattern, flags);
  assert.equal(error, undefined);
  const result = RegexCore.match(regex, text);
  const expected = nativeMatches(pattern, flags, text);
  assert.equal(result.count, expected.length);
  assert.equal(result.groupLabels.length, result.groupCount);
  const matches = expected.map((native, i) => {
    const match = RegexCore.readMatch(result, text, i);
    assert.equal(match.index, native.index);
    assert.equal(match.end, native.index + native[0].length);
    assert.equal(match.text, native[0]);
    assert.deepEqual(match.groups.map(textOf), native.slice(1));
    assert.deepEqual(
      Object.entries(match.named).map(([name, group]) => [name, textOf(group)]),
      Object.entries(native.groups ?? {}),
    );
    // The labels must name the right group numbers.
    for (const [name, group] of Object.entries(match.named)) {
      const same = match.groups.filter((_, g) => result.groupLabels[g] === name);
      assert.ok(same.length > 0, name);
      assert.deepEqual(same.find(Boolean), group);
    }
    for (const group of [...match.groups, ...Object.values(match.named)]) {
      if (group) assert.equal(text.slice(group.index, group.end), group.text);
    }
    return match;
  });
  return { result, matches };
}

function checkReplace(pattern, flags, text, replacement) {
  const { regex } = RegexCore.compile(pattern, flags);
  const result = RegexCore.replace(regex, text, replacement);
  assert.equal(result.text, text.replace(new RegExp(pattern, flags), replacement));

  // The text around the replacements must be the text around the matches.
  const matches = flags.includes('g')
    ? nativeMatches(pattern, flags, text)
    : [new RegExp(pattern, flags).exec(text)].filter(Boolean);
  assert.equal(result.count, matches.length);
  const outside = (whole, spans) => {
    const ends = [0, ...spans.map(([, end]) => end)];
    return ends.map((end, i) => whole.slice(end, spans[i]?.[0]));
  };
  const spans = matches.map((_, i) => [result.positions[2 * i], result.positions[2 * i + 1]]);
  assert.deepEqual(
    outside(result.text, spans),
    outside(text, matches.map((match) => [match.index, match.index + match[0].length])),
  );
  return { result, texts: spans.map(([start, end]) => result.text.slice(start, end)) };
}

function checkSplit(pattern, flags, text, limit) {
  const { regex } = RegexCore.compile(pattern, flags);
  const result = RegexCore.split(regex, text, limit);
  assert.deepEqual(result.parts, text.split(new RegExp(pattern, flags), limit));
  return result;
}

module.exports = { RegexCore, checkMatches, checkReplace, checkSplit };
