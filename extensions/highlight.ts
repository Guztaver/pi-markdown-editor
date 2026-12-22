/**
 * Markdown highlighting for rendered editor rows (strings that already carry ANSI codes:
 * borders, cursor, autocomplete). It never changes the visible text, only adds colors.
 */

export const F = {
  HEADING: 1 << 0,
  BOLD: 1 << 1,
  ITALIC: 1 << 2,
  CODE: 1 << 3,
  STRIKE: 1 << 4,
  LINK: 1 << 5,
  URL: 1 << 6,
  QUOTE: 1 << 7,
  BULLET: 1 << 8,
  HR: 1 << 9,
  FENCE: 1 << 10,
  CODEBLOCK: 1 << 11,
  TASK_DONE: 1 << 12,
  TASK_TODO: 1 << 13,
} as const;

/** Order in which styles are stacked; later entries win on color. */
export const ORDER: Array<[number, keyof Palette]> = [
  [F.QUOTE, "quote"],
  [F.HEADING, "heading"],
  [F.ITALIC, "italic"],
  [F.BOLD, "bold"],
  [F.STRIKE, "strike"],
  [F.LINK, "link"],
  [F.URL, "url"],
  [F.BULLET, "bullet"],
  [F.TASK_TODO, "taskTodo"],
  [F.TASK_DONE, "taskDone"],
  [F.CODE, "code"],
  [F.HR, "hr"],
  [F.CODEBLOCK, "codeBlock"],
  [F.FENCE, "fence"],
];

/** ANSI "open" string per element. */
export interface Palette {
  heading: string;
  bold: string;
  italic: string;
  code: string;
  strike: string;
  link: string;
  url: string;
  quote: string;
  bullet: string;
  hr: string;
  fence: string;
  codeBlock: string;
  taskDone: string;
  taskTodo: string;
}

const ANSI_RE = /\x1b\[[0-9;:]*[A-Za-z]|\x1b[_\]][\s\S]*?(?:\x07|\x1b\\)/y;
const SGR_OFF = "\x1b[22;23;24;29;39m";

type Token = { ansi: string; sgr: boolean } | { ch: string };

export function tokenize(row: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < row.length) {
    if (row[i] === "\x1b") {
      ANSI_RE.lastIndex = i;
      const m = ANSI_RE.exec(row);
      if (m) {
        out.push({ ansi: m[0], sgr: m[0].endsWith("m") && m[0][1] === "[" });
        i += m[0].length;
        continue;
      }
    }
    const cp = row.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    out.push({ ch });
    i += ch.length;
  }
  return out;
}

const plainOf = (tokens: Token[]): string[] => tokens.flatMap((t) => ("ch" in t ? [t.ch] : []));

