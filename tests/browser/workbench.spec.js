'use strict';

const { test, expect } = require('@playwright/test');

// Everything here runs with no console errors and no outside requests.
test.beforeEach(async ({ page, baseURL }, testInfo) => {
  testInfo.problems = [];
  page.on('pageerror', (error) => testInfo.problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && testInfo.problems.push(message.text()));
  page.on('request', (request) => {
    if (!request.url().startsWith(baseURL) && !request.url().startsWith('blob:')) testInfo.problems.push(request.url());
  });
  await page.goto(baseURL);
});

test.afterEach(({}, testInfo) => expect(testInfo.problems).toEqual([]));

const pattern = (page) => page.getByRole('textbox', { name: 'Pattern' });
const text = (page) => page.getByRole('textbox', { name: 'Test text' });
const status = (page) => page.locator('#match-count');
const flag = (page, letter) => page.locator(`[data-flag="${letter}"]`);
const marked = (page) => page.locator('#layer .match');

// Keeps what the page copies, since not every browser lets a test read it.
async function watchCopies(page) {
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (copied) => void (window.copied = copied);
  });
  return () => page.evaluate(() => window.copied);
}

test('matches while typing, and remembers it', async ({ page }) => {
  await test.step('highlights and lists matches', async () => {
    await text(page).fill('cat 12\ndog 7\nCat 3');
    await pattern(page).pressSequentially('\\b(?<word>[a-z]+) (\\d)(x)?');
    await expect(status(page)).toHaveText('2 matches');
    await expect(page.locator('#group-count')).toHaveText('1 named group · 2 numbered');
    await expect(page.locator('#run-time')).toHaveText(/ms · in background$/);
    await expect(marked(page)).toHaveText(['cat 1', 'dog 7']);
    await expect(page.locator('#layer .match-current')).toHaveText('cat 1');
    await expect(page.locator('#line-numbers')).toHaveText('123');
    const current = page.locator('.match-card-current');
    await expect(current).toContainText('Match 1 · line 1 · 0–5');
    await expect(current.locator('dt')).toHaveText(['word', '2', '3']);
    await expect(current.locator('.value')).toHaveText(['cat', '1', 'didn’t take part']);
  });

  await test.step('flags', async () => {
    await flag(page, 'i').click();
    await expect(status(page)).toHaveText('3 matches');
    await expect(page.locator('#flags-text')).toHaveText('/gi');
    await flag(page, 'g').click();
    await expect(status(page)).toHaveText('1 match');
    await expect(page.getByText('Only the first match — add g for all')).toBeVisible();
    await flag(page, 'g').click();
    await flag(page, 'u').click();
    await flag(page, 'v').click();
    await expect(flag(page, 'u')).toHaveAttribute('aria-pressed', 'false');
    await expect(flag(page, 'v')).toHaveAttribute('aria-pressed', 'true');
  });

  await test.step('goes through the matches', async () => {
    await expect(page.locator('#position')).toHaveText('1 of 3');
    await page.keyboard.press('Alt+ArrowDown');
    await expect(page.locator('.match-card-current')).toContainText('Match 2 · line 2 · 7–12');
    await page.keyboard.press('Alt+ArrowUp');
    await page.getByRole('button', { name: 'Previous match' }).click();
    await expect(page.locator('#position')).toHaveText('3 of 3');
    await page.getByRole('button', { name: /^Match 2/ }).click();
    await expect.poll(() => text(page).evaluate((box) => box.value.slice(box.selectionStart, box.selectionEnd))).toBe('dog 7');
    await expect(text(page)).toBeFocused();
  });

  await test.step('names groups under the pointer', async () => {
    await marked(page).first().locator('.group').first().hover({ force: true });
    await expect(page.locator('#tooltip')).toHaveText('Match 1 · group 1 “word”');
  });

  await test.step('keeps dimmed highlights during an error', async () => {
    await pattern(page).press('End');
    await pattern(page).pressSequentially('(');
    await expect(page.locator('#pattern-error')).toBeVisible();
    await expect(pattern(page)).toHaveAttribute('aria-invalid');
    await expect(marked(page)).toHaveCount(3);
    await expect(marked(page).first()).toHaveCSS('opacity', '0.45');
    await pattern(page).press('Backspace');
    await expect(page.locator('#pattern-error')).toBeHidden();
    await expect(marked(page).first()).toHaveCSS('opacity', '1');
  });

  await test.step('copies', async () => {
    const copied = await watchCopies(page);
    await page.getByRole('button', { name: 'Copy', exact: true }).click();
    await expect.poll(copied).toBe('/\\b(?<word>[a-z]+) (\\d)(x)?/giv');
    await page.getByRole('button', { name: 'Copy matches' }).click();
    await expect.poll(copied).toBe('cat 1\ndog 7\nCat 3');
  });

  await test.step('remembers the work, until it is cleared', async () => {
    await page.getByRole('separator', { name: /matches/ }).press('ArrowLeft');
    await page.reload();
    await expect(status(page)).toHaveText('3 matches');
    await expect(page.getByRole('separator', { name: /matches/ })).toHaveAttribute('aria-valuenow', '336');
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('button', { name: 'Clear everything' }).click();
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(pattern(page)).toHaveValue('');
    await expect(marked(page)).toHaveCount(0);
    const keys = () => page.evaluate(() => Object.keys(localStorage).filter((key) => /pattern|text|replacement|columns/.test(key)));
    await expect.poll(keys).toEqual([]);
    await page.reload();
    await expect(text(page)).toHaveValue('');
  });
});

