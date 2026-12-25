'use strict';

// Accessibility: axe on every screen, tab, dialog and banner in both themes, a
// walk with only the keyboard, the focus after dialogs, and 200% zoom.
const { test, expect } = require('@playwright/test');
const { pattern, text, status, menu } = require('./helpers.js');

// The page's policy rightly refuses the script that these tests add.
test.use({ bypassCSP: true });

const AXE = require.resolve('axe-core/axe.min.js');
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 860 };
const LOG = '2026-12-24 ERROR Payment service timed out';

// Reports the serious and critical problems on the page as it is now.
async function audit(page, where, problems) {
  await page.waitForFunction(() => document.getAnimations().every(({ playState }) => playState !== 'running'));
  if (!(await page.evaluate(() => 'axe' in window))) await page.addScriptTag({ path: AXE });
  const found = await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, { resultTypes: ['violations'] });
    return violations.map(({ id, impact, nodes }) => ({ id, impact, nodes: nodes.map(({ target }) => target.join(' ')) }));
  });
  for (const { id, impact, nodes } of found) {
    if (impact === 'serious' || impact === 'critical') problems.push(`${where}: ${id} (${impact}) ${nodes.slice(0, 3).join(', ')}`);
  }
}

const dialogNames = ['Code', 'Copy share link', 'Keyboard shortcuts'];

async function addTest(page, value) {
  await page.getByLabel('New test string').fill(value);
  await page.keyboard.press('Enter');
}

async function savePattern(page, name) {
  await page.keyboard.press('ControlOrMeta+s');
  await page.getByLabel('Name', { exact: true }).fill(name);
}

// Shows what depends on the browser or on a new version.
const showBars = (page, shown) =>
  page.evaluate((show) => {
    window.dispatchEvent(new Event(show ? 'beforeinstallprompt' : 'appinstalled', { cancelable: true }));
    document.getElementById('update-bar').hidden = !show;
  }, shown);

