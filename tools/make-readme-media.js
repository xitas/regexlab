'use strict';

// Takes the README's pictures in Playwright's Chromium:
//
//   media/hero-light.png, media/hero-dark.png     the example
//   media/code-light.png, media/code-dark.png     its code in Python
//   media/phone-light.png, media/phone-dark.png   the example on a phone
//   media/demo.gif   type a pattern → matches → explanation → a slow pattern
//                    stopped, with a suggestion → tests → code
//
// The same on every run: reduced motion, no service worker, and matching always
// "takes" 0.4 ms. The pictures are for the README only; the app never loads them.
// Usage: node tools/make-readme-media.js
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const gif = require('./gif.js');
const png = require('./png.js');
const { createServer, listen } = require('./serve.js');

const OUTPUT = path.join(__dirname, '..', 'media');
const DEMO_WIDTH = 720;
const DEMO_TEXT = [
  '2026-12-24 ERROR Payment service timed out',
  '2026-12-24 INFO User 4821 signed in',
  '2026-12-24 WARN Disk usage at 91%',
  '2026-12-25 DEBUG Cache warmed in 812 ms',
  '2026-12-25 ERROR Bad token 9f86d081884c7d659a2feaa0c55ad015!',
].join('\n');

// Screenshots don't show the real pointer.
function addPointer() {
  addEventListener('DOMContentLoaded', () => {
    const make = (name, attributes) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', name);
      for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
      return node;
    };
    const pointer = make('svg', { id: 'pointer', width: 22, height: 30, viewBox: '0 0 22 30' });
    pointer.append(make('path', { d: 'M2 2v22l6-6 4 9 4-2-4-9h8z', fill: '#1f1f1f', stroke: '#fafafa', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    pointer.style.cssText = 'position:fixed;left:-40px;top:-40px;z-index:99;pointer-events:none';
    // Above open dialogs too.
    pointer.popover = 'manual';
    document.body.append(pointer);
    addEventListener(
      'mousemove',
      ({ clientX, clientY }) => {
        (document.querySelector('dialog[open]') ?? document.body).append(pointer);
        pointer.style.left = `${clientX - 2}px`;
        pointer.style.top = `${clientY - 2}px`;
      },
      true,
    );
  });
}

function steadyTime() {
  addEventListener('DOMContentLoaded', () => {
    const time = document.getElementById('run-time');
    const set = () => {
      const steady = time.textContent.replace(/^.* ms/, '0.4 ms');
      if (steady !== time.textContent) time.textContent = steady;
    };
    new MutationObserver(set).observe(time, { childList: true });
  });
}

async function openPage(browser, url, options, scripts = []) {
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block', locale: 'en-US', ...options });
  for (const script of [steadyTime, ...scripts]) await context.addInitScript(script);
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

async function savePicture(browser, url, name, theme, options, steps) {
  const page = await openPage(browser, url, { colorScheme: theme, ...options });
  await page.getByRole('button', { name: 'Try an example' }).click();
  await page.getByText('3 matches').waitFor();
  await steps(page);
  await page.mouse.move(0, 0);
  const file = path.join(OUTPUT, `${name}-${theme}.png`);
  await page.screenshot({ path: file });
  console.log(`media/${name}-${theme}.png: ${Math.round(fs.statSync(file).size / 1024)} KB`);
  await page.context().close();
}

function savePictures(browser, url) {
  const desktop = { viewport: { width: 1280, height: 800 } };
  return ['light', 'dark'].flatMap((theme) => [
    savePicture(browser, url, 'hero', theme, { ...desktop, deviceScaleFactor: 1.5 }, (page) => page.getByRole('button', { name: 'Next match' }).click()),
    savePicture(browser, url, 'code', theme, desktop, async (page) => {
      await page.locator('#open-code').click();
      await page.getByRole('tab', { name: 'Python' }).click();
    }),
    savePicture(browser, url, 'phone', theme, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, async () => {}),
  ]);
}

async function saveDemo(browser, url) {
  const page = await openPage(browser, url, { viewport: { width: 1200, height: 750 }, colorScheme: 'light' }, [addPointer]);
  await page.locator('#file').setInputFiles({ name: 'server.log', mimeType: 'text/plain', buffer: Buffer.from(DEMO_TEXT) });
  await page.locator('[data-flag="m"]').click();
  // Notes when the page has the result for the pattern on screen.
  await page.evaluate(() => {
    const { run } = RegexRunner;
    RegexRunner.run = async (request, ...rest) => {
      window.settledPattern = null;
      const result = await run(request, ...rest);
      // The page shows the result right after this.
      setTimeout(() => (window.settledPattern = request.pattern));
      return result;
    };
  });
  const settled = () => page.waitForFunction(() => window.settledPattern === document.getElementById('pattern').value);

  const frames = [];
  const shoot = async (delay) => frames.push({ pixels: png.shrink(png.decode(await page.screenshot()), DEMO_WIDTH), delay });
  let at = { x: 600, y: 520 };
  const moveTo = async (target) => {
    const { x, y, width, height } = await target.boundingBox();
    const from = at;
    at = { x: x + Math.min(width / 2, 120), y: y + height / 2 };
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(from.x + ((at.x - from.x) * i) / 6, from.y + ((at.y - from.y) * i) / 6);
      await shoot(50);
    }
  };
  const click = async (target, delay) => {
    await moveTo(target);
    await page.mouse.click(at.x, at.y);
    await shoot(delay);
  };
  const type = async (value) => {
    for (let i = 0; i < value.length; i += 2) {
      await page.keyboard.type(value.slice(i, i + 2));
      if ((await page.locator('#tab-text').getAttribute('aria-selected')) === 'true') await settled();
      await shoot(110);
    }
  };

  const pattern = page.locator('#pattern');
  await page.mouse.move(at.x, at.y);
  await shoot(900);
  await click(pattern, 200);
  await type('(?<level>ERROR|WARN) (\\w+)');
  await shoot(1500);
  await click(page.getByRole('button', { name: 'Next match' }), 1100);
  await moveTo(page.locator('.explain-item', { hasText: 'Group “level”' }));
  await shoot(1500);

  await click(pattern, 100);
  await page.keyboard.press('Control+a');
  await type('(\\w+)+$');
  await page.locator('#slow-banner').waitFor();
  await shoot(2600);
  await moveTo(page.getByRole('button', { name: 'Use suggestion' }));
  await page.mouse.click(at.x, at.y);
  await settled();
  await shoot(1600);

  await click(page.getByRole('tab', { name: 'Tests' }), 500);
  await click(page.getByLabel('New test string'), 200);
  for (const [i, value] of ['all done', 'at 91%'].entries()) {
    await type(value);
    await page.keyboard.press('Enter');
    await page.getByText(['1 of 1 test passes', '1 of 2 tests pass'][i]).waitFor();
    await shoot(900);
  }
  await moveTo(page.getByLabel('What is expected').last());
  await page.getByLabel('What is expected').last().selectOption('should not match');
  await page.getByText('2 of 2 tests pass').waitFor();
  await shoot(1500);

  await click(page.locator('#open-code'), 1300);
  await click(page.getByRole('tab', { name: 'Python' }), 3000);
  await page.context().close();

  const image = gif.encode(frames);
  fs.writeFileSync(path.join(OUTPUT, 'demo.gif'), image);
  console.log(`media/demo.gif: ${frames.length} frames, ${(image.length / 1024 / 1024).toFixed(2)} MB`);
}

async function main() {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const server = createServer();
  const url = await listen(server);
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb'] });
  try {
    await Promise.all([saveDemo(browser, url), ...savePictures(browser, url)]);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