test('replaces, splits and opens files', async ({ page }) => {
  const copied = await watchCopies(page);
  await text(page).fill('a1,b2');
  await pattern(page).fill('([a-z])(\\d)|(,)');

  await test.step('replace', async () => {
    await page.getByRole('tab', { name: 'Replace' }).click();
    await page.getByLabel('Replace with').fill('$2$1');
    await expect(page.locator('#replace-status')).toHaveText('3 replacements');
    await expect(page.locator('#replace-preview .view-code')).toHaveText('1a2b');
    await expect(page.locator('#replace-preview .match')).toHaveText(['1a', '', '2b']);
    await page.getByRole('button', { name: 'Copy result' }).click();
    await expect.poll(copied).toBe('1a2b');
  });

  await test.step('split', async () => {
    await page.getByRole('tab', { name: 'Replace' }).press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Split' })).toBeFocused();
    await expect(page.locator('#split-status')).toHaveText('13 parts');
    await expect(page.locator('#split-list li').nth(1)).toHaveText('group 1a');
    await expect(page.locator('#split-list li').nth(3)).toHaveText('group 3didn’t take part');
    await page.locator('#copy-split').click();
    await expect.poll(async () => JSON.parse(await copied()).slice(0, 5)).toEqual(['', 'a', '1', null, '']);
  });

  await test.step('open a file', async () => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('tab', { name: 'Test text' }).click();
    await page.getByRole('button', { name: 'Open file' }).click();
    await (await chooser).setFiles({ name: 'old.txt', mimeType: 'text/plain', buffer: Buffer.from('caf\xe9 a1\nb2', 'latin1') });
    await expect(text(page)).toHaveValue('café a1\nb2');
    await expect(page.locator('#file-note')).toContainText('old.txt · Windows-1252');
    await expect(status(page)).toHaveText('2 matches');
  });

  await test.step('drop a file; a binary one is refused', async () => {
    const drop = (name, content) =>
      page.evaluate(
        ([fileName, data]) => {
          const files = new DataTransfer();
          files.items.add(new File([data], fileName));
          document.getElementById('editor').dispatchEvent(new DragEvent('drop', { dataTransfer: files, bubbles: true, cancelable: true }));
        },
        [name, content],
      );
    await drop('image.png', 'a\0\0b');
    await expect(page.locator('#file-note')).toContainText('image.png” looks like a binary file');
    await expect(text(page)).toHaveValue('café a1\nb2');
    await drop('new.txt', 'z9');
    await expect(text(page)).toHaveValue('z9');
  });
});

