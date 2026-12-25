'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const zlib = require('node:zlib');
const { loadScripts } = require('./helpers.js');

const { Share } = loadScripts(['Library', 'Share']);

const WORK = {
  pattern: '(?<n>\\d+)/"😀\ud83d',
  flags: 'giv',
  replacement: '$<n>\n',
  tests: [{ text: '', match: true, whole: true }, { text: '\0\r\n', match: false, whole: false }],
  text: '\ufeffa\r\nb\u2028',
};
const PAGE = 'https://example.org/regexlab/?a=1#old';

// Data as encode() makes it, but from any bytes.
function pack(content, { version = 1, crc, compress = zlib.deflateRawSync } = {}) {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(typeof content === 'string' ? content : JSON.stringify(content));
  const head = Buffer.alloc(5);
  head[0] = version;
  head.writeUInt32BE(crc ?? zlib.crc32(bytes), 1);
  return Buffer.concat([head, compress(bytes)]).toString('base64url');
}

test('a link holds everything and reads back the same', async () => {
  const { link, text } = await Share.create(PAGE, WORK);
  assert.equal(text, true);
  assert.match(link, /^https:\/\/example\.org\/regexlab\/#s1=[\w-]+$/);
  assert.deepEqual(await Share.decode(Share.fromHash(new URL(link).hash)), WORK);

  const { text: _, ...without } = WORK;
  assert.deepEqual(await Share.decode(await Share.encode(without)), without);
});

test('uses the version byte, CRC-32 and format of Text Diff’s links', async () => {
  const bytes = Buffer.from(await Share.encode({ ...WORK, text: undefined }), 'base64url');
  const json = zlib.inflateRawSync(bytes.subarray(5));
  assert.equal(bytes[0], 1);
  assert.equal(bytes.readUInt32BE(1), zlib.crc32(json));
  assert.deepEqual(Object.keys(JSON.parse(json)), ['p', 'f', 'r', 't']);
});

test('a link from a file on disk points to the public page', async () => {
  const { link } = await Share.create('file:///C:/Users/someone/index.html', WORK);
  assert.ok(link.startsWith('https://xitas.github.io/regexlab/#s1='));
  assert.ok(!link.includes('someone'));
});

test('leaves out a text that is too long, or says that nothing fits', async () => {
  // Random characters, so that compressing does not help.
  const noise = randomBytes(30_000).toString('base64');
  const { link, text } = await Share.create(PAGE, { ...WORK, text: noise });
  assert.equal(text, false);
  assert.ok(link.length <= Share.MAX_LINK);
  assert.equal((await Share.decode(link.split('#s1=')[1])).text, undefined);
  assert.deepEqual(await Share.create(PAGE, { ...WORK, text: 'short', replacement: noise }), { tooLong: true });
  assert.equal((await Share.create(PAGE, { ...WORK, text: 'x'.repeat(3 * 1024 * 1024) })).text, false);
});

test('finds the data in an address', () => {
  assert.equal(Share.fromHash('#s1=abc'), 'abc');
  for (const hash of ['', '#', '#s2=abc', '#xs1=abc', 's1=abc']) assert.equal(Share.fromHash(hash), null);
});

test('refuses anything damaged or made up', async () => {
  const good = { p: 'a', f: 'g', r: '', t: [['a', 1, 0]], x: 'text' };
  assert.equal((await Share.decode(pack(good))).pattern, 'a');
  const data = pack(good);
  const bad = {
    empty: '',
    short: data.slice(0, 6),
    'cut off': data.slice(0, -3),
    'with other characters': `${data.slice(0, 10)}+${data.slice(11)}`,
    'with padding': `${data}==`,
    'with a space': `${data} `,
    changed: data.slice(0, 12) + (data[12] === 'A' ? 'B' : 'A') + data.slice(13),
    'wrong checksum': pack(good, { crc: 1 }),
    'other compression': pack(good, { compress: zlib.gzipSync }),
    'a bomb': pack(Buffer.alloc(20 * 1024 * 1024)),
    'over 32,000 characters': 'A'.repeat(32_001),
    'not UTF-8': pack(Buffer.from([0x22, 0xff, 0x22])),
    'not JSON': pack('{'),
    null: pack('null'),
    'a list': pack([good]),
    'unknown field': pack({ ...good, z: 1 }),
    '__proto__': pack('{"p":"a","f":"g","r":"","t":[],"__proto__":{}}'),
    'no pattern': pack({ ...good, p: undefined }),
    'pattern number': pack({ ...good, p: 1 }),
    'bad flags': pack({ ...good, f: 'gg' }),
    'text list': pack({ ...good, x: ['a'] }),
    'text null': pack({ ...good, x: null }),
    'bad test': pack({ ...good, t: [['a', true, 0]] }),
    'test too long': pack({ ...good, t: [['a'.repeat(10_001), 1, 0]] }),
    'too many tests': pack({ ...good, t: Array(201).fill(['a', 1, 0]) }),
  };
  for (const [name, value] of Object.entries(bad)) {
    await assert.rejects(Share.decode(value), { message: Share.DAMAGED }, name);
  }
  await assert.rejects(Share.decode(pack(good, { version: 2 })), /newer version/);
});
