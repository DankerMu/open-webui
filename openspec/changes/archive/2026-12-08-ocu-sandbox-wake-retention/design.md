Change surface:

- OCU: `_launch_locked`, `_get_or_create_container`, `_create_container`'s conflict branch, `reap_idle`, lock admission and a new delete transaction in `docker_manager.py`; the delete route and config validation in `app.py`; `auth_guard.py`; deployment defaults and comments.
- WebUI: a cleanup seam, four call-only hooks, and a proxy deny case.

## Wake on use

`_get_or_create_container` keeps its lock, lookup and corrupt-metadata behavior. For any non-running container, or for an absent container with valid metadata, it runs `_launch_locked` within the lock it already holds (the RLock plus flock depth make this reentrant), then returns the running container. `_launch_locked` already returns `LaunchFailed` for dead and unknown states (`:1900-1902`), so no branch is left unhandled once `SandboxStopped` is gone.

- **Idle window after any launch.** Every branch of `_launch_locked` that reaches running ends with `mark_sleeper_retired` followed by `note_running_activity`. Today the exited/created and restarting branches only call `mark_sleeper_retired`. When `.idle.json` already names the same container, that function sets `sleeper_retired_for` without refreshing `observed_at`/`idle_expiry` (`docker_manager.py:1759-1768`). An idle stop leaves an already-expired state behind (`:2012`), so a sandbox woken within `CONTAINER_IDLE_TIMEOUT` of its stop was stopped again within one poll. This fixes explicit Launch as well.
- **Credentials.** Recreate-from-metadata sets `current_credential_source` to `"server"` for the creation and resets it afterwards, on the tool path as on launch. `_create_container` reads the contextvar, whose default is `"request"`, and only `launch_sandbox` sets it today. First creation of a never-created chat stays request-scoped, as "Scoped sandbox credentials" requires.
- **Create-conflict winner that is not running.** This stays an explicit failure on both paths. `_create_container`'s conflict branch (`:1271-1278`) raises `LaunchFailed(409, "create conflict winner is not running")` instead of `SandboxStopped`. After that `SandboxStopped` has no raise site outside tests, so the class and its import in `mcp_tools.py:165` are deleted.
- **Errors.** Every launch failure keeps its class and status: `LaunchFailed` (dead, refusal, readiness timeout, conflict), `MigrationRequired` (legacy paused), `MetadataCorrupt`. All five MCP call sites already catch `LifecycleError`.
- **Unchanged.** Terminal, outputs broker and Office read state or host files, and they do not wake. Describe stays non-mutating; the sidebar picks up the new state on its next describe.
- **Authorization.** Completion lets an admin continue another user's chat (`main.py:1472`), while explicit Launch is owner-only (`ocu_workspaces.py:97`). Wake-on-use therefore lets such an admin turn wake or recreate the owner's sandbox; recreation uses the owner's server-side credentials, as launch recreation does today. Shared-chat viewers and other non-owners get 404 at `main.py:1472` and cannot trigger it. This is accepted: an admin's tool calls already run in the owner's sandbox when it is running, and wake only removes the stopped-state difference. The decision record states it.

## Idle default

`bootstrap-test.sh` writes `CONTAINER_IDLE_TIMEOUT=259200` (3 days). Its comment (`:401-403`) is rewritten to say that an idle sandbox stops after 3 days, that the 168-hour guard still caps continuous runtime, and that a stopped sandbox wakes on the next message. The stale "explicit launch" comments in `retention/stop-overage.sh:4-5` and `compose.core.override.yml:85-92` are updated the same way. An existing `runtime.env` keeps its value; production already has 259200.

## Retention

- **Config.** `SANDBOX_RETENTION_DAYS` must be a positive integer and defaults to 30 when unset. It is validated at `computer-use-server` startup alongside `validate_idle_configuration`. An explicitly empty value, a non-integer, zero or a negative number refuses startup.
  - `compose.core.override.yml` passes `${SANDBOX_RETENTION_DAYS-30}`.
  - `bootstrap-test.sh` writes `SANDBOX_RETENTION_DAYS=30`.
  - `write-deployed-version.sh` reports it next to the idle and max-age values.