test('uses the line endings of the file', async ({ page }) => {
  const copied = await watchCopies(page);
  const open = (content) => page.locator('#file').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from(content) });
  const tip = page.locator('#endings-tip');
  const titles = page.locator('.match-title');
  await flag(page, 'm').click();

  await test.step('CRLF is recognized, and $ with m matches before it', async () => {
    await open('foo\r\nbar\r\nfoo');
    await expect(page.getByLabel('CRLF')).toBeChecked();
    await expect(text(page)).toHaveValue('foo\nbar\nfoo');
    await pattern(page).fill('foo$');
    await expect(titles).toHaveText(['Match 1 · line 1 · 0–3', 'Match 2 · line 3 · 10–13']);
    await expect(marked(page)).toHaveText(['foo', 'foo']);
    await expect(tip).toBeVisible();
    await page.getByRole('button', { name: /^Match 2/ }).click();
    await expect.poll(() => text(page).evaluate((box) => box.selectionStart)).toBe(8);
    await pattern(page).fill('\\$');
    await expect(tip).toBeHidden();
  });

  await test.step('the switch changes what the engine sees', async () => {
    await pattern(page).fill('foo\\r?$');
    await expect(titles).toHaveText(['Match 1 · line 1 · 0–4', 'Match 2 · line 3 · 10–13']);
    await expect(page.locator('#match-count')).toHaveText('2 matches');
    await titles.last().click();
    await page.locator('#endings').getByText('LF', { exact: true }).click();
    await expect(titles).toHaveText(['Match 1 · line 1 · 0–3', 'Match 2 · line 3 · 8–11']);
    await expect(tip).toBeHidden();
    await page.locator('#endings').getByText('CRLF').click();
    await expect(titles.last()).toHaveText('Match 2 · line 3 · 10–13');
    await expect(page.getByText('2 of 2')).toBeVisible();
  });

  await test.step('results and copies have the same line endings', async () => {
    await page.getByRole('tab', { name: 'Replace' }).click();
    await page.getByLabel('Replace with').fill('x\ny');
    await pattern(page).fill('foo$');
    await expect(page.locator('#replace-preview .view-code')).toHaveText(['x', 'y', 'bar', 'x', 'y']);
    await page.getByRole('button', { name: 'Copy result' }).click();
    await expect.poll(copied).toBe('x\r\ny\r\nbar\r\nx\r\ny');
    await page.getByRole('tab', { name: 'Split' }).click();
    await pattern(page).fill('\\n');
    await expect(page.locator('#split-list .value')).toHaveText(['foo␍', 'bar␍', 'foo']);
    await page.getByRole('tab', { name: 'Test text' }).click();
  });

  await test.step('they are remembered with the text', async () => {
    await page.reload();
    await expect(page.getByLabel('CRLF')).toBeChecked();
    await expect(status(page)).toHaveText('2 matches');
  });

  await test.step('mixed line endings are kept, read-only', async () => {
    await open('foo\r\nbar\nfoo\r');
    await expect(page.getByText('Mixed line endings')).toBeVisible();
    await expect(page.locator('#endings')).toBeHidden();
    await pattern(page).fill('\\r');
    await expect(titles).toHaveText(['Match 1 · line 1 · 3–4', 'Match 2 · line 3 · 12–13']);
    await expect(page.locator('#large-view .view-code')).toHaveText(['foo␍', 'bar', 'foo␍']);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(text(page)).toHaveValue('foo\nbar\nfoo\n');
    await expect(page.getByLabel('LF', { exact: true })).toBeChecked();
    await expect(status(page)).toHaveText('0 matches');
  });

  await test.step('a file with LF switches back', async () => {
    await open('a\r\nb');
    await expect(page.getByLabel('CRLF')).toBeChecked();
    await open('a\nb');
    await expect(page.getByLabel('LF', { exact: true })).toBeChecked();
  });
});

// The parts of the pattern with a class, such as p-error.
const parts = (page, name) => page.locator(`#pattern-layer .${name}`);
const active = (page) => page.locator('.explain-active');

