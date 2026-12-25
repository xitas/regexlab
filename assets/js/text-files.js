'use strict';

// Reads the bytes of a text file, with the same rules as Text Diff. Pure, no
// DOM. decode(bytes) returns { ok: true, text, encoding, note } or
// { ok: false, message }.
//
// Encodings, in order:
// - a byte order mark: UTF-8 or UTF-16;
// - every other byte zero: UTF-16 without a mark;
// - valid UTF-8, or clearly UTF-8 with a few broken bytes;
// - otherwise Windows-1252, which reads every byte.
// `note` says when characters could not be read or the encoding was a guess.
// Binary files are refused.
const TextFiles = (() => {
  let SAMPLE = 64 * 1024; // bytes looked at to decide whether a file is binary

  // File signatures of common binary formats.
  let SIGNATURES = [
    [[0x89, 0x50, 0x4e, 0x47], 'a PNG image'],
    [[0xff, 0xd8, 0xff], 'a JPEG image'],
    [[0x47, 0x49, 0x46, 0x38], 'a GIF image'],
    [[0x52, 0x49, 0x46, 0x46], 'a RIFF file (image, sound or video)'],
    [[0x50, 0x4b, 0x03, 0x04], 'a ZIP archive (or a Word or OpenDocument file)'],
    [[0x50, 0x4b, 0x05, 0x06], 'a ZIP archive'],
    [[0x1f, 0x8b], 'a compressed (gzip) file'],
    [[0x42, 0x5a, 0x68], 'a compressed (bzip2) file'],
    [[0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00], 'a compressed (xz) file'],
    [[0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c], 'a 7-Zip archive'],
    [[0x52, 0x61, 0x72, 0x21], 'a RAR archive'],
    [[0x25, 0x50, 0x44, 0x46, 0x2d], 'a PDF document'],
    [[0x7f, 0x45, 0x4c, 0x46], 'a program'],
    [[0x4d, 0x5a], 'a program'],
    [[0xcf, 0xfa, 0xed, 0xfe], 'a program'],
    [[0xca, 0xfe, 0xba, 0xbe], 'a program'],
    [[0x00, 0x61, 0x73, 0x6d], 'a WebAssembly program'],
    [[0xd0, 0xcf, 0x11, 0xe0], 'an old Microsoft Office file'],
    [[0x4f, 0x67, 0x67, 0x53], 'a sound or video file'],
    [[0x49, 0x44, 0x33], 'an MP3 sound file'],
    [[0x00, 0x00, 0x01, 0x00], 'an icon'],
    [[0x53, 0x51, 0x4c, 0x69, 0x74, 0x65], 'a database'],
  ];

  function startsWith(bytes, sig) {
    if (bytes.length < sig.length) return false;
    for (let i = 0; i < sig.length; i++) if (bytes[i] !== sig[i]) return false;
    return true;
  }

  function signatureOf(bytes) {
    for (let i = 0; i < SIGNATURES.length; i++) {
      if (startsWith(bytes, SIGNATURES[i][0])) return SIGNATURES[i][1];
    }
    // MP4/MOV/HEIC: "ftyp" at offset 4.
    if (bytes.length > 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return 'a video or image file';
    return null;
  }

  // Likely UTF-16 without a byte order mark: zeros in every other byte.
  function utf16Guess(bytes) {
    let n = Math.min(bytes.length, SAMPLE) & ~1;
    if (n < 4) return null;
    let zeroEven = 0;
    let zeroOdd = 0;
    for (let i = 0; i < n; i += 2) {
      if (bytes[i] === 0) zeroEven++;
      if (bytes[i + 1] === 0) zeroOdd++;
    }
    let half = n / 2;
    if (zeroOdd > half * 0.9 && zeroEven < half * 0.1) return 'utf-16le';
    if (zeroEven > half * 0.9 && zeroOdd < half * 0.1) return 'utf-16be';
    return null;
  }

  // Zero bytes, or more than 1 in 10 control characters, mean binary.
  function looksBinary(bytes) {
    let n = Math.min(bytes.length, SAMPLE);
    let control = 0;
    for (let i = 0; i < n; i++) {
      let c = bytes[i];
      if (c === 0) return true;
      if (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d && c !== 0x0c && c !== 0x1b) control++;
    }
    return n > 0 && control / n > 0.1;
  }

  // Counts valid multi-byte UTF-8 sequences and bytes that are not.
  function utf8Stats(bytes) {
    let valid = 0;
    let broken = 0;
    let i = 0;
    let n = bytes.length;
    while (i < n) {
      let c = bytes[i];
      if (c < 0x80) { i++; continue; }
      let len = c >= 0xc2 && c <= 0xdf ? 2 : c >= 0xe0 && c <= 0xef ? 3 : c >= 0xf0 && c <= 0xf4 ? 4 : 0;
      let ok = len > 0 && i + len <= n;
      for (let k = 1; ok && k < len; k++) ok = (bytes[i + k] & 0xc0) === 0x80;
      if (ok && len === 3) {
        let c1 = bytes[i + 1];
        ok = !(c === 0xe0 && c1 < 0xa0) && !(c === 0xed && c1 > 0x9f); // overlong, surrogates
      }
      if (ok && len === 4) {
        let d1 = bytes[i + 1];
        ok = !(c === 0xf0 && d1 < 0x90) && !(c === 0xf4 && d1 > 0x8f);
      }
      if (ok) { valid++; i += len; } else { broken++; i++; }
    }
    return { valid: valid, broken: broken };
  }

  function countReplacement(text) {
    let n = 0;
    for (let i = text.indexOf('\ufffd'); i !== -1; i = text.indexOf('\ufffd', i + 1)) n++;
    return n;
  }

  function decodeWith(label, bytes, fatal) {
    return new TextDecoder(label, { fatal: !!fatal, ignoreBOM: true }).decode(bytes);
  }

  function result(text, encoding, bom, unreadable, note) {
    let notes = [];
    if (note) notes.push(note);
    if (unreadable) notes.push(unreadable + (unreadable === 1 ? ' character' : ' characters') + ' could not be read and ' + (unreadable === 1 ? 'is' : 'are') + ' shown as \ufffd.');
    return { ok: true, text: text, encoding: encoding, bom: bom, unreadable: unreadable, note: notes.join(' ') };
  }

  // Decodes a file's bytes (a Uint8Array).
  function decode(bytes) {
    // Byte order marks.
    if (startsWith(bytes, [0xef, 0xbb, 0xbf])) {
      let body = bytes.subarray(3);
      let t8 = decodeWith('utf-8', body, false);
      // Real U+FFFD characters in a file are rare; count against the fatal read.
      let bad8 = utf8Stats(body).broken;
      return result(t8, 'UTF-8', true, bad8, '');
    }
    if (startsWith(bytes, [0xff, 0xfe]) || startsWith(bytes, [0xfe, 0xff])) {
      let le = bytes[0] === 0xff;
      let t16 = decodeWith(le ? 'utf-16le' : 'utf-16be', bytes.subarray(2), false);
      let bad16 = countReplacement(t16) - countReplacement(safeFatal(le ? 'utf-16le' : 'utf-16be', bytes.subarray(2)));
      return result(t16, le ? 'UTF-16 LE' : 'UTF-16 BE', true, Math.max(0, bad16), '');
    }
    let sig = signatureOf(bytes);
    if (sig) return { ok: false, reason: 'binary', message: 'looks like ' + sig + ', not a text file' };
    let guess = utf16Guess(bytes);
    if (guess) {
      let tg = decodeWith(guess, bytes, false);
      return result(tg, guess === 'utf-16le' ? 'UTF-16 LE' : 'UTF-16 BE', false, 0,
        'Read as ' + (guess === 'utf-16le' ? 'UTF-16 LE' : 'UTF-16 BE') + ' without a byte order mark.');
    }
    if (looksBinary(bytes)) return { ok: false, reason: 'binary', message: 'looks like a binary file (an image, archive or program), not a text file' };
    try {
      return result(decodeWith('utf-8', bytes, true), 'UTF-8', false, 0, '');
    } catch (e) {
      let stats = utf8Stats(bytes);
      if (stats.valid > 0 && stats.valid >= stats.broken) {
        return result(decodeWith('utf-8', bytes, false), 'UTF-8', false, stats.broken,
          'Read as UTF-8, though some bytes are not valid UTF-8.');
      }
      return result(decodeWith('windows-1252', bytes, false), 'Windows-1252', false, 0,
        'Read as Windows-1252 because the file is not valid UTF-8.');
    }
  }

  // The fatal decode, or '' if it fails (for counting genuine U+FFFD).
  function safeFatal(label, bytes) {
    try { return decodeWith(label, bytes, true); } catch (e) { return ''; }
  }

  function formatSize(bytes) {
    if (bytes < 1000) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
    if (bytes < 1e6) return `${Math.round(bytes / 1000)} KB`;
    return `${(bytes / 1e6).toFixed(1)} MB`;
  }

  return { decode, formatSize };
})();
