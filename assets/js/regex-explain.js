'use strict';

// Puts a parsed pattern into plain words, as a tree of items:
// { text, start, end, group?, children? }. Positions are those in the pattern;
// `group` is the number of a capturing group. No DOM.
const RegexExplain = (() => {
  const NUMBERS = ['zero', 'one'];
  const SETS = {
    digit: ['a digit', 'digits'],
    space: ['a whitespace character', 'whitespace characters'],
    word: ['a letter, digit or _', 'letters, digits or _'],
  };
  const CHARACTERS = {
    0: 'a null character',
    8: 'a backspace',
    9: 'a tab',
    10: 'a line break (\\n)',
    11: 'a vertical tab',
    12: 'a form feed',
    13: 'a carriage return (\\r)',
    32: 'a space',
    160: 'a no-break space',
    0x2028: 'a line separator',
    0x2029: 'a paragraph separator',
  };
  const PROPERTIES = {
    Any: ['any character', 'characters'],
    ASCII: ['an ASCII character', 'ASCII characters'],
    Alphabetic: ['a letter', 'letters'],
    Emoji: ['an emoji', 'emoji'],
    L: ['a letter', 'letters'],
    Letter: ['a letter', 'letters'],
    Lu: ['an uppercase letter', 'uppercase letters'],
    Uppercase: ['an uppercase letter', 'uppercase letters'],
    Ll: ['a lowercase letter', 'lowercase letters'],
    Lowercase: ['a lowercase letter', 'lowercase letters'],
    N: ['a number', 'numbers'],
    Nd: ['a decimal digit', 'decimal digits'],
    P: ['a punctuation character', 'punctuation characters'],
    Punctuation: ['a punctuation character', 'punctuation characters'],
    S: ['a symbol', 'symbols'],
    White_Space: ['a whitespace character', 'whitespace characters'],
  };
  const ANY_CASE = ' (upper or lower case)';
  // Longer texts are cut in the middle of a sentence.
  const MAX_INLINE = 60;

  const isLetter = (value) => {
    const char = String.fromCodePoint(value);
    return char.toLowerCase() !== char.toUpperCase();
  };
  const quote = (text) => `“${text}”`;
  const isPlain = (value) => {
    if (CHARACTERS[value] || (value >= 0xd800 && value <= 0xdfff)) return false;
    return !/[\p{C}\p{Z}\p{M}]/u.test(String.fromCodePoint(value));
  };

  function character(value) {
    if (CHARACTERS[value]) return CHARACTERS[value];
    if (isPlain(value)) return quote(String.fromCodePoint(value));
    const code = `U+${value.toString(16).toUpperCase().padStart(4, '0')}`;
    if (value >= 0xd800 && value <= 0xdfff) return `half of a character (${code}, add flag u to match whole ones)`;
    return `the character ${code}`;
  }

  const list = (parts, word) =>
    parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} ${word} ${parts.at(-1)}`;

  const except = (one, many = one) => [`any character except ${one}`, `characters except ${many}`];

  // The names of something that matches one character: [one, many]. `many` is
  // null when it has no plural of its own.
  function names(node) {
    const { modes } = node;
    switch (node.type) {
      case 'char': {
        const one = character(node.value);
        if (node.value === 32) return [one, 'spaces'];
        return [one + (modes.i && isLetter(node.value) ? ANY_CASE : ''), null];
      }
      case 'dot':
        return modes.s
          ? ['any character, also a line break', 'characters, also line breaks']
          : ['any character except a line break', 'characters except line breaks'];
      case 'set': {
        const [one, many] = SETS[node.set];
        return node.negative ? except(one, many) : [one, many];
      }
      case 'property': {
        const known = !node.value && PROPERTIES[node.name];
        const label = node.value ? `${node.name}=${node.value}` : node.name;
        const [one, many] = known || [`a character with the property ${label}`, `characters with the property ${label}`];
        if (node.strings) return [`one of the ${label.replaceAll('_', ' ')} texts`, null];
        return node.negative ? except(one, many) : [one, many];
      }
      case 'class':
        return classNames(node);
      default:
        return null;
    }
  }

  function member(item) {
    if (item.type === 'range') return `${bare(item.from)} to ${bare(item.to)}`;
    if (item.type === 'strings') return list(item.options.map((option) => (option.length ? quote(option.map(({ value }) => String.fromCodePoint(value)).join('')) : 'nothing')), 'or');
    const [one, many] = names(item);
    return (many ?? one).replace(/^(one )?of: /, '');
  }
  // The end of a range, without quotes for letters and digits.
  function bare({ value }) {
    const char = String.fromCodePoint(value);
    return /[\p{L}\p{N}]/u.test(char) ? char : character(value);
  }

  function classNames(node) {
    const { items, negative, operation, modes } = node;
    if (!items.length) {
      return negative
        ? ['any character, also a line break', 'characters, also line breaks']
        : ['no character at all, so this never matches', null];
    }
    const cased = modes.i && items.some(hasLetters) ? ANY_CASE : '';
    if (operation !== 'union') {
      const [first, ...rest] = items.map((item) => (item.type === 'class' && !item.negative && item.items.length > 1 ? `(${member(item)})` : member(item)));
      const what = operation === 'intersection' ? `${[first, ...rest].join(' and also ')}` : `${first}, but not ${list(rest, 'or')}`;
      return negative ? except(`(${what})${cased}`) : [`one of: ${what}${cased}`, `of: ${what}${cased}`];
    }
    if (items.length === 1 && !negative && !cased) {
      if (items[0].type === 'class' || items[0].type === 'set' || items[0].type === 'property' || items[0].type === 'char') return names(items[0]);
    }
    const members = [...new Set(items.map((item) => (item.type === 'char' ? character(item.value) : member(item))))];
    const what = list(members, 'or') + cased;
    return negative ? except(what) : [`one of: ${what}`, `of: ${what}`];
  }

  function hasLetters(item) {
    if (item.type === 'char') return isLetter(item.value);
    if (item.type === 'range') return isLetter(item.from.value) || isLetter(item.to.value);
    return item.type === 'class' && item.items.some(hasLetters);
  }

  // “4”, “one or more”, “2 to 5”.
  function amount({ min, max }) {
    if (min === max) return String(min);
    if (max === Infinity) return min < 2 ? `${NUMBERS[min]} or more` : `${min} or more`;
    return `${min} to ${max}`;
  }
  const lazily = ({ lazy, min, max }) => (lazy && min !== max ? ', as few as possible' : '');

  // A repeated thing: "4 digits", "“a”, 3 times", "optional: a digit".
  function repeated(node, one, many) {
    if (node.min === 0 && node.max === 0) return `nothing (0 times ${one})`;
    if (node.min === 0 && node.max === 1) return `optional: ${one}${lazily(node)}`;
    if (node.min === 1 && node.max === 1) return one;
    if (many) return `${amount(node)} ${many}${lazily(node)}`;
    return `${one}, ${amount(node)} times${lazily(node)}`;
  }
  function times(node) {
    if (node.min === 0 && node.max === 1) return `optional${lazily(node)}`;
    return `${amount(node)} ${node.min === 1 && node.max === 1 ? 'time' : 'times'}${lazily(node)}`;
  }

  function anchor(node) {
    if (node.side === 'start') return node.modes.m ? 'the start of a line' : 'the start of the text';
    return node.modes.m ? 'the end of a line (also before \\r)' : 'the end of the text';
  }

  function reference({ name, number, modes }) {
    return `the same text as group ${name === undefined ? number : quote(name)}${modes.i ? ANY_CASE : ''}`;
  }

  // Joins plain characters that follow each other into one item: “ERROR”.
  function literals(items) {
    const joined = [];
    for (const item of items) {
      const last = joined.at(-1);
      const code = item.type === 'char' ? item.value : -1;
      const before = last?.type === 'text' && last.values.at(-1);
      // The two halves of a character that the pattern has without flag u.
      if (last && before >= 0xd800 && before < 0xdc00 && code >= 0xdc00 && code < 0xe000) {
        last.values.splice(-1, 1, (before - 0xd800) * 0x400 + code - 0xdc00 + 0x10000);
        last.end = item.end;
      } else if (code >= 0 && (isPlain(code) || code === 32 || (code >= 0xd800 && code < 0xdc00))) {
        if (last?.type === 'text') {
          last.values.push(code);
          last.end = item.end;
        } else {
          joined.push({ type: 'text', start: item.start, end: item.end, modes: item.modes, values: [code] });
        }
      } else {
        joined.push(item);
      }
    }
    return joined;
  }

  function text(item) {
    const value = String.fromCodePoint(...item.values);
    if (item.values.length === 1) return names({ type: 'char', value: item.values[0], modes: item.modes })[0];
    return quote(value) + (item.modes.i && item.values.some(isLetter) ? ANY_CASE : '');
  }

  function flat(items) {
    return items.length === 1 && !items[0].children && items[0].group === undefined ? items[0].text : null;
  }

  function sequence(node) {
    return node.type === 'sequence' ? literals(node.items).map(explain) : [explain(node)];
  }

  function explain(node) {
    const at = { start: node.start, end: node.end };
    switch (node.type) {
      case 'text':
        return { ...at, text: text(node) };
      case 'anchor':
        return { ...at, text: anchor(node) };
      case 'boundary':
        return { ...at, text: node.negative ? 'not at the edge of a word' : 'the edge of a word' };
      case 'reference':
        return { ...at, text: reference(node) };
      case 'sequence': {
        const items = sequence(node);
        if (!items.length) return { ...at, text: 'nothing' };
        return items.length === 1 ? items[0] : { ...at, text: 'all of these, in order', children: items };
      }
      case 'alternation':
        return alternation(node);
      case 'look':
        return look(node);
      case 'group':
        return group(node, null);
      case 'quantifier':
        return quantifier(node);
      default:
        return { ...at, text: names(node)[0] };
    }
  }

  function alternation(node) {
    const at = { start: node.start, end: node.end };
    const options = node.options.map(explain);
    if (options.every((option) => !option.children && option.group === undefined && !option.text.startsWith('either'))) {
      const words = [...new Set(options.map((option) => option.text))];
      const said = `either ${list(words, 'or')}`;
      if (said.length <= MAX_INLINE) return { ...at, text: said };
    }
    return { ...at, text: 'one of these', children: options };
  }

  function look(node) {
    const items = sequence(node.body);
    const how = `${node.negative ? 'not ' : ''}${node.behind ? 'after' : 'followed by'}`;
    const only = flat(items);
    const at = { start: node.start, end: node.end };
    if (!items.length) return { ...at, text: `${how} nothing (not part of the match)` };
    if (only) return { ...at, text: `${how} ${only} (not part of the match)` };
    return { ...at, text: `${how} … (not part of the match)`, children: items };
  }

  // The changes that (?i-s:…) makes.
  function changes({ add = '', remove = '' }) {
    const said = { i: ['upper and lower case are the same', 'upper and lower case differ'], m: ['^ and $ match at every line', '^ and $ match only at the ends of the text'], s: ['. also matches line breaks', '. does not match line breaks'] };
    return [...[...add].map((flag) => said[flag][0]), ...[...remove].map((flag) => said[flag][1])].join(', ');
  }

  // `repeat` is the quantifier around the group, if any.
  function group(node, repeat) {
    const outer = repeat ?? node;
    const at = { start: outer.start, end: outer.end };
    const items = sequence(node.body);
    const changed = changes(node);
    const suffix = repeat ? times(repeat) : '';
    if (node.number) {
      const name = node.name === undefined ? `Group ${node.number}` : `Group ${quote(node.name)}`;
      const kept = repeat && repeat.max > 1 ? ' (the last one is kept)' : '';
      return {
        ...at,
        text: name + (suffix && `, ${suffix}${kept}`),
        group: node.number,
        children: items.length ? items : [{ start: node.inside, end: node.inside, text: 'nothing' }],
      };
    }
    const only = flat(items);
    if (!items.length) return { ...at, text: 'nothing' };
    if (only && !changed) {
      if (!repeat) return { ...at, text: only };
      if (repeat.min === 0 && repeat.max === 1) return { ...at, text: `optional: ${only}${lazily(repeat)}` };
      return { ...at, text: `${only}, ${suffix}` };
    }
    if (items.length === 1 && !changed && items[0].group === undefined) {
      return { ...items[0], ...at, text: [items[0].text, suffix].filter(Boolean).join(', ') };
    }
    const label = [suffix, changed].filter(Boolean).join('; ') || 'together';
    return { ...at, text: label, children: items };
  }

  function quantifier(node) {
    const { body } = node;
    const at = { start: node.start, end: node.end };
    if (body.type === 'group') return group(body, node);
    const [one, many] = names(body) ?? [explain(body).text, null];
    return { ...at, text: repeated(node, one, many) };
  }

  // The items of a whole pattern.
  function pattern(tree) {
    return tree.start === tree.end ? [] : sequence(tree);
  }

  // The smallest item that covers a position, or null.
  function itemAt(items, position) {
    for (const item of items) {
      if (item.start <= position && position < item.end) return (item.children && itemAt(item.children, position)) || item;
    }
    return null;
  }

  return { pattern, itemAt };
})();
