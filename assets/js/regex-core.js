'use strict';

// The matching engine: compiles patterns and runs match, replace and split
// exactly as JavaScript does. No DOM, so it runs in a worker, on the page and
// in tests. `source` rebuilds the same object where this file can't be loaded.
const RegexCore = (function build() {
  const FLAGS = 'dgimsuvy';
  const MAX_MATCHES = 10_000;
  const MAX_TEXT = 5 * 1024 * 1024;
  // One pattern can repeat the text many times over, for example with $`.
  const MAX_OUTPUT = 4 * MAX_TEXT;
  const OUTPUT_ERROR = { message: 'The result is over the 20 MB limit.' };

  // Returns { message } for invalid flags, otherwise null.
  function checkFlags(flags) {
    const seen = new Set();
    for (const flag of flags) {
      if (!FLAGS.includes(flag)) return { message: `Unknown flag "${flag}". Use d, g, i, m, s, u, v or y.` };
      if (seen.has(flag)) return { message: `Flag "${flag}" is repeated.` };
      seen.add(flag);
    }
    if (seen.has('u') && seen.has('v')) return { message: 'Flags "u" and "v" can\'t be used together.' };
    for (const flag of seen) {
      try {
        new RegExp('', flag);
      } catch {
        return { message: `This browser does not support the "${flag}" flag.` };
      }
    }
    return null;
  }

  function checkText(text) {
    return text.length > MAX_TEXT ? { message: 'The test text is over the 5 MB limit.' } : null;
  }

  // Drops the "Invalid regular expression: /pattern/flags:" that some browsers
  // put before the actual reason.
  function describeError(error) {
    const reason = String(error?.message ?? error).replace(/^Invalid regular expression: (?:[^]*\/[a-z]*: )?/, '');
    return { message: reason.charAt(0).toUpperCase() + reason.slice(1) };
  }

  // Returns { regex } or { error: { message } }.
  function compile(pattern, flags) {
    const error = checkFlags(flags);
    if (error) return { error };
    try {
      return { regex: new RegExp(pattern, flags) };
    } catch (failure) {
      return { error: describeError(failure) };
    }
  }

  // A private copy, so the caller's lastIndex is neither used nor changed.
  function copy(regex, extraFlags = '') {
    const added = [...extraFlags].filter((flag) => !regex.flags.includes(flag)).join('');
    return new RegExp(regex.source, regex.flags + added);
  }

  // Counts and names the groups by matching an empty alternative placed first.
  // groupLabels has the name of each numbered group, or null.
  function describeGroups(regex) {
    const match = new RegExp(`|${regex.source}`, regex.flags).exec('');
    const groupCount = match.length - 1;
    const groupNames = Object.keys(match.groups ?? {});
    return { groupCount, groupNames, groupLabels: groupNames.length ? readLabels(regex) : Array(groupCount).fill(null) };
  }

  // JavaScript does not say which number a named group has, so this finds the
  // capturing parentheses of a valid pattern.
  function readLabels({ source, flags }) {
    const labels = [];
    let classDepth = 0;
    for (let at = 0; at < source.length; at++) {
      const char = source[at];
      if (char === '\\') at++;
      else if (char === '[' && (classDepth === 0 || flags.includes('v'))) classDepth++;
      else if (char === ']' && classDepth) classDepth--;
      else if (char === '(' && !classDepth) {
        if (source[at + 1] !== '?') labels.push(null);
        else if (/^<[^=!]/.test(source.slice(at + 2, at + 4))) {
          const name = source.slice(at + 3, source.indexOf('>', at));
          labels.push(
            name.replace(/\\u(?:\{([^}]+)\}|(.{4}))/g, (_, long, short) => String.fromCodePoint(parseInt(long ?? short, 16))),
          );
        }
      }
    }
    return labels;
  }

  // Finds all matches with g or y, otherwise the first. The result is compact:
  // `positions` holds `stride` numbers per match, a start and an end for the
  // match, each numbered group and each name in turn, or -1 and -1 for a group
  // that did not take part. readMatch() turns an entry into an object.
  function match(regex, text) {
    const { groupCount, groupNames, groupLabels } = describeGroups(regex);
    const all = regex.global || regex.sticky;
    const found = [];
    const add = (span) => (span ? found.push(span[0], span[1]) : found.push(-1, -1));
    let count = 0;
    let capped = false;

    // matchAll() needs g. With y alone, adding it continues match after match.
    const inner = copy(regex, all ? 'dg' : 'd');
    const first = all ? null : inner.exec(text);
    for (const { indices } of all ? text.matchAll(inner) : first ? [first] : []) {
      if (count === MAX_MATCHES) {
        capped = true;
        break;
      }
      count++;
      for (let group = 0; group <= groupCount; group++) add(indices[group]);
      for (const name of groupNames) add(indices.groups[name]);
    }

    let note = null;
    if (capped) note = 'Showing first 10,000 of more';
    else if (!all && count) note = 'Only the first match — add g for all';
    return {
      count,
      capped,
      note,
      groupCount,
      groupNames,
      groupLabels,
      stride: 2 * (1 + groupCount + groupNames.length),
      positions: Int32Array.from(found),
    };
  }

  // Returns match number `number` (from 0) of a match() result as { index, end,
  // text, groups, named }. A group is { index, end, text }, or undefined when
  // it did not take part; groups[0] is group 1.
  function readMatch(result, text, number) {
    const { positions, stride, groupCount, groupNames } = result;
    const read = (slot) => {
      const at = number * stride + 2 * slot;
      const index = positions[at];
      const end = positions[at + 1];
      return index < 0 ? undefined : { index, end, text: text.slice(index, end) };
    };
    const named = Object.create(null); // A group may be called "__proto__".
    groupNames.forEach((name, i) => {
      named[name] = read(1 + groupCount + i);
    });
    return { ...read(0), groups: Array.from({ length: groupCount }, (_, i) => read(1 + i)), named };
  }

  // Splits a replacement string into literal strings and references:
  // { type: 'match' | 'before' | 'after' }, { group } or { name }.
  function parseReplacement(replacement, groupCount, hasNames) {
    const parts = [];
    let literal = '';
    const refer = (part) => {
      if (literal) parts.push(literal);
      literal = '';
      parts.push(part);
    };
    let at = 0;
    while (at < replacement.length) {
      const dollar = replacement.indexOf('$', at);
      if (dollar < 0) break;
      literal += replacement.slice(at, dollar);
      at = dollar + 2;
      const next = replacement[dollar + 1];
      if (next === '$') literal += '$';
      else if (next === '&') refer({ type: 'match' });
      else if (next === '`') refer({ type: 'before' });
      else if (next === "'") refer({ type: 'after' });
      else if (next === '<' && hasNames && replacement.includes('>', at)) {
        const close = replacement.indexOf('>', at);
        refer({ name: replacement.slice(at, close) });
        at = close + 1;
      } else {
        // Two digits if that group exists, otherwise one: with a single group,
        // $10 is $1 followed by "0".
        const digits = /^\d\d?/.exec(replacement.slice(dollar + 1, dollar + 3))?.[0] ?? '';
        const used = Number(digits) > groupCount ? digits.slice(0, 1) : digits;
        const group = Number(used);
        if (group >= 1 && group <= groupCount) {
          refer({ group });
          at = dollar + 1 + used.length;
        } else {
          literal += '$';
          at = dollar + 1;
        }
      }
    }
    literal += replacement.slice(at);
    if (literal) parts.push(literal);
    return parts;
  }

  // Replaces as String.prototype.replace does. Returns { text, count, capped,
  // positions }, where positions holds the start and end of each replacement in
  // the new text (the first 10,000), or { error }.
  function replace(regex, text, replacement) {
    const { groupCount, groupNames } = describeGroups(regex);
    const parts = parseReplacement(replacement, groupCount, groupNames.length > 0);
    const found = [];
    let count = 0;
    let size = text.length;
    const tooLong = new Error();

    const expand = (...args) => {
      const matched = args[0];
      const index = args[groupCount + 1];
      let value = '';
      for (const part of parts) {
        if (typeof part === 'string') value += part;
        else if (part.type === 'match') value += matched;
        else if (part.type === 'before') value += text.slice(0, index);
        else if (part.type === 'after') value += text.slice(index + matched.length);
        else value += (part.group ? args[part.group] : args[groupCount + 3][part.name]) ?? '';
        if (value.length > MAX_OUTPUT) throw tooLong;
      }
      // `size` minus the original length is how far earlier replacements moved
      // this one.
      const start = index + size - text.length;
      size += value.length - matched.length;
      if (size > MAX_OUTPUT) throw tooLong;
      if (count < MAX_MATCHES) found.push(start, start + value.length);
      count++;
      return value;
    };

    try {
      const result = text.replace(copy(regex), expand);
      return { text: result, count, capped: count > MAX_MATCHES, positions: Int32Array.from(found) };
    } catch (failure) {
      if (failure === tooLong) return { error: OUTPUT_ERROR };
      throw failure;
    }
  }

  // Splits as String.prototype.split does. Captured groups follow each piece,
  // undefined when they did not take part. Returns { parts, capped, groupCount }
  // with the first 10,000 parts, or { error }.
  function split(regex, text, limit) {
    const wanted = limit === undefined ? 2 ** 32 - 1 : limit >>> 0;
    const parts = text.split(copy(regex), Math.min(wanted, MAX_MATCHES + 1));
    const capped = parts.length > MAX_MATCHES;
    if (capped) parts.pop();
    let size = 0;
    for (const part of parts) size += part?.length ?? 0;
    if (size > MAX_OUTPUT) return { error: OUTPUT_ERROR };
    return { parts, capped, groupCount: describeGroups(regex).groupCount };
  }

  // The pattern as a regex that can only match a whole text. The lookahead is
  // the end of the text with any flags, and makes the regex try its other ways
  // to match, such as "ab" for a|ab. Groups keep their numbers and names.
  function compileWhole(pattern, flags) {
    return new RegExp(`(?:${pattern})(?![\\s\\S])`, `${flags.replace(/[gy]/g, '')}y`);
  }

  // Runs the pattern on every text of { pattern, flags, tests: [{ text, whole }] }.
  // Returns { error } or { tests }, with a match() result for each. For a test
  // with whole, `covers` says whether the pattern can match the whole text; when
  // it can't, the result has what it finds otherwise.
  function runTests({ pattern, flags, tests }) {
    const { regex, error } = compile(pattern, flags);
    if (error) return { error };
    try {
      const wholeRegex = tests.some(({ whole }) => whole) && compileWhole(pattern, flags);
      return {
        tests: tests.map(({ text, whole }) => {
          if (!whole) return match(regex, text);
          const result = match(wholeRegex, text);
          const covers = result.count > 0;
          return { ...(covers ? result : match(regex, text)), covers };
        }),
      };
    } catch (failure) {
      return { error: describeError(failure) };
    }
  }

  // Does everything one request asks for:
  // { pattern, flags, text, replacement?: string, split?: { limit?: number } }.
  // Returns { error } or { match, replace?, split? }, where match also has the
  // time it took in milliseconds. A request with tests is for runTests().
  function run(request) {
    if (request.tests) return runTests(request);
    const { text } = request;
    const textError = checkText(text);
    if (textError) return { error: textError };
    const { regex, error } = compile(request.pattern, request.flags);
    if (error) return { error };
    try {
      const started = performance.now();
      const result = { match: match(regex, text) };
      result.match.time = performance.now() - started;
      if (request.replacement !== undefined) result.replace = replace(regex, text, request.replacement);
      if (request.split) result.split = split(regex, text, request.split.limit);
      return result;
    } catch (failure) {
      // Some patterns only fail when used, for example by being too large.
      return { error: describeError(failure) };
    }
  }

  return {
    MAX_MATCHES,
    MAX_TEXT,
    MAX_OUTPUT,
    checkFlags,
    checkText,
    compile,
    parseReplacement,
    match,
    readMatch,
    replace,
    split,
    run,
    source: `(${build})()`,
  };
})();