const PREFIX_RE = /^(\s*(?:>\s?)*)(?:([-*+]|\d{1,9}[.)])(\s+)(\[[ xX]\](?=\s|$))?)?/;
const FENCE_RE = /^\s*(```|~~~)/;
const HEADING_RE = /^\s*#{1,6}(\s|$)/;
const HR_RE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;

interface Slot {
  row: number;
  idx: number;
}

/**
 * Compute style flags for every visible character of every row.
 * `rows` are plain strings (no ANSI). Spans may continue over wrapped rows of one paragraph.
 */
export function analyze(rows: string[]): number[][] {
  const flags: number[][] = rows.map((r) => Array.from(r).map(() => 0));
  const chars: string[][] = rows.map((r) => Array.from(r));
  let inFence = false;

  // Current paragraph as one work string; masked chars are \0, astral chars are \uFFFD.
  let work: string[] = [];
  let slots: Array<Slot | null> = [];

  const mark = (a: number, b: number, bit: number) => {
    for (let k = a; k < b; k++) {
      const s = slots[k];
      if (s) flags[s.row]![s.idx]! |= bit;
    }
  };
  const mask = (a: number, b: number) => {
    for (let k = a; k < b; k++) if (work[k] !== undefined && slots[k]) work[k] = "\0";
  };

  const flush = () => {
    if (work.length) inline(work.join(""));
    work = [];
    slots = [];
  };

  const inline = (s: string) => {
    const apply = (re: RegExp, fn: (m: RegExpExecArray) => void) => {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(s))) {
        if (m[0].length === 0) {
          re.lastIndex++;
          continue;
        }
        fn(m);
      }
    };
    const remask = () => {
      s = work.join("");
    };

    apply(/(`+)(?!`)([\s\S]{1,400}?[^`])\1(?!`)/g, (m) => {
      mark(m.index, m.index + m[0].length, F.CODE);
      mask(m.index, m.index + m[0].length);
    });
    remask();
    apply(/(\[[^\]\n\0]{1,200}\])(\([^)\s\0]{1,500}\))/g, (m) => {
      const a = m.index;
      mark(a, a + m[1]!.length, F.LINK);
      mark(a + m[1]!.length, a + m[0].length, F.URL);
      mask(a + m[1]!.length, a + m[0].length);
    });
    remask();
    apply(/https?:\/\/[^\s)\0]+/g, (m) => {
      mark(m.index, m.index + m[0].length, F.URL);
      mask(m.index, m.index + m[0].length);
    });
    remask();
    apply(/\*\*\*(?=\S)[\s\S]{1,400}?(?<=\S)\*\*\*/g, (m) => {
      mark(m.index, m.index + m[0].length, F.BOLD | F.ITALIC);
      mask(m.index, m.index + 3);
      mask(m.index + m[0].length - 3, m.index + m[0].length);
    });
    remask();
    for (const re of [
      /\*\*(?=\S)[\s\S]{1,400}?(?<=\S)\*\*/g,
      /(?<!\w)__(?=\S)[\s\S]{1,400}?(?<=\S)__(?!\w)/g,
    ]) {
      apply(re, (m) => {
        mark(m.index, m.index + m[0].length, F.BOLD);
        mask(m.index, m.index + 2);
        mask(m.index + m[0].length - 2, m.index + m[0].length);
      });
      remask();
    }
    apply(/~~(?=\S)[\s\S]{1,400}?(?<=\S)~~/g, (m) => {
      mark(m.index, m.index + m[0].length, F.STRIKE);
      mask(m.index, m.index + 2);
      mask(m.index + m[0].length - 2, m.index + m[0].length);
    });
    remask();
    apply(/(?<![*\w])\*(?=[^\s*])[\s\S]{1,400}?(?<=[^\s*])\*(?!\*)/g, (m) =>
      mark(m.index, m.index + m[0].length, F.ITALIC),
    );
    apply(/(?<![\w_])_(?=[^\s_])[\s\S]{1,400}?(?<=[^\s_])_(?![\w_])/g, (m) =>
      mark(m.index, m.index + m[0].length, F.ITALIC),
    );
  };

  rows.forEach((row, r) => {
    const cs = chars[r]!;
    const setAll = (bit: number) => {
      for (let k = 0; k < cs.length; k++) flags[r]![k]! |= bit;
    };

    if (FENCE_RE.test(row)) {
      flush();
      inFence = !inFence;
      setAll(F.FENCE);
      return;
    }
    if (inFence) {
      setAll(F.CODEBLOCK);
      return;
    }
    if (row.trim() === "") {
      flush();
      return;
    }
    if (HEADING_RE.test(row)) {
      flush();
      setAll(F.HEADING);
      return;
    }
    if (HR_RE.test(row)) {
      flush();
      setAll(F.HR);
      return;
    }

    const m = PREFIX_RE.exec(row)!;
    const prefixLen = Array.from(m[0]).length;
    const quoteLen = Array.from(m[1]!).length;
    const markerLen = m[2] ? Array.from(m[2]).length : 0;
    const taskLen = m[4] ? Array.from(m[4]).length : 0;
    const isQuote = m[1]!.includes(">");
    if (m[2]) flush(); // a new list item starts a new paragraph
    if (isQuote) setAll(F.QUOTE);
    if (m[2]) {
      const start = quoteLen;
      for (let k = start; k < start + markerLen; k++) flags[r]![k]! |= F.BULLET;
      if (taskLen) {
        const ts = Array.from(m[1]! + m[2] + m[3]!).length;
        for (let k = ts; k < ts + taskLen; k++)
          flags[r]![k]! |= /\[[xX]\]/.test(m[4]!) ? F.TASK_DONE : F.TASK_TODO;
      }
    }

    // Join this row into the paragraph (rows of one paragraph are separated by a space).
    if (work.length) {
      work.push(" ");
      slots.push(null);
    }
    for (let k = 0; k < cs.length; k++) {
      const c = cs[k]!;
      slots.push({ row: r, idx: k });
      if (k < prefixLen) work.push("\0");
      else work.push(c.length > 1 || c.codePointAt(0)! > 0xffff ? "\uFFFD" : c);
    }
  });
  flush();
  return flags;
}

/** Add Markdown colors to `rows` (each may contain ANSI codes). */
export function highlightRows(rows: string[], palette: Palette): string[] {
  const tokens = rows.map(tokenize);
  const flags = analyze(tokens.map((t) => plainOf(t).join("")));
  const cache = new Map<number, string>();
  const open = (f: number): string => {
    let s = cache.get(f);
    if (s === undefined) {
      s = ORDER.filter(([bit]) => f & bit)
        .map(([, key]) => palette[key])
        .join("");
      cache.set(f, s);
    }
    return s;
  };

  return tokens.map((toks, r) => {
    const rf = flags[r]!;
    // Style of the visible char at or after token index t.
    const chIndexAt: number[] = [];
    let c = 0;
    for (const t of toks) {
      chIndexAt.push(c);
      if ("ch" in t) c++;
    }
    const flagAfter = (t: number): number => {
      const k = chIndexAt[t]!;
      // For a char token chIndexAt is its own index; for ANSI it is the next char's.
      return k < rf.length ? rf[k]! : 0;
    };

    let out = "";
    let cur = 0; // flags currently emitted; -1 = unknown (after an SGR we did not write)
    const sync = (want: number) => {
      if (cur === want) return;
      if (cur > 0) out += SGR_OFF;
      if (want !== 0) out += open(want);
      cur = want;
    };
    toks.forEach((t, i) => {
      if ("ch" in t) {
        sync(rf[chIndexAt[i]!] ?? 0);
        out += t.ch;
      } else {
        sync(flagAfter(i));
        out += t.ansi;
        if (t.sgr) cur = -1;
      }
    });
    if (cur > 0) out += SGR_OFF;
    return out;
  });
}
