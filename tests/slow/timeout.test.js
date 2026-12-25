'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const threads = require('node:worker_threads');
const { ROOT, loadScripts, fakeStorage } = require('../unit/helpers.js');

// Gives the real worker file the browser globals it uses, inside a real thread.
const BROWSER_GLOBALS = `
  const { parentPort, workerData } = require('node:worker_threads');
  const fs = require('node:fs');
  const vm = require('node:vm');
  globalThis.self = globalThis;
  globalThis.postMessage = (message, transfer) => parentPort.postMessage(message, transfer);
  globalThis.importScripts = (name) => load(new URL(name, workerData));
  const load = (url) => vm.runInThisContext(fs.readFileSync(url, 'utf8'));
  parentPort.on('message', (data) => self.onmessage({ data }));
  load(new URL(workerData));
`;

test('a catastrophic pattern times out promptly and leaves a working worker', async (t) => {
  const running = new Set();
  class Worker {
    constructor(url) {
      // Threads can't load Blob URLs; the browser tests cover that worker.
      if (url.startsWith('blob:')) throw new Error('No Blob workers here');
      this.thread = new threads.Worker(BROWSER_GLOBALS, { eval: true, workerData: url });
      running.add(this.thread);
      this.thread.on('message', (data) => this.onmessage({ data }));
      this.thread.on('error', (error) => this.onerror({ error, preventDefault() {} }));
      this.thread.on('exit', () => running.delete(this.thread));
    }
    postMessage(message) {
      this.thread.postMessage(message);
    }
    terminate() {
      this.thread.terminate();
    }
  }
  t.after(() => Promise.all([...running].map((thread) => thread.terminate())));

  const { RegexRunner } = loadScripts(['Settings', 'RegexCore', 'RegexWorker', 'RegexRunner'], {
    window: { Worker, localStorage: fakeStorage() },
    document: { currentScript: { src: pathToFileURL(path.join(ROOT, 'assets', 'js', 'runner.js')).href } },
  });
  const quick = { pattern: '(a)(b)?', flags: 'g', text: 'aba' };
  const slow = { pattern: '(a+)+$', flags: '', text: `${'a'.repeat(40)}!` };

  assert.equal((await RegexRunner.run(quick)).match.count, 2);
  assert.equal(RegexRunner.mode(), 'file');
  for (const limit of [0.25, 1]) {
    RegexRunner.setTimeLimit(limit);
    // Waits for the fresh worker, so that only the run itself is measured.
    await RegexRunner.run(quick);
    const started = performance.now();
    const result = await RegexRunner.run(slow);
    const took = performance.now() - started;
    assert.equal(result.timedOut, true);
    assert.ok(took >= limit * 1000 - 20 && took < limit * 1000 + 300, `took ${Math.round(took)} ms`);
    assert.equal((await RegexRunner.run(quick)).match.count, 2);
  }

  // Leaving a slow run early must also free the worker.
  const abandoned = RegexRunner.run(slow);
  assert.equal((await RegexRunner.run(quick)).match.count, 2);
  assert.deepEqual(await abandoned, { cancelled: true });
});
