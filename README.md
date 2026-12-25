<p align="center"><img src="assets/icons/icon-192.png" width="96" height="96" alt=""></p>

<h1 align="center">RegexLab</h1>

<p align="center">Test regular expressions in your browser: see every match, read what the pattern means, and get the code for it, without anything leaving your device.</p>

<p align="center">
  <a href="https://xitas.github.io/regexlab/"><strong>Try it live</strong></a>
</p>

<p align="center">
  <a href="https://github.com/xitas/regexlab/actions/workflows/test.yml"><img src="https://github.com/xitas/regexlab/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-555555" alt="License: PolyForm Noncommercial 1.0.0"></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="media/hero-dark.png">
  <img src="media/hero-light.png" alt="A pattern with three groups on a log file: the explanation in plain words on the left, the text with highlighted matches in the middle, and the list of matches with their groups on the right.">
</picture>

## See it in action

<p align="center"><img src="media/demo.gif" width="720" alt="Typing a pattern while its matches appear, pointing at a group in the explanation, a slow pattern being stopped and replaced with the suggested one, adding test strings, and opening the code in Python."></p>

## Features

**Matches.** Matches and their groups are highlighted while you type, exactly as JavaScript finds them, with every flag. Step through them with the buttons or Alt + ↑ and ↓, and copy them as text or JSON.

**Explanation.** The pattern in plain words, group by group. Point at a part of the pattern, the explanation or a group, and the others show it too. A mistake is underlined where it is.

**Slow patterns.** A pattern that takes too long is stopped before it can freeze the page. RegexLab points out the part that is slow and, where it knows one, suggests a faster pattern that matches the same.

**Tests.** Collect strings that should match and strings that should not. They are checked on every change, also against the whole string.

**Replace and Split.** See the result as you type, with groups in the replacement.

**Code.** The pattern as code for JavaScript, Python, PHP, Java, C# and Go, with a list of what works differently there.

**Saved patterns.** Save patterns with their tests in your browser, and move them to another one as a file.

**Share links.** A link that holds the pattern, the tests and the text, made only when you ask, after a note that anyone with the link can read them.

**Files and line endings.** Open or drop text files. LF and CRLF are set from the file, because they change what matches.

**Cheat sheet.** Search the syntax by what it does, and insert it with a click.

**Offline and install.** Works offline after the first visit and installs as an app. A new version waits until you reload.

**Themes and accessibility.** System, Light and Dark, in black, white and soft grays, with WCAG AA contrast, keyboard use, screen reader labels and a phone layout.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="media/code-dark.png">
  <img src="media/code-light.png" alt="The code dialog with a tab for each language: Python code that uses the pattern, and below it what can find something else in Python and what is only written differently.">
</picture>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/phone-dark.png">
    <img src="media/phone-light.png" width="300" alt="The example on a phone: the pattern with its flags, the text with highlighted matches, and tabs for Text, Matches, Replace and Explain at the bottom.">
  </picture>
</p>

## How matching works

- **Your browser's own engine.** Patterns run as JavaScript regular expressions in your browser, so the matches are the ones your code will get.
- **In the background.** Matching runs in a Web Worker, so the page keeps responding. The worker has no access to the network.
- **A time limit.** A run that takes over 1 second is stopped. You can set the limit from 0.25 to 5 seconds in the ⋯ menu, or allow 5 seconds once.
- **A parser of its own.** The colors, the explanation, the place of a mistake and the code for other languages come from RegexLab's own parser. Your browser stays the judge of whether a pattern is valid.
- **Slow shapes.** In a repeat such as `(a+)+`, the same text can be split over the rounds in many ways, and every further character can double them. RegexLab turns each repeat into a small state machine and warns when one text can take two paths through it. A few such patterns, like this one, have a rewrite that is known to match the same; for others there is a tip.

## Privacy

Nothing leaves your device.

