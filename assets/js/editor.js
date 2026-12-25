'use strict';

// The test text: a text box with a highlight layer behind it. Both sit in one
// scrolling box and are as tall as the whole text, so they scroll as one. The
// layer has one element per line; an edit replaces only the lines it touched,
// and only lines in sight get marks and numbers.
//
// Long texts are shown in a read-only TextView until editing is asked for.
const Editor = (() => {
  // Above any of these the text is read-only at first: the text box itself then
  // needs longer than one frame for a keystroke.
  const LARGE_TEXT = 600_000;
  const LARGE_LINES = 12_000;
  const LARGE_LINE = 20_000;
  // Browsers can take seconds to paste many lines, so longer pastes are put in
  // directly.
  const LONG_PASTE = 20_000;
  // Lines are kept in blocks, so that an edit makes the browser lay out one
  // block again instead of every line.
  const BLOCK_LINES = 100;
  // Marks are also drawn this far outside the visible part, in pixels.
  const MARGIN = 300;
  // Longer lines get marks only where they are in sight.
  const LONG_LINE = 4000;

  const { element } = TextView;

  // elements: { scroller, numbers, layer, box, view }.
  function create({ scroller, numbers, layer, box, view }, onEdit) {
    const largeView = TextView.create(view);
    let text = '';
    let lines = [0];
    let blocks = []; // { node, count }
    let large = false;
    let exact = false;
    let marks = null;
    let current = -1;
    let frame = 0;
    let version = 0;
    let decorated = new WeakMap(); // Line element → { version, from, to }.

    const lineEnd = (line) => (line + 1 < lines.length ? lines[line + 1] - 1 : text.length);

    function isLarge(value, starts) {
      if (value.length > LARGE_TEXT || starts.length > LARGE_LINES) return true;
      return value.length > LARGE_LINE && starts.some((start, i) => (starts[i + 1] ?? value.length) - start > LARGE_LINE);
    }

    // Builds blocks for `count` lines from `first`.
    function buildBlocks(first, count) {
      const built = [];
      // A block that grew a little stays whole, so blocks don't become tiny.
      const size = count <= 2 * BLOCK_LINES ? count : BLOCK_LINES;
      for (let line = first; line < first + count; line += size) {
        const node = element('div', 'layer-block');
        const last = Math.min(line + size, first + count);
        for (let i = line; i < last; i++) node.append(element('div', 'layer-line', text.slice(lines[i], lineEnd(i))));
        built.push({ node, count: last - line });
      }
      return built;
    }

    // Finds the block that has a line: { index, first }, first being the
    // block's first line.
    function blockOf(line) {
      let first = 0;
      let index = 0;
      while (first + blocks[index].count <= line) first += blocks[index++].count;
      return { index, first };
    }

    function lineElement(line) {
      const { index, first } = blockOf(line);
      return blocks[index].node.children[line - first];
    }

    function rebuild() {
      blocks = buildBlocks(0, lines.length);
      layer.replaceChildren(...blocks.map((block) => block.node));
    }

    // Brings the layer in step with the text box after an edit.
    function edited() {
      const old = text;
      const oldLines = lines;
      text = box.value;
      if (text === old) return;
      const shortest = Math.min(old.length, text.length);
      let start = 0;
      while (start < shortest && old.charCodeAt(start) === text.charCodeAt(start)) start++;
      let same = 0;
      while (same < shortest - start && old.charCodeAt(old.length - 1 - same) === text.charCodeAt(text.length - 1 - same)) same++;
      const oldEnd = old.length - same;
      const newEnd = text.length - same;

      lines = Highlight.lineStarts(text);
      const firstLine = Highlight.indexAt(lines, start);
      const oldLast = Highlight.indexAt(oldLines, oldEnd);
      const newLast = Highlight.indexAt(lines, newEnd);
      if (firstLine === oldLast && firstLine === newLast) {
        const node = lineElement(firstLine);
        node.textContent = text.slice(lines[firstLine], lineEnd(firstLine));
        decorated.delete(node);
      } else {
        const from = blockOf(firstLine);
        const to = blockOf(oldLast);
        const covered = to.first + blocks[to.index].count - from.first;
        const built = buildBlocks(from.first, covered + lines.length - oldLines.length);
        const replaced = blocks.splice(from.index, to.index - from.index + 1, ...built);
        replaced[0].node.before(...built.map((block) => block.node));
        for (const block of replaced) block.node.remove();
      }

      // Lines that were not touched keep their marks as they are.
      if (marks) ({ marks, current } = Highlight.shift(marks, current, start, oldEnd, newEnd));
      revealOffset(box.selectionEnd, false);
      draw();
      onEdit(text);
    }

    // The place of an offset in a line element, as a text node and an offset.
    function pointIn(node, offset) {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      let last = null;
      while (walker.nextNode()) {
        last = walker.currentNode;
        if (offset <= last.length) return [last, offset];
        offset -= last.length;
      }
      return last ? [last, last.length] : [node, 0];
    }

    function rectAt(node, offset) {
      const range = document.createRange();
      range.setStart(...pointIn(node, offset));
      const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
      return rect.height ? rect : node.getBoundingClientRect();
    }

    // The part of a long line between two heights on the screen.
    function visiblePart(node, length, top, bottom) {
      const search = (y) => {
        let low = 0;
        let high = length;
        while (low < high) {
          const middle = (low + high) >> 1;
          if (rectAt(node, middle).bottom < y) low = middle + 1;
          else high = middle;
        }
        return low;
      };
      return [search(top), search(bottom)];
    }

    function decorate(node, line, top, bottom) {
      const start = lines[line];
      const end = lineEnd(line);
      const done = decorated.get(node);
      let from = start;
      let to = end;
      if (marks && end - start > LONG_LINE) {
        const [low, high] = visiblePart(node, end - start, top, bottom);
        if (done?.version === version && done.from <= low && done.to >= high) return;
        const [wideLow, wideHigh] = visiblePart(node, end - start, top - MARGIN, bottom + MARGIN);
        from = Highlight.wholeCharacter(text, start + wideLow);
        to = Highlight.wholeCharacter(text, start + wideHigh);
      } else if (done?.version === version) {
        return;
      }
      const ranges = Highlight.ranges(text, from, to, to === end, marks);
      const plain = ranges.every((range) => range.match === undefined);
      if (!plain) {
        const inside = TextView.nodes(text, ranges, marks, current);
        node.replaceChildren(text.slice(start, from), ...inside, text.slice(to, end));
      } else if (node.firstElementChild) {
        node.textContent = text.slice(start, end);
      }
      decorated.set(node, { version, from: from - start, to: to - start });
    }

    // Draws the marks and line numbers of the lines in sight.
    function draw() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      const area = scroller.getBoundingClientRect();
      if (large || !area.height || !blocks.length) return;
      const top = area.top - MARGIN;
      const bottom = area.bottom + MARGIN;
      const origin = numbers.getBoundingClientRect().top;

      let low = 0;
      let high = blocks.length - 1;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (blocks[middle].node.getBoundingClientRect().bottom < top) low = middle + 1;
        else high = middle;
      }
      let line = blocks.slice(0, low).reduce((sum, block) => sum + block.count, 0);

      // All measuring first, then all changes: mixing them is slow.
      const visible = [];
      search: for (const { node } of blocks.slice(low)) {
        for (const child of node.children) {
          const rect = child.getBoundingClientRect();
          if (rect.top > bottom) break search;
          if (rect.bottom >= top) visible.push({ node: child, line, top: rect.top - origin });
          line++;
        }
      }
      numbers.replaceChildren(
        ...visible.map((entry) => {
          const number = element('div', 'line-number', String(entry.line + 1));
          number.style.top = `${entry.top}px`;
          return number;
        }),
      );
      for (const entry of visible) decorate(entry.node, entry.line, area.top, area.bottom);
    }

    function schedule() {
      frame ||= requestAnimationFrame(draw);
    }

    // Scrolls to an offset: to the middle for a match, just into sight for the
    // caret.
    function revealOffset(offset, center) {
      const line = Highlight.indexAt(lines, offset);
      const rect = rectAt(lineElement(line), offset - lines[line]);
      const area = scroller.getBoundingClientRect();
      const spare = rect.height;
      if (rect.top >= area.top + (center ? spare : 0) && rect.bottom <= area.bottom - spare) return;
      if (center) scroller.scrollTop += rect.top - area.top - area.height / 2;
      else if (rect.top < area.top) scroller.scrollTop += rect.top - area.top;
      else scroller.scrollTop += rect.bottom + spare - area.bottom;
    }

    // Line breaks must already be "\n", as the text box makes them. With
    // keepExact, any text is shown as it is, read-only.
    function setText(value, { editable = false, keepExact = false } = {}) {
      text = value;
      lines = Highlight.lineStarts(text);
      marks = null;
      current = -1;
      version++;
      exact = keepExact;
      large = exact || (!editable && isLarge(text, lines));
      scroller.hidden = large;
      view.hidden = !large;
      box.value = large ? '' : text;
      if (large) {
        blocks = [];
        layer.replaceChildren();
        largeView.setText(text);
      } else {
        largeView.setText('');
        rebuild();
        scroller.scrollTop = 0;
        draw();
      }
    }

    function setMarks(newMarks, newCurrent = -1) {
      marks = newMarks;
      current = newCurrent;
      version++;
      if (large) largeView.setMarks(marks, current);
      else draw();
    }

    // Scrolls to a range, and selects it in the text box when `select` is set.
    function reveal(start, end, select) {
      if (large) {
        largeView.reveal(start);
        return;
      }
      if (select) {
        box.focus({ preventScroll: true });
        box.setSelectionRange(start, end);
      }
      revealOffset(start, true);
    }

    function pasted(event) {
      const added = event.clipboardData?.getData('text/plain').replace(/\r\n?/g, '\n') ?? '';
      if (added.length < LONG_PASTE) return;
      event.preventDefault();
      const start = box.selectionStart;
      setText(box.value.slice(0, start) + added + box.value.slice(box.selectionEnd));
      if (!large) {
        box.setSelectionRange(start + added.length, start + added.length);
        revealOffset(start + added.length, false);
      }
      onEdit(text);
    }

    box.addEventListener('input', edited);
    box.addEventListener('paste', pasted);
    scroller.addEventListener('scroll', schedule, { passive: true });
    new ResizeObserver(schedule).observe(layer);
    new ResizeObserver(schedule).observe(scroller);
    return {
      setText,
      setMarks,
      reveal,
      text: () => text,
      lineCount: () => lines.length,
      isReadOnly: () => large,
      isExact: () => exact,
    };
  }

  return { create };
})();
