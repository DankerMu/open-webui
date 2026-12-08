Change surface:

- OCU:
  - the sandbox image;
  - a new skill directory;
  - feature-gated skills in the system prompt;
  - a speech tool with its client;
  - resource defaults;
  - two Open WebUI functions with their init;
  - notices.
- WebUI: no production code. The switch rides upstream's toggle-filter path, which is already implemented.

## Video switch

Upstream already supports toggle filters end to end:

- A filter whose `Filter` class has the class attribute `toggle = True`, active and global, is listed in each model's `filters` (`backend/open_webui/utils/models.py:432`, read through `getattr` on the instance).
- It renders as a switch in the integrations menu (`src/lib/components/chat/MessageInput/IntegrationsMenu.svelte:329-388`), under the function `name` stored by the init payload (`models.py:301`).
- The selected ids are sent as `filter_ids` (`Chat.svelte:3617`) and kept in request metadata (`main.py:1254`). Filters receive that metadata as `__metadata__` on the chat, channel and task paths (`middleware.py:2521,2633`, `channels.py:1130`, `chat.py:349`).
- A toggle filter runs only when it is selected (`utils/filter.py:79`).

Upstream resets the selection when the user switches chats (`Chat.svelte:850,924,993`), as it does for the other switches. That behavior is kept. A message sent without the switch simply lacks the skill entry, and the chat's video files are untouched.

**Filters.**

- `openwebui/functions/video_production_filter.py` declares `toggle = True` as a class attribute and an icon. Its `inlet` returns the body unchanged.
  - The source avoids the substrings that Open WebUI's `replace_imports` rewrites.
  - The init installs it under the name `视频制作`.
- The Computer Use filter stays the only owner of the system prompt. In `inlet`, it treats the request as video-enabled when both of these hold:
  - `__metadata__["filter_ids"]` contains `video_production_filter`;
  - that id is among `__model__["filters"]` ids, which upstream only populates for an active toggle filter. An admin who deactivates the video filter therefore turns the feature off, even if a client keeps sending the id.

This avoids any ordering or shared state between the two filters. The filter id is a constant shared by both files and by the init scripts.

**Prompt fetch and cache.**

- A video-enabled request adds `X-OCU-Features: video` to the `/system-prompt` fetch. `/system-prompt` is internal-token guarded (`auth_guard.py:41`), so users can affect the header only through the switch.
- The filter's prompt cache key becomes `(chat_id, user_email, features)`.
- `outlet` needs only the public base URL, which does not depend on features. It therefore looks up any entry for the chat by `chat_id` (`computer_link_filter.py:437-442` is rewritten for the new key shape), never by a fixed-width tuple.
- Existing tests that seed the cache with two-tuples move to the new shape. A new test runs a real video-enabled `inlet` fetch followed by `outlet`.

**OCU.**

- `/system-prompt` parses `X-OCU-Features` as a comma-separated set.
  - The only accepted value is `video`.
  - An unknown value returns 400; misconfiguration fails loud.
  - An absent or empty header means no features.
- `render_system_prompt(chat_id, user_email, features)` passes the set to the skills step. With `video`, it renders from a new list, `[*skills, remotion]`, unless `remotion` is already present. It never appends to the list returned by `get_user_skills`, which is the in-memory cache object.
- The render cache key gains the feature set.
- A request without a user email renders the fixed template and gets no `remotion` entry; evidence a has a test for it.
- Other callers (MCP initialize, `/home/assistant/README.md`, `sub_agent`) pass no features and are unchanged.
- `remotion` is not in `DEFAULT_PUBLIC_SKILLS`.
- Its description in `NATIVE_PROMPT_DESCRIPTIONS` says the skill makes videos with Remotion, including voiceover and 3D, and that `SKILL.md` must be read first.
- The entrypoint links every `/mnt/skills/public/*` into `~/.claude/skills` (`Dockerfile:432-438`), so sub-agents and the terminal's Claude can see `remotion` regardless of the switch. That is accepted: the switch gates what the chat model is told, not what is installed.

**Init.**

