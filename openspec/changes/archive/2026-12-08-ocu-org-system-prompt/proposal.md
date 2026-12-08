## Why

For the LAN deployment the owner wants to give the model an identity, house rules and company background, and to edit them as a Markdown file rather than in the admin UI of every model (#712).

## What Changes

- A deploy-side directory `$DEPLOY_ROOT/prompts/` holds `system-prompt.md`. It is mounted read-only into the open-webui container. It is a directory mount because editors save by writing a new file and renaming it, and a single-file bind mount would keep showing the old content. It is not `config/`, which holds `runtime.env` and its keys.
- A new filter function `org_prompt_filter`, installed, activated and made global by the initializer like `video_production_filter`, reads the file on every chat request and puts its content at the front of the system message, before the Computer Use prompt. Edits apply to the next message without a restart.
- It applies to every model and every chat, including temporary chats, and does not depend on computer-use-server.
- An empty (or whitespace-only) file injects nothing.
- `deploy/up.sh` refuses to start when the file is missing, not a regular UTF-8 file, or larger than 64 KiB, with a message naming the path. The filter reports the same conditions as a chat error instead of silently dropping the prompt.
- The bootstrap that writes a new deployment's configuration creates an empty `prompts/system-prompt.md`; NETWORK-HARDENING gains an upgrade step that creates it for existing deployments, and documents editing it.

## Capabilities

### New Capabilities

- `ocu-org-system-prompt`

## Impact

OCU: `openwebui/functions/org_prompt_filter.py` (new), `openwebui/init.sh`, `deploy/up.sh`, the bootstrap, `compose.webui.override.yml`, `deploy/release.py` bind list, tests, NETWORK-HARDENING, CHANGELOG. Deployment: re-run `up.sh` and the initializer once. WebUI: none.
