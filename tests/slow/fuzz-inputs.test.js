'use strict';

// Damages links, exported files and text files at random. Reading them must
// give a valid result or a clear refusal, and nothing else.
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { loadScripts, fakeStorage } = require('../unit/helpers.js');
const { randomizer, SEED } = require('./fuzz.js');

const { Library, Share, TextFiles } = loadScripts(['Library', 'Share', 'TextFiles']);

const LINKS = 6000;
const IMPORTS = 20_000;
const FILES = 20_000;

const WORK = { pattern: '(?<n>\\d+)', flags: 'gi', replacement: '$<n>', tests: [{ text: 'a1', match: true, whole: false }], text: 'a1\nb2' };
const VALUES = [null, true, 0, -1, 1e400, '', 'g', 'gg', 'x'.repeat(101), [], [[]], {}, { text: 1 }, { __proto__: null, toString: 1 }];

const random = randomizer(SEED);
const pick = (list) => list[random(list.length)];

// Replaces, removes or adds one value somewhere inside.
function change(value) {
  if (value === null || typeof value !== 'object' || random(4) === 0) return pick(VALUES);
  const copy = Array.isArray(value) ? [...value] : { ...value };
  const key = pick([...Object.keys(copy), 'extra', '__proto__']);
  if (random(4) === 0) delete copy[key];
  else Object.defineProperty(copy, key, { value: change(copy[key]), enumerable: true, configurable: true, writable: true });
  return copy;
}

function damage(bytes) {
  const copy = Buffer.from(bytes);
  for (let i = 1 + random(3); i > 0; i--) copy[random(copy.length)] = random(256);
  return pick([copy, copy.subarray(0, random(copy.length)), Buffer.concat([copy, copy.subarray(random(copy.length))])]);
}

function checkWork(work) {
  assert.equal(Library.checkWork(work), null);
  assert.ok(work.text === undefined || typeof work.text === 'string');
}

test(`damaged links open nothing (seed ${SEED})`, async (t) => {
  const link = Buffer.from(await Share.encode(WORK), 'base64url');
  const json = JSON.parse(zlib.inflateRawSync(link.subarray(5)));
  let opened = 0;
  const open = async (data) => {
    try {
      checkWork(await Share.decode(data));
      opened++;
    } catch (error) {
      assert.match(error.message, /^This shared link (is damaged or incomplete|was made by a newer version of RegexLab)\.$/, data);
    }
  };
  for (let i = 0; i < LINKS; i++) {
    if (i % 2) await open(damage(link).toString('base64url'));
    else {
      // A correct link around wrong contents.
      const bytes = Buffer.from(JSON.stringify(change(json)) ?? 'null');
      const head = Buffer.alloc(5, 1);
      head.writeUInt32BE(zlib.crc32(bytes), 1);
      await open(Buffer.concat([head, zlib.deflateRawSync(bytes)]).toString('base64url'));
    }
  }
  t.diagnostic(`${opened} of ${LINKS} still valid`);
  assert.ok(opened > 0 && opened < LINKS / 2);
});

test(`damaged exports are imported whole or not at all (seed ${SEED})`, (t) => {
  const storage = fakeStorage();
  const library = Library.create(() => storage);
  library.add('One', WORK);
  library.add('Two', { ...WORK, text: undefined });
  const file = library.exportFile();
  const bytes = Buffer.from(file);
  const before = storage.items.get(Library.KEY);
  let imported = 0;
  for (let i = 0; i < IMPORTS; i++) {
    const text = i % 2 ? damage(bytes).toString() : (JSON.stringify(change(JSON.parse(file))) ?? '');
    const { count, error } = library.importFile(text);
    if (error) {
      assert.equal(typeof error, 'string');
      assert.equal(storage.items.get(Library.KEY), before);
      continue;
    }
    imported++;
    const entries = library.list();
    assert.equal(entries.length, 2 + count);
    assert.equal(library.damaged(), false);
    entries.forEach(checkWork);
    storage.items.set(Library.KEY, before);
  }
  t.diagnostic(`${imported} of ${IMPORTS} still valid`);
  assert.ok(imported > 0 && imported < IMPORTS / 2);
  assert.equal({}.extra, undefined);
});

test(`any bytes are read as a text or refused (seed ${SEED})`, () => {
  const starts = [[], [0xef, 0xbb, 0xbf], [0xff, 0xfe], [0xfe, 0xff], [0x50, 0x4b, 3, 4], [...Buffer.from('plain é 😀\r\n')], [...Buffer.from('ab', 'utf16le')]];
  for (let i = 0; i < FILES; i++) {
    const high = pick([256, 256, 128, 2]);
    const bytes = Uint8Array.from([...pick(starts), ...Array.from({ length: random(60) }, () => random(high))]);
    const result = TextFiles.decode(bytes);
    if (result.ok) assert.ok(typeof result.text === 'string' && result.encoding);
    else assert.match(result.message, /^looks like /);
  }
});
