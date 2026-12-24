# Design

## Context

One Chat instance handles consecutive saved chats. The selected route can change before the active store changes.
A home-page send can instead adopt an ID while the route prop stays empty.
The existing task-array reference check protects a newer task update but cannot establish chat identity.

## Goals / Non-Goals

Only a load for the current chat may apply a result or continue its navigation.
Overlapping loads for that same chat remain eligible. Do not introduce a global latest-request counter.
Do not redesign event dispatch, queue processing, defaults, transport cancellation or same-ID response ordering.

## Decisions

Capture the destination before navigation awaits, including the outgoing controls save. Use the route and active identity at the appropriate phase.
Capture the effective ID on entry to loadChat. Read the row and tags into locals. Check ownership after awaits before any write, next request or redirect, including catches and ticks.
A stale return stops navigation before either failure handling or the success tail. Check again when the tail yields and before delayed scroll.
Keep changed task IDs intact during a same-chat reload without turning that case into a failed navigation.
Audit sibling paths including all seven event calls, empty-prop adoption, destroyed instances, embedded drafts, controls save completion and the Office guard.
Preserve normal outgoing read/save, model permission filtering, sanitization, active and interrupted replies, queue, draft/default and focus behavior.
Current chat read failure retains home fallback outside embedded mode. Embedded failure ends loading in place. Tags/tasks keep their existing fallback.

## Risks / Trade-offs

The active store alone lags during navigation. A route alone misses adoption. A stale rejection can navigate from inside the catch.
Prefer the smallest shared identity check. Keep Chat.svelte at most 4675 lines without losing behavior.

## Evidence and review focus

Use controlled browser requests and visible page state for S1/S2/R3. Check title, URL, distinct messages, Stop state and the read signal.
Prove the delayed response was consumed before final assertions. Check stale errors, tags and overlapping same-chat activity in tests.
Trace every continuation and sibling against the invariant. Revert the change to roll back without data migration.
