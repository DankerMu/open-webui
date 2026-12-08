# Tasks

## 1. Kit (OCU `remotion-template`)

- [x] 1.1 Implement design Decisions 1–5 and 7.

  **Required evidence** (issue #1022):
  - **Risk packs:**
    - material faithfulness, the acceptance gap;
    - untrusted input: the request file comes from the model;
    - compatibility: explainers, the renderer bundle, the gallery and `kit new`;
    - error naming.
  - **Tests** (`node --test`, `remotion-template/tests`). Each new refusal case fails against `c061fb0`.
    - **The spec scenarios:**
      - invented quote;
      - number boundary: 「60万元」 in 「1260万元」, 「8人」 in 「48人」, 「2家」 in 「12家」;
      - grouping and spaces;
      - missing file;
      - edited after the check, which `render` refuses;
      - explainer and renderer unchanged.
    - **The four invented quotes from #1022** fail against their requests' prompt text from OCU `deploy/eval/requests.json`:
      - 「去年同期试用期通过率为85%」;
      - 「上年同期销售额1068万元」;
      - 「上季度回款率88%」;
      - 「门店总数100家」.

      A real quote from each of the same requests passes: 「试用期通过率为91%」, 「完成销售额1260万元」, 「回款率达到93%」, 「有12家门店停业6天」.

    - **Reading `request.txt`:**
      - empty fails;
      - 20 001 code points fails, and 20 000 passes;
      - a symlink is refused;
      - a directory is refused;
      - invalid UTF-8 is refused;
      - a report with no quote item and no file passes;
      - `options.request` of a non-string, non-null type throws `TypeError`.
    - **Each CLI path refuses an invented quote:** `timeline` (through `readScript`), `check` stage 1, and `render`.
    - **The hash:**
      - a `kit check` pass, then an edit to `request.txt`, gives a `render` refusal;
      - an explainer's hash does not change when a stray `request.txt` appears.
    - **`kit new`:** the new project has no `request.txt`, and the existing tree test at `kit.test.mjs:212-224` holds.
    - **Fixtures:**
      - `examples/report/request.txt` exists, and the example validates and passes `kit check` with it;
      - `tests/fixtures/report/fixture.mjs` gains a `request.txt`, and the tests that use it pass.
    - **All existing tests** pass: `node --test "remotion-template/tests/*.test.mjs"` from the OCU repo root.

## 2. Docs (OCU `skills/public/remotion/report-kit.md`)

- [x] 2.1 Make the three doc changes of design Decision 6. In `tests/test_remotion_image.py`, add new pins:
  - step 1 names `request.txt`;
  - "The script" states the copied-quote rule, the never-quote-a-computed-figure rule, and the stated-change rule.

  Verify with the static skill test, run in a clean clone:

  `uv run --no-project --with pytest --with-requirements computer-use-server/requirements.txt -- python -m pytest tests/test_remotion_image.py -q --import-mode=importlib`

  **Non-goals:**
  - an OCU tool-layer copy of the request;
  - eval changes;
  - re-running the evaluation.

Suggested fixture level: expanded - the report script contract and the model's workflow.
Minimal mergeable slice: atomic - check, hash, example, fixture and docs together, or the example and tests stop validating.
