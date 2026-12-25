'use strict';

// The dialog with code for the current pattern, one tab per language.
const CodeDialog = (() => {
  const HEADINGS = {
    missing: 'Doesn’t work',
    differs: 'Can find something else',
    check: 'Check this',
    changed: 'Written differently, with the same result',
  };
  const EXACT = 'This is exactly what RegexLab runs.';
  const SAME = 'No differences are known for this pattern.';

  // nodes: { dialog, tabs, code, copy, notes, problem, content }.
  // getWork() returns { source, flags, parsed, replacement, error }, and
  // onCopy(button, text) copies the code.
  function create(nodes, { getWork, onCopy }) {
    const { element } = TextView;
    const languages = Object.keys(CodeSnippets.LANGUAGES);
    let language = Settings.get('codeLanguage');
    if (!languages.includes(language)) language = languages[0];
    let work = null;

    const buttons = languages.map((id) => {
      const button = element('button', '', CodeSnippets.LANGUAGES[id]);
      button.type = 'button';
      button.id = `code-${id}`;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', nodes.content.id);
      button.addEventListener('click', () => choose(id));
      return button;
    });
    nodes.tabs.append(...buttons);
    nodes.tabs.addEventListener('keydown', (event) => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!by) return;
      const next = (languages.indexOf(language) + by + languages.length) % languages.length;
      choose(languages[next]);
      buttons[next].focus();
    });

    function choose(id) {
      language = id;
      Settings.set('codeLanguage', language);
      draw();
    }

    function draw() {
      languages.forEach((id, i) => {
        buttons[i].setAttribute('aria-selected', String(id === language));
        buttons[i].tabIndex = id === language ? 0 : -1;
      });
      nodes.content.setAttribute('aria-labelledby', `code-${language}`);
      const problem = !work.source ? 'Type a pattern first.' : work.error ? 'Fix the pattern first. Then its code will be here.' : '';
      nodes.problem.textContent = problem;
      nodes.problem.hidden = !problem;
      nodes.content.hidden = Boolean(problem);
      if (problem) return;
      const { code, notes } = CodeSnippets.create(language, work);
      nodes.code.textContent = code;
      nodes.code.scrollTop = nodes.code.scrollLeft = 0;
      nodes.notes.replaceChildren();
      if (language === 'javascript') {
        nodes.notes.append(element('p', 'note', EXACT));
        return;
      }
      nodes.notes.append(element('h3', '', `Differences in ${CodeSnippets.LANGUAGES[language]}`));
      if (notes.every(({ kind }) => kind === 'changed')) nodes.notes.append(element('p', 'note', SAME));
      for (const [kind, heading] of Object.entries(HEADINGS)) {
        const texts = notes.filter((note) => note.kind === kind);
        if (!texts.length) continue;
        const list = element('ul', `code-notes code-${kind}`);
        list.append(...texts.map(({ text }) => element('li', '', text)));
        nodes.notes.append(element('h4', '', heading), list);
      }
    }

    nodes.copy.addEventListener('click', () => onCopy(nodes.copy, nodes.code.textContent));
    return {
      open() {
        work = getWork();
        draw();
        nodes.dialog.showModal();
        buttons[languages.indexOf(language)].focus();
      },
    };
  }

  return { create };
})();
