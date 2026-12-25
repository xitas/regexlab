'use strict';

const fs = require('node:fs/promises');
const { test, expect } = require('@playwright/test');

// Everything here runs with no console errors and no outside requests.
function watch(page, baseURL, problems) {
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('request', (request) => {
    if (!request.url().startsWith(baseURL) && !request.url().startsWith('blob:')) problems.push(request.url());
  });
}

test.beforeEach(async ({ page, baseURL }, testInfo) => {
  testInfo.problems = [];
  watch(page, baseURL, testInfo.problems);
  await page.goto(baseURL);
});

test.afterEach(({}, testInfo) => expect(testInfo.problems).toEqual([]));

const pattern = (page) => page.getByRole('textbox', { name: 'Pattern', exact: true });
const text = (page) => page.getByRole('textbox', { name: 'Test text' });
const newTest = (page) => page.getByLabel('New test string');
const rows = (page) => page.locator('.test-row');
const row = (page, name) => rows(page).filter({ hasText: name });
const results = (page) => page.locator('.test-status');
const testCount = (page) => page.locator('#test-count');
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const library = (page) => page.getByRole('dialog', { name: 'Saved patterns' });
const names = (page) => page.locator('.library-name');
const said = (page) => page.locator('#library-status');
const notice = (page) => page.locator('#notice-text');
const openLibrary = (page) => page.getByRole('button', { name: /^Saved patterns/ }).click();

async function menu(page, name) {
  await button(page, 'More actions').click();
  await page.locator('#more-menu').getByRole('button', { name }).click();
}

// Keeps what the page copies, since not every browser lets a test read it.
async function watchCopies(page) {
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (copied) => void (window.copied = copied);
  });
  return () => page.evaluate(() => window.copied);
}

async function addTests(page, texts) {
  for (const each of texts) {
    await newTest(page).fill(each);
    await newTest(page).press('Enter');
  }
}

test('checks strings that should and should not match', async ({ page }) => {
  await pattern(page).fill('\\d{4}');
  await text(page).fill('in 2026\nin 1999, once\nnone');
  await expect(testCount(page)).toBeEmpty();

  await test.step('adds from the text and by typing', async () => {
    await text(page).evaluate((box) => box.setSelectionRange(10, 10));
    await button(page, 'Add to tests').click();
    await text(page).evaluate((box) => box.setSelectionRange(3, 7));
    await page.locator('#add-to-tests').click();
    await page.keyboard.press('Alt+2');
    await expect(page.getByRole('tab', { name: 'Tests' })).toHaveAttribute('aria-selected', 'true');
    await addTests(page, ['12345', 'abc']);
    await expect(newTest(page)).toHaveValue('');
    await expect(newTest(page)).toBeFocused();
    await expect(page.locator('.test-text')).toHaveText(['in 1999, once', '2026', '12345', 'abc']);
    await expect(results(page)).toHaveText(['Pass', 'Pass', 'Pass', 'Fail']);
    await expect(page.locator('.test-text .match')).toHaveText(['1999', '2026', '1234']);
    await expect(page.locator('#tests-label')).toHaveText('3/4');
    await expect(testCount(page)).toHaveText('3 of 4 tests pass');
  });

  await test.step('what is expected', async () => {
    await row(page, 'abc').getByLabel('What is expected').selectOption('should not match');
    await expect(testCount(page)).toHaveText('4 of 4 tests pass');
    await row(page, '12345').getByLabel('whole string').check();
    await row(page, '2026').getByLabel('whole string').check();
    await expect(results(page)).toHaveText(['Pass', 'Pass', 'Fail', 'Pass']);
    await pattern(page).fill('\\d+');
    await expect(testCount(page)).toHaveText('4 of 4 tests pass');
  });

  await test.step('edits, moves and deletes', async () => {
    await button(row(page, 'abc'), 'Edit').click();
    await page.getByLabel('Text of the test').fill('abc 5');
    await page.keyboard.press('Enter');
    await expect(row(page, 'abc 5').locator('.test-status')).toHaveText('Fail');
    await expect(button(row(page, 'abc 5'), 'Edit')).toBeFocused();
    await button(row(page, 'abc 5'), 'Move up').click();
    await expect(page.locator('.test-text')).toHaveText(['in 1999, once', '2026', 'abc 5', '12345']);
    await button(row(page, '2026'), 'Delete').click();
    await expect(testCount(page)).toHaveText('2 of 3 tests pass');
    await button(page, 'Undo').click();
    await expect(page.locator('.test-text')).toHaveText(['in 1999, once', '2026', 'abc 5', '12345']);
    await expect(testCount(page)).toHaveText('3 of 4 tests pass');
  });

  await test.step('a slow test is stopped, and the matches stay', async () => {
    await addTests(page, [`${'a'.repeat(40)}!`]);
    await pattern(page).fill('(a+)+$');
    await expect(page.locator('#slow-banner')).toBeVisible();
    await expect(testCount(page)).toHaveText('5 tests not run');
    await expect(results(page)).toHaveText(Array(5).fill('Not run'));
    await expect(page.locator('#match-count')).toHaveText('0 matches');
    await pattern(page).fill('\\d+');
    await expect(page.locator('#slow-banner')).toBeHidden();
    await expect(testCount(page)).toHaveText('3 of 5 tests pass');
  });

  await test.step('remembers them', async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await page.reload();
    await expect(testCount(page)).toHaveText('3 of 5 tests pass');
    await expect(row(page, '12345').getByLabel('whole string')).toBeChecked();
  });
});

