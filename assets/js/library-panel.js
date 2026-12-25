'use strict';

// The panel with the saved patterns: saves the current work, and opens, renames,
// copies, deletes, exports and imports patterns.
const LibraryPanel = (() => {
  const FILE_NAME = 'regexlab-patterns.json';

  // nodes: { panel, close, state, save, saveAs, form, name, withText, textSize,
  // confirm, cancel, status, search, list, exportAll, importAll, file }.
  // - library: Library.create().
  // - getWork(): the work on the page, as { pattern, flags, replacement, tests, text }.
  // - onOpen(entry): a pattern was chosen. onChange(): what is open, or whether
  //   it has changes, or isBusy(), may be different now. onClose(): the panel was closed.
  function create(nodes, { library, getWork, onOpen, onChange, onClose }) {
    const { element } = TextView;
    let current = null; // The saved copy of the pattern that is open.
    let changed = false;
    let importing = false;
    let undoRow = null; // { node, before } after deleting.

    const say = (text) => (nodes.status.textContent = text);

    const button = (text, onClick) => {
      const node = element('button', 'button small ghost', text);
      node.type = 'button';
      node.addEventListener('click', onClick);
      return node;
    };

    // Compares the work with the saved copy.
    function refresh() {
      changed = Boolean(current) && !Library.isSame(current, getWork());
      if (!nodes.panel.hidden) drawState();
      onChange();
    }

    function drawState() {
      const empty = !getWork().pattern;
      nodes.state.replaceChildren();
      if (current) nodes.state.append(element('strong', '', current.name), changed ? ' · unsaved changes' : ' · saved');
      else nodes.state.append(empty ? 'Type a pattern to save it here.' : 'The current pattern is not saved.');
      nodes.save.hidden = !current;
      nodes.save.disabled = !changed || empty;
      nodes.saveAs.textContent = current ? 'Save as…' : 'Save…';
      nodes.saveAs.disabled = empty;
    }

    function setCurrent(id) {
      current = (id && library.get(id)) || null;
      refresh();
    }

    // The work as it is saved: with its text only when wanted and not too long.
    function workToSave(withText) {
      const { text, ...work } = getWork();
      return withText && text.length <= Library.MAX_TEXT ? { ...work, text } : work;
    }

    // Saves over the pattern that is open, or asks for a name. Returns whether
    // it was saved.
    function save() {
      if (!getWork().pattern) {
        open(true);
        return false;
      }
      if (!current) {
        open(true);
        openForm(true);
        return false;
      }
      const hadText = current.text !== undefined;
      const work = workToSave(hadText);
      const { entry, error } = library.save(current.id, work);
      if (error) {
        open(true);
        say(error);
        // Deleted in another window: it can be saved as a new one.
        if (!library.get(current.id)) setCurrent(null);
        draw();
        return false;
      }
      setCurrent(entry.id);
      say(`Saved “${entry.name}”${hadText && work.text === undefined ? ', without the test text, which is over 100 KB' : ''}.`);
      draw();
      return true;
    }

    function openForm(opened) {
      nodes.form.hidden = !opened;
      onChange();
      if (!opened) return;
      const { length } = getWork().text;
      const tooLong = length > Library.MAX_TEXT;
      nodes.name.value = '';
      nodes.withText.checked = length > 0 && !tooLong;
      nodes.withText.disabled = length === 0 || tooLong;
      nodes.textSize.textContent = tooLong ? 'The test text is over 100 KB, so it is not saved' : 'Also save the test text';
      nodes.name.focus();
    }

    function saveAs() {
      const wanted = nodes.name.value.trim();
      if (!wanted) {
        say('Give the pattern a name first.');
        nodes.name.focus();
        return;
      }
      const { entry, error } = library.add(wanted, workToSave(nodes.withText.checked));
      if (error) return say(error);
      openForm(false);
      nodes.search.value = '';
      setCurrent(entry.id);
      say(entry.name === wanted ? `Saved “${entry.name}”.` : `Saved as “${entry.name}”, since there already is a “${wanted}”.`);
      draw();
      nodes.save.disabled ? nodes.saveAs.focus() : nodes.save.focus();
    }

    // ===== The list =====

    function rename(entry, row) {
      const input = element('input');
      input.type = 'text';
      input.value = entry.name;
      input.maxLength = Library.MAX_NAME;
      input.setAttribute('aria-label', 'New name');
      input.autocomplete = 'off';
      let finished = false;
      const done = (byKey) => {
        if (finished) return;
        finished = true;
        const name = input.value.trim();
        if (name && name !== entry.name) {
          const result = library.rename(entry.id, name);
          say(result.error ?? `Renamed to “${result.entry.name}”.`);
          if (current?.id === entry.id) setCurrent(entry.id);
        }
        draw();
        if (byKey) focusRow(entry.id, 'rename');
      };
      input.addEventListener('blur', () => done(false));
      input.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        done(true);
      });
      row.firstElementChild.replaceWith(input);
      input.focus();
      input.select();
    }

    function focusRow(id, action) {
      nodes.list.querySelector(`[data-id="${CSS.escape(id)}"] [data-action="${action}"]`)?.focus();
    }

    function remove(entry) {
      const next = shown[shown.findIndex(({ id }) => id === entry.id) + 1]?.id ?? null;
      const result = library.remove(entry.id);
      if (result.error) {
        say(result.error);
        draw();
        return;
      }
      const wasOpen = current?.id === entry.id;
      if (wasOpen) setCurrent(null);
      const node = element('li', 'undo-row');
      const undo = button('Undo', () => {
        const back = library.restore(result);
        if (back.error) return say(back.error);
        undoRow = null;
        say('');
        if (wasOpen && !current) setCurrent(entry.id);
        draw();
        focusRow(entry.id, 'delete');
      });
      node.append(element('span', '', `“${entry.name}” deleted`), undo);
      undoRow = { node, before: next };
      say('');
      draw();
      undo.focus();
    }

    let shown = [];
    function draw() {
      if (nodes.panel.hidden) return;
      drawState();
      const entries = library.list();
      shown = Library.search(entries, nodes.search.value);
      const rows = shown.map((entry) => {
        const row = element('li', 'library-row');
        row.dataset.id = entry.id;
        const pick = element('button', 'library-pick');
        pick.type = 'button';
        pick.dataset.action = 'open';
        const literal = `/${entry.pattern.slice(0, 200)}/${entry.flags}`;
        const details = [new Date(entry.updated).toLocaleDateString('en', { dateStyle: 'medium' })];
        if (entry.tests.length) details.push(`${entry.tests.length} ${entry.tests.length === 1 ? 'test' : 'tests'}`);
        if (current?.id === entry.id) {
          pick.setAttribute('aria-current', 'true');
          details.unshift('Open now');
        }
        pick.append(element('span', 'library-name', entry.name), element('span', 'library-pattern mono', literal), element('span', 'library-details', details.join(' · ')));
        pick.addEventListener('click', () => {
          const fresh = library.get(entry.id);
          if (!fresh) return draw();
          onOpen(fresh);
        });
        const actions = element('div', 'library-actions');
        const act = (name, text, onClick) => {
          const node = button(text, onClick);
          node.dataset.action = name;
          node.setAttribute('aria-label', `${text} “${entry.name}”`);
          actions.append(node);
        };
        act('rename', 'Rename', () => rename(entry, row));
        act('duplicate', 'Duplicate', () => {
          const { entry: copy, error } = library.duplicate(entry.id);
          say(error ?? `Duplicated as “${copy.name}”.`);
          draw();
          if (copy) focusRow(copy.id, 'open');
        });
        act('delete', 'Delete', () => remove(entry));
        row.append(pick, actions);
        return row;
      });
      if (undoRow) {
        const at = rows.findIndex((row) => row.dataset.id === undoRow.before);
        rows.splice(at < 0 ? rows.length : at, 0, undoRow.node);
      }
      nodes.list.replaceChildren(...rows);
      if (!rows.length) nodes.list.append(element('li', 'note', entries.length ? 'Nothing found.' : 'No saved patterns yet.'));
      nodes.exportAll.disabled = !entries.length;
      if (library.damaged()) say('Some saved patterns could not be read. They are kept in this browser’s storage as regexlab.patterns-damaged once you save.');
    }

    // ===== Files =====

    function exportAll() {
      const url = URL.createObjectURL(new Blob([library.exportFile()], { type: 'application/json' }));
      const link = element('a');
      link.href = url;
      link.download = FILE_NAME;
      link.click();
      // The download has started once this event is over.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      const { length } = library.list();
      say(`Exported ${length} ${length === 1 ? 'pattern' : 'patterns'} to ${FILE_NAME}.`);
    }

    async function importAll(file) {
      if (file.size > Library.MAX_FILE) return say('The file is over the 5 MB limit.');
      let text;
      importing = true;
      onChange();
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      } catch {
        return say('This is not a file with exported patterns.');
      } finally {
        importing = false;
        onChange();
      }
      const { count, renamed, error } = library.importFile(text);
      if (error) return say(error);
      nodes.search.value = '';
      draw();
      say(`Imported ${count} ${count === 1 ? 'pattern' : 'patterns'}${renamed ? `, ${renamed} with a new name because the old one was taken` : ''}.`);
    }

    // ===== The panel =====

    function open(opened) {
      if (nodes.panel.hidden === !opened) return;
      nodes.panel.hidden = !opened;
      if (opened) {
        nodes.search.value = '';
        undoRow = null;
        say('');
        openForm(false);
        refresh(); // The last change may not have been compared yet.
        draw();
        nodes.list.scrollTop = 0;
        nodes.search.focus();
      } else {
        onClose();
      }
    }

    nodes.save.addEventListener('click', save);
    nodes.saveAs.addEventListener('click', () => openForm(true));
    nodes.confirm.addEventListener('click', saveAs);
    nodes.cancel.addEventListener('click', () => {
      openForm(false);
      nodes.saveAs.focus();
    });
    nodes.name.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      // Otherwise the key also presses the button that gets the focus.
      event.preventDefault();
      saveAs();
    });
    nodes.search.addEventListener('input', draw);
    nodes.exportAll.addEventListener('click', exportAll);
    nodes.importAll.addEventListener('click', () => nodes.file.click());
    nodes.file.addEventListener('change', () => {
      if (nodes.file.files[0]) importAll(nodes.file.files[0]);
      nodes.file.value = '';
    });
    nodes.close.addEventListener('click', () => open(false));
    nodes.panel.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault(); // Some browsers clear a search box.
      event.stopPropagation();
      open(false);
    });
    // Another window changed the patterns.
    window.addEventListener('storage', (event) => {
      if (event.key !== Library.KEY && event.key !== null) return;
      setCurrent(current?.id);
      draw();
    });

    return { open, isOpen: () => !nodes.panel.hidden, save, refresh, setCurrent, currentId: () => current?.id ?? null, isChanged: () => changed, isBusy: () => importing || (!nodes.panel.hidden && !nodes.form.hidden) };
  }

  return { create };
})();
