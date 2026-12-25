'use strict';

// Measures the size of the first load, the time until the page can be used, and
// typing in a long text, in Playwright's Chromium. For the README's table.
// Usage: node tools/perf.js
const { chromium } = require('@playwright/test');
const { createServer, listen } = require('./serve.js');

const LOADS = 5;
// The "Slow 4G" setting of Chromium's developer tools.
const SLOW_4G = { offline: false, latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 };
const KEYS = 60;

const middle = (list) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)];
const percentile95 = (list) => list.toSorted((a, b) => a - b)[Math.ceil(list.length * 0.95) - 1];

// One visit with nothing cached. "Usable" is when the page's scripts have run.
async function load(browser, url, slow) {
  // Without the service worker, which fetches everything again to save it.
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  const devtools = await context.newCDPSession(page);
  await devtools.send('Network.enable');
  let bytes = 0;
  let requests = 0;
  devtools.on('Network.loadingFinished', ({ encodedDataLength }) => {
    bytes += encodedDataLength;
    requests++;
  });
  if (slow) {
    await devtools.send('Network.emulateNetworkConditions', SLOW_4G);
    await devtools.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  }
  await page.goto(url, { waitUntil: 'commit' });
  const usable = await (await page.waitForFunction(() => document.getElementById('match-count')?.textContent && performance.now())).jsonValue();
  await page.waitForLoadState('load');
  await context.close();
  return { usable, bytes, requests };
}

// Types in the middle of 10,000 lines. Times each key until the page has drawn
// it, and one more edit until its matches are shown.
async function type(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  await page.goto(url);
  await page.getByRole('textbox', { name: 'Pattern' }).fill('(ERROR|WARN)\\s+(\\w+)');
  const lines = Array.from({ length: 10_000 }, (_, i) => `${i} ${i % 5 ? 'INFO all good' : 'ERROR failed'}`);
  // Browsers need very long to insert this many lines; the page opens them at once.
  await page.locator('#file').setInputFiles({ name: 'long.log', mimeType: 'text/plain', buffer: Buffer.from(lines.join('\n')) });
  await page.getByText('2,000 matches').waitFor();
  await page.evaluate(() => {
    const box = document.getElementById('text');
    const at = box.value.indexOf('\n5000 ');
    box.focus();
    box.setSelectionRange(at, at);
    window.times = [];
    box.addEventListener('keydown', ({ timeStamp }) =>
      requestAnimationFrame(() => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => window.times.push(performance.now() - timeStamp);
        port2.postMessage(null);
      }),
    );
  });
  for (let i = 0; i < KEYS; i++) await page.keyboard.press('x');
  await page.waitForFunction((keys) => window.times.length === keys, KEYS);
  const times = await page.evaluate(() => window.times);
  const matches = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const count = document.getElementById('match-count');
        const start = performance.now();
        new MutationObserver(() => count.textContent.startsWith('2,001') && resolve(performance.now() - start)).observe(count, { childList: true });
        document.execCommand('insertText', false, ' WARN now ');
      }),
  );
  await page.close();
  return { key: middle(times), slowest: percentile95(times), matches };
}

async function main() {
  const server = createServer(undefined, { likePages: true });
  const url = await listen(server);
  const browser = await chromium.launch();
  try {
    for (const slow of [false, true]) {
      const visits = [];
      for (let i = 0; i < LOADS; i++) visits.push(await load(browser, url, slow));
      const { bytes, requests } = visits[0];
      if (!slow) console.log(`First load: ${Math.round(bytes / 1000)} KB compressed, ${requests} files`);
      console.log(`Usable after ${(middle(visits.map(({ usable }) => usable)) / 1000).toFixed(2)} s, ${slow ? 'on Slow 4G with a 4 times slower processor' : 'on this computer'}`);
    }
    const { key, slowest, matches } = await type(browser, url);
    console.log(`Typing in 10,000 lines: ${Math.round(key)} ms per key, 95% under ${Math.round(slowest)} ms, matches after ${Math.round(matches)} ms`);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
