## Why

`routers/images.py:525-528` `upload_image` names a generated image `f'generated-image{mimetypes.guess_extension(content_type)}'`; for `image/png; charset=binary`, `image/jpg` or an unknown type that is `generated-imageNone` (#721). The name reaches the message, the file list and, through #713, the OCU workspace when the model gives no `name`. `utils/files.py:156-159` `upload_audio` has the same `generated-None`, and there it hits every call: its only caller, `get_audio_url_from_base64` (`files.py:174-181`), passes `audio/wav`, for which `mimetypes.guess_extension` returns `None`, so every generated speech file is named `generated-None` today. The fork's `ocu_image_workspace._clean_name` (`:61`) has the same expression with `or ''`: for `image/png; charset=binary` or `image/jpg` a model-named image `cat` is stored as `cat` with no extension.

## What Changes

- One helper in `routers/images.py` (next to `IMAGE_FILE_EXTENSIONS`, e.g. `image_extension(content_type)`): strip parameters, lower-case, `IMAGE_FILE_EXTENSIONS.get(...) or mimetypes.guess_extension(...) or '.png'`. `get_image_file_item` (`:162`), `upload_image` (`:525`) and the fork's `_clean_name` (`ocu_image_workspace.py:61`, by import) use it; no second table.
- `upload_audio`: strip parameters and lower-case, then a small audio table (`audio/wav`, `audio/x-wav`, `audio/wave` → `.wav`; `audio/mpeg` → `.mp3`) or `mimetypes.guess_extension(...)` or `.wav`. The name format `generated-{ext}` stays (`generated-.wav`); upstream renames to the file id on upload.
- Callers keep their signatures: `upload_image` at `routers/images.py:677,721,728,785,832,1056,1106,1190` and `utils/files.py:105`; `upload_audio` at `utils/files.py:181`.
- Upstream files: minimal diff (AGENTS.md note 4), a few lines each.

## Triage

```text
Issue type: bugfix
Fixture level: compact
Upstream suggested level: absent
Blast radius: file names of generated images and speech audio
Selected risk packs: Legacy compatibility as a regression check only (known image types keep today's names; not an external contract); others not selected (tasks.md)
Evidence floor: unit tests red first; make lint-scoped, coverage-gate
```

`design.md` omitted (compact).

## Capabilities

### New Capabilities

- `webui-generated-file-extension`

## Impact

WebUI upstream files `backend/open_webui/routers/images.py`, `backend/open_webui/utils/files.py` (a few lines each), the fork module `backend/open_webui/utils/ocu_image_workspace.py`, and fork tests. No OCU change.
