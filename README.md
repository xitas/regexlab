# RegexLab

A lightweight, browser-based Regex Tester built with HTML, CSS, and JavaScript.

### Features
- Test regular expressions in real time, exactly as JavaScript runs them.
- Highlight matches and their groups in the text, and list them with positions.
- Support every regex flag.
- Explain a pattern in plain words, in step with its colors and the text.
- Show where a mistake in a pattern is.
- Warn about patterns that can be slow, and suggest a faster one that matches the same.
- Look up and insert syntax from a cheat sheet.
- Try out replacements and splitting.
- Keep a list of strings that should or should not match, checked on every change.
- Save patterns with their tests in the browser, and move them as a JSON file.
- Share your work in a link that holds everything itself.
- Get code for JavaScript, Python, PHP, Java, C# and Go, with what differs there.
- Keyboard shortcuts: press `?` for the list.
- Open text files, or drop them on the page.
- Match with LF or CRLF line endings, set from the opened file.
- Stop slow patterns before they freeze the page.
- Copy patterns, matches and results.
- Install it as an app and use it offline.
- No backend required.

### Technologies
- HTML5
- CSS3
- Vanilla JavaScript

### Usage
Clone the repository and open `index.html` in your browser.

### Privacy
All processing happens locally in your browser. No data is uploaded to a server.
A share link has your work after the `#`, which browsers never send. Anyone with
the link can read it.

### Offline and install
Served over https, the page is saved on the first visit and works offline after
that. A new version waits until you press **Reload**. Browsers that can install
web apps offer **Install app** in the header or the ⋯ menu. On computers, the app
installed with a Chromium browser can also open text and code files. Opened from
disk, everything works except installing.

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
| `npm run test:ports` | Runs the generated code in Python, PHP, Java, C# and Go, and skips the ones that are not installed |
| `npm run test:browser` | Browser tests in Chromium and Firefox |
| `npm run test:browser:chromium` | Browser tests in Chromium only |
| `npm run test:browser:firefox` | Browser tests in Firefox only |
| `npm run screenshots` | Saves screenshots of both themes to `screenshots/` |
| `node tools/sw-version.js` | Gives installed copies the new version: run it after changing any file the page loads |
| `node tools/make-icons.js` | Makes the icons from `assets/icons/icon.svg` |
| `node tools/csp-hash.js` | Updates the Content-Security-Policy after changing an inline script |

The local server is saved for offline use too. If a change does not show up, run
`node tools/sw-version.js` and press **Reload** on the page.

### License
PolyForm Noncommercial 1.0.0 — free for personal and noncommercial
use. Commercial use is not permitted. See LICENSE.
