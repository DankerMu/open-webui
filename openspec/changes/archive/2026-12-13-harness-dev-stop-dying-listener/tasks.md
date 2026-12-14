## Facts found before the work (2026-12-13, `main` `c48f7f3253`)

- **`stop_one`** (`scripts/dev-bg.sh:106-132`):
  - If the pidfile names an owned group leader, it kills that group (`:115`) without waiting, then removes the pidfile.
  - The sweep (`:122-128`) calls `classify "$port"` and breaks when `owned_pids` is empty. Otherwise it signals `owned_pids` (SIGKILL from the tenth round) and sleeps 0.5 s, for at most 20 rounds.
  - Then `name_foreign` (`:129`) prints `<name>: leaving running: foreign listener on …` for each `foreign_pids` entry. `stop_one` fails loud (`:130`, exit 1) if `owned_pids` is non-empty, and otherwise prints `<name> stopped …` (`:131`).
- **`classify`** (`:84-91`) splits the scan's pids into `owned_pids` and `foreign_pids` with `owned()` (`:32-40`). `owned()` reads one process's working directory with `lsof -p <pid> -d cwd`. A pid that is exiting, or already gone, has none, and reads as foreign.
- **The scan** (`listeners`, `:58-82`) is `netstat -anv -p tcp` on Darwin and `lsof -tiTCP:<port> -sTCP:LISTEN` elsewhere. The socket table can list a row whose process has already gone.
- **`start`'s preflight** (`:139-142`) uses the same `classify` and `name_foreign`. It is not changed: once `stop` returns only after its dying rows are gone, a following `start` does not see them.
- **The guardrails, section 10** (`scripts/test-guardrails.sh:250-557`):
  - **Stand-ins.** `start_standin CWD [fork]` (`:284-292`) starts a Python HTTP stand-in leading its own process group. A stand-in in `$wt/.run/owned` is owned; one in `$foreign_dir` is foreign.
  - **`devbg`** (`:308-312`) runs `dev-bg.sh` with chosen ports and an optional `devbg_path`.
  - **Darwin** uses a fake `netstat` driven by `netstat_table` (`darwin_fakes`, `:324-349`).
  - **The other systems** use the existing `$fake_lsof` (`:486-493`, used by 10i and 10k). It hands `-p` calls to the real `lsof`.
  - **`running PID`** (`:302`) tells a live process from a gone or zombie one by `ps -o stat=`. The stand-ins are children of the guardrail shell, so a killed one is a zombie until it is reaped, and `kill -0` still succeeds on it.
  - **`stop` stops the frontend first, then the backend.** On Darwin `netstat -anv -p tcp` takes no port, so the frontend's scans also read the fake table.
  - **CI.** The guardrails run on `ubuntu-24.04` (`.github/workflows/agents-md-liveness.yml:31`). They are triggered weekly, on `pull_request` touching `scripts/**`, and on `workflow_dispatch` (`:5-10`), so this PR's run gives the Linux evidence.
- **The socket-table scan's decision record** (`docs/decisions/implemented/testing/2026-12-11-dev-bg-listener-scan-socket-table.md:39-40`) says this fix is still open (1143). It also says that a row of an inherited socket reads as foreign with exit 0, which changes for a row naming a remembered creator.
- **The file's size.** `scripts/test-guardrails.sh` has 799 lines. `make lint-scoped` sizes only `.py`, `.ts`, `.js`, `.cjs`, `.mjs` and `.svelte` files (`scripts/lint-scoped.sh:114-117`), so no line cap applies to it.

## 1. Wait for, and never name, a dying listener `stop` owned

