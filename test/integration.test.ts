/**
 * Runs the extension against pi's real editor (pi-tui + pi-coding-agent), headless.
 * Skipped when pi isn't installed where we can find it.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";

const roots = [
  process.env.PI_PACKAGE_ROOT,
  join(process.cwd(), "node_modules/@earendil-works/pi-coding-agent"),
].filter(Boolean) as string[];
const root = roots.find((r) => existsSync(join(r, "package.json")));

test("works inside pi's editor", { skip: !root }, async () => {
  const { CustomEditor } = await import("@earendil-works/pi-coding-agent");
  const mod = await import("../extensions/markdown-editor.ts");

  let factory: any;
  const handlers: Record<string, Function> = {};
  mod.default({ on: (e: string, f: Function) => (handlers[e] = f) } as any);
  const kbMap: Record<string, string[]> = {
    "tui.input.newLine": ["\x1b[13;2~", "\n"],
    "tui.input.submit": ["\r"],
    "tui.input.tab": ["\t"],
    "tui.editor.deleteCharBackward": ["\x7f"],
  };
  const kb = { matches: (d: string, id: string) => (kbMap[id] ?? []).includes(d) };
  const theme = { borderColor: (s: string) => s, selectList: {} } as any;
  const tui = { terminal: { rows: 40, columns: 80 }, requestRender() {} } as any;
  handlers.session_start!(
    {},
    {
      mode: "tui",
      ui: {
        getEditorComponent: () => undefined,
        setEditorComponent: (f: any) => (factory = f),
        notify() {},
        theme: { getFgAnsi: (t: string) => `<${t}>` },
      },
    },
  );
  const ed = factory(tui, theme, kb) ?? new CustomEditor(tui, theme, kb);
  const type = (s: string) => {
    for (const ch of s) ed.handleInput(ch);
  };
  type("1. one");
  ed.handleInput("\x1b[13;2~");
  type("two");
  ed.handleInput("\x1b[13;2~");
  ed.handleInput("\t");
  type("nested");
  ed.handleInput("\x1b[13;2~");
  ed.handleInput("\x1b[13;2~"); // empty nested item -> pops
  type("three **bold**");
  assert.equal(ed.getText(), "1. one\n2. two\n   1. nested\n3. three **bold**");
  assert.deepEqual(ed.getCursor(), { line: 3, col: 17 });

  const rendered = ed.render(60).join("\n");
  assert.ok(rendered.includes("<accent>"), "bold is colored");
  assert.ok(rendered.includes("<mdListBullet>"), "markers are colored");

  // Enter continues the list; on the empty item it leaves the list; then Enter submits.
  let submitted = "";
  ed.onSubmit = (t: string) => (submitted = t);
  ed.handleInput("\r");
  assert.equal(ed.getText(), "1. one\n2. two\n   1. nested\n3. three **bold**\n4. ");
  assert.equal(submitted, "");
  ed.handleInput("\r");
  assert.equal(ed.getText(), "1. one\n2. two\n   1. nested\n3. three **bold**\n");
  assert.equal(submitted, "");
  ed.handleInput("\r");
  assert.match(submitted, /three \*\*bold\*\*/);
});
