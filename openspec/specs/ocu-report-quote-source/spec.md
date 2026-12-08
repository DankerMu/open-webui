# ocu-report-quote-source Specification

## Purpose

Ties every report quote to the user's own words: the model saves the request verbatim to `request.txt`, and the report kit refuses any quote that does not occur in it on number boundaries, so a derived figure cannot be recorded as a quote.

## Requirements

### Requirement: A report quote must occur in the saved request text

For a report, the kit SHALL require that every data item's `quote` occurs in the project's `request.txt`, on number boundaries, after this normalization of both texts:

- the quote rule's invisible characters removed;
- its thousands separators removed;
- whitespace (`\p{Zs}`, tab) and line breaks removed.

This applies on every CLI path that validates the script: `voice`, `voice-import`, `timeline`, `check` and `render`.

A quote that does not occur SHALL fail at `data[i]` with `quote does not occur in request.txt`. When the file is read:

- a report with at least one quote item and no `request.txt` SHALL fail with `request.txt is missing`;
- an empty file, or one longer than 20 000 code points, SHALL fail;
- a symlink, a non-regular file or invalid UTF-8 SHALL be refused.

`validateScript` without `options.request` SHALL skip the check. The passing-check hash SHALL cover the request text that the check judged, for a report only. `kit new` SHALL NOT create `request.txt`. The report kit documentation SHALL tell the model to save the request verbatim at step 1, to copy quotes from it, and never to quote a figure it computed.

#### Scenario: Invented quote

- **WHEN** `request.txt` holds 「完成销售额1260万元，同比增长18%」 and an item has the quote 「上年同期销售额1068万元」
- **THEN** validation fails at that item with `quote does not occur in request.txt`

#### Scenario: Number boundary

- **WHEN** `request.txt` holds 「完成销售额1260万元」 and an item has the quote 「60万元」
- **THEN** validation fails at that item

#### Scenario: Real quote with grouping and spaces

- **WHEN** `request.txt` holds 「销售额 1,260 万元」 and the item quotes 「销售额1260万元」
- **THEN** the quote holds

#### Scenario: Missing request text

- **WHEN** a report has a quote item and no `request.txt`
- **THEN** validation fails with `request.txt is missing`

#### Scenario: Request edited after the check

- **WHEN** `kit check` passed and `request.txt` is then changed
- **THEN** the pass is no longer valid, and `render` refuses

#### Scenario: Explainer and renderer unchanged

- **WHEN** a script has no `preset`, or `validateScript` is called without `options.request`
- **THEN** no `request.txt` is read or required