- [x] 1.1 **Test first, shown red.**
  - **The case.** Add one case to section 10 of `scripts/test-guardrails.sh`, named "dev-bg stop waits for its own dying listener and names nothing foreign (10n)".
  - **The setup.** An owned stand-in (`start_standin "$wt/.run/owned"`) leads its group. It sits in the backend slot: its pid goes to `.run/backend.pid`, and the port the fake rows name is passed as `BACKEND_PORT`. `stop` handles the frontend first. Its slot gets an idle port, so on Linux its scans never meet the fake rows.
  - **The fake scan.** It is a new mode of the existing fakes, driven by environment variables (the stand-in's pid, the fake port, a state directory under `$tmp`).
    - **On Darwin**: a new `netstat_table` value of the existing fake `netstat`.
    - **Elsewhere**: a mode of the existing `$fake_lsof`, answering port-wide calls on the fake port. `-p` calls keep going to the real `lsof`. No parallel fake is added.
  - **What the fake reports.** It judges the process with `running()`'s `ps -o stat=` test, not with `kill -0`.
    - While the stand-in runs, the fake lists its pid on the fake port.
    - On the first scan after the process is gone, it lists the pid once more and writes a `post-exit` marker.
    - On the next scan it lists nothing and writes a `drained` marker.

    The stand-in's real port is not used, so the stand-in is found only through the fake scan; `owned()` reads its working directory by pid.

  - **The asserts**:
    - exit 0;
    - no `foreign listener` line;
    - the `backend stopped` line;
    - the stand-in's group is gone;
    - both markers exist when `stop` returns. The `drained` marker proves that `stop` waited past the post-exit row.
  - **Red before the change.** The unchanged `stop_one` names the dying pid foreign. Show this in `.run/queue/1143/red.log` on Darwin.
  - **A scan before the kill does not turn it green.** The pre-kill scan sees the process alive, so it does not consume the post-exit scan. Prove this with a temporary mutant that only adds `classify "$port"` before the kill: log it as `mut-prescan.log`, then revert it.
  - **Deviation from the issue's acceptance criterion: no `start` afterwards.** The guardrail does not run `dev-bg.sh start`.
    - **Why.** Once the fake has drained, every later scan is empty, and running `start` would bring up the real stack.
    - **What covers it instead.** The criterion protects one property: `stop` returns only after its dying rows are gone. The `drained` assert proves that property, and the macOS cycles in 1.4 add field evidence.
    - **In the PR.** It is listed there as a deviation.

- [x] 1.2 **The change, in `stop_one` only.**
  - **Remember right before the kill.** This happens only in the owned-leader branch, just before `kill -- "-$pgid"`: `classify "$port" && remembered="$owned_pids" || scan_rc=2`. The group is still killed and the pidfile removed. After the pidfile handling, `[ -z "$scan_rc" ] || return 2`.

    The no-pidfile and stale-pidfile paths do not scan before the sweep. So 10a, 10a2, 10c, 10f, 10j and 10k run exactly as today, and `openspec/specs/harness-dev-listeners/spec.md:40` still holds.

  - **Remember in the sweep.** Each round adds that round's `owned_pids` to the remembered set before signalling them.
  - **Split each round's foreign pids.** A foreign pid in the remembered set is dying; any other is foreign.
    - Only `owned_pids` are signalled, as now.
    - The loop continues while `owned_pids` or the dying set is non-empty.
    - The existing round limit and SIGKILL escalation (owned pids only) are unchanged.
  - **After the loop**:
    - `name_foreign` prints only the foreign pids that were never remembered;
    - a remaining owned or dying pid fails loud with `port <port> still held by pid(s) …`, listing both, and exit 1;
    - otherwise the existing `stopped` line.
  - **The new variables** (the remembered set, the dying set, `scan_rc`) are `local`.
  - **Nothing else changes**: not `classify`, `owned()`, `listeners()`, `start` or `status`.

- [x] 1.3 **Decision record.**
  - Add `docs/decisions/implemented/bug-fix/2026-12-13-dev-bg-stop-remembers-owned-listeners.md` per `docs/decisions/README.md`. Its Alternatives section records the issue's option 2 (a timed recheck) and option 3 (dropping gone pids in `listeners()`), with their reasons.
  - Update `docs/decisions/implemented/testing/2026-12-11-dev-bg-listener-scan-socket-table.md:39-40` in place, and link the two records to each other.
- [x] 1.4 **Gates and evidence.**
  - `make test-guardrails`: every section 10 case passes, including 10a, 10a2, 10c, 10d, 10f, 10j and 10k. The new case passes three times. Linux evidence comes from this PR's guardrail run in `agents-md-liveness`.
  - **Ten macOS cycles**: ten back-to-back `bash scripts/dev-bg.sh stop` then `bash scripts/dev-bg.sh start` cycles, logged to `.run/queue/1143/cycles.log`. None prints `foreign listener` or `refusing to start`, and each exits 0.
  - `make dev-stop` at the end, with no listener of this checkout left.
  - `make doc-gate` and `make decisions-verify`.

## Risk packs

- **Concurrency / ordering**: selected. The race between the group kill and the scan is reproduced deterministically by the state-keyed fake scan.
- **Shared state**: selected. A port can be taken by another process at any moment.
  - **A remembered pid reused by a foreign listener within the wait** is not named foreign. It is waited for, and fails loud with `still held` after 10 s. This follows from option 1, and it fails loud, never silently.
  - **A pid never classified as owned** is named foreign as before (10a).
- **Auth, persistence, migration**: not selected; none of them is touched.
