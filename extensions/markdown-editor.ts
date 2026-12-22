import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  CustomEditor,
  type ExtensionAPI,
  type ExtensionUIContext,
} from "@earendil-works/pi-coding-agent";
import { highlightRows, type Palette } from "./highlight.ts";
import { onBackspace, onNewline, onTab, type Edit } from "./lists.ts";

type Factory = NonNullable<ReturnType<ExtensionUIContext["getEditorComponent"]>>;

const OURS = Symbol.for("pi-markdown-editor.factory");

/** One element's look: a theme color token plus text attributes. */
interface Look {
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}

interface Config {
  lists: boolean;
  /** Plain Enter continues a list. Enter on an empty item leaves the list; the next Enter submits. */
  enterContinuesLists: boolean;
  highlight: boolean;
  styles: Record<keyof Palette, Look>;
}

const DEFAULTS: Config = {
  lists: true,
  enterContinuesLists: true,
  highlight: true,
  styles: {
    heading: { color: "mdHeading", bold: true },
    bold: { color: "accent", bold: true },
    italic: { color: "warning", italic: true },
    code: { color: "mdCode" },
    strike: { color: "muted", strike: true },
    link: { color: "mdLink", underline: true },
    url: { color: "mdLinkUrl" },
    quote: { color: "mdQuote" },
    bullet: { color: "mdListBullet", bold: true },
    hr: { color: "mdHr" },
    fence: { color: "mdCodeBlockBorder" },
    codeBlock: { color: "mdCodeBlock" },
    taskDone: { color: "success", bold: true },
    taskTodo: { color: "mdListBullet", bold: true },
  },
};

/** Optional overrides: `<agent dir>/markdown-editor.json`. */
function loadConfig(): Config {
  const dir = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
  try {
    const user = JSON.parse(readFileSync(join(dir, "markdown-editor.json"), "utf8")) as Partial<Config>;
    const styles = { ...DEFAULTS.styles };
    for (const [k, v] of Object.entries(user.styles ?? {})) {
      if (k in styles) styles[k as keyof Palette] = { ...styles[k as keyof Palette], ...(v as Look) };
    }
    return {
      lists: user.lists ?? DEFAULTS.lists,
      enterContinuesLists: user.enterContinuesLists ?? DEFAULTS.enterContinuesLists,
      highlight: user.highlight ?? DEFAULTS.highlight,
      styles,
    };
  } catch {
    return DEFAULTS;
  }
}

function buildPalette(theme: any, styles: Config["styles"]): Palette {
  const palette = {} as Palette;
  for (const [key, look] of Object.entries(styles) as Array<[keyof Palette, Look]>) {
    let s = "";
    if (look.color) {
      try {
        s += theme.getFgAnsi(look.color);
      } catch {
        // unknown token in the user's config: leave the color alone
      }
    }
    if (look.bold) s += "\x1b[1m";
    if (look.italic) s += "\x1b[3m";
    if (look.underline) s += "\x1b[4m";
    if (look.strike) s += "\x1b[9m";
    palette[key] = s;
  }
  return palette;
}

type Editor = ReturnType<Factory> & {
  getLines?(): string[];
  getCursor(): { line: number; col: number };
  getText(): string;
  setText(text: string): void;
  insertTextAtCursor(text: string): void;
  handleInput(data: string): void;
  isShowingAutocomplete?(): boolean;
  render(width: number): string[];
};

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

