'use strict';

// What the service worker (sw.js) caches and how it answers. No caches and no
// DOM here, so it is tested in Node.
const SwCore = (() => {
  // Written by tools/sw-version.js: do not edit by hand.
  const VERSION = '09542f2c2e05';
  const SHELL = [
    'index.html',
    'manifest.webmanifest',
    'assets/css/style.css',
    'assets/css/tokens.css',
    'assets/js/app.js',
    'assets/js/cheat-sheet.js',
    'assets/js/code-dialog.js',
    'assets/js/code-snippets.js',
    'assets/js/editor.js',
    'assets/js/explain-panel.js',
    'assets/js/highlight.js',
    'assets/js/library-panel.js',
    'assets/js/library.js',
    'assets/js/matches-panel.js',
    'assets/js/pattern-field.js',
    'assets/js/pwa.js',
    'assets/js/regex-core.js',
    'assets/js/regex-explain.js',
    'assets/js/regex-parse.js',
    'assets/js/regex-port.js',
    'assets/js/regex-slow.js',
    'assets/js/regex-worker.js',
    'assets/js/runner.js',
    'assets/js/settings.js',
    'assets/js/share.js',
    'assets/js/sw-core.js',
    'assets/js/tests-panel.js',
    'assets/js/text-files.js',
    'assets/js/text-view.js',
    'assets/js/theme.js',
    'assets/js/virtual-list.js',
    'assets/icons/apple-touch-icon.png',
    'assets/icons/favicon-32.png',
    'assets/icons/favicon.svg',
    'assets/icons/icon-192.png',
    'assets/icons/icon-512.png',
    'assets/icons/icon-maskable-512.png',
  ];
  // End of what tools/sw-version.js writes.

  // Caches are shared with every other app on the same origin.
  const PREFIX = 'regexlab-';
  const SHELL_CACHE = `${PREFIX}shell-${VERSION}`;
  const PAGE = 'index.html';

  // An address inside the app's folder as { path, query }, or null outside it.
  function inScope(url, scope) {
    if (!URL.canParse(url) || !URL.canParse(scope)) return null;
    const { origin, pathname, search } = new URL(url);
    const home = new URL(scope);
    if (origin !== home.origin || !pathname.startsWith(home.pathname)) return null;
    return { path: pathname.slice(home.pathname.length), query: search };
  }

  // How to answer a request: 'page' (network first), 'shell' (saved copy first)
  // or null, which leaves it to the browser.
  function route(method, url, scope) {
    const target = method === 'GET' ? inScope(url, scope) : null;
    if (!target) return null;
    if (target.path === '' || target.path === PAGE) return 'page';
    return !target.query && SHELL.includes(target.path) ? 'shell' : null;
  }

  // The key of the saved copy: only the path, so never a query or the fragment
  // of a share link.
  function keyFor(url, scope) {
    const target = inScope(url, scope);
    return target && (target.path || PAGE);
  }

  // The caches to delete: old ones of this app only.
  const stale = (names) => names.filter((name) => name.startsWith(PREFIX) && name !== SHELL_CACHE);

  // The version of the files that a page was made for.
  const pageVersion = (html) => /<meta name="regexlab-version" content="([^"]*)">/.exec(html)?.[1] ?? '';

  return { VERSION, SHELL, PREFIX, SHELL_CACHE, PAGE, route, keyFor, stale, pageVersion };
})();