- **Where.** Retention lives in `reap_idle`, under the existing per-chat lock. It is visited through `list_reap_candidates`, which covers chats with `.meta.json` or `.idle.json`. Retention applies only when the container status is `exited` or `created`. Running, paused, restarting and dead containers are never removed by retention; dead stays an operator matter, per the 2026-09-22 decision.
- **Age.** The age is taken from `State.FinishedAt`. When `FinishedAt` is the zero time (`0001-01-01T00:00:00Z`), whatever the status, `Created` is used instead. A timestamp that does not parse keeps the container and is logged, and it is never treated as old.
  - A created container that never started and has no chat metadata is not visited. This is a known gap: such containers come only from a failure between `containers.create` and `save_container_meta`.
- **Removal order.**
  1. Revalidate under the lock: reload the container and require the same id, a status still `exited`/`created`, and the age still at or over the limit.
  2. Persist `"retained_at"` into `.idle.json`.
  3. `container.remove()` without force.
  4. Remove the volume `chat-<canonical id>-workspace`, using the name function `_create_container` uses (extract it if it is inline). A volume `NotFound` counts as done.
  5. Clear `retained_at` once the volume is gone.
- **Recovery after a partial removal.** On a later tick, a chat with no container and `retained_at` set retries the volume removal. This covers a crash or restart between steps 3 and 4.
- **A wake before the volume retry.** It recreates the container with the same volume name, so the old home is remounted. `_fresh_idle` drops `retained_at`, which is correct. A "fresh home" is therefore guaranteed only once volume removal has succeeded.
- **What stays.** The chat directory keeps `outputs/`, `.meta.json` and the broker index. Describe reports `stopped`, and the next tool call or Launch recreates the sandbox.
- **Not in scope.** Orphan volumes from earlier redeployments, which carry no `retained_at`, stay for manual cleanup; the runbook lists them. Images and networks are not touched.

## Delete endpoint and tombstone

- **Route and admission.** `DELETE /internal/sandbox/{chat_id}` passes the internal-token guard. `auth_guard.py:216` adds `sandbox` to the canonicalized internal routes, so a non-canonical id such as `default`, `local:x` or `..` gets 400 before the handler runs.
- **Transaction.** Under the lifecycle lock, taken with a create-capable acquisition that passes an explicit flag to skip the tombstone check. The tombstone is written even when the chat directory did not exist yet: WebUI may delete a chat before its first tool call reaches OCU, and that later call must still be refused. As a result, every deleted chat, including one that never used OCU, leaves a directory holding only `.lifecycle.lock` and `.deleted`. This is accepted: a few hundred bytes per deleted chat. The steps are:
  1. remove the container with `force=True` if it exists;
  2. remove `chat-<id>-workspace`, where `NotFound` counts as done;
  3. write a `.deleted` tombstone and fsync the directory, so that from here on no creator is admitted even if a later step fails;
  4. remove every entry in the chat directory except `.lifecycle.lock` and `.deleted`;
  5. clear this process's `mcp_resources` registry entries for the chat. A busy resource-discovery admission is tolerated and logged, as uploads do: the data is already gone, and the registry entry is in-process only.
