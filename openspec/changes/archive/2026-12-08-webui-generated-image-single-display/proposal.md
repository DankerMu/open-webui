## Why

On the acceptance VPS (OCU d61ef3b + WebUI 086ebcd) a generated image shows twice: once from `generate_image`, and again because the model's final answer embeds `![雪崩](http://localhost:8082/ocu/files/<chat>/雪崩.png)` (#724). OCU's system prompt (`computer-use-server/system_prompt.py`, `<sharing_files>`) tells the model to embed every image in `/mnt/user-data/files/` with Markdown image syntax, and #714 now saves generated images there. WebUI's `WORKSPACE_NOTE` (`backend/open_webui/utils/ocu_image_workspace.py`) only forbids embedding the `workspace_files` paths, not the `/files/` URL or a link.

Replaying the real chat against deepseek-v4.1-flash, 16 runs per variant: current text re-embeds 7/16 and links again 15/16; the WebUI note alone or the OCU exception alone each leave 1/16 links and 1 stray tool call; both together give 0/16 on all three.

## What Changes

- OCU `system_prompt.py`: right after the image-embedding rule, add the exception sentence (exact text in tasks.md). The rule itself and every other sentence stay as they are.
- WebUI `ocu_image_workspace.py`: when the image was emitted to the chat, `workspace_note` becomes the new sentence (exact text in tasks.md); when it was not (no event emitter), the old note stays, since that image was never shown. The fork's existing hook call in `builtin.py`'s emitter branch passes `shown=True`; upstream's `message`, the result keys and everything else stay as they are.
- The wording is the one measured above; changing it voids that evidence.

## Triage

```text
Issue type: bugfix
Fixture level: compact
Upstream suggested level: absent
Blast radius: model answers after image generation (duplicate image or link); other images the model creates in the workspace (charts, screenshots) must still be embedded
Selected risk packs: Documentation / migration notes (decision-record amendment, OCU CHANGELOG, DEPLOY-AGENT line); Release / packaging (both images in one release); others not selected (tasks.md §4)
Evidence floor: OCU system-prompt tests + WebUI ocu_image_workspace tests, red first; make lint-scoped, coverage-gate, anti-drift, decisions-verify, doc-gate; real-model replay on the VPS after deploy
```

`design.md` omitted (compact).

## Capabilities

### New Capabilities

- `webui-generated-image-single-display`

## Impact

OCU: `computer-use-server/system_prompt.py` and its tests. WebUI: `backend/open_webui/utils/ocu_image_workspace.py` and `backend/open_webui/test/routers/test_generated_image_workspace.py`. Two PRs (OCU, WebUI), one issue. Deployment: open-webui and computer-use-server images rebuilt (`system_prompt.py` is copied into the computer-use-server image, `computer-use-server/Dockerfile:23`).
