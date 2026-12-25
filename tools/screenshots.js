'use strict';

// Saves the page in both themes at desktop and phone size to screenshots/.
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { createServer, listen } = require('./serve.js');

const OUTPUT = path.join(__dirname, '..', 'screenshots');
const SIZES = {
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

async function main() {
  const server = createServer();
  const url = await listen(server);
  let browser;
  try {
    browser = await chromium.launch();
    for (const [size, options] of Object.entries(SIZES)) {
      const page = await browser.newPage(options);
      await page.goto(url);
      for (const theme of ['Dark', 'Light']) {
        await page.getByRole('button', { name: theme }).click();
        const file = path.join(OUTPUT, `${size}-${theme.toLowerCase()}.png`);
        await page.screenshot({ path: file, animations: 'disabled' });
        console.log(file);
      }
      await page.close();
    }
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