function apply(editor: Editor, edit: Edit): void {
  if (edit.type === "insert") {
    editor.insertTextAtCursor(edit.text);
    return;
  }
  // Pasted blocks are kept as "[paste #n …]" markers that only live in the editor's paste map;
  // setText clears that map, so a rewrite of such text is skipped.
  if (/\[paste #\d+/.test(editor.getText())) return;
  editor.setText(edit.lines.join("\n"));
  // pi-tui has no public setCursor; reach into its state, and bail out quietly if it moves.
  const anyEd = editor as any;
  const st = anyEd.state;
  if (st && Array.isArray(st.lines)) {
    st.cursorLine = edit.row;
    if (typeof anyEd.setCursorCol === "function") anyEd.setCursorCol(edit.col);
    else st.cursorCol = edit.col;
    anyEd.invalidate?.();
  }
}

function patchInput(
  editor: Editor,
  kb: { matches(data: string, id: string): boolean },
  enterContinues: boolean,
): void {
  const orig = editor.handleInput.bind(editor);
  let pasting = false;
  const cursor = () => {
    const { line, col } = editor.getCursor();
    return { lines: editor.getText().split("\n"), row: line, col };
  };
  const isNewline = (d: string) =>
    !kb.matches(d, "app.message.followUp") &&
    (kb.matches(d, "tui.input.newLine") || d === "\x1b[13;2~" || d === "\n");

  editor.handleInput = (data) => {
    if (pasting || data.includes(PASTE_START)) {
      pasting =
        data.lastIndexOf(PASTE_START) > data.lastIndexOf(PASTE_END) ||
        (pasting && !data.includes(PASTE_END));
      return orig(data);
    }
    if (editor.isShowingAutocomplete?.()) return orig(data);

    if (isNewline(data)) {
      const c = cursor();
      const edit = onNewline(c.lines, c.row, c.col);
      return edit ? apply(editor, edit) : orig(data);
    }
    // Terminals without Shift+Enter: "\" + Enter is pi's newline; keep list continuation for it.
    if (kb.matches(data, "tui.input.submit")) {
      const c = cursor();
      const line = c.lines[c.row] ?? "";
      if (c.col > 0 && line[c.col - 1] === "\\") {
        const without = c.lines.slice();
        without[c.row] = line.slice(0, c.col - 1) + line.slice(c.col);
        const edit = onNewline(without, c.row, c.col - 1);
        if (edit) {
          if (edit.type === "insert") {
            // Drop the backslash first, then continue the list.
            apply(editor, { type: "replace", lines: without, row: c.row, col: c.col - 1 });
            return apply(editor, edit);
          }
          return apply(editor, edit);
        }
      }
      if (enterContinues) {
        const edit = onNewline(c.lines, c.row, c.col);
        if (edit) return apply(editor, edit);
      }
      return orig(data);
    }
    if (kb.matches(data, "tui.input.tab")) {
      const c = cursor();
      const edit = onTab(c.lines, c.row, c.col);
      return edit ? apply(editor, edit) : orig(data);
    }
    if (kb.matches(data, "tui.editor.deleteCharBackward")) {
      const c = cursor();
      const edit = onBackspace(c.lines, c.row, c.col);
      return edit ? apply(editor, edit) : orig(data);
    }
    return orig(data);
  };
}

function patchRender(editor: Editor, ui: ExtensionUIContext, config: Config): void {
  const orig = editor.render.bind(editor);
  let themeKey: unknown;
  let palette: Palette | undefined;
  editor.render = (width) => {
    const out = orig(width);
    try {
      const theme = (ui as any).theme;
      if (theme !== themeKey || !palette) {
        themeKey = theme;
        palette = buildPalette(theme, config.styles);
      }
      const count = (editor as any).renderedVisibleLineCount;
      let end: number;
      if (typeof count === "number") end = 1 + count;
      else {
        end = out.findIndex((l, i) => i > 0 && /^(?:\x1b\[[0-9;]*m)*─/.test(l));
        if (end < 0) end = out.length;
      }
      const body = highlightRows(out.slice(1, end), palette);
      return [out[0]!, ...body, ...out.slice(end)];
    } catch {
      return out;
    }
  };
}

/**
 * Markdown helpers for pi's prompt editor: list continuation (Shift+Enter) and colors for
 * headings, **bold**, *italic*, `code`, links and quotes. Decorates the active editor instead
 * of replacing it, so load it after pi-autopair and before pi-vim-editor.
 */
export default function (pi: ExtensionAPI): void {
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode !== "tui") return;
    const previous = ctx.ui.getEditorComponent();
    if (previous && OURS in previous) return;
    const config = loadConfig();
    const factory: Factory = (tui, theme, keybindings) => {
      const editor = (previous?.(tui, theme, keybindings) ??
        new CustomEditor(tui, theme, keybindings, { embedWorkingStatus: true })) as Editor;
      const ok =
        typeof editor.getText === "function" &&
        typeof editor.getCursor === "function" &&
        typeof editor.setText === "function" &&
        typeof editor.insertTextAtCursor === "function" &&
        typeof editor.handleInput === "function" &&
        typeof editor.render === "function";
      if (!ok) {
        ctx.ui.notify("pi-markdown-editor doesn't support this editor; it is off.", "warning");
        return editor as ReturnType<Factory>;
      }
      if (config.lists) patchInput(editor, keybindings, config.enterContinuesLists);
      if (config.highlight) patchRender(editor, ctx.ui, config);
      return editor as ReturnType<Factory>;
    };
    ctx.ui.setEditorComponent(Object.assign(factory, { [OURS]: true }));
  });
}
