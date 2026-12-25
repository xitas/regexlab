'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts, fakeStorage } = require('./helpers.js');

const { Library } = loadScripts(['Library']);

const WORK = { pattern: 'a+', flags: 'gi', replacement: '$&', tests: [{ text: 'aa', match: true, whole: false }], text: 'aa\r\nb' };

function load(stored) {
  const storage = fakeStorage(stored);
  let time = 0;
  let id = 0;
  const library = Library.create(() => storage, { now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, time++)).toISOString(), newId: () => `id${++id}` });
  return { library, storage, names: () => library.list().map(({ name }) => name) };
}

test('saves under one regexlab. key, and changes, copies and deletes', () => {
  const { library, storage, names } = load();
  const { entry } = library.add('  Letters ', { ...WORK, extra: 1 });
  assert.deepEqual(entry, { id: 'id1', name: 'Letters', ...WORK, created: '2026-01-01T00:00:00.000Z', updated: '2026-01-01T00:00:01.000Z' });
  assert.deepEqual([...storage.items.keys()], ['regexlab.patterns']);
  assert.deepEqual(library.get('id1'), entry);

  const saved = library.save('id1', { ...WORK, pattern: 'b', text: undefined }).entry;
  assert.deepEqual([saved.pattern, saved.name, 'text' in saved, saved.created], ['b', 'Letters', false, entry.created]);
  assert.ok(saved.updated > entry.updated);

  assert.equal(library.duplicate('id1').entry.name, 'Letters (2)');
  assert.equal(library.duplicate('id2').entry.name, 'Letters (3)');
  assert.equal(library.add('Letters', WORK).entry.name, 'Letters (4)');
  assert.equal(library.rename('id1', 'Letters (2)').entry.name, 'Letters (3)'.replace('3', '5'));
  assert.equal(library.rename('id1', 'Words').entry.name, 'Words');
  assert.equal(library.rename('id1', 'Words').entry.name, 'Words', 'its own name is free');
  assert.deepEqual(names(), ['Letters (4)', 'Words', 'Letters (2)', 'Letters (3)']);

  const removed = library.remove('id1');
  assert.equal(library.get('id1'), undefined);
  assert.equal(library.restore(removed).entry.id, 'id1');
  assert.deepEqual(names(), ['Letters (4)', 'Words', 'Letters (2)', 'Letters (3)']);
  assert.match(library.save('gone', WORK).error, /no longer saved/);
});

test('a long name keeps its number', () => {
  const { library } = load();
  const long = 'x'.repeat(100);
  library.add(long, WORK);
  assert.equal(library.add(long, WORK).entry.name, `${'x'.repeat(96)} (2)`);
});

test('works on what is stored now, so two windows do not undo each other', () => {
  const { library, storage, names } = load();
  library.add('One', WORK);
  const other = Library.create(() => storage, { newId: () => 'other' });
  other.add('Two', WORK);
  library.add('Three', WORK);
  assert.deepEqual(names(), ['Three', 'Two', 'One']);
});

test('changes nothing when storage is full or turned off, and says so', () => {
  const { library, storage, names } = load();
  library.add('One', WORK);
  storage.setItem = () => {
    throw new Error('quota');
  };
  assert.equal(library.add('Two', WORK).error, Library.FULL);
  assert.equal(library.remove('id1').error, Library.FULL);
  assert.deepEqual(names(), ['One']);

  const blocked = Library.create(() => {
    throw new Error('blocked');
  });
  assert.deepEqual(blocked.list(), []);
  assert.equal(blocked.add('One', WORK).error, Library.FULL);
});

test('puts what it cannot read aside before saving', () => {
  const broken = load({ 'regexlab.patterns': '{oops' });
  assert.deepEqual(broken.library.list(), []);
  assert.equal(broken.library.damaged(), true);
  broken.library.add('One', WORK);
  assert.equal(broken.storage.items.get('regexlab.patterns-damaged'), '{oops');
  assert.equal(broken.library.damaged(), false);

  const good = load();
  good.library.add('Good', WORK);
  const stored = JSON.parse(good.storage.items.get(Library.KEY));
  stored.patterns.push({ id: 'x', name: 5 });
  const partly = load({ [Library.KEY]: JSON.stringify(stored) });
  assert.deepEqual([partly.names(), partly.library.damaged()], [['Good'], true]);
});