- **Lock file.** `.lifecycle.lock` is never unlinked. Unlinking it would let a waiter on the old inode and a new create-capable acquirer on a fresh inode run concurrently, breaking "Cross-worker lifecycle serialization". The emptied directory keeps only the lock and the tombstone, and `list_reap_candidates` no longer lists it.
- **Tombstone.** Any other create-capable lifecycle-lock acquisition for a chat whose directory holds `.deleted` refuses with a lifecycle error: 410, reason `chat_deleted`. The check runs **after** `fcntl.flock` succeeds: keep the chat directory fd open past the flock, then `os.stat(".deleted", dir_fd=..., follow_symlinks=False)`. A refusal releases every fd and the lock under the existing release rules. Checking before the flock would admit a creator in another worker that opened the lock file before the tombstone existed and then blocked on the flock.
  - This blocks every later creator: a tool call queued behind the delete, launch, outputs and Office writes, heartbeats, and the reaper.
  - Chat ids are UUIDs and are not reused.
  - A repeated delete sees the tombstone and returns all false.
  - Describe, which takes a create-capable lock, also returns 410 `chat_deleted` for a tombstoned chat. WebUI answers 404 for a deleted chat before it would ask, so this is unreachable in practice.
- **Response.** 200 `{"container": bool, "volume": bool, "data": bool}`.
- **Failures.** Engine or filesystem errors return 500 with reason `delete_failed` and the operation context. Retries are safe.
- **Known residue.**
  - `mcp_resources` registry entries held by other workers live in memory and disappear when those workers restart.
  - An in-flight Office lookup may leave `.office-lookup.lock` in the tombstoned directory (`office/lookup_admission.py:38-41`) before it is refused.
  - Office state lives under the chat directory and goes with it.
  - `office/epoch.py` and the central log are not chat-scoped.

## WebUI cleanup

- `utils/ocu_client.py` gains `delete_sandbox(chat_id)`.
- The new module `utils/ocu_sandbox_cleanup.py` reads `ENABLE_OCU_WORKSPACE` from the environment itself, so model-layer hooks need not import a router. When it is false, `schedule_sandbox_cleanup(chat_ids)` is a no-op. Otherwise it starts one background task with bounded concurrency (4) and keeps a strong reference in a module-level set until the task is done. It logs and swallows per-chat failures, naming the chat id and never a token. It never raises into the caller and receives only string ids, never a DB session.
- Hooks schedule only the ids whose delete call returned true:
  - `DELETE /api/v1/chats/{id}`: the parent when its delete succeeds, and each internal child whose own `delete_chat_by_id_and_user_id` returned true;
  - `DELETE /api/v1/chats/`: the user's chat ids, collected before the delete, scheduled only if the bulk delete returned true;
  - folder delete: per folder, the chat ids in it, collected before that folder's `delete_chats_by_user_id_and_folder_id`, scheduled only when that call returned true. This includes folders whose delete committed before a later step raised and the route answered 400;
  - `Users.delete_user_by_id`: the user's chat ids, collected before the delete, scheduled as soon as `delete_chats_by_user_id` returns true. That call commits on its own (`models/chats.py:2520`), so a later failure deleting the user row must not skip the cleanup.

  Each hook is a minimal diff on an upstream file. Use an existing id query, or add one small query method to `Chats` after grepping first.

- **Accuracy.** Only the single-chat path calls `stop_item_tasks`. The tombstone, not task cancellation, is what keeps an in-flight tool call from recreating a deleted chat's sandbox.

## Risk packs

- **Data loss:** deletion removes user files, so it must never delete a surviving chat or touch `/data` on retention. Evidence a, c.
- **Concurrency:** wake versus reaper, delete versus queued creators (the tombstone), the lock inode, and revalidation. Evidence a.
- **Auth:** the internal token and canonical id on delete, proxy exposure, and admin wake (accepted, recorded). Evidence a, d.
- **Config:** retention validation and the idle default. Evidence a, e.
- **Legacy compatibility:** existing sandboxes, recreation, and an older OCU without the delete route (WebUI logs and continues). Evidence a, c.
- **Docs:** NETWORK-HARDENING, README, CHANGELOG, DEPLOY-AGENT at packaging. A new decision record partially supersedes `2026-09-22-ocu-lifecycle-lock-and-launch-semantics.md`; both records stay and link each other (`docs/decisions/README.md:20`).