test('colors and explains the pattern', async ({ page }) => {
  await text(page).fill('2026-12 ERROR x\n2027-01 WARN');

  await test.step('colors its parts, in the same place as the text box', async () => {
    await pattern(page).fill('(?<date>\\d{4}-\\d+) (ERROR|WARN)$');
    await expect(parts(page, 'p-group')).toHaveText(['(?<date>', ')', '(', ')']);
    await expect(parts(page, 'p-quantifier')).toHaveText(['{4}', '+']);
    await expect(parts(page, 'p-set')).toHaveText(['\\d', '\\d']);
    await expect(parts(page, 'p-anchor')).toHaveText('$');
    const tints = await parts(page, 'p-group').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).color));
    expect(new Set(tints).size).toBe(2);
    // Weights must not make the layer wider than the same text without them.
    const [layer, plain, box] = await page.evaluate(() => {
      const node = document.getElementById('pattern-layer');
      const width = node.getBoundingClientRect().width;
      const copy = node.cloneNode();
      copy.textContent = node.textContent;
      node.replaceWith(copy);
      const plainWidth = copy.getBoundingClientRect().width;
      copy.replaceWith(node);
      return [width, plainWidth, document.getElementById('pattern').getBoundingClientRect().width];
    });
    expect(Math.abs(layer - plain)).toBeLessThan(0.1);
    expect(Math.abs(layer - box)).toBeLessThan(0.1);
  });

  await test.step('pairs brackets at the caret', async () => {
    await page.keyboard.press('End');
    await expect(parts(page, 'p-pair')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(parts(page, 'p-pair')).toHaveText(['(', ')']);
    await expect(active(page)).toHaveText('Group 2');
    await page.keyboard.press('Home');
    await expect(parts(page, 'p-pair')).toHaveText(['(?<date>', ')']);
    await expect(active(page)).toHaveText('Group “date”');
  });

  await test.step('points from the pattern to the explanation', async () => {
    await parts(page, 'p-quantifier').first().hover({ force: true });
    await expect(active(page)).toHaveText('4 digits');
    await expect(parts(page, 'p-pointed')).toHaveText(['\\d', '{4}']);
  });

  await test.step('points from the explanation to the pattern and the text', async () => {
    await page.locator('.explain-item', { hasText: 'either “ERROR” or “WARN”' }).hover();
    await expect(parts(page, 'p-pointed')).toHaveText(['ERROR', '|', 'WARN']);
    await page.locator('.explain-item', { hasText: 'Group “date”' }).hover();
    await expect(page.locator('#layer .group-pointed')).toHaveText('2027-01');
    await page.locator('#matches-title').hover();
    await expect(page.locator('#layer .group-pointed')).toHaveCount(0);
  });

  await test.step('collapses groups', async () => {
    const toggle = page.getByRole('button', { name: 'Group “date”' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByText('4 digits')).toBeHidden();
    await pattern(page).press('End');
    await page.keyboard.type('x?');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('.explain-item').last()).toHaveText('optional: “x”');
  });

  await test.step('flags change the words', async () => {
    await expect(page.locator('#explain-tree')).toContainText('the end of the text');
    await flag(page, 'm').click();
    await expect(page.locator('#explain-tree')).toContainText('the end of a line (also before \\r)');
  });

  await test.step('underlines a mistake where it is', async () => {
    await pattern(page).fill('ab(c|*)');
    await expect(parts(page, 'p-error')).toHaveText('*');
    await expect(page.locator('#pattern-error')).toHaveText('Nothing to repeat at 5');
    await expect(parts(page, 'p-group')).toHaveText('(');
    await expect(page.getByText('The explanation returns when the pattern is valid.')).toBeVisible();
    await pattern(page).fill('ab(c)');
    await expect(parts(page, 'p-error')).toHaveCount(0);
    await expect(page.locator('#pattern-error')).toBeHidden();
  });

  await test.step('scrolls a long pattern along with the caret', async () => {
    await pattern(page).fill('[a-z]+'.repeat(60));
    await page.keyboard.press('End');
    await expect(parts(page, 'p-quantifier').last()).toBeInViewport();
    await page.keyboard.press('Home');
    await expect(parts(page, 'p-class').first()).toBeInViewport();
  });
});

