## Why

(#697, #698, #699.) Today a sandbox is only ever stopped, and three problems follow on the production LAN:

1. **Stopped sandboxes block the chat.** A message in a chat whose sandbox was stopped by idle reclamation ends in `workspace is stopped and needs an explicit launch`. `_get_or_create_container` (`computer-use-server/docker_manager.py:1082`) raises `SandboxStopped` for every non-running state, as `ocu-lifecycle` "Explicit resume and observed launch" requires. Users read this as "sandbox environment unavailable" and have to find the sidebar's Launch button.
2. **Nothing is ever deleted.** Neither the idle reaper nor the retention guard removes anything. The deployment keeps upstream `cleanup` disabled (`compose.core.override.yml:85-89`). Containers and `chat-<id>-workspace` volumes therefore accumulate without bound. On the acceptance VPS, 6 of 8 workspace volumes no longer have a container.
3. **Deleting a chat leaves its sandbox.** No WebUI chat deletion path calls OCU (`routers/chats.py`, `routers/folders.py`, `models/users.py`), so the container, the volume and `/data/<chat_id>` remain on the host.

Production has already lowered `CONTAINER_IDLE_TIMEOUT` from 7 days to 3. The packaged default should match.

## What Changes

- **Wake on use (OCU, #697).** A tool or MCP request for a recoverable non-running sandbox resumes it with the explicit-launch semantics, then runs:
  - exited or created: start;
  - paused: unpause;
  - restarting: bounded wait;
  - absent with valid metadata: recreate from server-side credentials.

  Dead, engine refusal, readiness timeout, legacy paused without migration evidence, and corrupt metadata still fail explicitly without deletion.

- **Idle default 3 days (OCU, #697).** `bootstrap-test.sh` writes `CONTAINER_IDLE_TIMEOUT=259200`.
- **30-day retention (OCU, #698).** The host idle reaper removes a sandbox container that has been exited or created for at least `SANDBOX_RETENTION_DAYS` (default 30), measured from the engine's own stop time. It removes the chat's `chat-<id>-workspace` volume with it and keeps `/data/<chat_id>`, which holds the workspace files and metadata. A later message in that chat recreates a sandbox through wake-on-use, and the files are still there.
- **Delete endpoint (OCU, #698).** A new internal-token `DELETE /internal/sandbox/{chat_id}` removes the chat's container, workspace volume and chat files under the lifecycle lock, and leaves a tombstone so nothing can recreate them. It is idempotent.
- **Chat deletion cleans up (WebUI, #699).** Every path that deletes chats calls the delete endpoint for each deleted chat after the database delete succeeds. These are single delete with its internal child chats, delete all, folder delete with its chats, and user delete. The call is best effort: an unreachable OCU never blocks or fails the chat deletion, and it is logged.

## Owner decisions (2026-11-02)

- Retention removes the container and the workspace volume, and keeps the workspace files.
- Chat deletion removes all three: container, volume and files.
- A user coming back to a chat older than the retention period gets a new sandbox in the same chat; the chat is never blocked.

## Impact

- OCU:
  - `computer-use-server/docker_manager.py` (wake path, retention in `reap_idle`, delete transaction);
  - `computer-use-server/app.py` (delete route, retention config validation at startup);
  - `computer-use-server/auth_guard.py` (canonical id on the delete route);
  - `deploy/production-like-test/scripts/bootstrap-test.sh`, `compose.core.override.yml`, `NETWORK-HARDENING.md`, `write-deployed-version.sh`;
  - README, CHANGELOG, tests.
- WebUI:
  - a new seam module `backend/open_webui/utils/ocu_sandbox_cleanup.py`, plus `delete_sandbox` in `utils/ocu_client.py`;
  - call-only hooks in `routers/chats.py`, `routers/folders.py` and `models/users.py`;
  - `smoke/proxy/deny.hurl` (the delete route is not reachable through the proxy);
  - tests.
- Specs: `ocu-lifecycle`, modified and extended; new `webui-chat-sandbox-cleanup`.
- Decision record: a new record partially supersedes the explicit-resume part of `2026-09-22-ocu-lifecycle-lock-and-launch-semantics.md`. Both records stay and link each other. It records wake-on-use (including admin wake, accepted), retention, the tombstone and the deletion policy.
