## Decisions

- **Seam (as built, two calls per tool).** `name_generated_images(images, name, user)` runs inside the existing `image_files` comprehension, before `Chats.add_message_files_by_id_and_message_id` and the `chat:message:files` event, and renames this call's `images` in place, so the persisted entry, the event and the result carry the new name. `save_generated_images(chat_id, user, images)` runs after the event, while the result is built, so a slow or stuck OCU never delays the image or drops it on Stop. builtin.py stays at the owner-approved ceiling of 4534 lines. All logic lives in the fork module, following `utils/ocu_sandbox_cleanup.py` (env gate, `OcuClient`, logging). The rename uses `Files.update_file_name_by_id` (column and meta).
- **Bytes.** Read each image through WebUI's storage layer by file id (`Files.get_file_by_id` → `Storage.get_file(row.path)`), the same way #707's wrapper does; never from a URL or a client path. Content type stays the generated one.
- **Upload.** `OcuClient.upload_file(chat_id, name, data, attachment_id)` → `POST /api/uploads/{chat_id}/{quote(name)}` with the internal bearer and `X-OCU-Attachment-Id`; returns OCU's `filename` (the stored, possibly suffixed name). Redirects are errors. Timeout bounded (the existing client session's 30 s).
- **Authorization.** Execution authority, not read access: `Chats.is_chat_owner(chat_id, user.id)` (AGENTS.md note 1). Channels (`channel:` ids) and temporary chats are skipped.
- **Result text.** Keep upstream's message; add `"workspace_files": ["/mnt/user-data/files/<stored>", …]` and one sentence: the image is saved in the workspace at those paths and must not be embedded again. On failure add `"workspace_error"` with a short reason and no stack trace. The images list is unchanged.
- **Receipt interplay.** #707's `_chat_image_ids` → `_imported_attachment_ids` skips ids with receipts, so the next OCU tool call does not upload again. Verify with the real OCU receipt format (read `uploads.py`), not by assumption.
- **No sandbox needed.** Verify in OCU that `store_upload` writes the chat's file directory without starting a sandbox; if it does need one, stop and report.

- **Name.** Tool docstrings describe `name` as a short descriptive file name in the user's language, without extension. Cleanup in the fork module: Unicode NFC; drop `/`, `\`, NUL and other control characters; trim whitespace and leading dots; collapse runs of whitespace to one space (OCU `check_upload_name` accepts spaces and Unicode, and its own collision suffix ` (2)` has a space); cap at 60 characters; append the extension from the stored content type (`mimetypes.guess_extension`, `.png` for `image/png`). Empty → `generated-image`. The WebUI display name is updated through the Files model's metadata update (check `Files.update_file_metadata_by_id` or the equivalent), not by renaming storage paths.
- **Upstream diff.** `builtin.py` gains the `name` parameter and its docstring line on both tools, and passes it to the fork call; nothing else.

## Risks

- Generation latency grows by one local upload per image (small).
- Upstream `builtin.py` diff must stay a few lines per tool.
