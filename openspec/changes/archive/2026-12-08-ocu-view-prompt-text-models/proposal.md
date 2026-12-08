## Why

#727 (OCU `main` 128dd63): the system prompt (`computer-use-server/system_prompt.py:216`) says "The `view` tool works with images — it returns the image for vision models or an AI description for text models." Neither side does that: the Open WebUI tool wrapper refuses an image path for a model whose capabilities mark vision off (`openwebui/tools/computer_use_tools.py:1001-1008`, error text pointing at `bash_tool`), and the server's `view` only returns an `ImageContent` (`computer-use-server/mcp_tools.py:769-792`). Text-only models are told to expect a description that never comes.

## What Changes

- Replace only the second sentence of `system_prompt.py:216` with:

  ```text
  The `view` tool returns the image unless the chat model's capabilities mark vision as off; then it returns an error instead, and an image-description skill (if one is listed in <available_skills>) or `bash_tool` (`file`, `ffprobe`) is the way to inspect the image.
  ```

  The rest of the line (always call `view` on images you create; "Without `view`, you are blind. Never describe an image you haven't viewed.") stays. The sentence states the tool's real condition (`_model_cannot_view_images`, `computer_use_tools.py:67-77`, true only when `capabilities.vision is False`; a model with vision unset still gets the image). It names no skill: #720 hides `describe-image` when Vision is unconfigured and asserts no rendered prompt names it, and this line is in `SYSTEM_PROMPT_BEFORE_SKILLS`, rendered in every prompt.

- The tool's error text (`computer_use_tools.py:1004-1007`) is not changed: the tool cannot know whether an image-description skill is listed (#720 hides it without Vision), so naming one there would mislead, while `bash_tool` exists in every deployment. The existing tests (`tests/test_tools.py:1878,1900`) gain an assertion that the text names `bash_tool`.
- `docs/KNOWN-BUGS.md:64-76` (item 5) still says MCP tools cannot return images to the model and recommends describe-image; since #706 `view` returns an `ImageContent`. The item is updated to the current behavior (image returned; vision-off models get an error naming `bash_tool`).
- CI wiring (carried over from the #720 review, P2): `.github/workflows/build.yml` `pytest-orchestrator` job (`:250-255`) also runs `python -m pytest tests/test_describe_image.py -v`, so the describe-image language behavior is guarded in CI. CI file change; the PR says so.
- Non-goal: making `view` return a Vision description (the issue's alternative; depends on Vision, which the deployment does not provide, #720).

## Triage

```text
Issue type: bugfix
Fixture level: compact
Upstream suggested level: absent
Blast radius: one sentence of the system prompt for every chat
Selected risk packs: Documentation / migration notes (CHANGELOG)
Evidence floor: red-first prompt test; tool fallback assertion; #724 prompt tests still green
```

`design.md` omitted (compact).

## Capabilities

### New Capabilities

- `ocu-view-prompt-text-models`

## Impact

OCU `computer-use-server/system_prompt.py`, its tests (e.g. `tests/orchestrator/test_prompt_generated_images.py` style or a new module), `tests/test_tools.py`, `CHANGELOG.md`. `docs/KNOWN-BUGS.md`. Deployment: computer-use-server image only; no `init.sh` re-run (the tool is unchanged).
