# RegexLab

A lightweight, browser-based Regex Tester built with HTML, CSS, and JavaScript.

### Status
Early development. The page has a header with a System / Light / Dark theme
switch; the regex tester itself is not built yet.

### Planned features
- Test regular expressions in real time.
- Highlight matching patterns.
- Support regex flags.
- Display match results and capture groups.
- Copy regex patterns.
- No backend or installation required.

### Technologies
- HTML5
- CSS3
- Vanilla JavaScript

### Usage
Clone the repository and open `index.html` in your browser.

### Privacy
All processing happens locally in your browser. No data is uploaded to a server.

### Development
The page has no build step and no runtime dependencies. The tools and tests need
Node.js 22 or later:

```sh
npm ci
npx playwright install chromium firefox
```

| Command | What it does |
| --- | --- |
| `npm run serve` | Serves the page at http://127.0.0.1:8417/regexlab/ |
| `npm test` | Unit tests |
| `npm run test:slow` | Slower checks: random patterns, a real timeout, the real server |
| `npm run test:browser` | Browser tests in Chromium and Firefox |
| `npm run test:browser:chromium` | Browser tests in Chromium only |
| `npm run test:browser:firefox` | Browser tests in Firefox only |
| `npm run screenshots` | Saves screenshots of both themes to `screenshots/` |
| `node tools/csp-hash.js` | Updates the Content-Security-Policy after changing an inline script |

### License
PolyForm Noncommercial 1.0.0 — free for personal and noncommercial
use. Commercial use is not permitted. See LICENSE.
