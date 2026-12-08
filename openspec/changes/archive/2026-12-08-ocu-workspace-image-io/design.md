## View returns images

- `view` resizes to JPEG quality 70, longest side ≤ 768 (was 80 / 1280), because upstream persists tool images in the chat and re-sends them on every later request; the skill limits viewing to one 2x2 contact sheet of ≤ 4 check frames per render and returns `[TextContent("Image: <path>"), ImageContent(data=<b64>, mimeType="image/jpeg")]` using FastMCP's supported image return, with a return annotation FastMCP accepts. Text and directory paths are unchanged.
- Wrapper `_extract_text` keeps text behaviour. `view` alone looks for an `ImageContent` item. When it finds one, it returns `data:<mimeType>;base64,<data>`, a string that must start with `data:image/` for upstream to route it. The `Image: <path>` text is dropped: upstream replaces the result with `view: Image file read successfully.`
- Vision guard: when the chat model in `__metadata__["model"]` (not `__model__`, which upstream sets to the task model) has `info.meta.capabilities.vision` explicitly `False`, `view` returns `Error: this model cannot view images; …`, before any MCP call for an image path. A missing value counts as vision-capable, matching upstream's default.
- Only one image per call, which is what `view` produces.

## Chat-generated image sync

- Source: `Chats.get_chat_by_id(chat_id)`. Walk `chat["history"]["messages"]` values and collect `files` entries with `type == "image"` and a URL matching `^/api/v1/files/([0-9a-f-]+)/content$`. Each id resolves through `Files.get_file_by_id`, and only files that exist are used. The ids join the user attachment ids and go through the resolver below, which yields `{"id", "name", "path"}` entries for `_sync_uploaded_files`. Its receipts skip ids already imported, so each image is uploaded once per chat.
- Authorization: one resolver serves user attachments (`__files__`) and chat-generated images. It takes only the file id, loads the row with `Files.get_file_by_id`, and syncs it only when the requesting chat owner owns it or has read access (`has_access_to_file(id, "read", owner)`); admins get no bypass, matching execution authority. Only the row's stored path is read; client-supplied paths are ignored. Chat images additionally require `chat.user_id` to be the requester and an `image/` content type.
- Cap order: already-imported ids (the `/imports` receipts) are removed first, then the 20 newest remain.
- Result (except on a `view` that returns an image, whose result must stay a bare data URI; there the note is only logged): newly synced generated images are listed as `Synced image: /mnt/user-data/files/<name>` lines in the tool result, through the same channel as `sync_warning`.
- Limits: at most 20 images per call, newest first, to bound the work. A failure to read the chat or a file is logged and skipped; it never fails the tool call.
- Applies to every wrapper tool that already syncs `__files__`.

## Skill

`skills/public/remotion/SKILL.md`:

- check frames: `view` the PNG and judge it;
- pictures: to use images generated in the chat, call any tool (e.g. `bash_tool` with `ls /mnt/user-data/files`) after generating them, then copy the file into `public/` and use `<Img src={staticFile(...)}/>`.

## Rejected

- **A separate OCU `generate_image` tool**: owner choice. It would need a second image configuration.
- **Returning the image as text JSON**: the model would get a base64 blob.
