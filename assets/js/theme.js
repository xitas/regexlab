'use strict';

// Theme choice. <html data-theme> holds the theme shown, light or dark, and
// data-theme-pref the choice. "system" follows the operating system, including
// when it changes while the page is open.
const Theme = (() => {
  const CHOICES = ['system', 'light', 'dark'];
  const KEY = 'theme';
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

  function current() {
    const saved = Settings.get(KEY);
    return CHOICES.includes(saved) ? saved : 'system';
  }

  function apply() {
    const choice = current();
    const { dataset } = document.documentElement;
    dataset.themePref = choice;
    if (choice === 'system') dataset.theme = systemDark.matches ? 'dark' : 'light';
    else dataset.theme = choice;
  }

  function choose(choice) {
    if (!CHOICES.includes(choice)) throw new RangeError(`Unknown theme: ${choice}`);
    Settings.set(KEY, choice);
    apply();
  }

  systemDark.addEventListener('change', apply);
  apply();
  return { current, choose };
})();
