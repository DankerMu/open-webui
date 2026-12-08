## 1. Fixture

- [x] 1.1 Proposal, tasks, spec.

## 2. Risk packs

- Legacy compatibility: selected, as a regression check (not an external contract): the image names below that are correct today stay as they are.
- Others: not selected (no IO path change beyond the name, no auth, schema, config, release or API change).

## 3. Evidence

Literal expected names (platform-independent; `guess_extension` differs between macOS and Ubuntu, so the tests must not rely on it for the red cases):

| Call                                              | Content type                            | Expected name                                       | Red today                   |
| ------------------------------------------------- | --------------------------------------- | --------------------------------------------------- | --------------------------- |
| `upload_image`                                    | `image/png; charset=binary`             | `generated-image.png`                               | yes (`generated-imageNone`) |
| `upload_image`                                    | `image/jpg`                             | `generated-image.jpg`                               | yes                         |
| `upload_image`                                    | `image/x-unknown`                       | `generated-image.png`                               | yes                         |
| `upload_image`                                    | `image/png`, `IMAGE/PNG`                | `generated-image.png`                               | no (keep)                   |
| `upload_image`                                    | `image/jpeg`, `image/webp`, `image/gif` | `.jpg`, `.webp`, `.gif` per `IMAGE_FILE_EXTENSIONS` | keep; assert the literal    |
| `upload_audio`                                    | `audio/wav` (the only real input)       | `generated-.wav`                                    | yes (`generated-None`)      |
| `upload_audio`                                    | `audio/x-unknown`                       | `generated-.wav`                                    | yes                         |
| `_clean_name('cat', 'image/png; charset=binary')` | —                                       | `cat.png`                                           | yes (`cat`)                 |
| `_clean_name('cat', 'image/jpg')`                 | —                                       | `cat.jpg`                                           | yes                         |
| `_clean_name('cat', 'image/png')`                 | —                                       | `cat.png`                                           | keep                        |

`audio/mpeg` is not reachable from today's callers; assert `generated-.mp3` only as a table check.

- a. Seam: monkeypatch `open_webui.routers.images.upload_file_handler` (bound at `images.py:32`) and `open_webui.utils.files.upload_file_handler` (`files.py:25`) with a fake that records `file.filename` and returns an object with `.id`, `.filename`, `.meta`; a `request` stub with `app.url_path_for`; metadata without `chat_id`/`message_id` so `Chats.insert_chat_files` is not called. Do not mock `upload_image`/`upload_audio` themselves (unlike `test_images_aspect_ratio.py:238`). `_clean_name` is a plain function.
- b. Mutation: restore bare `guess_extension` in `upload_image`, in `upload_audio`, and in `_clean_name` → red each.
- c. Gates: the test modules' pytest (after #695 lands, or with tracked static checked before/after), `make lint-scoped`, `make coverage-gate`, `make anti-drift`; the existing `test_generated_image_workspace.py` stays green.

## 4. Implement

- [x] 4.1 Extension helper for generated image names, audio fallback, `_clean_name` reuse (#721).
