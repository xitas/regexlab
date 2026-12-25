'use strict';

// The cheat sheet: a searchable list of what a pattern can have. Choosing an
// entry puts it into the pattern.
const CheatSheet = (() => {
  // [token, meaning, example, insert?]. An example is [pattern, text, found]
  // or, with flags, [pattern, text, found, flags]; a unit test runs them all.
  // `insert` is [before, after] when the token shows more than it inserts; the
  // caret goes between them, around what was selected.
  const GROUPS = [
    {
      title: 'Characters',
      entries: [
        ['.', 'any character except a line break', ['c.t', 'a cut', 'cut']],
        ['\\n', 'a line break', ['a\\nb', 'a\nb', 'a\nb']],
        ['\\r', 'a carriage return, before \\n in Windows files', ['a\\r', 'a\r\n', 'a\r']],
        ['\\t', 'a tab', ['a\\tb', 'a\tb', 'a\tb']],
        ['\\.', 'a dot; \\ makes a special character plain', ['1\\.5', '125 1.5', '1.5']],
        ['\\x41', 'the character with this code, in two digits', ['\\x41', 'an A', 'A']],
        ['\\u0041', 'the character with this code, in four digits', ['\\u0041', 'an A', 'A']],
        ['\\u{1F600}', 'the character with this code (flag u or v)', ['\\u{1F600}', 'hi 😀', '😀', 'u']],
      ],
    },
    {
      title: 'Classes',
      entries: [
        ['[abc]', 'one of a, b or c', ['[abc]', 'xbx', 'b'], ['[', ']']],
        ['[^abc]', 'any character but a, b or c', ['[^abc]', 'abcd', 'd'], ['[^', ']']],
        ['[a-z]', 'a letter from a to z', ['[a-z]+', 'ABcdE', 'cd']],
        ['\\d', 'a digit, 0 to 9', ['\\d+', 'room 101', '101']],
        ['\\D', 'anything but a digit', ['\\D+', '12ab3', 'ab']],
        ['\\w', 'a letter a to z, digit or _', ['\\w+', '-one_1-', 'one_1']],
        ['\\W', 'anything but a letter a to z, digit or _', ['\\W', 'a-b', '-']],
        ['\\s', 'whitespace, also line breaks', ['a\\sb', 'ab a b', 'a b']],
        ['\\S', 'anything but whitespace', ['\\S+', ' one two', 'one']],
        ['\\p{L}', 'any letter, in any language (flag u or v)', ['\\p{L}+', '1 été', 'été', 'u']],
        ['\\P{L}', 'anything but a letter (flag u or v)', ['\\P{L}+', 'é12', '12', 'u']],
        ['[\\w--\\d]', 'the first but not the second (flag v)', ['[\\w--\\d]+', '12ab', 'ab', 'v'], ['[', '--]']],
        ['[\\w&&\\d]', 'in both (flag v)', ['[\\w&&\\d]+', 'ab12', '12', 'v'], ['[', '&&]']],
      ],
    },
    {
      title: 'Anchors',
      entries: [
        ['^', 'the start of the text, or of a line with flag m', ['^\\w+', 'one two', 'one']],
        ['$', 'the end of the text, or of a line with flag m', ['\\w+$', 'one two', 'two']],
        ['\\b', 'the edge of a word', ['\\bcat\\b', 'concat cat', 'cat']],
        ['\\B', 'not the edge of a word', ['\\Bcat', 'cat concat', 'cat']],
      ],
    },
    {
      title: 'Groups',
      entries: [
        ['(…)', 'a numbered group', ['(ab)+', 'xabab', 'abab'], ['(', ')']],
        ['(?<name>…)', 'a named group', ['(?<year>\\d{4})', 'in 2026', '2026'], ['(?<name>', ')']],
        ['(?:…)', 'a group that is not captured', ['(?:ab)+', 'xabab', 'abab'], ['(?:', ')']],
        ['(?i:…)', 'ignore case in this part only', ['(?i:a)b', 'AB Ab', 'Ab'], ['(?i:', ')']],
        ['a|b', 'a or b', ['cat|dog', 'my dog', 'dog'], ['|', '']],
        ['\\1', 'the same text as group 1', ['(\\w)\\1', 'hello', 'll']],
        ['\\k<name>', 'the same text as that group', ['(?<x>\\w)\\k<x>', 'hello', 'll']],
      ],
    },
    {
      title: 'Lookaround',
      entries: [
        ['(?=…)', 'followed by', ['\\d+(?= kg)', '3 m, 5 kg', '5'], ['(?=', ')']],
        ['(?!…)', 'not followed by', ['\\d(?! kg)', '5 kg, 3 m', '3'], ['(?!', ')']],
        ['(?<=…)', 'after', ['(?<=\\$)\\d+', '5 for $7', '7'], ['(?<=', ')']],
        ['(?<!…)', 'not after', ['(?<!\\$)\\b\\d+', '$7 for 5', '5'], ['(?<!', ')']],
      ],
    },
    {
      title: 'Quantifiers',
      entries: [
        ['*', '0 or more', ['ab*', 'abbb', 'abbb']],
        ['+', '1 or more', ['b+', 'abbb', 'bbb']],
        ['?', '0 or 1', ['colou?r', 'a color', 'color']],
        ['{3}', 'exactly 3', ['\\d{3}', '12 345', '345']],
        ['{2,}', '2 or more', ['\\d{2,}', '1 234', '234']],
        ['{2,5}', '2 to 5', ['a{2,5}', 'aaaaaaa', 'aaaaa']],
        ['*?', '0 or more, as few as possible', ['<.*?>', '<a><b>', '<a>']],
        ['+?', '1 or more, as few as possible', ['a+?', 'aaa', 'a']],
      ],
    },
    {
      title: 'Flags',
      kind: 'flag',
      entries: [
        ['g', 'find all matches', ['a', 'aba', 'a, a', 'g']],
        ['i', 'ignore case', ['a', 'A', 'A', 'i']],
        ['m', '^ and $ match at every line', ['^b', 'a\nb', 'b', 'm']],
        ['s', '. also matches line breaks', ['a.b', 'a\nb', 'a\nb', 's']],
        ['u', 'whole characters and \\p{…}', ['^.$', '😀', '😀', 'u']],
        ['v', 'like u, with set operations in […]', ['[\\d--[5-9]]', '73', '3', 'v']],
        ['y', 'each match starts where the last one ended', ['a', 'aab', 'a, a', 'gy']],
        ['d', 'also report group positions, in code', ['a', 'ba', 'a', 'd']],
      ],
    },
    {
      // Examples: [pattern, text, replacement, result].
      title: 'Replacements',
      kind: 'replacement',
      entries: [
        ['$&', 'the match', ['\\d', 'a1', '[$&]', 'a[1]']],
        ['$1', 'group 1', ['(\\w)-(\\w)', 'a-b', '$2-$1', 'b-a']],
        ['$<name>', 'a named group', ['(?<x>\\d)', 'a1', '#$<x>', 'a#1']],
        ['$`', 'the text before the match', ['b', 'ab', '$`', 'aa']],
        ["$'", 'the text after the match', ['a', 'ab', "$'", 'bb']],
        ['$$', 'a dollar sign', ['\\d', '5', '$$$&', '$5']],
      ],
    },
  ];

  const visible = (text) => text.replace(/\r/g, '␍').replace(/\n/g, '↵').replace(/\t/g, '⇥');

  function example(kind, [pattern, text, third, fourth = '']) {
    if (kind === 'replacement') return `/${pattern}/ and ${third} turn “${text}” into “${fourth}”`;
    return `/${pattern}/${fourth} finds “${visible(third)}” in “${visible(text)}”`;
  }

  // The groups with the entries that have every word of `query`.
  function search(query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return GROUPS.map(({ title, kind = 'pattern', entries }) => ({
      title,
      kind,
      entries: entries
        .filter(([token, meaning]) => words.every((word) => `${token} ${meaning} ${title}`.toLowerCase().includes(word)))
        .map(([token, meaning, sample, insert = [token, '']]) => ({ kind, token, meaning, insert, example: example(kind, sample) })),
    })).filter(({ entries }) => entries.length);
  }

  // elements: { panel, input, list, close }. onPick(entry) inserts an entry and
  // onClose() is called after closing.
  function create({ panel, input, list, close }, { onPick, onClose }) {
    const { element } = TextView;
    let first = null;

    function draw() {
      const groups = search(input.value);
      first = groups[0]?.entries[0] ?? null;
      list.replaceChildren(
        ...groups.flatMap(({ title, entries }) => {
          const items = element('ul', 'cheat-group');
          for (const entry of entries) {
            const button = element('button', 'cheat-entry');
            button.type = 'button';
            button.append(
              element('span', 'cheat-token mono', entry.token),
              element('span', 'cheat-meaning', entry.meaning),
              element('span', 'cheat-example', entry.example),
            );
            button.addEventListener('click', () => onPick(entry));
            const item = element('li');
            item.append(button);
            items.append(item);
          }
          return [element('h3', '', title), items];
        }),
      );
      if (!groups.length) list.append(element('p', 'note', 'Nothing found.'));
    }

    function open(opened) {
      if (panel.hidden === !opened) return;
      panel.hidden = !opened;
      if (opened) {
        input.value = '';
        draw();
        list.scrollTop = 0;
        input.focus();
      } else {
        onClose();
      }
    }

    input.addEventListener('input', draw);
    panel.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        open(false);
      } else if (event.key === 'Enter' && event.target === input && first) {
        event.preventDefault();
        onPick(first);
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (event.altKey) return;
        event.preventDefault();
        const buttons = [input, ...list.querySelectorAll('button')];
        const next = buttons.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1);
        buttons[Math.max(0, Math.min(buttons.length - 1, next))].focus();
      }
    });
    close.addEventListener('click', () => open(false));
    return { open, isOpen: () => !panel.hidden };
  }

  return { GROUPS, search, create };
})();
