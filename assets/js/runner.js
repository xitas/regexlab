'use strict';

// Runs RegexCore requests in a worker, so a slow pattern can't freeze the page.
const RegexRunner = (() => {
  const LIMIT_KEY = 'timeLimit';
  const DEFAULT_LIMIT = 1;
  const MIN_LIMIT = 0.25;
  const MAX_LIMIT = 5;
  // How long a worker may take to report that it is ready.
  const START_LIMIT_MS = 5000;
  // Without a worker, longer texts are refused.
  const UNPROTECTED_TEXT = 10_000;

  const TIMED_OUT = 'This pattern took too long on this text. It may be backtracking too much.';
  const UNPROTECTED = 'Matching is unprotected in this browser: a slow pattern can freeze the page.';
  const REFUSED =
    'This browser can\'t match in the background, so the test text must be under 10,000 characters.';
  const CRASHED = 'Matching stopped unexpectedly.';

  const WORKER_URL = new URL('regex-worker.js', document.currentScript.src).href;
  let blobUrl;

  // Ways to start a worker, best first. One that fails is not tried again. The
  // Blob worker inherits the page's Content-Security-Policy, so the browser
  // itself keeps it off the network; a worker file does not inherit it.
  const starters = [
    {
      mode: 'blob',
      start() {
        blobUrl ??= URL.createObjectURL(
          new Blob(
            [
              `'use strict';\nconst RegexCore = ${RegexCore.source};\nconst RegexWorker = ${RegexWorker.source};\n` +
                'RegexWorker.start(self, RegexCore);\n',
            ],
            { type: 'text/javascript' },
          ),
        );
        return new window.Worker(blobUrl);
      },
    },
    { mode: 'file', start: () => new window.Worker(WORKER_URL) },
  ];

  let worker = null;
  let ready = false;
  let startTimer;
  let lastId = 0;
  let current = null; // The newest run, until it is settled: { id, request, limit, resolve, sent, timer }.

  // The time limit in seconds.
  function timeLimit() {
    const saved = Settings.get(LIMIT_KEY);
    return Number.isFinite(saved) ? clamp(saved) : DEFAULT_LIMIT;
  }

  function setTimeLimit(seconds) {
    if (!Number.isFinite(seconds)) throw new RangeError(`Invalid time limit: ${seconds}`);
    Settings.set(LIMIT_KEY, clamp(seconds));
  }

  function clamp(seconds) {
    return Math.min(MAX_LIMIT, Math.max(MIN_LIMIT, seconds));
  }

  // Where matching runs: 'blob' or 'file' (kinds of worker), 'page' (no worker
  // can start), or null while that is not known yet.
  function mode() {
    if (!starters.length) return 'page';
    return ready ? starters[0].mode : null;
  }

  function settle(result) {
    if (!current) return;
    clearTimeout(current.timer);
    const { resolve } = current;
    current = null;
    resolve(result);
  }

  function stopWorker() {
    clearTimeout(startTimer);
    worker?.terminate();
    worker = null;
    ready = false;
  }

  function startWorker() {
    while (starters.length) {
      try {
        worker = starters[0].start();
      } catch {
        starters.shift();
        continue;
      }
      listen(worker);
      startTimer = setTimeout(startFailed, START_LIMIT_MS);
      return;
    }
    runOnPage();
  }

  function startFailed() {
    stopWorker();
    starters.shift();
    startWorker();
  }

  function listen(started) {
    started.onmessage = ({ data }) => {
      if (started !== worker) return;
      if (data.ready) {
        clearTimeout(startTimer);
        ready = true;
        send();
      } else if (data.id === current?.id) {
        settle(data.result);
      }
    };
    started.onerror = started.onmessageerror = (event) => {
      event.preventDefault();
      if (started !== worker) return;
      if (!ready) {
        startFailed();
        return;
      }
      stopWorker();
      settle({ error: { message: CRASHED } });
      startWorker();
    };
  }

  // Hands the newest run to a ready worker. The time limit starts here, so
  // starting a worker does not count.
  function send() {
    if (!current) return;
    const { limit } = current;
    current.sent = true;
    current.timer = setTimeout(() => {
      stopWorker();
      settle({ timedOut: true, message: TIMED_OUT, limit });
      startWorker();
    }, current.limit * 1000);
    worker.postMessage({ id: current.id, request: current.request });
  }

  function runOnPage() {
    if (!current) return;
    const { request } = current;
    const texts = request.tests?.map((each) => each.text) ?? [request.text];
    if (texts.reduce((sum, text) => sum + text.length, 0) >= UNPROTECTED_TEXT) settle({ error: { message: REFUSED } });
    else settle({ ...RegexCore.run(request), unprotected: true, message: UNPROTECTED });
  }

  // Gives up on the newest run, which resolves with { cancelled: true }.
  function cancel() {
    if (!current) return;
    // Only a worker that is already matching has to be stopped.
    if (current.sent) stopWorker();
    settle({ cancelled: true });
  }

  // Runs a RegexCore request and cancels the previous one. `limit` replaces the
  // saved time limit for this run. Resolves with the result of
  // RegexCore.run(), { timedOut: true, message, limit } or
  // { cancelled: true }. A result computed on the page also has
  // { unprotected: true, message }.
  function run(request, limit = timeLimit()) {
    cancel();
    return new Promise((resolve) => {
      current = { id: ++lastId, request, limit: clamp(limit), resolve, sent: false, timer: undefined };
      // Checked here to avoid copying a huge text to the worker.
      const error = request.tests ? null : RegexCore.checkText(request.text);
      if (error) settle({ error });
      else if (ready) send();
      else if (!worker) startWorker();
    });
  }

  return { MAX_LIMIT, run, cancel, mode, timeLimit, setTimeLimit };
})();
