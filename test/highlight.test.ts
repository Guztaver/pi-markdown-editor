import test from "node:test";
import assert from "node:assert/strict";
import { analyze, F, highlightRows, type Palette } from "../extensions/highlight.ts";

const flagsOf = (rows: string[]) => analyze(rows);
const at = (rows: string[], r: number, needle: string) => {
  const i = rows[r]!.indexOf(needle);
  return flagsOf(rows)[r]![i]!;
};

test("inline styles", () => {
  const rows = ["a **bold** b *it* c `code` d ~~gone~~ [x](http://y.z)"];
  assert.ok(at(rows, 0, "bold") & F.BOLD);
  assert.ok(at(rows, 0, "it") & F.ITALIC);
  assert.ok(at(rows, 0, "code") & F.CODE);
  assert.ok(at(rows, 0, "gone") & F.STRIKE);
  assert.ok(at(rows, 0, "x]") & F.LINK);
  assert.ok(at(rows, 0, "http") & F.URL);
  assert.equal(at(rows, 0, " b "), 0);
});

test("markers are colored with their span", () => {
  const rows = ["**b**"];
  assert.deepEqual(flagsOf(rows)[0], [F.BOLD, F.BOLD, F.BOLD, F.BOLD, F.BOLD]);
});

test("bold, italic and bold+italic do not trip over each other", () => {
  const rows = ["**b** and *i* and ***bi***"];
  assert.equal(at(rows, 0, "b** and") & F.ITALIC, 0);
  assert.equal(at(rows, 0, "i*") & F.BOLD, 0);
  const bi = at(rows, 0, "bi***");
  assert.ok(bi & F.BOLD && bi & F.ITALIC);
});

test("unclosed markers and plain math stay uncolored", () => {
  assert.deepEqual(flagsOf(["2 * 3 and 4 * 5"])[0]!.every((f) => f === 0), true);
  assert.deepEqual(flagsOf(["**open"])[0]!.every((f) => f === 0), true);
  assert.deepEqual(flagsOf(["snake_case_name"])[0]!.every((f) => f === 0), true);
});

test("code spans hide their insides from other rules", () => {
  const rows = ["`**x**`"];
  assert.ok(flagsOf(rows)[0]!.every((f) => f === F.CODE));
});

test("spans continue over wrapped rows of one paragraph, but not over blank rows", () => {
  const wrapped = ["some **bold", "text** here"];
  assert.ok(at(wrapped, 0, "bold") & F.BOLD);
  assert.ok(at(wrapped, 1, "text") & F.BOLD);
  const split = ["some **bold", "", "text** here"];
  assert.equal(at(split, 0, "bold"), 0);
});

test("blocks", () => {
  const rows = ["# Title", "- item **x**", "1. [x] done", "> quote", "---", "```ts", "**no**", "```"];
  const f = flagsOf(rows);
  assert.ok(f[0]!.every((v) => v & F.HEADING));
  assert.ok(f[1]![0]! & F.BULLET);
  assert.ok(at(rows, 1, "x**") & F.BOLD);
  assert.ok(f[2]![0]! & F.BULLET && f[2]![3]! & F.TASK_DONE);
  assert.ok(f[3]!.every((v) => v & F.QUOTE));
  assert.ok(f[4]!.every((v) => v & F.HR));
  assert.ok(f[5]!.every((v) => v & F.FENCE));
  assert.ok(f[6]!.every((v) => v & F.CODEBLOCK));
  assert.ok(f[7]!.every((v) => v & F.FENCE));
});

const palette = Object.fromEntries(
  ["heading", "bold", "italic", "code", "strike", "link", "url", "quote", "bullet", "hr", "fence", "codeBlock", "taskDone", "taskTodo"].map(
    (k) => [k, `<${k}>`],
  ),
) as unknown as Palette;
const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

test("output keeps the visible text and existing escape codes", () => {
  const cursor = "\x1b[7mb\x1b[0m";
  const row = `  a **${cursor}old** z\x1b_pi:c\x07`;
  const out = highlightRows([row], palette)[0]!;
  assert.equal(strip(out).replace(/<[a-zA-Z]+>/g, ""), strip(row));
  assert.ok(out.includes("<bold>"));
  assert.ok(out.includes("\x1b[7m") && out.includes("\x1b_pi:c\x07"));
  // style is re-opened after the cursor's reset, so "old" is still bold
  assert.match(out, /\x1b\[0m(?:\x1b\[22;23;24;29;39m)?<bold>old/);
});

test("rows without markdown pass through untouched", () => {
  const rows = ["\x1b[2m────────\x1b[0m", "  plain text   "];
  assert.deepEqual(highlightRows(rows, palette), rows);
});
