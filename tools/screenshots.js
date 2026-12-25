'use strict';

// Saves the example in both themes at desktop and phone size to screenshots/,
// and the message about a slow pattern.
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { createServer, listen } = require('./serve.js');

const OUTPUT = path.join(__dirname, '..', 'screenshots');
const SIZES = {
  desktop: { viewport: { width: 1280, height: 860 } },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

async function main() {
  const server = createServer();
  const url = await listen(server);
  let browser;
  try {
    browser = await chromium.launch();
    await Promise.all(
      Object.entries(SIZES).map(async ([size, options]) => {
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
    );
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
