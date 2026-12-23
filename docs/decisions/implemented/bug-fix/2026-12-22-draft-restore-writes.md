---
id: 2026-12-22-draft-restore-writes
title: Restoring a saved draft writes nothing
kind: bug-fix
status: implemented
date: 2026-12-22
supersedes: none
references: 'https://github.com/DankerMu/open-webui/issues/1259; openspec/changes/archive/2026-12-22-webui-draft-restore-writes'
---

# Restoring a saved draft writes nothing

## Problem

A chat page that found a saved draft wrote the user's settings. The user did nothing to cause it (#1259).

- **The writer.** `restoreChatInput` (`src/lib/components/chat/Chat.svelte`) called `handleToolApprovalModeChange` when the draft carried `toolApprovalMode`. Every draft carries it. The Tool Permissions menu calls the same handler. It sets the page's mode and posts the page's whole settings object. In a chat with an id it also writes the chat's params. With the mode `full` it approves a pending tool call.
- **The measured writes**, on `main` `97ff2f72f8`:
  - A new chat with a draft: two settings writes that carry the draft's mode.
  - A saved chat with a draft: two settings writes and two writes of the chat's params (`POST /api/v1/chats/{id}`). A chat saved with `ask` and a draft holding `full` ended up stored as `full`.
  - The flake of C2 (`e2e/stop-before-answer.e2e.ts`): every recorded write came from `restoreChatInput`. One came from the mount `init()`, one from `initNewChat`.
- **A draft exists without typing.** The composer saves a draft with an empty prompt 500 ms after it mounts. A later mount of `Chat` in the same tab restores it.
- **The consequences:**
  - A tab's old copy of the settings overwrote what another tab or device had saved since.
  - A draft's mode overwrote the mode saved for the chat and for the user.
  - Five browser cases that assert "the shared settings are not written" failed at times: C2, C3b, D3, D4 and N2 (`e2e/note-chat-draft.e2e.ts`).
- **The feature flag.** Tool Permissions is off unless an admin turns on `enable_tool_permissions`. With it off the menu is hidden and the backend ignores the mode. The writes happened all the same.

## Decision

Decided by the orchestrator under the owner's delegation of 2026-12-22. Revisable.

`restoreChatInput` no longer calls the handler. When the draft carries a mode, `chatIdProp` is empty and the page is not the note chat panel (`embedded`), it sets `params.tool_approval_mode` on the page. It sends no request. A saved chat ignores the draft's mode. The note chat panel ignores it too.

Three options were measured:

- **A. Restore the mode into the page only, everywhere.** This is the direction the issue named. In a saved chat the params autosave then wrote the chat's params 400 ms after the open. A draft still rewrote a saved chat's mode. Not taken.
- **B. A draft does not carry the mode.** A chat created from New Chat would no longer store a mode. It would then follow a later "Full access" chosen in another chat. The record `2026-10-26-composer-reasoning-effort.md` keeps the draft's mode in the new chat's params on purpose. Not taken.
- **C. Restore the mode in a new chat only.** No write in either case. In a saved chat the saved mode wins. Taken.

The browser cases R1–R4 (`e2e/draft-restore.e2e.ts`) hold this:

- R1: a new chat with a draft writes nothing. The first request carries the draft's mode. The created chat stores it.
- R2: a saved chat with mode `ask` and a draft with `full` writes nothing. It still stores `ask`. The request carries `ask`.
- R3: a saved chat with no mode and a draft with `ask` writes nothing. It still stores no mode. The request carries the user's setting, `full`.
- R4: a choice in the Tool Permissions menu is still saved for the user and for the chat. The request carries it.

R1–R3 failed on `main` and pass with the change. R4 passed on both.

The browser case N8 (`e2e/note-chat-draft.e2e.ts`) holds the panel's rule:

- N8: the panel opens again with no chat while a draft with `ask` is under `chat-input`. The menu shows the user's setting, "Full access". The request carries `full`.

N8 failed on the first version of this change: the menu showed "Ask for approval". It passes with the change.

## Consequences

- **A saved chat no longer takes its mode from a draft.** The two differ only when the mode was changed elsewhere after the draft was saved, or when the chat has no saved mode. In the first case the page now shows the saved mode. A tab's old draft can no longer switch a chat from "Ask for approval" back to "Full access".
- **A saved chat without a mode is not given one by an open with a draft.** It follows the user's setting until the user chooses a mode in that chat.
- **A note chat panel ignores the draft's mode.** The panel's first send creates the note chat. That send replaces the page's params with the created chat's params, which hold no mode. A restored mode would show in the menu, but the request would carry the user's setting. So the panel shows and sends the mode saved for its chat, or the user's setting. This is the same rule as a saved chat.
- **The panel's state was reached in a browser only with a draft put into the storage.** Two flows mount the panel with no chat.
  - The panel is closed while its first message creates the chat, and the create's end opens it again. By then that message's submit has cleared `chat-input`. N8 takes this flow and writes a draft there before the create ends.
  - The window crosses the 1000px width while the panel is on New Chat (`NotePanel.svelte` swaps its container). This one is known from reading the code only. The panel's own composer saves a draft with the panel's mode under `chat-input` 500 ms after New Chat. So an older draft with another mode is read only when the width changes inside those 500 ms.
  - The rule removes the mechanism in both flows, whatever fills the storage.
- **Stated limits:**
  - In a new chat an old draft's mode still wins over the user's setting on the page, as before. It is no longer written back. Not changed.
  - A restore with mode `full` no longer approves a pending tool call. No browser case covers that branch. It is known from reading the code only.
  - R1–R4 show what the page sends and stores. They do not show a tool running with or without approval. With the feature off the backend ignores the mode.
  - Text typed just after New Chat can still be replaced by the restored draft. The restore sets the text first, as before.
  - The page still posts its whole settings object on every settings change. Not changed here.
- **Two cases of `e2e/reasoning-effort.e2e.ts` held the write.** They used it as the moment the setup was in progress.
  - "a first message sent while the new chat is still opening stays and adopts its chat" now holds the functions list instead, through `freshLoadHeld`. Its assertions are unchanged.
  - "a first message sent while New Chat restores a draft carries the model defaults" has no request left to hold. It waits until the composer shows the draft's text, then sends. It still asserts that the request carries the model's defaults. It no longer asserts that the request waited for the held saves, because no request is left to hold.
- **The order of the two restores of a new chat** no longer rests on a network wait. `initNewChat` starts first and awaits store updates before it reaches the setup gate. The mount `init()` restore resumes while `initNewChat` waits at the first of those awaits, before the gate's `resetInput`. The second case above guards that order.
- `Chat.svelte` stays at 4675 lines. The three removed lines became a comment, a constant and a one-line `if`.
