# Design

**Change surface**

- `src/lib/components/chat/Chat.svelte`, `restoreChatInput` only. The three lines that call `handleToolApprovalModeChange` become: when the draft carries a mode and `chatIdProp` is empty, set `params.tool_approval_mode` to it (`'ask'`, anything else `'full'`, as the handler normalises). No call, no `await`. The file has 4675 lines on `main` and must not grow.
- `e2e/draft-restore.e2e.ts` (new): R1–R4.
- `e2e/reasoning-effort.e2e.ts`: T1 and T2 as below; no other case changes. The file stays under 800 lines.
- Docs: see "Docs".
- Not touched: `handleToolApprovalModeChange`, the two draft builders (`getChatInputDraft`, `MessageInput.svelte` `chatInputDraft`), `e2e/chat-send-fixtures.ts`.

**Must preserve**

1. A mode chosen in the Tool Permissions menu is saved as before: a settings write that carries it, in a saved chat also a write of the chat's params, and the next request carries it (R4).
2. In a new chat the draft's mode is the page's mode: the first request carries it, and the created chat stores it (R1; the sentence of `2026-10-26-composer-reasoning-effort.md` stays true).
3. A restore still brings back the draft's text (R1–R3) and its selection (the draft cases of `e2e/reasoning-effort.e2e.ts`, the skill-mention restore of `chat-skill-mention-parsing`).
4. The first-send setup gate: every case of `e2e/reasoning-effort.e2e.ts` other than T1 and T2 passes unchanged.
5. C2, C3b, D3, D4 (`e2e/stop-before-answer.e2e.ts`) and N2 (`e2e/note-chat-draft.e2e.ts`) keep their "the shared settings are not written" assertions unchanged.
6. `uiSettings` in `e2e/chat-send-fixtures.ts` keeps answering the settings write itself: other writers exist.

**Must change**

- Opening a chat page with a saved draft sends no `settings/update` and no `POST /api/v1/chats/{id}`.
- In a saved chat the first request after such an open carries the saved mode, or the user's setting when the chat has none; the chat's stored params are unchanged by the open.

**Governing invariant**

Restoring a draft changes the page only: it never writes the user's settings or a chat's params, and it never changes the mode of a chat that is already saved.

**Sibling surfaces**

