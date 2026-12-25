'use strict';

// Checks of the page and its scripts as text.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./helpers.js');

const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const html = read('index.html');
const scripts = fs.readdirSync(path.join(ROOT, 'assets', 'js')).map((name) => `assets/js/${name}`);

test('the page only points to its own files', () => {
  const addresses = [...html.matchAll(/\s(?:src|href)="([^"]*)"/g)].map(([, address]) => address).filter((address) => !address.startsWith('#'));
  assert.ok(addresses.length > 30);
  for (const address of addresses) {
    assert.match(address, /^assets\//);
    assert.ok(fs.existsSync(path.join(ROOT, address)), address);
  }
});

// Otherwise browsers get the scripts one after another, which on a slow
// connection takes several times as long.
test('every script at the end of the page is loaded ahead, in the same order', () => {
  const [head, body] = html.split('<body>');
  const find = (part, pattern) => [...part.matchAll(pattern)].map(([, address]) => address);
  const ahead = find(head, /<link rel="preload" as="script" href="([^"]+)">/g);
  assert.deepEqual(ahead, find(body, /<script src="([^"]+)"><\/script>/g));
  const all = [...find(head, /<script src="([^"]+)"><\/script>/g), ...ahead];
  // The service worker loads this one.
  assert.deepEqual(all.sort(), scripts.filter((name) => name !== 'assets/js/sw-core.js').sort());
});
