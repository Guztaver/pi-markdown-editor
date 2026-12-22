# pi-markdown-editor

Markdown help for [pi](https://github.com/earendil-works/pi)'s prompt editor.

## Lists

Press **Enter** (or Shift+Enter, or `\` + Enter) on a list line and the next item is already there:

| You type | Next line starts with |
| --- | --- |
| `- foo`, `* foo`, `+ foo` | the same bullet |
| `1. foo`, `9) foo` | `2. `, `10) `, and the items below are renumbered |
| `- [x] foo` | `- [ ] ` |
| `> foo`, `> - foo` | `> `, `> - ` |

- On an **empty item** the key ends the list (or pops one nesting level if the item is nested).
- **Tab** with the cursor at the start of an item's text nests it under the previous item; **Backspace** there un-nests it. Anywhere else Tab keeps doing pi's autocomplete.
- Nothing happens inside fenced code blocks, and **Enter** on a list line continues it instead of submitting. Enter on an empty item leaves the list; the next Enter submits. Set `"enterContinuesLists": false` in `markdown-editor.json` to make Enter always submit.

## Colors

Headings, `**bold**`, `*italic*`, `` `code` ``, `~~strike~~`, `[links](url)`, quotes, list markers, task boxes, `---` and fenced code get colors from your pi theme (the `md*` tokens plus `accent`, `warning`, ...). Spans that wrap onto the next row keep their color.

## Install

```sh
pi install npm:pi-markdown-editor        # or: pi install git:github.com/Guztaver/pi-markdown-editor
```

It decorates whatever editor is active, so order matters in `~/.pi/agent/settings.json` → `packages`:
load it **after** `pi-autopair` and **before** `pi-vim-editor`.

```json
"packages": ["npm:pi-autopair", "npm:pi-markdown-editor", "npm:pi-vim-editor"]
```

## Configure

Optional `~/.pi/agent/markdown-editor.json`:

```json
{
  "lists": true,
  "highlight": true,
  "styles": {
    "bold": { "color": "error", "bold": true },
    "italic": { "color": "success", "italic": true }
  }
}
```

Elements: `heading bold italic code strike link url quote bullet hr fence codeBlock taskDone taskTodo`. Each takes `color` (a theme token), `bold`, `italic`, `underline`, `strike`.

## Development

```sh
ln -s <pi install>/node_modules/@earendil-works node_modules/@earendil-works
npm test
```

## Limits

- Spans are matched on what is on screen, so a code fence whose opening line scrolled out of the editor is not colored as code.
- Lists are skipped when the prompt contains a pasted-text marker (`[paste #1 …]`), because rewriting the text would drop the paste.
