# Tasks

## 1. Validation (OCU `remotion-template`)

- [x] 1.1 Add the control-character refusal to the report fit pass and to `REPORT_PROPS`, as `proposal.md` says. Add one line to `skills/public/remotion/report-kit.md`.

  **Required evidence** (issue #1012):
  - **Risk packs:**
    - Untrusted input: the table cells come from the user's files.
    - Error naming.
    - Compatibility: import is unchanged, and a report without such strings validates as before.
  - **Tests**, `node --test`, at `validateScript` level (`report-schema.test.mjs`, or wherever `fitErrors` is tested). Each new refusal case fails against `c061fb0`, and each pins its path and full message:
    - **`table` scene:** a `\n` in each place gives its message from `proposal.md`, with limit `no control characters`:
      - the label header, at `content.table`;
      - a column header, at `content.columns[j]`;
      - a row label, at `content.rows[i]`;
      - a text cell, at `content.rows[i]`. Its message names the column header and the escaped cell.
    - **Series:** a `\n` in a table row label fails at `content.<field>[index]` with `label <escaped> holds a control character`. It fails for each of `trend`, `ranking` and `chart`.
    - **Other control characters:** `\t` and `\u0007` fail too.
    - **Order:**
      - a row label over the `TABLE_FIT` limit that also holds `\n` gives the control-character error, not the fit error;
      - a row whose label is too long and whose cell holds `\n` gives the label's fit error, by the first-problem order;
      - **series:** a `trend` line of 7 points, whose label limit is 4 code points, with a table row label `华东\n区域` (5 code points) gives `label 华东\n区域 holds a control character`, not the label-length error. This covers the separate `unfitPoints` path.
    - **One CLI case:** `kit timeline` on such a project exits non-zero, and its stderr carries the path and message.
    - **Gallery props:** `REPORT_PROPS.table` refuses a control character in each of the four fields, each pinned as `table/<id>: content: <zod path>: no control characters`: `labelHeader`, `columns[j]`, `rows[i].label` and `rows[i].cells[j]`.
    - **Compatibility guards**, which pass before and after:
      - an undrawn string validates: a table with `\n` in a column that no scene shows, and a `label_header` with `\n` under a series scene, which does not draw the header;
      - import keeps a multi-line cell, cited at `tests/kit-data.test.mjs:191-197`, with no duplicate test;
      - every approved gallery sample still passes its props schema.
    - **Existing tests** all pass: `node --test "remotion-template/tests/*.test.mjs"` from the OCU repo root.
  - **Docs check:** the static skill test (`tests/test_remotion_image.py`) still passes, run in a clean clone.
  - **Non-goals:**
    - `\p{Cf}` and default-ignorable characters;
    - refusing at import;
    - the `kit check` report rules (#971).

Suggested fixture level: compact - one validation rule with named errors.
Minimal mergeable slice: atomic.
