'use strict';

const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test: base, expect } = require('@playwright/test');

const FILE_URL = pathToFileURL(path.join(__dirname, '..', '..', 'index.html')).href;

// `target` is the address of a server that nothing may reach during a test.
const test = base.extend({
  target: async ({}, use) => {
    const hits = [];
    const server = http.createServer((request, response) => {
      hits.push(request.url);
      response.setHeader('Access-Control-Allow-Origin', '*');
      response.end();
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const target = `http://127.0.0.1:${server.address().port}/`;
    await use(target);
    expect(hits).toEqual([]);
    // Proves the server would have noticed.
    await fetch(target);
    expect(hits).toEqual(['/']);
    server.close();
  },
});

async function checkEngine(page, url, mode) {
  const run = (request) => page.evaluate((r) => RegexRunner.run(r), request);
  const quick = { pattern: '(?<n>a)|(b)', flags: 'g', text: 'ab', replacement: '[$<n>]', split: {} };
  await page.goto(url);

  await test.step('matches in a worker', async () => {
    const result = await page.evaluate(async (request) => {
      const { match, replace, split } = await RegexRunner.run(request);
      const matches = [0, 1].map((i) => RegexCore.readMatch(match, request.text, i));
      return { matches, replaced: replace.text, parts: split.parts };
    }, quick);
    const a = { index: 0, end: 1, text: 'a' };
    const b = { index: 1, end: 2, text: 'b' };
    expect(result).toEqual({
      matches: [
        { ...a, groups: [a, undefined], named: { n: a } },
        { ...b, groups: [undefined, b], named: { n: undefined } },
      ],
      replaced: '[a][]',
      parts: ['', 'a', undefined, '', undefined, 'b', ''],
    });
    expect(await page.evaluate(() => RegexRunner.mode())).toBe(mode);
  });

  await test.step('a catastrophic pattern times out while the page stays responsive', async () => {
    const { result, frames, longest } = await page.evaluate(async () => {
      let running = true;
      let count = 0;
      let gap = 0;
      let last = performance.now();
      const tick = () => {
        const now = performance.now();
        gap = Math.max(gap, now - last);
        last = now;
        count++;
        if (running) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      const outcome = await RegexRunner.run({ pattern: '(a+)+$', flags: '', text: `${'a'.repeat(40)}!` });
      running = false;
      return { result: outcome, frames: count, longest: gap };
    });
    expect(result.timedOut).toBe(true);
    // Loose limits for slow machines; a blocked page has one frame or none.
    expect(frames).toBeGreaterThan(10);
    expect(longest).toBeLessThan(500);
  });

  await test.step('a fresh run works afterwards', async () => {
    expect((await run(quick)).match.count).toBe(2);
    expect(await page.evaluate(() => RegexRunner.mode())).toBe(mode);
  });
}

// Every network function must be gone from the worker.
async function checkNoNetworkFunctions(worker, target) {
  const outcome = await worker.evaluate(async (url) => {
    const attempts = {
      fetch: () => fetch(url),
      XMLHttpRequest: () => {
        const request = new XMLHttpRequest();
        request.open('GET', url, false);
        request.send();
      },
      importScripts: () => importScripts(url),
      WebSocket: () => new WebSocket(url.replace('http', 'ws')),
      EventSource: () => new EventSource(url),
      FontFace: () => new FontFace('x', `url(${url})`).load(),
      caches: async () => (await caches.open('x')).add(url),
      Worker: () => new Worker(url),
    };
    const results = {};
    for (const [name, attempt] of Object.entries(attempts)) {
      try {
        await attempt();
        results[name] = 'allowed';
      } catch (error) {
        results[name] = error.name;
      }
    }
    return results;
  }, target);
  expect(new Set(Object.values(outcome))).toEqual(new Set(['ReferenceError']));
}

// Uses a Blob worker that still has fetch, so only the policy it inherits from
// the page can stop it.
async function checkPolicyCoversBlobWorkers(page, target) {
  const outcome = await page.evaluate(
    (url) =>
      new Promise((resolve, reject) => {
        const code = `
          addEventListener('securitypolicyviolation', (event) => postMessage(event.effectiveDirective));
          fetch(${JSON.stringify(url)}).then(() => postMessage('not blocked'), () => {});
        `;
        const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
        worker.onmessage = ({ data }) => resolve(data);
        worker.onerror = () => reject(new Error('The worker did not start'));
      }),
    target,
  );
  expect(outcome).toBe('connect-src');
}

test('the engine runs in a Blob worker, served and from disk', async ({ browser, baseURL, target }) => {
  for (const url of [baseURL, FILE_URL]) {
    await test.step(new URL(url).protocol, async () => {
      const page = await browser.newPage();
      await checkEngine(page, url, 'blob');
      await test.step('the worker has no network functions', () => checkNoNetworkFunctions(page.workers().at(-1), target));
      await test.step("the page's policy covers Blob workers", () => checkPolicyCoversBlobWorkers(page, target));
      await page.close();
    });
  }
});

test('without Blob workers, the worker file takes over', async ({ page, baseURL, target }) => {
  await page.addInitScript(() => {
    window.Worker = class extends Worker {
      constructor(url) {
        if (url.startsWith('blob:')) throw new Error('Blob workers are blocked by this test');
        super(url);
      }
    };
  });
  await checkEngine(page, baseURL, 'file');
  await checkNoNetworkFunctions(page.workers().at(-1), target);
});
