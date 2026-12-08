## ADDED Requirements

### Requirement: Video switch gates the remotion skill

The deployment SHALL install a toggle filter `video_production_filter`, active and global, so that every model's integrations menu shows a "视频制作" switch that is off by default. The Computer Use filter SHALL treat a request as video-enabled exactly when the request metadata's `filter_ids` contains `video_production_filter` and that id is among the model's active toggle filters, so deactivating the filter turns the feature off. For a video-enabled request, it SHALL fetch `/system-prompt` with `X-OCU-Features: video`. OCU SHALL then list a `remotion` skill at `/mnt/skills/public/remotion/SKILL.md` in `<available_skills>`. Without the feature, the rendered prompt SHALL be byte-identical to the prompt without this change. Prompt caches in the filter and in OCU SHALL key on the feature set, the filter's outlet SHALL keep working with that key, and enabling the feature SHALL NOT alter cached skill lists used by other requests. OCU SHALL reject an unknown feature value with 400.

#### Scenario: Switch on

- **WHEN** a user turns on 视频制作 and sends a message in a saved chat
- **THEN** the model's system prompt lists `remotion` with its location, and the user's other skills are unchanged

#### Scenario: Switch off in the same chat

- **WHEN** the next message in that chat is sent without the switch
- **THEN** the system prompt does not list `remotion`, and no cached video-enabled prompt is reused

#### Scenario: Filter deactivated by an admin

- **WHEN** an admin deactivates `video_production_filter` and a client still sends its id
- **THEN** the system prompt does not list `remotion`

#### Scenario: Unknown feature

- **WHEN** `/system-prompt` receives `X-OCU-Features: video,unknown`
- **THEN** it returns 400 and renders nothing

### Requirement: Offline Remotion in the sandbox

The sandbox image SHALL contain a Remotion template project with exactly pinned dependencies, its installed `node_modules`, and Chrome Headless Shell, all present at build time. A failed download SHALL fail the build. The `remotion` skill SHALL instruct the model to:

- start projects from that template without network access;
- never run `create-video`, `npm install` or `remotion add`, and run Remotion only through `npx --no-install` from inside the project;
- not start Studio;
- run full renders in the background and poll them;
- use `--gl=swangle` for WebGL or three.js content;
- write final media to `/mnt/user-data/files/`.

The vendored official skill SHALL be unchanged and SHALL carry its source and license.

#### Scenario: 2D render without network

- **WHEN** the model follows the skill in a sandbox with no internet access
- **THEN** a 1080p H.264 MP4 of a 2D composition appears in `/mnt/user-data/files/`, which the sidebar's media preview lists

#### Scenario: 3D render

- **WHEN** a composition uses `@remotion/three` and is rendered with `--gl=swangle`
- **THEN** frames show the 3D scene, not a blank or 2D fallback

#### Scenario: Render longer than the command timeout

- **WHEN** a render takes longer than `COMMAND_TIMEOUT`
- **THEN** the background render continues after the tool call returns, and finishes with its output file in `/mnt/user-data/files/`

### Requirement: Server-side speech synthesis

OCU SHALL provide a `generate_speech` tool through MCP and the Open WebUI tool wrapper. The tool SHALL call an OpenAI-compatible `POST {TTS_BASE_URL}/audio/speech` from the orchestrator and write the audio into the chat's outputs under the lifecycle lock. It SHALL return the sandbox path `/mnt/user-data/files/<stored name>` and the size.

- **Credentials.** The TTS key SHALL never be a tool parameter or appear in a sandbox environment, a log line, a tool result, an error or the deployment record.
- **Upstream checks.** Redirects SHALL be refused. A non-2xx status, a non-audio content type, or a body over 50 MB SHALL return an explicit error and write nothing.
- **Configuration.** With `TTS_BASE_URL` empty, the tool SHALL return `speech synthesis is not configured`. An unset `TTS_TIMEOUT_SECONDS` SHALL mean 120. An invalid `TTS_*` configuration, including an explicitly empty timeout or a set URL without a model, SHALL refuse startup.
- **Deleted chats.** A tombstoned chat SHALL be refused with the tool result `Error: chat was deleted`, and nothing SHALL be written.

#### Scenario: Voiceover line

- **WHEN** the model calls `generate_speech` with text, a filename and a voice description
- **THEN** the service receives `input` and `instructions`, the audio file appears in outputs, and the result names its path

#### Scenario: Not configured

- **WHEN** `TTS_BASE_URL` is empty
- **THEN** the tool returns `speech synthesis is not configured` and makes no network call

#### Scenario: Upstream failure

- **WHEN** the service returns 500, a redirect, an HTML body, or times out
- **THEN** the tool returns an explicit error without the key, and no file is written

### Requirement: Sandbox resources and third-party notice

New sandboxes SHALL be created with 2 CPUs and 4 GB of memory, from both the code defaults and the deployment bootstrap. The OCU repository SHALL carry a notice for Remotion and its vendored skills that states the Remotion License tiers and links the license. Neither repository's own license SHALL change.

#### Scenario: New sandbox limits

- **WHEN** a sandbox is created with the deployment defaults
- **THEN** the container has `NanoCpus` of 2e9 and `Memory` of 4 GiB

#### Scenario: Notice present

- **WHEN** someone reads OCU `NOTICE` or `THIRD-PARTY-LICENSES.md`
- **THEN** Remotion 4.0.537, the vendored skills, the free-license eligibility and the Company License requirement are named
