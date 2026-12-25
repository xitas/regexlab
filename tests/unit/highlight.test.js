'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { Highlight, RegexCore } = loadScripts(['Highlight', 'RegexCore']);

const find = (pattern, flags, text) => RegexCore.match(new RegExp(pattern, flags), text);

// Writes the ranges of each line as text: a match as [..], a group as
// <number:..>, and a line break inside a match as ↵.
function draw(text, marks) {
  const starts = Highlight.lineStarts(text);
  return starts.map((start, i) => {
    const end = i + 1 < starts.length ? starts[i + 1] - 1 : text.length;
    return drawRange(text, start, end, true, marks);
  });
}

function drawRange(text, start, end, endsLine, marks) {
  return Highlight.ranges(text, start, end, endsLine, marks)
    .map((range) => {
      if (range.match === undefined) return text.slice(range.start, range.end);
      const parts = range.parts.map((part) => {
        const piece = text.slice(part.start, part.end);
        return part.groups.length ? `<${part.groups.join(',')}:${piece}>` : piece;
      });
      return `[${parts.join('')}${range.newline ? '↵' : ''}]`;
    })
    .join('');
}

test('finds lines and rows', () => {
  assert.deepEqual(Highlight.lineStarts(''), [0]);
  assert.deepEqual(Highlight.lineStarts('a\n\nb\n'), [0, 2, 3, 5]);
  assert.deepEqual(Highlight.rowStarts('abcdef\n\nab', 4), [0, 4, 7, 8]);
  assert.deepEqual(Highlight.rowStarts('abcd\n', 4), [0, 5]);
  assert.deepEqual(Highlight.rowStarts('abc😀d', 4), [0, 3], 'a row never starts inside a character');
  assert.deepEqual([0, 1, 2, 9].map((offset) => Highlight.indexAt([0, 2, 3, 5], offset)), [0, 0, 1, 3]);
});

for (const [name, pattern, flags, text, expected] of [
  ['matches and text between them', 'b+', 'g', 'abbcb', ['a[bb]c[b]']],
  ['no matches', 'x', 'g', 'a\nb', ['a', 'b']],
  ['neighboring matches', 'a', 'g', 'aa', ['[a][a]']],
  ['groups with gaps', '(a)-(b)', 'g', 'a-b', ['[<1:a>-<2:b>]']],
  ['nested groups, outermost first', '(a(b)c)', '', 'abc', ['[<1:a><1,2:b><1:c>]']],
  ['a group exactly inside another', '((a))', '', 'a', ['[<1,2:a>]']],
  ['groups that took no part or are empty', '(a)?(b*)c', '', 'c', ['[c]']],
  ['a group reaching past the match', 'a(?=(b))', '', 'ab', ['[a]b']],
  ['a group before the match', '(?<=(a))b', '', 'ab', ['a[b]']],
  ['zero-length matches', '', 'g', 'ab', ['[]a[]b[]']],
  ['zero-length matches on empty lines', '^', 'gm', 'a\n\nb', ['[]a', '[]', '[]b']],
  ['zero-length matches at line ends', '$', 'gm', 'a\n', ['a[]', '[]']],
  ['a match over several lines', 'b\\n\\nc', '', 'ab\n\ncd', ['a[b↵]', '[↵]', '[c]d']],
  ['a match that starts with a line break', '\\nb', '', 'a\nb', ['a[↵]', '[b]']],
  ['a match that ends with a line break', 'a\\n', 'g', 'a\nb', ['[a↵]', 'b']],
  ['a group over several lines', '(a\\nb)', '', 'a\nb', ['[<1:a>↵]', '[<1:b>]']],
  ['whole emoji with u', '.', 'gu', 'a😀', ['[a][😀]']],
  ['emoji matched in halves', '.', 'g', '😀b', ['[][😀][b]']],
  ['zero-length matches inside an emoji', '', 'g', '😀', ['[][]😀[]']],
]) {
  test(`draws ${name}`, () => assert.deepEqual(draw(text, find(pattern, flags, text)), expected));
}

test('draws part of a line as it draws the whole', () => {
  const text = 'xabcabcx';
  const marks = find('a(b)c|', 'g', text);
  const whole = drawRange(text, 0, 8, true, marks);
  assert.equal(whole, '[]x[a<1:b>c][a<1:b>c][]x[]');
  // A match cut in two is drawn in both rows; a zero-length one only once.
  assert.equal(drawRange(text, 0, 4, false, marks) + drawRange(text, 4, 8, true, marks), whole);
  assert.equal(drawRange(text, 0, 3, false, marks), '[]x[a<1:b>]');
  assert.equal(drawRange(text, 3, 8, true, marks), '[c][a<1:b>c][]x[]');
});

