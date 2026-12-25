'use strict';

// The test strings of a pattern. verdict() decides; create() is the list on the
// page, where tests are edited, moved and deleted.
const TestsPanel = (() => {
  // Whether a test passes, given the matches that RegexCore.match() found in it.
  // With `whole`, the first match must cover the whole text: it is the one that
  // is found, even when another way to match would be longer.
  function verdict({ text, match, whole }, { count, positions }) {
    const found = count > 0 && (!whole || (positions[0] === 0 && positions[1] === text.length));
    return found === match;
  }

  // "4/5" and "4 of 5 tests pass". `results` has true, false or null (not run)
  // for each test.
  function summary(results) {
    const total = results.length;
    if (!total) return { label: '', status: '' };
    const tests = total === 1 ? 'test' : 'tests';
    if (results.includes(null)) return { label: String(total), status: `${total} ${tests} not run` };
    const passed = results.filter(Boolean).length;
    return { label: `${passed}/${total}`, status: `${passed} of ${total} ${tests} ${total === 1 ? 'passes' : 'pass'}` };
  }

  const PATHS = {
    pass: 'M5 12.5l4.5 4.5L19 7.5',
    fail: 'M6 6l12 12M18 6L6 18',
    none: 'M6 12h12',
    up: 'M12 19V5M6 11l6-6 6 6',
    down: 'M12 5v14M6 13l6 6 6-6',
  };
  const WORDS = { pass: 'Pass', fail: 'Fail', none: 'Not run' };

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const attributes = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
    for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, value);
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', PATHS[name]);
    svg.append(path);
    return svg;
  }

  // onChange() is called after every change to the tests.
  function create(list, { onChange }) {
    const { element } = TextView;
    let rows = []; // { test, item, result, matches, … }
    let undoRow = null;

    const button = (className, text, onClick) => {
      const node = element('button', className, text);
      node.type = 'button';
      node.addEventListener('click', onClick);
      return node;
    };

    function drawText(row) {
      const { test, matches, view } = row;
      if (!test.text) {
        view.replaceChildren(element('span', 'value-empty', 'empty'));
        view.classList.toggle('test-found', Boolean(matches?.count));
        return;
      }
      const show = (piece) => piece.replaceAll('\r', '␍');
      const starts = Highlight.lineStarts(test.text);
      view.replaceChildren(
        ...starts.map((start, i) => {
          const end = i + 1 < starts.length ? starts[i + 1] - 1 : test.text.length;
          const line = element('div', 'test-line');
          line.append(...TextView.nodes(test.text, Highlight.ranges(test.text, start, end, true, matches), matches, -1, show));
          return line;
        }),
      );
    }

    function drawResult(row) {
      const name = row.result === null ? 'none' : row.result ? 'pass' : 'fail';
      row.status.className = `test-status test-${name}`;
      row.status.replaceChildren(icon(name), WORDS[name]);
    }

    function changed(row) {
      row.result = null;
      onChange();
    }

    function drawControls() {
      rows.forEach((row, i) => {
        row.item.setAttribute('aria-label', `Test ${i + 1}`);
        row.up.disabled = i === 0;
        row.down.disabled = i === rows.length - 1;
      });
    }

    function move(row, by) {
      const at = rows.indexOf(row);
      const other = rows[at + by];
      rows = rows.with(at, other).with(at + by, row);
      if (by < 0) other.item.before(row.item);
      else other.item.after(row.item);
      drawControls();
      // Moving an element takes the focus away from it.
      const moved = by < 0 ? row.up : row.down;
      (moved.disabled ? (by < 0 ? row.down : row.up) : moved).focus();
      onChange();
    }

    function remove(row) {
      const at = rows.indexOf(row);
      rows = rows.toSpliced(at, 1);
      undoRow?.remove();
      const undo = element('li', 'undo-row');
      const back = button('button small ghost', 'Undo', () => {
        // Other tests may have moved or gone since.
        const place = Math.min(at, rows.length);
        rows = rows.toSpliced(place, 0, row);
        undo.replaceWith(row.item);
        if (rows[place + 1]) rows[place + 1].item.before(row.item);
        else list.append(row.item);
        undoRow = null;
        drawControls();
        row.remove.focus();
        onChange();
      });
      undo.append(element('span', '', 'Test deleted'), back);
      row.item.replaceWith(undo);
      undoRow = undo;
      back.focus();
      drawControls();
      onChange();
    }

    // Replaces the text with a box to edit it. Enter or leaving the box keeps
    // the change, and so does Escape, which never clears anything.
    function edit(row) {
      if (row.box) return;
      const box = element('textarea', 'mono');
      row.box = box;
      box.rows = Math.min(8, Highlight.lineStarts(row.test.text).length);
      box.maxLength = Library.MAX_TEST;
      box.value = row.test.text;
      box.setAttribute('aria-label', 'Text of the test');
      for (const [name, value] of Object.entries({ spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off' })) box.setAttribute(name, value);
      const done = (byKey) => {
        if (row.box !== box) return;
        row.box = null;
        // The box turns \r\n into \n, which is only a change if something else is.
        const same = box.value === row.test.text.replace(/\r\n?/g, '\n');
        if (!same) row.test.text = box.value;
        row.matches = same ? row.matches : null;
        drawText(row);
        box.replaceWith(row.view);
        if (byKey) row.edit.focus();
        if (!same) changed(row);
      };
      box.addEventListener('blur', () => done(false));
      box.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey && !event.isComposing)) {
          event.preventDefault();
          event.stopPropagation();
          done(true);
        }
      });
      row.view.replaceWith(box);
      box.focus();
      box.select();
    }

    function createRow(test) {
      const row = { test, result: null, matches: null, box: null };
      row.item = element('li', 'test-row');
      row.status = element('span', 'test-status');
      row.view = element('div', 'test-text mono');
      row.view.addEventListener('dblclick', () => edit(row));

      const expect = element('select');
      expect.setAttribute('aria-label', 'What is expected');
      for (const [value, text] of [['match', 'should match'], ['no', 'should not match']]) {
        const option = element('option', '', text);
        option.value = value;
        expect.append(option);
      }
      expect.value = test.match ? 'match' : 'no';
      expect.addEventListener('change', () => {
        test.match = expect.value === 'match';
        changed(row);
      });

      const whole = element('label', 'check');
      const box = element('input');
      box.type = 'checkbox';
      box.checked = test.whole;
      box.addEventListener('change', () => {
        test.whole = box.checked;
        changed(row);
      });
      whole.title = 'The match must cover the whole string';
      whole.append(box, 'whole string');

      row.up = button('icon-button', undefined, () => move(row, -1));
      row.down = button('icon-button', undefined, () => move(row, 1));
      for (const [node, name, text] of [[row.up, 'up', 'Move up'], [row.down, 'down', 'Move down']]) {
        node.append(icon(name));
        node.setAttribute('aria-label', text);
        node.title = text;
      }
      row.edit = button('button small ghost', 'Edit', () => edit(row));
      row.remove = button('button small ghost', 'Delete', () => remove(row));
      const controls = element('div', 'test-controls');
      const buttons = element('span', 'test-buttons');
      buttons.append(row.up, row.down, row.edit, row.remove);
      controls.append(expect, whole, buttons);
      row.item.append(row.status, row.view, controls);
      drawText(row);
      drawResult(row);
      return row;
    }

    return {
      tests: () => rows.map(({ test }) => ({ ...test })),
      texts: () => rows.map(({ test }) => test.text),
      set(tests) {
        undoRow = null;
        rows = tests.map((test) => createRow({ ...test }));
        list.replaceChildren(...rows.map(({ item }) => item));
        drawControls();
      },
      // Returns what is wrong, or null when the test was added.
      add(text) {
        if (rows.length >= Library.MAX_TESTS) return `There can be at most ${Library.MAX_TESTS} tests.`;
        if (text.length > Library.MAX_TEST) return 'A test can have at most 10,000 characters.';
        const row = createRow({ text, match: true, whole: false });
        rows = [...rows, row];
        list.append(row.item);
        drawControls();
        onChange();
        return null;
      },
      // Shows the results: a RegexCore.match() result for each test, or null
      // when the tests were not run. Returns summary().
      show(results) {
        rows.forEach((row, i) => {
          row.matches = results?.[i] ?? null;
          row.result = row.matches && verdict(row.test, row.matches);
          if (!row.box) drawText(row);
          drawResult(row);
        });
        return summary(rows.map(({ result }) => result));
      },
    };
  }

  return { verdict, summary, icon, create };
})();
