'use strict';

const fs = require('node:fs/promises');
const { test, expect } = require('@playwright/test');
const { pattern, text, status, menu, watchCopies } = require('./helpers.js');

test('matching, saving, moving, sharing and code never load anything outside the app', async ({ page, context, baseURL }) => {
  const requests = [];
  // Of every page, worker and service worker.
  context.on('request', (request) => requests.push(request));
  await page.goto('./');
  const copied = await watchCopies(page);
  const secret = 'https://example.com/secret?q=1 <img src="https://example.com/a.png">';

  await text(page).fill(secret);
  await pattern(page).fill('https:\\/\\/(?<host>\\S+)\\/');
  await expect(status(page)).toHaveText('2 matches');
  await page.getByRole('tab', { name: 'Replace' }).click();
  await page.getByLabel('Replace with').fill('<script src="https://example.com/$<host>"></script>');
  await expect(page.locator('#replace-status')).toHaveText('2 replacements');
  await page.getByRole('tab', { name: 'Tests' }).click();
  await page.getByLabel('New test string').fill(secret);
  await page.keyboard.press('Enter');
  await expect(page.locator('#test-count')).toHaveText('1 of 1 test passes');
  await page.locator('#file').setInputFiles({ name: 'a.html', mimeType: 'text/html', buffer: Buffer.from(secret) });
  await expect(page.locator('#file-note')).toContainText('a.html');

  await page.keyboard.press('Control+s');
  await page.getByLabel('Name', { exact: true }).fill('<img src="https://example.com/b.png">');
  await page.keyboard.press('Enter');
  await expect(page.locator('.library-name')).toHaveCount(1);
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#library-export').click()]);
  const file = await fs.readFile(await download.path());
  await page.locator('#library-file').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: file });
  await expect(page.locator('.library-name')).toHaveCount(2);
  await page.keyboard.press('Escape');

  await menu(page, 'Code');
  for (const tab of await page.locator('#code-tabs').getByRole('tab').all()) await tab.click();
  await expect(page.locator('#code-text')).toContainText('regexp.MustCompile');
  await page.keyboard.press('Escape');
  await menu(page, 'Copy share link');
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect.poll(copied).toContain('#s1=');
  const link = await copied();
  await page.goto('about:blank');
  await page.goto(link);
  await expect(page.locator('#notice-text')).toHaveText('Opened from a shared link.');
  await expect(status(page)).toHaveText('2 matches');

  const own = requests.filter((request) => !request.url().startsWith('blob:'));
  expect(own.length).toBeGreaterThan(30);
  for (const request of own) {
    const { origin, pathname, search } = new URL(request.url());
    expect(origin + pathname).toContain(baseURL);
    // Nothing is added to an address or sent along.
    expect([search, request.method(), request.postData()]).toEqual(['', 'GET', null]);
  }
});

test('does not run inside another page', async ({ page, baseURL }) => {
  await page.setContent(`<iframe src="${baseURL}#s1=abc" width="800" height="400" title="RegexLab"></iframe>`);
  const frame = page.frameLocator('iframe');
  await expect(frame.getByText('RegexLab can’t run inside another page.')).toBeVisible();
  await expect(frame.locator('input, textarea, button')).toHaveCount(0);
  const link = frame.getByRole('link', { name: 'Open RegexLab in its own tab' });
  await expect(link).toHaveAttribute('href', baseURL);
  const [own] = await Promise.all([page.waitForEvent('popup'), link.click()]);
  await expect(own.getByRole('textbox', { name: 'Pattern' })).toBeVisible();
});
