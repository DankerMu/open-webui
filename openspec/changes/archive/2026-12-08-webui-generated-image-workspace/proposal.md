## Why

On the acceptance VPS the model drew an image, the image showed in the message, and the model then embedded it a second time as `![雪崩](…/ocu/files/<chat>/generated-image.png)`, which rendered as "图片不可用" with OCU's preview/archive buttons under it (#713). The image was only a WebUI file: #707 copies chat images into the workspace before the next OCU tool call, and this chat made none. The OCU system prompt teaches the model that workspace files are at `/ocu/files/<chat>/<name>`, so it guessed a name, and the guess 404'd. Repeated generations share the name `generated-image.png`, and the workspace suffixes collisions, so a guess is unreliable anyway.

## What Changes

- After `generate_image` or `edit_image` saves its images, WebUI uploads each one into the chat's workspace (`/mnt/user-data/files/`) through OCU's existing `POST /api/uploads/{chat_id}/{name}` with `X-OCU-Attachment-Id: <WebUI file id>`, so #707's sync later skips it.
- The tool result keeps telling the model the image is already visible and must not be embedded again, and adds the stored workspace path that OCU returned, so any link the model writes is the real one.
- Only when the workspace is enabled (`ENABLE_OCU_WORKSPACE`), the chat is a saved chat, and the requesting user owns it (`Chats.is_chat_owner`). Otherwise nothing is uploaded and the result is as today.
- If OCU is unreachable or refuses, the image is still shown, the result says it was not saved to the workspace, and a warning is logged. Image generation does not fail.

- Images get a descriptive name instead of `generated-image.png` (owner request): both tools take an optional `name` argument that the model fills from the user's request and the image content (for example `雪崩`, `sunset-beach`), without an extension. The workspace copy is stored under that name plus the real extension (OCU suffixes duplicates), and the WebUI file's display name is set to the same name. Missing or empty after cleanup → `generated-image`. `routers/images.py`'s per-engine upload paths are not changed.

## Capabilities

### New Capabilities

- `webui-generated-image-workspace`

## Impact

WebUI: a new fork module (e.g. `backend/open_webui/utils/ocu_image_workspace.py`) with tests; an upload method on `utils/ocu_client.py`'s `OcuClient`; a minimal call in upstream `backend/open_webui/tools/builtin.py` (`generate_image`, `edit_image`). OCU: none. Deployment: the open-webui image is rebuilt.
