'use strict';

// The main paths once, for WebKit, Safari's engine. Chromium and Firefox run the
// full suite instead.
const { test, expect, devices } = require('@playwright/test');
const { FILE_URL, pattern, text, status, menu, watch, watchCopies } = require('./helpers.js');

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.problems = watch(page);
  await page.goto('./');
});

test.afterEach(({}, testInfo) => expect(testInfo.problems).toEqual([]));

test('matches a pattern with flags, and highlights it', async ({ page }) => {
  await text(page).fill('cat 12\ndog 7\nCat 3');
  await pattern(page).pressSequentially('\\b(?<word>[a-z]+) (\\d)');
  await expect(status(page)).toHaveText('2 matches');
  await expect(page.locator('#run-time')).toHaveText(/in background$/);
  await page.locator('[data-flag="i"]').click();
  await expect(status(page)).toHaveText('3 matches');
  await expect(page.locator('#layer .match')).toHaveText(['cat 1', 'dog 7', 'Cat 3']);
  await page.getByRole('button', { name: 'Next match' }).click();
  await expect(page.locator('.match-card-current')).toContainText('Match 2 · line 2 · 7–12');

  // Each mark lies on the text that it is for.
  const apart = () => page.evaluate(() => {
    const box = document.getElementById('text').getBoundingClientRect();
    const layer = document.getElementById('layer').getBoundingClientRect();
    return Math.max(...['left', 'top', 'width', 'height'].map((side) => Math.abs(box[side] - layer[side])));
  });
  await expect.poll(apart).toBeLessThan(1);
});

test('explains the pattern, and says where a mistake is', async ({ page }) => {
  await pattern(page).fill('(?<year>\\d{4})');
  await expect(page.locator('.explain-item')).toHaveText(['Group “year”', '4 digits']);
  await page.locator('.explain-item').last().hover();
  await expect(page.locator('#pattern-layer .p-pointed')).toHaveText(['\\d', '{4}']);
  await pattern(page).fill('ab(c|*)');
  await expect(page.locator('#pattern-error')).toHaveText('Nothing to repeat at 5');
});

test('stops a slow pattern and suggests a faster one', async ({ page }) => {
  await text(page).fill(`${'a'.repeat(40)}!`);
  await pattern(page).fill('(a+)+$');
  // Engines differ in how they search, so this pattern is slow in all of them.
  await expect(page.locator('#slow-title')).toHaveText('Stopped after 1 second');
  await page.getByRole('button', { name: 'Use suggestion' }).click();
  await expect(pattern(page)).toHaveValue('(a+)$');
  await expect(status(page)).toHaveText('0 matches');
});

test('replaces and splits', async ({ page }) => {
  await text(page).fill('a1,b2');
  await pattern(page).fill('([a-z])(\\d)');
  await page.getByRole('tab', { name: 'Replace' }).click();
  await page.getByLabel('Replace with').fill('$2$1');
  await expect(page.locator('#replace-preview .view-code')).toHaveText('1a,2b');
  await page.getByRole('tab', { name: 'Split' }).click();
  await expect(page.locator('#split-status')).toHaveText('7 parts');
});

test('checks the test strings', async ({ page }) => {
  await pattern(page).fill('\\d+');
  await page.getByRole('tab', { name: 'Tests' }).click();
  for (const each of ['12', 'a']) {
    await page.getByLabel('New test string').fill(each);
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('#test-count')).toHaveText('1 of 2 tests pass');
  await page.getByLabel('What is expected').last().selectOption('should not match');
  await page.getByLabel('whole string').first().check();
  await expect(page.locator('#test-count')).toHaveText('2 of 2 tests pass');
});

test('saves a pattern and opens it after a reload', async ({ page }) => {
  await pattern(page).fill('\\d+');
  await page.keyboard.press('ControlOrMeta+s');
  await page.getByLabel('Name', { exact: true }).fill('Numbers');
  await page.keyboard.press('Enter');
  await expect(page.locator('#library-status')).toHaveText('Saved “Numbers”.');
  await page.keyboard.press('Escape');
  await pattern(page).fill('x');
  await expect(page.locator('#unsaved-dot')).toBeVisible();
  await page.reload();
  await expect(pattern(page)).toHaveValue('x');
  await page.getByRole('button', { name: /^Saved patterns/ }).click();
  await page.locator('.library-pick').click();
  await expect(pattern(page)).toHaveValue('\\d+');
});

test('a share link opens the same work', async ({ page, browser, baseURL }) => {
  const copied = await watchCopies(page);
  await pattern(page).fill('é|😀');
  await text(page).fill('é 😀');
  await menu(page, 'Copy share link');
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect.poll(copied).toContain(`${baseURL}#s1=`);
  const other = await browser.newPage();
  await other.goto(await copied());
  await expect(other.locator('#notice-text')).toHaveText('Opened from a shared link.');
  await expect(pattern(other)).toHaveValue('é|😀');
  await expect(status(other)).toHaveText('2 matches');
  await other.close();
});

test('writes code', async ({ page }) => {
  await pattern(page).fill('(?<word>\\w+)');
  await menu(page, 'Code');
  await page.getByRole('tab', { name: 'Python' }).click();
  await expect(page.locator('#code-text')).toContainText('(?P<word>\\w+)');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Code' })).toBeHidden();
});

// The screen, touch and user agent; the project already picks the browser.
const { defaultBrowserType: _, ...iphone } = devices['iPhone 13'];

test.describe('on an iPhone', () => {
  test.use(iphone);

  test('has the phone layout', async ({ page }) => {
    await page.getByRole('button', { name: 'Try an example' }).tap();
    await expect(status(page)).toHaveText('3 matches');
    const tabs = page.getByRole('navigation', { name: 'Show' });
    await tabs.getByRole('button', { name: 'Matches' }).tap();
    await expect(text(page)).toBeHidden();
    await expect(page.locator('.match-card').first()).toBeInViewport();
    await tabs.getByRole('button', { name: 'Explain' }).tap();
    await expect(page.locator('.explain-item').first()).toBeInViewport();
    await menu(page, 'Saved patterns');
    await expect(page.getByRole('dialog', { name: 'Saved patterns' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  });
});

test('works opened from disk', async ({ page }) => {
  await page.goto(FILE_URL);
  await pattern(page).fill('\\d');
  await text(page).fill('1 2');
  await expect(status(page)).toHaveText('2 matches');
  await expect(page.locator('#run-time')).toHaveText(/in background$/);
});
