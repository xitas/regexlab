'use strict';

// Parses JavaScript patterns into a tree with the exact position of every part,
// for each set of flags: without u or v including the rules that browsers keep
// for old pages ("Annex B" of the standard), with u, and with v. No DOM.
//
// It explains patterns and points at mistakes. The browser stays the judge of
// whether a pattern is valid: see check().
const RegexParse = (() => {
  // Longer or deeper patterns are matched as usual, but not explained.
  const MAX_LENGTH = 5000;
  const MAX_DEPTH = 250;
  const MAX_COUNT = 2 ** 31 - 1; // Browsers count no further.

  const SYNTAX = '^$\\.*+?()[]{}|/';
  // Only for v: what a class can't have unescaped, what can be escaped in
  // addition, and what can't be doubled.
  const SET_SYNTAX = '()[]{}/-|';
  const SET_PUNCTUATION = '&-!#%,:;<=>@`~';
  const SET_DOUBLES = '&!#$%*+,.:;<=>?@^`~';
  const CONTROLS = { t: 9, n: 10, v: 11, f: 12, r: 13 };
  const SETS = { d: 'digit', s: 'space', w: 'word' };

  class PatternError extends Error {
    constructor(message, start, end) {
      super(message);
      this.start = start;
      this.end = end;
    }
  }
  const TOO_COMPLEX = new Error('Too complex');

  // Whether a property exists, and whether it can match more than one character
  // (only with v). The browser knows; there are thousands of names.
  const properties = new Map();
  function property(source, flag) {
    const key = flag + source;
    if (!properties.has(key)) {
      const valid = (letter) => {
        try {
          return Boolean(new RegExp(`\\${letter}{${source}}`, flag));
        } catch {
          return false;
        }
      };
      const exists = valid('p');
      properties.set(key, { exists, strings: exists && !valid('P') });
    }
    return properties.get(key);
  }

  // Counts the capturing groups, and says whether any has a name. Both change
  // what \1 and \k mean, also before the group.
  function scan(source, sets) {
    let groups = 0;
    let named = false;
    let depth = 0;
    for (let at = 0; at < source.length; at++) {
      const char = source[at];
      if (char === '\\') at++;
      else if (char === '[' && (!depth || sets)) depth++;
      else if (char === ']' && depth) depth--;
      else if (char === '(' && !depth) {
        if (source[at + 1] !== '?') groups++;
        else if (source[at + 2] === '<' && source[at + 3] !== '=' && source[at + 3] !== '!') {
          groups++;
          named = true;
        }
      }
    }
    return { groups, named };
  }

  // Returns { tree, groups, brackets, tokens }, or { error, brackets, tokens }
  // with what came before the error, or null for a too complex pattern.
  // - tree: nodes { type, start, end, … }; see the functions that make them.
  // - groups: { name, node } of each capturing group; groupLabels has the names.
  // - brackets: { open, close }, each { start, end }.
  // - tokens: { start, end, kind, group? } in order, for coloring.
  // - error: { message, start, end }.
  function parse(source, flags = '') {
    if (source.length > MAX_LENGTH) return null;
    const sets = flags.includes('v');
    const unicode = sets || flags.includes('u');
    const total = scan(source, sets);
    const names = total.named || unicode; // Whether \k refers to a group.
    const groups = [];
    const references = [];
    const brackets = [];
    const tokens = [];
    // The flags that (?i:…) can change, as each node sees them.
    let modes = { i: flags.includes('i'), m: flags.includes('m'), s: flags.includes('s') };
    let at = 0;
    let depth = 0;

    const fail = (message, start = at, end = start + 1) => {
      throw new PatternError(message, start, Math.min(source.length, Math.max(end, start + 1)));
    };
    const token = (kind, start, group) => tokens.push({ start, end: at, kind, ...(group && { group }) });
    const node = (type, start, more) => ({ type, start, end: at, modes, ...more });
    const eat = (text) => {
      if (!source.startsWith(text, at)) return false;
      at += text.length;
      return true;
    };
    const take = (pattern) => {
      pattern.lastIndex = at;
      const found = pattern.exec(source);
      if (found) at = pattern.lastIndex;
      return found;
    };
    // The next character: a whole one with u and v, otherwise half of a pair.
    const nextChar = () => {
      const code = unicode ? source.codePointAt(at) : source.charCodeAt(at);
      at += code > 0xffff ? 2 : 1;
      return code;
    };

    // { type: 'alternation', options } or, without |, one 'sequence'. `taken`
    // has the names that a match may already have used; it gets the new ones.
    function disjunction(taken) {
      if (++depth > MAX_DEPTH) throw TOO_COMPLEX;
      const start = at;
      const before = new Set(taken);
      const options = [];
      do {
        if (options.length) token('bar', at - 1);
        const used = new Set(before);
        options.push(sequence(used));
        for (const name of used) taken.add(name);
      } while (eat('|'));
      depth--;
      return options.length > 1 ? node('alternation', start, { options }) : options[0];
    }

    function sequence(taken) {
      const start = at;
      const items = [];
      while (at < source.length && source[at] !== '|' && source[at] !== ')') items.push(quantified(taken));
      return node('sequence', start, { items });
    }

    function quantified(taken) {
      const start = at;
      const body = atom(taken);
      const from = at;
      const count = quantifier();
      if (!count) return body;
      const { type, behind } = body;
      if (type === 'anchor' || type === 'boundary' || (type === 'look' && (unicode || behind))) {
        fail(`Nothing to repeat at ${from}`, from, at);
      }
      const lazy = eat('?');
      token('quantifier', from);
      return node('quantifier', start, { body, ...count, lazy, operator: from });
    }

    // Reads *, +, ?, {n}, {n,} or {n,m}.
    function quantifier() {
      const start = at;
      if (eat('*')) return { min: 0, max: Infinity };
      if (eat('+')) return { min: 1, max: Infinity };
      if (eat('?')) return { min: 0, max: 1 };
      const found = take(/\{(\d+)(,(\d*))?\}/y);
      if (!found) return null;
      const min = Math.min(MAX_COUNT, Number(found[1]));
      const max = !found[2] ? min : found[3] ? Math.min(MAX_COUNT, Number(found[3])) : Infinity;
      if (min > max) fail(`Numbers out of order at ${start}: ${min} is more than ${max}`, start, at);
      return { min, max };
    }

    function atom(taken) {
      const start = at;
      const char = source[at];
      if (char === '(') return group(taken);
      if (char === '[') return characterClass();
      if (char === '\\') return escape();
      if (quantifier()) fail(`Nothing to repeat at ${start}`, start, at);
      if (char === '{' && unicode) fail(`{ must be escaped as \\{ at ${start}`);
      if ((char === '}' || char === ']') && unicode) fail(`${char} must be escaped as \\${char} at ${start}`);
      const value = nextChar();
      if (char === '^' || char === '$') {
        token('anchor', start);
        return node('anchor', start, { side: char === '^' ? 'start' : 'end' });
      }
      if (char === '.') {
        token('set', start);
        return node('dot', start);
      }
      token('char', start);
      return node('char', start, { value });
    }

    // { type: 'group', number?, name?, add?, remove?, body } or
    // { type: 'look', behind, negative, body }. `inside` is where the body starts.
    function group(taken) {
      const start = at++;
      const outerModes = modes;
      let type = 'group';
      let more = {};
      if (!eat('?')) {
        more = { number: groups.length + 1 };
      } else if (eat(':')) {
        // Neither captured nor changing anything.
      } else if (eat('=') || eat('!')) {
        type = 'look';
        more = { behind: false, negative: source[at - 1] === '!' };
      } else if (eat('<=') || eat('<!')) {
        type = 'look';
        more = { behind: true, negative: source[at - 1] === '!' };
      } else if (source[at] === '<') {
        const from = at;
        const name = groupName();
        if (taken.has(name)) fail(`Another group is already named “${name}” at ${from + 1}`, from + 1, at - 1);
        taken.add(name);
        more = { number: groups.length + 1, name };
      } else {
        more = modifiers(start);
        modes = { ...modes };
        for (const flag of more.add) modes[flag] = true;
        for (const flag of more.remove) modes[flag] = false;
      }
      const inside = at;
      const entry = { name: more.name ?? null, node: null };
      if (more.number) groups.push(entry);
      const kind = more.number ? 'group' : 'bracket';
      token(kind, start, more.number);

      const body = disjunction(taken);
      const close = at;
      if (!eat(')')) fail(`Unclosed group opened at ${start}`, start, inside);
      token(kind, close, more.number);
      brackets.push({ open: { start, end: inside }, close: { start: close, end: at } });
      modes = outerModes;
      return (entry.node = node(type, start, { ...more, inside, body }));
    }

    // The i, m and s in (?i-ms:…).
    function modifiers(start) {
      const found = take(/([a-z]*)(-([a-z]*))?:/y);
      if (!found) fail(`Unknown kind of group at ${start}: after (? comes one of : = ! <= <! or <name>`, start, at + 1);
      const [, add, minus, remove = ''] = found;
      const all = add + remove;
      const wrong = /[^ims]/.exec(all);
      if (wrong) fail(`“${wrong[0]}” can’t be changed inside a pattern at ${start}: only i, m and s can`, start, at);
      if (new Set(all).size < all.length) fail(`A flag is repeated at ${start}`, start, at);
      if (minus && !all) fail(`No flags given at ${start}`, start, at);
      return { add, remove };
    }

    // Reads <name>, which may have escapes like \u0061.
    function groupName() {
      const start = at++;
      let name = '';
      while (source[at] !== '>') {
        const from = at;
        if (at >= source.length) fail(`Unclosed group name at ${start}`, start, at);
        let code = source.codePointAt(at);
        at += code > 0xffff ? 2 : 1;
        if (code === 92) {
          code = take(/u/y) ? unicodeEscape(true) : null;
          if (code === null) fail(`Invalid group name at ${from}`, from, at);
        }
        const char = String.fromCodePoint(code);
        if (!(name ? /[$\u200c\u200d\p{ID_Continue}]/u : /[$_\p{ID_Start}]/u).test(char)) {
          fail(`Invalid group name at ${from}: use letters, digits and _, not starting with a digit`, from, at);
        }
        name += char;
      }
      if (!name) fail(`Empty group name at ${start}`, start, at + 1);
      at++;
      return name;
    }

    // Reads what follows \u: four digits, a pair of those, or {…}. Returns null,
    // having read nothing, for anything else.
    function unicodeEscape(whole) {
      const long = whole && take(/\{([\da-f]+)\}/iy);
      if (long) {
        const code = parseInt(long[1], 16);
        if (code <= 0x10ffff) return code;
        fail(`No such character at ${at - long[0].length}: the last is 10FFFF`, at - long[0].length, at);
      }
      const pair = whole && take(/(d[89ab][\da-f]{2})\\u(d[c-f][\da-f]{2})/iy);
      if (pair) return (parseInt(pair[1], 16) - 0xd800) * 0x400 + parseInt(pair[2], 16) - 0xdc00 + 0x10000;
      const short = take(/[\da-f]{4}/iy);
      return short ? parseInt(short[0], 16) : null;
    }

    // An escape outside a class.
    function escape() {
      const start = at;
      const next = source[at + 1];
      if (next === 'b' || next === 'B') {
        at += 2;
        token('anchor', start);
        return node('boundary', start, { negative: next === 'B' });
      }
      if (next === 'k' && names) {
        at += 2;
        if (source[at] !== '<') fail(`\\k needs a group name, as in \\k<name>, at ${start}`, start, at);
        const reference = node('reference', start, { name: groupName() });
        reference.end = at;
        references.push(reference);
        token('reference', start);
        return reference;
      }
      if (next >= '1' && next <= '9') {
        at++;
        const digits = take(/\d+/y)[0];
        const number = Number(digits);
        if (number <= total.groups) {
          token('reference', start);
          return node('reference', start, { number });
        }
        if (unicode) fail(`There is no group ${digits} for the reference at ${start}`, start, at);
        at = start; // An old way to write a character.
      }
      return classEscape(false) ?? characterEscape(false);
    }

    // \d, \w, \s, \p{…} and their opposites: { type: 'set', set, negative } or
    // { type: 'property', name, value, negative, strings }; otherwise null.
    function classEscape() {
      const start = at;
      const letter = source[at + 1] ?? '';
      const set = SETS[letter.toLowerCase()];
      if (set) {
        at += 2;
        token('set', start);
        return node('set', start, { set, negative: letter < 'a' });
      }
      if (!unicode || (letter !== 'p' && letter !== 'P')) return null;
      at += 2;
      const found = take(/\{((\w+)(?:=(\w+))?)\}/y);
      if (!found) fail(`\\${letter} needs a property, as in \\${letter}{L}, at ${start}`, start, at);
      const { exists, strings } = property(found[1], sets ? 'v' : 'u');
      if (!exists) fail(`Unknown property “${found[1]}” at ${start}`, start, at);
      const negative = letter === 'P';
      if (strings && negative) fail(`\\P can’t be used with “${found[1]}” at ${start}`, start, at);
      token('set', start);
      return node('property', start, { name: found[2], value: found[3], negative, strings });
    }

    // Any other escape, as { type: 'char', value, escaped }.
    function characterEscape(inClass) {
      const start = at++;
      if (at >= source.length) fail(`\\ at the end of the pattern, at ${start}`, start);
      const done = (value) => {
        token('escape', start);
        return node('char', start, { value, escaped: true });
      };
      const char = source[at];
      if (inClass && char === 'b') {
        at++;
        return done(8);
      }
      if (CONTROLS[char]) {
        at++;
        return done(CONTROLS[char]);
      }
      if (char === 'c') {
        const letter = take(inClass && !unicode ? /c([a-z\d_])/iy : /c([a-z])/iy);
        if (letter) return done(letter[1].charCodeAt(0) % 32);
        if (unicode) fail(`\\c needs a letter at ${start}`, start, at + 1);
        return done(92); // A plain \, with the c after it.
      }
      if (char === '0' && !/\d/.test(source[at + 1] ?? '')) {
        at++;
        return done(0);
      }
      if (char >= '0' && char <= '9') {
        if (unicode) fail(`Invalid escape \\${char} at ${start}`, start, at + 1);
        const octal = take(/[0-3][0-7]{0,2}|[4-7][0-7]?/y);
        return done(octal ? parseInt(octal[0], 8) : nextChar());
      }
      if (char === 'x') {
        const hex = take(/x([\da-f]{2})/iy);
        if (hex) return done(parseInt(hex[1], 16));
        if (unicode) fail(`\\x needs two digits, as in \\x41, at ${start}`, start, at + 1);
      }
      if (char === 'u') {
        at++;
        const code = unicodeEscape(unicode);
        if (code !== null) return done(code);
        if (unicode) fail(`\\u needs four digits or {…}, as in \\u0041, at ${start}`, start, at);
        at--;
      }
      const allowed = unicode
        ? SYNTAX.includes(char) || (inClass && char === '-') || (inClass && sets && SET_PUNCTUATION.includes(char))
        : !(char === 'k' && names);
      if (!allowed) {
        const value = nextChar();
        fail(`Invalid escape \\${String.fromCodePoint(value)} at ${start}`, start, at);
      }
      return done(nextChar());
    }

    // { type: 'class', negative, operation, items }, where operation is 'union',
    // 'intersection' or 'subtraction'. Items are char, set, property, class,
    // { type: 'range', from, to } and { type: 'strings', options }.
    function characterClass() {
      if (++depth > MAX_DEPTH) throw TOO_COMPLEX;
      const start = at++;
      const negative = eat('^');
      const inside = at;
      token('class', start);
      const { operation, items } = sets ? setContents(start) : classContents(start);
      const close = at;
      if (!eat(']')) fail(`Unclosed class opened at ${start}`, start, inside);
      token('class', close);
      brackets.push({ open: { start, end: inside }, close: { start: close, end: at } });
      depth--;
      const strings = operation === 'subtraction' ? hasStrings(items[0]) : operation === 'intersection' ? items.every(hasStrings) : items.some(hasStrings);
      if (negative && strings) fail(`A class with [^ can’t have texts of several characters at ${start}`, start, at);
      return node('class', start, { negative, operation, items, strings });
    }

    const hasStrings = (item) => Boolean(item.strings);

    function range(from, to) {
      if (from.value > to.value) fail(`Range out of order in class at ${from.start}`, from.start, to.end);
      return { ...node('range', from.start, { from, to }), end: to.end };
    }

    // The - of a range, between two tokens that are already there.
    const markRange = (dash) => tokens.splice(-1, 0, { start: dash, end: dash + 1, kind: 'class' });

    function classContents(start) {
      const items = [];
      const one = () => {
        const from = at;
        if (source[at] === '\\') return classEscape() ?? characterEscape(true);
        const value = nextChar();
        token('char', from);
        return node('char', from, { value });
      };
      while (at < source.length && source[at] !== ']') {
        const first = one();
        if (source[at] !== '-' || at + 1 >= source.length || source[at + 1] === ']') {
          items.push(first);
          continue;
        }
        const dash = at++;
        const second = one();
        if (first.type === 'char' && second.type === 'char') {
          markRange(dash);
          items.push(range(first, second));
        } else if (unicode) {
          fail(`A range needs single characters at ${first.start}`, first.start, at);
        } else {
          tokens.splice(-1, 0, { start: dash, end: dash + 1, kind: 'char' });
          items.push(first, { type: 'char', start: dash, end: dash + 1, modes, value: 45 }, second);
        }
      }
      if (at >= source.length) fail(`Unclosed class opened at ${start}`, start, start + 1);
      return { operation: 'union', items };
    }

    // The contents of a class with v.
    function setContents(start) {
      const items = [];
      let operation = 'union';
      while (at < source.length && source[at] !== ']') {
        const from = at;
        const sign = source.slice(at, at + 2);
        if (sign === '&&' || sign === '--') {
          const wanted = sign === '&&' ? 'intersection' : 'subtraction';
          if (!items.length) fail(`Nothing before ${sign} at ${at}`, at, at + 2);
          if ((operation === 'union' && items.length > 1) || items[0].type === 'range' || (operation !== 'union' && operation !== wanted)) {
            fail(`${sign} can’t be mixed with other parts of a class at ${at}: put them in [ ]`, at, at + 2);
          }
          operation = wanted;
          at += 2;
          token('class', from);
          if (at >= source.length || source[at] === ']') fail(`Nothing after ${sign} at ${from}`, from, at);
          if (sign === '&&' && source[at] === '&') fail(`& must be escaped as \\& at ${at}`);
          items.push(operand());
          continue;
        }
        if (operation !== 'union') fail(`${operation === 'intersection' ? '&&' : '--'} can’t be mixed with other parts of a class at ${at}: put them in [ ]`);
        const first = operand();
        if (source[at] === '-' && source[at + 1] !== '-') {
          const dash = at++;
          if (at >= source.length) break;
          if (first.type !== 'char') fail(`A range needs single characters at ${first.start}`, first.start, at);
          if (source[at] === ']') fail(`- must be escaped as \\- at ${dash}`, dash);
          const second = operand();
          if (second.type !== 'char') fail(`A range needs single characters at ${first.start}`, first.start, at);
          markRange(dash);
          items.push(range(first, second));
        } else {
          items.push(first);
        }
      }
      if (at >= source.length) fail(`Unclosed class opened at ${start}`, start, start + 1);
      return { operation, items };
    }

    function operand() {
      if (source[at] === '[') return characterClass();
      if (source.startsWith('\\q{', at)) return classStrings();
      if (source[at] === '\\') {
        const set = classEscape();
        if (set) return set;
      }
      return setCharacter();
    }

    function setCharacter() {
      const start = at;
      const char = source[at];
      if (char === '\\') return characterEscape(true);
      if (SET_SYNTAX.includes(char)) fail(`${char} must be escaped as \\${char} in a class with flag v at ${at}`);
      if (SET_DOUBLES.includes(char) && source[at + 1] === char) {
        fail(`${char}${char} can’t be used in a class with flag v at ${at}`, at, at + 2);
      }
      const value = nextChar();
      token('char', start);
      return node('char', start, { value });
    }

    // \q{one|two}
    function classStrings() {
      const start = at;
      at += 3;
      token('escape', start);
      const options = [[]];
      while (source[at] !== '}') {
        if (at >= source.length) fail(`Unclosed \\q{ at ${start}`, start, start + 3);
        const from = at;
        if (eat('|')) {
          token('bar', from);
          options.push([]);
        } else {
          options.at(-1).push(setCharacter());
        }
      }
      const close = at++;
      token('escape', close);
      return node('strings', start, { options, strings: options.some((option) => option.length !== 1) });
    }

    try {
      const body = disjunction(new Set());
      if (at < source.length) fail(`) without an opening ( at ${at}`);
      const groupLabels = groups.map((entry) => entry.name);
      for (const { name, start, end } of references) {
        if (name !== undefined && !groupLabels.includes(name)) fail(`There is no group named “${name}” at ${start}`, start, end);
      }
      return { tree: body, groups, groupLabels, brackets, tokens };
    } catch (error) {
      if (error instanceof PatternError) {
        const { message, start, end } = error;
        return { error: { message, start, end }, groupLabels: groups.map((entry) => entry.name), brackets, tokens };
      }
      if (error === TOO_COMPLEX || error instanceof RangeError) return null;
      throw error;
    }
  }

  // Parses and compares with the browser, whose verdict counts. `compiled` is
  // what RegexCore.compile() returned. Returns { parsed, error }: `parsed` is
  // null when it can't be trusted, and an error has a position only when both
  // agree that the pattern is wrong.
  function check(source, flags, compiled) {
    const parsed = parse(source, flags);
    if (!compiled.error) return { parsed: parsed?.tree ? parsed : null, error: null };
    return parsed?.error ? { parsed, error: parsed.error } : { parsed: null, error: compiled.error };
  }

  // Calls visit(node, parent) for a node and everything in it.
  function walk(node, visit, parent = null) {
    visit(node, parent);
    for (const child of children(node)) walk(child, visit, node);
  }

  function children(node) {
    if (node.type === 'range') return [node.from, node.to];
    if (node.type === 'strings') return node.options.flat();
    return node.body ? [node.body] : (node.items ?? node.options ?? []);
  }

  return { MAX_LENGTH, parse, check, walk, children };
})();
