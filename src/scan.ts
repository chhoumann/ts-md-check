/** The three things in a Markdown file that get checked, and `ts` comments that check nothing. Everything else is prose. */
export type Item =
  | { kind: "fence"; info: string; infoStart: number; lines: [start: number, end: number][] }
  | { kind: "import"; start: number; end: number }
  | { kind: "ref"; start: number; end: number }
  | { kind: "badComment"; start: number; end: number };

/** Blockquote and list markers, then a code fence, then the info string. */
const FENCE = /^((?:[ \t]*(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t])))*)[ \t]*(`{3,}|~{3,})(.*)$/s;
const REF_MARKER = /^<!--\s*ts\s*-->/i;
const IMPORT = /^\s*ts\s+(?=import\b)/i;
/** `<!--ts` with no space before `ts` is always meant for this mapper. `<!-- ts needs a rewrite -->` is a note. */
const BAD_COMMENT = /^\s*ts\s*(?:$|import\b)|^ts(?:\s|-*>)/;

/** Finds the checked items in a single pass. Offsets are UTF-16 indices into `md`. */
export function scan(md: string): Item[] {
  const items: Item[] = [];
  let at = 0;
  while (at < md.length) {
    const end = lineEnd(at);
    const fence = FENCE.exec(md.slice(at, end).replace(/\r$/, ""));
    // A backtick fence cannot have a backtick in its info string. That is an inline code span.
    if (fence && !(fence[2][0] === "`" && fence[3].includes("`"))) at = readFence(at, end, fence);
    else at = readInline(at, end);
  }
  return items;

  function lineEnd(from: number): number {
    const newline = md.indexOf("\n", from);
    return newline < 0 ? md.length : newline;
  }

  /** Records a fence and returns where the next line starts. */
  function readFence(start: number, headerEnd: number, [header, containers, marker, info]: RegExpExecArray): number {
    const closing = new RegExp(`^[ \\t]*${marker[0]}{${marker.length},}[ \\t\\r]*$`);
    const quoteDepth = containers.split(">").length - 1;
    const lines: [number, number][] = [];
    const finish = (next: number) => {
      items.push({ kind: "fence", info, infoStart: start + header.length - info.length, lines });
      return next;
    };
    for (let line = headerEnd + 1; line < md.length; line = lineEnd(line) + 1) {
      const end = lineEnd(line);
      let from = line;
      for (let depth = 0; depth < quoteDepth; depth++) {
        const prefix = /^[ \t]*> ?/.exec(md.slice(from, end));
        if (!prefix) return finish(line); // leaving the blockquote closes the fence
        from += prefix[0].length;
      }
      if (closing.test(md.slice(from, end))) return finish(end + 1);
      lines.push([from, Math.min(end + 1, md.length)]);
    }
    return finish(md.length);
  }

  /** Records code spans and HTML comments that open on this line. Returns where line scanning resumes. */
  function readInline(from: number, end: number): number {
    while (from < end) {
      const token = /`+|<!--|\\/g;
      token.lastIndex = from;
      const match = token.exec(md.slice(0, end));
      if (!match) break;
      const next = match.index + match[0].length;
      if (match[0] === "\\") from = next + 1;
      else if (match[0] === "<!--") {
        const close = md.indexOf("-->", next);
        const body = md.slice(next, close < 0 ? end : close);
        const directive = IMPORT.exec(body);
        if (directive && close >= 0) items.push({ kind: "import", start: next + directive[0].length, end: close });
        else if (BAD_COMMENT.test(body)) items.push({ kind: "badComment", start: match.index, end: close < 0 ? next + body.trimEnd().length : close + 3 });
        // An unclosed comment hides the rest of the document if it starts a line. Otherwise it is text.
        if (close < 0) return /\S/.test(md.slice(md.lastIndexOf("\n", match.index) + 1, match.index)) ? end + 1 : md.length;
        from = close + 3;
        end = lineEnd(from);
      } else {
        const close = codeSpanEnd(match[0].length, next, end);
        if (close < 0) from = next;
        else {
          const after = close + match[0].length;
          const marker = REF_MARKER.exec(md.slice(after, after + 32));
          if (marker) items.push({ kind: "ref", start: next, end: close });
          from = after + (marker?.[0].length ?? 0);
        }
      }
    }
    return Math.max(from, end + 1);
  }

  /** A code span closes at the next backtick run of the same length on the same line. */
  function codeSpanEnd(length: number, from: number, end: number): number {
    for (const run of md.slice(from, end).matchAll(/`+/g)) if (run[0].length === length) return from + run.index;
    return -1;
  }
}
