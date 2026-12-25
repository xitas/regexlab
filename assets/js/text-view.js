'use strict';

// Draws highlighted text. TextView.nodes() builds the marks that the editor
// also uses; TextView.create() is a read-only view that only draws the rows in
// sight, so it stays fast for millions of characters.
const TextView = (() => {
  // Browsers limit how tall an element can be (Firefox to about 17.9 million
  // pixels). Above this height, scrolling moves proportionally instead.
  const MAX_HEIGHT = 15_000_000;
  const SPARE_ROWS = 10;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Nodes for the ranges that Highlight.ranges() returns. Nothing in them
  // changes how the text wraps. `show` can change how pieces of text look.
  function nodes(text, ranges, marks, current, show = (piece) => piece) {
    return ranges.map((range) => {
      if (range.match === undefined) return document.createTextNode(show(text.slice(range.start, range.end)));
      const mark = element('span', range.match % 2 ? 'match match-alt' : 'match');
      mark.dataset.match = range.match;
      if (range.match === current) mark.classList.add('match-current');
      if (!range.newline && !show(text.slice(range.start, range.end))) mark.classList.add('match-empty');
      for (const part of range.parts) {
        const piece = show(text.slice(part.start, part.end));
        if (!part.groups.length) {
          mark.append(piece);
          continue;
        }
        const inner = element('span', 'group', piece);
        inner.classList.add(`tint-${Highlight.tint(marks, part.groups.at(-1))}`);
        if (part.groups.length > 1) inner.classList.add(`outer-tint-${Highlight.tint(marks, part.groups.at(-2))}`);
        inner.dataset.groups = part.groups.join(' ');
        // The group that the explanation points at.
        if (part.groups.includes(marks.pointed)) inner.classList.add('group-pointed');
        mark.append(inner);
      }
      if (range.newline) mark.append(element('span', 'match-newline'));
      return mark;
    });
  }

  function create(scroller) {
    const spacer = element('div', 'view-spacer');
    const rowsBox = element('div', 'view-rows');
    const probe = element('span', 'view-probe', '0'.repeat(100));
    spacer.append(rowsBox, probe);
    scroller.classList.add('text-view');
    scroller.replaceChildren(spacer);

    let text = '';
    let lines = [0];
    let rows = [0];
    let marks = null;
    let current = -1;
    let returnSign = '';
    let columns = 0;
    let rowHeight = 24;
    let height = 0;
    let frame = 0;

    // Cuts the text into rows that fit the width.
    function layout() {
      const box = probe.getBoundingClientRect();
      if (!box.width) return; // Hidden.
      rowHeight = box.height;
      const numbers = parseFloat(getComputedStyle(rowsBox).getPropertyValue('--number-width')) * box.width / 100;
      const wanted = Math.max(20, Math.floor((scroller.clientWidth - numbers) / (box.width / 100)) - 3);
      if (wanted !== columns) {
        columns = wanted;
        rows = Highlight.rowStarts(text, columns);
      }
      height = Math.min(MAX_HEIGHT, rows.length * rowHeight);
      spacer.style.height = `${height}px`;
      draw();
    }

    // The first row in sight. With a limited height the position is relative.
    function firstRow() {
      if (height === rows.length * rowHeight) return Math.floor(scroller.scrollTop / rowHeight);
      const scrollable = height - scroller.clientHeight;
      return Math.round((scroller.scrollTop / scrollable) * (rows.length - scroller.clientHeight / rowHeight));
    }

    function draw() {
      frame = 0;
      if (!columns) return;
      const top = firstRow();
      const first = Math.max(0, top - SPARE_ROWS);
      const last = Math.min(rows.length, top + Math.ceil(scroller.clientHeight / rowHeight) + SPARE_ROWS);
      const exact = height === rows.length * rowHeight;
      const y = exact ? first * rowHeight : scroller.scrollTop - (top - first) * rowHeight;
      rowsBox.style.transform = `translateY(${y}px)`;

      let line = Highlight.indexAt(lines, rows[first] ?? 0);
      const drawn = [];
      for (let row = first; row < last; row++) {
        const start = rows[row];
        while (lines[line + 1] <= start) line++;
        const next = rows[row + 1] ?? text.length + 1;
        const endsLine = next > text.length || text[next - 1] === '\n';
        const end = endsLine ? next - 1 : next;
        const node = element('div', 'view-row');
        node.append(element('span', 'line-number', lines[line] === start ? String(line + 1) : ''));
        const code = element('span', 'view-code');
        code.append(...nodes(text, Highlight.ranges(text, start, end, endsLine, marks), marks, current, showReturns));
        node.append(code);
        drawn.push(node);
      }
      rowsBox.replaceChildren(...drawn);
    }

    const showReturns = (piece) => piece.replaceAll('\r', returnSign);

    function schedule() {
      frame ||= requestAnimationFrame(draw);
    }

    function setMarks(newMarks, newCurrent = -1) {
      marks = newMarks;
      current = newCurrent;
      schedule();
    }

    function setText(newText, newMarks = null) {
      text = newText;
      lines = Highlight.lineStarts(text);
      // \r is shown only where it is not part of every line ending.
      returnSign = ['mixed', 'cr'].includes(Highlight.lineEndings(text)) ? '␍' : '';
      marks = newMarks;
      current = -1;
      columns = 0;
      layout();
    }

    // Scrolls to an offset unless it is already in sight.
    function reveal(offset) {
      const row = Highlight.indexAt(rows, offset);
      const visible = scroller.clientHeight / rowHeight;
      const top = firstRow();
      if (row >= top + 1 && row < top + visible - 2) return;
      const target = Math.max(0, row - visible / 2);
      const scale = height === rows.length * rowHeight ? rowHeight : (height - scroller.clientHeight) / (rows.length - visible);
      scroller.scrollTop = target * scale;
    }

    scroller.addEventListener('scroll', schedule, { passive: true });
    new ResizeObserver(layout).observe(scroller);
    return { setText, setMarks, reveal };
  }

  return { element, nodes, create };
})();