- The page's Content-Security-Policy forbids every network connection (`connect-src 'none'`) and any outside script, style, image or frame; it can only load its own files. A browser test records every request while matching, saving, importing, sharing and opening code, and finds none outside the app's own files.
- Your current work, saved patterns and settings are kept only in your browser (keys starting `regexlab.`). **Clear everything** in the ⋯ menu forgets the current work; saved patterns stay until you delete them.
- A share link is made only when you ask, after a note that anyone with it can read what is in it. Everything is inside the link, after the `#`, which browsers never send to a server.
- Offline use saves only the app's own files, never your patterns or texts.

## Limitations

- Texts up to 5 MB. Texts over 600,000 characters or 12,000 lines, or with a line over 20,000 characters, are read-only at first, so the page stays fast; press **Edit** to change them.
- The first 10,000 matches and split parts are shown. Replacing replaces all.
- Test texts over 100,000 characters are not remembered or saved.
- At most 200 tests for a pattern and 1,000 saved patterns, as far as the browser's storage allows.
- Share links hold at most 32,000 characters. A longer text is left out; **Export all** has no such limit.
- Patterns over 5,000 characters are matched, but not explained.
- The slow-pattern warning can miss a slow pattern, or warn about one that is fast on your text. The time limit catches the rest.
- Matching is always JavaScript's. The code for other languages lists the known differences, but isn't run in the page.
- If a browser can't start a Web Worker, matching runs on the page, without the time limit and only for texts under 10,000 characters. The page says so.

## Keyboard shortcuts

| Action | Windows and Linux | Mac |
|---|---|---|
| Previous or next match | Alt + ↑ or ↓ | ⌥ + ↑ or ↓ |
| Test text, Tests, Replace, Split | Alt + 1 to 4 | ⌥ + 1 to 4 |
| Save the pattern | Ctrl + S | ⌘ + S |
| Copy a share link | Alt + L | ⌥ + L |
| The list of shortcuts | ? | ? |
| Close a dialog or menu | Esc | Esc |

On a Mac, ⌥ with a digit or L types a character while you are in a text box. Firefox on Linux may use Alt + a digit to switch tabs, and in some languages Firefox uses Alt + L for a menu; use the tabs and the ⋯ menu there.

## Browser support

Current versions of Chrome, Edge, Firefox and Safari, on computers and phones. The page needs CSS `:has()`, newer array methods and `deflate-raw` compression streams (for share links): Chrome and Edge 110+, Firefox 121+, Safari 16.4+. Every change is tested in Chromium and Firefox, and the main paths in WebKit, Safari's engine.

| | Chrome, Edge | Firefox | Safari |
| --- | --- | --- | --- |
| Everything else | Yes | Yes | Yes |
| Flag v | 112+ | Yes | 17+ |
| Offline use | 120+ | Yes | 17+ |
| Install app button | Yes | No | No; on iPhone and iPad, use Share, then Add to Home Screen |
| Open files with the installed app | Yes, on computers | No | No |

Opened from a file on disk, everything works except offline use and installing.

## Install and offline use

On GitHub Pages, RegexLab can be installed as an app (from your browser, or **Install app** in the header or the ⋯ menu when the browser offers it) and works offline after the first visit:

- The app (about 375 KB) is saved when you first open it.
- When a new version is out, a quiet bar says **A new version is ready · Reload**. It never reloads by itself, and it waits while you save or import patterns.
- On Chromium desktop browsers, the installed app can open text and code files.
- Opened directly as a file, the page works as before, without installing or offline caching.

## Performance

In Chromium on a laptop:

| What | Result |
|---|---|
| First load, compressed | 114 KB |
| Usable | 0.15 s |
| Usable on "Slow 4G" with a 4 times slower processor | about 2.8 s over HTTP/2, as on GitHub Pages |
| Typing in a text of 10,000 lines | 23 ms per key |
| New matches after an edit in it | 0.1 s |

`npm run perf` measures these over a local HTTP/1.1 server, where the slow connection takes about 4.7 s. After the first visit the app opens from the offline copy.

## Development

