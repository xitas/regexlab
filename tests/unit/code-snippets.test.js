'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { CodeSnippets, RegexParse, RegexPort } = loadScripts(['RegexCore', 'RegexParse', 'RegexPort', 'CodeSnippets']);

const LANGUAGES = Object.keys(RegexPort.LANGUAGES);

function create(language, source, flags = 'g', more = {}) {
  const parsed = RegexParse.parse(source, flags);
  assert.ok(parsed === null || parsed.tree, source);
  return CodeSnippets.create(language, { source, flags, parsed, ...more });
}
// The line of the code that starts with some text.
const line = ({ code }, start) => code.split('\n').map((each) => each.trim()).find((each) => each.startsWith(start));
const port = (language, source, flags = 'g') => RegexPort.port(RegexParse.parse(source, flags), source, flags, language);

test('JavaScript code gives exactly what JavaScript finds', () => {
  const texts = ["it's a\\b/c", 'a\nb\r\u2028', '`${x}`', '</script>', '😀\ud83d', '$1 "q"'];
  for (const [source, flags] of [["'/\\/[/]", 'g'], ['\\n|\n', 'gu'], ['(?<a>.)(b)?', 'g'], ['a|', ''], ['$', 'gm'], ['', 'g']]) {
    for (const text of texts) {
      const replacement = "$&'\\\n$$$`";
      const { code, notes } = CodeSnippets.create('javascript', { source, flags, parsed: RegexParse.parse(source, flags), replacement, text });
      const printed = [];
      new Function('console', code)({ log: (...values) => printed.push(values) });
      const regex = () => new RegExp(source, flags);
      assert.equal(printed[0][0], regex().test(text));
      const matches = flags.includes('g') ? [...text.matchAll(regex())] : [text.match(regex())].filter(Boolean);
      assert.deepEqual(printed.slice(1, -2).map(([match]) => match), matches.map(([match]) => match));
      assert.deepEqual(printed.at(-2), [text.replace(regex(), replacement)]);
      assert.deepEqual(printed.at(-1), [text.split(regex())]);
      assert.deepEqual(notes, []);
    }
  }
});

test('writes texts as string literals', () => {
  const text = 'a\'b"c\\d$e`f\n\r\t\0\u2028\u202e😀é/';
  const expected = {
    javascript: String.raw`'a\'b"c\\d$e` + '`' + String.raw`f\n\r\t\u0000\u2028\u202E😀é/'`,
    python: String.raw`"a'b\"c\\d$e` + '`' + String.raw`f\n\r\t\u0000\u2028\u202E😀é/"`,
    java: String.raw`"a'b\"c\\d$e` + '`' + String.raw`f\n\r\t\u0000\u2028\u202E😀é/"`,
    csharp: String.raw`"a'b\"c\\d$e` + '`' + String.raw`f\n\r\t\u0000\u2028\u202E😀é/"`,
    go: String.raw`"a'b\"c\\d$e` + '`' + String.raw`f\n\r\t\u0000\u2028\u202E😀é/"`,
    php: String.raw`"a'b\"c\\d\$e` + '`' + String.raw`f\n\r\t\u{0}\u{2028}\u{202E}😀é/"`,
  };
  for (const [language, literal] of Object.entries(expected)) assert.equal(CodeSnippets.STRINGS[language](text), literal, language);
  assert.equal(new Function(`return ${expected.javascript}`)(), text);
  // In single quotes PHP only knows \\ and \'.
  for (const [plain, literal] of [["it's", "'it\\'s'"], ['\\d', "'\\d'"], ['\\\\d', "'\\\\\\d'"], ['a\\', "'a\\\\'"], ["\\'", "'\\\\\\''"], ['$x', "'$x'"]]) {
    assert.equal(CodeSnippets.STRINGS.php(plain), literal);
  }
});

test('writes patterns as raw strings where they can be', () => {
  for (const [language, source, literal] of [
    ['python', '\\d"', `r'\\d"'`],
    ['python', '\\d', 'r"\\d"'],
    ['python', 'a\n', '"a\\n"'],
    ['csharp', '\\d"', '@"\\d"""'],
    ['csharp', 'a\n', '"a\\n"'],
    ['go', '\\d"', '`\\d"`'],
    ['go', '\\d`', '"\\\\d`"'],
    ['java', '\\d"/', '"\\\\d\\"/"'],
  ]) {
    assert.equal(CodeSnippets.PATTERNS[language](source), literal);
  }
  assert.equal(CodeSnippets.PATTERNS.python(`"'a`), `r""""'a"""`);
  assert.equal(CodeSnippets.PATTERNS.python(`a"'`), `r"""a"'"""`);
  assert.equal(CodeSnippets.PATTERNS.python(`'''"`), `"'''\\""`, 'a raw string can’t end in its quote');
  assert.equal(CodeSnippets.PATTERNS.python('a\\\\'), 'r"a\\\\"');
  assert.equal(CodeSnippets.PATTERNS.python('a\\'), '"a\\\\"', 'nor in one backslash');
});

