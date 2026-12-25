'use strict';

// Shows the explanation of a pattern as a tree. Groups can be collapsed.
const ExplainPanel = (() => {
  const { element } = TextView;

  // onHover(item) is called for the item under the pointer or with the focus,
  // and with null when there is none. `tintOf` gives the tint of a group.
  function create(root, { onHover, tintOf }) {
    let nodes = new Map(); // Item → its line.
    let items = new WeakMap(); // Line → its item.
    let active = null;
    let hovered = null;
    const collapsed = new Set(); // Groups stay collapsed while the pattern changes.

    function draw(item, path) {
      const entry = element('li');
      const line = element('div', 'explain-item');
      nodes.set(item, line);
      items.set(line, item);
      const label = element('span', 'explain-text', item.text);
      if (item.group) {
        line.classList.add('explain-group');
        line.append(element('span', `explain-swatch tint-${tintOf(item.group)}`));
      }
      line.append(label);
      entry.append(line);
      if (!item.children) return entry;

      const key = item.group ? `group ${item.group}` : path;
      const inside = element('ul');
      inside.append(...item.children.map((child, i) => draw(child, `${path}.${i}`)));
      const toggle = element('button', 'explain-toggle');
      toggle.type = 'button';
      toggle.setAttribute('aria-label', item.text);
      const show = () => {
        inside.hidden = collapsed.has(key);
        toggle.setAttribute('aria-expanded', String(!inside.hidden));
      };
      toggle.addEventListener('click', () => {
        if (!collapsed.delete(key)) collapsed.add(key);
        show();
      });
      show();
      line.prepend(toggle);
      entry.append(inside);
      return entry;
    }

    function hover(target) {
      const item = items.get(target?.closest?.('.explain-item')) ?? null;
      if (item === hovered) return;
      hovered = item;
      onHover(item);
    }

    root.addEventListener('pointerover', (event) => hover(event.target));
    root.addEventListener('pointerleave', () => hover(null));
    root.addEventListener('focusin', (event) => hover(event.target));
    root.addEventListener('focusout', () => hover(null));

    return {
      set(list) {
        nodes = new Map();
        items = new WeakMap();
        active = null;
        hovered = null;
        root.replaceChildren(...list.map((item, i) => draw(item, String(i))));
      },
      // Marks the line of an item, or of the closest one that is not collapsed.
      setActive(item, scroll) {
        active?.classList.remove('explain-active');
        active = nodes.get(item) ?? null;
        for (let list = active?.closest('ul'); list && list !== root; list = list.parentElement.closest('ul')) {
          if (list.hidden) active = list.previousElementSibling;
        }
        active?.classList.add('explain-active');
        if (scroll) active?.scrollIntoView({ block: 'nearest' });
      },
    };
  }

  return { create };
})();
