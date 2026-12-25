'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { TextFiles } = loadScripts(['TextFiles']);

const bytes = (...parts) => Uint8Array.from(parts.flatMap((part) => (typeof part === 'string' ? [...Buffer.from(part)] : part)));
const utf16be = (text) => [...Buffer.from(text, 'utf16le').swap16()];

for (const [name, input, text, encoding, note] of [
  ['an empty file', bytes(), '', 'UTF-8', /^$/],
  ['UTF-8', bytes('añ😀\r\n'), 'añ😀\r\n', 'UTF-8', /^$/],
  ['UTF-8 with a mark', bytes([0xef, 0xbb, 0xbf], 'añ'), 'añ', 'UTF-8', /^$/],
  ['UTF-16 LE with a mark', bytes([0xff, 0xfe], [...Buffer.from('añ😀', 'utf16le')]), 'añ😀', 'UTF-16 LE', /^$/],
  ['UTF-16 BE with a mark', bytes([0xfe, 0xff], utf16be('añ😀')), 'añ😀', 'UTF-16 BE', /^$/],
  ['UTF-16 without a mark', bytes([...Buffer.from('plain text', 'utf16le')]), 'plain text', 'UTF-16 LE', /without a byte order mark/],
  ['Windows-1252', bytes('caf', [0xe9], ' ', [0x80]), 'café €', 'Windows-1252', /not valid UTF-8/],
  ['UTF-8 with a broken byte', bytes('é é é ', [0xff]), 'é é é \ufffd', 'UTF-8', /1 character could not be read/],
]) {
  test(`reads ${name}`, () => {
    const result = TextFiles.decode(input);
    assert.equal(result.ok, true);
    assert.equal(result.text, text);
    assert.equal(result.encoding, encoding);
    assert.match(result.note, note);
  });
}

test('refuses binary files and says what they look like', () => {
  assert.match(TextFiles.decode(bytes([0x89], 'PNG\r\n')).message, /a PNG image/);
  assert.match(TextFiles.decode(bytes('%PDF-1.7')).message, /a PDF document/);
  assert.match(TextFiles.decode(bytes('a', [0], 'b', [0, 0, 1])).message, /binary file/);
});

test('writes sizes for people', () => {
  assert.deepEqual([1, 999, 12_345, 1_250_000].map(TextFiles.formatSize), ['1 byte', '999 bytes', '12 KB', '1.3 MB']);
});