test('PHP patterns get a delimiter that needs no escaping', () => {
  assert.equal(line(create('php', 'a\\/b'), '$pattern'), "$pattern = '/a\\/b/u';");
  assert.equal(line(create('php', '[/]~'), '$pattern'), "$pattern = '#[/]~#u';");
  assert.equal(line(create('php', '/~#%@!'), '$pattern'), "$pattern = '/\\/~#%@!/u';");
  assert.equal(line(create('php', "it's$", 'gi'), '$pattern'), "$pattern = '/it\\'s$/iDu';");
});

test('rewrites the pattern where another language writes it differently', () => {
  for (const [language, source, flags, pattern] of [
    ['python', '(?<n>a)\\k<n>$', '', '(?P<n>a)(?P=n)\\Z'],
    ['python', '^a$', 'm', '^a$'],
    ['python', '\\c+', '', '\\x5Cc+'],
    ['python', '\\u{1F600}\\cA\\v\\/', 'u', '\\U0001F600\\x01\\x0B\\/'],
    ['python', '[]|[^]', '', '[^\\s\\S]|[\\s\\S]'],
    ['python', '[[a]{]}', '', '[\\[a]\\{\\]\\}'],
    ['php', '\\u0041\\v\\cA', '', '\\x41\\x0B\\x01'],
    ['php', '\\u2014$', '', '\\x{2014}$'],
    ['java', '(?<a_b>x)\\k<a_b>\\v$', '', '(?<aB>x)\\k<aB>\\x0B\\z'],
    ['java', '[a&&b]', '', '[a\\&\\&b]'],
    ['java', '[\\w--\\d]', 'v', '[[\\w]&&[^[\\d]]]'],
    ['java', '\\p{Script=Greek}\\p{Letter}\\p{Alphabetic}', 'u', '\\p{IsGreek}\\p{L}\\p{IsAlphabetic}'],
    ['csharp', '(?<n>a)(b)\\1\\2', '', '(?<n>a)(b)\\k<n>\\1'],
    ['csharp', '\\u{1F600}+', 'u', '(?:\\uD83D\\uDE00)+'],
    ['csharp', '[\\w--[aeiou]]', 'v', '[\\w-[aeiou]]'],
    ['go', '(?<n>a)$', '', '(?P<n>a)$'],
    ['go', '\\u{1F600}[]', 'u', '\\x{1F600}[^\\x00-\\x{10FFFF}]'],
    ['go', '[a[bc]]', 'v', '[abc]'],
    ['python', 'a', 'y', 'a'],
    ['java', 'a|b', 'y', '\\G(?:a|b)'],
  ]) {
    assert.equal(port(language, source, flags).pattern, pattern, `${language} ${source}`);
  }
});

test('writes the replacement as each language reads it', () => {
  const write = (language, replacement, source = '(?<year>\\d)(-)', flags = 'g') => line(create(language, source, flags, { replacement }), language === 'php' ? '$replaced' : language === 'java' ? 'String replaced' : language === 'csharp' ? 'string replaced' : 'replaced');
  const all = '$2$<year>0$$1\\$&';
  assert.equal(write('javascript', all), undefined);
  assert.equal(write('python', all), 'replaced = pattern.sub(r"\\g<2>\\g<year>0$1\\\\\\g<0>", text)');
  assert.equal(write('php', all), "$replaced = preg_replace($pattern, '${2}${1}0\\$1\\\\\\${0}', $text);");
  assert.equal(write('java', all), 'String replaced = pattern.matcher(text).replaceAll("$2${year}\\\\0\\\\$1\\\\\\\\$0");');
  assert.equal(write('csharp', all), 'string replaced = regex.Replace(text, @"${1}${year}0$$1\\$&");');
  assert.equal(write('go', all), 'replaced := re.ReplaceAllString(text, `${2}${year}0$$1\\${0}`)');

  // Without g only the first match is replaced.
  assert.match(write('python', 'x', 'a', ''), /, text, count=1\)$/);
  assert.match(write('php', 'x', 'a', ''), /, \$text, 1\);$/);
  assert.match(write('java', 'x', 'a', ''), /replaceFirst/);
  assert.match(write('csharp', 'x', 'a', ''), /, 1\);$/);
  assert.match(create('go', 'a', '').code, /at := re\.FindStringSubmatchIndex/);

  // The text around the match needs a function, except in C#.
  assert.equal(write('python', "$`-$'"), 'replaced = pattern.sub(lambda match: match.string[:match.start()] + "-" + match.string[match.end():], text)');
  assert.match(write('php', '$`'), /preg_replace_callback\(.*substr\(\$text, 0, \$match\[0\]\[1\]\)/);
  assert.match(write('java', '$`$1'), /quoteReplacement\(text\.substring\(0, match\.start\(\)\) \+ Objects\.toString\(match\.group\(1\), ""\)\)/);
  assert.match(write('csharp', '$`'), /@"\$`"/);
  assert.ok(create('go', 'a', 'g', { replacement: '$`' }).notes.some(({ kind, text }) => kind === 'missing' && text.includes('$`')));
  // JavaScript puts nothing for a name that no group has.
  assert.match(write('python', 'a$<none>b'), /r"ab"/);
});

