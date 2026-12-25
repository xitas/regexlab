'use strict';

// The list of matches, with the groups of the current one.
const MatchesPanel = (() => {
  const { element } = TextView;
  // A group's value can be the whole text; this much is shown.
  const MAX_SHOWN = 500;

  const groupName = (match, group) => match.groupLabels[group - 1] ?? String(group);

  function copyError(match) {
    let size = 0;
    for (let i = 0; i < match.count * match.stride; i += 2) size += match.positions[i + 1] - match.positions[i];
    return size > RegexCore.MAX_OUTPUT;
  }

  // One match per line, or null when that is too much to copy.
  function toText(match, text, lineBreak = '\n') {
    if (copyError(match)) return null;
    return Array.from({ length: match.count }, (_, i) => RegexCore.readMatch(match, text, i).text).join(lineBreak);
  }

  // Matches with their groups. A group that did not take part has text null.
  function toJson(match, text) {
    if (copyError(match)) return null;
    const list = Array.from({ length: match.count }, (_, i) => {
      const { index, end, text: value, groups } = RegexCore.readMatch(match, text, i);
      return {
        text: value,
        index,
        end,
        groups: groups.map((group, g) => ({
          number: g + 1,
          ...(match.groupLabels[g] ? { name: match.groupLabels[g] } : {}),
          text: group?.text ?? null,
          ...(group ? { index: group.index, end: group.end } : {}),
        })),
      };
    });
    return JSON.stringify(list, null, 2);
  }

  // Fills `node` with a value: its text, "empty" or "didn't take part".
  function showValue(node, value) {
    if (value === undefined) {
      node.classList.add('value-missing');
      node.textContent = 'didn’t take part';
    } else if (value === '') {
      node.classList.add('value-empty');
      node.textContent = 'empty';
    } else {
      const shown = value.length > MAX_SHOWN ? `${value.slice(0, Highlight.wholeCharacter(value, MAX_SHOWN))}…` : value;
      node.textContent = shown.replaceAll('\r', '␍');
    }
  }

  // onPick(index, byPointer) is called when a match is chosen, and
  // onShow(index) by "Show in text".
  function create(list, { onPick, onShow }) {
    let match = null;
    let text = '';
    let lines = [0];
    let current = -1;

    function drawGroups(card, index) {
      const { groups } = RegexCore.readMatch(match, text, index);
      if (!groups.length) return;
      const table = element('dl', 'groups');
      groups.forEach((group, g) => {
        const name = element('dt', `group-name tint-${Highlight.tint(match, g + 1)}`, groupName(match, g + 1));
        if (match.groupLabels[g]) name.title = `Group ${g + 1}`;
        const value = element('dd', 'group-value');
        const shown = element('span', 'value');
        showValue(shown, group?.text);
        value.append(shown);
        if (group) value.append(element('span', 'group-position', `${group.index}–${group.end}`));
        table.append(name, value);
      });
      card.append(table);
    }

    const items = VirtualList.create(list, (item, index, expanded) => {
      const at = index * match.stride;
      const start = match.positions[at];
      const card = element('div', expanded ? 'match-card match-card-current' : 'match-card');
      const line = Highlight.indexAt(lines, start) + 1;
      const button = element('button', 'match-title', `Match ${index + 1} · line ${line} · ${start}–${match.positions[at + 1]}`);
      button.type = 'button';
      if (expanded) button.setAttribute('aria-current', 'true');
      // detail is 0 when the keyboard pressed the button.
      button.addEventListener('click', (event) => onPick(index, event.detail > 0));
      card.append(button);
      if (expanded) {
        drawGroups(card, index);
        const show = element('button', 'button small show-in-text', 'Show in text');
        show.type = 'button';
        show.addEventListener('click', () => onShow(index));
        card.append(show);
      }
      item.append(card);
    });

    list.addEventListener('keydown', (event) => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (!step || event.altKey || !match) return;
      event.preventDefault();
      const next = Math.min(match.count - 1, Math.max(0, current + step));
      onPick(next, false);
      items.focus(next);
    });

    return {
      set(newMatch, newText, newLines, newCurrent) {
        match = newMatch;
        text = newText;
        lines = newLines;
        current = newCurrent;
        items.set(match ? match.count : 0, current);
        items.reveal(current);
      },
      select(index) {
        current = index;
        items.expand(index);
        items.reveal(index);
      },
    };
  }

  return { create, groupName, showValue, toText, toJson };
})();
