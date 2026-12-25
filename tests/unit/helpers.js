'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

// The file in assets/js that defines each global.
const FILES = {
  CheatSheet: 'cheat-sheet.js',
  CodeSnippets: 'code-snippets.js',
  Library: 'library.js',
  Highlight: 'highlight.js',
  MatchesPanel: 'matches-panel.js',
  PatternField: 'pattern-field.js',
  RegexCore: 'regex-core.js',
  RegexExplain: 'regex-explain.js',
  RegexParse: 'regex-parse.js',
  RegexPort: 'regex-port.js',
  RegexRunner: 'runner.js',
  RegexSlow: 'regex-slow.js',
  RegexWorker: 'regex-worker.js',
  Settings: 'settings.js',
  SwCore: 'sw-core.js',
  Share: 'share.js',
  TestsPanel: 'tests-panel.js',
  TextFiles: 'text-files.js',
  TextView: 'text-view.js',
  Theme: 'theme.js',
  VirtualList: 'virtual-list.js',
};

// Runs page scripts together, the way <script> tags share globals, and returns
// their globals.
function loadScripts(names, { window = {}, document = {} } = {}) {
  const source = names
    .map((name) => fs.readFileSync(path.join(ROOT, 'assets', 'js', FILES[name]), 'utf8'))
    .join('\n');
  return new Function('window', 'document', `${source}\nreturn { ${names.join(', ')} };`)(window, document);
}

function fakeStorage(initial = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => void items.set(key, String(value)),
    removeItem: (key) => void items.delete(key),
  };
}

module.exports = { ROOT, loadScripts, fakeStorage };