- `deploy/production-like-test/init/run-init.sh` copies `video_production_filter.py` next to `computer_link_filter.py` (`:135-137`).
- Both it and `openwebui/init.sh` install the filter the way they install `computer_use_filter`: create or update, then make it active and global through the two toggle endpoints.
- The install is idempotent.
- A failed install fails the init loudly.
- Both init scripts exit early when their marker exists (`openwebui/init.sh:51-55`). An existing deployment therefore gets the new filter, the changed Computer Use filter, and the tool source with `generate_speech` only after the marker is removed and the init re-run (the #590 procedure in `NETWORK-HARDENING.md`). DEPLOY-AGENT gives that procedure.
- A check in the style of `remove-wrapper-model.py` verifies that the stored source of both filters and the tool equals the shipped files byte for byte. Open WebUI's `replace_imports` rewrites tool sources too (`routers/tools.py:391,533`), so the existing substring assertions in `test_remove_wrapper_model.py:239-243` extend to `computer_use_tools.py` and `video_production_filter.py`.

## Sandbox image

- **Template.**
  - `/opt/remotion-template/` contains `package.json` and `package-lock.json` pinning, exactly at 4.0.537 with the desktop project's React 19.2.3 / three 0.186.1 pairing:
    - `remotion` and `@remotion/cli`;
    - every other `@remotion/*` package the vendored skill references that works offline, such as `media`, `captions`, `three`, `transitions`, `shapes`, `paths`, `layout-utils`, `gif`, `lottie` and `fonts`. The implementer derives the full list by grepping the vendored skill;
    - `@react-three/fiber`, `three` and `zod`.
  - The final list is fixed in that `package.json` and repeated in `SKILL.md`. Excluded, because they need network at render time: `@remotion/google-fonts`, map tiles, and browser transcription models. `SKILL.md` forbids `npx remotion add`.
  - The template also has a minimal `src/index.ts`, `src/Root.tsx`, `remotion.config.ts` and `tsconfig.json`.
  - `npm ci` runs at build time.
  - `npx remotion browser ensure` downloads Chrome Headless Shell at build time, into the template's `node_modules/.remotion`. Remotion 4.0.537 pins `TESTED_VERSION = '157.0.8080.0'`. The Dockerfile pins the expected sha256 of the downloaded archive or binary and fails the build on a mismatch or a failed download.
  - The tree is owned by root and readable by `assistant`.
- **Project start.** Our `SKILL.md` tells the model to:
  - copy the template, except `node_modules`, to `/home/assistant/videos/<name>/`;
  - symlink `node_modules` to `/opt/remotion-template/node_modules`;
  - always `cd` into the project before running Remotion, because Remotion finds Chrome relative to the working directory;
  - always use `npx --no-install remotion …`, so a missing binary fails instead of reaching for the network;
  - never run `create-video` or `npm install`;
  - never pass `--license-key`. Without network the usage report would retry and stall, and the CLI default reports nothing.
- **Bundler cache.** Remotion's webpack cache defaults to `<package root>/node_modules/.cache`, which resolves through the symlink into the root-owned template. The template's `remotion.config.ts` disables bundle caching. Evidence c checks `render.log` for `EACCES` and records whether disabling caching costs too much time. If it does, the fallback points the cache at a writable project path.
- **Fallback for the symlink.** If bundling through the symlink fails in evidence c, the fallback is copying `node_modules`, about 0.9 GB per project, mostly the Headless Shell. The evidence records which one ships.
- **Retention interaction.** Project sources live in the home volume, which 30-day retention removes. Final MP4s, stills and audio live in `/mnt/user-data/files/`, which retention keeps and the sidebar lists. The skill says so.
- **Rendering.** The skill says:
  - Check frames with `npx --no-install remotion still` first.
  - Run full renders in the background, because `COMMAND_TIMEOUT` is 120 s: `nohup npx --no-install remotion render … > render.log 2>&1 &`. Then poll `render.log` and `ps` until it finishes.
  - Use `--concurrency=2`, matching 2 CPUs.
  - For WebGL and three.js, add `--gl=swangle`.
  - Encode with `--codec=h264 --pixel-format=yuv420p`.
  - Write the result to `/mnt/user-data/files/<name>.mp4` and give the user that file.
  - Do not start Studio.
- **Skill layout.**
  - `skills/public/remotion/SKILL.md` is ours, MIT like `describe-image`. It holds the sandbox rules and routes to the vendored references.
  - `skills/public/remotion/remotion-best-practices/` is the official skill, vendored unchanged from the desktop copy (version 4.0.537), with a `SOURCE.md` naming its origin `remotion-dev/remotion/packages/skills` and its license, the Remotion License.
  - Where the vendored text conflicts with the sandbox, our `SKILL.md` says that our rules win. The conflicts are `create-video`, opening Studio, Google Fonts, `remotion add`, and "don't render the video by default": in the sandbox the user can only see rendered output, so the model renders still frames first and then the final MP4.
  - `SOURCE.md` cites the upstream license file, the Remotion License at the root of `remotion-dev/remotion`, which covers `packages/skills`.

## Speech

- **Tool.** `generate_speech(text: str, filename: str, instructions: str = "", voice: str = "")`, registered in `mcp_tools.py` and mirrored as a method in `openwebui/tools/computer_use_tools.py`, like `bash_tool`.
  - `text` is 1 to 2000 characters.
  - `filename` is a plain name ending in `.mp3` or `.wav`, validated like upload names.
  - `instructions` carries the voice description that Breeze-TTS-2 uses (its `--instruct`).
  - `voice` falls back to `TTS_VOICE`.
- **Upstream call.**
  - The orchestrator sends `POST {TTS_BASE_URL}/audio/speech` with JSON `{model: TTS_MODEL, input, response_format}`. `response_format` comes from the filename extension: `mp3` or `wav`. It adds `voice` only when one is resolved, and `instructions` only when it is non-empty.
  - It sends `Authorization: Bearer {TTS_API_KEY}` only when the key is set, and refuses redirects.
  - The timeout is `TTS_TIMEOUT_SECONDS`.
  - The response must be 2xx, at most 50 MB, with a content type matching the requested format: `audio/mpeg` for mp3, `audio/wav` or `audio/x-wav` for wav.
- **Write.**
  - The audio goes into the chat's outputs through the store function uploads use. That is `_store_upload` (`app.py:637`), which takes `_combined_lock(create=True)` and applies the collision suffix through `uploads.claim_file_no_replace`. The same resource sync uploads do follows.
  - `_store_upload` moves into `uploads.py`, because `app.py` imports `mcp_tools` at load time.
  - `sync_chat_resources` is imported lazily inside the tool, because `mcp_resources.py:43` imports `mcp_tools` at load time.
  - The `HTTPException(403)` that `_store_upload` raises for an invalid name becomes a tool result starting with `Error:`, so the wrapper's `_ERROR_PREFIXES` (`computer_use_tools.py:40-48`) recognizes it.
  - A tombstoned chat is refused as `Error: chat was deleted`, the tool string the lifecycle error path already produces.
  - The tool returns the sandbox path `/mnt/user-data/files/<stored name>` and the byte size.
  - The skill tells the model to measure the duration with `ffprobe` and to copy the file into the project's `public/` for `staticFile()`.
- **Config.** All `TTS_*` variables are read by `computer-use-server` only.

  | Variable              | Unset or empty                                                      | Set                                                 |
  | --------------------- | ------------------------------------------------------------------- | --------------------------------------------------- |
  | `TTS_BASE_URL`        | unconfigured: the tool returns `speech synthesis is not configured` | must be `http(s)://…`, otherwise startup is refused |
  | `TTS_MODEL`           | refuses startup when `TTS_BASE_URL` is set                          | sent as `model`                                     |
  | `TTS_VOICE`           | no default voice                                                    | default `voice`                                     |
  | `TTS_API_KEY`         | no Authorization header                                             | Bearer token                                        |
  | `TTS_TIMEOUT_SECONDS` | unset means 120; explicitly empty refuses startup                   | positive integer, otherwise startup is refused      |
  - Compose passes `${TTS_TIMEOUT_SECONDS-120}`, so unset becomes 120 and an explicit empty value reaches the server and refuses startup. The precedent is `${CONTAINER_MAX_AGE_HOURS-168}` (`compose.core.override.yml:107`). An interpolation test covers unset, empty and set. The other non-secret variables get empty defaults.
  - `bootstrap-test.sh` writes `TTS_BASE_URL`, `TTS_MODEL` and `TTS_VOICE` empty, and `TTS_TIMEOUT_SECONDS=120`, into `runtime.env`.
  - `TTS_API_KEY` follows the provider-key convention: it lives in the 0600 provider env file, never in `runtime.env` (`NETWORK-HARDENING.md:332`). The operator sources that file into the deploy shell, and Compose interpolates `${TTS_API_KEY:-}` into `computer-use-server` only, the same way `DMXAPI_API_KEY` reaches open-webui. An `env_file` entry would hand every provider key to the orchestrator, and the overlay structure test refuses `env_file`.
  - The key never reaches sandbox environments (`_build_container_env` is explicit).
  - `write-deployed-version.sh` reports only whether TTS is configured (decided by `TTS_BASE_URL`), plus the model, voice and timeout, never the key.

- **Errors.** Upstream errors return a short message with the HTTP status and at most 200 characters of body. Any occurrence of the key is removed from that text before it is returned or logged, because an adapter may echo headers. The full URL is never returned.
- **Breeze-TTS-2.** The owner's model is driven by a free-text voice description, not a voice id or reference audio. The desktop tool is a macOS MLX CLI that serves one request at a time, not a server. The deployment must expose the `/audio/speech` shape above, natively or through a thin adapter. That adapter is outside this change. Real-service verification happens when the owner deploys it. Queueing under concurrent users is the adapter's concern; the timeout is configurable for it.

## Resources

- The code defaults in `docker_manager.py` become `CONTAINER_MEM_LIMIT=4g` and `CONTAINER_CPU_LIMIT=2.0`, and `bootstrap-test.sh` writes the same values. `computer-use-server/README.md:594-595` and `.env.example:134-135` change to the same values. The helm chart keeps `2g` / `1.0`: its podman sidecar, which hosts every sandbox, is itself capped at 2 CPU / 4Gi by the chart's own `podman.resources.limits` (`values.yaml:166-172`), so a 4g sandbox would let one sandbox OOM the sidecar and every other sandbox in it. Helm is not on the LAN deployment path; a comment in `values.yaml` names this limit. `write-deployed-version.sh` already reports whatever is set.
- An existing `runtime.env` keeps its value, so production must edit `runtime.env`; DEPLOY-AGENT says so.
- Limits apply at container creation. Docker's default swap equals the memory limit, so memory plus swap is 8 GB.
- Existing containers keep 1 CPU / 2 GB until retention or deletion recreates them, or until the operator runs `docker update --cpus 2 --memory 4g --memory-swap 8g` on `owui-chat-*` containers. That matches what new containers get. DEPLOY-AGENT gives the command.
- Remotion already launches Chrome with `--disable-dev-shm-usage`, so `/dev/shm` needs no change.

## Notices

- OCU `NOTICE` gains a Remotion section, and `THIRD-PARTY-LICENSES.md` gains entries for Remotion 4.0.537, the vendored skills and Chrome Headless Shell.
  - Both state the license tiers: free for individuals, for-profit organizations with up to 3 employees, and non-profit organizations; a Company License is required otherwise.
  - Both point to `https://www.remotion.dev/license`.
- `skills/README.md` adds the remotion row to its licensing table.
- WebUI ships no Remotion code and needs no notice.

## Risk packs

- **Licensing:** the notice text, the vendored skill provenance, and no relicensing.
- **Auth and secrets:**
  - the TTS key's scope;
  - redirect refusal;
  - error redaction;
  - the deployment record;
  - `X-OCU-Features` accepted only on the internal-token route;
  - the model-filter intersection.
- **Config:** `TTS_*` empty semantics, resource defaults, existing `runtime.env` values, and the init marker re-run.
- **Concurrency:** the speech write under the lifecycle lock, and tombstone refusal.
- **Image size and offline delivery:** measured as the size difference of the built workspace image, and recorded with the Headless Shell version and hash.
- **Legacy compatibility:**
  - the prompt is byte-identical when no feature is requested, including with a warm skills cache;
  - the filter's `outlet` works with the new cache key;
  - the Computer Use filter's cache isolation is intact.

## Rejected alternatives

- **The video filter appends the skill to the system message.** This duplicates `build_available_skills_xml` and races the Computer Use filter's insertion. Rejected.
- **Per-chat resource bump when the switch is on.** This needs a WebUI-to-OCU signal plus `docker update` on a live container. The owner chose a global bump.
- **The sandbox calls TTS directly.** This would put the key inside the sandbox. Rejected.
- **Writing our own Remotion guide instead of vendoring.** The official skill is maintained, already proven by the owner, and redistributable under the Remotion License. Rejected.
