## 1. Listener scan from the socket table on Darwin

Read `design.md` first: the table's layout, the match, the parse, the shell contract and the sibling surfaces are stated there.

- [x] 1.1 Probes, before any change, each stop-and-report.
  - With the stack up (`make dev-bg`): for the backend port and the frontend port, the pid `netstat -anv -p tcp` names equals the pid `lsof -w -nP -tiTCP:<port> -sTCP:LISTEN` lists; quote both rows (vite may bind `::1` only; uvicorn binds `127.0.0.1`). A mismatch stops the work: the design rests on dev-bg's servers binding in the process that keeps the socket. The machine-wide pid sets are not expected to be equal (`design.md`, "What netstat's pid means").
  - The header: its text, and the number of tokens after `process:pid`.
  - The design's `awk` program on the live table: for a port in use, for a free port, and for a port whose digits end another listening port.
- [x] 1.2 `scripts/dev-bg.sh`.
  - `listeners()` branches on `$OSTYPE` (`darwin*`). Darwin: the table captured, its exit code checked, then parsed with the design's `awk` program; the three failure messages of the design, each returning 2, the table never echoed. Other systems: today's `lsof` line and its failure check (`:52-53`), byte for byte.
  - The output keeps its contract: digits and newlines only, possibly nothing.
  - The requirement check (`:14-19`): `lsof` first with its message; then on Darwin `dev-bg: '<cmd>' requires netstat to list a port's listeners on macOS`. `stage` and `logs` need neither.
  - Comments that call the scan `lsof` are corrected (`:16-17`, `:48-49`, `:66-68`, `:138`). `owned()` and every other function are unchanged.
- [x] 1.3 `scripts/test-guardrails.sh`, section 10, test first. Darwin-only cases call `skip` (`:62`) on other systems, with a reason saying "Darwin only".
  - **No port-wide `lsof` (new, Darwin only).** An `lsof` stand-in on `devbg_path` writes a marker for any call without `-p` and then runs the real tool for every call, so that on the unchanged script only the marker differs. `stop` with a foreign stand-in and `status` end as cases 10a and 10e expect, and the marker is absent. Red on the unchanged script: `:52` passes no `-p`.
  - **A canned table (new, Darwin only).** A fake `netstat` prints the macOS header with one more column appended, so that a fixed offset of 8 misses the field, and rows such that each protocol's row is the only source of some asserted pid: for one stand-in two `tcp6` rows, on `::1.<port>` and on `fe80::1%lo0.<port>`, under a name holding spaces and a colon in its last token (`Code Helper (P:u:<pid>`); for a second stand-in one `tcp46` row on `*.<port>`; no `tcp4` row for either (the cases on the real table cover `tcp4`); and, under a third pid, the decoys: a row on port `1<port>`, a row on port `<port>0`, and a `TIME_WAIT` row on `<port>`. The fake reads the stand-in's pid and port from exported variables at run time, as the fake `lsof` reads `garble_port` (`:445`, exported at `:462`), and is put first on `devbg_path` like the fake `lsof` (`:449`). Each row carries the tokens of a real row after `name:pid` and one more for the appended column, so that only the offset the header gives (9) lands on that field. The table names the stand-in on an idle port, not the one it holds: otherwise the unchanged script's real scan would find it and the case could not go red. Pass: for each of the two stand-ins exactly one line of the output holds `foreign listener on port <port>, pid <pid> ` (`grep -cF` gives 1), and no line holds the decoys' pid.
  - **10i and 10k** fake the scan through `lsof` today (`:438-449`). On Darwin they use a fake `netstat`: 10i, the header only, gives `health: listener on <port> is not this checkout's`; 10k, the header and a `LISTEN` row on `127.0.0.1.$garble_port` whose `name:pid` field has no colon and digits, gives exit 2 and `netstat failed on port`. A third variant: a valid table and exit code 1 gives exit 2. A fourth: a title and a header without `process:pid` gives exit 2 and `no process:pid column`, under `stop` and under `status` (which must not print `health: OK`). 10k and its variants run `stop`, as 10k does today (`:463`). On other systems both cases keep the fake `lsof`.
  - **10g.** The case without `lsof` is unchanged and still asserts that `lsof` is named. A second path, Darwin only, links the tools of `:400` and `lsof` and `awk`, not `netstat`: exit 2, `requires netstat`, the owned pid alive, the pidfile kept.
  - **The cost bound** (`:326`): on Darwin it times one `netstat -anv -p tcp`; elsewhere the `lsof` scan as today.
