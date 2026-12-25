'use strict';

// Puts a pattern with its texts into a link, and reads it back. The link's
// fragment (#s1=…) holds everything; browsers never send it to a server. Like
// the links of Text Diff: base64url of a version byte, the CRC-32 of the JSON
// (4 bytes, highest first) and the JSON, compressed with deflate-raw. No DOM.
const Share = (() => {
  const VERSION = 1;
  const PREFIX = '#s1=';
  // Links made from a file on disk point here, so they never hold its path.
  const PUBLIC_URL = 'https://xitas.github.io/regexlab/';
  const MAX_LINK = 32_000; // Characters in a whole link.
  const MAX_JSON = 2 * 1024 * 1024; // Bytes after decompressing.
  const DAMAGED = 'This shared link is damaged or incomplete.';

  function crc32(bytes) {
    let crc = ~0;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return ~crc >>> 0;
  }

  // Sends bytes through a stream, and stops when more than `limit` come out.
  async function pipe(stream, bytes, limit) {
    const writer = stream.writable.getWriter();
    // Errors also reach the reader, which reports them.
    writer.write(bytes).catch(() => {});
    writer.close().catch(() => {});
    const reader = stream.readable.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        reader.cancel().catch(() => {});
        throw new Error(DAMAGED);
      }
      chunks.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
      all.set(chunk, at);
      at += chunk.length;
    }
    return all;
  }

  function toBase64url(bytes) {
    let binary = '';
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }

  function fromBase64url(text) {
    if (!/^[\w-]*$/.test(text) || text.length % 4 === 1) throw new Error(DAMAGED);
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    // The same bytes can be written in only one way.
    if (toBase64url(bytes) !== text) throw new Error(DAMAGED);
    return bytes;
  }

  // The data for a link to { pattern, flags, replacement, tests, text? }.
  async function encode({ pattern, flags, replacement, tests, text }) {
    const json = {
      p: pattern,
      f: flags,
      r: replacement,
      t: tests.map((test) => [test.text, Number(test.match), Number(test.whole)]),
      ...(text === undefined ? {} : { x: text }),
    };
    const bytes = new TextEncoder().encode(JSON.stringify(json));
    if (bytes.length > MAX_JSON) return null;
    const packed = await pipe(new CompressionStream('deflate-raw'), bytes, Infinity);
    const all = new Uint8Array(5 + packed.length);
    all[0] = VERSION;
    new DataView(all.buffer).setUint32(1, crc32(bytes));
    all.set(packed, 5);
    return toBase64url(all);
  }

  // Reads what encode() returned. Throws an Error with a message for the page.
  async function decode(data) {
    if (data.length > MAX_LINK) throw new Error(DAMAGED);
    const all = fromBase64url(data);
    if (all.length < 6) throw new Error(DAMAGED);
    if (all[0] !== VERSION) throw new Error('This shared link was made by a newer version of RegexLab.');
    let json;
    try {
      const bytes = await pipe(new DecompressionStream('deflate-raw'), all.subarray(5), MAX_JSON);
      if (crc32(bytes) !== new DataView(all.buffer).getUint32(1)) throw new Error(DAMAGED);
      json = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
    } catch {
      throw new Error(DAMAGED);
    }
    return read(json);
  }

  function read(json) {
    const isBit = (value) => value === 0 || value === 1;
    const valid =
      json !== null &&
      typeof json === 'object' &&
      !Array.isArray(json) &&
      Object.keys(json).every((key) => ['p', 'f', 'r', 't', 'x'].includes(key)) &&
      Array.isArray(json.t) &&
      json.t.every((test) => Array.isArray(test) && test.length === 3 && isBit(test[1]) && isBit(test[2]));
    if (!valid) throw new Error(DAMAGED);
    const work = {
      pattern: json.p,
      flags: json.f,
      replacement: json.r,
      tests: json.t.map(([text, match, whole]) => ({ text, match: match === 1, whole: whole === 1 })),
    };
    if (Library.checkWork(work) || !['string', 'undefined'].includes(typeof json.x)) throw new Error(DAMAGED);
    return json.x === undefined ? work : { ...work, text: json.x };
  }

  // The data in the fragment of an address, or null when it has none.
  const fromHash = (hash) => (hash.startsWith(PREFIX) ? hash.slice(PREFIX.length) : null);

  // The link with some data, on the page's own address if that is on the web.
  function link(address, data) {
    const base = /^https?:/i.test(address) ? address.replace(/[?#][^]*$/, '') : PUBLIC_URL;
    return base + PREFIX + data;
  }

  // A link to the work: { link, text } where `text` says whether the test text
  // is in it, or { tooLong: true } when it does not fit even without.
  async function create(address, work) {
    for (const text of work.text === undefined ? [false] : [true, false]) {
      const data = await encode(text ? work : { ...work, text: undefined });
      const url = data === null ? null : link(address, data);
      if (url && url.length <= MAX_LINK) return { link: url, text };
    }
    return { tooLong: true };
  }

  return { PUBLIC_URL, MAX_LINK, MAX_JSON, DAMAGED, crc32, encode, decode, fromHash, create };
})();
