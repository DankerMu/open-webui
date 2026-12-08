# Proposal

Issue: #1012. The code is in OCU `remotion-template/`, at `main` `c061fb0`.

## Why

An imported table keeps an inner control character in its label header, column names, row labels and text cells, because the CSV and xlsx readers strip only the ends of a cell. An Excel Alt+Enter, or a quoted multi-line CSV field, makes such a cell easily.

When a report scene draws that string, `validateScript` passes, and so do `kit timeline` and `kit voice`. `kit check` then fails in its probe stage with a generic `probe: … text must not contain control characters`, which `src/kit/text.ts` `units()` throws. A render throws the same way. The message names no table, row or column.

The drawn surfaces are:

- the `table` scene;
- the row labels that a table series gives to `trend`, `ranking` and `chart` points.

The gallery props schema `REPORT_PROPS.table` also accepts these strings.

## What Changes

- **`validateScript` refuses the string,** so every CLI path that validates the script refuses it before the probe or render: `timeline`, `voice`, `voice-import`, `check` and `render`.
  - The report fit pass, `fitErrors` in `bin/script-schema.mjs`, already walks every drawn table string and series label, and names each by its script path. It now also refuses a drawn string that holds a `\p{Cc}` character, with the limit `no control characters`.
  - Each string is shown with `escapeLine`, so `\n` shows as `\n`. The messages are:
    - label header, at `content.table`: `label header <s> holds a control character`
    - column header, at `content.columns[j]`: `<s> holds a control character`
    - row label, at `content.rows[i]`: `<s> holds a control character`
    - text cell, at `content.rows[i]`: `<column> cell <s> holds a control character`
    - series point, at `content.<series field>[index]`: `label <s> holds a control character`, matching the series fit message's `label` prefix
  - **Order.** A string with a control character gets only the control-character error, not a fit error. Within one row, `unfitGrid` still reports one error. The first problem wins, in this order:
    1. the label: control character, then fit;
    2. then each cell in column order: control character, then fit.
- **The gallery props refuse it too.** `REPORT_PROPS.table`'s `labelHeader`, `columns[j]`, `rows[i].label` and `rows[i].cells[j]` use the existing `NO_CONTROL` rule. The catalog reports it as `table/<id>: content: <zod path>: no control characters`, for example `table/<id>: content: rows[0].cells[1]: no control characters`. The chart points' labels already use it.
- **Import is unchanged.** `kit data` and `bin/read_table.py` still import a quoted cell holding a newline, as `ocu-video-report-kit` task 2.1 requires and `tests/kit-data.test.mjs:191-197` pins. Such a table fails only when a scene draws the string.

## Capabilities

- New: `ocu-report-table-control-chars`.

## Impact

- **OCU files:**
  - `remotion-template/bin/script-schema.mjs`;
  - its tests, in `remotion-template/tests/*.test.mjs`.

  `bin/report-data.mjs` changes only if a helper moves.

- **Kit documentation:** `report-kit.md` gains one line: a drawn table string must not hold a line break, tab or other control character. The fix is to edit the cell, then re-run `kit data`.

## Fixture level

Compact. The change is a validation rule with named errors, in one module and its tests.
