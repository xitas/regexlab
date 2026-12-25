'use strict';

// Saves the example in both themes at desktop and phone size to screenshots/,
// the message about a slow pattern, and the icon in its sizes.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { createServer, listen } = require('./serve.js');

const OUTPUT = path.join(__dirname, '..', 'screenshots');
const SIZES = {
  desktop: { viewport: { width: 1280, height: 860 } },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

// The icon on a light and a dark page, in one image.
async function saveIcons(browser) {
  const folder = path.join(__dirname, '..', 'assets', 'icons');
  const icon = (name, size) => {
    const type = name.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
    return `<img width="${size}" height="${size}" src="data:${type};base64,${fs.readFileSync(path.join(folder, name), 'base64')}">`;
  };
  const row = [icon('favicon.svg', 16), icon('favicon-32.png', 32), icon('apple-touch-icon.png', 180), icon('icon-512.png', 512)].join('');
  const page = await browser.newPage({ viewport: { width: 880, height: 1120 } });
  const style = 'display:flex;align-items:center;gap:28px;height:560px;padding:0 28px;box-sizing:border-box;background:';
  await page.setContent(`<body style="margin:0"><div style="${style}#f2f2f2">${row}</div><div style="${style}#1c1c1c;color-scheme:dark">${row}</div>`);
  const file = path.join(OUTPUT, 'icons.png');
  await page.screenshot({ path: file });
  console.log(file);
  await page.close();
}

async function main() {
  const server = createServer();
  const url = await listen(server);
  let browser;
  try {
    browser = await chromium.launch();
    await Promise.all([
      saveIcons(browser),
      ...Object.entries(SIZES).map(async ([size, options]) => {
        const page = await browser.newPage(options);
        const save = async (name) => {
          const file = path.join(OUTPUT, `${size}-${name}.png`);
          await page.screenshot({ path: file, animations: 'disabled' });
          console.log(file);
        };
        const menu = page.getByRole('button', { name: 'More actions' });
        const theme = async (name) => {
          if (size === 'phone') await menu.click();
          await page.getByRole('button', { name: `${name} theme` }).click();
          if (size === 'phone') await menu.click();
        };

        await page.goto(url);
        await page.getByRole('button', { name: 'Try an example' }).click();
        await page.getByText('3 matches').waitFor();
        await page.keyboard.press('Alt+ArrowDown');
        const openSheet = async () => {
          if (size === 'phone') await menu.click();
          await page.getByRole('button', { name: 'Cheat sheet' }).click();
        };
        const openTab = (name) => page.getByRole('tab', { name }).click();
        const openMenu = async (name) => {
          await menu.click();
          await page.locator('#more-menu').getByRole('button', { name }).click();
        };
        const openSaved = () => (size === 'phone' ? openMenu('Saved patterns') : page.getByRole('button', { name: /^Saved patterns/ }).click());

        // Two saved patterns, the second one with tests and unsaved changes.
        const saveAs = async (name) => {
          await openSaved();
          await page.getByRole('button', { name: /^Save( as)?…$/ }).click();
          await page.getByLabel('Name', { exact: true }).fill(name);
          await page.keyboard.press('Enter');
          await page.getByText(`Saved “${name}”.`).waitFor();
          await page.keyboard.press('Escape');
        };
        await saveAs('Dates and levels');
        await openTab('Tests');
        for (const text of ['2026-12-24 ERROR Payment service timed out', '2026-12-24 INFO User 4821 signed in', 'at 2026-12-25 WARN Disk full', '2026-12-25 WARN Slow']) {
          await page.getByLabel('New test string').fill(text);
          await page.keyboard.press('Enter');
        }
        await page.getByLabel('What is expected').nth(1).selectOption('should not match');
        await page.getByLabel('whole string').nth(2).check();
        await page.getByText('3 of 4 tests pass').waitFor();
        await saveAs('Log lines');
        await openTab('Text');
        await page.locator('[data-flag="i"]').click();
        await page.getByText('3 matches').waitFor();

        for (const name of ['Light', 'Dark']) {
          await theme(name);
          await save(name.toLowerCase());
          if (size === 'phone') await page.getByRole('button', { name: 'Explain', exact: true }).click();
          await page.locator('.explain-item', { hasText: 'Group “level”' }).click();
          await save(`${name.toLowerCase()}-explain`);
          if (size === 'phone') await page.getByRole('button', { name: 'Text', exact: true }).click();
          await openSheet();
          await save(`${name.toLowerCase()}-cheat-sheet`);
          await page.keyboard.press('Escape');
          await openTab('Tests');
          await save(`${name.toLowerCase()}-tests`);
          await openTab('Text');
          await openSaved();
          await save(`${name.toLowerCase()}-saved-patterns`);
          await page.keyboard.press('Escape');
          await openMenu('Code');
          await page.getByRole('tab', { name: 'Python' }).click();
          await save(`${name.toLowerCase()}-code`);
          await page.keyboard.press('Escape');
          // Browsers offer to install only to a person, and there is no new
          // version here, so both are only shown.
          await page.evaluate(() => {
            const event = new Event('beforeinstallprompt', { cancelable: true });
            window.dispatchEvent(event);
            document.getElementById('update-bar').hidden = false;
          });
          if (size === 'phone') await menu.click();
          await save(`${name.toLowerCase()}-install-update`);
          if (size === 'phone') await menu.click();
          await page.evaluate(() => {
            window.dispatchEvent(new Event('appinstalled'));
            document.getElementById('update-bar').hidden = true;
          });
          await openMenu('Copy share link');
          await save(`${name.toLowerCase()}-share`);
          await page.keyboard.press('Escape');
          await openMenu('Keyboard shortcuts');
          await save(`${name.toLowerCase()}-shortcuts`);
          await page.keyboard.press('Escape');
        }

        if (size === 'phone') {
          await menu.click();
          await save('dark-menu');
          await menu.click();
          await page.getByRole('button', { name: 'More flags' }).click();
          await save('dark-flags');
          await page.keyboard.press('Escape');
          await page.getByRole('button', { name: 'Matches', exact: true }).click();
          await save('dark-matches');
          await page.getByRole('button', { name: 'Text', exact: true }).click();
        } else {
          await page.getByRole('tab', { name: 'Replace' }).click();
          await page.getByLabel('Replace with').fill('$<level> on $<date>: $3');
          await page.getByText('WARN on 2026-12-24: Disk usage at 91%').waitFor();
          await save('dark-replace');
          await page.getByRole('tab', { name: 'Test text' }).click();
        }

        await page.getByRole('textbox', { name: 'Test text' }).fill(`${'a'.repeat(40)}!`);
        await page.getByRole('textbox', { name: 'Pattern' }).fill('(a+)+$');
        await page.getByText('Stopped after 1 second').waitFor();
        await save('dark-slow');
        await page.getByRole('textbox', { name: 'Pattern' }).fill('(\\w+\\s?)+-(\\d|*)');
        await page.getByText('Nothing to repeat').waitFor();
        await save('dark-error');
        await page.close();
      }),
    ]);
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