No build step: open `index.html`, or serve the folder with `npm run serve` (http://127.0.0.1:8417/regexlab/). The dev dependencies are for tests and pictures only: Playwright and axe-core.

```bash
npm ci
npx playwright install chromium firefox webkit
```

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests in Node: the engine, the parser, explanations, slow patterns, code, saved patterns, share links, the service worker, the page's policy and this README |
| `npm run test:slow` | Fuzzing of the engine, the parser, share links, imports and files, a real timeout and the real server |
| `npm run test:ports` | Runs the generated code in Python, PHP, Java, C# and Go and compares it with JavaScript; skips languages that aren't installed |
| `npm run test:browser` | Page tests in Chromium and Firefox, over a local server and from `file://` |
| `npm run test:browser:chromium` | The page tests in one browser (also `test:browser:firefox`) |
| `npm run test:browser:webkit` | A smoke suite of the main paths in WebKit |
| `npm run test:a11y` | The accessibility audit in Chromium: axe on every screen in both themes, a keyboard-only walk, focus after dialogs, and 200% zoom |
| `npm run serve` | The local server: the site under `/regexlab/`, wrong-case paths rejected like GitHub Pages |
| `npm run perf` | The numbers under Performance |
| `npm run screenshots` | Screenshots of every screen in both themes, into `screenshots/` (not committed) |
| `npm run readme-media` | Makes the README's pictures and demo GIF in `media/` |

**After changing any file the page loads, run `node tools/sw-version.js`.** It gives installed copies the new version; `npm test` fails until you do. The local server is saved for offline use too, so press **Reload** on the page to see the change.

**Time limits.** `npm test` stays under 15 seconds, each browser's suite on Windows under 2 minutes, `npm run test:slow` under 5 minutes, and each CI job under 5 minutes. Tests that would break a limit are made faster first.

Changes are listed in [CHANGELOG.md](CHANGELOG.md).

### Docker (Linux browsers)

CI runs the browser tests in the official Playwright image. To run them the same way locally, use the image tag that matches the installed `@playwright/test` version (1.66.1). The second `-v` keeps the container's `node_modules` separate from yours.

```bash
docker run --rm --ipc=host -v "$PWD:/work" -v /work/node_modules -w /work \
  mcr.microsoft.com/playwright:v1.66.1-noble \
  bash -c "npm ci && npx playwright test"
```

In Git Bash on Windows, put `MSYS_NO_PATHCONV=1` in front of `docker`. Otherwise Git Bash rewrites `/work` into a Windows path and Docker stops with "the working directory … is invalid".

In PowerShell, on one line:

```powershell
docker run --rm --ipc=host -v "${PWD}:/work" -v /work/node_modules -w /work mcr.microsoft.com/playwright:v1.66.1-noble bash -c "npm ci && npx playwright test"
```

### Continuous integration

[`.github/workflows/test.yml`](.github/workflows/test.yml) runs on every pull request and on master, as parallel jobs: the unit and slow tests; the generated code in all five other languages; and the browser tests in Chromium, Firefox and WebKit, with the accessibility audit in the Chromium job. The browser jobs run in the Playwright Docker image. `npm test` checks that the workflow's image matches the installed version.

## Project structure

```
.
├── index.html               # Page markup, and the scripts below in order
├── manifest.webmanifest     # Installing: name, colors, icons and file handlers
├── sw.js                    # Service worker: keeps the app's files for offline use
├── playwright.config.js     # The browser test projects
├── CHANGELOG.md
├── assets/
│   ├── css/tokens.css       # Every color, light and dark (shared with Text Diff)
│   ├── css/style.css        # Styles
│   ├── icons/               # App icons, made by tools/make-icons.js
│   └── js/
│       ├── settings.js      # Saving and loading settings (global: Settings)
│       ├── theme.js         # The System, Light and Dark switch (global: Theme)
│       ├── text-files.js    # Reading text files: encodings and byte order marks (global: TextFiles)
│       ├── highlight.js     # Which parts of a text are matches and groups (global: Highlight)
│       ├── regex-core.js    # The engine: match, replace, split and tests (global: RegexCore)
│       ├── regex-worker.js  # The worker around the engine, without network access (global: RegexWorker)
│       ├── runner.js        # Runs the engine in a worker, with the time limit (global: RegexRunner)
│       ├── text-view.js     # Page UI: a read-only text of any length (global: TextView)
│       ├── editor.js        # Page UI: the text box with highlights and line numbers (global: Editor)
│       ├── virtual-list.js  # Page UI: a list that only draws what is in sight (global: VirtualList)
│       ├── matches-panel.js # Page UI: the list of matches (global: MatchesPanel)
│       ├── regex-parse.js   # The parser for JavaScript patterns (global: RegexParse)
│       ├── regex-explain.js # A pattern in plain words (global: RegexExplain)
│       ├── regex-slow.js    # Slow shapes and faster rewrites (global: RegexSlow)
│       ├── pattern-field.js # Page UI: the pattern in colors (global: PatternField)
│       ├── explain-panel.js # Page UI: the explanation (global: ExplainPanel)
│       ├── cheat-sheet.js   # The cheat sheet (global: CheatSheet)
│       ├── library.js       # Saved patterns, export and import (global: Library)
│       ├── library-panel.js # Page UI: the saved patterns (global: LibraryPanel)
│       ├── tests-panel.js   # Page UI: the test strings (global: TestsPanel)
│       ├── share.js         # Share links (global: Share)
│       ├── regex-port.js    # Patterns for other languages, and what differs (global: RegexPort)
│       ├── code-snippets.js # Code that uses a pattern (global: CodeSnippets)
│       ├── code-dialog.js   # Page UI: the code dialog (global: CodeDialog)
│       ├── pwa.js           # Installing, updates and opened files (global: Pwa)
│       ├── sw-core.js       # What the service worker keeps and how it answers (global: SwCore)
│       └── app.js           # Page UI: connects everything (global: App)
├── media/                   # README pictures and the social preview (not kept offline)
├── tests/
│   ├── unit/                # Node tests (npm test)
│   ├── slow/                # Random and slower tests (npm run test:slow)
│   ├── ports/               # The generated code in other languages (npm run test:ports)
│   └── browser/             # Playwright tests (npm run test:browser, test:browser:webkit, test:a11y)
├── tools/
│   ├── serve.js             # Local server that behaves like GitHub Pages
│   ├── sw-version.js        # Gives the service worker a new version from the app's files
│   ├── csp-hash.js          # Keeps the policy's script hashes in step with the page
│   ├── make-icons.js        # Makes the icons from assets/icons/icon.svg
│   ├── make-social.js       # Makes media/social-preview.png, the repository's social preview
│   ├── make-readme-media.js # Makes the README's pictures (with png.js and gif.js)
│   ├── png.js               # Reads and shrinks screenshots
│   ├── gif.js               # Writes the demo GIF
│   ├── perf.js              # Measures loading and typing
│   └── screenshots.js       # Screenshots of every screen, for checking changes
├── .github/workflows/
│   └── test.yml             # CI
├── LICENSE
└── README.md
```

The scripts are plain (not modules) and load in order, so the page also works when opened from a file. Each defines a single global. The scripts not marked "Page UI" have no page elements of their own and are tested in Node. Matching starts in a Blob worker built from the scripts already loaded, so it inherits the page's policy; `regex-worker.js` is loaded as a worker file only if that can't start.

## Credits

This is other people's work, under its own license.

| What | Used for | License |
| --- | --- | --- |
| [axe-core](https://github.com/dequelabs/axe-core) 4.14.1, by Deque | The accessibility audit, in the tests only; it never reaches the page | MPL-2.0 |
| [Playwright](https://github.com/microsoft/playwright) 1.66.1, by Microsoft | The browser tests and the pictures; it never reaches the page | Apache-2.0 |

## Contributing

Bug reports and ideas are welcome as issues. Pull requests aren't accepted at the moment.

## License

Free for personal and other non-commercial use. Commercial use needs permission: open a GitHub issue to ask. The full terms are in [LICENSE](LICENSE) (PolyForm Noncommercial License 1.0.0).
