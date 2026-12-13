---
id: 2026-12-11-agent-center-in-place
title: The agent list page becomes the agent center in place and is renamed last
kind: architecture
status: implemented
date: 2026-12-11
supersedes: none
references: docs/plans/2026-12-08-agent-platform.md, webui-agent-center, DankerMu/open-webui#1081, 2026-12-11-agent-list-community-surfaces-removed
---

# The agent list page becomes the agent center in place and is renamed last

## Problem

Plan 3 turns the Workspace list of custom models into the agent center, the page `src/lib/components/workspace/AgentCenter.svelte`: two tabs, agent wording, cards. The page was inherited at 940 lines, above the 800-line limit, so it may shrink and not grow, and a pull request may change at most 400 lines. The OpenSpec change is `webui-agent-center`; its `design.md` § Decisions → Agent center holds the detail, and the plan's Decision Ledger 40 the owner's choice of the final name.

## Decision

- The page changes in place, one task group per pull request: the removals first (toolbar, Shift-key mode, menu items, the menu), then the tabs and the wording (#1081), then the cards and their actions.
- With #1081 the page is the agent center for a user: the tabs 全部 and 我的 replace the view selector, 全部 is selected on every arrival, and the title, the search box and the empty text use the keys `Agent Center`, `Search Agents` and `No agents found`. The page stops reading and writing `localStorage.workspaceViewOption`, which the Skills, Knowledge, Tools, Prompts and Functions pages still share.
- The file keeps its name until the last group, which moves it to `workspace/AgentCenter.svelte`.
- The browser title line carries the upstream comment "LICENSE covers this Open WebUI browser-title identifier". #1081 changes only the page-name expression of that line, from `$i18n.t('Models')` to `$i18n.t('Agent Center')`; the ` / {$WEBUI_NAME}` part, which is the identifier, and the comment are unchanged. The owner confirmed this on 2026-12-11.
- Rule set by the owner on the same day, narrowing the rule of `2026-12-11-agent-list-community-surfaces-removed`: a change to a marked line that leaves the Open WebUI identifier itself (the name, a logo) and the comment unchanged byte for byte needs no confirmation each time; the pull request names the marker. A change that removes or alters the identifier is still reported to the owner before it merges.

## Alternatives considered

- **Build a new page beside the old one and swap** (from `design.md` § Decisions → Agent center, "Alternative rejected") — `AGENTS.md` § Code Canonicality forbids a parallel page and a component without a caller, and deleting 940 lines in one pull request breaks the diff gate.
- **Rename the file first** (Own reasoning) — `scripts/change-scope.sh` reports a renamed path as added, so the gates would at once ask of the page what they ask of a file the fork added, before the removals and the page test exist.
- **Keep the view selector and add wording only** (Own reasoning) — the selector offers "Shared with you", which the agent center has no tab for, and stores its choice in a key shared with other pages, so an arrival could open on a view the page no longer names.

## Consequences

- What the rename costs at the end: one importer changes (`src/routes/(app)/workspace/models/+page.svelte`); from then on the page must hold 80% line coverage, no lint finding and at most 800 lines, which is why the page test (two pull requests without production code) comes before it; and the paths in `docs/plans/2026-12-08-agent-platform.md`, in `2026-12-11-agent-list-community-surfaces-removed` and in this record are corrected by that group.
- A user who had chosen "Created by you" or "Shared with you" on this page arrives on 全部 from now on. "Shared with you" has no tab; 全部 contains those agents.
- English and every locale without a value show the key text of the four new keys ("Agent Center", "Mine", "Search Agents", "No agents found"); only zh-CN has values.
