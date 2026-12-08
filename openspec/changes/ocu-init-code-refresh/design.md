# Design

## Context

- `init.sh` today has four parts, in order:
  1. sanity checks;
  2. the marker gate, which exits 0;
  3. a readiness wait and sign-in or sign-up, which writes the auth file;
  4. the installs and settings, then the marker.

  The installs are already create-or-update: the tool at `:208-235`, and `install_function` at `:139-167`.

- WebUI 0.11.3 handlers, as the issue checked them:
  - The tool update writes `name`, `content`, `meta` and `specs`. Its access grants are written only when the form carries them, and init's payload does not.
  - The function update writes `name`, `content`, `meta` and `type`. `FunctionForm` has no `valves`, `is_active` or `is_global`.

  So a content-only update cannot touch Valves, grants or toggles. It does reset `name` and `meta.description` to the shipped values.

- `run-init.sh` rewrites the `DEFAULT_MODELS` line and inserts the model check before the marker section. Both anchors must still occur exactly once.

## Decisions

1. **Move the marker check after sign-in, and branch on it.**
   - `REFRESH=1` when the marker exists.
   - The readiness wait and the auth file always run.
   - A refresh only signs in, and never tries sign-up: both stacks disable signup. A failed sign-in exits 1.
   - The secrets rules of `ocu-init-secrets` apply unchanged: stdin bodies, the `-H @file` header, and the trap cleanup.
2. **Refresh mode is a top-level block that ends in `exit 0`, before the tool-install section of the first init.** The first-init code below it stays at the top level, unindented and textually unchanged where possible. So `run-init.sh`'s two anchors still occur exactly once, and its model check, inserted before the marker section, runs only on a first init. A refresh never calls `GET /api/models`, the Valve, access or toggle endpoints, or `configs/models`.
3. **Existence comes from the admin lists.** In a refresh, `GET /api/v1/tools/` and `GET /api/v1/functions/` give the existing ids. Both paths keep their trailing slash. A failed or unparsable list read exits 1. A missing object is one whose id is not in the list. A failed `GET …/id/{id}` is never read as "missing", because real WebUI answers 401 for a missing function.
   - **Existing object:** a content-only update (the existing update calls), whose failure exits 1, naming the object.
   - **Missing object:** created, then given its first-install follow-up.
     - Tool: Valves and the public grant.
     - `computer_use_filter`: its Valves, then `enable_global_function`.
     - Other filters: `enable_global_function`.
   - **Follow-up failure:** the run deletes the object it just created, with `DELETE …/id/{id}/delete`, and exits 1. The next run therefore creates it again and retries the follow-up.
     - A delete counts as done only when it returns 2xx with the JSON body `true`. Both handlers answer `false` with 200 when nothing was deleted.
     - A failed or `false` delete is reported, naming the object and telling the admin to delete it by hand, and the run exits 1.
     - A signal between a create and its follow-up still leaves the object without its settings. This gap is accepted: the run exits non-zero.
   - The run ends with `[init] Refreshed tool and filter code; first-init settings kept.` and exit 0. The marker is untouched.
4. **`org_prompt_filter`.**
   - With `OCU_ORG_PROMPT_FILTER=install`, both modes treat it like the other filters.
   - Unset:
     - a **first init** behaves exactly as today: no call at all, which the tests at `:800` and `:810` pin;
     - a **refresh** updates its content only when its id is in the functions list. It never creates it and never changes `is_active` or `is_global`.
5. **Fail loud.** In a refresh, a failed sign-in, list read or content write exits 1, naming what failed, and the marker stays. A password changed in the UI therefore makes every run fail until it is set back to the runtime value.
   - The production `up.sh` does not wait on the one-shot (`depends_on: service_started`), so services still start. The docs add an init exit check to upgrade step 7.
   - Eval `start.sh` waits on the one-shot (`docker wait`) and fails.
6. **The tool payload builder moves into a helper above the refresh block,** so both modes use one copy.
7. **The tool's create and update calls** are bare `curl` commands under `set -e` (`init.sh:225`, `:231`). They exit 22 with no message. Both modes now fail explicitly with `[init] ERROR: Could not install tool ai_computer_use.` and exit 1.

## Risks / Trade-offs

- The refresh resets the tool's and filters' `name` and `meta.description` to the shipped values. Admin renames are lost. This is accepted: the issue lists it.
- Every start now needs WebUI ready and the admin credentials valid.
- A deployment whose stored tool was edited by hand in the UI loses those edits on the next start. That is the point of the change.
- An object an admin deleted comes back, active and global for filters, on every start. The docs say: switch a filter off, do not delete it.
- A rollback to a release before this change keeps the newer stored tool and filter code, because the old initializer skips. The rollback docs say so.

## Migration Plan

- There is no data migration. The first start after the upgrade refreshes the code.
- Releases before this one still need the manual #590 re-run. The docs say so.
