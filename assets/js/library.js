'use strict';

// The saved patterns, in localStorage under one key. Every change starts from
// what is stored now, so that two open pages don't undo each other's work. A
// change that can't be stored is not made, and says so. No DOM.
//
// A pattern is { id, name, pattern, flags, replacement, tests, text?, created,
// updated }, with tests as { text, match, whole }: whether it should match, and
// whether the match must cover the whole text.
const Library = (() => {
  const KEY = 'regexlab.patterns';
  const DAMAGED_KEY = 'regexlab.patterns-damaged';
  const VERSION = 1;
  const MAX_PATTERNS = 1000;
  const MAX_FILE = 5 * 1024 * 1024;
  const MAX_NAME = 100;
  const MAX_PATTERN = 100_000; // Characters, also for the replacement.
  const MAX_TEXT = 100_000;
  const MAX_TESTS = 200;
  const MAX_TEST = 10_000;

  const FULL = 'This browser’s storage is full or turned off, so nothing was changed. Export your patterns, or delete some.';
  const TOO_MANY = `There can be at most ${MAX_PATTERNS.toLocaleString('en')} saved patterns.`;

  const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isText = (value, most) => typeof value === 'string' && value.length <= most;
  const isDate = (value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/.test(value) && !Number.isNaN(Date.parse(value));
  const onlyHas = (value, keys) => Object.keys(value).every((key) => keys.includes(key));

  // What is wrong with { pattern, flags, replacement, tests }, or null. A flag
  // that this browser doesn't know is not wrong.
  function checkWork({ pattern, flags, replacement, tests }) {
    if (!isText(pattern, MAX_PATTERN)) return 'the pattern';
    if (typeof flags !== 'string' || !/^(?!.*(.).*\1)(?!.*u.*v|.*v.*u)[dgimsuvy]*$/.test(flags)) return 'the flags';
    if (!isText(replacement, MAX_PATTERN)) return 'the replacement';
    if (!Array.isArray(tests) || tests.length > MAX_TESTS) return 'the tests';
    const isTest = (test) =>
      isObject(test) && onlyHas(test, ['text', 'match', 'whole']) && isText(test.text, MAX_TEST) && typeof test.match === 'boolean' && typeof test.whole === 'boolean';
    return tests.every(isTest) ? null : 'the tests';
  }

  function checkEntry(entry) {
    if (!isObject(entry)) return 'it';
    if (!isText(entry.name, MAX_NAME) || !entry.name.trim()) return 'the name';
    const wrong = checkWork(entry);
    if (wrong) return wrong;
    if (entry.text !== undefined && !isText(entry.text, MAX_TEXT)) return 'the test text';
    return isDate(entry.created) && isDate(entry.updated) ? null : 'a date';
  }

  // A copy with only the fields that a saved pattern has.
  const copyWork = ({ pattern, flags, replacement, tests, text }) => ({
    pattern,
    flags,
    replacement,
    tests: tests.map((test) => ({ text: test.text, match: test.match, whole: test.whole })),
    ...(text === undefined ? {} : { text }),
  });
  const copyEntry = (entry) => ({ name: entry.name.trim(), ...copyWork(entry), created: entry.created, updated: entry.updated });

  // The name, or with " (2)" or a higher number when it is taken.
  function freeName(name, taken) {
    const used = new Set(taken);
    if (!used.has(name)) return name;
    const base = name.replace(/ \(\d+\)$/, '');
    for (let number = 2; ; number++) {
      const ending = ` (${number})`;
      const next = base.slice(0, MAX_NAME - ending.length) + ending;
      if (!used.has(next)) return next;
    }
  }

  // Reads an exported file. Returns { entries } or { error }: a file with any
  // mistake is refused as a whole.
  function parseFile(text) {
    if (text.length > MAX_FILE) return { error: 'The file is over the 5 MB limit.' };
    let file;
    try {
      file = JSON.parse(text.replace(/^\ufeff/, ''));
    } catch {
      return { error: 'This is not a file with exported patterns.' };
    }
    if (!isObject(file) || file.app !== 'RegexLab' || !Array.isArray(file.patterns)) return { error: 'This is not a file with exported patterns.' };
    if (file.version !== VERSION) return { error: 'This file was made by a newer version of RegexLab.' };
    if (!onlyHas(file, ['app', 'version', 'patterns'])) return { error: 'This file has parts that are not known.' };
    if (file.patterns.length > MAX_PATTERNS) return { error: TOO_MANY };
    const known = ['name', 'pattern', 'flags', 'replacement', 'tests', 'text', 'created', 'updated'];
    for (const [i, entry] of file.patterns.entries()) {
      const wrong = checkEntry(entry) ?? (onlyHas(entry, known) ? null : 'an unknown part');
      if (wrong) return { error: `Nothing was imported: pattern ${i + 1} in the file is not valid (${wrong}).` };
    }
    return { entries: file.patterns.map(copyEntry) };
  }

  // getStorage() returns localStorage, or throws. `now` and `newId` can be
  // replaced in tests.
  function create(getStorage, { now = () => new Date().toISOString(), newId = () => crypto.getRandomValues(new Uint32Array(4)).join('-') } = {}) {
    // Returns { entries, damaged }: `damaged` when something stored could not be
    // read.
    function read() {
      let raw;
      try {
        raw = getStorage().getItem(KEY);
      } catch {
        return { entries: [], damaged: false };
      }
      if (raw === null) return { entries: [], damaged: false };
      try {
        const { version, patterns } = JSON.parse(raw);
        if (version !== VERSION || !Array.isArray(patterns)) return { entries: [], damaged: true, raw };
        const entries = patterns.filter((entry) => !checkEntry(entry) && typeof entry.id === 'string');
        return { entries, damaged: entries.length < patterns.length, raw };
      } catch {
        return { entries: [], damaged: true, raw };
      }
    }

    // Changes the list with change(entries), which returns { entries, … } or
    // { error }. Adds an error when the result can't be stored.
    function update(change) {
      const { entries, damaged, raw } = read();
      const result = change(entries);
      if (result.error) return result;
      if (result.entries.length > MAX_PATTERNS) return { error: TOO_MANY };
      try {
        const storage = getStorage();
        // What can't be read is put aside, not overwritten.
        if (damaged) storage.setItem(DAMAGED_KEY, raw);
        storage.setItem(KEY, JSON.stringify({ version: VERSION, patterns: result.entries }));
      } catch {
        return { error: FULL };
      }
      return result;
    }

    const namesOf = (entries, except) => entries.filter(({ id }) => id !== except).map(({ name }) => name);
    const GONE = { error: 'This pattern is no longer saved.' };

    // Changes one pattern.
    const change = (id, edit) =>
      update((entries) => {
        const at = entries.findIndex((entry) => entry.id === id);
        if (at < 0) return GONE;
        const entry = edit(entries[at], entries);
        return { entries: entries.with(at, entry), entry };
      });

    const cleanName = (name) => name.trim().slice(0, MAX_NAME).trim();

    return {
      list: () => read().entries,
      damaged: () => read().damaged,
      get: (id) => read().entries.find((entry) => entry.id === id),
      // Each returns { entry } or { error }.
      add(name, work) {
        const wrong = checkWork(work);
        if (wrong) return { error: `This can’t be saved: ${wrong} is too long.` };
        return update((entries) => {
          const entry = { id: newId(), name: freeName(cleanName(name), namesOf(entries)), ...copyWork(work), created: now(), updated: now() };
          return { entries: [entry, ...entries], entry };
        });
      },
      save(id, work) {
        const wrong = checkWork(work);
        if (wrong) return { error: `This can’t be saved: ${wrong} is too long.` };
        return change(id, ({ name, created }) => ({ id, name, ...copyWork(work), created, updated: now() }));
      },
      rename: (id, name) => change(id, (entry, entries) => ({ ...entry, name: freeName(cleanName(name), namesOf(entries, id)), updated: now() })),
      duplicate: (id) =>
        update((entries) => {
          const at = entries.findIndex((entry) => entry.id === id);
          if (at < 0) return GONE;
          const entry = { ...entries[at], id: newId(), name: freeName(entries[at].name, namesOf(entries)), created: now(), updated: now() };
          return { entries: entries.toSpliced(at + 1, 0, entry), entry };
        }),
      // Returns { entry, at } for restore().
      remove: (id) =>
        update((entries) => {
          const at = entries.findIndex((entry) => entry.id === id);
          return at < 0 ? GONE : { entries: entries.toSpliced(at, 1), entry: entries[at], at };
        }),
      restore: ({ entry, at }) =>
        update((entries) => {
          const back = { ...entry, name: freeName(entry.name, namesOf(entries)) };
          return { entries: entries.toSpliced(at, 0, back), entry: back };
        }),
      // Returns { count, renamed } or { error }.
      importFile(text) {
        const { entries: added, error } = parseFile(text);
        if (error) return { error };
        let renamed = 0;
        const result = update((entries) => {
          if (entries.length + added.length > MAX_PATTERNS) return { error: `Nothing was imported. ${TOO_MANY}` };
          const names = namesOf(entries);
          const fresh = added.map((entry) => {
            const name = freeName(entry.name, names);
            if (name !== entry.name) renamed++;
            names.push(name);
            return { id: newId(), ...entry, name };
          });
          return { entries: [...fresh, ...entries] };
        });
        return result.error ? result : { count: added.length, renamed };
      },
      exportFile: () => `${JSON.stringify({ app: 'RegexLab', version: VERSION, patterns: read().entries.map(copyEntry) }, null, 2)}\n`,
    };
  }

  // The patterns whose name or pattern has every word of the query.
  function search(entries, query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return entries.filter(({ name, pattern }) => {
      const text = `${name}\n${pattern}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }

  // Whether the work is the same as a saved pattern. A pattern that was saved
  // without its test text does not care about the text.
  function isSame(entry, work) {
    const plain = (each) => JSON.stringify(copyWork({ ...each, text: entry.text === undefined ? undefined : each.text }));
    return plain(entry) === plain(work);
  }

  return { KEY, MAX_NAME, MAX_TEXT, MAX_TESTS, MAX_TEST, MAX_FILE, MAX_PATTERNS, FULL, checkWork, copyWork, parseFile, create, search, isSame };
})();
