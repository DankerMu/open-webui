## Why

#681 (OCU `main` 128dd63): the sandbox (workspace) image writes its entrypoint with one `RUN printf '…\` and continuation lines (`Dockerfile:282-585`). The Dockerfile parser drops every line that starts with `#` even inside a continuation, so those lines never reach bash. Among them are all Markdown headings of the CLAUDE.md heredoc written to `/home/assistant/.claude/CLAUDE.md` (`# Environment`, `## File Locations`, `## Output Rules`, `## Plan Mode — MANDATORY`, `## Verification`, `## Self-Improvement`, `## Useful Commands`); observed in a running sandbox on giap-vps (image `52a1f…`). The shell comments dropped the same way are harmless.

## What Changes

- The entrypoint becomes a real file, `computer-use-server/bin/sandbox-entrypoint.sh` (next to `computer-use-server/bin/list-subagent-models`, the other file the root `Dockerfile` copies into the sandbox image; the server image copies only named files, `computer-use-server/Dockerfile:14-39`, so it does not pick it up). Git mode 755.
- The `RUN printf` at `Dockerfile:284-585` is replaced by `COPY --chown=assistant:assistant computer-use-server/bin/sandbox-entrypoint.sh /home/assistant/.entrypoint.sh` followed by an explicit `RUN chmod +x /home/assistant/.entrypoint.sh`, as `:618-619` does for `list-subagent-models` (the release build honours git mode, `deploy/release.py:1386`, and `tests/test-docker-image.sh:673` asserts `-x`); the comment header `:282-283` stays, reworded to say the script lives in that file; `ENTRYPOINT` (`:699`) and the path `/home/assistant/.entrypoint.sh` are unchanged (tests and `docker exec … /home/assistant/.entrypoint.sh` rely on it, `tests/test-docker-image.sh:591,673-679,710,731`).
- Content rule: the new file is exactly what the old `printf` would print if the parser kept the `#` lines. It is generated mechanically, not retyped: join the `RUN printf` continuation lines as Docker does (strip the trailing backslash and concatenate; keep the `#` lines and indented `#` lines), then run that `printf` under the image's `/bin/sh`, which is dash (no `SHELL` instruction, `FROM ubuntu:24.04`), e.g. `docker run --rm --entrypoint sh ubuntu:24.04 -c '<joined>'` or a local `dash`. Never bash: bash's `printf` turns `\"` into `"`, which would break the codex TOML conversion (old lines 218, 221) and the skill-usage JSON `echo` (old line 262). Compared with the entrypoint in the current image, the only difference is the restored `#` lines (the fixture reviewer reproduced the old file byte for byte this way from HEAD 128dd63 with the `#` lines dropped).
- The `RUN printf '[user]\n\` block (`:588-590`) has no `#` lines and stays.
- Non-goals: changing what the entrypoint does; the other single-line `printf` RUNs.

## Triage

```text
Issue type: bugfix
Fixture level: compact
Upstream suggested level: absent
Blast radius: every new sandbox container's startup script and its CLAUDE.md
Selected risk packs: Release / packaging (sandbox image rebuild); Legacy compatibility (entrypoint behavior byte-identical apart from restored comment lines)
Evidence floor: mechanical diff vs the current image's entrypoint; image build; tests/test-docker-image.sh; a CLAUDE.md headings check
```

`design.md` omitted (compact).

## Capabilities

### New Capabilities

- `ocu-sandbox-entrypoint-file`

## Impact

OCU `Dockerfile`, new `computer-use-server/bin/sandbox-entrypoint.sh`, `tests/test-docker-image.sh` (headings check), new `tests/orchestrator/test_sandbox_entrypoint.py` (CI runs `tests/orchestrator/`, `build.yml:251-255`), `CHANGELOG.md`, and the places that say the script is in the Dockerfile: `computer-use-server/cli-defaults/README.md:9,15,29`, the `_doc` string in `computer-use-server/cli-defaults/codex.json:4`, `tests/test_codex_toml_converter.py:5,17,35`, `computer-use-server/docker_manager.py:495`, and the `tests/test-docker-image.sh:572-583` comment about the `RUN printf` (comments/docs only). Deployment: the sandbox (workspace) image is rebuilt; the entrypoint lives in the chat's `/home/assistant` volume (`docker_manager.py:1241,1309-1310`, run from there at `:1288`), which Docker fills from the image only when the volume is created. New chats get the headings; a chat whose volume already exists keeps the old entrypoint and CLAUDE.md, even after its container is recreated, until retention or chat deletion removes the volume (measured by the implementer with two images differing only in this file). Refreshing existing volumes is out of scope.
