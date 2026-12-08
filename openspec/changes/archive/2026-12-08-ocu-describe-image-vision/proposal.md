## Why

#720 (OCU `main` ad207a1): `describe-image` is listed to the model as the fallback for images it cannot read, but in the production-like deployment it always fails.

- `deploy/production-like-test/compose.core.override.yml:27` replaces `computer-use-server`'s environment with `!override` and passes no `VISION_*`, so `docker_manager.VISION_API_KEY` (`docker_manager.py:546`) is empty, nothing reaches the sandbox (`:1224-1227`), and `describe.py:107-108` returns `VISION_API_KEY not set`.
- Wiring the key through is not wanted: `docker_manager.py:1224-1227` puts the key into the sandbox environment, where any code the model runs can read it (unlike `TTS_API_KEY`, overlay `:72-74`), and the sandbox egress allowlist admits only the Messages ingress (`OCU_SANDBOX_MESSAGES_ADDRESS`, defaulted in `deploy/production-like-test/scripts/bootstrap-test.sh:261`; rules in `deploy/firewall/policy.py`), so the sandbox could not reach a Vision API anyway. Owner decision (2026-11-05): the deployment does not provide Vision; an unconfigured Vision hides the skill.
- The language text is wrong both ways: `SKILL.md:8` says "in Russian"; `describe.py:37` says "same language as the user's message" while the user message is the fixed English `"Describe this image."` (`:123-126`), so output is English. Deployment users read Chinese. Owner decision: Chinese by default, overridable.

## What Changes

- **Hide when unconfigured.** One predicate in `skill_manager` decides whether `describe-image` is listed: listed only when `docker_manager.VISION_API_KEY` is non-empty (read at call time through a lazy import, as `system_prompt.py:706` does for `PUBLIC_BASE_URL`; `docker_manager` imports `skill_manager` at top level, `docker_manager.py:39`). It is applied in the two renderers, `build_available_skills_xml` and `build_sub_agent_skills_text` (`skill_manager.py:628,647`), so the three listings the orchestrator renders are covered: the per-user system prompt (`system_prompt.py:715`), `/skill-list` (`app.py:1608-1609`), and the `sub_agent` prompt (`mcp_tools.py:1111`). The legacy no-email path (`system_prompt.py:719`, the hardcoded `DEFAULT_SKILLS_XML`, `:416-575`) also omits the `describe-image` `<skill>` block when unconfigured; `SYSTEM_PROMPT_TEMPLATE` and `DEFAULT_SKILLS_XML` stay as they are, the block is removed at render time. The removed literal is the hardcoded block text itself (`system_prompt.py:502-513`, description on two lines, plus the blank line after it), not derived from the renderer (whose description is one line, `skill_manager.py:123-126`); it must occur exactly once in `DEFAULT_SKILLS_XML` (checked at import, fails loud). The returned lists are new lists; the skill cache entry is never mutated (`skill_manager.py:567-572` rule). Skill mounts and files are unchanged.
- **Language.** `describe.py` gains `-l/--language` (default `Chinese`); the user message ends with `Respond in {language}.`; the system prompt rule `:37` becomes "Always respond in the language the user's message asks for." `SKILL.md:8` and its parameter table say the same (default Chinese, `-l` to change).
- **Configuration docs.** `README.md:259`, `docs/INSTALL.md:59`, `.env.example:91-95`, `docs/DYNAMIC-SKILLS.md:31-32` add that with `VISION_API_KEY` unset the skill is not listed.
- **Deployment docs.** `NETWORK-HARDENING.md`, next to the TTS paragraph (`:333`): the deployment does not provide Vision; `describe-image` is therefore not listed; enabling it would need `VISION_*` passed to `computer-use-server`, an egress allowlist entry for the Vision API, and accepting that `VISION_API_KEY` is readable inside every sandbox. The overlay gets a one-line comment where `VISION_*` would go, saying they are deliberately absent. No `VISION_*` is added to the overlay.
- Non-goals:
  - Sandbox-side discovery: the sandbox entrypoint links every `/mnt/skills/public/*` into `~/.claude/skills/` (`Dockerfile:435-438`) and the sandbox README points at `/mnt/skills/` (`Dockerfile:352,377`), so Claude Code inside the sandbox (terminal, `sub_agent`) can still find `describe-image` through its own skill discovery and get `VISION_API_KEY not set`. Hiding applies to the three orchestrator listings only; the skill files and links stay. (The entrypoint is being moved by #681; changing it here would collide.)
  - `system_prompt.py:216` says `view` returns an AI description for text models, which `openwebui/tools/computer_use_tools.py:1002-1008` does not do; tracked separately (issue-scribe follow-up).

## Triage

```text
Issue type: bugfix
Fixture level: compact
Upstream suggested level: absent
Blast radius: system prompt and sub-agent skill listings (all users), describe-image output language
Selected risk packs: Legacy compatibility (configured Vision still lists the skill; no-email template path); Documentation / migration notes
Evidence floor: red-first pytest for both renderers, the no-email path and describe.py's request body; mutation proof; full tests/orchestrator 0 new failures
```

`design.md` omitted (compact).

## Capabilities

### New Capabilities

- `ocu-describe-image-vision`

## Impact

OCU: `computer-use-server/skill_manager.py`, `computer-use-server/system_prompt.py`, `skills/public/describe-image/{SKILL.md,scripts/describe.py}`, `deploy/production-like-test/{compose.core.override.yml,NETWORK-HARDENING.md}`, tests under `tests/orchestrator/` (and the describe-image script test if one exists), `CHANGELOG.md`. Also `README.md`, `docs/INSTALL.md`, `.env.example`, `docs/DYNAMIC-SKILLS.md`. Deployment: `skill_manager.py` and `system_prompt.py` ship in the computer-use-server image; `SKILL.md` and `describe.py` ship in the sandbox (workspace) image (`Dockerfile:648`, native skills do not use the skills cache, `skill_manager.py:378-384`), and existing sandboxes keep the old files until recreated. In the deployment the skill is hidden, so the sandbox-image part has no effect there; the packaging note says so.