for (const theme of ['dark', 'light']) {
  test.describe(theme, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((choice) => localStorage.setItem('regexlab.theme', JSON.stringify(choice)), theme);
    });

    test(`axe: the screens and banners, ${theme}`, async ({ page }) => {
      const problems = [];
      const check = (where) => audit(page, where, problems);
      await page.setViewportSize(DESKTOP);
      await page.goto('./');
      await check('empty page');
      await page.getByRole('button', { name: 'Try an example' }).click();
      await expect(status(page)).toHaveText('3 matches');
      await check('example');
      await page.locator('.explain-item', { hasText: 'Group “level”' }).hover();
      await check('pointed group');
      for (const name of ['Tests', 'Replace', 'Split']) {
        await page.getByRole('tab', { name }).click();
        if (name === 'Tests') {
          await check('no tests');
          for (const each of [LOG, 'nothing']) await addTest(page, each);
          await expect(page.locator('#test-count')).toHaveText('1 of 2 tests pass');
        } else if (name === 'Replace') {
          await page.getByLabel('Replace with').fill('$<level>');
          await expect(page.locator('#replace-status')).toHaveText('3 replacements');
        } else await expect(page.locator('#split-status')).toHaveText('13 parts');
        await check(name);
      }
      await page.getByRole('tab', { name: 'Test text' }).click();
      await showBars(page, true);
      await check('install and update');
      await showBars(page, false);
      await page.getByRole('tab', { name: 'Replace' }).click();
      await expect(page.locator('#replace-preview .match')).toHaveCount(3);
      await pattern(page).fill('(a|*)');
      await expect(page.locator('#pattern-error')).toBeVisible();
      await check('mistake, Replace');
      await page.getByRole('tab', { name: 'Test text' }).click();
      await check('mistake');
      await text(page).fill(`${'a'.repeat(40)}!`);
      await pattern(page).fill('(a+)+$');
      await expect(page.locator('#slow-banner')).toBeVisible();
      await check('slow pattern');
      await page.goto('./#s1=damaged');
      await expect(page.locator('#notice')).toBeVisible();
      await check('notice');
      await pattern(page).fill('ERROR$');
      const open = (content) => page.locator('#file').setInputFiles({ name: 'a.log', mimeType: 'text/plain', buffer: Buffer.from(content) });
      await open(`${LOG}\r\n`);
      await expect(page.locator('#endings-tip')).toBeVisible();
      await check('line endings');
      await open(`${LOG}\n`.repeat(13_000));
      await expect(page.locator('#large-bar')).toBeVisible();
      await check('long text');
      expect(problems).toEqual([]);
    });

    test(`axe: the menu, panels and dialogs, ${theme}`, async ({ page }) => {
      const problems = [];
      const check = (where) => audit(page, where, problems);
      await page.setViewportSize(DESKTOP);
      await page.goto('./');
      await page.getByRole('button', { name: 'Try an example' }).click();
      await page.getByRole('button', { name: 'More actions' }).click();
      await page.getByRole('button', { name: 'Clear everything' }).click();
      await check('menu with its question');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Cheat sheet' }).click();
      await check('cheat sheet');
      await page.keyboard.press('Escape');
      await savePattern(page, 'Log lines');
      await check('save as');
      await page.keyboard.press('Enter');
      await check('saved patterns');
      await page.getByRole('button', { name: 'Delete “Log lines”' }).click();
      await check('deleted pattern');
      await page.keyboard.press('Escape');
      for (const name of dialogNames) {
        await menu(page, name);
        await expect(page.getByRole('dialog', { name })).toBeVisible();
        if (name === 'Code') await page.getByRole('tab', { name: 'Go' }).click();
        await check(name);
        await page.keyboard.press('Escape');
      }
      expect(problems).toEqual([]);
    });

    test(`axe: the phone layout, ${theme}`, async ({ page }) => {
      const problems = [];
      const check = (where) => audit(page, `phone, ${where}`, problems);
      await page.setViewportSize(PHONE);
      await page.goto('./');
      await check('empty page');
      await page.getByRole('button', { name: 'Try an example' }).click();
      await expect(status(page)).toHaveText('3 matches');
      const tabs = page.getByRole('navigation', { name: 'Show' });
      for (const name of ['Text', 'Matches', 'Replace', 'Explain']) {
        await tabs.getByRole('button', { name }).click();
        await check(name);
      }
      await tabs.getByRole('button', { name: 'Text' }).click();
      await page.getByRole('tab', { name: 'Tests' }).click();
      await addTest(page, LOG);
      await check('Tests');
      await page.getByRole('button', { name: 'More flags' }).click();
      await check('flags');
      await page.keyboard.press('Escape');
      await showBars(page, true);
      await page.getByRole('button', { name: 'More actions' }).click();
      await check('menu');
      await page.keyboard.press('Escape');
      for (const name of ['Cheat sheet', 'Saved patterns', ...dialogNames]) {
        await menu(page, name);
        await expect(page.getByRole('dialog', { name })).toBeVisible();
        await check(name);
        await page.keyboard.press('Escape');
      }
      expect(problems).toEqual([]);
    });
  });
}

test('works with only the keyboard: type, set flags, go through matches, add a test, save and share', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('./');
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (copied) => void (window.copied = copied);
  });
  // Presses Tab until something has the focus.
  const tabTo = async (target, key = 'Tab') => {
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press(key);
      if (await target.evaluate((node) => node === document.activeElement)) return;
    }
    throw new Error(`Tab does not reach ${target}`);
  };

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to the pattern' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(pattern(page)).toBeFocused();
  await page.keyboard.type('cat \\d');
  await tabTo(page.locator('[data-flag="i"]'));
  await page.keyboard.press('Space');
  await tabTo(text(page));
  await page.keyboard.type('cat 1\nCat 2');
  await expect(status(page)).toHaveText('2 matches');
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.locator('#position')).toHaveText('2 of 2');
  await tabTo(page.getByRole('button', { name: 'Previous match' }));
  await page.keyboard.press('Enter');
  await expect(page.locator('#position')).toHaveText('1 of 2');

  await page.keyboard.press('Alt+2');
  await tabTo(page.getByLabel('New test string'), 'Shift+Tab');
  await page.keyboard.type('CAT 5');
  await page.keyboard.press('Enter');
  await expect(page.locator('#test-count')).toHaveText('1 of 1 test passes');
  await tabTo(page.getByLabel('whole string'));
  await page.keyboard.press('Space');
  await expect(page.locator('#test-count')).toHaveText('1 of 1 test passes');

  await page.keyboard.press('Control+s');
  await page.keyboard.type('Cats');
  await page.keyboard.press('Enter');
  await expect(page.locator('#library-status')).toHaveText('Saved “Cats”.');
  await page.keyboard.press('Escape');
  await expect(page.locator('#saved-patterns')).toBeFocused();

  await page.keyboard.press('Alt+l');
  await expect(page.locator('#share-copy')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.copied)).toContain('#s1=');
  await expect(page.locator('#share-dialog')).toBeHidden();
  await expect(page.locator('#saved-patterns')).toBeFocused();
});

