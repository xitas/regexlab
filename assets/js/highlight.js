'use strict';

// Works out what to draw over a text: which lines and rows it has, and which
// ranges of them are matches and groups. Pure, no DOM.
//
// `marks` is anything with { count, stride, positions } as RegexCore.match()
// returns; groups are drawn when it also has groupCount.
const Highlight = (() => {
  // Where each line starts.
  function lineStarts(text) {
    const starts = [0];
    for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) starts.push(at + 1);
    return starts;
  }

  // Which line endings a text uses: 'lf' (also when it has none), 'crlf', 'cr'
  // or 'mixed'.
  function lineEndings(text) {
    if (!text.includes('\r')) return 'lf';
    const found = new Set();
    for (const [ending] of text.matchAll(/\r\n?|\n/g)) {
      found.add(ending);
      if (found.size > 1) return 'mixed';
    }
    return found.has('\r\n') ? 'crlf' : 'cr';
  }

  // Moves the marks of a text with only CRLF line endings to the same text with
  // LF, as the text box has it. A position between \r and \n moves before the
  // line break.
  function withoutReturns(marks, text) {
    const starts = lineStarts(text);
    const positions = marks.positions.map((position) => {
      if (position < 0) return position;
      const inside = position > 0 && text[position - 1] === '\r';
      return position - indexAt(starts, position) - (inside ? 1 : 0);
    });
    return { ...marks, positions };
  }

  // Where each row starts when lines are cut into rows of `columns`.
  function rowStarts(text, columns) {
    const rows = [];
    let start = 0;
    while (start <= text.length) {
      const newline = text.indexOf('\n', start);
      const end = newline < 0 ? text.length : newline;
      let row = start;
      do {
        rows.push(row);
        row = wholeCharacter(text, row + columns);
      } while (row < end);
      start = end + 1;
    }
    return rows;
  }

  // The last entry of sorted `starts` that is not after `offset`.
  function indexAt(starts, offset) {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= offset) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  // Moves an offset inside a surrogate pair to its start. Applied to every
  // offset, so ranges that did not overlap still don't.
  function wholeCharacter(text, offset) {
    const inside =
      offset > 0 &&
      offset < text.length &&
      (text.charCodeAt(offset) & 0xfc00) === 0xdc00 &&
      (text.charCodeAt(offset - 1) & 0xfc00) === 0xd800;
    return inside ? offset - 1 : offset;
  }

  // The first match that ends at or after `offset`.
  function firstMatchFrom(marks, offset) {
    let low = 0;
    let high = marks.count;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (marks.positions[middle * marks.stride + 1] < offset) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  // The groups of a match that cover part of start..end, outermost first.
  function groupsIn(text, marks, number, start, end) {
    const groups = [];
    for (let group = 1; group <= (marks.groupCount ?? 0); group++) {
      const at = number * marks.stride + 2 * group;
      if (marks.positions[at] < 0) continue;
      // A group in a lookaround can reach outside the match.
      const from = Math.max(start, wholeCharacter(text, marks.positions[at]));
      const to = Math.min(end, wholeCharacter(text, marks.positions[at + 1]));
      if (from < to) groups.push({ group, start: from, end: to });
    }
    return groups.sort((a, b) => a.start - b.start || b.end - a.end || a.group - b.group);
  }

  // Cuts start..end where groups begin and end: [{ start, end, groups }].
  function cut(start, end, groups) {
    const edges = [...new Set([start, end, ...groups.flatMap((group) => [group.start, group.end])])].sort((a, b) => a - b);
    return edges.slice(1).map((edge, i) => ({
      start: edges[i],
      end: edge,
      groups: groups.filter((group) => group.start <= edges[i] && group.end >= edge).map((group) => group.group),
    }));
  }

  // Splits start..end of the text, which must be within one line, into ranges
  // in order: { start, end } for plain text, and for each match also
  // { match, parts, newline }. A zero-length match has start === end. `newline`
  // says that the match includes the line break that follows; `endsLine` says
  // whether one does, or the text ends.
  function ranges(text, start, end, endsLine, marks) {
    const found = [];
    let at = start;
    for (let match = marks ? firstMatchFrom(marks, start) : 0; marks && match < marks.count; match++) {
      const matchStart = marks.positions[match * marks.stride];
      const matchEnd = marks.positions[match * marks.stride + 1];
      const from = Math.max(start, wholeCharacter(text, matchStart));
      const to = Math.min(end, wholeCharacter(text, matchEnd));
      if (matchStart > end || (matchStart === end && !endsLine)) break;
      // Ends exactly where this range starts, so it was drawn before it.
      if (matchEnd === start && matchStart < matchEnd) continue;
      if (from > at) found.push({ start: at, end: from });
      found.push({
        start: from,
        end: to,
        match,
        parts: from < to ? cut(from, to, groupsIn(text, marks, match, from, to)) : [],
        newline: endsLine && matchEnd > end,
      });
      at = Math.max(at, to);
    }
    if (at < end) found.push({ start: at, end });
    return found;
  }

  // Follows an edit that replaced start..oldEnd with start..newEnd, until the
  // new matches arrive: later matches move and the edited ones are dropped.
  // Returns { marks, current }, with current -1 if that match was dropped.
  function shift(marks, current, start, oldEnd, newEnd) {
    const { stride, positions } = marks;
    const moved = new Int32Array(positions.length);
    let count = 0;
    let newCurrent = -1;
    for (let match = 0; match < marks.count; match++) {
      const from = match * stride;
      const before = positions[from + 1] <= start;
      if (!before && positions[from] < oldEnd) continue;
      if (match === current) newCurrent = count;
      const by = before ? 0 : newEnd - oldEnd;
      for (let i = 0; i < stride; i++) {
        const position = positions[from + i];
        moved[count * stride + i] = position < 0 ? -1 : position + by;
      }
      count++;
    }
    return { marks: { ...marks, count, positions: moved.subarray(0, count * stride) }, current: newCurrent };
  }

  // The marks for a RegexCore.replace() result: one range per replacement.
  function replacementMarks(result) {
    return { count: result.positions.length / 2, stride: 2, positions: result.positions };
  }

  // Which of the group tints a group has. Groups with the same name share one.
  const TINTS = 6;
  function tint(marks, group) {
    const label = marks.groupLabels?.[group - 1];
    const first = label ? marks.groupLabels.indexOf(label) : group - 1;
    return (first % TINTS) + 1;
  }

  return { TINTS, lineStarts, lineEndings, withoutReturns, rowStarts, indexAt, wholeCharacter, firstMatchFrom, ranges, shift, replacementMarks, tint };
})();
