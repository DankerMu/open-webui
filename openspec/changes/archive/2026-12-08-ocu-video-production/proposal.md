## Why

The owner wants the model to make videos with Remotion in a chat's sandbox. A user turns on a "视频制作" switch in the chat input's integrations menu, like other Open WebUI switches. The model then sees a `remotion` skill in its available skills and can write, render and voice a video.

The owner has already proven the workflow on a desktop project (`~/Desktop/动效库`). It is a Remotion 4.0.537 project with the official `remotion-best-practices` skill. It renders 2D explainers, a three.js debris-flow scene, and narrated lessons, using a local Breeze-TTS-2 voice model.

Today none of this reaches the deployment:

- The sandbox image has Node 22, ffmpeg and CJK fonts (`Dockerfile:96,134`; `apt-packages.txt:54,74`). It has no Remotion packages and no Chrome Headless Shell.
- The deployed sandbox has no general internet access, so the official skill's `npx create-video@latest` and `npm i` steps cannot run.
- `COMMAND_TIMEOUT=120` ends any foreground render longer than two minutes.
- Sandboxes are capped at 1 CPU and 2 GB, which is too small for video work.
- Nothing synthesizes speech. The owner will deploy Breeze-TTS-2 as a service later.

## What Changes

- **Sandbox image (OCU).**
  - A Remotion 4.0.537 template project is preinstalled with its dependencies. Chrome Headless Shell is downloaded at build time by `npx remotion browser ensure`.
  - A `remotion` skill is added at `/mnt/skills/public/remotion/`. It consists of the official skills, vendored unchanged, plus our own `SKILL.md`. Ours states the sandbox rules: start from the template offline, no Studio, render in the background, use `--gl=swangle` for WebGL and three.js, write the final files to `/mnt/user-data/files/`, and use `generate_speech` for voiceover.
  - The skill is not in the default skill list.
- **Video switch (OCU, Open WebUI functions).** An existing deployment picks up the new and changed functions only after its init marker is removed and the init re-run.
  - A new toggle filter, `video_production_filter`, is installed active and global by the deployment init. It shows as a switch in every model's integrations menu and is off by default. Its `inlet` does nothing.
  - The Computer Use filter reads the request's enabled filter ids. When the video switch is among them, it fetches `/system-prompt` with `X-OCU-Features: video`. OCU then adds `remotion` to `<available_skills>` for that request only.
  - When the switch is off, the prompt is unchanged.
- **Speech synthesis (OCU).**
  - A new MCP tool, `generate_speech(text, filename, instructions?, voice?)`, also exposed through the Open WebUI tool wrapper. The orchestrator calls an OpenAI-compatible `POST {TTS_BASE_URL}/audio/speech` and writes the audio into the chat's outputs.
  - The key never reaches the model, the sandbox, logs, results or the deployment record.
  - Without `TTS_BASE_URL`, the tool returns an explicit "speech synthesis is not configured" error.
- **Sandbox resources (OCU).** All sandboxes get 2 CPUs and 4 GB: the code defaults and `bootstrap-test.sh` change to `CONTAINER_CPU_LIMIT=2.0` and `CONTAINER_MEM_LIMIT=4g`.
- **Third-party notice (OCU).** `NOTICE` and `THIRD-PARTY-LICENSES.md` name Remotion and its skills, which are under the Remotion License. They state that individuals, for-profit companies with up to 3 employees and non-profits may use it free, and other companies need a Remotion Company License. The two repositories keep their own licenses.

## Owner decisions (2026-11-02)

- The organization is a non-profit, so it is eligible for Remotion's free license.
- The repositories add a third-party NOTICE for Remotion. They do not relicense.
- 2 CPU / 4 GB applies to every sandbox, not only to video chats.
- The speech interface is built now; Breeze-TTS-2 is deployed by the owner later.
- 3D (WebGL / three.js) is in scope through software rendering (`--gl=swangle`). Render time is measured, not promised.

## Out of scope

- Remotion Studio live preview: the browser cannot reach sandbox ports. The model shows still frames and the final MP4 instead, and the sidebar plays media (#689).
- GPU rendering.
- Bundling a TTS model. Breeze-TTS-2's model license is BreezeBlue's research and non-commercial license; the image carries no model weights.
- Gating installed skills: the switch decides what the chat model is told. The skill is installed in every sandbox, and sub-agents and the terminal's Claude can find it through `~/.claude/skills`.

## Impact

- OCU:
  - `Dockerfile` (template, Headless Shell);
  - `skills/public/remotion/`;
  - `computer-use-server/` (`system_prompt.py` / `skill_manager.py` feature-gated skill, `app.py` header parsing, `mcp_tools.py` `generate_speech`, `docker_manager.py` resource defaults, a speech client module);
  - `openwebui/functions/computer_link_filter.py` and a new `openwebui/functions/video_production_filter.py`;
  - `openwebui/tools/computer_use_tools.py`;
  - deployment `init/run-init.sh`, `openwebui/init.sh`, `bootstrap-test.sh`, `compose.core.override.yml`, `write-deployed-version.sh`, `NETWORK-HARDENING.md`;
  - resource defaults in `computer-use-server/README.md`, `.env.example`, and `helm/computer-use-server/values.yaml`;
  - NOTICE, THIRD-PARTY-LICENSES, README, CHANGELOG, tests.
- WebUI: the `constraints.yaml` OCU pin, a decision record, and UI evidence that the switch appears and that the real Computer Use filter asks OCU for the video feature only while it is on.
- Specs: new `ocu-video-production`.
- Ordering: lands after `ocu-sandbox-wake-retention` 4.2 and 4.3, because both touch `docker_manager.py`, `app.py` and `bootstrap-test.sh`.
