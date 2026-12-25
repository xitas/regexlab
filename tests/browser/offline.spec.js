'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test, expect } = require('@playwright/test');
const { createServer, listen } = require('../../tools/serve.js');
const { compute, write } = require('../../tools/sw-version.js');

const ROOT = path.join(__dirname, '..', '..');
const PRIVACY = 'Your patterns and texts stay on this device.';

const pattern = (page) => page.getByRole('textbox', { name: 'Pattern', exact: true });
const text = (page) => page.getByRole('textbox', { name: 'Test text' });
const status = (page) => page.locator('#match-count');
const pill = (page) => page.locator('#privacy-pill');
const updateBar = (page) => page.locator('#update-bar');
const openLibrary = (page) => page.getByRole('button', { name: /^Saved patterns/ }).click();

function watch(page) {
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  return problems;
}

async function openSaved(page, url) {
  await page.goto(url);
  await expect(pill(page)).toHaveAttribute('title', `${PRIVACY} Works offline.`);
}

// A browser offers to install only when a person can answer.
const offerInstall = (page) =>
  page.evaluate(() => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    event.prompt = () => (window.prompted = (window.prompted ?? 0) + 1);
    window.dispatchEvent(event);
  });

test('works offline and updates only when asked', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Playwright can control service workers only in Chromium');
  // A copy of the app, to publish a new version of.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'regexlab-site-'));
  for (const name of ['index.html', 'manifest.webmanifest', 'sw.js', 'assets']) fs.cpSync(path.join(ROOT, name), path.join(root, name), { recursive: true });
  const server = createServer(root);
  const url = await listen(server);
  const problems = watch(page);
  const cacheNames = () => page.evaluate(() => caches.keys());
  const cacheName = `regexlab-shell-${compute().version}`;
  const connected = async (online) => {
    await context.setOffline(!online);
    // The setting does not reach every request of a service worker.
    if (online) await new Promise((resolve) => server.listen(new URL(url).port, '127.0.0.1', resolve));
    else {
      server.close();
      server.closeAllConnections();
    }
  };

  try {
    await openSaved(page, url);
    await expect.poll(cacheNames).toEqual([cacheName]);
    let link;

    await test.step('offline, everything still works', async () => {
      await pattern(page).fill('\\d+');
      await text(page).fill('a 12 b 7');
      await expect(status(page)).toHaveText('2 matches');
      await connected(false);
      await page.reload();
      await expect(status(page)).toHaveText('2 matches');
      await expect(page.locator('#run-time')).toHaveText(/in background$/);
      await page.keyboard.press('Control+s');
      await page.keyboard.type('Numbers');
      await page.keyboard.press('Enter');
      await expect(page.locator('#library-status')).toHaveText('Saved “Numbers”.');
      await page.keyboard.press('Escape');
      link = await page.evaluate(async (address) => (await Share.create(address, { pattern: 'x+', flags: 'g', replacement: '', tests: [], text: 'xx' })).link, url);
      await page.goto('about:blank');
      await page.goto(link);
      await expect(page.locator('#notice-text')).toHaveText('Opened from a shared link.');
      await expect(pattern(page)).toHaveValue('x+');
      await expect(status(page)).toHaveText('1 match');
      await openLibrary(page);
      await page.locator('.library-pick').click();
      await expect(pattern(page)).toHaveValue('\\d+');
      await connected(true);
    });

    await test.step('saves only its own files', async () => {
      const saved = await page.evaluate(async (name) => (await (await caches.open(name)).keys()).map((request) => request.url), cacheName);
      expect(saved.sort()).toEqual(compute().shell.map((name) => url + name).sort());
    });

    await test.step('a new version waits', async () => {
      await page.evaluate(async () => {
        await (await caches.open('other-app-v1')).put('/other-app/data', new Response('keep'));
        await caches.open('regexlab-shell-old');
      });
      for (const [name, before, after] of [
        ['index.html', '<h1 class="site-title">RegexLab', '<h1 class="site-title">RegexLab 2'],
        ['assets/js/app.js', "'use strict';", "'use strict';\nwindow.newVersion = true;"],
      ]) {
        const file = path.join(root, name);
        fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(before, after));
      }
      write(root);
      // Held back while a name is being typed.
      await openLibrary(page);
      await page.getByRole('button', { name: 'Save as…' }).click();
      await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update());
      await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting))).toBe(true);
      await expect(updateBar(page)).toBeHidden();
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(updateBar(page)).toHaveText(/A new version is ready\s*·\s*Reload/);
      await page.keyboard.press('Escape');
      // A new page never runs with old scripts.
      await page.reload();
      await expect(page.locator('.site-title')).toHaveText('RegexLab');
      await expect(updateBar(page)).toBeVisible();
      expect(await page.evaluate(() => window.newVersion)).toBeUndefined();
    });

    await test.step('Reload brings it and keeps the work', async () => {
      await text(page).fill('a 12 b 7 c 8');
      await page.getByRole('button', { name: 'Reload' }).click();
      await expect(page.locator('.site-title')).toHaveText('RegexLab 2');
      await expect.poll(() => page.evaluate(() => window.newVersion)).toBe(true);
      await expect(updateBar(page)).toBeHidden();
      await expect(text(page)).toHaveValue('a 12 b 7 c 8');
      await expect.poll(async () => (await cacheNames()).sort()).toEqual(['other-app-v1', `regexlab-shell-${compute(root).version}`].sort());
      expect(await page.evaluate(async () => (await (await caches.open('other-app-v1')).match('/other-app/data')).text())).toBe('keep');
    });
    // Loading while offline is not an error of the page.
    expect(problems.filter((problem) => !problem.includes('ERR_INTERNET_DISCONNECTED'))).toEqual([]);
  } finally {
    server.close();
    server.closeAllConnections();
    fs.rmSync(root, { recursive: true });
  }
});