test('exports and imports, giving taken names a number', () => {
  const { library, names } = load();
  library.add('One', WORK);
  library.add('Two', { ...WORK, text: undefined });
  const file = library.exportFile();
  assert.deepEqual(Object.keys(JSON.parse(file)), ['app', 'version', 'patterns']);
  assert.ok(!file.includes('"id"'));

  const fresh = load();
  assert.deepEqual(fresh.library.importFile(`\ufeff${file}`), { count: 2, renamed: 0 });
  const plain = ({ id, ...entry }) => entry;
  assert.deepEqual(fresh.library.list().map(plain), library.list().map(plain));

  assert.deepEqual(library.importFile(file), { count: 2, renamed: 2 });
  assert.deepEqual(names(), ['Two (2)', 'One (2)', 'Two', 'One']);
});

test('refuses bad and hostile files as a whole', () => {
  const { library } = load();
  library.add('One', WORK);
  const good = JSON.parse(library.exportFile());
  const refuse = (file, reason) => {
    const { error } = library.importFile(typeof file === 'string' ? file : JSON.stringify(file));
    assert.match(error ?? 'imported', reason, JSON.stringify(file).slice(0, 200));
    assert.equal(library.list().length, 1);
  };
  for (const file of ['', 'null', '[]', '5', '{"patterns":[]}', 'function(){}', { ...good, app: 'Other' }, { ...good, patterns: {} }]) refuse(file, /not a file with exported/);
  refuse({ ...good, version: 2 }, /newer version/);
  refuse({ ...good, extra: 1 }, /not known/);
  refuse('{"app":"RegexLab","version":1,"patterns":[],"__proto__":{"a":1}}', /not known/);
  refuse(' '.repeat(Library.MAX_FILE + 1), /5 MB/);

  const [entry] = good.patterns;
  const withEntry = (change) => ({ ...good, patterns: [entry, { ...entry, ...change }] });
  for (const [change, reason] of [
    [{ name: '' }, /pattern 2 .*name/],
    [{ name: 'x'.repeat(101) }, /name/],
    [{ name: { toString: 'x' } }, /name/],
    [{ pattern: 5 }, /the pattern/],
    [{ pattern: 'x'.repeat(100_001) }, /the pattern/],
    [{ flags: 'gg' }, /flags/],
    [{ flags: 'uv' }, /flags/],
    [{ flags: 'gx' }, /flags/],
    [{ flags: 'g\n' }, /flags/],
    [{ replacement: null }, /replacement/],
    [{ tests: 'a' }, /tests/],
    [{ tests: [{ text: 'a', match: 1, whole: false }] }, /tests/],
    [{ tests: [{ text: 'a', match: true, whole: false, run: 'alert(1)' }] }, /tests/],
    [{ tests: Array(201).fill(WORK.tests[0]) }, /tests/],
    [{ text: 'x'.repeat(100_001) }, /test text/],
    [{ created: 'yesterday' }, /date/],
    [{ updated: '2026-99-01T00:00:00Z' }, /date/],
    [{ html: '<img onerror=alert(1)>' }, /unknown part/],
  ]) refuse(withEntry(change), reason);
  refuse({ ...good, patterns: [entry, null] }, /pattern 2/);
  refuse(JSON.stringify(good).replace('"name"', '"__proto__":{"admin":true},"name"'), /unknown part/);
  refuse({ ...good, patterns: Array(1001).fill(entry) }, /at most 1,000/);
  refuse({ ...good, patterns: Array(1000).fill(entry) }, /Nothing was imported.*at most 1,000/);
  assert.deepEqual(library.importFile(JSON.stringify({ ...good, patterns: Array(999).fill(entry) })), { count: 999, renamed: 999 });
});

test('searches by name or pattern', () => {
  const entries = [{ name: 'Order numbers', pattern: '\\d{6}' }, { name: 'Dates', pattern: '(?<Year>\\d{4})' }];
  const find = (query) => Library.search(entries, query).map(({ name }) => name);
  assert.deepEqual(find(''), ['Order numbers', 'Dates']);
  assert.deepEqual(find('ORDER'), ['Order numbers']);
  assert.deepEqual(find('year date'), ['Dates']);
  assert.deepEqual(find('\\d{6'), ['Order numbers']);
  assert.deepEqual(find('nothing'), []);
});

test('knows whether the work has changed', () => {
  const same = (entry, work) => Library.isSame({ id: 'x', name: 'n', ...entry }, work);
  assert.equal(same(WORK, structuredClone(WORK)), true);
  for (const change of [{ pattern: 'b' }, { flags: '' }, { replacement: '' }, { tests: [] }, { text: 'aa\nb' }]) {
    assert.equal(same(WORK, { ...WORK, ...change }), false, JSON.stringify(change));
  }
  assert.equal(same({ ...WORK, text: undefined }, WORK), true, 'saved without its text');
});
