# Tasks

## 1. Initializer refresh (OCU `openwebui/init.sh`)

- [x] 1.1 Restructure `init.sh` as design Decisions 1–5 describe, and update its header comment. `run-init.sh` stays unchanged, and its two anchors still occur exactly once.

  **Required evidence** (issue #945):
  - **Risk packs:**
    - State preservation: Valves, grants, toggles and models configuration are untouched in a refresh.
    - Failure handling: the run fails loud, and the marker stays.
    - Secrets: the `ocu-init-secrets` rules hold on the refresh path, and no secret is in `curl` argv.
    - Compatibility: first init is unchanged, and so are the `run-init.sh` anchors.
    - Documentation.
  - **Tests** in `tests/deploy/test_init_wrapper.py`, against its fake WebUI. Each new or changed case fails against `c061fb0`.
    - **Fake WebUI changes:**
      - it answers a missing function's `GET …/id/{id}` with 401, as real WebUI does;
      - it serves `GET /api/v1/tools/` and `GET /api/v1/functions/`;
      - it serves the two `DELETE …/delete` routes;
      - it gets failure modes for each new call.
    - **The second-run cases** (today at `:608` and `:873`) now assert a refresh, with `PRIMARY_CHAT_MODEL` set:
      - every stored content equals its shipped file;
      - there is no Valve, access, toggle, `configs/models` or `GET /api/models` call;
      - the marker stays, and the run exits 0 with the `Refreshed` line.
    - **Changed code:** the stored tool and filter content is set to stale bytes before the second run. Afterwards each equals its shipped file.
    - **Admin state:**
      - Before the second run, the following are changed: the tool Valves, the filter Valves, the tool grants, and `video_production_filter`'s `is_active` and `is_global`.
      - Afterwards they are unchanged. The request log shows only `GET /api/version`, signin, the two list reads, and update calls.
    - **Created on refresh:**
      - The marker is present and `video_production_filter` is absent. Afterwards it exists, active and global.
      - The same, but the toggle returns 500. The run exits 1 and the filter was deleted. A rerun creates it, active and global.
      - The same, but the delete then answers 200 with body `false`. The run exits 1 and names the filter.
    - **Company prompt filter:**
      - unset, first init: no call at all. The existing `:800` and `:810` cases are unchanged.
      - unset, refresh, the filter exists and is switched off: its content is refreshed, and it stays off.
      - unset, refresh, the filter is absent: it is not created.
      - `install`, refresh: refreshed, and kept active.
    - **Refresh failures**, each exiting non-zero with the marker still present and no secret in the output:
      - sign-in fails;
      - the functions list returns 503;
      - the tools list returns 503;
      - the tool update returns 500;
      - a function update returns 500.
    - **Tool write failure on first init** exits non-zero without a marker.
    - **Secrets:** the argv and signal tests also run on the refresh path, with the marker present. No `curl` argument holds the password, MCP key or token, and the auth directory is removed.
    - **Unchanged:** every existing first-init test still passes, including the `run-init.sh` anchor tests.
  - **Commands** (OCU repo root):
    - `uv run --no-project --with pytest -- python -m pytest tests/deploy/test_init_wrapper.py -q`
    - `bash -n openwebui/init.sh`
    - `shellcheck openwebui/init.sh`, if installed
  - **Non-goals:**
    - the Valve-seeding policy;
    - the `DEFAULT_MODELS` and `DEFAULT_MODEL_PARAMS` writes;
    - `remove-wrapper-model.py`;
    - a back-fill note for #935 and #938.

## 2. Docs (OCU)

- [x] 2.1 Update every text that describes the marker as gating code delivery, or that states the old `org_prompt_filter` rule:
  - the `init.sh` header and `:44-47`;
  - `docs/INSTALL.md:40`;
  - `README.md:314`;
  - `deploy/eval/start.sh:70-73`;
  - in `deploy/production-like-test/NETWORK-HARDENING.md`: upgrade step 7, the `:402-403` org-filter lines, the #590 section (`:423-484`, including `:427`), and the rollback paragraph.

  They must say:
  - code is refreshed on every `open-webui-init` run;
  - the marker gates only Valves, the grant, the toggles and the model defaults;
  - switch a filter off, do not delete it, because a deleted one comes back;
  - a UI-changed admin password fails every run;
  - releases before this change still need the manual #590 re-run;
  - a rollback keeps the newer stored code.

  Upgrade step 7 adds:
  - `docker wait <project>-open-webui-init`, which blocks until it exits, as eval `start.sh` does. It must print 0.
  - A check that its log has the `Refreshed` line, or `Done!` on a first init.

  Verify that no text still says that later runs change nothing:

  `git grep -n -i "skips\|Already initialized\|runs once\|without changes\|prevents re-running\|changes an installed copy"` over the changed files. Every hit is read: a correct sentence about first init may match.

Suggested fixture level: expanded - production initializer behaviour on every start, admin-set state.
Minimal mergeable slice: atomic - the restructure, its tests and the docs.
