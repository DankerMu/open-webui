## Context

`scripts/dev-bg.sh` decides which processes hold its two ports and whether they belong to this checkout. `listeners()` (`:50-55`) lists the pids of a port; `classify` (`:57-64`) splits them into owned and foreign through `owned()` (`:27-35`), which reads one process's working directory. The scan runs in `serving_owned` (`:69`), in `stop_one`'s loop (`:95-101`, up to 21 times per port), in the preflight of `start` (`:113-114`), in its readiness loops (`:123-128` up to 180 times, `:132-136` up to 60) and in `status` (`:148-154`).

`listeners()` prints digits and newlines only, possibly nothing, without a trailing newline; `classify` splits on whitespace. On failure it writes one line to stderr and returns 2 (`:53`).

## Decision

On Darwin the scan reads `netstat -anv -p tcp`; elsewhere it stays `lsof -w -nP -tiTCP:<port> -sTCP:LISTEN`.

**The governing invariant:** a scan that cannot be read is never a free port, and on Darwin no `lsof` call runs that is not limited to one process.

**The table**, as macOS 26.6.2 prints it. Line 1 is a title. Line 2 is the header: it starts with `Proto` and holds the token `process:pid`, followed by eight more (`state options gencnt flags flags1 usecnt rtncnt fltrs`). In a row, the protocol is field 1 (`tcp4`, `tcp6`, `tcp46`), the local address field 4 (`127.0.0.1.8080`, `*.5000`, `::1.5173`, `fe80::1%lo0.8080`), the state field 6. A process name is cut at 16 characters and may hold spaces, dots and colons (`Code Helper (Plu:35718`, `2.1.341:5342`), so the `name:pid` field is found from the end of the row, at the offset the header gives (the number of tokens after `process:pid`; 8 on this version, never hard-coded), and the pid is the digits after its last colon.

**The match:** a row counts when its protocol starts with `tcp`, its state is `LISTEN`, and the last dot-separated component of its local address equals the port. `127.0.0.1.18080` is not a listener of 8080.

**The parse**, checked with the system's BSD `awk`:

```awk
$1 == "Proto" { k = 0; for (i = NF; i > 0; i--) if ($i == "process:pid") { k = NF - i; break }; hdr = (i > 0); next }
hdr && $1 ~ /^tcp/ && $6 == "LISTEN" {
  a = $4; sub(/.*\./, "", a); if (a != port) next
  f = $(NF - k); if (f !~ /:[0-9]+$/) { bad = 1; next }
  sub(/.*:/, "", f); if (!seen[f]++) print f
}
END { if (!hdr) exit 3; if (bad) exit 4 }
```

**The shell contract.** The table is captured first (`out="$(netstat -anv -p tcp 2>&1)"`) and its exit code checked; `netstat` is never piped into `awk`, since the script has no `pipefail`. Each failure writes one `dev-bg:` line (after whatever `awk` itself printed, when it is `awk` that failed) and returns 2, without echoing the table: `dev-bg: netstat failed on port <p>: exit <n>`, `…: no process:pid column`, `…: unreadable pid in a LISTEN row`, and for any other exit code of the parse (`awk` missing or crashing) `…: awk exit <n>`.

**The platform test** is bash's `$OSTYPE` (`darwin*`), decided once: no external tool whose absence could select the wrong scan. An exported `OSTYPE` overrides bash's own value. That fails safe both ways: on macOS another value selects the `lsof` scan, which is the behaviour before this change; elsewhere `darwin` selects `netstat`, whose table has no `process:pid` column there, which is exit 2. The guardrails use the override to run the `lsof` branch on macOS.

**The requirement check** (`:14-19`, for `start`, `stop`, `status` only) keeps `lsof` first with its message, then on Darwin: `dev-bg: '<cmd>' requires netstat to list a port's listeners on macOS`.

## What netstat's pid means

`netstat -v` names one pid per socket, and it need not be a process that holds the socket now: on 2026-12-11 two ports were shown under a process that, by `lsof -p`, held no listening socket, while another pid held both. `lsof -t` lists every holder.

dev-bg's own servers bind in the process that keeps the socket (uvicorn's python, vite's node), so for them the two agree; task 1.1 checks that with the stack up, and a mismatch stops the work. A socket inherited from a creator that has exited reads as foreign. That fails closed: nothing is signalled, `stop` exits 0 and names it, `start` refuses.

A row can also outlive its process for an instant. Right after `stop` kills its process group, the table may still name the listener while `ps` has no such process or its working directory can no longer be read (measured 2026-12-11: gone about 20 ms later). `stop` then prints a false `foreign listener` line and still exits 0. The class predates this change: with the `lsof` scan the line appeared on the backend port in 4 of 10 back-to-back stop and start cycles, with the socket table on the frontend port in 4 of 10; `start` refused in none of the 20. It is left to its own issue (#1143), since the fix belongs in `stop_one`, not in the scan: dropping pids without a process inside `listeners()` would turn an inherited socket into a free port.

`netstat` also shows listeners of other users with their pids, which `lsof` does not show to an ordinary user. Such a listener is then named as foreign, where before it was the "listener the scan cannot attribute".

## Sibling surfaces

- `owned()` keeps `lsof -w -a -p <pid> -d cwd -Fn`: one process only; 0.02 to 0.18 s under the load that stalled the scan.
- `scripts/test-guardrails.sh:326` runs a port-wide `lsof` of its own, outside the path the cases control, as the unit of `stop`'s cost: on Darwin it times one `netstat -anv -p tcp` instead. `SECONDS` counts whole seconds, so the bound becomes 5 s, still below the 10 s sweep wait it guards.
- The fake `lsof` of the guardrails (`:438-449`) answers the port scan for cases 10i and 10k. After the change these would not pass silently on Darwin but turn red (the real table shows the stand-in; the garbled port is unknown to it): they get a fake `netstat` on Darwin.
- `AGENTS.md:131` ends with "`lsof` is required." and is 303 of 307 allowed bytes: the sentence is completed on a new line.
- `Makefile` targets and CI files do not change. The `Guardrail self-test` job (`.github/workflows/agents-md-liveness.yml:29-56`, Linux, path filter `scripts/**`) is advisory: it is not among the needs of `All checks passed` (`ci.yml:303-313`). `ci.yml:150` and `:190` run `make dev-bg` and `make verify-ui` on Linux, through the unchanged scan.

## Risks

- Another macOS version may print other columns. Only the place of `name:pid` comes from the header; the protocol, the local address and the state are read at fixed fields 1, 4 and 6. A header without `process:pid` is an error. A column inserted before the state would not be: every row would fail the `LISTEN` test and the port would read as having no listener. Readiness and `status` still trust a port only when the scan lists an owned pid, so no foreign server is adopted; `stop`'s orphan sweep and `start`'s preflight would see nothing. Only macOS 26.6.2 was looked at.
- The Darwin branch has no CI. Its evidence is the local `make test-guardrails`.

## Not in this change

A deadline around the queries (issue #1139 keeps it). A timeout of the per-process query must not read as "not this checkout's", which is a change of its own.