- **The three call sites of `restoreChatInput`.** The saved-chat load (`Chat.svelte:892`, `chatIdProp` set), the mount `init()` (`:1636`, key `chat-input` or `chat-input-{chatIdProp}`), `initNewChat` inside the setup gate (`:2177`, key `chat-input`). All three lose the writes through the one change.
- **The params autosave** (`:834`): any assignment to `params` in a chat that has an id schedules `saveControls` after 400 ms. This is why the mode is not restored in a saved chat (option A of the proposal). In a new chat `$chatId` is empty, so the autosave does not run.
- **The order of the two restores of a new chat.** The mount `init()` restore runs outside the gate; it must run before the gate's `resetInput`, or it puts the draft's selection back over the model's defaults. On `main` the restore's network wait inside the gate gave that order. Without the wait, the order comes from the mount itself: `initNewChat` starts first and awaits several store updates before it reaches the gate; the mount `init()` resumes after its `await tick()`, at the first of those awaits. Guard: T2 (measured with the write removed: `probe-t2-order.log`, 10 of 10 at 5 workers).
- **The note chat panel** (`embedded`): a panel with no chat id restores `chat-input`, the main page's new-chat key; a loaded note chat restores `chat-input-{id}`. Same function, same change. N2 is its case for the writes; no case checks the mode a note-panel request carries.
- **Temporary chats:** `restoreChatInput` returns before it reads the draft. Unchanged.
- **Other writers of the settings on a page open:** none in the recorded stacks. `ChangelogModal` writes when its button is clicked (the harness admin's stored version matches, so it does not show). `skins.ts` writes on a skin choice.
- **Readers of the draft's `toolApprovalMode`:** only `restoreChatInput`. `Placeholder.svelte` and `InputMenu.svelte` read the prop, not the draft.

**Seams under test**

The browser: the requests the page sends (`settings/update`, `POST /api/v1/chats/{id}`, the completion request's `params.tool_approval_mode`) and the chat's stored params read back through the API. `Chat.svelte` has no unit seam for this path.

**Required evidence** (`e2e/draft-restore.e2e.ts`)

Each case uses `stubSend` and `uiSettings(page, { params: { tool_approval_mode: 'full' } })`, so the user's setting is `full` whatever the harness admin holds. A recorder keeps the path and body of every `settings/update` and `POST /api/v1/chats/{id}`. "On open" means: read after the composer shows the draft's text plus 2 s, and before the send (the send itself saves the chat). The draft is seeded before the page loads and carries a text, empty lists and a mode.

| Case | Set-up                                                                                                                                                                                                                      | `main` (`probe-r-main.log`)                                                                                                          | With the fix (`probe-r-fix-c.log`)                                          |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| R1   | New chat; draft under `chat-input` with mode `ask`                                                                                                                                                                          | On open: 2 settings writes carrying `ask`. The request carries `ask`; the created chat stores `ask`                                  | On open: no write. The request carries `ask`; the created chat stores `ask` |
| R2   | Saved chat with params `ask`; draft under `chat-input-{id}` with mode `full`                                                                                                                                                | On open: 2 settings writes, 2 chat writes carrying `full`; the chat stores `full`. The request carries `full`                        | On open: no write; the chat still stores `ask`. The request carries `ask`   |
| R3   | Saved chat with no params; draft under its key with mode `ask`                                                                                                                                                              | On open: 2 settings writes, 2 chat writes carrying `ask`. The request carries `ask`                                                  | On open: no write; the chat stores no mode. The request carries `full`      |
| R4   | `/api/config` answered with `features.enable_tool_permissions: true` (as `e2e/ocu-skills.e2e.ts` patches a flag); saved chat, no draft; choose "Ask for approval" in the Tool Permissions menu (`#input-menu-button`); send | A settings write whose `ui.params.tool_approval_mode` is `ask`, and a chat write whose params carry `ask`; the request carries `ask` | The same                                                                    |

- R1–R3 are run on unchanged product code first and must fail at the writes on open (R2 and R3 also at the request's mode). R4 must pass there.
- R4 asserts on bodies, not on exact counts: the params autosave can add a second chat write.
- **T1:** no seeding; the page is opened with `freshLoadHeld` and the message is sent while the functions list is held; the release, then the same assertions as today (the URL is `/c/{id}`, the message is visible, Stop works). The two counters and the case's own completion route go.
- **T2:** the seeded draft keeps `fixture-draft-tool` selected and gets a text; after New Chat the case waits until the composer shows that text, then sends. It drops the hold, `savesReleased` and `releasedAtSend`, and keeps `selection(requests[0])` equal to `DEFAULTS`, the URL checks and the screenshot. Its name stays.
- C2 with `--repeat-each=5 --workers=5`, three runs: 15 of 15.

**Non-goals**

- No change to what the menu saves or to the whole-object settings write.
- No case for the approval branch that no longer runs on a restore, and none for the mode of a note-panel request.
- No change to an old draft's mode winning on the page of a new chat.

**Docs**

- New decision record `docs/decisions/implemented/bug-fix/2026-12-22-draft-restore-writes.md` (frontmatter as in `2026-12-21-first-send-setup-gate.md`; `references` names the issue and the archived change). Sections: Problem (the writer, the measured writes, the three consequences, the feature flag); Decision (the three options of the proposal with their measured results; decided by the orchestrator under the owner's delegation of 2026-12-22, revisable); Consequences (the two changes for a saved chat; the stated limits of the proposal; T1 and T2; `Chat.svelte`'s line count).
- `docs/decisions/implemented/bug-fix/2026-12-21-first-send-setup-gate.md`:
  - Problem paragraph: "`setDefaults` awaits settings saves and the functions list" becomes "`setDefaults` awaits the tool, function and Skill lists" and a sentence is added: until (#1259) the draft restore also awaited a settings save.
  - Consequences, the bullet about the mount `init()`: its second sentence becomes the order stated under "Sibling surfaces" (the mount restore resumes at `initNewChat`'s first await, before the gate's `resetInput`, so it cannot overwrite the defaults applied inside the gate; it makes no request since (#1259)).
- `e2e/reasoning-effort.e2e.ts`: the comments about the two held saves go with the holds.

**Review focus**

1. Does any path still write the settings or a chat's params on a page open with a draft?
2. Is the mode of the first request as the table says in a new chat and in a saved chat (the note panel is by code reading)?
3. Do T1 and T2 still assert what their names say, and is nothing else in that spec weakened?
4. Is the behaviour change for saved chats described completely in the decision record and the PR?

## Fix pass 1 (PR review round 1)

**Finding (two seats).** In a note chat panel with no chat yet, the restore set the draft's mode on the page, so the Tool Permissions menu showed it. The panel's first send creates the note chat and replaces `params` with the created chat's params (`Chat.svelte`, `params = structuredClone(createdChat?.chat?.params ?? {})`), which hold no mode. The request then carried the user's setting. On `main` the handler had also put the mode into the page's `settings` store, so the menu and the request agreed. Shown "Ask for approval", sent `full`: a regression on a control that gates tool execution.

**Fix.** The restore also skips the mode when the page is the note chat panel (`embedded`). The panel then shows and sends the mode saved for its chat, or the user's setting: the same rule as a saved chat. The line count of `Chat.svelte` stays at most 4675.

**Not taken:** carrying the page's mode across the panel's create. It would keep a tab's old main-page draft deciding the mode of a note chat, and it needs more lines in the send path.

**How the state is reached** (`.run/queue/1259/final/fix1/n8-probe.log`, three probes on the round-1 head).

- A panel opened through the note's Chat button always lands on a chat: the backend returns the note's chat or creates one. New Chat in the panel reuses the same `Chat` instance and restores nothing. So the review's scenario as written (a draft seeded before the page loads, then the panel's New Chat) does not show the defect: the menu shows the user's setting.
- The panel mounts with no chat in two flows. In the first, the first message of a panel draft is creating its chat, the user closes the panel, and the create's end opens the panel again. By then the first message's submit has cleared `chat-input`. In the second (found by the re-review, by code reading), the window crosses the 1000px width while the panel is on New Chat and `NotePanel.svelte` swaps its container. The panel's own composer saves a draft with the panel's mode under `chat-input` 500 ms after New Chat, so an older draft with another mode is read only when the width changes inside those 500 ms.
- So the defect needs a draft under `chat-input` at that remount whose mode differs from the user's setting. Outside that 500 ms window no flow in one tab was found that leaves one there. With such a draft put into the storage before the remount, the probe shows the defect: the menu shows "Ask for approval" and the request carries `full`.
- The fix is kept all the same: it is one condition, it gives the panel one rule (the same as a saved chat), and it removes the mechanism whatever fills the storage.

**Required evidence** (`e2e/note-chat-draft.e2e.ts`, case N8; the feature flag on as in R4; the user's setting `full` through `uiSettings`). The case follows N7 up to the point where the panel is closed during the create. Before the create is released it writes a draft with mode `ask` under `chat-input` (`page.evaluate`), which stands for a draft left there; the case says so in a comment.

| Step                                                                                                             | Round-1 head               | With the fix               |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------- | -------------------------- |
| Release the create; the panel opens again with no chat; open the composer menu and read the Tool Permissions row | "Ask for approval"         | "Full access"              |
| Send a message                                                                                                   | the request carries `full` | the request carries `full` |

- N8 is run on the round-1 head first and must fail at the menu's label.
- N1–N7 and R1–R4 pass unchanged.

**Docs.** The decision record: the panel's rule under "Decision" (with N8) and "Consequences" (a note chat panel ignores the draft's mode; why; that the state was reached only with a draft put into the storage); one clause that T2 dropped the assertion that the request waited for the held saves, because no request is left to hold. The comment in `Chat.svelte` names the panel.
