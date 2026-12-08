## 1. Fixture

- [x] 1.1 Proposal, design, tasks and spec; fixture review (revise twice, applied); `openspec validate ocu-video-production --strict --no-interactive`.

## 2. Risk packs

Licensing, auth and secrets, config, concurrency, image size and offline delivery, legacy compatibility: see `design.md`. Not selected: schema (no migration).

## 3. Evidence

- a. **OCU pytest:**
  - **Prompt:**
    - with no features, the `/system-prompt` output is byte-identical to `origin/main`;
    - `video` adds exactly one `remotion` entry;
    - `video,unknown` returns 400;
    - the cache keys differ by feature set;
    - with a warm skills cache, a video render followed by a plain render for the same email gives the plain prompt byte-identical to before;
    - MCP initialize and `sub_agent` never list `remotion`;
    - a video request without a user email gets the fixed template, without `remotion`.
  - **Filter:**
    - `filter_ids` containing `video_production_filter` adds the header only when the id is also in `__model__["filters"]`, and absent or other ids do not;
    - an enabled and a disabled request in one chat use separate cache entries;
    - a real video-enabled `inlet` fetch followed by `outlet` decorates the message, and the existing tests are moved to the new cache-key shape;
    - the existing `ocu-filter-auth` tests stay green;
    - the video filter's `inlet` returns the body unchanged, `Filter.toggle` is a class attribute that is True, and the source passes the existing `replace_imports` check.
  - **Speech**, against a local stub HTTP server:
    - the request body, `response_format` from the extension, `instructions` omission, the Bearer header only when a key is set, and the written file with its returned path;
    - a content type that does not match the requested format is refused;
    - an invalid filename returns a result starting with `Error:`;
    - not configured;
    - redirect, 500, an HTML content type, an oversize body and a timeout each write nothing and return an error without the key;
    - an invalid filename;
    - a tombstoned chat returns `Error: chat was deleted` and writes nothing;
    - a key echoed in the upstream error body is removed from the result and the log;
    - each invalid `TTS_*` configuration refuses startup, including an explicitly empty timeout, and an unset timeout means 120;
    - compose interpolation of `${TTS_TIMEOUT_SECONDS-120}` for unset, empty and set;
    - `TTS_API_KEY` is absent from `runtime.env` and reaches only `computer-use-server`;
    - the deployment record shows configured yes/no, model, voice and timeout and never the key;
    - the key absent from sandbox environment construction;
    - the Open WebUI wrapper method forwards to the MCP tool.
  - **Resources and init:**
    - the code defaults and `bootstrap-test.sh` give 4g / 2.0;
    - the init installs the video filter active and global, idempotently, and fails loudly on an API error;
    - `run-init.sh` copies the new filter file;
    - the byte-equality check of the stored filters and tool against the shipped files, and the `replace_imports` substring assertions extended to the tool and the video filter;
    - README and `.env.example` show 4g / 2.0; helm keeps 2g / 1.0 with its sidecar-limit comment;
    - deploy structure tests are updated.
- b. **Mutation proof** for:
  - the filter-id check;
  - the cache key's feature set;
  - the unknown-feature 400;
  - the redirect refusal;
  - the content-type check;
  - the key redaction.
- c. **Real engine, run by the orchestrator** on local Docker with the built workspace image and no network for the sandbox:
  - the template copy with the `node_modules` symlink bundles. If it does not, record the `cp -r` fallback;
  - from the project directory, `npx --no-install remotion still` and a background render started through MCP `bash_tool` produce a playable MP4 in `/mnt/user-data/files/`. The composition is long enough, or `COMMAND_TIMEOUT` is lowered on the evidence server, so that the tool call returns before the file appears;
  - `render.log` has no `EACCES`;
  - no network is reachable: the evidence server sets `OCU_SANDBOX_DNS` to an address with no resolver, and `render.log` has no `ENOTFOUND`, `EAI_AGAIN`, `ECONNREFUSED` or `fetch failed`;
  - `docker inspect` of the sandbox shows `NanoCpus` 2000000000 and `Memory` 4294967296;
  - `ffprobe` of the MP4 reports h264 at 1920x1080;
  - a short `@remotion/three` scene rendered with `--gl=swangle` shows 3D in a still frame, which is read and recorded;
  - record the wall times at 2 CPU / 4 GB;
  - record the workspace image size difference;
  - the build verifies the pinned Headless Shell sha256, and a wrong pin fails it;
  - record whether disabling the bundle cache made renders too slow.
- d. **WebUI UI evidence** with `make verify-ui-ocu-repeat SPEC=…` on a spec added for this change:
  - The harness installs both filters as admin through `POST /api/v1/functions/create` and the two toggle endpoints. Their sources are read from the pinned OCU checkout (`.run/open-computer-use`, `constraints.yaml` `ocu_checkout`), never copied into this repo.
  - The integrations menu shows the 视频制作 switch.
  - The OCU stub records `/system-prompt` requests. A message sent with the switch on reaches it with `X-OCU-Features: video`; a message sent with the switch off reaches it without that header.
  - Screenshot and zero console errors.

## 4. Implement

- [x] 4.1 (#701) OCU image and skill: template with Headless Shell, `skills/public/remotion/` (our `SKILL.md` plus the vendored official skill with `SOURCE.md`), NOTICE / THIRD-PARTY-LICENSES / skills README, evidence c.
- [x] 4.2 (#702) OCU switch and prompt: `X-OCU-Features` parsing, feature-gated `remotion` skill and cache key, Computer Use filter forwarding, `video_production_filter.py`, both init scripts, resource defaults 2 CPU / 4 GB in code, bootstrap, README and `.env.example` (helm unchanged, see design); evidence a (prompt, filter, resources, init) and b.
- [x] 4.3 (#703) OCU speech: `generate_speech` in MCP and the Open WebUI wrapper, speech client, `TTS_*` config through compose, bootstrap and `write-deployed-version.sh`; evidence a (speech) and b.
- [x] 4.4 (#704) WebUI: `constraints.yaml` OCU pin, the OCU stub's `/system-prompt` recording, decision record (switch seam, feature header, speech contract, global resources, licensing notice), evidence d.
- [ ] 4.5 Package: OCU `NETWORK-HARDENING.md` gets this release's upgrade step: `runtime.env` 4g / 2.0 and `TTS_*`, `TTS_API_KEY` in the provider env file, the init re-run, and `docker update`. DEPLOY-AGENT.md gets the video switch, the init re-run after removing its marker (so the new filter, the changed Computer Use filter and the tool with `generate_speech` are installed) with the byte-equality check, `TTS_*` settings with the `/audio/speech` contract the Breeze service must expose, the `runtime.env` edit for 4g / 2.0, `docker update --cpus 2 --memory 4g --memory-swap 8g` for existing sandboxes, and the Remotion license note.
