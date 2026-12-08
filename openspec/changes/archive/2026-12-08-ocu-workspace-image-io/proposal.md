## Why

Acceptance on the VPS (2026-11-03) showed two gaps that block video production:

- **The model cannot look at images.** OCU's MCP `view` returns a list (`Image: <path>` plus an `image_url` dict) from a function annotated `-> str`, so FastMCP fails output validation: `Error executing tool view: 1 validation error for viewOutput`. The Open WebUI wrapper keeps only text parts anyway. The Remotion skill relies on looking at check frames. The VPS chat model (`qwen3.8-27b`) accepts images: given a check frame as `image_url`, it described it correctly.
- **Images generated in the chat cannot reach the sandbox.** WebUI's built-in `generate_image` stores each image as a WebUI file and records it in the message's `files`. The sandbox has no network, and the wrapper syncs only the request's `__files__` (user uploads), so the model cannot put generated pictures into a video. The owner chose to sync chat-generated images over adding a separate OCU image tool, so the admin-panel image settings stay the only image configuration.

## What Changes

- MCP `view` returns an MCP image content block (JPEG, longest side ≤ 768, quality 70) plus the `Image: <path>` text, without the validation error.
- The wrapper's `view` returns the image as a `data:image/jpeg;base64,…` string. Upstream `process_tool_result` turns such a string into an LLM-only `input_image` (`middleware.py` 1124-1129, 5812-5818), so the model receives the picture and the chat history keeps only a short text. When the model's metadata explicitly says `capabilities.vision == false`, the wrapper returns a text error instead, so a text-only model never receives an image.
- Before each tool call, the wrapper syncs every image file recorded in the chat's messages (type `image`, URL `/api/v1/files/<id>/content`, a WebUI file that exists) into `/mnt/user-data/files/` through the existing receipted upload path, so each file id is imported once. The tool result names the sandbox paths of newly synced images.
- The remotion skill tells the model how to use both: view check frames with `view`, and copy synced images into `public/`.

## Capabilities

### New Capabilities

- `ocu-workspace-image-io`

## Impact

OCU: `computer-use-server/mcp_tools.py` (`view`), `openwebui/tools/computer_use_tools.py` (version bump), `skills/public/remotion/SKILL.md`, tests, docs. Deployment: the computer-use-server and workspace (open-computer-use) images are rebuilt, and init must be re-run so the stored tool source is replaced. WebUI: none.
