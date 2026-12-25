'use strict';

// Runs RegexCore in a worker. The browser loads this file as the worker; the
// page loads it too, so that runner.js can build the same worker from `source`
// where a worker file can't start.
const RegexWorker = (function build() {
  // Everything in a worker that can load something from the network.
  const NETWORK = [
    'fetch',
    'importScripts',
    'XMLHttpRequest',
    'WebSocket',
    'WebSocketStream',
    'EventSource',
    'WebTransport',
    'FontFace',
    'caches',
    'Worker',
    'SharedWorker',
    'RTCPeerConnection',
  ];

  // The page's Content-Security-Policy does not cover a worker loaded from a
  // file, so the worker gives up network access itself.
  function removeNetwork(scope) {
    for (const name of NETWORK) {
      for (let owner = scope; owner; owner = Object.getPrototypeOf(owner)) delete owner[name];
    }
  }

  function start(scope, core) {
    removeNetwork(scope);
    scope.onmessage = ({ data: { id, request } }) => {
      const result = core.run(request);
      const buffers = [result.match, result.replace].filter((part) => part?.positions).map((part) => part.positions.buffer);
      scope.postMessage({ id, result }, buffers);
    };
    scope.postMessage({ ready: true });
  }

  return { start, source: `(${build})()` };
})();

if (typeof importScripts === 'function') {
  importScripts('regex-core.js');
  RegexWorker.start(self, RegexCore);
}
