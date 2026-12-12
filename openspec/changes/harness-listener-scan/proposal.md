## Why

Issue #1139: on 2026-12-11 `make dev-stop`, `make dev-bg` and `make dev-status` hung for minutes, five times in one day, each time in `lsof -w -nP -tiTCP:<port> -sTCP:LISTEN` (`scripts/dev-bg.sh:52`) in the uninterruptible state. The call lists the listeners of one port, but `lsof` gets there by inspecting every open file of every process. On the development machine one unrelated process (a virtual machine host that shares host directories with its guest) held about 46,000 open files, some on a network share; while the share was busy the scan took 2 to 11 seconds and at times blocked in the kernel for more than ten minutes. With that process excluded the same scan took 0.06 s. `stop` runs the scan up to 21 times per port and `start` once a second while it waits for readiness, so every `make dev-*` target, and through them `make verify-ui` and `make smoke`, depended on what other programs on the machine had open.

macOS prints the owner of every socket in its socket table: `netstat -anv -p tcp` gives `name:pid` per row, touches no file, and answered in about 0.00 s under the same load.

## What Changes

- On Darwin, `listeners()` of `scripts/dev-bg.sh` reads the listening pids of a port from `netstat -anv -p tcp` instead of a system-wide `lsof` scan. On every other system the `lsof` query stays as it is, byte for byte: CI runs on Linux, where `netstat` has no pid column.
- A table that cannot be read (no `netstat`, a failing call, a header without `process:pid`, a matching row without a pid) is an error with exit 2, never a free port, as an `lsof` failure is today.
- Ownership is still decided per process from its working directory (`lsof -w -a -p <pid> -d cwd -Fn`), which reads one process only and took 0.02 to 0.18 s under the same load, the virtual machine process included.
- `scripts/test-guardrails.sh`: on Darwin a case shows that `stop` and `status` make no port-wide `lsof` call; the cases that fake an unattributable listener and a garbled scan fake the tool the platform uses; the missing-tool case covers `netstat` too.
- A decision record; in `AGENTS.md`, the sentence "`lsof` is required" completed and a dated entry under Important Development Notes (owner acceptance before merge).
- Issue #1139 stays open for its other half, a deadline around the queries: this change does not close it.

## Triage

```text
Issue type: bug (harness robustness)
Fixture level: expanded
Upstream suggested level: absent (follow-up issue)
Blast radius: scripts/dev-bg.sh (every `make dev-*`, `make verify-ui`, `make smoke`), scripts/test-guardrails.sh; no product code
Selected risk packs: public script entry; config / project setup; error handling; legacy compatibility; documentation (see tasks.md)
Evidence floor: `make test-guardrails` on Darwin with the new cases red before and green after; the advisory `Guardrail self-test` job on Linux with the Darwin-only cases quoted as SKIP lines by name; a `make dev-bg` / `make dev-status` / `make dev-stop` round trip whose output shows `frontend ready`; one `make verify-ui`; `make doc-gate` and `make decisions-verify`
```

The level is `expanded`: a shared script entry point, a parser and a legacy path are each a trigger. `design.md` holds the invariant and the sibling surfaces.

## Capabilities

### New Capabilities

- `harness-dev-listeners`: how the dev-server harness finds and attributes the listeners of its ports.

### Modified Capabilities

None.

## Impact

`scripts/dev-bg.sh`, `scripts/test-guardrails.sh`, one decision record, `AGENTS.md` (one dated note). No product code, no CI file. The Darwin branch has no CI: its evidence is the local `make test-guardrails`.
