# Proposal

Issue: #1022. The code lives in OCU `remotion-template/` and `skills/public/remotion/`, at `main` `c061fb0`. This change refines the `quote` source that `ocu-video-report-kit` defines as "a string of the user's words". It adds the rule that the words must be found in the user's saved request.

## Why

In the `report-after` evaluation (`ocu-video-report-kit` task 8.2), 4 figures in 3 of 10 videos were values that the model had derived and then recorded as a `quote`. The words in those quotes never came from the user. For example, 「上年同期销售额1068万元」 is 1260 / 1.18, rounded. The kit checks only that a quote contains its value and unit, so it accepted all four. It has no copy of the user's material.

A second pressure was at work. `kpi-grid`'s `compare` accepts only a `growth` or `pp-diff` item, and no `op` can recover a base value from a stated 「同比增长18%」. The model therefore invented the bases (85%, 1068万元, 88%) to feed `compare`.

## What Changes

- **The model saves the request.** At step 1, the model saves the user's request text, exactly as written, into `request.txt` in the project root. If several messages carry material, it saves all of them, in order. Text from a non-table attachment (`.txt`, `.md`, `.docx`, `.pdf`) is appended after a line `附件 <file name>：`. Table attachments are not copied, because their cells are `from` sources. `kit new` does not create or copy a `request.txt`.
- **Validation checks every quote against it.** `validateScript(text, tables, options)` gains `options.request`:
  - absent: the check is skipped, as in the renderer bundle and the gallery;
  - `null`: no file;
  - a string: the file's text;
  - any other value: `TypeError`.

  For a report, every data item's `quote` must occur in the request text. Both texts are normalized the way the quote rule already normalizes a quote, and the match must sit on number boundaries (design Decision 2). A quote that does not occur fails at `data[i]` with `quote does not occur in request.txt`.

- **Where the CLI loads it.** It loads `request.txt` for a report only, beside the tables, on every path that validates the script:
  - `readScript` (`voice`, `voice-import`, `timeline`);
  - `check` stage 1;
  - `render`'s project read.

  Missing, empty, too long, a symlink, a non-regular file and invalid UTF-8 each fail as design Decision 3 says.

- **The passing-check hash covers the request text** that stage 1 judged, for a report only. A later change to `request.txt` voids the pass, as a table change does.
- **Docs** (`skills/public/remotion/report-kit.md`):
  - step 1 saves `request.txt`;
  - "The project" allows writing `script.json` and `request.txt`;
  - "The script" says:
    - a `quote` is copied from `request.txt`, character for character;
    - a figure the kit computes is a `derive`;
    - a figure the user did not give is left out;
    - a stated change such as 「同比增长18%」 or 「提高5个百分点」 is its own quoted `value` item;
    - `compare` is only for a change the kit derives from two given figures.
- **Tests and examples:**
  - `examples/report/request.txt` is added, holding text that contains its quotes, and is used by the example tests;
  - the shared report test fixture (`tests/fixtures/report/fixture.mjs`) gains a `request.txt`;
  - `tests/test_remotion_image.py` gains new pins for these doc rules.

## Capabilities

- New: `ocu-report-quote-source`. It refines `ocu-video-report-kit`'s `quote` source.

## Impact

- **OCU kit code** (`remotion-template/`):
  - `bin/report-data.mjs`: `resolveData`, and the normalization helpers, which are exported or reused;
  - `bin/script-schema.mjs`: `validateScript`'s options;
  - `bin/kit-io.mjs`: `readScript`, and a request reader beside `tablesFor`;
  - `bin/check-rules.mjs`: stage 1 and the snapshot;
  - `bin/project-hash.mjs`;
  - `bin/render.mjs`: `readProject` and `checkedProject`.
- **OCU tests, examples and docs:** the tests, `examples/report/request.txt`, `skills/public/remotion/report-kit.md` and `tests/test_remotion_image.py`.
- **No change** to eval or to WebUI. Explainers are unchanged.

## Fixture level

Expanded. The change alters the report script contract and the model's step 1, and it closes the material-faithfulness gap that failed acceptance.