test('gives the focus back after every dialog, panel and message', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await page.goto('./');
  await page.getByRole('button', { name: 'Try an example' }).click();
  const more = page.locator('#more');
  for (const name of dialogNames) {
    await menu(page, name);
    await expect(page.getByRole('dialog', { name })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(more).toBeFocused();
    await menu(page, name);
    await page.getByRole('dialog', { name }).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(more).toBeFocused();
  }
  // Opened with a key or a button, back to where that was.
  const next = page.locator('#next');
  await next.focus();
  for (const key of ['?', 'Alt+l']) {
    await page.keyboard.press(key);
    await expect(page.locator('dialog[open]')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(next).toBeFocused();
  }
  await page.locator('#open-code').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#open-code')).toBeFocused();

  for (const [button, close] of [['#cheat-sheet', '#cheat-close'], ['#saved-patterns', '#library-close']]) {
    await page.locator(button).click();
    await page.keyboard.press('Escape');
    await expect(page.locator(button)).toBeFocused();
    await page.locator(button).click();
    await page.locator(close).click();
    await expect(page.locator(button)).toBeFocused();
  }

  await more.click();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await more.click();
  await page.getByRole('button', { name: 'Clear everything' }).click();
  await page.getByRole('button', { name: 'Keep' }).click();
  await expect(page.locator('#clear')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.goto('./#s1=damaged');
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(more).toBeFocused();
});

test('at 200% zoom nothing is cut off', async ({ page }) => {
  // What a window of 1280 by 800 has left at that zoom.
  await page.setViewportSize({ width: 640, height: 400 });
  await page.goto('./');
  const cutOff = () =>
    page.evaluate(() => {
      const names = [];
      if (document.documentElement.scrollWidth > window.innerWidth) names.push(`page, ${document.documentElement.scrollWidth} wide`);
      const pages = document.scrollingElement.scrollHeight > window.innerHeight;
      for (const node of document.querySelectorAll('button, a, label, input, select, textarea, h1, h2')) {
        if (!node.checkVisibility({ visibilityProperty: true }) || node.closest('.sr-only, .skip-link, .pattern-scroll')) continue;
        const { left, right, bottom, width } = node.getBoundingClientRect();
        const name = node.id || node.textContent.trim().slice(0, 30);
        if (width && (left < -1 || right > window.innerWidth + 1)) names.push(`${name}, beside the page`);
        // Below the window it has to be possible to scroll there.
        let box = node.parentElement;
        while (box && !(/auto|scroll/.test(getComputedStyle(box).overflowY) && box.scrollHeight > box.clientHeight)) box = box.parentElement;
        if (bottom > window.innerHeight + 1 && !box && !pages) names.push(`${name}, below the page`);
        if (node.matches('button') && node.scrollWidth > node.clientWidth + 1) names.push(`${name}, text cut off`);
      }
      return names;
    });
  const check = (where) => expect.poll(cutOff, where).toEqual([]);
  await check('empty page');
  await page.getByRole('button', { name: 'Try an example' }).click();
  await expect(status(page)).toHaveText('3 matches');
  await check('example');
  await page.getByRole('tab', { name: 'Tests' }).click();
  await addTest(page, LOG);
  await check('Tests');
  // This wide, the page has the phone layout.
  for (const name of ['Matches', 'Explain', 'Replace']) {
    await page.getByRole('navigation', { name: 'Show' }).getByRole('button', { name }).click();
    await check(name);
  }
  await page.getByRole('tab', { name: 'Split' }).click();
  await check('Split');
  await page.getByRole('button', { name: 'More actions' }).click();
  await check('menu');
  await page.keyboard.press('Escape');
  for (const name of dialogNames) {
    await menu(page, name);
    await check(name);
    await page.keyboard.press('Escape');
  }
  await savePattern(page, 'Log lines');
  await check('save as');
  await page.keyboard.press('Enter');
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Duplicate “Log lines”' }).click();
  await check('saved patterns');
  // The list pushes the buttons down instead of covering them.
  const list = await page.locator('#library-list').evaluate((node) => node.getBoundingClientRect().top + node.scrollHeight);
  expect((await page.locator('#library-export').boundingBox()).y).toBeGreaterThanOrEqual(list);
});
