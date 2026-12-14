---
id: 2026-12-11-dev-bg-listener-scan-socket-table
title: On macOS dev-bg reads a port's listeners from the socket table
kind: testing
status: implemented
date: 2026-12-11
supersedes: none
references: issue 1139; issue 667; issue 1143; openspec change harness-listener-scan
---

# On macOS dev-bg reads a port's listeners from the socket table

## Problem

`scripts/dev-bg.sh` asks which processes listen on its two ports, up to 21 times per port in `stop` and once a second while `start` waits for readiness. It asked `lsof -w -nP -tiTCP:<port> -sTCP:LISTEN`. `lsof` answers a question about one port by reading every open file of every process.

On 2026-12-11 that call hung five times in one day, for minutes, in a state no signal ends. One unrelated process on the machine held about 46,000 open files, some on a network share; while the share was busy the scan took 2 to 11 seconds and at times blocked in the kernel for more than ten minutes. With that process excluded the scan took 0.06 s. Every `make dev-*` target, and through them `make verify-ui` and `make smoke`, depended on what other programs had open.

## Decision

On Darwin the scan reads `netstat -anv -p tcp`, which prints the socket table with a `name:pid` field per socket and touches no file (about 0.00 s under the same load). The rows in state `LISTEN` whose local address ends in the port give the pids. The field is located from the header, not at a fixed column.

On every other system the scan stays the `lsof` query: CI runs on Linux, whose `netstat` has no pid column, and the stall was never seen there.

A table that cannot be read is an error with exit code 2, as an `lsof` failure was: a missing tool, a failing call, a header without `process:pid`, a matching row without a readable pid. It never reads as a free port.

Whether a listener belongs to this checkout is still decided per process from its working directory, with `lsof` limited to that one process (0.02 to 0.18 s under the same load).

## Alternatives considered

- **`lsof -b`** — avoids kernel calls that may block, but the cost was the number of descriptors: 7.4 s under load.
- **Excluding the heavy process from the scan (`-p ^<pid>`)** — fast, but the harness cannot know which process on a machine is the heavy one.
- **A deadline around the `lsof` scan alone** — bounds the wait and keeps the failure: a scan that times out stops the harness. Still worth having around whatever query runs, and left to issue 1139; it needs its own rule that a timed-out ownership query is a failure and not "foreign".
- **`netstat` on every system** — Linux prints no pid there; `ss -ltnp` would be a third parser for a path that works.
- **Asking the listener itself (an identity endpoint)** — proves which server answers, not which process holds the port, and a foreign server would not have the endpoint.

## Consequences

- `netstat` names one pid per socket, and it need not be a current holder of the socket; `lsof` listed every holder. The harness's own servers bind in the process that keeps the socket, so the two agree for them. A socket inherited from a creator that has exited reads as foreign: nothing is signalled, `stop` reports it and exits 0, `start` refuses. The exception is a creator that `stop` itself classified as owned: `stop` waits for that row, and fails with `still held` (exit 1) if it outlasts the wait ([dying-listener fix](../bug-fix/2026-12-13-dev-bg-stop-remembers-owned-listeners.md)).
- A row can outlive its process for an instant: right after `stop` kills its own servers the table may still name one. Until issue 1143 that row read as foreign and gave a false `foreign listener` line, exit code 0. The `lsof` scan had the same race on the backend port at the same rate (4 of 10 back-to-back cycles each; `start` refused in none). The fix is in `stop`, not in the scan: `stop` remembers the listeners it owned, waits for their rows to go and names none of them foreign ([dying-listener fix](../bug-fix/2026-12-13-dev-bg-stop-remembers-owned-listeners.md)).
- Listeners of other users appear with their pids and are named as foreign; `lsof` did not show them to an ordinary user.
- The Darwin branch has no CI. Its evidence is `make test-guardrails` on a developer's machine, where a stand-in `lsof` shows that `stop` and `status` make no port-wide `lsof` call.
- Another macOS version may print other columns. A header without `process:pid` stops the harness with a message. A column inserted before the state column would not: the port would read as having no listener, so readiness and `status` would refuse to trust it, while `stop`'s orphan sweep and `start`'s preflight would see nothing.
- macOS needs `netstat` beside `lsof`.
