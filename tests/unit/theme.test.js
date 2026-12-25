'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, loadScripts, fakeStorage } = require('./helpers.js');

function load(initial) {
  const localStorage = fakeStorage(initial);
  const dataset = {};
  const { Theme } = loadScripts(['Settings', 'Theme'], {
    window: { localStorage },
    document: { documentElement: { dataset } },
  });
  return { Theme, dataset, localStorage };
}

test('follows the system by default', () => {
  const { Theme, dataset } = load();
  assert.equal(Theme.current(), 'system');
  assert.deepEqual(dataset, {});
});

test('applies the saved theme as soon as the script loads', () => {
  const { Theme, dataset } = load({ 'regexlab.theme': '"dark"' });
  assert.equal(Theme.current(), 'dark');
  assert.equal(dataset.theme, 'dark');
});

test('treats an unknown saved theme as system', () => {
  const { Theme, dataset } = load({ 'regexlab.theme': '"sepia"' });
  assert.equal(Theme.current(), 'system');
  assert.deepEqual(dataset, {});
});

test('choosing a theme applies and saves it; system removes the mark', () => {
  const { Theme, dataset, localStorage } = load();
  Theme.choose('light');
  assert.equal(dataset.theme, 'light');
  assert.equal(localStorage.items.get('regexlab.theme'), '"light"');
  Theme.choose('system');
  assert.deepEqual(dataset, {});
  assert.equal(localStorage.items.get('regexlab.theme'), '"system"');
});

test('rejects unknown themes without changing anything', () => {
  const { Theme, localStorage } = load();
  assert.throws(() => Theme.choose('sepia'), RangeError);
  assert.equal(localStorage.items.size, 0);
});

test('both palettes meet the contrast limits', () => {
  const css = fs.readFileSync(path.join(ROOT, 'assets', 'css', 'style.css'), 'utf8');
  const colors = {};
  for (const [, name, light, dark] of css.matchAll(/--([\w-]+): light-dark\((#\w{6}), (#\w{6})\)/g)) {
    colors[name] = { light, dark };
  }
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5]
      .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  };
  for (const [front, minimum] of [['text', 4.5], ['muted', 4.5], ['control', 3]]) {
    for (const back of ['bg', 'panel']) {
      for (const theme of ['light', 'dark']) {
        const ratio = contrast(colors[front][theme], colors[back][theme]);
        assert.ok(ratio >= minimum, `${theme}: ${front} on ${back} is ${ratio.toFixed(2)}, needs ${minimum}`);
      }
    }
  }
});
