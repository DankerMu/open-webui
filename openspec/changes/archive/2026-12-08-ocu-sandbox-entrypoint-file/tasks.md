## 1. Fixture

- [x] 1.1 Proposal, tasks, spec.

## 2. Risk packs

- Release / packaging: selected. Sandbox image rebuild; packaging note names it (orchestrator).
- Legacy compatibility: selected. Evidence a proves the script is the old one plus `#` lines only.
- Others: not selected.

## 3. Evidence

- a. Mechanical equivalence (the gate; commands and outputs in the report):
  - `old` = `/home/assistant/.entrypoint.sh` from the local sandbox image `open-computer-use:56965be…` (`docker run --rm --platform linux/amd64 --entrypoint cat open-computer-use:56965be54d9fc564d21183da4618e78ccde28a9f67977f93fcc523a1da06dfc6 /home/assistant/.entrypoint.sh`); it matches HEAD 128dd63's printf run under dash with `#` lines dropped (check this too and report it).
  - `new` = the committed file, generated under dash as the content rule says. A script asserts `diff old new` has only added lines, each matching `^\s*#`, and the first line is `#!/bin/bash`; it also asserts old lines 218, 221 and 262 (the `\"` lines) are unchanged in `new`.
  - The generation script is described in the PR body; it is not committed.
- b. Static test `tests/orchestrator/test_sandbox_entrypoint.py` (red first): the root `Dockerfile` copies `computer-use-server/bin/sandbox-entrypoint.sh` to `/home/assistant/.entrypoint.sh`, runs `chmod +x` on it, and has no `RUN printf` writing `.entrypoint.sh`; the file contains the 7 CLAUDE.md headings at line start; `bash -n` passes on it; git mode is 100755 (`git ls-files -s`).
- c. Image: `docker build --platform linux/amd64 -t ocu-sandbox-681 .` from the OCU root. If the local build cannot finish (time, platform), say so; the orchestrator's release build then provides the image.
- d. `tests/test-docker-image.sh` against that image passes, with a new assertion in section 11 (the container at `:697-711`, after `docker exec … /home/assistant/.entrypoint.sh true`): `/home/assistant/.claude/CLAUDE.md`'s first line is `# Environment` and all 7 headings are present at line start (read the file, not the `docker run` stdout, which carries the GitLab/Anthropic banners; `run_in_container` uses `--entrypoint=bash` and never writes CLAUDE.md).
- e. OCU pytest of the new static test plus `tests/deploy/` (release inventory may list Dockerfile inputs): 0 failed.

## 4. Implement

- [ ] 4.1 Entrypoint as a COPY'd file (#681).
