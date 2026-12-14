## Why

`make dev-stop` sometimes names this checkout's own server as a foreign listener it is "leaving running", right after killing that server (#1143).

- **The cause.** `stop_one` in `scripts/dev-bg.sh` kills the pidfile's process group and immediately classifies the port's listeners. A listener that is still exiting either has no readable working directory, or is gone while the socket table still lists its row. `owned()` therefore fails, and the pid is reported as foreign.
- **What it costs.** The exit code stays 0, but the message points at a foreign server that does not exist. That is the situation (#667) made the harness warn about. The same window in `start`'s preflight would refuse a start, though that was never observed.
- **Measured** on macOS on 2026-12-11: the false line appeared in 4 of 10 stop/start cycles, both with `main`'s `lsof` scan and with the socket-table scan.

## What Changes

`stop_one` remembers every listener pid it has classified as owned. That covers:

- the port's owned listeners, scanned once right before the pidfile's group is signalled. This scan runs only on the group-kill path. A scan failure there is held until the pidfile is handled, so `stop` still fails after the pidfile, as the existing requirement says;
- every pid the sweep signals.

In the sweep, a remembered pid that no longer attributes counts as dying, not foreign:

- **It is waited for** until its row is gone, within the existing wait. If it never goes, `stop` still fails loud with `port <port> still held by pid(s) …`, which now lists both the owned and the dying pids, and exits 1.
- **It is never named foreign.**
- **It is never signalled again.** Signals go only to pids that still attribute, so a reused pid is never signalled.

A pid that was never classified as owned is named foreign exactly as today.

Not changed: the ownership rule (#667), the port scan (#1139), `start`'s preflight and `status`.

## Triage

- **Issue type**: bugfix.
- **Fixture level**: compact. One function in a harness script and one guardrail case.
- **Upstream suggested level**: absent.
- **Selected risk packs**: concurrency / ordering, and shared state (a port held by any process).
- **Must preserve**:
  - a real foreign listener is still named and left running (10a);
  - a stale or non-leader pidfile signals nothing (10f, 10j);
  - an owned survivor still fails loud.
- **Evidence floor**:
  - the new guardrail case, red then green;
  - `make test-guardrails`;
  - ten stop/start cycles on macOS, logged.
- **Blast radius**: `make dev-stop`, every target that stops the stack through `dev-bg.sh stop`, and `start`'s own calls of `stop_one` (the orphan sweep at `dev-bg.sh:143-144`, the readiness timeout at `:154`).
- `design.md` is omitted.

## Capabilities

### Modified Capabilities

- `harness-dev-listeners`: `stop` does not name its own dying listener as foreign.

## Impact

- `scripts/dev-bg.sh` (`stop_one`).
- `scripts/test-guardrails.sh`, section 10: one new case and a new mode of the existing fakes.
- A new decision record under `docs/decisions/implemented/bug-fix/`, and an in-place update of `docs/decisions/implemented/testing/2026-12-11-dev-bg-listener-scan-socket-table.md:39-40`.
