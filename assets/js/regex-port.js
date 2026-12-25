'use strict';

// Rewrites a parsed JavaScript pattern for another language, and says what is
// different there. What has an exact equivalent is written that way; the rest
// is listed. A pattern with no "missing", "differs" or "check" note finds the
// same as in JavaScript. No DOM.
const RegexPort = (() => {
  const LANGUAGES = { python: 'Python', php: 'PHP', java: 'Java', csharp: 'C#', go: 'Go' };
  // In the order they are listed.
  const KINDS = ['missing', 'differs', 'check', 'changed'];

  // Long names of the general categories, as in \p{Letter}.
  const CATEGORIES = {
    Letter: 'L', Uppercase_Letter: 'Lu', Lowercase_Letter: 'Ll', Titlecase_Letter: 'Lt', Modifier_Letter: 'Lm', Other_Letter: 'Lo',
    Mark: 'M', Combining_Mark: 'M', Nonspacing_Mark: 'Mn', Spacing_Mark: 'Mc', Enclosing_Mark: 'Me',
    Number: 'N', Decimal_Number: 'Nd', digit: 'Nd', Letter_Number: 'Nl', Other_Number: 'No',
    Punctuation: 'P', punct: 'P', Connector_Punctuation: 'Pc', Dash_Punctuation: 'Pd', Open_Punctuation: 'Ps', Close_Punctuation: 'Pe',
    Initial_Punctuation: 'Pi', Final_Punctuation: 'Pf', Other_Punctuation: 'Po',
    Symbol: 'S', Math_Symbol: 'Sm', Currency_Symbol: 'Sc', Modifier_Symbol: 'Sk', Other_Symbol: 'So',
    Separator: 'Z', Space_Separator: 'Zs', Line_Separator: 'Zl', Paragraph_Separator: 'Zp',
    Control: 'Cc', cntrl: 'Cc', Format: 'Cf', Surrogate: 'Cs', Private_Use: 'Co',
  };
  const SHORT_CATEGORIES = new Set(Object.values(CATEGORIES));
  // Yes-or-no properties that Java has, by both of their JavaScript names.
  const JAVA_BINARY = {
    Alphabetic: 'Alphabetic', Alpha: 'Alphabetic', Ideographic: 'Ideographic', Ideo: 'Ideographic', Lowercase: 'Lowercase', Lower: 'Lowercase',
    Uppercase: 'Uppercase', Upper: 'Uppercase', White_Space: 'White_Space', space: 'White_Space', Hex_Digit: 'Hex_Digit', Hex: 'Hex_Digit',
    Join_Control: 'Join_Control', Join_C: 'Join_Control', Noncharacter_Code_Point: 'Noncharacter_Code_Point', NChar: 'Noncharacter_Code_Point',
    Assigned: 'Assigned', Emoji: 'Emoji', Emoji_Presentation: 'Emoji_Presentation', EPres: 'Emoji_Presentation', Emoji_Modifier: 'Emoji_Modifier',
    EMod: 'Emoji_Modifier', Emoji_Modifier_Base: 'Emoji_Modifier_Base', EBase: 'Emoji_Modifier_Base', Emoji_Component: 'Emoji_Component',
    EComp: 'Emoji_Component', Extended_Pictographic: 'Extended_Pictographic', ExtPict: 'Extended_Pictographic',
  };

  const hex = (value, digits) => value.toString(16).toUpperCase().padStart(digits, '0');
  const isHigh = (value) => value >= 0xd800 && value < 0xdc00;
  const isLow = (value) => value >= 0xdc00 && value < 0xe000;
  const isPlainChar = (node) => node?.type === 'char';

  // The fewest and most characters that a node can match.
  function width(node, groups, open = new Set()) {
    const inside = (child) => width(child, groups, open);
    switch (node.type) {
      case 'anchor':
      case 'boundary':
      case 'look':
        return [0, 0];
      case 'sequence':
        return node.items.map(inside).reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);
      case 'alternation': {
        const all = node.options.map(inside);
        return [Math.min(...all.map(([low]) => low)), Math.max(...all.map(([, high]) => high))];
      }
      case 'group':
        return inside(node.body);
      case 'quantifier': {
        const [low, high] = inside(node.body);
        return [low * node.min, high && node.max ? high * node.max : 0];
      }
      case 'reference': {
        const target = targets(node, groups);
        if (open.has(node)) return [0, Infinity];
        const all = target.map((group) => width(group, groups, new Set([...open, node])));
        return [0, Math.max(0, ...all.map(([, high]) => high))];
      }
      case 'class':
        return node.strings ? [0, Infinity] : [1, 1];
      default:
        return [1, 1];
    }
  }

  // Whether something in a node can repeat a varying number of times.
  // Whether the node or a part of it can match different numbers of characters.
  function varies(node, groups) {
    const [least, most] = width(node, groups);
    return least !== most || (node.type === 'quantifier' && node.min !== node.max) || RegexParse.children(node).some((child) => varies(child, groups));
  }

  // The groups that a reference can mean.
  const targets = (reference, groups) =>
    groups.filter(({ name }, i) => (reference.number ? reference.number === i + 1 : reference.name === name)).map(({ node }) => node);

  // The name of each group in the language: null for a group without a name.
  function groupNames(labels, language) {
    const names = new Map();
    const used = new Set();
    for (const label of labels) {
      if (label === null || names.has(label)) continue;
      let name = label;
      if (language === 'java') name = label.replace(/[^A-Za-z0-9]+(.?)/g, (_, next) => next.toUpperCase()).replace(/^(?![A-Za-z])/, 'g');
      if (language === 'go') name = label.replace(/\W/g, '_');
      if (language === 'python' || language === 'php') name = label.replace(/[^\p{L}\p{Nd}_]/gu, '_');
      if (language === 'csharp') name = label.replace(/[$\u200c\u200d]/g, '_');
      const base = name;
      for (let i = 2; used.has(name); i++) name = `${base}${i}`;
      used.add(name);
      names.set(label, name);
    }
    return names;
  }

  // Returns { pattern, options, names, numbers, notes, sticky } for a pattern
  // that RegexParse understood:
  // - options: what the language needs besides the pattern, such as "ASCII".
  // - names: the name of each group, or null. numbers: its number there.
  // - notes: { kind, text }, with a kind from KINDS.
  function port({ tree, groups, groupLabels }, source, flags, language) {
    const says = LANGUAGES[language];
    const is = (...languages) => languages.includes(language);
    const unicode = /[uv]/.test(flags);
    const notes = new Map();
    const note = (kind, key, text) => notes.has(key) || notes.set(key, { kind, text });
    const options = new Set();
    const newNames = groupNames(groupLabels, language);
    const names = groupLabels.map((label) => (label === null ? null : newNames.get(label)));

    // C# numbers the groups without a name first.
    const numbers = names.map((_, i) => i + 1);
    if (is('csharp') && names.some((name, i) => name === null && names.slice(0, i).some((before) => before !== null))) {
      let next = 1;
      for (const named of [false, true]) {
        const seen = new Map();
        names.forEach((name, i) => {
          if ((name !== null) !== named) return;
          if (named && !seen.has(name)) seen.set(name, next++);
          numbers[i] = named ? seen.get(name) : next++;
        });
      }
      note('changed', 'numbers', 'C# numbers the groups without a name first, then the named ones. The code allows for that.');
      note('differs', 'split-order', 'Split: C# gives the groups in its own order, first those without a name.');
    }

    // ===== What the whole pattern has =====

    const has = { word: false, space: false, foreign: false, wide: false };
    const optional = new Set(); // Groups that may not take part in a match.
    (function look(node, context) {
      const { loop, skippable, skippedInLoop, behind } = context;
      const inner = { ...context };
      if (node.type === 'set') has[node.set === 'space' ? 'space' : 'word'] = true;
      if (node.type === 'boundary') has.word = true;
      if (node.type === 'property' || (node.type === 'char' && node.value > 127)) has.foreign = true;
      if (node.type === 'dot' || ((node.type === 'class' || node.type === 'set' || node.type === 'property') && node.negative)) has.wide = true;
      if (node.type === 'group' && node.number) {
        if (skippable) optional.add(node);
        if (skippedInLoop) {
          note('differs', 'stale', `When a repeat runs again without group ${label(node)}, ${says} keeps its earlier text; JavaScript forgets it.`);
        }
        if (loop === 'empty') {
          note('differs', 'empty-group', `Group ${label(node)} is in a repeat that can match nothing. JavaScript then says it took no part; ${says} may give an empty text.`);
        }
      }
      if (node.type === 'alternation') Object.assign(inner, { skippable: true, skippedInLoop: Boolean(loop) });
      if (node.type === 'look') {
        if (node.negative) Object.assign(inner, { skippable: true, skippedInLoop: Boolean(loop) });
        inner.behind = node.behind;
      }
      if (node.type === 'quantifier') {
        const empty = width(node.body, groups)[0] === 0;
        if (empty && node.max > 1) {
          note('differs', 'empty-loop', `${code(source, node)} repeats something that can match nothing. ${says} may stop repeating at another place.`);
        }
        inner.loop = empty ? 'empty' : loop || (node.max > 1 ? 'full' : undefined);
        if (node.min === 0) Object.assign(inner, { skippable: true, skippedInLoop: Boolean(loop) });
      }
      if (behind && node.type === 'reference' && !is('csharp', 'go')) {
        note('check', 'behind-reference', `Check in ${says}: JavaScript reads a lookbehind from right to left, so ${code(source, node)} can mean something else.`);
      }
      for (const child of RegexParse.children(node)) look(child, inner);
    })(tree, {});

    function label(group) {
      return group.name ? `“${group.name}”` : group.number;
    }

    // ===== Flags =====

    const m = (function any(node) {
      return (node.type === 'anchor' && node.modes.m) || RegexParse.children(node).some(any);
    })(tree);
    const ends = (function any(node) {
      return (node.type === 'anchor' && node.side === 'end' && !node.modes.m) || RegexParse.children(node).some(any);
    })(tree);
    for (const flag of 'ims') if (flags.includes(flag)) options.add(flag);
    if (flags.includes('i')) {
      if (is('java') && has.foreign) {
        options.add('unicodeCase');
        note('changed', 'java-case', 'UNICODE_CASE makes ignoring case work for all letters, as in JavaScript.');
      }
    }
    if (is('python') && has.word) {
      options.add('ascii');
      note('changed', 'ascii', 're.ASCII keeps \\d, \\w and \\b to English letters and digits, as in JavaScript.');
      if (flags.includes('i') && has.foreign) note('differs', 'ascii-case', 'With re.ASCII, ignoring case works for a–z only, not for letters such as é.');
    }
    if (is('php')) note('changed', 'php-u', 'The modifier u makes PHP read the pattern and the text as UTF-8.');
    if (is('php') && ends && !m) {
      options.add('dollarEnd');
      note('changed', 'dollar', 'The modifier D keeps $ to the very end, as in JavaScript. Without it, $ also matches before a last line break.');
    }

    // ===== Writing the pattern =====

    const originalOf = (node) => source.slice(node.start, node.end);
    const escaped = (value) => {
      if (value < 0x100) return `\\x${hex(value, 2)}`;
      if (is('php', 'go')) return `\\x{${hex(value, 1)}}`;
      if (value <= 0xffff) return `\\u${hex(value, 4)}`;
      if (is('python')) return `\\U${hex(value, 8)}`;
      if (is('java')) return `\\x{${hex(value, 1)}}`;
      return [...String.fromCodePoint(value)].join('').replace(/[^]/g, (half) => `\\u${hex(half.charCodeAt(0), 4)}`);
    };

    // One character. `place` is undefined outside a class, and otherwise says
    // whether the character is 'first', 'last' or in the 'middle'.
    function char(node, place) {
      const { value } = node;
      const raw = originalOf(node);
      if (value >= 0xd800 && value < 0xe000) {
        const text = 'This pattern looks for half of a character outside the usual range (U+D800 to U+DFFF).';
        if (is('php', 'go', 'python')) note('missing', 'half', `${text} Texts in ${says} have no such halves.`);
        else if (is('java')) note('check', 'half', `Check in Java: ${text}`);
        return is('python', 'java', 'csharp') ? escaped(value) : `\\x{${hex(value, 4)}}`;
      }
      if (place && value > 0xffff && is('csharp')) {
        note('missing', 'wide-class', `A class in C# can’t have ${String.fromCodePoint(value)}, which is two characters there.`);
      }
      if (!node.escaped) {
        if (!place) return '{}]'.includes(raw) ? `\\${raw}` : raw;
        const doubled = source[node.start - 1] === raw || source[node.end] === raw;
        if (raw === '[' || ('&~|'.includes(raw) && doubled) || (raw === '-' && (place === 'middle' || doubled)) || (raw === '^' && place === 'first')) return `\\${raw}`;
        return raw;
      }
      if (/^\\([tnrf]|x[\da-f]{2}|[!-/:-@[-`{-~])$/i.test(raw)) return raw;
      if (/^\\u[\da-f]{4}$/i.test(raw) && !is('php', 'go')) return raw;
      let written = escaped(value);
      if (/^\\./su.test(raw) && raw.slice(1) === String.fromCodePoint(value)) written = raw.slice(1);
      note('changed', 'escapes', `Some characters are written with an escape that ${says} knows, such as ${written} for ${raw}.`);
      return written;
    }

    // Puts the two halves of a character together, which JavaScript keeps
    // apart without u. C# does the same as JavaScript.
    function joinHalves(items) {
      if (unicode || is('csharp')) return items;
      const joined = [];
      for (const item of items) {
        const before = joined.at(-1);
        const low = item.type === 'quantifier' ? item.body : item;
        if (isPlainChar(before) && isPlainChar(low) && isHigh(before.value) && isLow(low.value)) {
          const whole = {
            type: 'char', start: before.start, end: low.end, modes: low.modes, escaped: before.escaped || low.escaped,
            value: (before.value - 0xd800) * 0x400 + low.value - 0xdc00 + 0x10000,
          };
          if (item !== low) wholeNote(whole.value);
          joined.splice(-1, 1, item === low ? whole : { ...item, start: before.start, body: whole });
        } else {
          joined.push(item);
        }
      }
      return joined;
    }

    const wholeNote = (value) =>
      note('differs', 'whole', `${String.fromCodePoint(value)} is one character in ${says}. JavaScript without u sees two halves.`);

    function set(node) {
      const raw = originalOf(node);
      const letter = raw[1].toLowerCase();
      if (letter === 's') {
        const text = {
          python: options.has('ascii')
            ? 'With re.ASCII, \\s doesn’t match special spaces such as the no-break space (U+00A0).'
            : '\\s also matches U+001C to U+001F and U+0085, and not U+FEFF.',
          php: '\\s also matches U+0085 and U+180E, and not U+FEFF.',
          java: '\\s doesn’t match special spaces such as the no-break space (U+00A0).',
          csharp: '\\s also matches U+0085, and not U+FEFF.',
          go: '\\s doesn’t match the vertical tab, nor special spaces such as the no-break space (U+00A0).',
        };
        note('differs', 'space', text[language]);
      } else if (is('php', 'csharp')) {
        if (letter === 'd') note('differs', 'digit', '\\d also matches digits of other scripts, such as ٣. Use [0-9] for only 0 to 9.');
        else note('differs', 'word', '\\w also matches letters and digits of other scripts, such as é. Use [A-Za-z0-9_] for only those.');
      }
      return raw;
    }

    function property(node, inClass) {
      const raw = originalOf(node);
      const p = node.negative ? '\\P' : '\\p';
      const { name, value } = node;
      if (is('python')) {
        note('missing', 'property', `Python’s re module has no ${raw}. The regex package from PyPI does.`);
        return raw;
      }
      const isScript = /^(Script|sc|Script_Extensions|scx)$/.test(name);
      const category = CATEGORIES[value ?? name] ?? (SHORT_CATEGORIES.has(value ?? name) ? (value ?? name) : null);
      const written = (text) => {
        if (text !== raw) note('changed', 'property-name', `${says} writes ${raw} as ${text}.`);
        return text;
      };
      if (flags.includes('i') && /^(Lu|Ll|Lt|Upper|Lower|Uppercase|Lowercase)$/.test(category ?? name)) {
        note('check', 'property-case', `Check in ${says}: with i, JavaScript’s ${raw} matches both upper and lower case.`);
      }
      if (!isScript && category) return written(`${p}{${category}}`);
      if (isScript) {
        if (is('csharp')) {
          note('missing', 'script', `C# has no scripts, such as ${raw}, only blocks. Look for \\p{Is…} in its list of named blocks.`);
          return raw;
        }
        if (/^(Script_Extensions|scx)$/.test(name)) {
          note('differs', 'extensions', `${raw} also has characters that several scripts share. The code uses the script itself.`);
        }
        note('check', 'script-version', `Check in ${says}: which characters a script has depends on its version of Unicode.`);
        return written(is('java') ? `${p}{Is${value}}` : `${p}{${value}}`);
      }
      if (name === 'ASCII' && !(inClass && node.negative)) {
        return written(inClass ? '\\x00-\\x7F' : `[${node.negative ? '^' : ''}\\x00-\\x7F]`);
      }
      if (is('java') && JAVA_BINARY[name]) {
        note('check', 'script-version', 'Check in Java: which characters a property has depends on its version of Unicode.');
        return written(`${p}{Is${JAVA_BINARY[name]}}`);
      }
      if (is('php')) note('check', 'property', `Check in PHP: ${raw} needs PHP 8.2 or later, and not every property is known.`);
      else note('missing', 'property', `${says} has no ${raw}.`);
      return raw;
    }

    // The contents of a class, without the brackets.
    function contents({ items }) {
      const all = joinHalves(items);
      for (const item of all) if (!unicode && isPlainChar(item) && item.value > 0xffff) wholeNote(item.value);
      return all
        .map((item, i) => {
          const place = i === 0 ? 'first' : i === all.length - 1 ? 'last' : 'middle';
          if (item.type === 'range') return `${char(item.from, 'first')}-${char(item.to, 'last')}`;
          return member(item, place);
        })
        .join('');
    }

    const NESTED = 'nested-class';
    const noSets = (what) => note('missing', NESTED, `${says} has no ${what} in a class, which flag v allows.`);

    // One item of a class.
    function member(item, place) {
      if (item.type === 'char') return char(item, place);
      if (item.type === 'set') return set(item);
      if (item.type === 'property') return property(item, true);
      if (item.type === 'strings') {
        noSets('\\q{…}');
        return originalOf(item);
      }
      // A class in a class. A simple one can be part of the outer one.
      if (item.operation === 'union' && !item.negative) return contents(item);
      if (is('java')) return characterClass(item);
      noSets('class');
      return originalOf(item);
    }

    // What is inside the brackets for one side of && or --.
    const side = (item) => (item.type === 'class' ? characterClass(item) : `[${member(item, 'first')}]`);

    function characterClass(node) {
      const { operation, items, negative } = node;
      const open = negative ? '[^' : '[';
      if (operation === 'union') {
        if (items.length) return `${open}${contents(node)}]`;
        note('changed', 'empty-class', `${says} has no ${originalOf(node)}, so it is written in another way.`);
        if (negative) return '[\\s\\S]';
        return is('go') ? '[^\\x00-\\x{10FFFF}]' : '[^\\s\\S]';
      }
      if (is('java')) {
        note('changed', 'set-operations', 'Java writes “without” as && and [^…].');
        const rest = items.slice(1).map((item) => (operation === 'intersection' ? side(item) : `[^${side(item)}]`));
        return `${open}${[side(items[0]), ...rest].join('&&')}]`;
      }
      const simple = items.length === 2 && items.every((item) => item.type !== 'class' || (item.operation === 'union' && !item.negative && !item.strings));
      if (is('csharp') && operation === 'subtraction' && simple && !negative) {
        note('changed', 'set-operations', 'C# writes “without” as -[…].');
        return `[${member(items[0], 'first')}-${side(items[1])}]`;
      }
      noSets(operation === 'intersection' ? '&&' : '--');
      return originalOf(node);
    }

    function lookaround(node) {
      if (is('go')) {
        note('missing', node.behind ? 'behind' : 'ahead', `Go has no ${node.behind ? 'lookbehind' : 'lookahead'}, such as ${code(source, node)}.`);
      } else if (node.behind) {
        const [low, high] = width(node.body, groups);
        const branches = (node.body.type === 'alternation' ? node.body.options : [node.body]).map((branch) => width(branch, groups));
        if (is('python') && low !== high) {
          note('missing', 'behind', `A lookbehind in Python must always match the same number of characters: ${code(source, node)}.`);
        }
        if (is('php') && high > 255) note('missing', 'behind', `A lookbehind in PHP can’t look back without a limit: ${code(source, node)}.`);
        else if (is('php') && (node.body.type === 'alternation' ? node.body.options : [node.body]).some((branch) => varies(branch, groups))) {
          note('check', 'behind', `Check in PHP: a lookbehind of varying length, such as ${code(source, node)}, needs PHP 8.4 or later.`);
        }
        if (is('java') && high === Infinity) note('missing', 'behind', `A lookbehind in Java can’t look back without a limit: ${code(source, node)}.`);
        if (is('java') && varies(node.body, groups) && (function any(child) {
          return (child.type === 'quantifier' && child.body.type === 'group') || RegexParse.children(child).some(any);
        })(node.body)) {
          note('check', 'behind', `Check in Java: it may not see how far a lookbehind with a repeated group can go: ${code(source, node)}.`);
        }
        const captures = (function any(child) {
          return (child.type === 'group' && child.number) || RegexParse.children(child).some(any);
        })(node.body);
        if (captures && !is('csharp') && branches.some(([least, most]) => least !== most)) {
          note('check', 'behind-groups', `Check in ${says}: groups in a lookbehind can hold other parts, as JavaScript reads it from right to left.`);
        }
      }
      return `(?${node.behind ? '<' : ''}${node.negative ? '!' : '='}${write(node.body)})`;
    }

    function reference(node) {
      if (is('go')) {
        note('missing', 'reference', `Go has no references to groups, such as ${originalOf(node)}.`);
        return originalOf(node);
      }
      const found = targets(node, groups);
      const early = found.some((group) => node.start < group.end);
      if (early && (is('python') || (is('java') && node.name && found.some((group) => node.start < group.start)))) {
        note('missing', 'early-reference', `${originalOf(node)} comes before its group, which ${says} doesn’t allow.`);
      } else if (early || found.some((group) => optional.has(group))) {
        note('differs', 'unset', `${originalOf(node)} matches nothing in JavaScript when its group took no part. In ${says} the match then fails.`);
      }
      const name = node.name ? newNames.get(node.name) : null;
      if (is('csharp') && !name && names[node.number - 1] !== null) return `\\k<${names[node.number - 1]}>`;
      if (!name) {
        const number = numbers[node.number - 1];
        return is('php') && number > 9 ? `\\g{${number}}` : `\\${number}`;
      }
      return is('python') ? `(?P=${name})` : `\\k<${name}>`;
    }

    function group(node) {
      const body = write(node.body);
      if (node.name) return `(?${is('python', 'go') ? 'P' : ''}<${newNames.get(node.name)}>${body})`;
      if (node.number) return `(${body})`;
      const { add = '', remove = '' } = node;
      return `(?${add}${remove && `-${remove}`}:${body})`;
    }

    function anchor(node) {
      const raw = originalOf(node);
      if (node.modes.m) {
        const text = {
          java: '^ and $ with m see \\r\\n as one line break and also stop at U+0085, and ^ doesn’t match at the very end of the text.',
          php: '^ and $ with m see only \\n as a line break, and ^ doesn’t match after the last one. For Windows files use \\r?$.',
        };
        note('differs', 'lines', text[language] ?? '^ and $ with m see only \\n as a line break. For Windows files use \\r?$.');
        return raw;
      }
      if (node.side === 'start') return raw;
      if (is('go') || options.has('dollarEnd')) return raw;
      const end = is('python') ? '\\Z' : '\\z';
      note('changed', 'dollar', `$ is written ${end}, the very end of the text. In ${says}, $ also matches before a last line break.`);
      return end;
    }

    function quantifier(node) {
      const { body, min, max } = node;
      const most = max === Infinity ? min : max;
      if (is('go') && most * inner(body) > 1000) note('missing', 'count', 'Go can’t repeat something more than 1,000 times, counting repeats in repeats.');
      if (is('php') && most > 65535) note('missing', 'count', 'PHP can’t repeat something more than 65,535 times.');
      if (body.type === 'look') note('check', 'repeat-look', `Check in ${says}: ${code(source, node)} repeats a lookaround.`);
      let written = write(body);
      if (is('csharp') && body.type === 'char' && body.value > 0xffff) written = `(?:${written})`;
      return written + source.slice(node.operator, node.end);
    }

    // How often the counted repeats inside a node multiply.
    function inner(node) {
      const inside = Math.max(1, ...RegexParse.children(node).map(inner));
      if (node.type !== 'quantifier') return inside;
      return inside * Math.max(1, node.max === Infinity ? node.min : node.max);
    }

    function write(node) {
      switch (node.type) {
        case 'sequence':
          return joinHalves(node.items).map(write).join('');
        case 'alternation':
          return node.options.map(write).join('|');
        case 'group':
          return group(node);
        case 'look':
          return lookaround(node);
        case 'quantifier':
          return quantifier(node);
        case 'anchor':
          return anchor(node);
        case 'reference':
          return reference(node);
        case 'char':
          return char(node);
        case 'set':
          return set(node);
        case 'property':
          return property(node, false);
        case 'class':
          return characterClass(node);
        case 'boundary':
          if (is('php', 'csharp')) note('differs', 'boundary', '\\b also counts letters of other scripts, such as é, as part of a word.');
          if (is('python') && node.negative) note('check', 'not-boundary', 'Check in Python: before Python 3.14, \\B doesn’t match in an empty text.');
          if (is('java')) note('check', 'boundary', 'Check in Java: before Java 19, \\b also counted letters of other scripts.');
          return originalOf(node);
        case 'dot':
          if (!node.modes.s) {
            const text = '“.” also matches \\r, U+2028 and U+2029, where JavaScript’s stops. It matters for Windows files.';
            note('differs', 'dot', is('java') ? '“.” also stops at U+0085.' : text);
          }
          return originalOf(node);
        default:
          throw new Error(`Unknown part: ${node.type}`);
      }
    }

    let pattern = write(tree);

    // ===== The rest =====

    if (new Set(groupLabels.filter(Boolean)).size < groupLabels.filter(Boolean).length) {
      if (is('php')) {
        options.add('duplicateNames');
        note('changed', 'duplicates', 'The modifier J allows two groups with the same name.');
      } else if (!is('csharp')) {
        note('missing', 'duplicates', `${says} doesn’t allow two groups with the same name.`);
      }
    }
    const renamed = [...newNames].filter(([before, after]) => before !== after);
    if (renamed.length) {
      note('changed', 'renamed', `Names of groups in ${says} can’t have every character: ${renamed.map(([before, after]) => `${before} is now ${after}`).join(', ')}.`);
    }
    if (is('python', 'go') && newNames.size) note('changed', 'named', `Named groups are written (?P<name>…)${is('go') ? ', which every version of Go knows' : ''}.`);

    if (is('csharp') ? unicode : !unicode) {
      if (has.wide) {
        note(
          'differs',
          'points',
          is('csharp')
            ? 'C# has no flag u: “.” and classes such as [^a] match half of an emoji.'
            : `“.” and classes such as [^a] match a whole emoji in ${says}. JavaScript without u matches half of it.`,
        );
      }
    }
    // Java and C# go on by half a character after an empty match.
    const halves = is('java', 'csharp');
    if (unicode === halves && width(tree, groups)[0] === 0) {
      const [first, second] = halves ? [says, 'JavaScript with u'] : ['JavaScript without u', says];
      note('differs', 'empty-half', `${first} can find an empty match in the middle of an emoji. ${second} can’t.`);
    }
    if (is('go') && optional.size) note('differs', 'go-unset', 'Go gives an empty text for a group that took no part.');
    const [least, most] = width(tree, groups);
    if (least === 0 && most > 0 && is('python', 'php')) {
      note('differs', 'empty-again', `After an empty match, ${says} looks for a longer one at the same place, so it can find more matches.`);
    }
    if (least === 0 && is('go')) note('differs', 'empty-again', 'Go leaves out an empty match right after another match.');
    if (least === 0) note('differs', 'empty-split', `Split: where the pattern matches nothing, ${says} can give other empty parts at the start and end.`);
    if (groups.length) {
      if (is('java', 'go')) note('differs', 'split-groups', `Split: ${says} leaves out the groups, which JavaScript puts between the parts.`);
      else if (optional.size && !is('python')) {
        note('differs', 'split-groups', `Split: for a group that took no part, JavaScript gives undefined. ${says} gives an empty text or nothing.`);
      }
    }

    const sticky = flags.includes('y');
    if (sticky) {
      if (is('java', 'csharp')) {
        pattern = `\\G(?:${pattern})`;
        note('differs', 'sticky', 'y is written \\G. JavaScript ignores y when it splits, so leave out \\G for that.');
      } else if (is('php')) {
        options.add('anchored');
        note('differs', 'sticky', 'y is the modifier A. JavaScript ignores y when it splits, so leave out A for that.');
      } else {
        const instead = is('python') ? 'pattern.match(text, position) does one step.' : 'Compare the position of each match yourself.';
        note('missing', 'sticky', `${says} has no flag y, so the code finds matches anywhere. ${instead}`);
      }
    }

    return { pattern, options, names, numbers, sticky, notes: sortNotes([...notes.values()]) };
  }

  const sortNotes = (notes) => notes.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));

  // Part of a pattern, for a note.
  function code(source, node) {
    const text = source.slice(node.start, node.end);
    return text.length > 30 ? `${text.slice(0, 30)}…` : text;
  }

  return { LANGUAGES, KINDS, port, sortNotes };
})();
