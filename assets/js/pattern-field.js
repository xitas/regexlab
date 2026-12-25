'use strict';

// The pattern: a one-line text box over a layer that shows its text in colors.
// Both are as wide as the pattern and sit in one scrolling box, so they scroll
// as one. Nothing in the layer may change the width of the text.
const PatternField = (() => {
  // Cuts a pattern into pieces to draw: [{ start, end, classes, item }].
  // `tokens` are those of RegexParse, `ranges` have { start, end, className },
  // `tintOf` gives the tint of a group, and `itemAt` what explains a position.
  function pieces(source, { tokens = [], ranges = [], tintOf = () => 0, itemAt = () => null }) {
    // Offsets inside a surrogate pair are moved, so the pair stays whole.
    const whole = (offset) => Highlight.wholeCharacter(source, offset);
    const edges = new Set([0, source.length]);
    for (const { start, end } of [...tokens, ...ranges]) edges.add(whole(start)).add(whole(end));
    const sorted = [...edges].sort((a, b) => a - b);
    const drawn = [];
    let next = 0;
    for (let i = 0; i + 1 < sorted.length; i++) {
      const start = sorted[i];
      const end = sorted[i + 1];
      while (next < tokens.length && tokens[next].end <= start) next++;
      const token = tokens[next]?.start <= start ? tokens[next] : null;
      const classes = [];
      if (token && token.kind !== 'char') classes.push(`p-${token.kind}`);
      if (token?.group) classes.push(`tint-${tintOf(token.group)}`);
      for (const range of ranges) if (whole(range.start) <= start && whole(range.end) >= end) classes.push(range.className);
      const item = itemAt(start);
      const last = drawn.at(-1);
      if (last && last.item === item && last.classes.join() === classes.join()) last.end = end;
      else drawn.push({ start, end, classes, item });
    }
    return drawn;
  }

  // onEdit() is called after typing, onCaret(position) when the caret moves or,
  // with null, leaves, and onHover(item) for the item under the pointer.
  function create({ scroller, layer, input }, { onEdit, onCaret, onHover }) {
    let itemOf = new WeakMap();
    let hovered = null;

    function draw(look) {
      itemOf = new WeakMap();
      layer.replaceChildren(
        ...pieces(input.value, look).map(({ start, end, classes, item }) => {
          const node = TextView.element('span', classes.join(' '), input.value.slice(start, end));
          if (item) itemOf.set(node, item);
          return node;
        }),
      );
    }

    const caret = () => (document.activeElement === input ? input.selectionStart : null);

    // Scrolls until the caret is in sight.
    function reveal() {
      const position = input.selectionDirection === 'backward' ? input.selectionStart : input.selectionEnd;
      let left = layer.getBoundingClientRect().left;
      let rest = position;
      for (const node of layer.childNodes) {
        const { length } = node.textContent;
        if (rest > length) {
          rest -= length;
          continue;
        }
        const range = document.createRange();
        range.setStart(node.firstChild, 0);
        range.setEnd(node.firstChild, rest);
        left = range.getBoundingClientRect().right;
        break;
      }
      const area = scroller.getBoundingClientRect();
      if (left < area.left + 8) scroller.scrollLeft += left - area.left - 24;
      else if (left > area.right - 8) scroller.scrollLeft += left - area.right + 24;
    }

    function hover(item) {
      if (item === hovered) return;
      hovered = item;
      onHover(item);
    }

    input.addEventListener('input', () => {
      onEdit();
      reveal();
    });
    document.addEventListener('selectionchange', () => {
      if (document.activeElement !== input) return;
      onCaret(caret());
      reveal();
    });
    input.addEventListener('focus', () => onCaret(caret()));
    input.addEventListener('blur', () => onCaret(null));
    scroller.addEventListener('pointermove', ({ clientX, clientY }) => {
      const node = document.elementsFromPoint(clientX, clientY).find((under) => itemOf.has(under));
      hover(node ? itemOf.get(node) : null);
    });
    scroller.addEventListener('pointerleave', () => hover(null));

    // Replaces a part as if it was typed, so that undo works. With `after`, the
    // old text stays between `before` and `after`.
    function insert(start, end, before, after = '') {
      const inside = after && input.value.slice(start, end);
      const text = before + inside + after;
      const typed = input.value.slice(0, start) + text + input.value.slice(end);
      input.focus();
      input.setSelectionRange(start, end);
      if (!document.execCommand('insertText', false, text) || input.value !== typed) {
        input.value = typed;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const position = start + before.length + inside.length;
      input.setSelectionRange(position, position);
    }

    return { draw, caret, insert };
  }

  return { pieces, create };
})();
