## Why

#692 (OCU `main` ad207a1): the embedded Markdown preview's quote check (`computer-use-server/static/preview.js:392-400`, `markdownTooCostly`) counts `>` per line (limit 16, `:384`). The vendored marked 15.0.7 nests one level deeper for each quote line that follows a lazy continuation line, so nesting grows with line count. Measured with the vendored `marked.min.js` in Node 22: alternating `> > q` / `lazy` lines reach depth 17 at 31 lines (253 characters) and 21 at 40 lines; with `> > >` each pair adds two levels. Such a file under 30,000 characters passes the check and the reported browser run holds the shared WebUI thread for 1-2.5 s or throws `RangeError`, ending in the load-failed state instead of the plain-text view.

## What Changes

- `markdownTooCostly` measures marked's real quote nesting instead of imitating it: it lexes the text once with `marked.lexer(text, { tokenizer: new QuoteDepthTokenizer() })`, a fresh options object literal and a fresh tokenizer instance on every call (never `marked.defaults`, never a module-level instance). `QuoteDepthTokenizer extends marked.Tokenizer`, defined lazily on the first call so importing `preview.js` never reads the `marked` global (`tests/orchestrator/test_preview_prefix.py` loads it in a vm context without marked); its `blockquote(src)` returns `super.blockquote(src)` untouched when `src` does not match `this.rules.block.blockquote`; otherwise it increments its depth counter inside a `try`, throws a module-private sentinel when the counter exceeds `EMBEDDED_QUOTE_DEPTH_LIMIT`, else returns `super.blockquote(src)`, and decrements in `finally`. The sentinel means "too costly"; any other exception propagates as today.
- The guard lex uses marked's non-GFM block rules on purpose (`marked.lexer` with an options object that does not merge `marked.defaults`). The `blockquote` rule is shared by both rule sets, and the GFM-only rules (table, lheading, table interrupting a paragraph) neither contain nor end with `>` lines, so the depth is the same; a table inside the guard stays a paragraph, so the guard never materialises padded cells.
- Cost: the guard lexes the text up to the first level past the limit; for a file that never exceeds it, one full block and inline lex (at most 30,000 characters) precedes the `marked.parse` that renders it, so embedded Markdown lex work at most doubles. It is no longer proportional to nesting depth.
- The per-line `>` count (`:396`) is removed; the lexed depth replaces it (one rule for quote depth). The table-cell bound (`:397-399`) stays and runs before the lex, so a table past the cell bound is never lexed.
- Non-embedded preview, `EMBEDDED_QUOTE_DEPTH_LIMIT` (16), the plain-text view and its notice are unchanged. `marked.parse` is still not called for a too-costly file.
- Prototype measurement (Node 22, vendored marked): the guard agrees with the lexed depth in every probed shape (depth 16 passes, 17 refused), the existing `quote-at-depth.md` / `quote-ordinary.md` shapes pass and the `quote-deep-list.md` shape and a single 17-marker line are refused (`quote-deep-table.md` is covered by the harness run, evidence b); 30,000-character inputs at or past the limit take 2-5 ms.
- Non-goal: moving Markdown parsing into a Worker (the issue's alternative); list nesting without quotes.

## Triage

```text
Issue type: bugfix
Fixture level: compact
Upstream suggested level: absent
Blast radius: embedded Markdown preview in the WebUI workspace sidebar (which files render vs fall back to plain text)
Selected risk packs: Resource limits (main-thread cost bound); Legacy compatibility (existing quote/table cases)
Evidence floor: browser harness case red at main and green after; existing quote and table cases unchanged; mutation proof
```

`design.md` omitted (compact).

## Capabilities

### New Capabilities

- `ocu-preview-quote-nesting`

## Impact

OCU `computer-use-server/static/preview.js`, `tests/orchestrator/preview_embedding_browser.cjs`, `CHANGELOG.md`. Deployment: computer-use-server image (static files are served from it).
