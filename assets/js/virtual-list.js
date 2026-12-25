'use strict';

// A list that only draws the items in sight. Every item has the same height,
// except one that can be expanded.
const VirtualList = (() => {
  const SPARE_ITEMS = 5;

  // drawItem(item, index, expanded) fills the <li> `item`.
  function create(list, drawItem) {
    const scroller = list.parentElement;
    const items = new Map(); // Index → <li>.
    let count = 0;
    let expanded = -1;
    let extra = 0; // How much taller the expanded item is.
    let itemHeight = 0;
    let frame = 0;

    const topOf = (index) => index * itemHeight + (expanded >= 0 && index > expanded ? extra : 0);

    function indexAt(y) {
      const plain = Math.floor(y / itemHeight);
      if (expanded < 0 || plain <= expanded) return plain;
      return Math.max(expanded, Math.floor((y - extra) / itemHeight));
    }

    function draw() {
      frame = 0;
      if (!scroller.clientHeight) return;
      itemHeight = parseFloat(getComputedStyle(list).getPropertyValue('--item-height')) * rootSize();
      const first = Math.max(0, indexAt(scroller.scrollTop) - SPARE_ITEMS);
      const last = Math.min(count - 1, indexAt(scroller.scrollTop + scroller.clientHeight) + SPARE_ITEMS);
      for (const [index, item] of items) {
        if (index < first || index > last) {
          item.remove();
          items.delete(index);
        }
      }
      for (let index = first; index <= last; index++) {
        if (items.has(index)) continue;
        const item = document.createElement('li');
        item.setAttribute('aria-setsize', count);
        item.setAttribute('aria-posinset', index + 1);
        drawItem(item, index, index === expanded);
        items.set(index, item);
        // Keeps the reading and Tab order right when scrolling up.
        const after = items.get(index + 1);
        if (after) after.before(item);
        else list.append(item);
      }
      const open = items.get(expanded);
      if (open) extra = open.firstElementChild.getBoundingClientRect().height + gap() - itemHeight;
      for (const [index, item] of items) item.style.transform = `translateY(${topOf(index)}px)`;
      list.style.height = `${topOf(count)}px`;
    }

    const rootSize = () => parseFloat(getComputedStyle(document.documentElement).fontSize);
    const gap = () => parseFloat(getComputedStyle(list).getPropertyValue('--item-gap')) * rootSize();

    function schedule() {
      frame ||= requestAnimationFrame(draw);
    }

    function set(newCount, newExpanded = -1) {
      count = newCount;
      expanded = newExpanded;
      extra = 0;
      items.clear();
      list.replaceChildren();
      draw();
    }

    // Changes the expanded item, keeping the focus where it was.
    function expand(index) {
      const old = expanded;
      const focused = [...items].find(([, item]) => item.contains(document.activeElement))?.[0];
      expanded = index;
      extra = 0;
      for (const changed of [old, index]) {
        items.get(changed)?.remove();
        items.delete(changed);
      }
      draw();
      if (focused !== undefined) items.get(focused)?.querySelector('button')?.focus({ preventScroll: true });
    }

    function reveal(index) {
      if (index < 0 || !scroller.clientHeight) return;
      const top = topOf(index);
      const height = itemHeight + (index === expanded ? extra : 0);
      if (top < scroller.scrollTop) scroller.scrollTop = top;
      else if (top + height > scroller.scrollTop + scroller.clientHeight) {
        scroller.scrollTop = Math.min(top, top + height - scroller.clientHeight);
      }
      draw();
    }

    function focus(index) {
      items.get(index)?.querySelector('button')?.focus({ preventScroll: true });
    }

    scroller.addEventListener('scroll', schedule, { passive: true });
    new ResizeObserver(schedule).observe(scroller);
    return { set, expand, reveal, focus };
  }

  return { create };
})();
