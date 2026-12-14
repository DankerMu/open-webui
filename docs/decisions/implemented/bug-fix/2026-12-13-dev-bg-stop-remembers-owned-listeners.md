---
id: 2026-12-13-dev-bg-stop-remembers-owned-listeners
title: dev-bg stop waits for the listeners it owned and never names them foreign
kind: bug-fix
status: implemented
date: 2026-12-13
supersedes: none
references: issue 1143; issue 667; issue 1139; 2026-12-11-dev-bg-listener-scan-socket-table; openspec change harness-dev-stop-dying-listener
---

# dev-bg stop waits for the listeners it owned and never names them foreign

## Problem

`make dev-stop` sometimes named this checkout's own server as a foreign listener it was "leaving running", right after killing that server (#1143).

`stop_one` in [`scripts/dev-bg.sh`](../../../../scripts/dev-bg.sh) killed the pidfile's process group and classified the port's listeners at once. A listener that was still exiting either had no readable working directory, or was gone while the socket table still listed its row. Ownership is read from the working directory (#667), so the pid read as foreign. The exit code stayed 0, but the line pointed at a foreign server that did not exist.

On macOS on 2026-12-11 the false line appeared in 4 of 10 stop/start cycles, both with the `lsof` scan and with the [socket-table scan](../testing/2026-12-11-dev-bg-listener-scan-socket-table.md).

## Decision

`stop_one` remembers every listener pid it has classified as owned:

- the port's owned listeners, scanned once right before the pidfile's group is killed. This scan runs only when the pidfile names an owned group leader. If it fails, the group is still killed and the pidfile removed, and then `stop` fails with exit 2;
- every pid the sweep signals.

In the sweep, a remembered pid that no longer attributes to this checkout is dying:

- it is waited for, within the existing 10 s wait, until the scan no longer lists it;
- it is never signalled again, so a reused pid is never signalled;
- it is never named foreign.

If a dying or owned pid is still listed when the wait ends, `stop` prints `port <port> still held by pid(s) …` with both kinds and exits 1. A pid never classified as owned is named foreign and left running, as before.

The ownership rule, the port scan, `start`'s preflight and `status` are unchanged. Because `stop` returns only after its dying rows are gone, a `start` right after it does not see them.

Guardrail 10n in [`scripts/test-guardrails.sh`](../../../../scripts/test-guardrails.sh) pins this. A fake scan lists an owned stand-in while it runs and once more after it has gone, then nothing. `stop` must exit 0, name nothing foreign, and return only after the fake has drained. The unchanged `stop_one` fails it, and so does one that only adds a scan before the kill. Three more guardrails pin the other branches:

- **10o, an owned orphan without a pidfile.** It is remembered by the sweep that signals it.
- **10p, a dying row that never goes.** It fails `stop` with `still held` and exit 1.
- **10q, a scan failure before the kill.** The group is still stopped and the pidfile removed, then `stop` exits 2 before the sweep, so the failure is reported once.

## Alternatives considered

- **A timed recheck before naming a listener foreign** (the issue's option 2) — a timing guess. A slow exit, such as the backend under load, can outlast the pause. The pause is also added to every `stop` that meets a real foreign listener.
- **Dropping pids without a process inside `listeners()`** (the issue's option 3) — the wrong layer. A listening socket inherited from a creator that has exited stays open in its other holders. A row naming the gone creator would then read as a free port, the misreading `listeners()` exists to prevent. It also leaves the case of a live process with an unreadable working directory untouched.

## Consequences

- A remembered pid that a foreign listener reuses within the wait is not named foreign. It is waited for, and `stop` fails with `still held` after 10 s. This fails loud, never silently.
- A socket inherited from a remembered creator that has exited is waited for, and `stop` fails with `still held`, instead of naming it foreign with exit 0.
- The fix covers `stop`. A `start` racing a still-exiting server that was stopped some other way is not covered.
- The Darwin branch of 10n–10q has no CI. Its evidence is `make test-guardrails` on a developer's machine and ten stop/start cycles on macOS. The Linux branch runs in the `agents-md-liveness` workflow.
