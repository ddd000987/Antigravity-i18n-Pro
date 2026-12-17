# Translate Antigravity's message-catalog strings (zh-TW, Taiwan usage)

Read `INSTRUCTIONS.md` and `GAP-INSTRUCTIONS.md` in this folder first. Their translation rules,
glossary and "Extra glossary" apply; this file defines the input and what to skip.

## Input
`sweep-N.json` (written by `messages.js`): an array of `{ en, type: "string"|"template", id, context }`.
Since 2.41 Antigravity looks up its interface text in a message catalog with
`chrome.i18n.getMessage("<id>", [values])`. Every item comes from that catalog, so it **is shown to
users**; `context` is the minified code around the `getMessage` call, to tell you where and how.

In `en`:
- `{1}`, `{2}`, ... are values filled in at run time (names, numbers, paths, shortcuts). Use each exactly
  once; the order may change to suit Chinese grammar. The code passes them in that order.
- `<>` marks an inline element (a link, bold text, a code span). Its own text is translated separately
  (it is usually another item); you only place the marker, exactly as many times as in `en`.

## Output
`sweep-N.out.json` (same N), UTF-8, 2-space indent:
```json
{ "strings": { "<en>": "<zh-TW>" }, "templates": { "<en with {1}>": "<zh-TW with {1}>" }, "skipped": ["<en>"] }
```
Every input `en` appears exactly once across the three sections: type `string` in `strings`, type
`template` in `templates`, or in `skipped`.

## Skip only
- Text that stays the same in Chinese: product, model, company and tool names alone (`Gemini Flash`,
  `Nano Banana`, `GitHub`), units alone (`{1} MB`), keyboard keys, codes and file names.
- Templates with no translatable words (`{1} ({2})`, `{1}: {2}`).
- Developer-only error text whose context shows it is only logged, never displayed.
Translate everything else, including terse labels (`Relaunch`, `Snooze`, `week`) and error messages
shown in toasts.

## Validate
Run a node script in this folder: valid JSON; every `en` exactly once; templates keep the same
multiset of `{n}` and the same number of `<>`; edge whitespace matches `en`; no Mainland terms
(INSTRUCTIONS.md and GAP-INSTRUCTIONS.md lists), no 你. Report only counts translated / skipped and
the items you were unsure about.
