'use strict';

// Runs the generated code of each language and compares it with JavaScript.
// Where nothing is listed as different, everything must be the same.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadScripts } = require('../unit/helpers.js');
const { usualCases, randomCases } = require('./cases.js');
const { LANGUAGES } = require('./languages.js');

const { CodeSnippets, RegexPort } = loadScripts(['RegexCore', 'RegexParse', 'RegexPort', 'CodeSnippets']);
const RANDOM_CASES = 1500;
const SEED = 1;

const cases = [...usualCases(), ...randomCases(RANDOM_CASES, SEED)];

function runJavaScript({ source, flags, text, replacement }) {
  const regex = new RegExp(source, flags);
  const matches = regex.global ? [...text.matchAll(regex)] : [text.match(regex)].filter(Boolean);
  const plain = (values) => Array.from(values, (value) => value ?? null);
  const fresh = () => new RegExp(source, flags); // With y, a used one goes on where it stopped.
  return {
    found: text.search(regex) !== -1,
    matches: matches.map(plain),
    replaced: text.replace(fresh(), replacement),
    parts: plain(text.split(regex)),
  };
}

async function runPrograms({ file, project, run, join }, { command, version }, programs) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'regexlab-ports-'));
  try {
    const files = { ...project?.(version), [file]: join(programs) };
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), content);
    const env = { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' };
    const child = spawn(...run(command, file), { cwd: folder, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const read = async (stream) => Buffer.concat(await stream.toArray()).toString();
    const closed = new Promise((resolve, reject) => child.on('error', reject).on('close', resolve));
    const [output, problems, status] = await Promise.all([read(child.stdout), read(child.stderr), closed]);
    assert.equal(status, 0, `The program failed:\n${(problems || output).slice(0, 3000)}`);
    return JSON.parse(output);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  }
}

test('generated code finds the same as JavaScript', { concurrency: true }, async (suite) => {
  const runs = Object.entries(LANGUAGES).map(([id, language]) => {
    const found = language.locate();
    // CI must not skip a language without anyone noticing.
    const skip = found || process.env.CI ? false : `${language.needs} or later is not installed`;
    return suite.test(CodeSnippets.LANGUAGES[id], { skip }, async (t) => {
      assert.ok(found, `${language.needs} or later is not installed`);
      const created = cases
        .map((each) => ({ ...each, ...CodeSnippets.create(id, each) }))
        .filter(({ notes }) => !notes.some(({ kind }) => kind === 'missing'));
      const results = await runPrograms(language, found, created.map(({ code }) => code));

      let compared = 0;
      const wrong = [];
      created.forEach(({ source, flags, text, replacement, parsed, notes }, i) => {
        const { printed, error } = results[i];
        const real = notes.filter(({ kind }) => kind !== 'changed');
        const fail = (expected) => wrong.push(JSON.stringify({ source, flags, text, replacement, expected, printed, error }));
        if (error !== undefined) {
          if (!real.some(({ kind }) => kind === 'check')) fail();
          return;
        }
        // A difference in splitting says nothing about the rest.
        const isSplit = (note) => note.text.startsWith('Split');
        if (!real.every(isSplit)) return;
        const { names, numbers } = RegexPort.port(parsed, source, flags, id);
        const expected = language.prints({ ...runJavaScript({ source, flags, text, replacement }), labels: parsed.groupLabels, names, numbers });
        const last = real.length ? -1 : undefined; // The parts are shown last.
        compared++;
        try {
          assert.deepEqual(printed.slice(0, last), expected.slice(0, last));
        } catch {
          fail(expected);
        }
      });
      t.diagnostic(`${found.version}: ${created.length} programs, ${compared} compared, ${cases.length - created.length} can’t be written`);
      assert.deepEqual(wrong.slice(0, 5), [], `${wrong.length} differences that are not listed`);
      assert.ok(compared > cases.length / 5);
    });
  });
  await Promise.all(runs);
});