test('ranges never overlap and always cover the text', () => {
  const text = 'a😀b\n\n😀😀ab1\n';
  for (const [pattern, flags] of [['', 'g'], ['.', 'g'], ['.', 'gu'], ['(.)(.)?', 'gs'], ['[^]{3}', 'g'], ['(\\w|(?=(.)))', 'g']]) {
    const marks = find(pattern, flags, text);
    assert.equal(draw(text, marks).join('\n').replace(/<[\d,]+:|[[\]>↵]/g, ''), text, pattern);
  }
});

test('follows an edit until new matches arrive', () => {
  const text = 'a1 a2 a3';
  const marks = find('a(\\d)', 'g', text);
  const edit = (start, oldEnd, added, current = 2) => {
    const next = text.slice(0, start) + added + text.slice(oldEnd);
    const shifted = Highlight.shift(marks, current, start, oldEnd, start + added.length);
    return [...draw(next, shifted.marks), shifted.current];
  };
  assert.deepEqual(edit(0, 0, 'xx'), ['xx[a<1:1>] [a<1:2>] [a<1:3>]', 2]);
  assert.deepEqual(edit(2, 2, 'x'), ['[a<1:1>]x [a<1:2>] [a<1:3>]', 2]);
  assert.deepEqual(edit(4, 4, 'x'), ['[a<1:1>] ax2 [a<1:3>]', 1]);
  assert.deepEqual(edit(4, 4, 'x', 1), ['[a<1:1>] ax2 [a<1:3>]', -1]);
  assert.deepEqual(edit(1, 7, ''), ['a3', -1]);
  assert.deepEqual(marks.positions.length, 12, 'the original stays as it was');
});

test('marks the replaced parts of a new text', () => {
  const replaced = (pattern, flags, text, replacement) => {
    const result = RegexCore.replace(new RegExp(pattern, flags), text, replacement);
    return draw(result.text, Highlight.replacementMarks(result));
  };
  assert.deepEqual(replaced('b', 'g', 'abcb', 'XY'), ['a[XY]c[XY]']);
  assert.deepEqual(replaced('b', '', 'abcb', '$&$&'), ['a[bb]cb']);
  assert.deepEqual(replaced('b', 'g', 'abc', ''), ['a[]c']);
  assert.deepEqual(replaced(' ', 'g', 'a b', '\n'), ['a[↵]', 'b']);
  assert.deepEqual(replaced('', 'gu', '😀', '-'), ['[-]😀[-]']);
});

test('tells line endings apart', () => {
  const texts = ['', 'a', 'a\nb', 'a\r\nb\r\n', 'a\rb', 'a\r\nb\n', 'a\rb\n', 'a\r\r\n'];
  assert.deepEqual(texts.map(Highlight.lineEndings), ['lf', 'lf', 'lf', 'crlf', 'cr', 'mixed', 'mixed', 'mixed']);
});

test('draws matches of a CRLF text on the same text with LF', () => {
  const text = 'foo\r\n\r\nbar\r\n';
  const drawn = (pattern, flags) => {
    const marks = find(pattern, flags, text);
    return draw(text.replaceAll('\r\n', '\n'), Highlight.withoutReturns(marks, text));
  };
  assert.deepEqual(drawn('(o+)$', 'gm'), ['f[<1:oo>]', '', 'bar', '']);
  assert.deepEqual(drawn('\\w+\\r\\n', 'g'), ['[foo↵]', '', '[bar↵]', '']);
  assert.deepEqual(drawn('\\n', 'g'), ['foo[↵]', '[↵]', 'bar[↵]', '']);
  assert.deepEqual(drawn('o(\\r)', 'g'), ['fo[o]', '', 'bar', '']);
  assert.deepEqual(drawn('(x)?b', 'g'), ['foo', '', '[b]ar', '']);
  // $ matches before \r and again before \n; both are at the end of the line.
  assert.deepEqual(drawn('$', 'gm'), ['foo[][]', '[][]', 'bar[][]', '[]']);
});

test('gives each group one tint, shared by groups with the same name', () => {
  const marks = { groupLabels: ['a', null, 'a', null, null, null, null] };
  assert.deepEqual([1, 2, 3, 4, 7].map((group) => Highlight.tint(marks, group)), [1, 2, 1, 4, 1]);
});
