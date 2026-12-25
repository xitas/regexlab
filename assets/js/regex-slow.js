'use strict';

// Finds repeats that can take very long on texts that almost match, and knows a
// few rewrites that match exactly the same. No DOM.
//
// A repeat is slow when one text can be split over its rounds in several ways:
// each further character then doubles the ways to try. The repeat is turned
// into a small automaton with one state per character of the pattern, and is
// slow when the same text leads from a state back to itself along two paths.
const RegexSlow = (() => {
  // Bigger repeats are not checked, so this never takes long itself.
  const MAX_STATES = 80;
  const MAX_STEPS = 400_000;
  // {n,m} counts as endless from this many rounds, and as this many copies.
  const ENDLESS = 10;
  const COPIES = 3;
  const TOO_BIG = new Error('Too big');

  const SINGLE = new Set(['char', 'dot', 'set', 'property', 'class']);
  const isSingle = (node) => SINGLE.has(node.type) && !node.strings;

  // The characters that tell the character classes of a pattern apart: both
  // ends of every range, and what lies next to them.
  function probes(tree, unicode) {
    const codes = new Set([0xe9, 0x3bb, 0x4e2d, 0xa0, 0x2028, 0x2029, 0xd83d, 0xde00]);
    if (unicode) codes.add(0x1f600);
    for (let code = 0; code < 128; code++) codes.add(code);
    RegexParse.walk(tree, ({ type, value }) => {
      if (type === 'char') for (const code of [value - 1, value, value + 1]) codes.add(code);
    });
    const last = unicode ? 0x10ffff : 0xffff;
    return [...codes].filter((code) => code >= 0 && code <= last).map((code) => String.fromCodePoint(code));
  }

  // Writes a single-character part from what the parser read, not from the
  // text of the pattern: a part's own text can mean something else by itself.
  // In \c without a letter, for example, the \ is a character of its own.
  function written(node, unicode) {
    const write = (part) => written(part, unicode);
    switch (node.type) {
      case 'char':
        return unicode ? `\\u{${node.value.toString(16)}}` : `\\u${node.value.toString(16).padStart(4, '0')}`;
      case 'dot':
        return '.';
      case 'set': {
        const letter = node.set[0]; // digit, space, word
        return `\\${node.negative ? letter.toUpperCase() : letter}`;
      }
      case 'property':
        return `\\${node.negative ? 'P' : 'p'}{${node.name}${node.value === undefined ? '' : `=${node.value}`}}`;
      case 'range':
        return `${write(node.from)}-${write(node.to)}`;
      case 'strings':
        return `\\q{${node.options.map((option) => option.map(write).join('')).join('|')}}`;
      case 'class': {
        const between = { union: '', intersection: '&&', subtraction: '--' }[node.operation];
        return `[${node.negative ? '^' : ''}${node.items.map(write).join(between)}]`;
      }
      default:
        throw new Error(`Not a single character: ${node.type}`);
    }
  }

  // Says which probes a part matches, as the browser itself sees it.
  function charsets(tree, flags) {
    const unicode = /[uv]/.test(flags);
    const all = probes(tree, unicode);
    const known = new Map();
    return (node) => {
      const { i, s } = node.modes;
      const own = (i ? 'i' : '') + (s ? 's' : '') + flags.replace(/[^uv]/g, '');
      const text = written(node, unicode);
      const key = `${own}/${text}`;
      if (!known.has(key)) {
        const regex = new RegExp(`^${text}$`, own);
        known.set(key, new Set(all.filter((char) => regex.test(char))));
      }
      return known.get(key);
    };
  }

  const overlap = (a, b) => {
    const [small, large] = a.size < b.size ? [a, b] : [b, a];
    for (const char of small) if (large.has(char)) return true;
    return false;
  };

  // Whether a repeated part is ambiguous: null, 'nested' when a repeat inside
  // it can take over from the outer one, or 'choice' when two parts of it match
  // the same.
  function ambiguity(repeat, charsOf) {
    const states = []; // The characters of each state.
    const next = []; // For each state, a Map of the states after it → ways.
    const add = (map, key, ways) => map.set(key, Math.min(2, (map.get(key) ?? 0) + ways));
    const merge = (into, from, times = 1) => {
      if (times) for (const [key, ways] of from) add(into, key, ways * times);
    };
    const link = (last, first) => {
      for (const [from, ways] of last) merge(next[from], first, ways);
    };

    // A piece is { first, last, empty }: the states it can start and end with,
    // and the number of ways to match nothing.
    const nothing = () => ({ first: new Map(), last: new Map(), empty: 1 });
    // Nothing is assumed about what assertions and references let through, so
    // no path leads across them.
    const wall = () => ({ first: new Map(), last: new Map(), empty: 0 });

    function join(a, b) {
      link(a.last, b.first);
      const first = new Map(a.first);
      merge(first, b.first, a.empty);
      const last = new Map(b.last);
      merge(last, a.last, b.empty);
      return { first, last, empty: Math.min(2, a.empty * b.empty) };
    }
    const optional = (piece) => ({ ...piece, empty: 1 });
    function loop(piece) {
      link(piece.last, piece.first);
      return piece;
    }

    function build(node) {
      if (isSingle(node)) {
        if (states.length >= MAX_STATES) throw TOO_BIG;
        const state = states.push(charsOf(node)) - 1;
        next.push(new Map());
        return { first: new Map([[state, 1]]), last: new Map([[state, 1]]), empty: 0 };
      }
      if (node.type === 'group') return build(node.body);
      if (node.type === 'sequence') return node.items.map(build).reduce(join, nothing());
      if (node.type === 'alternation') {
        const piece = { first: new Map(), last: new Map(), empty: 0 };
        for (const option of node.options.map(build)) {
          merge(piece.first, option.first);
          merge(piece.last, option.last);
          piece.empty = Math.min(2, piece.empty + option.empty);
        }
        return piece;
      }
      if (node.type === 'quantifier') return rounds(node);
      return wall();
    }

    function rounds({ body, min, max }) {
      if (max === 0) return nothing();
      if (max - min >= ENDLESS) {
        let piece = nothing();
        for (let i = 1; i < Math.min(min, COPIES); i++) piece = join(piece, build(body));
        const tail = loop(build(body));
        return join(piece, min ? tail : optional(tail));
      }
      let piece = nothing();
      const needed = Math.min(min, COPIES);
      for (let i = Math.min(max - min, COPIES); i > 0; i--) piece = optional(join(build(body), piece));
      for (let i = 0; i < needed; i++) piece = join(build(body), piece);
      return piece;
    }

    loop(build(repeat.body));

    // Pairs of states that the same text can lead to.
    const same = states.map((chars, a) => new Set(states.flatMap((other, b) => (overlap(chars, other) ? [b] : []))));
    const size = states.length;
    let steps = 0;
    const after = (pair) => {
      const found = [];
      const right = next[pair % size];
      for (const a of next[Math.floor(pair / size)].keys()) {
        for (const b of right.keys()) {
          if (++steps > MAX_STEPS) throw TOO_BIG;
          if (same[a].has(b)) found.push(a * size + b);
        }
      }
      return found;
    };
    const reach = (from, edges) => {
      const seen = new Set(from);
      for (const pair of seen) for (const other of edges(pair)) seen.add(other);
      return seen;
    };

    for (let state = 0; state < size; state++) {
      if (!states[state].size) continue;
      const back = reach([state], (from) => [...next[from].keys()].filter((to) => states[to].size));
      for (const [to, ways] of next[state]) {
        if (ways > 1 && back.has(state) && states[to].size && reach([to], (from) => next[from].keys()).has(state)) return 'nested';
      }
    }
    // Two paths that part and meet again. Everything in a repeat can follow
    // everything else, so it is enough to look from one pair of equal states.
    const forward = reach(states.map((_, state) => state * size + state).filter((pair) => states[pair % size].size), after);
    const before = new Map();
    for (const pair of forward) {
      for (const other of after(pair)) {
        if (!before.has(other)) before.set(other, []);
        before.get(other).push(pair);
      }
    }
    const meeting = reach([...forward].filter((pair) => pair % size === Math.floor(pair / size)), (pair) => before.get(pair) ?? []);
    for (const pair of forward) if (pair % size !== Math.floor(pair / size) && meeting.has(pair)) return 'choice';
    return null;
  }

  // The repeats of a parsed pattern that may be slow, innermost ones only:
  // [{ start, end, kind }].
  function scan(flags, tree) {
    const charsOf = charsets(tree, flags);
    const found = [];
    const search = (node) => {
      const before = found.length;
      for (const child of RegexParse.children(node)) search(child);
      if (node.type !== 'quantifier' || node.max < ENDLESS || found.length > before) return;
      try {
        const kind = ambiguity(node, charsOf);
        if (kind) found.push({ start: node.start, end: node.end, kind });
      } catch (error) {
        if (error !== TOO_BIG) throw error;
      }
    };
    search(tree);
    return found;
  }

  // The same for the page. The warning is only a hint, so a mistake in here
  // means no warning, and never breaks the colors or the explanation.
  function find(flags, tree) {
    try {
      return scan(flags, tree);
    } catch {
      return [];
    }
  }

  // ===== Rewrites =====

  // The only thing in a sequence, or null.
  const only = (node) => (node.type === 'sequence' && node.items.length === 1 ? node.items[0] : null);
  const isEndless = (node) => node?.type === 'quantifier' && node.max === Infinity && node.min < 2 && !node.lazy;

  // (x+)+ and the like, where x is a single character: the first round takes
  // everything, and the further ways to split it can't lead to anything new. A
  // capturing group stays, so the group numbers and their texts stay the same;
  // that needs a pattern that does not refer to the group.
  function flatten(source, node, isReferred) {
    if (!isEndless(node) || node.body.type !== 'group' || node.body.add !== undefined) return null;
    const group = node.body;
    const inner = only(group.body);
    if (!isEndless(inner) || !isSingle(inner.body) || isReferred(group)) return null;
    const x = source.slice(inner.body.start, inner.body.end);
    if (!group.number) return x + (inner.min && node.min ? '+' : '*');
    const open = source.slice(group.start, group.inside);
    // With an empty text, a round that need not happen leaves the group out.
    return `${open}${x}${inner.min ? '+' : '*'})${node.min ? '' : '?'}`;
  }

  // (a|a): a branch that was already tried can't lead to anything new.
  function dedupe(source, node) {
    if (node.type !== 'alternation') return null;
    const hasGroup = (option) => {
      let has = false;
      RegexParse.walk(option, (part) => (has ||= Boolean(part.number && part.type === 'group')));
      return has;
    };
    const texts = node.options.map((option) => source.slice(option.start, option.end));
    const kept = texts.filter((text, i) => texts.indexOf(text) === i || hasGroup(node.options[i]));
    return kept.length < texts.length ? kept.join('|') : null;
  }

  // Applies every rewrite until none fits. Returns the new pattern, which finds
  // the same matches and groups, or null when nothing changed.
  function rewrite(source, flags) {
    let result = source;
    for (let round = 0; round < 50; round++) {
      const parsed = RegexParse.parse(result, flags);
      if (!parsed?.tree) return null;
      const referred = new Set();
      RegexParse.walk(parsed.tree, ({ type, name, number }) => type === 'reference' && referred.add(name ?? number));
      const isReferred = (group) => Boolean(group.number) && (referred.has(group.number) || referred.has(group.name));
      let change = null;
      RegexParse.walk(parsed.tree, (node) => {
        const text = flatten(result, node, isReferred) ?? dedupe(result, node);
        // The innermost comes last.
        if (text !== null) change = { node, text };
      });
      if (!change) break;
      const { node, text } = change;
      const changed = result.slice(0, node.start) + text + result.slice(node.end);
      // The new text must not join what is before or after it, as 1+ does in
      // \2(?:1+)+.
      const again = RegexParse.parse(changed, flags);
      const edges = new Set(again?.tokens.flatMap(({ start, end }) => [start, end]));
      const end = node.start + text.length;
      if (!again?.tree || !edges.has(node.start) || (!edges.has(end) && end !== changed.length)) return null;
      if (again.groups.length !== parsed.groups.length) return null;
      result = changed;
    }
    return result === source ? null : result;
  }

  // What to try after a pattern took too long: { pattern } for a rewrite that
  // is no longer slow, or { tip }. Like find(), a mistake in here means no
  // suggestion: {}.
  function suggest(source, flags) {
    try {
      return advise(source, flags);
    } catch {
      return {};
    }
  }

  function advise(source, flags) {
    const parsed = RegexParse.parse(source, flags);
    if (!parsed?.tree) return { tip: 'Tip: a shorter text or a simpler pattern is faster.' };
    const found = scan(flags, parsed.tree);
    if (!found.length) {
      return { tip: 'Tip: replace . by the characters you expect, and avoid * and + next to each other that match the same text.' };
    }
    const pattern = rewrite(source, flags);
    if (pattern !== null) {
      const again = RegexParse.parse(pattern, flags);
      if (!scan(flags, again.tree).length) return { pattern };
    }
    const part = source.slice(found[0].start, found[0].end);
    const shown = part.length > 40 ? `${part.slice(0, 40)}…` : part;
    return {
      tip:
        found[0].kind === 'nested'
          ? `Tip: ${shown} repeats something that repeats itself. Require a separator between the rounds, or use one repeat.`
          : `Tip: ${shown} can match the same text in several ways. Let only one of its parts match each character.`,
    };
  }

  return { find, scan, rewrite, suggest };
})();
