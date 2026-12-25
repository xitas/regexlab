'use strict';

// Connects the page's controls to the modules behind them.
const App = (() => {
  const RUN_DELAY_MS = 80;
  const SAVE_DELAY_MS = 300;
  const BUSY_DELAY_MS = 300;
  const COPIED_MS = 1500;
  // Longer test texts are not remembered.
  const MAX_SAVED_TEXT = 100_000;
  const TABS = ['text', 'matches', 'replace', 'split', 'explain'];
  // Smallest, usual and largest width of the side columns, in pixels.
  const COLUMNS = { left: { min: 180, usual: 304, max: 480 }, right: { min: 240, usual: 320, max: 640 } };
  const MIN_MIDDLE = 320;
  const EXAMPLE = {
    pattern: String.raw`(?<date>\d{4}-\d{2}-\d{2}) (?<level>ERROR|WARN)\s+(.+)`,
    flags: 'gm',
    text: [
      '2026-12-24 ERROR Payment service timed out',
      '2026-12-24 INFO User 4821 signed in',
      '2026-12-24 WARN Disk usage at 91%',
      '2026-12-25 DEBUG Cache warmed in 812 ms',
      '2026-12-25 ERROR Retry limit reached for job 77',
      '12/25/2026 ERROR Old date format is not matched',
    ].join('\n'),
  };

  const $ = (id) => document.getElementById(id);
  const all = (selector) => [...document.querySelectorAll(selector)];
  const count = (number, one, many = `${one}s`) => `${number.toLocaleString('en')} ${number === 1 ? one : many}`;

  const flags = new Set();
  let tab = 'text';
  // How the test text ends its lines: 'lf' or 'crlf'. The text box always has
  // \n; a text with other endings is read-only and used exactly as it is.
  let endings = 'lf';
  // The result on screen: { match, replace, split, text, lines, source, endings,
  // marks }. `text` is what the engine got, `source` what the editor had, and
  // `marks` the matches at their positions in `source`.
  let shown = null;
  let current = -1;
  let revealLater = false; // The current match changed while the text was hidden.

  // ===== Theme =====

  function showTheme() {
    for (const button of all('[data-theme-choice]')) {
      button.setAttribute('aria-pressed', String(button.dataset.themeChoice === Theme.current()));
    }
  }

  // ===== Views =====

  const editor = Editor.create(
    { scroller: $('editor'), numbers: $('line-numbers'), layer: $('layer'), box: $('text'), view: $('large-view') },
    () => {
      showTextState();
      schedule();
    },
  );
  const preview = TextView.create($('replace-preview'));
  const panel = MatchesPanel.create($('match-list'), {
    onPick(index, byPointer) {
      go(index, byPointer && !phone.matches);
      if (byPointer && !phone.matches && tab !== 'text') setTab('text');
    },
    onShow(index) {
      go(index, false);
      setTab('text');
    },
  });
  const parts = VirtualList.create($('split-list'), (item, index) => {
    const { split, match } = shown;
    const group = index % (split.groupCount + 1);
    const row = TextView.element('div', group ? 'part part-group' : 'part');
    const piece = (index - group) / (split.groupCount + 1);
    const name = TextView.element('span', 'part-name', group ? `group ${MatchesPanel.groupName(match, group)}` : String(piece + 1));
    if (group) name.classList.add('group-name', `tint-${Highlight.tint(match, group)}`);
    const value = TextView.element('span', 'value');
    MatchesPanel.showValue(value, split.parts[index]?.replaceAll('\n', '↵'));
    row.append(name, value);
    item.append(row);
  });

  const phone = window.matchMedia('(max-width: 40rem)'); // As in style.css.

  // ===== Pattern bar =====

  const flagText = () => [...'dgimsuvy'].filter((flag) => flags.has(flag)).join('');

  // What is known about the pattern: { source, flags, parsed, error, items,
  // slow }. The browser decides whether there is an error; see RegexParse.
  let analysis = null;

  function analyze() {
    const source = $('pattern').value;
    const flagsNow = flagText();
    if (analysis?.source === source && analysis.flags === flagsNow) return;
    const { parsed, error } = RegexParse.check(source, flagsNow, RegexCore.compile(source, flagsNow));
    const tree = parsed?.tree;
    analysis = {
      source,
      flags: flagsNow,
      parsed,
      error,
      items: tree ? RegexExplain.pattern(tree) : [],
      slow: tree ? RegexSlow.find(source, flagsNow, tree) : [],
    };
    if (pointed) {
      pointed = null;
      drawMarks();
    }
    explanation.set(analysis.items);
    const empty = $('explain-empty');
    empty.hidden = analysis.items.length > 0;
    if (!source) empty.textContent = 'Type a pattern to see it in plain words.';
    else empty.textContent = error ? 'The explanation returns when the pattern is valid.' : 'This pattern is too long or too deeply nested to explain.';
    $('explain-hint').hidden = !analysis.items.length;
    showSlowNote();
  }

  function showSlowNote() {
    const { slow } = analysis;
    $('slow-note').hidden = !slow.length || !$('slow-banner').hidden;
    $('slow-note-text').textContent = `${slow.length > 1 ? 'The underlined parts' : 'This part'} may be slow on some texts`;
    if (slow.length !== 1) return;
    const part = analysis.source.slice(slow[0].start, slow[0].end);
    $('slow-note-text').append(': ', TextView.element('code', '', part.length > 40 ? `${part.slice(0, 40)}…` : part));
  }

  const tintOf = (group) => Highlight.tint(analysis.parsed ?? {}, group);

  // The item that the pointer, or else the caret, is at. Shown in the pattern,
  // in the explanation and, for a group, in the text.
  let pointed = null;
  let fromPattern = false;

  function point(item, inPattern) {
    pointed = item;
    fromPattern = inPattern;
    drawPattern();
    drawMarks();
  }

  // What is before the caret, as with brackets, or else after it.
  function caretItem() {
    const caret = field.caret();
    if (caret === null) return null;
    return RegexExplain.itemAt(analysis.items, caret - 1) ?? RegexExplain.itemAt(analysis.items, caret);
  }

  function drawPattern() {
    const { parsed, error, items, slow } = analysis;
    const ranges = slow.map(({ start, end }) => ({ start, end, className: 'p-slow' }));
    if (error && error.start !== undefined) ranges.push({ ...error, className: 'p-error' });
    if (pointed) ranges.push({ ...pointed, className: 'p-pointed' });
    // The bracket before the caret, or else after it, and its partner.
    const caret = field.caret();
    if (caret !== null && parsed) {
      const at = (position) => ({ open, close }) =>
        (open.start <= position && position < open.end) || (close.start <= position && position < close.end);
      const pair = parsed.brackets.find(at(caret - 1)) ?? parsed.brackets.find(at(caret));
      if (pair) for (const side of [pair.open, pair.close]) ranges.push({ ...side, className: 'p-pair' });
    }
    field.draw({ tokens: parsed?.tokens, ranges, tintOf, itemAt: (position) => RegexExplain.itemAt(items, position) });
    explanation.setActive(pointed ?? caretItem(), !pointed || fromPattern);
  }

  function showPattern() {
    analyze();
    drawPattern();
    $('flags-text').textContent = `/${flagText()}`;
    for (const button of all('[data-flag]')) button.setAttribute('aria-pressed', String(flags.has(button.dataset.flag)));
    // The button for the rest of the flags shows when one of them is on.
    const more = all('#flag-sheet [aria-pressed="true"]').map((button) => button.dataset.flag);
    $('more-flags').classList.toggle('flag-on', more.length > 0);
    $('more-flags').setAttribute('aria-label', more.length ? `More flags, on: ${more.join(', ')}` : 'More flags');
    $('copy-pattern').disabled = $('menu-copy-pattern').disabled = !$('pattern').value;
    showEndingsTip();
  }

  function toggleFlag(flag) {
    if (!flags.delete(flag)) {
      flags.add(flag);
      if (flag === 'u') flags.delete('v');
      if (flag === 'v') flags.delete('u');
    }
    showPattern();
    schedule(0);
  }

  const explanation = ExplainPanel.create($('explain-tree'), { onHover: (item) => point(item, false), tintOf });
  const field = PatternField.create(
    { scroller: $('pattern-scroll'), layer: $('pattern-layer'), input: $('pattern') },
    {
      onEdit() {
        showPattern();
        schedule();
      },
      onCaret() {
        // An edit moves the caret before it is known as an edit.
        if (analysis?.source === $('pattern').value) drawPattern();
      },
      onHover: (item) => point(item, true),
    },
  );

  // ===== Matching =====

  let runTimer;
  function schedule(delay = RUN_DELAY_MS) {
    clearTimeout(runTimer);
    runTimer = setTimeout(run, delay);
    scheduleSave();
  }

  const lineBreak = () => (endings === 'crlf' && !editor.isExact() ? '\r\n' : '\n');
  const withEndings = (text) => (lineBreak() === '\n' ? text : text.replaceAll('\n', '\r\n'));
  const isCurrent = (result) => result?.source === editor.text() && result.endings === endings;

  async function run(limit) {
    clearTimeout(runTimer);
    const from = { source: editor.text(), endings };
    const request = { pattern: $('pattern').value, flags: flagText(), text: withEndings(from.source) };
    if (tab === 'replace') request.replacement = withEndings($('replacement').value);
    if (tab === 'split') request.split = {};
    if (!request.pattern) {
      RegexRunner.cancel();
      showNothing();
      return;
    }
    const busy = setTimeout(() => showStatus('Matching…'), BUSY_DELAY_MS);
    const result = await RegexRunner.run(request, limit);
    clearTimeout(busy);
    // After an edit, the next run is already on its way.
    if (result.cancelled || !isCurrent(from)) return;
    showProblem(result);
    if (result.match) showResult({ ...result, ...from, text: request.text });
  }

  function showNothing() {
    showProblem({});
    shown = null;
    current = -1;
    editor.setMarks(null);
    showStatus('Type a pattern to see its matches');
    showMatches();
    showReplace();
    showSplit();
  }

  function showStatus(main, groups = '', time = '') {
    $('match-count').textContent = main;
    $('group-count').textContent = groups;
    $('run-time').textContent = time;
  }

  // Shows an error or a timeout. The last matches stay, dimmed.
  function showProblem({ error, timedOut, limit, message }) {
    const failed = Boolean(error || timedOut);
    $('app').classList.toggle('outdated', failed);
    $('pattern').toggleAttribute('aria-invalid', Boolean(error));
    $('pattern-error').hidden = !error;
    // The parser says where a mistake is; other errors are the engine's.
    $('pattern-error-text').textContent = (analysis.error ?? error)?.message ?? '';
    if (timedOut) {
      $('slow-title').textContent = `Stopped after ${limit} ${limit === 1 ? 'second' : 'seconds'}`;
      $('slow-message').textContent = message;
      $('allow-longer').hidden = limit >= RegexRunner.MAX_LIMIT;
      showSuggestion();
    }
    $('slow-banner').hidden = !timedOut;
    showSlowNote();
    if (failed) showStatus(error ? 'No result' : 'Stopped');
  }

  function showSuggestion() {
    const { pattern, tip } = RegexSlow.suggest(analysis.source, analysis.flags);
    const line = $('slow-suggestion');
    line.hidden = false;
    if (tip) line.textContent = tip;
    else line.replaceChildren('Try ', TextView.element('code', '', pattern), ' instead — it matches the same text.');
    $('use-suggestion').hidden = pattern === undefined;
  }

  // Draws the matches in the text, with the group that is pointed at.
  function drawMarks() {
    if (shown && isCurrent(shown)) editor.setMarks({ ...shown.marks, pointed: pointed?.group }, current);
  }

  function showResult(result) {
    const { match, text } = result;
    const marks = lineBreak() === '\n' ? match : Highlight.withoutReturns(match, text);
    const previous = shown && current >= 0 ? shown.marks.positions[current * shown.marks.stride] : 0;
    shown = { ...result, marks, lines: Highlight.lineStarts(text) };
    // Stays near the match that was current.
    current = match.count ? Math.min(Highlight.firstMatchFrom(marks, previous), match.count - 1) : -1;
    drawMarks();

    const named = match.groupLabels.filter(Boolean).length;
    const numbered = match.groupCount - named;
    const groups = [named && count(named, 'named group'), numbered && (named ? `${numbered} numbered` : count(numbered, 'group'))];
    const time = match.time < 0.1 ? 'under 0.1 ms' : `${match.time < 10 ? match.time.toFixed(1) : Math.round(match.time)} ms`;
    showStatus(
      match.capped ? `${match.count.toLocaleString('en')}+ matches` : count(match.count, 'match', 'matches'),
      groups.filter(Boolean).join(' · ') || 'no groups',
      `${time} · ${result.unprotected ? 'on this page, unprotected' : 'in background'}`,
    );
    $('run-time').title = result.unprotected ? result.message : '';
    showMatches();
    showReplace();
    showSplit();
  }

  // ===== Matches =====

  function showMatches() {
    const match = shown?.match ?? null;
    panel.set(match, shown?.text ?? '', shown?.lines ?? [0], current);
    $('match-note').textContent = match?.note ?? '';
    $('match-note').hidden = !match?.note;
    $('match-empty').hidden = Boolean(match?.count);
    $('match-empty').textContent = match ? 'No matches in this text.' : 'Matches will appear here.';
    $('copy-matches').disabled = $('copy-json').disabled = !match?.count;
    showPosition();
  }

  function showPosition() {
    const total = shown?.match.count ?? 0;
    $('position').textContent = total ? `${(current + 1).toLocaleString('en')} of ${total.toLocaleString('en')}` : '0 of 0';
    $('previous').disabled = $('next').disabled = total === 0;
  }

  // Makes a match current and scrolls to it.
  function go(index, select) {
    current = index;
    panel.select(current);
    showPosition();
    // After an edit these positions no longer fit the text.
    if (!isCurrent(shown)) return;
    drawMarks();
    revealLater = !revealCurrent(select);
  }

  function revealCurrent(select) {
    if ($('text-panel').hidden || !$('text-panel').offsetParent) return false;
    const { stride, positions } = shown.marks;
    editor.reveal(positions[current * stride], positions[current * stride + 1], select);
    return true;
  }

  function step(by) {
    if (!shown?.match.count) return;
    go((current + by + shown.match.count) % shown.match.count, false);
  }

  // ===== Replace and Split =====

  function showReplace() {
    const replace = tab === 'replace' ? shown?.replace : undefined;
    $('copy-replaced').disabled = replace?.text === undefined;
    $('replace-status').textContent =
      replace?.error?.message ??
      (replace
        ? count(replace.count, 'replacement') + (replace.capped ? ', the first 10,000 marked' : '')
        : 'The result will appear here.');
    if (replace?.text === undefined) preview.setText('');
    else preview.setText(replace.text, Highlight.replacementMarks(replace));
  }

  function showSplit() {
    const split = tab === 'split' ? shown?.split : undefined;
    $('copy-split').disabled = !split?.parts;
    $('split-status').textContent =
      split?.error?.message ??
      (split ? (split.capped ? 'The first 10,000 parts' : count(split.parts.length, 'part')) : 'The parts will appear here.');
    parts.set(split?.parts?.length ?? 0);
  }

  // ===== Tabs =====

  // On a phone every tab is a screen of its own. On wider screens Matches and
  // Explain have their own columns, so there they mean the text.
  function setTab(next) {
    tab = next;
    $('app').dataset.tab = tab;
    const middle = tab === 'replace' || tab === 'split' ? tab : 'text';
    for (const button of all('[role="tab"]')) {
      const selected = button.dataset.tab === middle;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
      $(button.getAttribute('aria-controls')).hidden = !selected;
    }
    const onPhone = tab === 'split' ? 'replace' : tab;
    for (const button of all('.phone-tabs button')) {
      if (button.dataset.tab === onPhone) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    if (middle !== 'text') schedule(0);
    else if (revealLater && shown) revealLater = !revealCurrent(false);
    scheduleSave();
  }

  // ===== The test text =====

  // Shows a text with any line endings. Only LF or only CRLF can be edited; the
  // switch is then set to match.
  function setText(text, options) {
    const found = Highlight.lineEndings(text);
    const keepExact = found === 'mixed' || found === 'cr';
    endings = found === 'crlf' ? 'crlf' : 'lf';
    editor.setText(keepExact ? text : text.replaceAll('\r\n', '\n'), { ...options, keepExact });
    showTextState();
    showEndings();
  }

  function showEndings() {
    const exact = editor.isExact();
    for (const input of all('[name="endings"]')) input.checked = input.value === endings;
    $('endings').hidden = exact;
    $('other-endings').hidden = !exact;
    if (exact) $('other-endings').textContent = Highlight.lineEndings(editor.text()) === 'cr' ? 'CR line endings' : 'Mixed line endings';
    showEndingsTip();
  }

  // Whether the pattern ends in a $ that is not escaped.
  const endsInDollar = () => /(?:^|[^\\])(?:\\\\)*\$$/.test($('pattern').value);

  function showEndingsTip() {
    $('crlf-on').hidden = lineBreak() === '\n';
    $('endings-tip').hidden = lineBreak() === '\n' || !flags.has('m') || !endsInDollar();
  }

  function showTextState() {
    const text = editor.text();
    $('line-count').textContent = count(editor.lineCount(), 'line');
    $('drop-hint').hidden = text !== '';
    $('large-bar').hidden = !editor.isReadOnly();
    $('large-size').textContent = editor.isExact()
      ? 'Read-only, to keep the line endings · editing changes them all to LF'
      : `${TextFiles.formatSize(text.length)} · read-only, so the page stays fast`;
    $('save-note').hidden = text.length <= MAX_SAVED_TEXT;
  }

  async function openFile(file) {
    const note = $('file-note');
    const refuse = (reason) => {
      note.textContent = `“${file.name}” ${reason}.`;
      note.hidden = false;
    };
    const tooLong = 'is over the 5 MB limit';
    // One character takes at most four bytes.
    if (file.size > 4 * RegexCore.MAX_TEXT) return refuse(tooLong);
    let bytes;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      return refuse('could not be read');
    }
    const decoded = TextFiles.decode(bytes);
    if (!decoded.ok) return refuse(decoded.message);
    if (decoded.text.length > RegexCore.MAX_TEXT) return refuse(tooLong);
    note.textContent = [`${file.name} · ${decoded.encoding}`, decoded.note].filter(Boolean).join(' · ');
    note.hidden = false;
    setText(decoded.text);
    setTab('text');
    schedule(0);
  }

  // Dropping a file anywhere else must not make the browser leave the page.
  function allowDrops() {
    const pane = $('text-panel');
    const hasFile = (event) => event.dataTransfer?.types.includes('Files');
    document.addEventListener('dragover', (event) => {
      if (!hasFile(event)) return;
      event.preventDefault();
      const inside = pane.contains(event.target);
      event.dataTransfer.dropEffect = inside ? 'copy' : 'none';
      pane.classList.toggle('drop-target', inside);
    });
    document.addEventListener('dragleave', (event) => {
      if (!event.relatedTarget) pane.classList.remove('drop-target');
    });
    document.addEventListener('drop', (event) => {
      if (!hasFile(event)) return;
      event.preventDefault();
      pane.classList.remove('drop-target');
      if (pane.contains(event.target) && event.dataTransfer.files[0]) openFile(event.dataTransfer.files[0]);
    });
  }

  // ===== Names of groups under the pointer =====

  function markAt(event) {
    const marks = document.elementsFromPoint(event.clientX, event.clientY);
    return {
      match: marks.find((node) => node.dataset.match)?.dataset.match,
      groups: marks.find((node) => node.dataset.groups)?.dataset.groups,
    };
  }

  function showTooltip(event) {
    const tooltip = $('tooltip');
    const { match, groups } = markAt(event);
    tooltip.hidden = match === undefined || !shown;
    if (tooltip.hidden) return;
    const names = (groups?.split(' ') ?? []).map(Number).map((group) => {
      const label = shown.match.groupLabels[group - 1];
      return label ? `group ${group} “${label}”` : `group ${group}`;
    });
    tooltip.textContent = [`Match ${Number(match) + 1}`, ...names].join(' · ');
    const left = Math.min(event.clientX + 12, window.innerWidth - tooltip.offsetWidth - 8);
    const below = event.clientY + 20;
    const fits = below + tooltip.offsetHeight < window.innerHeight;
    tooltip.style.left = `${Math.max(8, left)}px`;
    tooltip.style.top = `${fits ? below : event.clientY - tooltip.offsetHeight - 12}px`;
  }

  // ===== Copying =====

  async function copy(button, text) {
    const said = text === null ? 'Too much to copy' : (await writeClipboard(text)) ? 'Copied' : 'Copying failed';
    $('announce').textContent = said;
    button.dataset.label ??= button.textContent;
    button.textContent = said;
    clearTimeout(Number(button.dataset.timer));
    button.dataset.timer = setTimeout(() => {
      button.textContent = button.dataset.label;
      $('announce').textContent = '';
    }, COPIED_MS);
  }

  async function writeClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Not available on this page or in this browser; the old way may work.
    }
    const focused = document.activeElement;
    const box = TextView.element('textarea', 'sr-only');
    box.value = text;
    document.body.append(box);
    box.select();
    const copied = document.execCommand('copy');
    box.remove();
    focused?.focus();
    return copied;
  }

  // The pattern as it is written in JavaScript code.
  function patternLiteral() {
    const { regex } = RegexCore.compile($('pattern').value, flagText());
    return regex ? String(regex) : `/${$('pattern').value}/${flagText()}`;
  }

  // ===== Columns =====

  const widths = { left: COLUMNS.left.usual, right: COLUMNS.right.usual };

  function setWidth(side, width) {
    const { min, max } = COLUMNS[side];
    const other = side === 'left' ? widths.right : widths.left;
    const room = $('workbench').clientWidth - other - MIN_MIDDLE;
    widths[side] = Math.round(Math.max(min, Math.min(max, room, width)));
    $('workbench').style.setProperty(`--${side}-width`, `${widths[side]}px`);
    const handle = $(`resize-${side}`);
    handle.setAttribute('aria-valuemin', min);
    handle.setAttribute('aria-valuemax', max);
    handle.setAttribute('aria-valuenow', widths[side]);
  }

  function makeResizable(side) {
    const handle = $(`resize-${side}`);
    const outwards = side === 'left' ? 1 : -1;
    handle.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      const startX = event.clientX;
      const startWidth = widths[side];
      const move = (moved) => setWidth(side, startWidth + outwards * (moved.clientX - startX));
      handle.addEventListener('pointermove', move);
      handle.addEventListener(
        'lostpointercapture',
        () => {
          handle.removeEventListener('pointermove', move);
          scheduleSave();
        },
        { once: true },
      );
    });
    handle.addEventListener('keydown', (event) => {
      const { min, max } = COLUMNS[side];
      const width = {
        ArrowLeft: widths[side] - outwards * 16,
        ArrowRight: widths[side] + outwards * 16,
        Home: min,
        End: max,
      }[event.key];
      if (width === undefined) return;
      event.preventDefault();
      setWidth(side, width);
      scheduleSave();
    });
  }

  // ===== Cheat sheet =====

  const cheatSheet = CheatSheet.create(
    { panel: $('cheat-panel'), input: $('cheat-search'), list: $('cheat-list'), close: $('cheat-close') },
    {
      onPick: insertEntry,
      onClose() {
        $('cheat-sheet').setAttribute('aria-expanded', 'false');
        $(phone.matches ? 'more' : 'cheat-sheet').focus();
      },
    },
  );

  function openCheatSheet() {
    openMenu(false);
    cheatSheet.open(!cheatSheet.isOpen());
    $('cheat-sheet').setAttribute('aria-expanded', String(cheatSheet.isOpen()));
  }

  // Puts an entry where it belongs: a flag is turned on, a $ code goes to the
  // replacement, and anything else to the caret in the pattern.
  function insertEntry({ kind, token, insert }) {
    if (phone.matches) cheatSheet.open(false);
    if (kind === 'flag') {
      if (!flags.has(token)) toggleFlag(token);
    } else if (kind === 'replacement') {
      setTab('replace');
      const box = $('replacement');
      box.setRangeText(token, box.selectionStart, box.selectionEnd, 'end');
      box.focus();
      schedule();
    } else {
      field.insert($('pattern').selectionStart, $('pattern').selectionEnd, ...insert);
    }
  }

  // ===== Menu =====

  // On phones the header has only the ⋯ menu, which also holds the theme switch
  // and the line endings.
  function arrange() {
    openMenu(false);
    openFlagSheet(false);
    $(phone.matches ? 'header-actions' : 'pattern-row').append($('more-holder'));
    $(phone.matches ? 'menu-theme' : 'header-actions').append($('theme-switch'));
    $(phone.matches ? 'menu-endings' : 'status-end').prepend($('endings'));
  }

  function openFlagSheet(open) {
    $('flag-sheet').classList.toggle('open', open);
    $('more-flags').setAttribute('aria-expanded', String(open));
  }

  function openMenu(open) {
    $('more-menu').hidden = !open;
    $('more').setAttribute('aria-expanded', String(open));
    $('clear-confirm').hidden = true;
  }

  function clearAll() {
    for (const key of ['pattern', 'flags', 'text', 'endings', 'replacement', 'tab', 'columns']) Settings.remove(key);
    load();
    // load() asked for a save; there is nothing to remember yet.
    clearTimeout(saveTimer);
    $('pattern').focus();
  }

  // ===== Remembering =====

  let saveTimer;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_DELAY_MS);
  }

  function save() {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    Settings.set('pattern', $('pattern').value);
    Settings.set('flags', flagText());
    Settings.set('replacement', $('replacement').value);
    Settings.set('tab', tab);
    Settings.set('columns', widths);
    const text = editor.text();
    // The line endings belong to the text, so they are kept or dropped with it.
    if (text.length <= MAX_SAVED_TEXT) {
      Settings.set('text', text);
      Settings.set('endings', endings);
    } else {
      Settings.remove('text');
      Settings.remove('endings');
    }
  }

  function load() {
    const string = (key, fallback = '') => {
      const value = Settings.get(key, fallback);
      return typeof value === 'string' ? value : fallback;
    };
    $('pattern').value = string('pattern');
    $('replacement').value = string('replacement');
    const saved = string('flags', 'g');
    flags.clear();
    for (const flag of RegexCore.checkFlags(saved) ? 'g' : saved) flags.add(flag);
    const columns = Settings.get('columns');
    for (const side of ['left', 'right']) {
      setWidth(side, Number.isFinite(columns?.[side]) ? columns[side] : COLUMNS[side].usual);
    }
    $('file-note').hidden = true;
    shown = null;
    current = -1;
    setText(string('text'));
    if (string('endings') === 'crlf' && !editor.isExact()) {
      endings = 'crlf';
      showEndings();
    }
    showPattern();
    const savedTab = string('tab');
    setTab(TABS.includes(savedTab) ? savedTab : 'text');
    run();
  }

  // ===== Start =====

  function connect() {
    for (const button of all('[data-theme-choice]')) {
      button.addEventListener('click', () => {
        Theme.choose(button.dataset.themeChoice);
        showTheme();
      });
    }

    // The whole field looks like one text box.
    $('pattern-field').addEventListener('pointerdown', (event) => {
      if (event.target === $('pattern')) return;
      event.preventDefault();
      $('pattern').focus();
    });
    for (const button of all('[data-flag]')) button.addEventListener('click', () => toggleFlag(button.dataset.flag));
    for (const id of ['copy-pattern', 'menu-copy-pattern']) {
      $(id).addEventListener('click', (event) => copy(event.currentTarget, patternLiteral()));
    }
    $('more-flags').addEventListener('click', () => openFlagSheet(!$('flag-sheet').classList.contains('open')));
    $('use-suggestion').addEventListener('click', () => {
      const { pattern } = RegexSlow.suggest(analysis.source, analysis.flags);
      field.insert(0, $('pattern').value.length, pattern);
    });
    $('allow-longer').addEventListener('click', () => {
      $('slow-banner').hidden = true;
      $('pattern').focus();
      run(RegexRunner.MAX_LIMIT);
    });

    for (const button of all('button[data-tab]')) button.addEventListener('click', () => setTab(button.dataset.tab));
    $('tabs').addEventListener('keydown', (event) => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!by) return;
      const tabs = all('[role="tab"]');
      const next = tabs[(tabs.indexOf(document.activeElement) + by + tabs.length) % tabs.length];
      setTab(next.dataset.tab);
      next.focus();
    });
    $('explain-toggle').addEventListener('click', () => {
      const open = $('app').classList.toggle('explain-open');
      $('explain-toggle').setAttribute('aria-expanded', String(open));
    });

    for (const id of ['cheat-sheet', 'menu-cheat-sheet']) $(id).addEventListener('click', openCheatSheet);

    $('open-file').addEventListener('click', () => $('file').click());
    $('file').addEventListener('change', () => {
      if ($('file').files[0]) openFile($('file').files[0]);
      $('file').value = '';
    });
    $('edit-large').addEventListener('click', () => {
      const before = endings;
      const exact = editor.isExact();
      setText(editor.text().replace(/\r\n?/g, '\n'), { editable: true });
      endings = before;
      showEndings();
      if (exact) schedule(0);
      else drawMarks();
      $('text').focus();
    });
    $('example').addEventListener('click', () => {
      $('pattern').value = EXAMPLE.pattern;
      flags.clear();
      for (const flag of EXAMPLE.flags) flags.add(flag);
      showPattern();
      setText(EXAMPLE.text);
      schedule(0);
    });
    for (const input of all('[name="endings"]')) {
      input.addEventListener('change', () => {
        endings = input.value;
        showEndingsTip();
        schedule(0);
      });
    }
    allowDrops();

    const pane = $('text-panel');
    pane.addEventListener('pointermove', showTooltip);
    for (const type of ['pointerleave', 'wheel', 'keydown']) {
      pane.addEventListener(type, () => ($('tooltip').hidden = true), { passive: true });
    }
    pane.addEventListener('click', (event) => {
      const { match } = markAt(event);
      if (match === undefined || !isCurrent(shown)) return;
      current = Number(match);
      drawMarks();
      panel.select(current);
      showPosition();
    });

    $('previous').addEventListener('click', () => step(-1));
    $('next').addEventListener('click', () => step(1));
    $('copy-matches').addEventListener('click', (event) =>
      copy(event.currentTarget, MatchesPanel.toText(shown.match, shown.text, lineBreak())),
    );
    $('copy-json').addEventListener('click', (event) =>
      copy(event.currentTarget, MatchesPanel.toJson(shown.match, shown.text)),
    );
    $('replacement').addEventListener('input', () => schedule());
    $('copy-replaced').addEventListener('click', (event) => copy(event.currentTarget, shown.replace.text));
    $('copy-split').addEventListener('click', (event) =>
      copy(event.currentTarget, JSON.stringify(shown.split.parts.map((part) => part ?? null), null, 2)),
    );

    makeResizable('left');
    makeResizable('right');

    $('more').addEventListener('click', () => openMenu($('more-menu').hidden));
    $('time-limit').value = String(RegexRunner.timeLimit());
    $('time-limit').addEventListener('change', () => {
      RegexRunner.setTimeLimit(Number($('time-limit').value));
      schedule(0);
    });
    $('clear').addEventListener('click', () => {
      $('clear-confirm').hidden = false;
      $('clear-no').focus();
    });
    $('clear-no').addEventListener('click', () => {
      $('clear-confirm').hidden = true;
      $('clear').focus();
    });
    $('clear-yes').addEventListener('click', () => {
      openMenu(false);
      clearAll();
    });
    document.addEventListener('pointerdown', (event) => {
      if (!event.target.closest('.more')) openMenu(false);
      if (!event.target.closest('#flag-sheet, #more-flags')) openFlagSheet(false);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !$('more-menu').hidden) {
        openMenu(false);
        $('more').focus();
      }
      if (event.key === 'Escape' && $('flag-sheet').classList.contains('open')) {
        openFlagSheet(false);
        $('more-flags').focus();
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        event.preventDefault();
        step(event.key === 'ArrowUp' ? -1 : 1);
      }
    });
    window.addEventListener('resize', () => {
      setWidth('left', widths.left);
      setWidth('right', widths.right);
    });
    window.addEventListener('pagehide', () => saveTimer && save());
  }

  phone.addEventListener('change', arrange);
  arrange();
  showTheme();
  connect();
  load();
  return { setText };
})();