test('saves, opens and moves patterns between browsers', async ({ page, browser, baseURL }, testInfo) => {
  const dot = page.locator('#unsaved-dot');
  let file;

  await test.step('saves with Ctrl+S and shows unsaved changes', async () => {
    await pattern(page).fill('\\d+');
    await text(page).fill('a 12');
    await page.keyboard.press('Control+s');
    await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
    await page.keyboard.type('Numbers');
    await page.keyboard.press('Enter');
    await expect(said(page)).toHaveText('Saved “Numbers”.');
    await expect(page.locator('#library-form')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(library(page)).toBeHidden();
    await expect(dot).toBeHidden();
    await pattern(page).fill('\\d+\\b');
    await expect(dot).toBeVisible();
    await page.keyboard.press('Control+s');
    await expect(dot).toBeHidden();
  });

  await test.step('saves as, renames and duplicates', async () => {
    await pattern(page).fill('[a-z]+');
    await openLibrary(page);
    await expect(page.locator('#library-state')).toHaveText('Numbers · unsaved changes');
    await button(library(page), 'Save as…').click();
    await page.getByLabel('Name', { exact: true }).fill('Words');
    await button(library(page), 'Save pattern').click();
    await expect(page.locator('#library-state')).toHaveText('Words · saved');
    await button(page, 'Rename “Words”').click();
    await page.getByLabel('New name').fill('Letters');
    await page.keyboard.press('Enter');
    await expect(page.locator('#library-state')).toHaveText('Letters · saved');
    await button(page, 'Duplicate “Numbers”').click();
    await expect(said(page)).toHaveText(/^Duplicated as “Numbers.+”\.$/);
    await expect(names(page)).toHaveCount(3);
  });

  await test.step('deletes with undo, and searches', async () => {
    await button(page, 'Delete “Letters”').click();
    await expect(names(page)).toHaveCount(2);
    await expect(page.locator('#library-state')).toHaveText('The current pattern is not saved.');
    await button(library(page), 'Undo').click();
    await expect(names(page)).toHaveCount(3);
    await expect(page.locator('#library-state')).toHaveText('Letters · saved');
    await page.getByLabel('Search the saved patterns').fill('[a-z');
    await expect(names(page)).toHaveText(['Letters']);
    await page.getByLabel('Search the saved patterns').fill('nothing like it');
    await expect(library(page).getByText('Nothing found.')).toBeVisible();
    await page.getByLabel('Search the saved patterns').fill('');
  });

  await test.step('exports', async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), button(library(page), 'Export all').click()]);
    expect(download.suggestedFilename()).toBe('regexlab-patterns.json');
    file = await fs.readFile(await download.path(), 'utf8');
    expect(JSON.parse(file).patterns).toHaveLength(3);
  });

  await test.step('opens one, and brings unsaved work back', async () => {
    await page.keyboard.press('Escape');
    await pattern(page).fill('not saved');
    await openLibrary(page);
    await page.locator('.library-pick').filter({ hasText: '/\\d+\\b/g' }).first().click();
    await expect(pattern(page)).toHaveValue('\\d+\\b');
    await expect(text(page)).toHaveValue('a 12');
    await expect(library(page)).toBeHidden();
    await button(page.locator('#notice'), 'Restore my previous work').click();
    await expect(pattern(page)).toHaveValue('not saved');
    await expect(page.locator('#notice')).toBeHidden();
  });

  await test.step('imports into another browser, all or nothing', async () => {
    const context = await browser.newContext();
    const other = await context.newPage();
    watch(other, baseURL, testInfo.problems);
    await other.goto(baseURL);
    await openLibrary(other);
    const give = (name, content) => other.locator('#library-file').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content) });
    await give('a.json', file);
    await expect(said(other)).toHaveText('Imported 3 patterns.');
    await give('a.json', file);
    await expect(said(other)).toHaveText('Imported 3 patterns, 3 with a new name because the old one was taken.');
    await expect(names(other)).toHaveCount(6);
    await expect(names(other).getByText('Letters (2)')).toBeVisible();

    await give('b.json', 'not JSON');
    await expect(said(other)).toHaveText('This is not a file with exported patterns.');
    const hostile = JSON.parse(file);
    hostile.patterns[1].name = '<img src=x onerror=alert(1)>';
    hostile.patterns[2].flags = 'gg';
    await give('c.json', JSON.stringify(hostile));
    await expect(said(other)).toHaveText('Nothing was imported: pattern 3 in the file is not valid (the flags).');
    await expect(names(other)).toHaveCount(6);
    hostile.patterns.pop();
    await give('d.json', JSON.stringify(hostile));
    await expect(names(other).getByText('<img src=x onerror=alert(1)>')).toBeVisible();
    await expect(library(other).locator('img')).toHaveCount(0);
    await context.close();
  });
});

