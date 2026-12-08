## 1. Fixture

- [x] 1.1 Proposal, tasks, spec.

## 2. Risk packs

- Resource limits: selected. The guard's cost is at most one extra lex of an embedded Markdown file under 30,000 characters (proposal, Cost); evidence a asserts the elapsed bound (`wideTableBound`), as the existing plain-text cases do.
- Legacy compatibility: selected. `quote-at-depth.md` (16 levels, renders, depth 16), `quote-ordinary.md` (2 levels), `quote-deep-table.md`, `quote-deep-list.md`, the table cases and the parse-limit case keep their current results.
- Others: not selected.

## 3. Evidence

Harness: `tests/orchestrator/preview_embedding_browser.cjs` in Chromium, run as `.github/workflows/preview-harness.yml:88` does (`NODE_PATH="$PLAYWRIGHT_PREFIX/node_modules" node tests/orchestrator/preview_embedding_browser.cjs`, with the workflow's setup steps; the implementer reports the exact local invocation).

- a. Both new cases use the direct-render loop's path (`renderPreviewContent(host, file, [], () => {}, true)`, as `:2209-2240` does), not `showFile`: the stub lists exactly 100 files (`:92-198`) and a 101st makes the embedded selection incomplete (`ocu-request.js:6,220`, `PAGE_LIMIT = 100`; comment at `:2208`).
  - Red first, `quote-lazy-nesting.md`: 2,000 lines alternating `> > quote N` (even N) and `lazy N` (odd N), joined with `\n` (23,889 characters; the test asserts `< 30000`), lazy depth about 1,000. Today `marked.parse` is called and no notice is shown. After: `rendered === true`, the notice is `markdown_plain_notice`'s text, the `pre` text equals the source, 0 `td`/`th`, `{ marked: 0, hljs: 0 }`, elapsed `< wideTableBound`, timed from the Node side around the whole evaluate (fetch included), as `:2165-2182` does.
  - Guard, green before and after, `quote-lazy-at-depth.md`: the first 30 lines of the same alternation, with ` **At the lazy limit**` appended to the last line (index 29, the deepest paragraph), then `\n\nAfter the quote`. Measured with the vendored marked: `<strong>` sits under 16 `BLOCKQUOTE`s and `After the quote` is its own paragraph (31 lines gives 17). Added to the direct-render loop with depth 16 and emphasis `At the lazy limit`; it renders as quotes, `notices: 0`, `after: 'After the quote'`.
- b. Existing cases unchanged: the whole harness passes.
- c. Mutation proof: make the guard never throw → a's first case fails; count every `blockquote` call (drop the match test) → `quote-at-depth.md` fails.
- d. OCU `CHANGELOG.md` Unreleased › Fixed entry.

## 4. Implement

- [ ] 4.1 Lexed quote-depth check (#692).
