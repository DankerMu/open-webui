# ocu-report-table-control-chars Specification

## Purpose

Refuses a control character in any report table string or series label that a scene draws, at validation, with the script path and the escaped string, instead of a generic failure in the probe or render.

## Requirements

### Requirement: Drawn report table strings refuse control characters with a named path

`validateScript`, and so the kit CLI paths that validate the script (`timeline`, `voice`, `voice-import`, `check` and `render`), SHALL refuse a report whose scenes draw a table string holding a `\p{Cc}` character. A table string is drawn when:

- a `table` scene draws it: its label header, a column header, a row label, or a text cell;
- a table series' point label in `trend`, `ranking` or `chart` draws it.

Each error SHALL give:

- the scene's script path, as the report fit errors do;
- the table string, with the control character escaped. For a text cell, the column header too;
- the limit `no control characters`.

The control-character error SHALL take precedence over a fit error for the same string.

Importing a table SHALL still accept such a string.

#### Scenario: Line break in a row label

- **WHEN** a `table` scene shows a table whose row label is `华东\n区`
- **THEN** `validateScript` fails at that scene's `content.rows[i]` path with `华东\n区 holds a control character` and `no control characters`, and the probe or render is never reached

#### Scenario: Line break in a series label

- **WHEN** a `ranking` scene's series takes rows from a table, and one row label holds a line break
- **THEN** `validateScript` fails at that point's path, naming the escaped label

#### Scenario: Undrawn string

- **WHEN** an imported table holds a line break in a cell that no scene draws
- **THEN** `kit data` imports it and `validateScript` passes

#### Scenario: Gallery props

- **WHEN** the report gallery's `table` props hold a control character in a column header
- **THEN** the props schema refuses them with `no control characters` at that field