test('shares work in a link', async ({ page, browser, baseURL }, testInfo) => {
  const copied = await watchCopies(page);
  await pattern(page).fill('(?<x>é|😀)');
  await page.locator('[data-flag="u"]').click();
  await text(page).fill('é 😀\nb');
  await page.getByRole('tab', { name: 'Tests' }).click();
  await addTests(page, ['é']);
  await page.getByRole('tab', { name: 'Replace' }).click();
  await page.getByLabel('Replace with').fill('[$<x>]');

  await page.keyboard.press('Alt+l');
  const dialog = page.getByRole('dialog', { name: 'Copy share link' });
  await expect(dialog).toContainText('Anyone with this link can read what is in it.');
  await expect(dialog).toContainText('after the #, which browsers never send to a server.');
  await expect(dialog).toContainText('It has the pattern and flags, the replacement, the tests and the test text.');
  await button(dialog, 'Copy link').click();
  await expect(dialog).toBeHidden();
  await expect.poll(copied).toContain('#s1=');
  const link = await copied();
  expect(link).toContain(`${baseURL}#s1=`);

  const context = await browser.newContext();
  const other = await context.newPage();
  watch(other, baseURL, testInfo.problems);
  await other.goto(baseURL);
  await pattern(other).fill('my own work');
  await text(other).fill('mine');

  await test.step('opens in place of other work', async () => {
    // The page is already open, so this only changes what is after the #.
    await other.goto(link);
    await expect(notice(other)).toHaveText('Opened from a shared link.');
    expect(other.url()).toBe(baseURL);
    await expect(pattern(other)).toHaveValue('(?<x>é|😀)');
    await expect(text(other)).toHaveValue('é 😀\nb');
    await expect(other.locator('#flags-text')).toHaveText('/gu');
    await expect(other.locator('#replacement')).toHaveValue('[$<x>]');
    await expect(testCount(other)).toHaveText('1 of 1 test passes');
  });

  await test.step('keeps the previous work, also after a reload', async () => {
    await button(other.locator('#notice'), 'Dismiss').click();
    await other.reload();
    await expect(pattern(other)).toHaveValue('(?<x>é|😀)');
    await menu(other, 'Restore my previous work');
    await expect(pattern(other)).toHaveValue('my own work');
    await expect(text(other)).toHaveValue('mine');
    await expect(testCount(other)).toBeEmpty();
  });

  await test.step('a damaged link opens nothing', async () => {
    await other.goto(link.slice(0, -5));
    await expect(notice(other)).toHaveText(/Nothing was opened\.$/);
    expect(other.url()).toBe(baseURL);
    await expect(pattern(other)).toHaveValue('my own work');
  });

  await test.step('a text too long for a link is left out', async () => {
    await other.goto(baseURL);
    await text(other).evaluate((box) => {
      box.value = Array.from({ length: 9000 }, () => Math.random().toString(36).slice(2)).join(' ').slice(0, 90_000);
      box.dispatchEvent(new Event('input'));
    });
    await menu(other, 'Copy share link');
    await expect(other.locator('#share-contents')).toContainText('too long for a link, so it is left out');
    await expect(button(other, 'Copy link without the test text')).toBeVisible();
  });
  await context.close();
});

