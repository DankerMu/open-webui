## 1. Fixture

- [x] 1.1 Proposal, tasks, spec.

## 2. Exact text (measured, emitter branch; do not reword)

OCU exception, its own paragraph directly after the line that starts `For IMAGE files (screenshots, charts, diagrams, photos), use markdown image syntax`:

```text
Exception: an image that the image generation tools (`generate_image`, `edit_image`) returned is already shown in the chat. Do not embed it or link to it again, even though it is saved in `/mnt/user-data/files/`.
```

WebUI `WORKSPACE_NOTE`:

```text
The image is already shown to the user. It is also saved in the chat workspace at the workspace_files paths, for use in later files. Do not show it again: no Markdown image, link or URL for it in your reply.
```

## 3. Branches

- **Emitter branch** (`builtin.py` `generate_image`/`edit_image`, `if __event_emitter__ and image_files:`): the image was emitted, so `workspace_note` is the new text. The existing #714 hook call there becomes `save_generated_images(__chat_id__, user, images, shown=True)`; only that call's arguments change, no line is added to `builtin.py` (ceiling 4534 stays).
- **No-emitter branch** (the `workspace = await save_generated_images(...)` line before the plain return): the image was never shown, so `shown` defaults to `False` and `workspace_note` stays the old text, `The image is saved in the chat workspace at the workspace_files paths. Do not embed the workspace_files paths as images.` `test_call_without_an_event_emitter_lists_the_workspace_paths` keeps asserting the old note and that no "already shown" claim is made.
- **Non-goal:** the OCU exception sentence also reaches the no-emitter branch when the OCU filter is active. That branch only happens for direct API calls without a `message_id`, where no browser message shows the image; accepted, not fixed here.

## 4. Risk packs

- Documentation / migration notes: selected.
  - WebUI: amend `docs/decisions/implemented/feature/2026-11-03-generated-image-workspace.md` (Result paragraph, ~:28), which states the old note's rationale; record #724, the measured numbers and the two notes by branch. `make decisions-verify`, `make doc-gate`.
  - OCU: Unreleased `CHANGELOG.md` entry (OCU `CLAUDE.md` definition of done).
  - Package: DEPLOY-AGENT 7A gets one line (orchestrator).
- Release / packaging: selected. The prompt is baked into computer-use-server (`computer-use-server/Dockerfile:23`) and the note into open-webui; one side alone still leaves 1/16 re-links in the measurement, so both images go out in the same release (task 6.3, evidence e).
- Public API / CLI / script entry: not selected; `/system-prompt` response text changes, its shape does not; `workspace_note` keeps its key and type.
- Legacy compatibility: not selected; the image-embedding rule for other images is unchanged (asserted by a test).
- All other packs: not selected (no IO, auth, schema, concurrency or limits change).
- Leftover: `docker_manager.py` writes the rendered prompt into a chat's workspace `README.md` when its container is created, so chats created before the upgrade keep the old text there. Evidence e therefore measures the system message, and the browser check uses a new chat.

## 5. Evidence

- a. OCU pytest, red first: the rendered prompt (`build_system_prompt` / `SYSTEM_PROMPT_TEMPLATE`, with and without skills) contains the exception paragraph immediately after the image rule, exactly once; the image rule and the good examples are unchanged.
- b. WebUI pytest, red first: emitter branch → `workspace_note` equals the new text; no-emitter branch → the old text; `workspace_files`, `workspace_error` and the upstream `message` are unchanged in both; `generate_image` and `edit_image` both.
- c. Mutation proof: drop the exception; restore the old note in the emitter branch; pass `shown=True` in the no-emitter branch.
- d. Gates: OCU system-prompt tests; WebUI `pytest` of the module, `make lint-scoped`, `make coverage-gate`, `make anti-drift`, `make decisions-verify`, `make doc-gate`.
- e. After deploy (orchestrator): replay chat `60790498-9e09-4739-b9be-1901a14f7fd6` (雪崩) on the VPS against deepseek-v4.1-flash with the deployed OCU prompt template and the deployed note, 10 runs: 0 answers with a Markdown image and 0 with a link to the image. Owner draws one image in a new chat in the browser: one image in the message.

## 6. Implement

- [x] 6.1 OCU exception sentence + tests (#724).
- [x] 6.2 WebUI workspace note + tests (#724).
- [ ] 6.3 Package, VPS upgrade, evidence e.
