# Design

## Governing invariant

A scoped file conforms only when its linter checked it. A linter that did not run to completion on the file, or on the file's baseline copy, is a failure. It is never a count of 0, never waived by a crash exemption, and never read as a stale exemption.

## Exit-code table

| Tool                            | Exit                                                    | Output                                          | Result                      |
| ------------------------------- | ------------------------------------------------------- | ----------------------------------------------- | --------------------------- |
| eslint (`-f unix`)              | any                                                     | contains `Oops! Something went wrong`           | `crashed`, as today (#1218) |
| eslint                          | 0                                                       | any number of `path:line:col:` lines (warnings) | count                       |
| eslint                          | 1                                                       | 1 or more `path:line:col:` lines                | count                       |
| eslint                          | 1 with 0 lines, 2 without the banner, or any other code | —                                               | tool failure (exit n)       |
| ruff (`uv run`, stderr dropped) | 0                                                       | no finding line                                 | 0                           |
| ruff                            | 1                                                       | 1 or more finding lines                         | count                       |
| ruff                            | 0 with lines, 1 with none, 2, or any other code         | —                                               | tool failure (exit n)       |

## Must preserve

- The real tree passes with exactly the two waived notes.
- All existing section 9 guardrail cases pass: bounded ceilings, the complexity probe, and crash cases (a) to (h).
- The messages for violations, crashes, stale entries and dangling entries do not change.
- The parallel `xargs` workers do not change, and the output stays in scope order.

## Sibling surfaces

- The ruff branch and the eslint branch of `count_violations`.
- `crash_verdict`: its waived and stale decisions must not see a tool failure.
- `check_file`: both the fork-added path and the modified path, with the `${cur_v:-0}` default.
- The dangling-exemption loop in the parent. It is unchanged: an exempt path that failed was still queued as an eslint file.
- Non-goal: `scripts/check-fast.sh`. It already fails on a non-zero `npx eslint`.

## Required evidence

The red and green guardrail logs for (i) to (m). The real-tree `make lint-scoped` log. The real-tree shim log. CI layer1 green on the PR head.

## Review focus

- Can any legitimate run land in the failure bucket, or any failure land in a count? Check the table against the code.
- Does a failure on one side still let the other side's crash produce a waived note?
- Is the guardrail shim deterministic on ubuntu, and does `PATH` get restored?