test('writes code, and has keyboard shortcuts', async ({ page }) => {
  const copied = await watchCopies(page);
  await pattern(page).fill('(?<word>\\w+)(?<!a+)');
  await text(page).fill('ab "c"');
  await button(page.locator('.column-foot'), 'Code').click();
  const dialog = page.getByRole('dialog', { name: 'Code' });
  const code = page.locator('#code-text');

  await test.step('one tab per language, with differences', async () => {
    await expect(dialog.getByRole('tab')).toHaveText(['JavaScript', 'Python', 'PHP', 'Java', 'C#', 'Go']);
    await expect(code).toContainText('/(?<word>\\w+)(?<!a+)/g');
    await expect(dialog).toContainText('This is exactly what RegexLab runs.');
    await dialog.getByRole('tab', { name: 'Python' }).click();
    await expect(code).toContainText('(?P<word>\\w+)');
    await expect(dialog.getByRole('heading', { name: 'Differences in Python' })).toBeVisible();
    await expect(dialog.locator('.code-missing')).toContainText('must always match the same number of characters');
    await page.keyboard.press('ArrowRight');
    await expect(dialog.getByRole('tab', { name: 'PHP' })).toBeFocused();
    await expect(code).toContainText('preg_match_all(');
    await button(dialog, 'Copy code').click();
    await expect.poll(copied).toBe(await code.textContent());
  });

  await test.step('remembers the language, and Escape closes', async () => {
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await menu(page, 'Code');
    await expect(dialog.getByRole('tab', { name: 'PHP' })).toHaveAttribute('aria-selected', 'true');
    await button(dialog, 'Close').click();
  });

  await test.step('shortcuts', async () => {
    const list = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await pattern(page).fill('a');
    await pattern(page).press('End');
    await page.keyboard.type('?');
    await expect(pattern(page)).toHaveValue('a?');
    await expect(list).toBeHidden();
    await page.getByRole('tab', { name: 'Split' }).focus();
    await page.keyboard.press('?');
    await expect(list).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    await menu(page, 'Keyboard shortcuts');
    await expect(list).toBeVisible();
    await page.keyboard.press('Escape');
    for (const [i, name] of ['Test text', 'Tests', 'Replace', 'Split'].entries()) {
      await page.keyboard.press(`Alt+${i + 1}`);
      await expect(page.getByRole('tab', { name, exact: true })).toHaveAttribute('aria-selected', 'true');
    }
    await page.keyboard.press('Alt+1');
    await text(page).press('Escape');
    await expect(text(page)).toHaveValue('ab "c"');
    await expect(pattern(page)).toHaveValue('a?');
  });
});
