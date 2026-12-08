## 1. Fixture

- [x] 1.1 Proposal, design, tasks, spec deltas; fixture review (revise twice, applied; the owner approved implementing after the second without another pass); `openspec validate ocu-sandbox-wake-retention --strict --no-interactive`.

## 2. Risk packs

Data loss, concurrency, auth, config, legacy compatibility, docs — see `design.md`. Not selected: schema (no migration), public browser API (no browser-facing route changes).

## 3. Evidence

- a. OCU pytest with an injected engine (the pattern the existing lifecycle tests use):
  - **Wake:**
    - a tool call on exited, created, paused, restarting and absent-with-metadata sandboxes ends running and runs the command; each case is red before the change;
    - seeded with the exact `.idle.json` an idle stop leaves behind, a sandbox woken one hour after the stop, by a tool call and by explicit Launch, is still running after `reap_idle` at wake + poll; red before the change;
    - recreation with a different token in the request headers does not put that token in the container environment;
    - dead, engine refusal, readiness timeout, legacy paused without evidence, a non-running conflict winner, and corrupt metadata each return their explicit error class with no deletion and no recreation;
    - `SandboxStopped` is gone from non-test code.
  - **Retention:**
    - an exited container is removed with its volume at `FinishedAt` + 30 days + 1 s, and `/data/<chat>/outputs` and `.meta.json` remain; at 30 days − 1 s it is kept;
    - a zero `FinishedAt` is aged from `Created`;
    - paused, running, restarting and dead containers are kept at any age;
    - an unparsable timestamp keeps the container;
    - a container restarted between the age check and removal is kept;
    - `retained_at` is written before `container.remove`;
    - a volume failure, or a simulated stop between container and volume removal, is completed on the next tick;
    - after retention, a tool call recreates the sandbox and sees the old outputs file.
  - **Config:** `SANDBOX_RETENTION_DAYS` of `abc`, `0`, `-1` or explicitly empty refuses startup; unset means 30.
  - **Delete:**
    - a missing or invalid token is refused, and `default`, `local:x` and `..` return 400, all before any engine or filesystem access;
    - a running sandbox ends with the container and volume gone and the chat directory holding only `.lifecycle.lock` and `.deleted`;
    - a second call returns all false;
    - an independent process holds the flock while a waiter has already passed `_open_file` and is blocked on the flock; the delete runs, and afterwards the waiter is refused with 410 `chat_deleted` and creates nothing. Launch, an outputs write and describe afterwards are refused the same way;
    - a delete for a chat whose directory never existed writes the tombstone, and a following first tool call is refused;
    - the lock file's inode is unchanged across the delete;
    - a volume error returns 500 `delete_failed`, and a retry completes.
- b. Mutation proof for: the idle refresh after launch, the revalidation before removal, the retention status filter, the tombstone check (including moving it before the flock, which must turn the independent-process test red), the tombstone write for a missing directory, and the token and canonical guard on delete.
- c. WebUI pytest with `TestClient` against the harness DB and the OCU client mocked:
  - each of the four paths schedules exactly the ids whose delete reported success, including internal children and folder contents;
  - a failing child delete and a folder route that fails after committing earlier folders schedule only the deleted ids;
  - an unauthorized (401/404) or failed delete schedules nothing;
  - an OCU error or timeout still returns success for the chat delete and logs a warning naming the chat id and not the token;
  - `ENABLE_OCU_WORKSPACE=false` makes no call;
  - the background task is held by a strong reference until done.
- d. WebUI `smoke/proxy/deny.hurl` gains `DELETE /ocu/internal/sandbox/<id>`, which is denied and never reaches OCU, run with `make smoke-proxy`. `make smoke` stays green.
- e. Real engine, run by the orchestrator on local Docker with the built `computer-use-server` image or the OCU harness:
  - a stopped sandbox wakes on a tool call;
  - inside the server process, `reap_idle(chat, now=time.time() + 31 * 86400)` removes the container and volume and keeps outputs, and the same call with 29 days keeps everything;
  - the delete route removes the container and volume, leaves the tombstone, and refuses a later launch with `chat_deleted`.

## 4. Implement

- [x] 4.1 (#697) OCU wake on use, idle refresh after every launch, server credentials on recreation, conflict-winner `LaunchFailed`, `SandboxStopped` removal, idle default 3 days and stale comments, with tests a (wake), docs, CHANGELOG.
- [x] 4.2 (#698) OCU retention + delete endpoint with tombstone + config + `auth_guard` canonical route, with tests a (retention, config, delete), b, docs, CHANGELOG, decision record (the record lands in the WebUI repo with 4.3).
- [x] 4.3 (#699) WebUI cleanup seam and hooks, `smoke/proxy/deny.hurl` case, `constraints.yaml` OCU pin moved to the 4.2 merge, tests c and d.
- [ ] 4.4 Package: OCU `NETWORK-HARDENING.md` gets the retention and deletion runbook text (including the manual orphan-volume listing); DEPLOY-AGENT.md gets the wake behavior, the 3-day idle default, `SANDBOX_RETENTION_DAYS`, what deletion removes, and the manual orphan-volume check.