test('offers to install, and opens files as an app', async ({ page, baseURL }) => {
  const problems = watch(page);
  // Stands in for the installed app, which a test can't start.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'launchQueue', { value: { setConsumer: (consumer) => (window.launch = consumer) } });
  });
  await page.goto(baseURL);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', 'manifest.webmanifest');
  const header = page.locator('#install-header');
  const inMenu = page.locator('#menu-install');
  const openMenu = () => page.getByRole('button', { name: 'More actions' }).click();

  await expect(header).toBeHidden();
  await offerInstall(page);
  await header.click();
  expect(await page.evaluate(() => window.prompted)).toBe(1);
  await expect(header).toBeHidden();

  await offerInstall(page);
  await page.getByRole('button', { name: 'Don’t offer to install again' }).click();
  await expect(header).toBeHidden();
  await page.reload();
  await offerInstall(page);
  await expect(header).toBeHidden();
  await openMenu();
  await inMenu.click();
  expect(await page.evaluate(() => window.prompted)).toBe(1);
  await openMenu();
  await expect(inMenu).toBeHidden();
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.removeItem('regexlab.installDismissed'));
  await offerInstall(page);
  await expect(header).toBeHidden();
  await openMenu();
  await expect(inMenu).toBeVisible();
  await page.keyboard.press('Escape');

  await text(page).fill('mine');
  await page.evaluate(() => window.launch({ files: [{ getFile: async () => new File(['from a file'], 'a.log') }] }));
  await expect(page.locator('#notice-text')).toHaveText('Opened “a.log”.');
  await expect(text(page)).toHaveValue('from a file');
  await page.locator('#notice-restore').click();
  await expect(text(page)).toHaveValue('mine');
  expect(problems).toEqual([]);
});

test('from disk there is no service worker and no manifest', async ({ page }) => {
  const problems = watch(page);
  await page.goto(pathToFileURL(path.join(ROOT, 'index.html')).href);
  await pattern(page).fill('a');
  await text(page).fill('a');
  await expect(status(page)).toHaveText('1 match');
  await expect(pill(page)).toHaveAttribute('title', PRIVACY);
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('goes on working once a service worker controls it', async ({ page, baseURL }) => {
  const problems = watch(page);
  await page.goto(baseURL);
  test.skip(!(await page.evaluate(() => 'serviceWorker' in navigator)), 'This browser has no service workers here');
  await openSaved(page, baseURL);
  await page.reload();
  await pattern(page).fill('a');
  await text(page).fill('a');
  await expect(status(page)).toHaveText('1 match');
  await expect(page.locator('#run-time')).toHaveText(/in background$/);
  expect(problems).toEqual([]);
});
