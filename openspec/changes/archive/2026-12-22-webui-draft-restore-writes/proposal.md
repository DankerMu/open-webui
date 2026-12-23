# Proposal: restoring a saved draft writes nothing (#1259)

```text
Issue type: bugfix
Fixture level: expanded
Upstream suggested level: absent (issue priority p2)
Blast radius: every chat page open that finds a saved draft; the user's stored settings; a saved chat's stored params; the tool permission mode a request carries
Selected risk packs: Concurrency / shared state / ordering; Auth / permissions / secrets; Legacy compatibility; Documentation
Evidence floor: browser cases R1–R3 red on `main` and green with the fix; R4 green before and after; the adapted cases T1 and T2 and the rest of `e2e/reasoning-effort.e2e.ts` green; C2 with `--repeat-each=5 --workers=5` three runs, 15 of 15
```

## Why

A chat page that finds a saved draft writes the user's settings, with no action by the user. Measured on `main` `97ff2f72f8` (logs in `.run/queue/1259/`):

- **The writer.** `restoreChatInput` (`src/lib/components/chat/Chat.svelte:780`) calls `handleToolApprovalModeChange` when the draft carries `toolApprovalMode` (`:796`). Every draft carries it (`MessageInput.svelte:247`, `Chat.svelte:4026`). The handler is the one the Tool Permissions menu calls. It sets the page's mode, posts the page's whole settings object, patches the chat's params when the chat has an id, and approves a pending tool call when the mode is `full`.
- **The call stack of the real flake** (`probe-c2-red.log`): C2 of `e2e/stop-before-answer.e2e.ts`, repeated 15 times with a recorder around `fetch`, failed twice. All four recorded writes come from `restoreChatInput` → `handleToolApprovalModeChange` → `updateUserSettings`: one from the mount `init()` and one from `initNewChat` per failing case. The body is the page's whole `ui` object, including the key the case had patched in.
- **A new chat with a saved draft** (`probe-r-main.log`, R1): two settings writes that carry the draft's mode. With the user's setting `full` and the draft's mode `ask`, the stored setting becomes `ask`.
- **A saved chat with a saved draft** (`probe-r-main.log`, R2): two settings writes and two writes of the chat's params (`POST /api/v1/chats/{id}`). A chat saved with `ask` and a draft holding `full` ends up stored as `full`.
- **A draft exists without typing.** The composer saves a draft with an empty prompt 500 ms after it mounts. A page that mounts `Chat` again later than that, in the same tab, restores it and writes.

Consequences on `main`:

- On any chat open with a draft, a tab's old copy of the settings overwrites what another tab or device saved since.
- A draft's mode overwrites the mode saved for the chat and for the user.
- Five browser cases that assert "the shared settings are not written" fail at times (C2, C3b, D3, D4, N2).

The Tool Permissions feature is off unless an admin turns it on (`enable_tool_permissions`). With it off the menu is hidden and the backend ignores the mode, but the writes happen all the same.

## What changes

**Restoring a draft sends no request.** One condition in `restoreChatInput`:

- **In a new chat** (the page has no chat to load) the draft's mode still becomes the page's mode, as on `main`: the first message is sent with it, and the chat is created with it. Nothing is written when the draft is restored.
- **In a saved chat** the draft's mode is ignored. The page shows and sends the mode saved for the chat, or the user's setting when the chat has none.
- The Tool Permissions menu saves a choice as before.

## The decision, and the options measured

Decided by the orchestrator under the owner's delegation of 2026-12-22; revisable.

| Option                                                                             | New chat                                             | Saved chat                                                                                      | Result                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A. Restore the mode into the page only, everywhere (the direction the issue names) | as `main`, no write                                  | the page's params autosave writes the chat's params 400 ms after the open (`probe-r-fix-a.log`) | A draft still rewrites a saved chat's mode. Not taken.                                                                                                                                                                                                        |
| B. A draft does not carry the mode at all                                          | a chat created from New Chat no longer stores a mode | no write                                                                                        | A chat created under "Ask for approval" would follow a later "Full access" chosen in another chat. The record `2026-10-26-composer-reasoning-effort.md` keeps "a restored draft's `tool_approval_mode` stays in the new chat's params" on purpose. Not taken. |
| C. Restore the mode in a new chat only                                             | as `main`, no write                                  | no write; the saved mode wins                                                                   | Taken (`probe-r-fix-c.log`).                                                                                                                                                                                                                                  |

What changes for the user with C, beyond the writes going away:

- **A saved chat no longer takes its mode from a draft.** The two differ only when the mode was changed somewhere else after the draft was saved (another tab, another device), or when the chat has no saved mode. In the first case the page now shows the saved mode, so a tab's old draft can no longer switch a chat from "Ask for approval" back to "Full access".
- **A saved chat that has no mode of its own is no longer given one by being opened with a draft.** It keeps following the user's setting until the user chooses a mode in that chat.

## Tests that used the write as a hold point

Two cases of `e2e/reasoning-effort.e2e.ts` seed a draft so that `initNewChat` waits on the settings write, and hold that write. No other case does.

- **T1**, "a first message sent while the new chat is still opening stays and adopts its chat": it holds the functions list instead, through the spec's `freshLoadHeld` (a fresh load fetches the list inside the same setup; `probe-requests.log`, P4). Its assertions do not change.
- **T2**, "a first message sent while New Chat restores a draft carries the model defaults": New Chat from a loaded page makes no request inside the setup once the write is gone (`probe-requests.log`, P3), so there is no moment left to hold. The case keeps its draft with another tool selected, waits until the composer shows the draft's text, sends, and keeps its assertion that the request carries the model's defaults. The spec scenario keeps its name (the spec tool refuses to drop a scenario) and is reworded to match.

## Stated limits

- **In a new chat an old draft's mode still wins over the user's setting on the page**, as on `main`. It is no longer written back. Reported, not changed.
- **The approval branch of the handler** (a restore with mode `full` approved a pending tool call of the chat) no longer runs on a restore. It has no browser case: by code reading only.
- **R1–R4 show what the page sends and stores.** They do not show a tool running with or without approval; with the feature off the backend ignores the mode.
- **Text typed in the instant after New Chat can be replaced by the restored draft**, as on `main` (the restore sets the text first). T2 waits for the restored text for that reason.
- The page still posts its whole settings object on every settings change (all writers do). Not changed here.
