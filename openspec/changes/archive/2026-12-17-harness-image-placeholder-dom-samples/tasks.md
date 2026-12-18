## Facts (2026-12-17)

- **The case.** `e2e/ocu-image-placeholder.e2e.ts:162-191` sends at `:166`, asserts one group header (`#messages-container div[role="button"][aria-expanded]`, `:169-171`), then runs `expectRunningCard` (`:92-104`). The stub answers the image call after 8 s (`scripts/ocu-stub.py:50`).
- **The DOM it reads.**
  - A group header has `role="button"` and `aria-expanded` (`ConsecutiveDetailsGroup.svelte:206-213`).
  - A lone tool-call row has `role="button"` without `aria-expanded` (`ToolCallDisplay.svelte:213-218`).
  - A lone reasoning block's toggle is a `<button>` with `aria-expanded` (`Collapsible.svelte:74-77`).
  - The card is `[data-cy="image-generation-placeholder"]`, and an image is `[data-cy="image"]`.
  - **Rendered only while open.** A collapsed group renders its slot (the tool row and the thinking block) only while open (`ConsecutiveDetailsGroup.svelte:326-332`).
  - **An active call shimmers**: `ToolCallDisplay.svelte:221` (`isActive`) and `ConsecutiveDetailsGroup.svelte:250` (`hasActiveToolCalls`).
  - **Ungrouped, a running call renders its own card** (`ToolCallDisplay.svelte:168`, `:391`).
  - **Other buttons that carry `aria-expanded`.** `StatusHistory.svelte:33-36`, `Citations.svelte:169` and `UserMessage.svelte:350` also render a button with `aria-expanded`. The first two carry an `aria-label`; `Collapsible`'s button does not.
  - **The stop button** reads `button[aria-label="停止"]` (used at `:198`).
- **The evidence copy.** `failed_case_files` (`scripts/verify-ui-ocu.py:381-391`) selects each failed case's `test-failed-*.png`, `error-context.md` and `wire-rows.json`. `retain_failed_cases` redacts the text files against the run's secrets. `scripts/test_verify_ui_ocu_repeat.py` loads the script as a module (`:9-11`).
- **The precedent.** `e2e/ocu-resource-fixtures.ts:205-213` writes `wire-rows.json` with `test.info().outputPath` inside its own `try`, and on a failed write only appends `(…not written: <name>)` to the error it throws. The side-effect-free `e2e/ocu-wire-rows.ts` has its paired Vitest file `e2e/ocu-wire-rows.test.ts`, because `e2e/**/*.test.ts` is a Vitest root.
- **The decision record** `docs/decisions/implemented/testing/2026-10-22-browser-failure-evidence-redaction.md:24` lists the copied text files.
- **The repeat runner.** `make verify-ui-ocu-repeat SPEC=ocu-image-placeholder.e2e.ts REPEAT=n GREP="collapsed group"`. Keep `REPEAT` at 14 or less: about 15 sign-ins in 3 minutes hit the sign-in limit (#1189).

## 1. Sample the case's DOM and keep the samples on failure

- [x] 1.1 **Tests first, shown red.**
  - **`e2e/ocu-dom-samples.test.ts`** covers the pure collapse function. Consecutive identical samples become one range, carrying the first and last time and the count of samples. A change in any field starts a new range. An empty input gives `[]`. It is red because the module is missing.
  - **A case in `scripts/test_verify_ui_ocu_repeat.py`.** In a temporary `test-results` tree, a failed case directory holding `test-failed-1.png`, `error-context.md` and `dom-samples.json` makes `failed_case_files` select all three. It is red because the name is not yet selected.
  - Log the red runs to `.run/queue/1132/red-unit.log` and `.run/queue/1132/red-py.log`.
- [x] 1.2 **The module** `e2e/ocu-dom-samples.ts` exports two things.
  - **The pure collapse function.**
  - **`sampleMessages(page)`.** It records `startedAt` (epoch milliseconds) once. Then it runs a serial loop: evaluate, then wait 250 ms, then evaluate again. It is not a `setInterval`, so evaluations never overlap. Each sample holds `t` (milliseconds since the start) and these counts, all scoped to `#messages-container`, and each selector is written in the module with a comment citing its component line:
    - `group`: `div[role="button"][aria-expanded]`, plus `expanded`, the list of their `aria-expanded` values;
    - `placeholder`: `[data-cy="image-generation-placeholder"]`;
    - `toolRow`: the tool-call row, by the most specific selector `ToolCallDisplay.svelte`'s markup offers (`:213-218`). It must exclude the group header;
    - `reasoning`: `Collapsible`'s toggle, `button[aria-expanded]:not([aria-label])`, inside the reply (`#response-content-container`, so `UserMessage`'s button is excluded);
    - `shimmer`: `.shimmer`;
    - `image`: `[data-cy="image"]`;
    - `stop`: whether the page shows `button[aria-label="停止"]`.

    It returns `{ stop() }`. `stop()` ends the loop, awaits the evaluation in flight, and resolves to `{ startedAt, ranges }`.

  - **A sample that throws**, for example because the page closed, is recorded as `{ t, error: <the first line of the error message, at most 200 characters> }`. The loop goes on.