test('lists what is different, from the parsed pattern', () => {
  // [pattern, flags, { language: [kind, words] }]; a language without an entry
  // has no note but “changed” ones, except about splitting.
  for (const [source, flags, expected] of [
    ['abc', 'g', {}],
    ['^[a-c1-3]+$', 'g', {}],
    ['(?=a)a', 'g', { go: ['missing', 'lookahead'] }],
    ['(?<!a)b', 'g', { go: ['missing', 'lookbehind'] }],
    ['(?<=a+)b', 'g', { python: ['missing', 'same number'], php: ['missing', 'without a limit'], java: ['missing', 'without a limit'], go: ['missing', 'lookbehind'] }],
    ['(?<=a{1,2})b', 'g', { python: ['missing', 'same number'], php: ['check', 'PHP 8.4'], go: ['missing', 'lookbehind'] }],
    ['(a)\\1', 'g', { go: ['missing', 'references'] }],
    ['(a)?b\\1', 'g', { python: ['differs', 'took no part'], php: ['differs', 'took no part'], java: ['differs', 'took no part'], csharp: ['differs', 'took no part'], go: ['missing', 'references'] }],
    ['\\d', 'g', { php: ['differs', '[0-9]'], csharp: ['differs', '[0-9]'] }],
    ['\\w', 'g', { php: ['differs', '[A-Za-z0-9_]'], csharp: ['differs', '[A-Za-z0-9_]'] }],
    ['a.b', 'gu', { python: ['differs', 'also matches \\r'], php: ['differs', 'also matches \\r'], csharp: ['differs', 'also matches \\r'], java: ['differs', 'U+0085'], go: ['differs', 'also matches \\r'] }],
    ['a.b', 'gsu', { csharp: ['differs', 'half of an emoji'] }],
    ['^a$', 'gm', { python: ['differs', '\\r?$'], php: ['differs', '\\r?$'], csharp: ['differs', '\\r?$'], java: ['differs', '\\r\\n as one'], go: ['differs', '\\r?$'] }],
    ['a', 'gy', { python: ['missing', 'flag y'], php: ['differs', 'modifier A'], java: ['differs', '\\G'], csharp: ['differs', '\\G'], go: ['missing', 'flag y'] }],
    ['\\p{Lu}', 'gu', { python: ['missing', 'regex package'] }],
    ['\\p{Script=Greek}', 'gu', { python: ['missing', 'no \\p'], php: ['check', 'version of Unicode'], csharp: ['missing', 'no scripts'], java: ['check', 'version of Unicode'], go: ['check', 'version of Unicode'] }],
    ['[a&&b]', 'g', {}],
    ['[\\p{L}&&[a-z]]', 'gv', { python: ['missing', '&&'], php: ['missing', '&&'], csharp: ['missing', '&&'], go: ['missing', '&&'] }],
    ['(?:(?<n>a)|(?<n>b))', 'g', { python: ['missing', 'same name'], java: ['missing', 'same name'], go: ['missing', 'same name'] }],
    ['a{1001}', 'g', { go: ['missing', '1,000'] }],
    ['[😀]', 'g', { python: ['differs', 'one character'], php: ['differs', 'one character'], java: ['differs', 'one character'], go: ['differs', 'one character'] }],
  ]) {
    for (const language of LANGUAGES) {
      const notes = create(language, source, flags).notes.filter(({ kind, text }) => kind !== 'changed' && !text.startsWith('Split'));
      const about = `${language} ${source} ${JSON.stringify(notes)}`;
      if (!expected[language]) {
        assert.deepEqual(notes, [], about);
        continue;
      }
      const [kind, words] = expected[language];
      assert.ok(notes.some((note) => note.kind === kind && note.text.includes(words)), about);
    }
  }
});

test('says what each flag became, and how splitting differs', () => {
  const all = (language, source, flags) => create(language, source, flags).notes.map(({ text }) => text).join('\n');
  assert.match(all('python', '\\d', 'gims'), /g: finditer\(\).*i: re\.IGNORECASE.*m: re\.MULTILINE.*s: re\.DOTALL/);
  assert.match(line(create('python', '\\d', 'gims'), 'pattern'), /re\.IGNORECASE \| re\.MULTILINE \| re\.DOTALL \| re\.ASCII/);
  assert.match(line(create('go', 'a', 'gis'), 're :='), /`\(\?is\)a`/);
  assert.match(all('java', '(a)', 'g'), /Split: Java leaves out the groups/);
  assert.doesNotMatch(all('python', '(a)', 'g'), /Split/);
});

test('a pattern that is too long to compare is copied, with a warning', () => {
  const source = 'ab'.repeat(3000);
  for (const language of LANGUAGES) {
    const { code, notes } = create(language, source, 'gi');
    assert.ok(code.includes(source));
    assert.ok(notes.some(({ kind, text }) => kind === 'check' && text.includes('too long')));
  }
});
