'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts, fakeStorage } = require('./helpers.js');

const NAMES = ['Settings', 'RegexCore', 'RegexWorker', 'RegexRunner'];
const request = (text = 'aba') => ({ pattern: 'a', flags: 'g', text });

// Loads the runner with fake workers that do only what a test tells them to.
// `refuse` says which worker URLs throw.
function load({ refuse = () => false, stored } = {}) {
  const workers = [];
  class Worker {
    constructor(url) {
      if (refuse(url)) throw new Error('SecurityError');
      this.url = url;
      this.sent = [];
      this.terminated = false;
      workers.push(this);
    }
    postMessage(message) {
      this.sent.push(message);
    }
    terminate() {
      this.terminated = true;
    }
    ready() {
      this.onmessage({ data: { ready: true } });
    }
    reply(result, id = this.sent.at(-1).id) {
      this.onmessage({ data: { id, result } });
    }
    fail() {
      this.onerror({ preventDefault() {} });
    }
  }
  const { RegexRunner } = loadScripts(NAMES, {
    window: { Worker, localStorage: fakeStorage(stored) },
    document: { currentScript: { src: 'http://localhost/regexlab/assets/js/runner.js' } },
  });
  return { RegexRunner, workers };
}

test.beforeEach((t) => t.mock.timers.enable({ apis: ['setTimeout'] }));

test('starts a Blob worker on the first run and sends once it is ready', async () => {
  const { RegexRunner, workers } = load();
  assert.equal(workers.length, 0);
  const run = RegexRunner.run(request());
  assert.match(workers[0].url, /^blob:/);
  assert.equal(workers[0].sent.length, 0);
  assert.equal(RegexRunner.mode(), null);
  workers[0].ready();
  assert.deepEqual(workers[0].sent[0].request, request());
  workers[0].reply('result');
  assert.equal(await run, 'result');
  assert.equal(RegexRunner.mode(), 'blob');

  const second = RegexRunner.run(request());
  workers[0].reply('second');
  assert.equal(await second, 'second');
  assert.equal(workers.length, 1);
});

test('a new run cancels the old one and stops a worker that is matching', async () => {
  const { RegexRunner, workers } = load();
  const old = RegexRunner.run(request('old'));
  workers[0].ready();
  const oldId = workers[0].sent[0].id;
  const latest = RegexRunner.run(request('new'));
  assert.deepEqual(await old, { cancelled: true });
  assert.equal(workers[0].terminated, true);

  workers[1].ready();
  workers[0].reply('late', workers[1].sent[0].id); // From the stopped worker.
  workers[1].reply('stale', oldId); // With an old id.
  workers[1].reply('new');
  assert.equal(await latest, 'new');
});

test('runs replaced while the worker starts are never sent', async () => {
  const { RegexRunner, workers } = load();
  const runs = ['1', '2', '3'].map((text) => RegexRunner.run(request(text)));
  workers[0].ready();
  assert.deepEqual(workers[0].sent.map((message) => message.request.text), ['3']);
  workers[0].reply('three');
  assert.deepEqual(await Promise.all(runs), [{ cancelled: true }, { cancelled: true }, 'three']);
  assert.equal(workers.length, 1);
});

test('cancel gives up on the run; the next one works', async () => {
  const { RegexRunner, workers } = load();
  RegexRunner.cancel();
  const run = RegexRunner.run(request());
  workers[0].ready();
  RegexRunner.cancel();
  assert.deepEqual(await run, { cancelled: true });
  assert.equal(workers[0].terminated, true);
  const next = RegexRunner.run(request());
  workers[1].ready();
  workers[1].reply('next');
  assert.equal(await next, 'next');
});

test('a timeout stops the worker and starts a fresh one', async (t) => {
  const { RegexRunner, workers } = load();
  const run = RegexRunner.run(request());
  t.mock.timers.tick(4000); // Starting does not count.
  workers[0].ready();
  t.mock.timers.tick(999);
  assert.equal(workers[0].terminated, false);
  t.mock.timers.tick(1);
  assert.deepEqual(await run, {
    timedOut: true,
    message: 'This pattern took too long on this text. It may be backtracking too much.',
    limit: 1,
  });
  assert.equal(workers[0].terminated, true);
  assert.equal(workers.length, 2);

  workers[1].ready();
  const next = RegexRunner.run(request());
  workers[1].reply('next');
  assert.equal(await next, 'next');
  t.mock.timers.tick(10_000); // A finished run leaves no timer behind.
  assert.equal(workers.length, 2);
});

test('the time limit is a saved setting from 0.25 to 5 seconds', async (t) => {
  assert.equal(load().RegexRunner.timeLimit(), 1);
  assert.equal(load({ stored: { 'regexlab.timeLimit': '60' } }).RegexRunner.timeLimit(), 5);
  assert.equal(load({ stored: { 'regexlab.timeLimit': '"fast"' } }).RegexRunner.timeLimit(), 1);

  const { RegexRunner, workers } = load();
  assert.throws(() => RegexRunner.setTimeLimit(NaN), RangeError);
  RegexRunner.setTimeLimit(9);
  assert.equal(RegexRunner.timeLimit(), 5);
  RegexRunner.setTimeLimit(0);
  assert.equal(RegexRunner.timeLimit(), 0.25);
  const run = RegexRunner.run(request());
  workers[0].ready();
  t.mock.timers.tick(250);
  assert.equal((await run).timedOut, true);
});