test('has a cheat sheet that inserts into the pattern', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search the cheat sheet' });
  const sheet = page.getByRole('dialog', { name: 'Cheat sheet' });
  await pattern(page).fill('ab');
  await page.keyboard.press('ArrowLeft');
  await page.getByRole('button', { name: 'Cheat sheet' }).click();
  await expect(search).toBeFocused();

  await search.fill('digit 0 to 9');
  await expect(sheet.getByRole('listitem')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(pattern(page)).toHaveValue('a\\db');
  await expect(pattern(page)).toBeFocused();

  // A group goes around what is selected.
  await page.keyboard.press('Shift+End');
  await search.fill('named');
  await sheet.getByRole('button', { name: /^\(\?<name>…\)/ }).click();
  await expect(pattern(page)).toHaveValue('a\\d(?<name>b)');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(pattern(page)).toHaveValue('a\\db');

  await search.fill('ignore case');
  await sheet.getByRole('button', { name: /^i/ }).click();
  await expect(flag(page, 'i')).toHaveAttribute('aria-pressed', 'true');
  await search.fill('$&');
  await search.press('Enter');
  await expect(page.getByLabel('Replace with')).toHaveValue('$&');

  await search.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Cheat sheet' })).toBeFocused();
});

// The message about a slow pattern, the same on every screen size.
async function expectBanner(page, buttons = ['Allow 5 s']) {
  const banner = page.getByRole('alert');
  await expect(banner).toContainText('This pattern took too long on this text. It may be backtracking too much.');
  await expect(banner).toHaveCSS('background-color', 'rgb(58, 47, 34)');
  await expect(banner.getByRole('button')).toHaveText(buttons);
  let box, bar;
  await expect(async () => {
    box = await banner.boundingBox();
    bar = await page.locator('.pattern-bar').boundingBox();
    const below = await page.locator('#workbench').boundingBox();
    expect(box.y).toBeGreaterThan(bar.y + bar.height);
    expect(below.y).toBeGreaterThan(box.y + box.height);
    expect((await banner.getByRole('button').first().boundingBox()).height).toBeGreaterThanOrEqual(43.9);
  }).toPass({ timeout: 5000 });
  return { box, bar };
}

test('stops slow patterns and can allow more time once', async ({ page }) => {
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByLabel('Time limit').selectOption('0.25 s');
  await page.keyboard.press('Escape');
  await text(page).fill(`${'a'.repeat(40)}!`);
  await pattern(page).fill('a+');
  await expect(status(page)).toHaveText('1 match');
  await pattern(page).fill('(a+)+$');
  await expect(page.locator('#slow-note')).toHaveText('This part may be slow on some texts: (a+)+');
  await expect(parts(page, 'p-slow')).toHaveText(['(', 'a', '+', ')', '+']);
  await expect(page.locator('#slow-title')).toHaveText('Stopped after 0.25 seconds');
  await expect(page.locator('#slow-note')).toBeHidden();
  await expectBanner(page, ['Use suggestion', 'Allow 5 s']);
  await expect(marked(page).first()).toHaveCSS('opacity', '0.45');

  await page.getByRole('button', { name: 'Allow 5 s' }).click();
  await expect(status(page)).toHaveText('Matching…');
  await expect(page.locator('#slow-title')).toHaveText('Stopped after 5 seconds', { timeout: 8000 });
  await expect(page.getByRole('button', { name: 'Allow 5 s' })).toBeHidden();

  // The longer limit was for that run only, and matching still works.
  await pattern(page).fill('(a+)+b$');
  await expect(page.locator('#slow-title')).toHaveText('Stopped after 0.25 seconds');
  await pattern(page).fill('a!');
  await expect(status(page)).toHaveText('1 match');
  await expect(page.locator('#slow-banner')).toBeHidden();

  // A tip when no rewrite is known to be the same, otherwise the rewrite.
  await pattern(page).fill('(\\w|a)+$');
  await expect(page.locator('#slow-suggestion')).toContainText('Tip: (\\w|a)+ can match the same text in several ways.');
  await expectBanner(page);
  await pattern(page).fill('(a+)+$');
  await expect(page.locator('#slow-suggestion')).toHaveText('Try (a+)$ instead — it matches the same text.');
  await page.getByRole('button', { name: 'Use suggestion' }).click();
  await expect(pattern(page)).toHaveValue('(a+)$');
  await expect(status(page)).toHaveText('0 matches');
  await expect(page.locator('#slow-banner')).toBeHidden();
  await expect(page.locator('#slow-note')).toBeHidden();
});

