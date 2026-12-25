'use strict';

// Theme choice. "system" leaves <html> unmarked, so the stylesheet follows the
// operating system, including when it changes while the page is open.
const Theme = (() => {
  const CHOICES = ['system', 'light', 'dark'];
  const KEY = 'theme';

  function current() {
    const saved = Settings.get(KEY);
    return CHOICES.includes(saved) ? saved : 'system';
  }

  function apply() {
    const choice = current();
    const root = document.documentElement;
    if (choice === 'system') delete root.dataset.theme;
    else root.dataset.theme = choice;
  }

  function choose(choice) {
    if (!CHOICES.includes(choice)) throw new RangeError(`Unknown theme: ${choice}`);
    Settings.set(KEY, choice);
    apply();
  }

  apply();
  return { current, choose };
})();
