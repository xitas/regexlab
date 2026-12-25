'use strict';

// Writes code that uses a pattern, in JavaScript and other languages: test, all
// matches with groups, replace and split. No DOM.
const CodeSnippets = (() => {
  const LANGUAGES = { javascript: 'JavaScript', ...RegexPort.LANGUAGES };
  const SAMPLE = 'Your text';

  // Characters that are written as they are: no control characters, halves of
  // characters or invisible ones that change how the code reads.
  // eslint-disable-next-line no-control-regex
  const UNUSUAL = /[\x00-\x1f\x7f-\x9f\xad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
  const isPlain = (text) => text.search(UNUSUAL) < 0;

  const hex = (code, digits) => code.toString(16).toUpperCase().padStart(digits, '0');
  const NAMED = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };

  // A string between `quote`s with escapes. `special` are characters that need
  // a backslash besides the quote and the backslash itself.
  function quoted(text, quote, escape, special = '') {
    const inside = [...`\\${quote}${special}`];
    const written = text
      .replace(/[^]/g, (char) => (inside.includes(char) ? `\\${char}` : char))
      .replace(UNUSUAL, (char) => NAMED[char] ?? escape(char.charCodeAt(0)));
    return quote + written + quote;
  }

  const four = (code) => `\\u${hex(code, 4)}`;
  const braces = (code) => `\\u{${hex(code, 1)}}`;

  // Texts as string literals.
  const STRINGS = {
    javascript: (text) => quoted(text, "'", four),
    python: (text) => quoted(text, '"', four),
    java: (text) => quoted(text, '"', four),
    csharp: (text) => quoted(text, '"', four),
    go: (text) => quoted(text, '"', four),
    php(text) {
      if (!isPlain(text)) return quoted(text, '"', braces, '$');
      // Only \\ and \' are special here, so other backslashes stay single.
      const written = text.replace(/\\(?=[\\']|$)/g, '\\\\').replace(/'/g, "\\'");
      return `'${written}'`;
    },
  };

  // Patterns as string literals, raw ones where the language has them.
  const PATTERNS = {
    python(text) {
      const quote = ['"', "'", '"""', "'''"].find((each) => !text.includes(each) && !text.endsWith(each[0]));
      const raw = isPlain(text) && quote && !/(?:^|[^\\])(?:\\\\)*\\$/.test(text);
      return raw ? `r${quote}${text}${quote}` : STRINGS.python(text);
    },
    java: STRINGS.java,
    csharp: (text) => (isPlain(text) ? `@"${text.replaceAll('"', '""')}"` : STRINGS.csharp(text)),
    go: (text) => (isPlain(text) && !text.includes('`') ? `\`${text}\`` : STRINGS.go(text)),
    php: STRINGS.php,
  };

  // The flags as they are written in each language, by RegexPort's options.
  const OPTIONS = {
    python: { i: 're.IGNORECASE', m: 're.MULTILINE', s: 're.DOTALL', ascii: 're.ASCII' },
    java: { i: 'Pattern.CASE_INSENSITIVE', unicodeCase: 'Pattern.UNICODE_CASE', m: 'Pattern.MULTILINE', s: 'Pattern.DOTALL' },
    csharp: { i: 'RegexOptions.IgnoreCase | RegexOptions.CultureInvariant', m: 'RegexOptions.Multiline', s: 'RegexOptions.Singleline' },
    php: { i: 'i', m: 'm', s: 's', dollarEnd: 'D', duplicateNames: 'J', anchored: 'A' },
    go: { i: 'i', m: 'm', s: 's' },
  };

  const written = (language, options) => Object.entries(OPTIONS[language]).filter(([name]) => options.has(name)).map(([, text]) => text);

  // A delimiter that is not in the pattern, so that nothing needs escaping.
  function delimit(pattern) {
    const unescaped = pattern.replace(/\\[^]/gu, '');
    if (!unescaped.includes('/')) return ['/', pattern];
    const free = ['~', '#', '%', '@', '!'].find((each) => !pattern.includes(each));
    if (free) return [free, pattern];
    return ['/', pattern.replace(/\\[^]|\//gu, (part) => (part === '/' ? '\\/' : part))];
  }

  // The flags line of the notes: what each JavaScript flag became.
  function flagNotes(flags, language) {
    const all = {
      python: { g: 'finditer() and sub()', i: 're.IGNORECASE', m: 're.MULTILINE', s: 're.DOTALL', u: 'always on', v: 'always on, without its classes' },
      php: { g: 'preg_match_all()', i: 'i', m: 'm', s: 's', u: 'u', v: 'u, without its classes', y: 'A' },
      java: { g: 'a loop with find()', i: 'CASE_INSENSITIVE', m: 'MULTILINE', s: 'DOTALL', u: 'always on', v: 'always on', y: '\\G' },
      csharp: { g: 'Matches()', i: 'IgnoreCase', m: 'Multiline', s: 'Singleline', u: 'nothing the same', v: 'nothing the same', y: '\\G' },
      go: { g: 'FindAll…()', i: '(?i)', m: '(?m)', s: '(?s)', u: 'always on', v: 'always on, without its classes' },
    }[language];
    const parts = [...flags].filter((flag) => all[flag]).map((flag) => `${flag}: ${all[flag]}`);
    return parts.length ? [{ kind: 'changed', text: `Flags here: ${parts.join(' · ')}.` }] : [];
  }

  // ===== Replacements =====

  // Each writes the parts of RegexCore.parseReplacement() as an expression:
  // { value, call? }, where `call` says that value is a function of the match.
  // `ported` is what RegexPort.port() returned.
  const REPLACEMENTS = {
    python(parts, ported) {
      if (parts.some(isAround)) {
        const pieces = parts.map((part) => {
          if (typeof part === 'string') return STRINGS.python(part);
          if (part.type === 'before') return 'match.string[:match.start()]';
          if (part.type === 'after') return 'match.string[match.end():]';
          return part.type ? 'match[0]' : `(match[${number(part, ported)}] or "")`;
        });
        return { value: `lambda match: ${pieces.join(' + ')}` };
      }
      const text = parts.map((part) => (typeof part === 'string' ? part.replaceAll('\\', '\\\\') : `\\g<${name(part, ported)}>`)).join('');
      return { value: PATTERNS.python(text) };
    },
    php(parts, ported) {
      if (parts.some(isAround)) {
        const pieces = parts.map((part) => {
          if (typeof part === 'string') return STRINGS.php(part);
          if (part.type === 'before') return 'substr($text, 0, $match[0][1])';
          if (part.type === 'after') return 'substr($text, $match[0][1] + strlen($match[0][0]))';
          return part.type ? '$match[0][0]' : `($match[${number(part, ported)}][0] ?? '')`;
        });
        return { value: `fn($match) => ${pieces.join(' . ')}`, call: true };
      }
      const text = parts.map((part) => (typeof part === 'string' ? part.replace(/[\\$]/g, '\\$&') : `\${${number(part, ported)}}`)).join('');
      return { value: STRINGS.php(text) };
    },
    java(parts, ported) {
      if (parts.some(isAround)) {
        const pieces = parts.map((part) => {
          if (typeof part === 'string') return STRINGS.java(part);
          if (part.type === 'before') return 'text.substring(0, match.start())';
          if (part.type === 'after') return 'text.substring(match.end())';
          return part.type ? 'match.group()' : `Objects.toString(match.group(${number(part, ported)}), "")`;
        });
        return { value: `match -> Matcher.quoteReplacement(${pieces.join(' + ')})`, call: true };
      }
      const text = parts.map((part, i) => {
        if (typeof part !== 'string') return ported.names[number(part, ported) - 1] ? `\${${name(part, ported)}}` : `$${number(part, ported)}`;
        const escaped = part.replace(/[\\$]/g, '\\$&');
        // A digit would become part of the number before it.
        return typeof parts[i - 1] === 'object' && /^\d/.test(escaped) ? `\\${escaped}` : escaped;
      });
      return { value: STRINGS.java(text.join('')) };
    },
    csharp(parts, ported) {
      const around = { match: '$&', before: '$`', after: "$'" };
      const text = parts.map((part) => (typeof part === 'string' ? part.replaceAll('$', '$$$$') : (around[part.type] ?? `\${${name(part, ported)}}`)));
      return { value: PATTERNS.csharp(text.join('')) };
    },
    go(parts, ported) {
      const text = parts.map((part) => {
        if (typeof part === 'string') return part.replaceAll('$', '$$$$');
        return isAround(part) ? '' : `\${${name(part, ported)}}`;
      });
      return { value: PATTERNS.go(text.join('')) };
    },
  };

  const isAround = (part) => part.type === 'before' || part.type === 'after';

  // The number of the group that a part of a replacement means; 0 is the match.
  const number = (part, ported) => ported.numbers[(part.group ?? 0) - 1] ?? 0;
  const name = (part, ported) => (part.group && ported.names[part.group - 1]) || number(part, ported);

  // Joins texts that are next to each other, and turns names into numbers.
  function simplify(parts, labels) {
    const simple = [];
    for (const part of parts) {
      let next = part;
      if (part.name !== undefined) {
        const group = labels.indexOf(part.name) + 1;
        next = group ? { group } : ''; // JavaScript puts nothing for an unknown name.
      }
      if (typeof next === 'string' && typeof simple.at(-1) === 'string') simple.push(simple.pop() + next);
      else if (next !== '') simple.push(next);
    }
    return simple;
  }

  // ===== The code =====

  const lines = (...parts) => `${parts.flat().join('\n')}\n`;

  const TEMPLATES = {
    javascript({ regex, text, replacement, all, allNamed }) {
      const print = `console.log(match[0], ${allNamed ? 'match.groups' : 'match.slice(1)'})`;
      return lines(
        `const regex = ${regex};`,
        `const text = ${text};`,
        '',
        '// Test',
        'const found = text.search(regex) !== -1;',
        'console.log(found);',
        '',
        all ? '// All matches with their groups' : '// The first match with its groups (add g for all)',
        all ? ['for (const match of text.matchAll(regex)) {', `  ${print};`, '}'] : ['const match = text.match(regex);', `if (match) ${print};`],
        '',
        '// Replace',
        `const replaced = text.replace(regex, ${replacement});`,
        'console.log(replaced);',
        '',
        '// Split',
        'const parts = text.split(regex);',
        'console.log(parts);',
      );
    },
    python({ pattern, options, text, replacement, all, allNamed }) {
      const print = `print(match[0], match.${allNamed ? 'groupdict' : 'groups'}())`;
      return lines(
        'import re',
        '',
        `pattern = re.compile(${[pattern, options.join(' | ')].filter(Boolean).join(', ')})`,
        `text = ${text}`,
        '',
        '# Test',
        'found = pattern.search(text) is not None',
        'print(found)',
        '',
        all ? '# All matches with their groups' : '# The first match with its groups',
        all ? ['for match in pattern.finditer(text):', `    ${print}`] : ['match = pattern.search(text)', 'if match:', `    ${print}`],
        '',
        '# Replace',
        `replaced = pattern.sub(${replacement.value}, text${all ? '' : ', count=1'})`,
        'print(replaced)',
        '',
        '# Split',
        'parts = pattern.split(text)',
        'print(parts)',
      );
    },
    php({ pattern, text, replacement, all, groupCount }) {
      const limit = all ? '' : ', 1';
      return lines(
        '<?php',
        `$pattern = ${pattern};`,
        `$text = ${text};`,
        '',
        '// Test',
        '$found = preg_match($pattern, $text) === 1;',
        'var_dump($found);',
        '',
        all ? '// All matches with their groups' : '// The first match with its groups',
        all
          ? ['preg_match_all($pattern, $text, $matches, PREG_SET_ORDER | PREG_UNMATCHED_AS_NULL);', 'foreach ($matches as $match) {', '    print_r($match);', '}']
          : ['if (preg_match($pattern, $text, $match, PREG_UNMATCHED_AS_NULL)) {', '    print_r($match);', '}'],
        '',
        '// Replace',
        replacement.call
          ? `$replaced = preg_replace_callback($pattern, ${replacement.value}, $text${all ? '' : ', limit: 1'}, flags: PREG_OFFSET_CAPTURE);`
          : `$replaced = preg_replace($pattern, ${replacement.value}, $text${limit});`,
        'echo $replaced, "\\n";',
        '',
        '// Split',
        `$parts = preg_split($pattern, $text${groupCount ? ', -1, PREG_SPLIT_DELIM_CAPTURE' : ''});`,
        'print_r($parts);',
      );
    },
    java({ pattern, options, text, replacement, all }) {
      const compile = [pattern, options.join(' | ')].filter(Boolean).join(', ');
      return lines(
        'import java.util.*;',
        'import java.util.regex.*;',
        '',
        'public class Main {',
        '    public static void main(String[] args) {',
        `        Pattern pattern = Pattern.compile(${compile});`,
        `        String text = ${text};`,
        '',
        '        // Test',
        '        boolean found = pattern.matcher(text).find();',
        '        System.out.println(found);',
        '',
        `        // ${all ? 'All matches with their groups' : 'The first match with its groups'}`,
        '        Matcher matcher = pattern.matcher(text);',
        `        ${all ? 'while' : 'if'} (matcher.find()) {`,
        '            System.out.println(matcher.group());',
        '            for (int i = 1; i <= matcher.groupCount(); i++) {',
        '                System.out.println("  " + i + ": " + matcher.group(i));',
        '            }',
        '        }',
        '',
        '        // Replace',
        `        String replaced = pattern.matcher(text).${all ? 'replaceAll' : 'replaceFirst'}(${replacement.value});`,
        '        System.out.println(replaced);',
        '',
        '        // Split',
        '        String[] parts = pattern.split(text, -1);',
        '        System.out.println(Arrays.toString(parts));',
        '    }',
        '}',
      );
    },
    csharp({ pattern, options, text, replacement, all }) {
      const compile = [pattern, options.join(' | ')].filter(Boolean).join(', ');
      const print = (indent) =>
        ['Console.WriteLine(match.Value);', 'foreach (Group group in match.Groups)', '    Console.WriteLine($"  {group.Name}: {group.Value}");'].map((line) => indent + line);
      return lines(
        'using System;',
        'using System.Text.RegularExpressions;',
        '',
        `var regex = new Regex(${compile});`,
        `var text = ${text};`,
        '',
        '// Test',
        'bool found = regex.IsMatch(text);',
        'Console.WriteLine(found);',
        '',
        all ? '// All matches with their groups' : '// The first match with its groups',
        all ? ['foreach (Match match in regex.Matches(text))', '{', ...print('    '), '}'] : ['Match match = regex.Match(text);', 'if (match.Success)', '{', ...print('    '), '}'],
        '',
        '// Replace',
        `string replaced = regex.Replace(text, ${replacement.value}${all ? '' : ', 1'});`,
        'Console.WriteLine(replaced);',
        '',
        '// Split',
        'string[] parts = regex.Split(text);',
        'Console.WriteLine(string.Join(" | ", parts));',
      );
    },
    go({ pattern, text, replacement, all }) {
      const tab = (line) => (line ? `\t${line}` : line);
      return lines(
        'package main',
        '',
        'import (',
        '\t"fmt"',
        '\t"regexp"',
        ')',
        '',
        'func main() {',
        [
          `re := regexp.MustCompile(${pattern})`,
          `text := ${text}`,
          '',
          '// Test',
          'found := re.MatchString(text)',
          'fmt.Println(found)',
          '',
          all ? '// All matches with their groups' : '// The first match with its groups',
          ...(all
            ? ['for _, match := range re.FindAllStringSubmatch(text, -1) {', '\tfmt.Printf("%q\\n", match)', '}']
            : ['if match := re.FindStringSubmatch(text); match != nil {', '\tfmt.Printf("%q\\n", match)', '}']),
          '',
          all ? '// Replace' : '// Replace the first match',
          ...(all
            ? [`replaced := re.ReplaceAllString(text, ${replacement.value})`]
            : [
                'replaced := text',
                'if at := re.FindStringSubmatchIndex(text); at != nil {',
                `\tnewText := re.ExpandString(nil, ${replacement.value}, text, at)`,
                '\treplaced = text[:at[0]] + string(newText) + text[at[1]:]',
                '}',
              ]),
          'fmt.Println(replaced)',
          '',
          '// Split',
          'parts := re.Split(text, -1)',
          'fmt.Printf("%q\\n", parts)',
        ].map(tab),
        '}',
      );
    },
  };

  // Groups are printed by name when all of them have one.
  const namesAll = (labels) => labels.length > 0 && labels.every(Boolean);

  // Returns { code, notes } for one language. `parsed` is RegexParse's result
  // for a valid pattern, or null when it is too complex for that. JavaScript
  // has no notes: it is what this page runs.
  function create(language, { source, flags, parsed, replacement = '', text = SAMPLE }) {
    const all = flags.includes('g');
    if (language === 'javascript') {
      const allNamed = namesAll(parsed?.groupLabels ?? []);
      const regex = String(new RegExp(source, flags));
      return { code: TEMPLATES.javascript({ regex, text: STRINGS.javascript(text), replacement: STRINGS.javascript(replacement), all, allNamed }), notes: [] };
    }
    const says = LANGUAGES[language];
    const labels = parsed?.groupLabels ?? [];
    const ported = parsed
      ? RegexPort.port(parsed, source, flags, language)
      : {
          pattern: source,
          options: new Set([...'ims'].filter((flag) => flags.includes(flag))),
          names: [],
          numbers: [],
          notes: [{ kind: 'check', text: `Check in ${says}: this pattern is too long to compare, so it is copied as it is.` }],
        };
    const parts = simplify(RegexCore.parseReplacement(replacement, labels.length, labels.some(Boolean)), labels);
    const options = written(language, ported.options);
    let { pattern } = ported;
    if (language === 'php') {
      const [mark, inside] = delimit(pattern);
      pattern = `${mark}${inside}${mark}${options.join('')}u`;
    }
    if (language === 'go' && options.length) pattern = `(?${options.join('')})${pattern}`;

    const notes = [...ported.notes, ...flagNotes(flags, language)];
    if (language === 'go' && parts.some(isAround)) {
      notes.push({ kind: 'missing', text: 'Go has no $` or $\' in a replacement, so the code leaves them out.' });
    }
    const code = TEMPLATES[language]({
      pattern: PATTERNS[language](pattern),
      options,
      text: STRINGS[language](text),
      replacement: REPLACEMENTS[language](parts, ported),
      all,
      allNamed: namesAll(labels),
      groupCount: labels.length,
    });
    return { code, notes: RegexPort.sortNotes(notes) };
  }

  return { LANGUAGES, STRINGS, PATTERNS, create };
})();