// Compares marks with the text box itself: the character under the start of
// each mark in sight must be the one the match starts with.
async function expectAligned(page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const box = document.getElementById('text');
        const area = document.getElementById('editor').getBoundingClientRect();
        const wrong = [];
        let checked = 0;
        for (const mark of document.querySelectorAll('#layer .match')) {
          const rect = mark.getClientRects()[0];
          if (!rect || rect.top < area.top || rect.bottom > area.bottom) continue;
          const caret = document.caretPositionFromPoint(rect.left + 2, (rect.top + rect.bottom) / 2);
          const word = mark.textContent;
          if (caret?.offsetNode !== box || box.value.slice(caret.offset, caret.offset + word.length) !== word) wrong.push(word);
          checked++;
        }
        return { wrong, enough: checked > 5 };
      }),
    )
    .toEqual({ wrong: [], enough: true });
}

test('keeps highlights on their text', async ({ page }) => {
  const lines = Array.from({ length: 400 }, (_, i) =>
    i % 7 === 3 ? '' : `${i} key${i}=${'long value with\ttabs and 日本語 😀 '.repeat(i % 5)} key${i}b=end   `,
  );
  await text(page).fill(lines.join('\n'));
  await pattern(page).fill('key\\w+');
  await expect(status(page)).toHaveText('686 matches');
  await expectAligned(page);

  await test.step('after scrolling and resizing', async () => {
    await page.locator('#editor').evaluate((area) => (area.scrollTop = area.scrollHeight / 2));
    await expectAligned(page);
    await page.setViewportSize({ width: 900, height: 600 });
    await expectAligned(page);
    await page.setViewportSize({ width: 1500, height: 900 });
    await expectAligned(page);
  });

  await test.step('while typing, before new matches arrive', async () => {
    await page.locator('#editor').evaluate((area) => (area.scrollTop = 0));
    const aligned = await text(page).evaluate((box) => {
      box.focus();
      const results = [];
      for (const [at, added] of [[0, 'xx\n\n'], [40, 'key '], [2, '\n']]) {
        box.setSelectionRange(at, at);
        document.execCommand('insertText', false, added);
        // The layer must have the same lines as the text box right away.
        const layer = [...document.querySelectorAll('.layer-line')].map((line) => line.textContent).join('\n');
        results.push(layer === box.value);
      }
      return results;
    });
    expect(aligned).toEqual([true, true, true]);
    await expectAligned(page);
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\n\nkeyLast');
    await expect(status(page)).toHaveText('687 matches');
    await expect(marked(page).filter({ hasText: 'keyLast' })).toBeInViewport();
    await expectAligned(page);
  });
});

test('shows a very long text read-only until Edit is chosen', async ({ page }) => {
  const lines = Array.from({ length: 13_000 }, (_, i) => `line ${i + 1}`).join('\n');
  await pattern(page).fill('\\d+$');
  await flag(page, 'm').click();
  await page.locator('#file').setInputFiles({ name: 'big.log', mimeType: 'text/plain', buffer: Buffer.from(lines) });
  await expect(status(page)).toHaveText('10,000+ matches');
  await expect(page.getByText('Showing first 10,000 of more')).toBeVisible();
  const view = page.locator('#large-view');
  await expect(view.locator('.match').first()).toHaveText('1');
  await expect(text(page)).toBeHidden();

  await page.getByRole('button', { name: 'Previous match' }).click();
  await expect(page.locator('.match-card-current')).toContainText('Match 10000 · line 10000');
  await expect(view.locator('.match-current')).toBeInViewport();
  await expect.poll(() => page.locator('#large-view *, #match-list *').count()).toBeLessThan(600);

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(text(page)).toBeFocused();
  await expect(marked(page).first()).toBeAttached();
});

