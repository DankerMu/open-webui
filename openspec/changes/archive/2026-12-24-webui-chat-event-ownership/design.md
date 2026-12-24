# Design

## Context

The socket includes chat and message IDs. The page can change its route, active store or history during a tick or network read.
The event handler currently assigns a captured message to the current history after awaited work. A later save serializes the whole map.
The tag handler also assigns the returned chat row to the page, affecting controls and read-only state independently of the message.

## Goals / Non-Goals

Only the owning chat may receive chat-local event effects. Metadata events must never write a captured message into history.
Keep the existing missing-message behavior, title updates, embedded note title callback, list refresh, global tag update and same-chat row refresh.
Preserve valid ordinary message mutations including delta and replacement. Keep empty-route first sends, queued work and tool callbacks functional.
Leave server routes, socket format, navigation, unrelated saves, queue internals and ordering of global refreshes outside this change.

## Decisions

Reuse the existing ownership checks where appropriate. Recheck the event after the initial tick and guard local commits after reads, including destruction.
Apply a tag row only to its original chat. Keep user-wide refreshes distinct from local state. Handle rejected reads without writing a stale row or message or leaving unhandled rejections.
Avoid the final message assignment for title and tag events. Audit other branches reaching it across awaits, including task cancellation, embeds and execute.
Do not redirect, clear or reload Y to recover from an event for X. A message ID alone cannot identify a chat.
Check the early-return paths for reload, active tasks and outlet events. Preserve the effects of ordinary message edits and queue/callback completion.
Trace the background global handler in src/routes/+layout.svelte, src/lib/stores/chatList.ts, the chat API and the embedded NoteEditor callback.

## Risks and evidence

Test with a real browser and delayed responses for each event. Wait for actual consumption before checking Y. Observe a subsequent save with full history.
Use distinct X/Y text, shared and different IDs, and an observable row difference. The row check must fail if only the message write is fixed.
Also cover failures and same-chat events, including the embedded note's history title and an ordinary message edit.
Review the two separate writes, stale continuation boundaries, preservation of global refreshes and independence of the test signals.
Rollback by reverting this change. No migration or deployment changes are required.
