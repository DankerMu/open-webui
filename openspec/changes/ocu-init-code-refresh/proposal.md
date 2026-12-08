# Proposal

Issue: #945. The code lives in the OCU repo (`DankerMu/open-computer-use`), at `main` `c061fb0`.

## Why

`openwebui/init.sh` exits before it signs in once the marker `/app/backend/data/.computer-use-initialized` exists (`init.sh:64-69`). An upgrade by the documented path (`release.py import` → `recovery.py retarget` → `deploy/up.sh`) replaces the images and the `openwebui/` source mount. The WebUI database, however, keeps the tool and filter `content` from the first init. Fixes to `computer_use_tools.py` or to the filters (#935, #938) therefore never reach an already-initialized deployment unless someone deletes the marker. That manual re-run also re-seeds every Valve, re-enables switched-off filters and rewrites the model defaults. The eval stack showed the stale tool on 2026-11-27.

## What Changes

- `init.sh` signs in on every run. On every run it also writes the shipped `content` of `ai_computer_use`, `computer_use_filter` and `video_production_filter`. It writes the shipped `content` of `org_prompt_filter` when `OCU_ORG_PROMPT_FILTER=install`, or, in a refresh, when that filter is already installed.
- **When the marker exists, the run is a refresh.** An object that already exists gets a content-only update. A refresh leaves alone:
  - Valves;
  - the tool's access grants;
  - a function's `is_active` and `is_global`;
  - `DEFAULT_MODEL_PARAMS` and `DEFAULT_MODELS`.

  An object that a refresh has to create gets its first-install settings, so that a filter added in a later release does not stay inert.

- **When the marker is absent, the run is a first init, unchanged from today:** create or update, then seed the Valves, set the grant and toggles, write `DEFAULT_MODEL_PARAMS`, and write the marker.
- **A failed sign-in or a failed content write fails the run with exit 1.** The repo's fail-loud rule applies. An admin password changed in the UI now fails every run, not only a manual re-run.
- **Docs** say that code is refreshed on every run, and that the marker gates only the first-init settings:
  - the `init.sh` header;
  - `docs/INSTALL.md`;
  - `README.md`;
  - `NETWORK-HARDENING.md` (the upgrade step 7 pointer and the #590 section);
  - the `deploy/eval/start.sh` comment.

## Capabilities

- New: `ocu-init-code-refresh`.

## Impact

- **OCU files:**
  - `openwebui/init.sh`;
  - `tests/deploy/test_init_wrapper.py`;
  - the docs named above.

  `deploy/production-like-test/init/run-init.sh` keeps its two text anchors, the `DEFAULT_MODELS` line and the marker section. Both stay in the first-init part.

- **No WebUI code change.**

## Fixture level

Expanded, as the issue suggests (p1). The change alters the initializer that production runs on every `up.sh`, and when it touches admin-set state.