- [x] 1.4 Documents.
  - A decision record `docs/decisions/implemented/testing/2026-12-11-dev-bg-listener-scan-socket-table.md`.
  - `AGENTS.md:131` (303 of 307 bytes) keeps its sentence and gains a continuation line: " It needs `lsof` for the working directory, and on macOS `netstat -anv -p tcp` for the listeners of a port (#1139)."
  - `AGENTS.md` § Important Development Notes, entry 8: "8. 2026-12-11 — On macOS dev-bg reads a port's listeners from `netstat -anv -p tcp`: a port-wide `lsof` reads every descriptor of every process and hung for minutes behind one holding files on a slow network share (#1139)."
  - Both `AGENTS.md` edits need the owner's acceptance before merge.
- [x] 1.5 Evidence.
  - `make test-guardrails` on Darwin: the new cases red on the unchanged script, green after; every existing case still passes; the case names and the summary line quoted.
  - The `Guardrail self-test` job on Linux: passes, with the Darwin-only cases quoted as SKIP lines by name. The job is advisory.
  - `make dev-bg`, `make dev-status`, `make dev-stop` in a row with their output, `frontend ready` among it; and `make dev-bg` once with the marker stand-in on the path, the marker absent, which covers the readiness loops.
  - The wall time of `make dev-status` and of one scan before and after, as information: the slow scan is intermittent and is not the proof.
  - One `make verify-ui`; `make doc-gate`; `make decisions-verify`.

Estimated diff by CI's formula: about 160 lines (`dev-bg.sh` 30, `test-guardrails.sh` 100, the decision record 30, `AGENTS.md` 3). `test-guardrails.sh` has 709 lines and is expected to grow by about 80, to about 790; no gate limits a shell script's length (`lint-scoped.sh` skips `*.sh`), so crossing 800 is a review finding, avoided by keeping the Darwin fakes in one helper.

## Risk packs

- Public API / CLI / script entry: selected — the exit codes and messages of `dev-bg.sh start|stop|status`. Covered by the existing cases of section 10 and the new failure cases.
- Config / project setup: selected — `netstat` becomes a requirement on Darwin. Covered by the second path of 10g.
- Error handling / rollback / partial outputs: selected — an unreadable table must never read as a free port. Covered by 10k, its exit-code variant and 10g.
- Legacy compatibility / examples: selected — Linux keeps the `lsof` scan byte for byte; CI runs it.
- Documentation / migration notes: selected — `AGENTS.md` names the tools the harness needs. Covered by 1.4 and `make doc-gate`.
- Concurrency / shared state / ordering: not selected — one synchronous call replaces another.
- Auth / permissions / secrets: not selected. Listeners of other users become visible with their pids and are named as foreign; only owned pids are ever signalled, as before.
- Every other pack: not selected.

Non-goals: a deadline around the queries (issue #1139 keeps it); the Linux path; the per-process working-directory query.

Must preserve: every case of section 10; the messages `foreign listener on port …`, `health: listener on <port> is not this checkout's`, `stale pidfile`; exit codes 0, 1 and 2 as today; `stage` needs neither tool; on Linux nothing changes.

Review focus: no port-wide `lsof` on Darwin, the guardrails' own `:326` included; a parse that fails closed; the port match anchored; pids unique; `netstat` never piped; the Linux lines unchanged; each fake reaches the code it means to test on both systems.
