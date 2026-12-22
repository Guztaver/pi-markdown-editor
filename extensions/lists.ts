/**
 * Pure Markdown list logic: no editor, no I/O. Every function takes the editor's logical
 * lines and a cursor and answers with an `Edit` (or `null` to leave the key alone).
 */

export type Edit =
  /** Insert `text` at the cursor (cheapest; keeps paste markers, undo and autocomplete intact). */
  | { type: "insert"; text: string }
  /** Replace all lines and put the cursor at `row`/`col`. */
  | { type: "replace"; lines: string[]; row: number; col: number };

export interface Item {
  /** Blockquote prefix, e.g. ">" or "> >" (without the space that follows). */
  quote: string;
  /** Whitespace between the quote prefix (or line start) and the marker. */
  ws: string;
  kind: "bullet" | "ordered" | "quote";
  /** Bullet character for `bullet`. */
  bullet: string;
  num: number;
  /** "." or ")" for `ordered`. */
  delim: string;
  /** Whitespace after the marker. */
  sep: string;
  /** "[ ] " / "[x] " (with trailing space) when the item is a task. */
  task: string;
  /** Column where the item's text starts. */
  contentStart: number;
}

const LIST_RE = /^((?:[ \t]*>)*)([ \t]*)(?:([-*+])|(\d{1,9})([.)]))([ \t]+)(\[[ xX]\][ \t]+)?/;
const QUOTE_RE = /^((?:[ \t]*>)+)([ \t]?)/;

export function parseItem(line: string): Item | null {
  const m = LIST_RE.exec(line);
  if (m) {
    return {
      quote: m[1]!,
      ws: m[2]!,
      kind: m[3] ? "bullet" : "ordered",
      bullet: m[3] ?? "",
      num: m[4] ? Number(m[4]) : 0,
      delim: m[5] ?? "",
      sep: m[6]!,
      task: m[7] ?? "",
      contentStart: m[0].length,
    };
  }
  const q = QUOTE_RE.exec(line);
  if (q) {
    return {
      quote: q[1]!,
      ws: "",
      kind: "quote",
      bullet: "",
      num: 0,
      delim: "",
      sep: q[2]!,
      task: "",
      contentStart: q[0].length,
    };
  }
  return null;
}

const markerText = (it: Item, num = it.num): string =>
  it.kind === "bullet" ? it.bullet : it.kind === "ordered" ? `${num}${it.delim}` : "";

/** Width of "marker + separator", i.e. how far a nested list is pushed to the right. */
const markerWidth = (it: Item): number => markerText(it).length + Math.max(1, it.sep.length);

const build = (it: Item, opts: { ws?: string; num?: number; task?: string } = {}): string => {
  const ws = opts.ws ?? it.ws;
  const task = opts.task ?? it.task;
  if (it.kind === "quote") return it.quote + it.sep;
  return it.quote + ws + markerText(it, opts.num) + it.sep + task;
};

const minWs = (it: Item): number => (it.quote ? 1 : 0);

const isBlank = (s: string): boolean => s.trim() === "";