- [x] 1.3 **The case.** It calls `sampleMessages(page)` just before `send` at `:166`, and runs the body that follows in `try`.
  - **`finally`** always awaits `sampler.stop()`, on success too, so no evaluation is still running when the body returns.
  - **On a failure,** `catch` writes `JSON.stringify(samples, null, 2)` to `test.info().outputPath('dom-samples.json')` in a `try` of its own, as `e2e/ocu-resource-fixtures.ts:205-213` does. A failed write throws a new error whose message is the original's plus `(dom samples not written: <name>)`, with the original as its `cause`, as `e2e/ocu-resource-fixtures.ts:214` does. Otherwise the original error is rethrown.
  - **On success,** nothing is written.
  - No assertion changes.
- [x] 1.4 **The evidence copy.** `failed_case_files` adds `'dom-samples.json'` to its text names, so it is redacted like `wire-rows.json`. Then:
  - update the decision record's list (`:24`) in place, with the date and (#1132);
  - update `openspec/specs/ocu-browser-failure-evidence` through this change's delta.
- [x] 1.5 **A forced failure proves the path, with a positive control.**
  - **The mutant.** Temporarily change the case's `expect(group).toHaveAttribute('aria-expanded', 'true')` (`:180`) to expect `'false'`. The group then stays open for the 20 s timeout, so the thinking toggle and the tool row are in the DOM across the 8 s call.
  - **The run.** `make verify-ui-ocu-repeat SPEC=ocu-image-placeholder.e2e.ts REPEAT=1 GREP="collapsed group"`.
  - **Show** that `.run/ui-evidence/workspace-ui-*/test-results/<case>/dom-samples.json` exists, has a `startedAt`, and has ranges whose counts change over time. At least:
    - `group: 1` with `expanded` changing from `false` to `true`, and `toolRow: 0` while it reads `false`, which shows that the tool-row selector does not count the group header;
    - `placeholder: 1` and `shimmer` above 0 while the call runs;
    - `toolRow` and `reasoning` above 0 once open;
    - finally `image: 1` and `placeholder: 0`.
  - **It holds no secret value.**
  - **Log** it to `.run/queue/1132/forced.log`, revert, and show that `git diff --exit-code` is clean for that line.
- [x] 1.6 **Gates**:
  - `make test-frontend` (the new Vitest file);
  - `make test-verify-ui-ocu-repeat`;
  - `make lint-scoped`, `make anti-drift`, `make fmt-check`;
  - `make verify-ui-ocu-repeat SPEC=ocu-image-placeholder.e2e.ts REPEAT=3 GREP="collapsed group"`;
  - `make verify-ui-ocu`;
  - `make doc-gate`, `make decisions-verify`.

Estimated diff: about 120 lines.

## Not in scope (reported)

- The flake itself: (#1132) stays open.
- The sign-in rate limit on long repeat runs: (#1189).
