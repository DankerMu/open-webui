---
id: 2026-12-11-agent-list-community-surfaces-removed
title: The agent list drops its two Open WebUI Community surfaces
kind: process
status: implemented
date: 2026-12-11
supersedes: none
references: webui-agent-center, DankerMu/open-webui#1078, DankerMu/open-webui#1080, 2026-12-08-hard-fork-from-upstream, LICENSE
---

# The agent list drops its two Open WebUI Community surfaces

## Problem

The owner decision "Page functions" of the `webui-agent-center` change keeps search, pagination, summon, edit, delete, publish, enable and create on the agent list and removes everything else. Two of the removed functions carry Open WebUI Community identifiers:

- the community discovery block at the foot of the list (`CommunityDiscover`), removed from the page by (#1078);
- the 分享 item of the row menu, which opens the community site, removed by (#1080). Its handler in the page, now `src/lib/components/workspace/AgentCenter.svelte`, held the upstream comment "LICENSE covers this Open WebUI Community wordmark. Do not alter, remove, obscure, or replace it except as LICENSE permits".

`LICENSE` clause 4 forbids altering, removing, obscuring or replacing "Open WebUI" branding in any deployment or distribution, with three exceptions. Exception (i) covers deployments or distributions whose end users do not exceed fifty within any rolling thirty days. The hard-fork record (`2026-12-08-hard-fork-from-upstream`) states that it did not review the licence, and neither the plan nor the change's design mentions it. The first removal was merged before the question was put to the owner; the fixture review of (#1078) had noted that the block carries a marked wordmark, and the orchestrator did not report it to the owner separately.

## Decision

- Owner decision of 2026-12-11: both surfaces are removed from the agent list. The removal of (#1078) stands, and (#1080) removes the 分享 item with its handler and the comment it held.
- Basis the owner was given: the LAN deployment serves about 20 employees (`AGENTS.md` § Project Identity), inside exception (i). The repository `DankerMu/open-webui` is a public fork; whether a public source repository counts as a distribution beyond the exception was stated to the owner as not settled by the agents. The owner accepts that risk.
- Scope: these two surfaces of the agent list only. Every other marked surface stays as upstream has it: the logos, the name, the splash screen, the chat share dialog's community option, the community blocks of the prompts and tools pages and of the administrator's Functions page, and the administrator's other pages. The component file `src/lib/components/workspace/common/CommunityDiscover.svelte` is unchanged; the agent list no longer uses it.
- From now on a change that removes or alters a line marked "LICENSE covers" is reported to the owner before it is merged, with the clause and the user count, and the pull request names the marker. Narrowed on the same day by `2026-12-11-agent-center-in-place`: other text of a marked line may change without a report when the identifier and the comment stay unchanged.

## Alternatives considered

- **Keep both surfaces: leave the 分享 item in the menu and restore the discovery block** (put to the owner on 2026-12-11 as the conservative option) — the owner chose removal. Own reasoning for having offered it: two extra controls cost little, and a breach of clause 4 is a material breach.
- **Pause (#1080) until the licence is checked, the repository is private or permission is obtained** (put to the owner on 2026-12-11) — the owner chose to proceed.

## Consequences

- Employees cannot share an agent to the community site or follow the discovery link from the agent list. `enable_community_sharing` still controls the other community surfaces.
- If the deployment grows past fifty end users in thirty days, or the copyright holder objects to the public fork, the two surfaces have to come back or permission has to be obtained: revert the two hunks of (#1078) and (#1080).
- No gate checks the "LICENSE covers" markers (nothing in `scripts/`, `.git-hooks/`, `constraints.yaml` or `.github/`); the rule above is kept by review.