/** True when `row` sits inside an open ``` / ~~~ fence. */
export function inFence(lines: string[], row: number): boolean {
  let open = false;
  for (let i = 0; i < row; i++) if (/^\s*(```|~~~)/.test(lines[i] ?? "")) open = !open;
  return open;
}

/** Number a new item at indentation `wsLen` below `row` should get (looks upward). */
export function numberFor(lines: string[], row: number, wsLen: number, quote: string): number {
  for (let i = row - 1; i >= 0; i--) {
    const line = lines[i] ?? "";
    const it = parseItem(line);
    if (!it || it.kind === "quote") {
      if (isBlank(line)) return 1;
      if (/^\s*/.exec(line)![0].length > wsLen) continue; // wrapped text of a deeper item
      return 1;
    }
    if (it.quote !== quote) return 1;
    if (it.ws.length === wsLen) return it.kind === "ordered" ? it.num + 1 : 1;
    if (it.ws.length < wsLen) return 1;
  }
  return 1;
}

/** Renumber the ordered siblings that follow `row`, in place. Returns whether anything changed. */
export function renumberAfter(lines: string[], row: number): boolean {
  const first = parseItem(lines[row] ?? "");
  if (!first || first.kind !== "ordered") return false;
  let n = first.num;
  let changed = false;
  for (let j = row + 1; j < lines.length; j++) {
    const line = lines[j] ?? "";
    const it = parseItem(line);
    if (!it || it.kind === "quote") {
      if (isBlank(line)) break;
      if (/^\s*/.exec(line)![0].length > first.ws.length) continue;
      break;
    }
    if (it.quote !== first.quote) break;
    if (it.ws.length > first.ws.length) continue;
    if (it.ws.length < first.ws.length || it.kind !== "ordered") break;
    n++;
    if (it.num !== n) {
      lines[j] = build(it, { num: n }) + line.slice(it.contentStart);
      changed = true;
    }
  }
  return changed;
}

const replace = (lines: string[], row: number, col: number): Edit => ({ type: "replace", lines, row, col });

/** The newline key (Shift+Enter) was pressed with the cursor at `row`/`col`. */
export function onNewline(lines: string[], row: number, col: number): Edit | null {
  const line = lines[row] ?? "";
  const it = parseItem(line);
  if (!it || col < it.contentStart || inFence(lines, row)) return null;

  const empty = isBlank(line.slice(it.contentStart));
  if (empty && col >= line.length) {
    const next = lines.slice();
    if (it.kind !== "quote" && it.ws.length > minWs(it)) {
      // Empty nested item: pop one level instead of leaving the list.
      const wsLen = parentWsLen(lines, row, it);
      const num = it.kind === "ordered" ? numberFor(lines, row, wsLen, it.quote) : 0;
      next[row] = build(it, { ws: " ".repeat(wsLen), num, task: it.task ? "[ ] " : "" });
      renumberAfter(next, row);
      return replace(next, row, next[row]!.length);
    }
    // Empty top-level item: end the list.
    next[row] = it.kind !== "quote" && it.quote ? it.quote + " " : "";
    return replace(next, row, next[row]!.length);
  }

  const num = it.num + 1;
  const prefix = build(it, { num, task: it.task ? "[ ] " : "" });
  if (it.kind === "ordered") {
    const next = lines.slice();
    const rest = line.slice(col);
    next[row] = line.slice(0, col);
    next.splice(row + 1, 0, prefix + rest);
    renumberAfter(next, row + 1);
    // Keep the cheap path when nothing below needed renumbering.
    const plain = lines.slice();
    plain[row] = line.slice(0, col);
    plain.splice(row + 1, 0, prefix + rest);
    if (next.join("\n") === plain.join("\n")) return { type: "insert", text: "\n" + prefix };
    return replace(next, row + 1, prefix.length);
  }
  return { type: "insert", text: "\n" + prefix };
}

/** Indentation (in columns) of the closest list item above `row` that is nested less than `it`. */
function parentWsLen(lines: string[], row: number, it: Item): number {
  for (let i = row - 1; i >= 0; i--) {
    const p = parseItem(lines[i] ?? "");
    if (!p || p.kind === "quote") {
      if (isBlank(lines[i] ?? "")) break;
      continue;
    }
    if (p.quote === it.quote && p.ws.length < it.ws.length) return p.ws.length;
  }
  return minWs(it);
}

/** Tab with the cursor at the start of an item's text: nest the item one level. */
export function onTab(lines: string[], row: number, col: number): Edit | null {
  const line = lines[row] ?? "";
  const it = parseItem(line);
  if (!it || it.kind === "quote" || col > it.contentStart || inFence(lines, row)) return null;

  let target = it.ws.length + markerWidth(it);
  for (let i = row - 1; i >= 0; i--) {
    const p = parseItem(lines[i] ?? "");
    if (!p || p.kind === "quote") {
      if (isBlank(lines[i] ?? "")) break;
      continue;
    }
    if (p.quote !== it.quote) break;
    if (p.ws.length === it.ws.length) target = it.ws.length + markerWidth(p);
    break;
  }
  const next = lines.slice();
  const num = it.kind === "ordered" ? numberFor(lines, row, target, it.quote) : 0;
  next[row] = build(it, { ws: " ".repeat(target), num }) + line.slice(it.contentStart);
  renumberAfter(next, row);
  const delta = next[row]!.length - line.length;
  return replace(next, row, Math.max(0, col + delta));
}

/** Backspace with the cursor right after the marker of a nested item: pop one level. */
export function onBackspace(lines: string[], row: number, col: number): Edit | null {
  const line = lines[row] ?? "";
  const it = parseItem(line);
  if (!it || it.kind === "quote" || col !== it.contentStart || it.ws.length <= minWs(it) || inFence(lines, row))
    return null;
  const wsLen = parentWsLen(lines, row, it);
  const next = lines.slice();
  const num = it.kind === "ordered" ? numberFor(lines, row, wsLen, it.quote) : 0;
  next[row] = build(it, { ws: " ".repeat(wsLen), num }) + line.slice(it.contentStart);
  renumberAfter(next, row);
  const delta = next[row]!.length - line.length;
  return replace(next, row, Math.max(0, col + delta));
}
