# Changelog

All notable changes to RegexLab. Versions follow [semantic versioning](https://semver.org/).

## 1.0.0 — 2026-12-25

A careful final pass: no new features.

- Safari's engine (WebKit) is now tested too, with a smoke suite of the main paths, as a third browser in CI.
- Accessibility audit with axe on every screen, tab, dialog and banner, on computers and phones, in both themes: no serious or critical problems. Fixed: the previous matches stay readable while the pattern has a mistake or was stopped; the v, y and d flags are named by their visible text on phones; at 200% zoom every button of the saved patterns can be reached; the focus no longer gets lost after dismissing a message or installing.
- Starts about six times sooner on slow connections: every script is fetched at once (about 2.8 s to be usable on a throttled "Slow 4G" connection, from 16.6 s).
- Security: the page won't run inside another site's frame; the Content-Security-Policy is narrower (nothing allowed by default, no data: images); a test forbids turning text into markup or code.
- Old ways to write characters, such as `\c` without a letter, no longer break the warning about slow repeats, and a mistake in that check can no longer reach the rest of the page.
- The three icons of the theme switch have the same visual weight; the moon is a fuller crescent.
- Fuzz runs for share links, imported files and text files, and a test that records every request and finds none outside the app.
- The app shows its version in the list of keyboard shortcuts.

## 0.5.0 — 2026-12-25

Installable app and offline use.

- An app icon, a favicon that follows the theme, and a web app manifest: install RegexLab as an app; on Chromium desktop browsers it opens text and code files.
- A service worker saves the app for offline use. New versions wait for "Reload" and never interrupt saving or importing.
- "Whole string" tests ask whether the pattern can match all of the text, like fullmatch in other languages.
- Alt + L copies a share link.
- The generated code is run in Python, PHP, Java, C# and Go in CI and compared with JavaScript.

## 0.4.0 — 2026-12-25

Tests, saved patterns, sharing and code.

- A list of strings that should or should not match, checked on every change.
- Saved patterns with their tests, kept in the browser, with export and import as a JSON file.
- Share links that hold everything inside the link (after the `#`), with a clear privacy note first.
- Code for JavaScript, Python, PHP, Java, C# and Go, with what differs in each language.
- A list of keyboard shortcuts (?).

## 0.3.0 — 2026-12-25

Understanding the pattern.

- A parser for JavaScript patterns: colors in the pattern, paired brackets, and mistakes underlined where they are.
- An explanation in plain words, linked with the pattern and the matches.
- Warnings about patterns that can be slow, with a faster pattern that matches the same where one is known.
- A searchable cheat sheet that inserts into the pattern.

## 0.2.0 — 2026-12-25

The workbench.

- The pattern bar with every flag, highlighted matches with their groups, and a list to step through them.
- Replace and Split, copying as text or JSON, and text files with encoding detection.
- LF and CRLF line endings, set from the opened file.
- A phone layout with tabs, and System, Light and Dark themes.

## 0.1.0 — 2026-12-25

The start.

- The project, its page, the theme switch, the Content-Security-Policy, and the tests and CI.
- The matching engine: the browser's own regular expressions in a Web Worker, stopped after a time limit.
