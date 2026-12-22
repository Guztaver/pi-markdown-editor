import test from "node:test";
import assert from "node:assert/strict";
import { onBackspace, onNewline, onTab, type Edit } from "../extensions/lists.ts";

/** Apply an edit to `lines` and return the text with `|` marking the cursor. */
function run(
  fn: (lines: string[], row: number, col: number) => Edit | null,
  input: string,
): string | null {
  const text = input.replace("|", "");
  const before = input.split("\n");
  const row = before.findIndex((l) => l.includes("|"));
  const col = before[row]!.indexOf("|");
  const lines = text.split("\n");
  const edit = fn(lines, row, col);
  if (!edit) return null;
  if (edit.type === "insert") {
    const line = lines[row]!;
    lines[row] = line.slice(0, col) + edit.text + line.slice(col);
    const joined = lines.join("\n").split("\n");
    // locate the cursor: end of inserted text
    const flat = lines.join("\n");
    const offset = lines.slice(0, row).join("\n").length + (row ? 1 : 0) + col + edit.text.length;
    void joined;
    return flat.slice(0, offset) + "|" + flat.slice(offset);
  }
  const out = edit.lines.slice();
  out[edit.row] = out[edit.row]!.slice(0, edit.col) + "|" + out[edit.row]!.slice(edit.col);
  return out.join("\n");
}

test("bullets continue", () => {
  assert.equal(run(onNewline, "- foo|"), "- foo\n- |");
  assert.equal(run(onNewline, "* foo|"), "* foo\n* |");
  assert.equal(run(onNewline, "+ foo|"), "+ foo\n+ |");
  assert.equal(run(onNewline, "  - foo|"), "  - foo\n  - |");
});

test("ordered lists count up and renumber what follows", () => {
  assert.equal(run(onNewline, "1. foo|"), "1. foo\n2. |");
  assert.equal(run(onNewline, "9) foo|"), "9) foo\n10) |");
  assert.equal(run(onNewline, "1. a|\n2. b\n3. c"), "1. a\n2. |\n3. b\n4. c");
});

test("task items continue unchecked", () => {
  assert.equal(run(onNewline, "- [x] done|"), "- [x] done\n- [ ] |");
  assert.equal(run(onNewline, "1. [ ] todo|"), "1. [ ] todo\n2. [ ] |");
});

test("blockquotes continue", () => {
  assert.equal(run(onNewline, "> hello|"), "> hello\n> |");
  assert.equal(run(onNewline, "> - item|"), "> - item\n> - |");
});

test("splitting an item moves the rest to the new one", () => {
  assert.equal(run(onNewline, "- foo| bar"), "- foo\n-| bar".replace("-|", "- |").replace("| bar", "| bar"));
});

test("empty item ends the list", () => {
  assert.equal(run(onNewline, "- foo\n- |"), "- foo\n|");
  assert.equal(run(onNewline, "1. foo\n2. |"), "1. foo\n|");
  assert.equal(run(onNewline, "> a\n> |"), "> a\n|");
});

test("empty nested item pops one level", () => {
  assert.equal(run(onNewline, "- a\n  - |"), "- a\n- |");
  assert.equal(run(onNewline, "1. a\n   1. |"), "1. a\n2. |");
});

test("plain lines and the middle of a marker are left alone", () => {
  assert.equal(run(onNewline, "hello|"), null);
  assert.equal(run(onNewline, "-| foo"), null);
  assert.equal(run(onNewline, "**bold**|"), null);
  assert.equal(run(onNewline, "---|"), null);
});

test("nothing happens inside code fences", () => {
  assert.equal(run(onNewline, "```\n- foo|\n```"), null);
});

test("tab nests under the previous item", () => {
  assert.equal(run(onTab, "- a\n- |b"), "- a\n  - |b");
  assert.equal(run(onTab, "1. a\n2. |b"), "1. a\n   1. |b");
  assert.equal(run(onTab, "1. a\n2. |"), "1. a\n   1. |");
});

test("tab elsewhere is left to autocomplete", () => {
  assert.equal(run(onTab, "- foo|"), null);
  assert.equal(run(onTab, "foo|"), null);
});

test("backspace after the marker of a nested item pops a level", () => {
  assert.equal(run(onBackspace, "- a\n  - |b"), "- a\n- |b");
  assert.equal(run(onBackspace, "- |b"), null);
});
