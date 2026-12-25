'use strict';

// Shared by the smaller suites.
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const FILE_URL = pathToFileURL(path.join(__dirname, '..', '..', 'index.html')).href;

const pattern = (page) => page.getByRole('textbox', { name: 'Pattern', exact: true });
const text = (page) => page.getByRole('textbox', { name: 'Test text' });
const status = (page) => page.locator('#match-count');

async function menu(page, name) {
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.locator('#more-menu').getByRole('button', { name }).click();
}

// Errors of the page, as they happen.
function watch(page) {
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  return problems;
}

// Keeps what the page copies, since not every browser lets a test read it.
async function watchCopies(page) {
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (copied) => void (window.copied = copied);
  });
  return () => page.evaluate(() => window.copied);
}

module.exports = { FILE_URL, pattern, text, status, menu, watch, watchCopies };
