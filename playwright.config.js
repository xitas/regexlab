'use strict';

const { defineConfig } = require('@playwright/test');
const { DEFAULT_PORT } = require('./tools/serve.js');

const port = DEFAULT_PORT + 1; // Leaves "npm run serve" free to keep running.
const SEPARATE = /(smoke|a11y)\.spec\.js$/; // These have a project of their own.
const url = `http://127.0.0.1:${port}/regexlab/`;

module.exports = defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  timeout: 30_000,
  reporter: 'list',
  use: { baseURL: url, trace: 'retain-on-failure', actionTimeout: 10_000 },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' }, testIgnore: SEPARATE },
    { name: 'firefox', use: { browserName: 'firefox' }, testIgnore: SEPARATE },
    // WebKit, Safari's engine, runs only the main paths.
    { name: 'webkit', use: { browserName: 'webkit' }, testMatch: /smoke\.spec\.js$/ },
    { name: 'a11y', use: { browserName: 'chromium' }, testMatch: /a11y\.spec\.js$/ },
  ],
  webServer: { command: `node tools/serve.js ${port}`, url, reuseExistingServer: false },
});