test('has a phone layout', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(baseURL);
  await page.getByRole('button', { name: 'Try an example' }).click();
  await expect(status(page)).toHaveText('3 matches');
  const tabs = page.getByRole('navigation', { name: 'Show' });
  const show = (name) => tabs.getByRole('button', { name }).click();

  const checkSize = async () => {
    const small = () => page.evaluate(() =>
      [...document.querySelectorAll('button, select, input, textarea')]
        .filter((node) => node.checkVisibility())
        .map((node) => [node.id || node.value || node.textContent, (node.closest('.pattern-field, label:has([type="radio"], [type="checkbox"])') ?? node).getBoundingClientRect()])
        .filter(([, box]) => box.width < 43.9 || box.height < 43.9)
        .map(([name]) => name),
    );
    await expect.poll(small).toEqual([]);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  };

  await expect(text(page)).toBeVisible();
  // iOS zooms in on smaller ones. This includes fields that are hidden now.
  const sizes = await page.evaluate(() =>
    [...document.querySelectorAll('input:not([type="radio"], [type="checkbox"], [type="file"]), select, textarea, [contenteditable]')].map((field) => [
      field.id,
      parseFloat(getComputedStyle(field).fontSize),
    ]),
  );
  expect(sizes.map(([id]) => id)).toEqual(expect.arrayContaining(['pattern', 'text', 'replacement', 'time-limit', 'cheat-search', 'new-test', 'library-search', 'library-name']));
  expect(sizes.filter(([, size]) => size < 16)).toEqual([]);
  await checkSize();

  await test.step('the header has only the menu, which holds the settings', async () => {
    await expect(page.locator('.site-header button:visible')).toHaveCount(1);
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('button', { name: 'Dark theme' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.getByRole('button', { name: 'Copy pattern' })).toBeEnabled();
    await page.locator('#endings').getByText('CRLF').click();
    await expect(page.locator('#crlf-on')).toBeVisible();
    await page.locator('#endings').getByText('LF', { exact: true }).click();
    await page.getByLabel('Time limit').selectOption('0.25 s');
    await checkSize();
    await page.keyboard.press('Escape');
    await expect(page.locator('#more-menu')).toBeHidden();
  });

  await test.step('the less common flags open from a button', async () => {
    await expect(flag(page, 'y')).toBeHidden();
    await page.getByRole('button', { name: 'More flags' }).click();
    await checkSize();
    await flag(page, 'y').click();
    await page.keyboard.press('Escape');
    await expect(flag(page, 'y')).toBeHidden();
    const more = page.getByRole('button', { name: 'More flags, on: y' });
    await expect(more).toHaveClass(/flag-on/);
    await more.click();
    await flag(page, 'y').click();
    await page.locator('.site-title').click();
    await expect(flag(page, 'y')).toBeHidden();
    await expect(status(page)).toHaveText('3 matches');
  });

  await test.step('the tests are next to the text', async () => {
    await page.locator('#add-to-tests').click();
    await page.getByRole('tab', { name: 'Tests' }).click();
    await expect(text(page)).toBeHidden();
    await expect(page.locator('#test-count')).toHaveText('0 of 1 test passes');
    await page.getByLabel('What is expected').selectOption('should not match');
    await expect(page.locator('#test-count')).toHaveText('1 of 1 test passes');
    await expect(page.locator('#tests-label')).toHaveText('1/1');
    await checkSize();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByLabel('Text of the test')).toHaveCSS('font-size', '16px');
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'Text' }).click();
    await expect(text(page)).toBeVisible();
  });

  await test.step('saved patterns, code, link and shortcuts are in the menu', async () => {
    const open = async (name) => {
      await page.getByRole('button', { name: 'More actions' }).click();
      await page.locator('#more-menu').getByRole('button', { name }).click();
    };
    await open('Saved patterns');
    await page.getByRole('button', { name: 'Save…' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Log lines');
    await checkSize();
    await page.getByRole('button', { name: 'Save pattern' }).click();
    await expect(page.locator('.library-name')).toHaveText(['Log lines']);
    await checkSize();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    for (const name of ['Code', 'Copy share link', 'Keyboard shortcuts']) {
      await open(name);
      await expect(page.getByRole('dialog', { name })).toBeVisible();
      await checkSize();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog', { name })).toBeHidden();
    }
  });

  await show('Matches');
  await expect(text(page)).toBeHidden();
  await page.getByRole('button', { name: /^Match 3/ }).click();
  await expect(page.locator('.match-card-current dt')).toHaveText(['date', 'level', '3']);
  await checkSize();
  await page.getByRole('button', { name: 'Show in text' }).click();
  await expect(page.locator('#layer .match-current').last()).toBeInViewport();

  await show('Replace');
  await page.getByLabel('Replace with').fill('$<level>');
  await expect(page.locator('#replace-status')).toHaveText('3 replacements');
  await checkSize();
  await page.getByRole('tab', { name: 'Split' }).click();
  await expect(page.locator('#split-status')).toHaveText('13 parts');

  await show('Explain');
  await expect(page.getByRole('heading', { name: 'Explanation' })).toBeVisible();
  await expect(page.locator('.explain-item').first()).toHaveText('Group “date”');
  await checkSize();
  await page.locator('.explain-item', { hasText: 'Group “level”' }).click();
  await expect(parts(page, 'p-pointed').first()).toHaveText('(?<level>');

  await test.step('the cheat sheet is in the menu and closes after inserting', async () => {
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('button', { name: 'Cheat sheet' }).click();
    await checkSize();
    await page.getByRole('searchbox').fill('any letter');
    await page.getByRole('button', { name: /^\\p\{L\}/ }).click();
    await expect(page.getByRole('dialog', { name: 'Cheat sheet' })).toBeHidden();
    await expect(pattern(page)).toHaveValue(/\\p\{L\}/);
  });

  await test.step('highlights stay on a long text', async () => {
    await show('Text');
    const lines = Array.from({ length: 4000 }, (_, i) => (i % 9 ? `${i} key${i} ${'word '.repeat(i % 12)}` : ''));
    await page.locator('#file').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from(lines.join('\n')) });
    await pattern(page).fill('key\\d+');
    await expect(status(page)).toHaveText('3,555 matches');
    // Any difference per line would add up here.
    await expect(text(page)).toHaveCSS('line-height', '25.5px');
    const apart = () => text(page).evaluate((box) => Math.abs(box.scrollHeight - document.getElementById('layer').getBoundingClientRect().height));
    await expect.poll(apart).toBeLessThan(1);
    await page.locator('#editor').evaluate((area) => (area.scrollTop = area.scrollHeight - 2000));
    await expectAligned(page);
  });

  await test.step('a slow pattern', async () => {
    await text(page).fill(`${'a'.repeat(40)}!`);
    await pattern(page).fill('(a+)+$');
    await expect(page.locator('#slow-title')).toHaveText('Stopped after 0.25 seconds');
    const { box, bar } = await expectBanner(page, ['Use suggestion', 'Allow 5 s']);
    expect([box.x, box.width]).toEqual([bar.x, bar.width]);
    expect(box.y - bar.y - bar.height).toBeCloseTo(14, 0);
    await checkSize();
  });

  await test.step('a wider window gets the controls back in their places', async () => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await expect(page.locator('.site-header').getByRole('button', { name: 'Dark theme' })).toBeVisible();
    await expect(page.locator('.pattern-row').getByRole('button', { name: 'More actions' })).toBeVisible();
    await expect(page.locator('.status-line').getByText('CRLF', { exact: true }).first()).toBeVisible();
    await expect(flag(page, 'y')).toBeVisible();
  });
  await page.close();
});