test('a run can have its own time limit, up to 5 seconds', async (t) => {
  const { RegexRunner, workers } = load();
  const run = RegexRunner.run(request(), 60);
  workers[0].ready();
  t.mock.timers.tick(4999);
  assert.equal(workers[0].terminated, false);
  t.mock.timers.tick(1);
  assert.equal((await run).limit, 5);
  assert.equal(RegexRunner.timeLimit(), 1);
});

for (const [name, options, failBlob] of [
  ['throws', { refuse: (url) => url.startsWith('blob:') }, () => {}],
  ['reports an error', {}, (workers) => workers[0].fail()],
  ['stays silent', {}, (workers, t) => t.mock.timers.tick(5000)],
]) {
  test(`uses the worker file when the Blob worker ${name}`, async (t) => {
    const { RegexRunner, workers } = load(options);
    const run = RegexRunner.run(request());
    failBlob(workers, t);
    const worker = workers.at(-1);
    assert.equal(worker.url, 'http://localhost/regexlab/assets/js/regex-worker.js');
    worker.ready();
    worker.reply('from file');
    assert.equal(await run, 'from file');
    assert.equal(RegexRunner.mode(), 'file');
  });
}

test('without any worker, matches short texts on the page and refuses long ones', async () => {
  const { RegexRunner } = load({ refuse: () => true });
  const short = await RegexRunner.run(request('a'.repeat(9_999)));
  assert.equal(short.match.count, 9_999);
  assert.equal(short.unprotected, true);
  assert.match(short.message, /unprotected/);
  assert.equal(RegexRunner.mode(), 'page');

  const long = await RegexRunner.run(request('a'.repeat(10_000)));
  assert.match(long.error.message, /under 10,000 characters/);
  assert.equal(long.match, undefined);
});

test('after a run without a worker, the next one tries a fresh worker', async (t) => {
  let refused = true;
  const { RegexRunner, workers } = load({ refuse: () => refused });
  assert.equal((await RegexRunner.run(request())).unprotected, true);
  assert.equal((await RegexRunner.run(request())).unprotected, true, 'still none');
  refused = false;
  const run = RegexRunner.run(request());
  assert.match(workers[0].url, /^blob:/);
  workers[0].ready();
  workers[0].reply('fresh');
  assert.equal(await run, 'fresh');
  assert.equal(RegexRunner.mode(), 'blob');

  // Silent workers are waited for only once at full length.
  const silent = load();
  const first = silent.RegexRunner.run(request());
  for (const wait of [5000, 5000]) t.mock.timers.tick(wait);
  assert.equal((await first).unprotected, true);
  const second = silent.RegexRunner.run(request());
  for (const wait of [1000, 1000]) t.mock.timers.tick(wait);
  assert.equal((await second).unprotected, true);
  assert.equal(silent.workers.length, 4);
});

test('a fresh worker starts the way that worked before', async (t) => {
  const { RegexRunner, workers } = load({ refuse: (url) => url.startsWith('blob:') });
  const run = RegexRunner.run(request());
  workers[0].ready();
  t.mock.timers.tick(1000);
  assert.equal((await run).timedOut, true);
  assert.equal(workers[1].url, workers[0].url);
});

test('a worker that crashes while matching is replaced', async () => {
  const { RegexRunner, workers } = load();
  const run = RegexRunner.run(request());
  workers[0].ready();
  workers[0].fail();
  assert.equal((await run).error.message, 'Matching stopped unexpectedly.');
  assert.equal(workers[0].terminated, true);
  assert.equal(workers[1].url, workers[0].url);
});

test('text over the limit is refused without being copied to a worker', async () => {
  const { RegexRunner, workers } = load();
  const result = await RegexRunner.run(request('a'.repeat(5 * 1024 * 1024 + 1)));
  assert.match(result.error.message, /5 MB/);
  assert.equal(workers.length, 0);
});

test('the worker removes network access, answers with the id and transfers positions', () => {
  const { RegexCore, RegexWorker } = loadScripts(['RegexCore', 'RegexWorker']);
  const posted = [];
  const scope = Object.create({ fetch() {}, importScripts() {} });
  scope.WebSocket = class {};
  scope.postMessage = (...args) => posted.push(args);
  RegexWorker.start(scope, RegexCore);
  assert.deepEqual([scope.fetch, scope.importScripts, scope.WebSocket], [undefined, undefined, undefined]);
  assert.deepEqual(posted[0], [{ ready: true }]);

  scope.onmessage({ data: { id: 7, request: { ...request(), replacement: 'b' } } });
  const [{ id, result }, buffers] = posted[1];
  assert.equal(id, 7);
  assert.deepEqual(buffers, [result.match.positions.buffer, result.replace.positions.buffer]);
  scope.onmessage({ data: { id: 8, request: { ...request(), pattern: '(' } } });
  assert.deepEqual(posted[2][1], []);
});
