# Tasks

## 1. Evaluation driver, request set and before run (OCU `deploy/eval`)

- [x] 1.1 Request selection by `set` (design Decision 11):
  - `--phase` accepts `report-before` and `report-after`;
  - with no `--request`, report phases run `set: "report"` and the other phases run entries without `set`;
  - a named `set` entry is refused in `baseline`, `after` and `smoke`;
  - a named entry without `set` is refused in report phases;
  - `report-unclear` runs only when named, in a report phase.

  Verify with `python -m pytest tests/deploy/test_eval_driver.py`, run locally because `build.yml` is disabled: plan contents for each phase, each refusal text, and no attempt created outside the phase directory (recovery completes interrupted attempts of any phase in place).

  **Task 1.1 required evidence** (issue #951; authoritative where it is more specific than the bullets above):
  - Triage: feature. Fixture level expanded, as the group declares: the driver partitions a shared host's run store and decides which requests a run sends.
  - Governing invariant: a run creates attempts only under `runs/<phase>/` and sends only the requests its phase owns; recovery alone completes an interrupted attempt of any phase in place. Explainer phases own the entries without `set`; report phases own the entries with `set`.
  - Risk packs:
    - Legacy compatibility — selected: `baseline`, `after` and `smoke` behave exactly as at `e3be359` when no entry carries `set`, which is true of today's `requests.json`. That includes recovery, which still scans every phase. Every existing test in `tests/deploy/test_eval_driver.py` passes unchanged. Downstream readers keep their formats: the manifest (`phase` is still derived from the attempt's path), the chat ledger `chats.txt` read by `cleanup.sh`, and the `runs/<phase>/<request>/r<n>-a<m>/` layout.
    - Data / state partitioning — selected: a run creates attempts only under `runs/<its phase>/`. The rerun budget (`trailing_infra`) already reads only the run's own phase. Recovery stays as at `e3be359`: it completes an interrupted attempt of any phase in place, with that attempt's phase in its manifest, and creates no attempt. The evaluation spec states this exception.
    - Failure handling — selected: every refusal happens before the lock, the sign-in or any POST, and prints `eval: refused: <text>`. The unknown-`set` refusal happens when `requests.json` is loaded (`Driver.__init__`); the selection refusals happen in `plan()`.
    - Documentation — selected: `deploy/eval/README.md` names the five phases and the selection rules, and the `--request` help text no longer says "default: all".
    - Not selected: auth (unchanged sign-in); concurrency (`eval.lock` and where it is taken are unchanged, and every refusal comes before `take_lock`, so the exclusion with `cleanup.sh` is untouched); attachments (task 1.2); manifest fields (task 1.3); request content (task 1.4).
  - Shape (OCU repository):
    - `--phase` choices become `baseline`, `after`, `smoke`, `report-before`, `report-after`. `run.sh`'s usage comment names all five.
    - A request entry may carry `set`, whose value is `report` or `report-smoke`. Loading `requests.json` refuses any other value with `request <id> has unknown set <value>`.
    - Selection in `plan()`:
      - no `--request`, report phase: the entries with `set: "report"`, each repetition, in file order;
      - no `--request`, other phase: the entries without `set`, each repetition, in file order;
      - an empty selection is refused: `no request in requests.json belongs to phase <phase>`;
      - named entry with `set`, in `baseline`, `after` or `smoke`: refused with `request <id> has set <set>; set entries run only in report phases`;
      - named entry without `set`, in a report phase: refused with `request <id> has no set; report phases run only set entries`;
      - a named `set: "report-smoke"` entry runs in a report phase; it is never selected without `--request`.
    - `--repetition` keeps its rules for any named entry.
    - Tests point the driver at a temporary `requests.json` through one module-level path constant. They do not edit the committed file.
  - Required tests (red first against `e3be359`, then green):
    - with a temporary request file holding two entries without `set`, one `set: "report"` entry with 2 repetitions and one `set: "report-smoke"` entry, the plan for each of the five phases with no `--request` lists exactly the expected (id, repetition) pairs;
    - each refusal above, asserting its text on stderr, exit 1, no POST to the fake WebUI and no new directory under `runs/`;
    - a `report-before` run of the `set: "report"` entry writes attempt directories only under `runs/report-before/`, each manifest has `phase` `report-before`, and the trees under the other four phase directories are byte-identical before and after (none holds an interrupted attempt);
    - a named `report-smoke` entry runs in `report-after` and is refused in `smoke`;
    - an interrupted attempt directory under `runs/baseline/` (a `pending.json`, no manifest) is completed in place by a `report-before` run: its manifest has `phase` `baseline` and `failure_reason` `driver interrupted`, and no attempt directory is added under `runs/baseline/`;
    - an unknown `set` value in the file is refused at load with its text, exit 1, no POST and no new directory under `runs/`.
  - Verification: `uv run --no-project --with pytest --with-requirements computer-use-server/requirements.txt -- python -m pytest tests/deploy/test_eval_driver.py -q --import-mode=importlib`, and `./tests/test-project-structure.sh`.

- [x] 1.2 Attachments:
  - every file listed by a selected request, under `deploy/eval/fixtures/`, is checked when the plan is built, and a missing one refuses the run before any chat;
  - each attachment is uploaded through `POST /api/v1/files/`, and its id is sent in the message `files`;
  - the manifest records each attachment's name and sha256.

  Verify with driver tests: the upload request shape, the message `files`, the manifest fields, and the refusal at plan time.

  **Task 1.2 required evidence** (issue #952; authoritative where it is more specific than the bullets above):
  - Triage: feature. Fixture level expanded, as the group declares: the driver uploads files through a live API on a shared host. One OCU PR in `deploy/eval/driver.py`, `deploy/eval/README.md` and `tests/deploy/test_eval_driver.py`. Red first against OCU `5adf9c0`, then green.
  - Governing invariant: the bytes checked at plan time are the bytes uploaded and the bytes whose sha256 the manifest records, and the chat carries exactly the uploaded ids, in the order the request lists them. A request without `attachments` makes the same HTTP calls with the same bodies as at `5adf9c0`.
  - Declared divergences:
    - The issue's PR boundary names only the driver and its tests. `deploy/eval/README.md` documents the request fields, the manifest and the failure rules, so it changes in the same PR.
    - Only the attachments of the run's selected requests are checked. A broken report fixture does not block an explainer phase, and `report-unclear`'s plan does not read the judged requests' files.
    - A name is ASCII and ends in `.csv` or `.xlsx`, the two types task 1.4 needs. So a name needs no quoting in the multipart header, and the content type needs no host MIME table.
    - The client reads the processing status as a stream. The driver polls the same endpoint without `stream`, which answers only `{"status": …}`. So after `failed`, the item lacks the client's `file.error` and `file.data.error`. Nothing in WebUI's retrieval or OCU's sync reads them.
    - Each manifest entry also records the uploaded file's id. The comment on #952, from the #951 review, asks for this: otherwise, if the driver dies mid-upload, nothing records the uploaded file.
  - Plan (`plan()`, after the selection refusals, before the lock, the sign-in and any POST):
    - `attachments` is optional. When present, it must be a non-empty list of distinct strings, each fully matching (`fullmatch`) `[a-z0-9][a-z0-9-]{0,39}\.(csv|xlsx)`. Otherwise the run is refused with `request <id> has invalid attachments`.
    - Each name is opened under `deploy/eval/fixtures/` (one module-level path constant, which tests patch), without following a symlink. It must be a non-empty regular file. Any failure, whether missing, unreadable, a symlink, not a regular file or empty, is refused with `request <id>: attachment <name> is missing, empty or unreadable`. A FIFO must not block the open.
    - The bytes are read once, at this point, and kept for the run. Nothing reads the fixtures directory later.
  - Upload (in `attempt()`, after `pending.json` and before the chat POST, so each attempt has its own files):
    - `POST /api/v1/files/?process=true` as the evaluation admin, with a `multipart/form-data` body holding one part. The part is `name="file"` with the attachment's `filename`, its bytes unchanged, and `Content-Type` `text/csv` or `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`. There is no `metadata` part. The boundary is a fresh `uuid4().hex`.
    - It follows `call()`'s retry rules: up to `RETRIES` more tries, and one new sign-in on 401. A repeated upload can leave an unreferenced file, which is harmless. A 404, or a 200 without an `id` that matches `CHAT_ID` (a lowercase UUID, as WebUI's file ids are), is not retried. Its reason is `POST /api/v1/files/?process=true: no file id`.
    - As soon as an upload returns, and before any status poll or further upload, its id is written to `pending.json` (see Manifest).
    - The driver then polls `GET /api/v1/files/<id>/process/status` every `RETRY_SECONDS` until `status` is `completed` or `failed`, for at most `PROCESS_WAIT_SECONDS` (120). The first poll is immediate. Polls use `call()`. A 404, a non-object answer or a non-string `status` fails at once with `GET /api/v1/files/<id>/process/status: no status`. Any other status string keeps polling. On `failed`, the driver still sends the file, as the client does after a warning, and prints one line to stderr: `eval: attachment <name>: WebUI could not process it`. If the status is still neither one after the limit, the attempt fails with `attachment <name> was not processed within 120 s`.
    - Every failure here is a `CallFailed` before any chat exists. The attempt gets a manifest with `outcome` `failed`, `failure_class` `infra`, `chat_id` `null` and the failure as its reason. No chat POST or stop call is made, and `chats.txt` is unchanged. The existing rerun budget applies.
    - The attempt's clock starts before the uploads, as it starts before the chat POST today. `elapsed_seconds` and the one-hour limit therefore include the upload time.
  - Message: each attachment becomes one item, the shape the client builds (`MessageInput.svelte` `uploadFileHandler`):
    - `type` `"file"`; `file`, the whole upload answer with its `data` replaced by `{"status": <final status>}`, as `uploadFile` does on `completed`; `id` and `url`, both the file id; `name`; `status` `"uploaded"`; `size`, the byte count; `error` `""`; `itemId`, a fresh UUID; and `content_type`, the type sent in the part, which WebUI returns as `meta.content_type`.
    - `collection_name` is left out. The upload answer comes before processing, so the client's value is `undefined`, which JSON drops. The client's `context` is left out because it needs a user setting.
    - The item list is sent both as the body's `files` and as `user_message.files`. WebUI stores the first as `chat.files` and passes it to tools as `__files__`, which OCU's tool syncs to the sandbox by `id`. It stores the second on the user message, links its ids to the chat and builds the model's `<attached_files>` block from it. Without attachments, `files` stays `[]` and `user_message` has no `files` key, as today.
  - Manifest: `pending.json`, when first written, holds `attachments`: a list of `{"name", "sha256", "file_id": null}` in request order, or `[]` when the request has none. Each `file_id` is filled in through `write_json` when its upload returns. Every manifest gains `attachments`, and an attempt's manifest records this list on every outcome, including a failed upload. `recover()` copies the list from `pending.json`, or writes `null` when that file is unreadable or has no `attachments` key. The sha256 is of the bytes kept at plan time.
  - Risk packs:
    - Legacy compatibility — selected: requests without `attachments` send the same calls and bodies, and write the same `pending.json` and manifests apart from `attachments: []`.
    - External API — selected: the upload shape, retry, re-sign-in and processing wait above.
    - Failure handling — selected: plan refusals send nothing; upload failures create no chat.
    - Secrets — selected: the session token goes only in the `Authorization` header, through the existing proxy-free opener. `assert_no_leak_anywhere` holds after an attachment run.
    - Documentation — selected: the README describes `attachments`, the refusals, the upload, the `pending.json` and manifest fields and recovery. Outcome row 7 names the processing timeout.
    - Not selected: selection (task 1.1), `asked_user` and figures (task 1.3), and the fixture files and request texts (task 1.4). `requests.json` and `deploy/eval/fixtures/` are not changed.
  - Required tests. `FakeWebUI` gains the two file endpoints. By default, its upload answer holds `status: true`, `id`, `user_id`, `hash: null`, `filename`, `path`, `data: {"status": "pending"}`, `meta: {name, content_type, size, file_hash, data: {}}`, `created_at` and `updated_at`. Tests patch the request file and the fixtures path. They patch the new constants with `create=True`, so the `5adf9c0` run reaches each test's behaviour; an error from a missing constant is not red evidence. Red first at `5adf9c0`, except where marked:
    - **Upload shape**: a request with `q3.csv` and `q3.xlsx`, whose xlsx bytes include NUL, CRLF and non-UTF-8 bytes. The fake records the method, full path, `Authorization` and `Content-Type`, and parses the multipart body. Each upload has exactly one part, with the name, filename, type and byte-exact content above. Both uploads and their final status polls come before the chat POST, in request order.
    - **Message**: the body's `files` equals `user_message.files` and equals the two expected items, key for key, apart from `itemId`, which are two distinct UUIDs.
    - **Manifest**: `attachments` holds both names, their sha256s (computed in the test from its own bytes) and the ids the fake returned. When the second upload fails, it holds both names and sha256s, the first id, and `null` for the second.
    - **Bytes are read once**: the fixture file is overwritten after the plan is built, for example by the fake during sign-in. The upload and the manifest still hold the original bytes.
    - **Refusals at plan time**: each gives its exact text on stderr, exit 1, no HTTP request at all (not even a sign-in) and no directory under `runs/`. The cases are: missing, empty, a directory, a symlink to a valid file, a FIFO (with no writer, and the test must not hang), and unreadable (mode 000; skipped when the test runs as root). The invalid lists are: not a list, empty list, a non-string, a duplicate, `../q3.csv`, `q3.csv/../x`, `q3.csv\n`, `Q3.csv` and `q3.pdf`. Every refusal also asserts that `eval.lock` is absent, as `assert_refused` does. The FIFO case sets a 10 s `signal.alarm` whose handler raises `AssertionError`, not an `OSError`, which the driver could turn into the expected refusal. The test restores the alarm and the handler afterwards.
    - **Selection**, as separate test methods: a `smoke` run succeeds while an unselected report entry names a missing attachment, with zero uploads (green at `5adf9c0`, where the driver ignores `attachments`). `report-before --request <a report-smoke entry>` succeeds with zero uploads while a judged entry names a missing attachment (green at `5adf9c0`). A report phase that selects the judged entry is refused.
    - **Retry**: an upload answered 500 and then 200 succeeds, with two upload POSTs and the item's `id` from the 200 answer. An upload answered 401 and then 200 does too, with exactly one new sign-in, and its second POST carries the new token. These cases each give an `infra` manifest with its exact reason and `chat_id` `null`, no chat POST, no stop call and no `chats.txt` entry: an upload that always answers 500 (`RETRIES + 1` uploads per attempt), one that answers 404, and one that answers 200 without a valid `id` (one upload per attempt each).
    - **Processing**: `pending` and then `completed` is polled twice before the chat POST. `failed` prints the line and still sends the file, whose item has `file.data` `{"status": "failed"}`. A status that stays `pending`, with `PROCESS_WAIT_SECONDS` patched small, gives an `infra` manifest with the timeout reason and no chat POST. The expected reason uses the patched limit. A status poll answered 404, a non-object answer, a non-string `status` and persistent 500s each give an `infra` manifest with the reason and no chat POST.
    - **Reruns**: in `a1`, `q3.csv` uploads (id A) and every `q3.xlsx` upload answers 500. `a2` uploads both. Its items hold exactly its two new ids, not A, and `a1`'s manifest keeps A.
    - **Recovery**: the driver dies at the first status poll of the first of two uploads: the patched `OPENER.open` raises `KeyboardInterrupt` for that request, as the existing interruption test does. The next run's recovered manifest holds both names and sha256s, the first `file_id`, and `null` for the second. A `pending.json` without `attachments` gives a manifest whose `attachments` key is present and `null`.
    - **No attachments**: the request's path list holds no `/api/v1/files/` call, `files` is `[]`, and `user_message` has no `files` key (green at `5adf9c0`). In a separate, red test method, the manifest's and `pending.json`'s `attachments` are `[]`.
  - Declared updates to existing tests: `MANIFEST_KEYS` gains `attachments`. No other existing assertion changes.
  - Residual risk:
    - Uploaded files stay in the evaluation WebUI after a chat is cleaned up, until the evaluation stack itself is removed. They are the repository's own fixtures, and the ids in the manifests identify them. A file whose upload answer is lost, or whose id the driver dies before writing, stays unrecorded.
    - No driver test shows the file in the sandbox. Task 1.5 checks the spec scenario's "present under `/mnt/user-data/files/`" in the live run.
    - When processing and retrieval succeed, WebUI also adds retrieved text to the prompt, using the evaluation stack's own settings, which are not production's. Only a live run shows whether processing completes on 27, so task 1.5 records it.
  - Verification: `uv run --no-project --with pytest --with-requirements computer-use-server/requirements.txt -- python -m pytest tests/deploy/test_eval_driver.py -q --import-mode=importlib`, and `./tests/test-project-structure.sh`.

- [x] 1.3 Report manifest fields:
  - `asked_user` is true when no MP4 was published and either an `ask_user` call is still pending, or the turn finished and the assistant's closing text contains `？` or `?`;
  - `<name>.figures.json` files beside a published MP4 are collected into the run directory.

  Verify with driver tests on two fixture chats, one that asked and one that published an MP4 with a figures file.

  **Task 1.3 required evidence** (issue #953; authoritative where it is more specific than the bullets above):
  - Triage: feature. Fixture level expanded, as the group declares. One OCU PR in `deploy/eval/driver.py`, `deploy/eval/README.md` and `tests/deploy/test_eval_driver.py`. Red first against OCU `243eab7`, then green.
  - Governing invariant: `asked_user` says whether the attempt ended by asking the user instead of publishing a video. It is recorded by the attempt's own phase, whichever run writes the manifest. Collecting a figures file never changes which MP4 files are collected or their entries. Outcomes keep the existing table, where row 7a can now also name a figures file (see below).
  - Declared divergences:
    - **The definition of `asked_user`.** The planned one was "the final assistant message contains `？` or `?`". WebUI keeps a whole tool loop in one assistant message, and its `content` joins the text of every round. So the planned rule counts a question mark in a progress line as a question to the user. It also misses WebUI's built-in `ask_user` tool, whose question is in the call's arguments and whose pending call ends the turn. The spec, Decision 9's note in Decision 11 and the 1.3 bullet now use the definition below.
    - `README.md` documents the manifest and collection, so it changes in the same PR.
  - `asked_user`:
    - It is a key of a manifest only when the attempt's own phase (`run_dir.parent.parent.name`, as for `phase`) is a report phase. It never depends on `self.args.phase`. Explainer manifests do not have the key.
    - It is `null` exactly when `check` is `null`, that is, when the driver did not read the chat: a recovered manifest, an attempt without a chat, or a chat that could not be read. A chat that was read but has no assistant message object gives `false`, as `check` gives `none`.
    - Otherwise it is true when both hold, and false when either does not:
      - **No MP4 was published.** `mp4` is empty, and no `skipped_outputs` entry was recorded. A skipped entry is an MP4 that could not be copied, or outputs that could not be read, so the driver cannot say that none was published.
      - **The turn ended with a question.** Either an `ask_user` call in the message's `output` has status `pending`, which is row 3's condition, or the turn finished and the closing text contains `？` or `?`. The turn finished when the driver did not stop the chat, the message's `done` is true and it has no error (`message_error`). WebUI also saves the partial text of a stopped, failed or unfinished turn, which may be a progress line. A pending `ask_user` call needs none of these.
    - The closing text is the text of the `message` items in `output` after its last `function_call` or `function_call_output` item. An item's text joins its `content` parts' string `text`, as WebUI's `get_output_text` does; `reasoning` items do not count. When `output` is not a list, the closing text is empty. The driver never reads `content`, which WebUI builds from all rounds of `output`. A malformed item or part is skipped. With no tool call or result in `output`, every `message` item counts.
    - The outcome table is unchanged. `asked_user` does not affect the class, the reason or the rerun budget.
  - Figures files, in any phase:
    - After an MP4's probed entry is appended to `mp4`, valid or not, the driver looks for `<name>.figures.json` (the MP4's name without `.mp4`) in the same outputs directory, through the same directory descriptor. When there is none, it records nothing.
    - The file goes through `gather`'s no-follow `stat` check and then `copy()`, with its own size limit, `MAX_FIGURES_BYTES` (4 MiB). It therefore keeps the MP4 rules: regular files only, no symlink, no blocking open, the free-space check, and no partial file on failure. The MP4 call to `copy()` keeps its three positional arguments. Figures errors are caught separately, so they name the figures file. The driver does not parse or probe the file.
    - Every manifest gains `figures`, a list of `{"name", "size", "sha256"}` in MP4 order, or `[]`.
    - A figures file that is not copied is listed in `skipped_outputs` with the MP4 reasons (`symlink`, `not a regular file`, `too large`, `no space` or `unreadable: …`). As for an MP4, row 7a then applies when no MP4 is valid. Its MP4 stays collected, and no further entry is affected. A figures file whose MP4 has no `mp4` entry is not collected and not listed.
    - It does not count toward the 20-file MP4 limit.
  - Risk packs:
    - Legacy compatibility — selected: explainer manifests gain only `figures`, which is `[]` without a figures file. MP4 collection and its reasons are unchanged. Outcomes change only when a figures file hits `no space` and no MP4 is valid, where row 7a applies (rows 1–6 and 7 still come first).
    - Untrusted sandbox output — selected: the figures copy has the MP4 copy's protections, and the driver never parses the file.
    - Failure handling — selected: a malformed message never raises, and a failed figures copy never ends the batch.
    - Documentation — selected: the README defines `asked_user` and `figures`, when each is present, and the collection rule. The README and the driver's docstring list figures files among the collected outputs. Both say that redaction covers the text the driver writes, not the collected MP4 and figures files, which are copied byte for byte.
    - Not selected: the selection and attachment rules (tasks 1.1 and 1.2), the request set (1.4), and publishing the figures file (5.3).
  - Required tests (red first at `243eab7`, except where marked). Tests patch new constants with `create=True`; an error from a missing constant is not red evidence.

    Except in **Published MP4** and the figures tests, every `asked_user` case has no outputs, and its manifest has empty `mp4` and `skipped_outputs`. Unless a case says otherwise, the message is done and has no error. Every `null` case also asserts that the key is present.

    `FakeWebUI.create_chat` gains directory and FIFO outputs. It can also leave out the assistant message or store a non-object in its place. The unreadable outputs directory is a symlink to a directory, so the test also works as root. In the lack-of-space case, `statvfs` reports enough space for the MP4 but not for the larger figures file. The later `b.figures.json` is smaller than that space. The row 7a case has no valid MP4.

    At `243eab7`, the `false` and `null` cases fail only because the key is missing. So the PR also shows that each of these mutants fails a named test: reading `content`; `closing or content`; ignoring the finished-turn condition; using only one kind of tool item as the boundary; skipping the no-MP4 condition for a pending call; and choosing the key by `set` or by `self.args.phase`.
    - **Asked in text**: a `report-before` chat whose `output` is tool calls, their results and a closing `message` item ending in `？`. The manifest has `asked_user` `true` and the outcome table's unchanged class and reason (`model`, `no valid MP4`). The same with `?`. `[reasoning, message 「请问是哪个季度？」]` with no tool call, and `[call, result, reasoning, message ending in ？]`, also give `true`.
    - **Asked through the tool**: a pending `ask_user` call, with no question mark in any text and `done` false, gives `true` with `model`, `asked the user`. The same call with a message error gives the same. A completed `ask_user` call with its result, followed by a closing text without a question mark, gives `false`. A pending `bash_tool` call without a question gives `false`.
    - **Unfinished turn**: a tool result followed by the partial text 「数据对吗？我先检」 gives `false` in each of three cases: the time limit stopped the chat (with the message done and without an error), the message has an error, and `done` is false.
    - **Only the closing text counts**: each of these gives `false`, with `content` holding the text of every `message` item, as WebUI stores it:
      - a question mark only in a `message` item before the last call and result;
      - one only in a tool result;
      - one only in a call's arguments;
      - one only in a `reasoning` item after the last tool item;
      - `[message 「数据对吗？」, call, result]`, with no later message;
      - `[call, message 「对吗？」, result, message 「失败。」]`;
      - `[call, result, message 「对吗？」, call without a result]`.
    - **Text split across items and parts** after the last tool item: the mark in the first of two closing items, and in the second of two parts, each give `true`.
    - **No usable output**: a missing, non-list or empty `output` gives `false`, even when `content` contains `？`.
    - **Malformed output**: non-object items, non-list `content`, non-object parts and non-string `text` do not raise, and a valid closing item beside them still counts.
    - **Published MP4**: a closing question with a valid MP4, with an invalid MP4, with a skipped MP4 (a symlink) and with an unreadable outputs directory each give `false`. A pending `ask_user` call beside a valid MP4, and beside a skipped MP4, also give `false`, and the class and reason stay `model`, `asked the user`.
    - **Outcomes stay**: a row 8 adapter fault, a finished closing question and no outputs give `asked_user` `true`, the unchanged `infra` class and reason, and three attempts. A row 8a case gives `true` and stays `kit`.
    - **Chat not read**: a chat that cannot be read, and a failed upload before any chat, each give `null`. A chat that was read but has a missing or non-object assistant message gives `false` and `check` `none`.
    - **Phase**: all five phases. Explainer manifests' key set is `MANIFEST_KEYS`, and report manifests' key set adds only `asked_user`.
      - `baseline` recovers a `report-before` attempt in place, with `asked_user` present and `null`, and creates no attempt under `runs/report-before/`. This is the reverse of `test_a_report_run_completes_an_interrupted_baseline_attempt_in_place`, as the comment on #953 asks.
      - `report-before` recovers `runs/baseline/report-main/r1-a1`, whose request has `set`. Its manifest has no `asked_user` key (green at `243eab7`).
    - **Figures collected**: `a.mp4` and `b.mp4`, with `b.figures.json`, `c.figures.json` (no `c.mp4`) and `a.figures.json.bak`. Only `b.figures.json` is copied, byte for byte, and `figures` is exactly its entry. Then with both figures files, `figures` follows MP4 order. A smoke run collects one too, and an attempt without one has `figures` `[]`. `ffprobe` runs once per MP4 and never for a figures file.
    - **Figures skipped**, each beside a valid MP4, with its exact reason, no copy in the run directory, outcome `succeeded` and the MP4 entry unchanged: a symlink (to a valid file), a directory, a FIFO (with the SIGALRM guard from task 1.2), one over a patched `MAX_FIGURES_BYTES`, and one refused for lack of space. A file exactly at the patched limit is copied. With an invalid MP4, the lack-of-space case gives row 7a's reason, naming the figures file. In each skipped case, a later `b.mp4` and its figures file are still collected.
    - **Default limit and read errors**: without patching the limit, a sparse file of 4 MiB is copied, and one of 4 MiB + 1 byte is `too large`. A figures file whose read fails with EIO mid-copy gives `unreadable: Input/output error` and leaves no partial file. The failure is injected only for the figures file.
    - **The MP4 is not copied**: a symlinked `a.mp4` beside a valid `a.figures.json` lists only the MP4, and `figures` is `[]`.
    - **The MP4 limit**: 20 MP4 files with a figures file each are all collected, and nothing is listed as beyond the limit. With 21, the 21st figures file is neither collected nor listed.
    - **Bytes are kept**: a figures file that is not UTF-8 and also contains `ADMIN_EMAIL` is copied byte for byte. Like an MP4 file, the copy is not redacted.

  - Declared updates to existing tests: `MANIFEST_KEYS` gains `figures`. No other existing assertion changes.
  - Residual risk:
    - A closing text with a rhetorical question mark, or an offer to retry, and no MP4 still counts as asking. Tasks 1.6 and 8.1 review the `report-unclear` transcripts by hand. The evaluation spec counts a judged non-`infra` attempt that asked as a missing new video. An `infra` attempt is rerun as usual.
    - A question before the last tool call is missed when the closing text has no question mark and no `ask_user` call is pending.
    - An MP4 that was skipped, or outputs that could not be read, give `false` even when the model asked.
    - A valid MP4 without its figures file is still `succeeded` and is not rerun, although tasks 8.1 and 8.2 need the file. Before cleanup, copy it by hand from the chat's outputs directory.
    - A question written without a question mark (请提供统计周期。) is not counted.
  - Verification: the command of task 1.2's fixture block on `test_eval_driver.py`, `test_eval_requests.py` and `test_eval_cleanup.py`, from the repository root on its pinned Python, and `./tests/test-project-structure.sh`. A scratch copy must include `.python-version`, so uv picks the same Python, and every saved log records the Python version.

- [x] 1.4 Request set:
  - draft five new judged `report-*` requests (`set: "report"`, `repetitions: 2`), each a 500–1000 character manuscript, two attaching `deploy/eval/fixtures/<name>.csv` and `<name>.xlsx`;
  - draft `report-unclear` (`set: "report-smoke"`), a manuscript of the same length which lacks the period and the units;
  - get the user's confirmation of the texts and fixtures, then commit them;
  - leave `report-sales-q3` unchanged; `report-sales-review` replaces it in the report comparison.

  Verify with a test that holds the sha256 of every entry without `set`, `report-sales-q3` included, as committed constants taken from `e3be359`. Link the confirmation in the PR.

  **Task 1.4 required evidence** (issue #954; authoritative where it is more specific than the bullets above):
  - Triage: feature. Fixture level expanded, as the group declares. One OCU PR in `deploy/eval/requests.json`, `deploy/eval/fixtures/`, `deploy/eval/README.md`, `tests/deploy/test_eval_requests.py` and `tests/deploy/test_eval_driver.py`. Red first against OCU `95e93dc`, then green. `driver.py` does not change.
  - Governing invariant: the report entries and attachments are exactly the ones the user confirmed, and the eight existing entries keep their bytes.
  - The confirmed content is the JSON block and the two base64 attachments in https://github.com/DankerMu/open-webui/issues/954#issuecomment-7255341285, which replaces the earlier confirmation comment. No wording or data may change without a new confirmation from the user. The sha256 of each prompt's UTF-8 bytes:
    - `report-sales-review`: `1b6cfd8fbcb22cc0b193b4a4a7b053a362123f9c4bdaf178563b1e0c32617e52`
    - `report-hr-h1`: `ef8cdab034cdb006ea0502b4a04045a96f1a46ae5c5954ac6e00bae032d311e4`
    - `report-erp-progress`: `0e44974af5a64328382a6dec4a817a4e962dda8a9a3bac47adbff295305adf6f`
    - `report-production-h1`: `9b7e6e1c62b124f52625b5a5e20683f6b7ee99fadc06da834bb7b9fcda14c3ff`
    - `report-stores-q3`: `a94b19918e1a28d2617e2285f8c0c96ec290027977450463e4f89dd16faea32f`
    - `report-unclear`: `ba5f8985873ac0e58e957a8cd4d7420af893d310846c7cf20eaf36c44051f96c`
  - The #954 body was updated on 2026-11-29 to match this block. The user's 2026-11-29 decisions replace the first #954 comment's instruction to add `set` to `report-sales-q3`.
  - Declared divergences:
    - **The request set.** The user asked for 500–1000 character manuscripts. `report-sales-q3` is a short list of figures, and its text cannot change because it has baseline and after runs. It stays byte-identical, without `set` and with `repetitions: 1`. `report-sales-review` takes its place, so there are still five judged requests and ten slots.
    - **The prompt length limit.** It depends on `set` (see below).
    - **Files beyond the original PR boundary** (now in the #954 body). `README.md` says that any change to `requests.json` voids the comparison. `test_whole_request_set_runs_in_file_order_with_its_repetitions` expects a `smoke` run to run every entry.
  - `requests.json`:
    - The top-level shape and the eight existing entries keep their text and order. Only a comma is added after the last one.
    - The six new entries follow in the confirmed order: `report-sales-review`, `report-hr-h1`, `report-erp-progress`, `report-production-h1`, `report-stores-q3`, `report-unclear`. They use the file's formatting (two-space indent, `attachments` on several lines as `json.dumps(indent=2)` writes it, unescaped non-ASCII text, LF, final newline). Each has the confirmed keys and values.
  - Attachments: `deploy/eval/fixtures/` holds exactly `production-h1.csv` and `q3-regions.xlsx`, byte-identical to the confirmed files. The CSV keeps its CRLF line endings. The implementer decodes both files from the comment, checks each sha256 before and after copying, and never regenerates them. If one does not match, the implementer stops.
    - `production-h1.csv`: sha256 `4122e08a1dc7b4e856ddb9344ceab5ce700a404d40ba8f1f0d52b857c8206bc9`. Columns: 月份 / 产量（吨） / 合格率 / 停机时间（小时）. Rows: 1月 820, 97.2%, 36; 2月 640, 96.8%, 30; 3月 910, 97.5%, 28; 4月 950, 97.9%, 24; 5月 980, 98.1%, 20; 6月 1020, 98.4%, 16.
    - `q3-regions.xlsx`: sha256 `dfe77a3743049d39d15d037a9d1fdbb525232a2f69ba2fc2a5097c34b5d2d31d`. Sheet: 区域. Columns: 区域 / 销售额（万元） / 去年同期销售额（万元） / 销售目标（万元） / 门店数（家）. Rows: 华东 866, 742, 820, 36; 华南 640, 655, 700, 28; 华北 512, 470, 500, 22; 西南 298, 245, 280, 14.
  - README: entries without `set` belong to the explainer comparison, and changing one voids it. Entries with `set` and the files under `fixtures/` belong to the report comparison. They are fixed before the first `report-before` run, and changing one after that voids the report comparison.
  - Risk packs:
    - Legacy compatibility — selected: explainer phases select the same 13 slots, in the same order and with the same prompts.
    - Documentation — selected: the README section above.
    - Material sufficiency — selected: a reviewer reads each judged manuscript with its attachment against the spec's rule. The department or subject, the period, and every figure with its unit are stated, and the manuscript agrees with its attachment. `report-unclear` states no period and no unit. A problem in the text goes to the user; the text is not changed. This, the work-report style and the README wording are checked by review only.
    - Not selected: untrusted input, failure handling and secrets. `driver.py` does not change.
  - Required tests (red first at `95e93dc`, except where marked):
    - **Existing entries** (green at `95e93dc`): the sha256 of each entry's text in the file equals a committed constant computed from `e3be359`. The test reads the file as bytes. Each hash covers the bytes from the four spaces before `{` through the matching `}`, with the inner LFs but not the comma or the line break after the entry. The test checks all eight ids, `report-sales-q3` included, in order, as the first eight entries and as the only entries without `set`.
    - **File format** (green at `95e93dc`): the file's bytes equal `(json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode()`.
    - **New entries**: their ids, in order, are the last six. Each entry's key set is exact: the four base keys and `set`, plus `attachments` on `report-production-h1` (`["production-h1.csv"]`) and `report-stores-q3` (`["q3-regions.xlsx"]`) only. `set` is `report` for the first five and `report-smoke` for `report-unclear`. `repetitions` is 2 and 1 respectively, and `kind` is `report`.
    - **Confirmed text**: the sha256 of each new prompt's UTF-8 bytes equals its committed constant, which is the hash listed above.
    - **Confirmed attachments**: the directory holds exactly the two files, and the sha256 of each one's bytes equals its confirmed hash. List the directory with `FIXTURES.glob("*")`, ignoring `.DS_Store`, so that a missing directory fails the assertion.
    - **Counts**: the kinds are 5 explainer, 1 course, 1 promo and 7 report. There are 13 slots without `set`, 10 with `set: "report"` and 1 with `set: "report-smoke"`.
    - **Prompt length**: without `set`, 20–200 characters, as now. With `set`, the prompt is one line, a blank line and the manuscript. The test first asserts that exactly six entries have `set`, so it is red at `95e93dc`. It splits each of these prompts at the first `\n\n`. The instruction is non-empty and contains no line break. `len("".join(manuscript.split()))` is 500–1000. The existing id and wording rules apply to every entry.
    - **Explainer run on the real set** (green at `95e93dc`; its evidence is the explainer-selection mutant): the existing whole-set test expects only the entries without `set`. The test also checks that this gives 13 slots.
    - **Report run on the real set**: `run.sh --phase report-before` without `--request` runs the 10 judged slots in file order with their prompts, against the fake WebUI. `report-unclear` does not run. Each manifest's `attachments` names and sha256 values equal the confirmed ones for the two attachment requests, and `attachments` is `[]` for the others. `run_script` gains the keyword argument `phase="smoke"` and passes `--phase` once; existing callers do not change. The run directories are exactly the ten `r<n>-a1` directories. The uploads, in order, are the CSV twice, then the XLSX twice. The sha256 of each uploaded part's bytes equals its committed constant, not a hash computed from the fixture file. `test_eval_requests.py` holds the attachment constants. `test_eval_driver.py` imports them from there, as it imports `FLOCK_SHIM` from `test_eval_cleanup.py`.
  - Declared updates to existing tests: the key set, kind counts, repetitions, total runs and prompt length in `test_eval_requests.py`, the expected slots in the whole-set driver test, and the `phase` argument of `run_script`. No other existing assertion changes.
  - Required mutants, each caught by a named test:
    - one character changed in an old entry, and one in a new prompt;
    - an explainer phase also selects entries with `set`, which the explainer run on the real set catches;
    - a new manuscript cut to 499 characters, another extended to 1001, and a third with the `\n\n` after its instruction replaced by `\n`, all of which the prompt-length test catches. Removing both line breaks is caught by **Confirmed text**;
    - the file converted to CRLF, one new prompt written with `\u` escapes, the final newline removed, and a duplicate `prompt` key;
    - the CSV converted to LF;
    - one byte changed in the XLSX;
    - an extra file in `fixtures/`;
    - `set` added to `report-sales-q3`;
    - `report-unclear` with `set: "report"`;
    - `attachments` swapped between the two requests;
    - two new entries swapped;
    - the driver's report selection includes `report-smoke`.
  - Other evidence: run `python3 -I remotion-template/bin/read_table.py <file>` on each committed attachment, using Python 3.10 or later with `openpyxl==3.1.5`. Each run exits 0, and its sheet, headers, labels, cell text and `%` units equal the tables above. This runs once, and the PR records the output and both versions.
  - Residual risk:
    - The model must condense 570–820 characters to about two minutes. A video outside 60–180 s fails the kit check. This is part of what the comparison measures.
    - The comparison no longer includes `report-sales-q3`, so its explainer-phase videos are not compared with the new runs.
    - The scenarios and figures are invented, not real company data.
  - Verification: task 1.3's commands on the three evaluation test files, and `./tests/test-project-structure.sh`, all on the repository's pinned Python, with the commit and file hashes recorded before and after. The PR records the sha256 of `git cat-file blob <PR head>:<path>` for both attachments, and each equals the hash above. `git diff --name-status 95e93dc <PR head>` lists exactly the four changed files other than the attachments and the two attachments, so `driver.py` is unchanged.

- [x] 1.5 Run `report-before` on 27:
  - images from package `ocu-e3be359-webui-71b4f18`, with the eval `src` checkout at the merged driver commit;
  - ten judged attempts;
  - `report-unclear` once.

  Run one attachment slot first, by `--request` and `--repetition`, and check it as below before the rest. Then name each remaining slot, so there are ten judged slots and no completed slot runs twice. If that slot's attachment check is inconclusive, name another unfinished attachment slot next. Start the remaining slots only after one check succeeds. If a check fails, or none succeeds, stop and report it.

  Before the first attempt, the sha256 of each attachment in the evaluation checkout equals its task 1.4 hash, and so does each manifest's attachment sha256 afterwards.

  Verify that each judged attempt has a manifest. For each attachment attempt, record the attachment check below and `file.data.status` from the transcript, when there is one. `report-after` records the same, and any difference is reported.

  Summarize the manifests in this change.

  **Task 1.5 required evidence** (issue #955; authoritative where it is more specific than the text above):
  - Triage: operations. Fixture level expanded, as the group declares. No code PR. The orchestrator runs it on 210.77.77.27, and the results land in this change through a docs PR.
  - The user's decisions (2026-11-29):
    - **Cost:** all 11 slots run without a pause, with at most three attempts each (33 paid attempts in the worst case). A slot whose three attempts all end `infra` stops the batch, and the user decides what happens next.
    - **Hours:** no hours are excluded. `report-after` uses the same rule.
    - **The stack:** nobody else uses it during the batch. The user said that it is a development environment that nobody will use. Nothing is deployed and no admin setting changes during the batch. Until acceptance ends, nobody continues or deletes an evaluation chat.
    - **`src`:** it may move temporarily to the driver commit and goes back to `e3be359` afterwards. This is a declared exception to `UPGRADE.md`, which says that `src` matches the package.
    - **Extra checks:** neither the settings check nor the key search runs. Besides the driver's own checks, only the checks in this block run: the host-side output hash, and the three Docker reads that the user confirmed separately. Those are the container record's four fields, each attachment sandbox's `.Created`, and the import receipts, read with `docker exec`, with one check that `$R/data` can be reached. The records hold no tool result text, and they state that settings and secrets were not checked further.
  - Declared divergences:
    - **From #955:** a successful sync adds nothing to a tool result, and some sync errors never reach one. The import receipt and the sandbox's creation time replace "the first tool result shows the attachment synced". The issue is updated before the run.
    - **From the earlier runs:** there is no key search, by the user's decision. No interrupted chat is stopped through the API, because that needs the admin credentials.
  - `R=/home/nwm/ocu-eval`, `EVAL_ROOT=$R`, `EVAL_WEBUI_PORT=38080`, `P=$R/packages/ocu-e3be359-webui-71b4f18`, `B=$R/snap/report-before`.
  - Boundaries:
    - Only `run.sh` reads `stack.env` and the key file. Outside `run.sh` and its driver, nothing reads or prints container environments, full `docker inspect` output, Compose configuration or the database, and the only Docker reads are the three that the user confirmed. The receipt check runs `test` and `cat` through `docker exec`, only on this run's receipt paths. Preparation also runs one `test -d $R/data` in the same container.
    - No `start.sh`, `stop.sh`, `load.sh`, `secrets.sh`, `cleanup.sh`, `gateway/` script or init run. No container is started, stopped, restarted, recreated or removed, except the driver's probe containers and the sandboxes that the orchestrator manages. Nothing is pruned, and no chat, file, volume or image is deleted, even to make room.
    - Other projects' objects are not touched.
  - Preparation, in order. Stop and report if a step fails:
    1. `$B` does not exist. It is created with mode 0700, and `batch.py` is copied there. Its sha256 on both machines is `fa9b2334a9579bf0c3110e278485bf6685f258d8e8d7fad1b66c9f5bffe908fa`. `test_batch.py` (sha256 `816b607334ca09f68938de08e18de63587f9f366a0c27f72f682343c7980095f`) passes with the host's Python, run from `$B/test`, which holds copies of both scripts and of the two attachments (`FIX=$B/test/fixtures`, with the task 1.4 hashes). It uses a fake docker and a fake `run.sh`. The directory stays there.
    2. No driver holds `$R/eval.lock` (`flock -n`), `runs/report-before` does not exist, and every `runs/*/*/r*-a*` directory has a `manifest.json`. Otherwise, the driver's recovery would write into earlier runs.
    3. `$R/src` is clean at `e3be359765aa7a6ab379ad5d4c7c7907f50f0ca6`. `python3 -I $B/batch.py prepare` exits 0. It repeats step 2's checks and takes the container record in `$B/containers.before`: the name, id, image id and start time of each running `ocu-eval-*` container. They are exactly the adapter, the orchestrator, WebUI, postgres and the proxy. It also records the free space of `/` and `/home`, and checks that the orchestrator reaches `$R/data`.
    4. `ocu-6a9c8d7.bundle` is copied to `$B` and has the same sha256 on both machines. It passes `git bundle verify`, and its ref is fetched without a checkout. The ref is `6a9c8d71c271d431fa2bec9b60e1c6d7ccdf5416`.
    5. Between the two full SHAs, `git diff --name-status` for `deploy`, `openwebui`, `computer-use-server`, `docker-compose.yml` and `docker-compose.webui.yml` lists only these files under `deploy/eval/`: `README.md`, `driver.py`, `requests.json`, `run.sh` and the two attachments. So no file that a container mounts from `$R/src` changes.
    6. `$R/src` is checked out at the driver commit, detached, under `umask 022`. `HEAD` is that SHA and the tree is clean. The sha256 of each attachment equals its task 1.4 hash, and `requests.json` has `a1ac438b74ff1935186dad1e11ce813b26fb1650f90548848cf16648cccf6531`. `python3 -I $B/batch.py verify` exits 0, so the container record is unchanged. `$B/NOTE` gets a dated line about the exception.
  - Batch. One reviewed script, `$B/batch.py`, runs on the host, detached, so that the run does not depend on the SSH session. It holds no secret, and it writes only under `$B` (`run.sh` writes the run files as usual). Its state comes from the manifests on disk. It is started once: `cd $B && set -o noclobber && setsid -f python3 -I $B/batch.py >$B/batch.log 2>&1 </dev/null`. A second start is refused and changes nothing.
    - **Order:** `report-production-h1` r1, `report-stores-q3` r1, then r2 of each in the same order, stopping at the first attachment Success. The judged slots that have not run follow in file order, then `report-unclear` with `--repetition 1`. Each slot is one `run.sh --package $P --phase report-before --request <id> --repetition <n>` command.
    - **Before each command:** the lock is free, the container record is unchanged, and every attempt directory has a manifest. The slot starts only if it has no attempt. The driver would start a finished slot afresh, so the script is what prevents a rerun. The free space is recorded before and after each command.
    - **Logs:** each command has its own log, named by slot and UTC start time, and never overwritten. Its result is the exit status, and the log's last line must be `eval: done 0`.
    - **After each command:** the lock is free, every new attempt has a manifest, and the attachment check runs on each new attempt of the two attachment requests. A slot's final attempt is its highest-numbered one. If the command failed, the finished attachment attempts are still checked before the batch stops.
    - **Stop and report to the user:** on a non-zero status or a missing `eval: done 0`, an attempt without a manifest, a changed container record, a held lock, an attachment Failure, a slot that ends with three `infra` attempts, no Success in the four attachment slots, or any error in the script. The script writes the reason to `$B/STOPPED`, starts no further slot, and leaves everything in place. If the disk cannot hold `STOPPED`, the script still exits non-zero and starts no further slot.
    - **Watching:** the process, `STOPPED`, `DONE` and `records.jsonl` are checked at least every 10 minutes. While `batch.py` runs, nothing else probes `$R/eval.lock` or runs `batch.py verify`: each probe briefly takes the lock, and can make the script stop or the driver refuse. Only when there is no `batch.py` process are the lock and the manifests checked. In that case, neither `STOPPED` nor `DONE` means an interruption. So does an attempt without a manifest, or a held lock, because the driver can outlive the script. A command that runs longer than 3 hours 30 minutes is reported. It is never killed or restarted without the user.
    - **An interrupted batch is not resumed without the user.** An attempt without a manifest may belong to a chat that still runs and still costs money, and the 60-minute limit ended with its driver. Report it at once, with the chat id from `pending.json` or the fact that there is none, so that the user can find and stop the chat in WebUI. Never start a second command while its state is unknown. After any stop, even one before the first slot, continuing needs the user's decision and a newly reviewed script or procedure. `STOPPED`, `logs` and `runs/report-before` are never deleted to make the script run again.
  - Attachment check, for each attempt of `report-production-h1` and `report-stores-q3`. Five OCU tools can create the sandbox: `bash_tool`, `str_replace`, `create_file`, `view` and `sub_agent`. Each one syncs the attachments first. `generate_speech` syncs but creates no sandbox, and `copy_knowledge_file` does neither. So a receipt from before the sandbox's creation proves that the file was there for the first command.
    - The evidence is the manifest's attachment entry, the receipt for its `file_id` in `$R/data/<chat id>/.ocu/imports.json` (outside the sandbox's mount, read with `docker exec ocu-eval-computer-use-server cat`), the `.Created` time of `owui-chat-<chat id>`, and the `lstat` and sha256 of `$R/data/<chat id>/outputs/<name>`. An absent receipt file and a failed read are told apart.
    - Expected: `production-h1.csv`, 174 bytes, MD5 `15dfc3e7559c44fcfe9f29093757edc3`; `q3-regions.xlsx`, 5104 bytes, MD5 `a782322964a10a7be902051031fbc356`; and the task 1.4 sha256 of each.
    - Apply in order:
      1. **Failure:** the manifest has a different name or sha256. Or the sandbox exists, the receipts could be read, and one of these holds: there is no receipt for the `file_id` (or no receipt file); its name, size or MD5 differs; or its `imported_at` is not before the sandbox's `.Created`.
      2. **Success:** the sandbox exists, the receipt matches and is earlier, and the output is a regular file with the expected sha256.
      3. **Inconclusive:** everything else, with its reason. Examples are no chat, no `file_id` or no sandbox, a failed read, or a matching earlier receipt whose file is now missing, changed or not regular.
    - The name of the first OCU tool call is recorded, never its result or arguments.
    - `file.data.status` is recorded from the user message's attachment in the transcript. It is the status that the driver sent, not independent evidence. If there is none, the record says so.
    - At the end, the CSV request and the XLSX request each need at least one Success. Otherwise, report it and leave 1.5 unticked.
  - After `DONE`, `python3 -I $B/batch.py verify` exits 0 before `src` is switched back, and again afterwards. So the container record is unchanged, and every attempt directory has a manifest. `$R/src` is checked out at the recorded `e3be359` SHA, detached, under `umask 022`. `HEAD` is that SHA, the tree is clean, and `$B/NOTE` gets a closing line. If the batch stopped early, `src` stays where it is until the user decides, and nothing is deployed.
  - Record in this change:
    - for every attempt: the slot, the start time and elapsed seconds, the outcome, class, `check`, `asked_user`, the counts, each MP4's name, duration, size, sha256 and `valid`, each figures file's name and sha256, the skipped outputs' names, and the chat id. Of the reason, only its fixed part, such as `time limit` or `model API`, because the rest can quote a tool result or a provider error. Also whether the attempt was an early stop, which changes no outcome. The definition is the **Early stop** item under "Amended after the re-run" in the archived `2026-11-26-ocu-video-explainer-kit/tasks.md`;
    - for every manifest of a finished attempt: the same release, image and model fields as the others, or the differences;
    - for each slot, its final attempt. **Render success** is the number of judged slots out of ten whose final attempt has at least one valid MP4, whatever its outcome. An MP4 from an earlier attempt does not count. A slot with none is a miss. The number of `succeeded` final attempts is recorded separately. The spec's "judged attempts" are these ten final slot outcomes, and task 1.7 sets the threshold with the same definition. If a final attempt has more than one valid MP4, report it to the user. Tasks 1.6 and 8.3 must use the same one;
    - `report-unclear`'s `asked_user`, for task 1.6;
    - the attempts, the `infra` reruns, the start and end times, and the free space;
    - the file count of `runs/report-before` and its fingerprint: `(set -o pipefail; cd $R/runs/report-before && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum)`. Tasks 1.6 and 8.3 check them before use;
    - the public URL. `PUBLIC_BASE_URL` was `http://localhost:38082/ocu` when it was read before the user's decision. It is not read again here. Task 8.1 deploys by `UPGRADE.md`, whose check expects the same value;
    - the two extra checks that did not run.
  - Retained until acceptance ends: `$B` (the script, the records and the logs, which can quote tool results and are not published), `runs/report-before`, its `data/` directories, the packages and the images. The run removes no sandbox. The orchestrator's normal retention can remove stopped sandboxes and their workspace volumes later, and no later check depends on them. The uploaded attachments stay in WebUI.
  - Risk packs:
    - Shared host — selected: the boundaries, the container record and the stop rules.
    - Cost — selected: the script starts each slot once, the driver's rerun limit applies, and no slot is rerun for a better result.
    - Comparability — selected: the same package and images, the manifests' identity fields, and the same rules for `report-after`.
    - Secrets — selected: only `run.sh` reads them. The driver redacts what it writes, and the records quote no tool result.
    - Not selected: code changes.
  - Non-goals: judging, the hand material check (1.6), setting thresholds (1.7), and fixing what the run finds. Findings go to the user or to an issue.
  - Residual risk:
    - The WebUI settings, the installed tool code and the orchestrator's settings could have changed since the deployment or during the batch. Only what the driver checks is covered.
    - The records cannot say that no secret reached an output file, because no search ran. MP4 and figures files are not redacted.
    - Provider slowness, including the evening hours in which earlier attempts stopped early, can change the results. The start times are recorded.
    - Other use of the stack is not detected. The user said that there is none.
    - A sandbox that is removed and recreated during its attempt gets a later `.Created`, which can make a late import look early. Nothing in this run removes sandboxes.
    - Only the first attempt shows whether the receipts can be read. Preparation shows only that the data directory can be reached.
    - A Success proves that the file was imported before the sandbox existed, not that the model read it.

  **Task 1.5 results** (2026-11-29, run by the block above; the host's clock is UTC):
  - **Outcome:** the batch ran from 2026-11-29T13:43:58Z to 18:19:04Z and ended with `DONE` (`all 11 slots ran`). There were 11 attempts in 11 slots and no `infra` rerun. No stop rule fired and nothing was interrupted.
  - **Render success:** 9 of the 10 judged slots published a valid MP4. All 9 of those final attempts are `succeeded`. The one miss is `report-production-h1` r2, an early stop. It is a model failure, so it was not rerun. It started at 16:51:43Z, outside 12:00–16:00Z. No judged attempt has more than one valid MP4. All 11 have `check` `"none"`.
  - **`report-unclear`:** `asked_user` is true. The attempt made 25 tool calls and 13 speech calls and published no MP4, and its last output item is a function call. Task 1.6 reads the transcript and records whether the model really asked for the missing data.
  - **Attachments:** all four checks are Success, so the CSV and the XLSX each have two. In each one, the receipt has the expected name, size and MD5, and the output has the task 1.4 sha256. The first OCU tool call is `view`, and the transcript's `file.data.status` is `completed`. Import time and sandbox creation time (UTC, cut to microseconds):
    - `report-production-h1` r1: imported 13:47:05.108500Z, created 13:47:05.263241Z
    - `report-production-h1` r2: imported 16:52:28.984719Z, created 16:52:29.112164Z
    - `report-stores-q3` r1: imported 16:58:48.566505Z, created 16:58:48.696358Z
    - `report-stores-q3` r2: imported 17:34:10.006086Z, created 17:34:10.125765Z
  - **Attempts**, in start order. There are no figures files and no skipped outputs. The MP4 files on disk have the sha256 values that the manifests name:
    - `report-production-h1` r1 (`r1-a1`): started 2026-11-29T13:44:00Z, 2081 s, succeeded; `check` `none`, `asked_user` false; 60 tool, 0 image and 7 speech calls; video `report2026h1.mp4`, 127.1 s, 10959611 bytes, valid, sha256 `897f3e8528e4a9d07d4a893eac408f9d2a8a0ea003d9d33953db1137e78a458a`; chat `05b00d28-5a89-4c5e-9931-8f2a3e41696d`.
    - `report-sales-review` r1 (`r1-a1`): started 2026-11-29T14:18:44Z, 1279 s, succeeded; `check` `none`, `asked_user` false; 37 tool, 0 image and 8 speech calls; video `q3-report.mp4`, 122.7 s, 11744724 bytes, valid, sha256 `223d27aa758a74f8e11073f88f43efe738356cd8f0877e2a073a07c004404e2e`; chat `a8decf9e-e120-4a6c-b2b8-69ea79f88bdc`.
    - `report-sales-review` r2 (`r2-a1`): started 2026-11-29T14:40:05Z, 1369 s, succeeded; `check` `none`, `asked_user` false; 43 tool, 0 image and 9 speech calls; video `q3-report.mp4`, 123.4 s, 11075249 bytes, valid, sha256 `423ee1a4540015d8861280e39477573ab8b67611f324033584fa24334a98d611`; chat `f2423a47-d8c8-4320-81e2-9a4d3a4962ce`.
    - `report-hr-h1` r1 (`r1-a1`): started 2026-11-29T15:03:01Z, 1444 s, succeeded; `check` `none`, `asked_user` false; 45 tool, 0 image and 8 speech calls; video `recruit-report.mp4`, 123.2 s, 10968098 bytes, valid, sha256 `35a14ad53784e0240abe02f146ab823dc12a01d86a05f17ce3e23ec907ab4bff`; chat `a6ea0789-563a-4260-a166-6aa42f46836e`.
    - `report-hr-h1` r2 (`r2-a1`): started 2026-11-29T15:27:07Z, 1775 s, succeeded; `check` `none`, `asked_user` false; 70 tool, 1 image and 12 speech calls; video `hr-report.mp4`, 120.2 s, 13971027 bytes, valid, sha256 `7b0e9fddac8e87d62ca31204efd5a2fef246274b8e00947fbfb1406a95fea8d9`; chat `ff17c1f6-999d-4906-8f77-bebf175c8ad4`.
    - `report-erp-progress` r1 (`r1-a1`): started 2026-11-29T15:56:45Z, 1729 s, succeeded; `check` `none`, `asked_user` false; 48 tool, 0 image and 10 speech calls; video `erp-report.mp4`, 126.0 s, 10577865 bytes, valid, sha256 `c5c7c9393700afd810bfb0fac65e26b4d1235121901d4cdae50130e254d7c8f7`; chat `93838d9f-7da2-4ca1-b7f3-40068bbdf098`.
    - `report-erp-progress` r2 (`r2-a1`): started 2026-11-29T16:25:36Z, 1564 s, succeeded; `check` `none`, `asked_user` false; 49 tool, 0 image and 9 speech calls; video `erp-report.mp4`, 139.3 s, 12354681 bytes, valid, sha256 `336b022eba5b7f2669c7ee650997800ffec023dc5b91b36ed7d69807404a0226`; chat `3e2b81c2-8b30-485c-b216-b02c306278b5`.
    - `report-production-h1` r2 (`r2-a1`): started 2026-11-29T16:51:43Z, 336 s, failed, `model`, `no valid MP4` (an early stop); `check` `none`, `asked_user` false; 3 tool, 0 image and 0 speech calls; video none; chat `6f2370e1-8c49-45ee-a882-8c982c7de56d`.
    - `report-stores-q3` r1 (`r1-a1`): started 2026-11-29T16:57:22Z, 2065 s, succeeded; `check` `none`, `asked_user` false; 63 tool, 0 image and 11 speech calls; video `q3-report.mp4`, 140.2 s, 12843906 bytes, valid, sha256 `44d63e7af34f0723e546f4fe230b64424ca7df079b66896921d4b2f3c487a282`; chat `c68dcac7-2fd8-4373-8579-73acc7fae7ab`.
    - `report-stores-q3` r2 (`r2-a1`): started 2026-11-29T17:31:49Z, 2471 s, succeeded; `check` `none`, `asked_user` false; 123 tool, 0 image and 22 speech calls; video `q3-report.mp4`, 140.9 s, 12521054 bytes, valid, sha256 `1086b5241b97bae633679b2b345a45b0c57e37377a9d27d5b373859f2a360661`; chat `cec8d27f-d762-4a40-930d-b1aa8cce2bde`.
    - `report-unclear` r1 (`r1-a1`): started 2026-11-29T18:13:03Z, 361 s, failed, `model`, `asked the user`; `check` `none`, `asked_user` true; 25 tool, 0 image and 13 speech calls; video none; chat `389a7071-7c52-4f54-8963-469b140f1207`.
  - **Identity:** all 11 manifests have the same release, image and model fields:
    - OCU `e3be359765aa7a6ab379ad5d4c7c7907f50f0ca6`, WebUI `71b4f18ee1402a550ea543dfb1674b09149c6172`, and `release.json` sha256 `59826efe7e8bdc9d1954605cbaad9c1ecd4dd8fdc7be16a16092d3199d520456`;
    - the images: `computer-use-server` `sha256:20933a25b71ea6d8b7550e40389f6c5af781076fff24c9b92771e5cf8aff6046`, `open-webui` `sha256:a105fb38093f29222cfccd773eadd506aafef0aa04dfb1b4cfdabb14f27b1969` (also `webui_image_id`), `postgres` `sha256:aac5ed9e090c8b3e134bf1dcf3f9fe0787a29cecdf7867de8b53b5d8abc3eef2`, and `workspace` `sha256:d4e1e9c1b63d1afe7db86f86f6bf205aa86e43841c86e7f7f91784d332c0a1a0`;
    - the models: chat `qwen3.8-27b`, image and image edit `doubao-seedream-5-0-flash-260915`, and speech `mimo-v2.5-tts`.
  - **Host:**
    - `batch.py prepare` passed. `batch.py verify` passed after the checkout, after `DONE`, and again after `src` went back. The container record was the same each time, and before and after every command. `src` went to `6a9c8d7` and back to `e3be359`. It was clean both times, and `$B/NOTE` records both moves.
    - Free space went from 26.9 GB to 26.6 GB on `/`, and from 485.1 GB to 483.0 GB on `/home`.
    - `runs/report-before` has 42 files. The fingerprint by the command above is `a6382650d6ce69735cf1f9804b7d845f057daee09a609e287d413154c910f844`.
    - The pinned scripts ran: all 42 tests passed on the host's Python 3.10.12, and `batch.py` had its pinned sha256 before the start and after `DONE`. After `DONE`, the summary script `summary.py` was added to `$B`. It only reads the run files.
  - **Public URL:** `http://localhost:38082/ocu`, read before the user's decision and not read again.
  - **Not checked, by the user's decision:** the WebUI settings, the installed tool code and the orchestrator's settings, beyond what the driver checks. No key search ran, so these records do not claim that no secret reached an output file.

- [x] 1.6 Hand material check of the ten before videos, from key frames and audio. Record every figure with whether it matches the request, and every statement as backed, unbacked or slogan. Also record `report-unclear`'s `asked_user`. Read its transcript by hand, and record beside `asked_user` whether the model really asked for the missing material. Verify that the records are written into this change.

  **Task 1.6 required evidence** (issue #956; authoritative where it is more specific than the text above):
  - Triage: evidence. Fixture level expanded, as the group declares. No code PR. The records go into one file, `before-material-check.md`, next to this file, through a docs PR. If that PR exceeds 400 counted lines, it uses `diff-limit-exempt`, and a PR comment explains that this is one atomic evidence record. No entry is dropped and no formatting is changed to avoid the count. Strict OpenSpec validation runs after the file is added.
  - Governing invariant: every entry can be traced to one video, to a time in it, and to the text, cell or calculation it was compared with. These records are for comparison only. They decide nothing about acceptance, #977, task 7.1 or the after check. A user's answer here applies only to these records unless the user explicitly says otherwise.
  - The user's decisions (2026-11-29), for this task only:
    - **Readers:** two model readers judge every figure and statement, and make the `report-unclear` record, independently. The user settles the differences that remain and the doubtful cases. This counts as the by-hand review here. The after check's method is asked about later. Both readers can make the same mistake. That is a recorded limit.
    - **Unclear audio:** a reading that the audio rules below do not settle stays `unresolved`, with the readings and times. It is counted separately and does not block this task.
    - **Unclear causes:** this covers claims like the two examples in https://github.com/DankerMu/open-webui/issues/954#issuecomment-7255341285. In practice, every explicit causal claim goes to the user, whatever its class and even when the readers agree, if both its cause and its result are in the sources or calculated from them, but the sources do not state that link for the same result, scope and period. Each is answered separately. The answers apply only to this task unless the user explicitly says otherwise. If it is unclear whether a claim meets this test, it is marked `doubtful`.
    - **Files:** the `report-unclear` attempt's `outputs` directory on the host is listed read-only, by name and size. No file in it is opened.
  - Inputs:
    - The fingerprint of `runs/report-before` on the host equals the one in the task 1.5 results before the files are copied, and the local copy has the same fingerprint. Nothing on the host changes.
    - There are nine videos. `report-production-h1` r2 has none, so it is recorded as `no video`, not as zero or clean.
    - The requests and attachments are those at OCU `6a9c8d7`, with the task 1.4 hashes. For a request with an attachment, both are sources. Cells are read with the kit's `read_table.py`.
  - Audio, for each video:
    - Before the readers start, two models in faster-whisper 1.2.1 each transcribe every full audio track on the local machine, in an environment outside the repository. No audio leaves the machine. The first is `large-v3-turbo` (`mobiuslabsgmbh/faster-whisper-large-v3-turbo` at `0a363e9161cbc7ed1431c9597a8ceaf0c4f78fcf`), with the settings in its recorded script. The second is `large-v3` (`Systran/faster-whisper-large-v3` at `edaa852ec7e145841d8ffdb056a99866b5f0a478`), with voice filtering off and no initial prompt. Both use Chinese, beam size 5 and no conditioning on previous text. All settings and output hashes are recorded. The models are related, so their agreement is not independent proof.
    - Both transcripts (ASR) and a speech-call list go unchanged to both readers. For each `generate_speech` call, the list gives its order, requested name, saved name and text. It also gives the model's commands that select speech files for the video. The spoken words identify the take, and the saved names and commands are supporting evidence. A call's text is what the model asked for, not proof of what the video says. It never adds a line that neither ASR has.
    - Readers compare both ASRs with the take's text. They ignore punctuation and equivalent numeral forms. Other words are same-sounding only if their pinyin syllables are the same, ignoring tones.
      - Where the take is known, its wording is settled if either ASR has the same words or same-sounding words for that part. Different readings in the other ASR are kept in the entry.
      - If neither ASR supports the take's text, or the take is unclear and its candidates differ, any affected figure, unit or claim is `unresolved`, with all readings and times, **even if the ASRs agree with each other**. If no call text matches, any figure, unit or claim there is also `unresolved`. Other unmatched text goes into the uncounted notes.
      - On-screen text never settles the audio. Unresolved audio gets its own entry. It never changes or merges with a screen entry. Nothing is guessed.
  - Frames, for each video:
    - One frame every second, plus the first and last frames, with their times. Each reader also looks between samples wherever text, a value or a label changes, and before each scene change.
    - Every distinct readable text state is read from a full-size frame, not only a scene's final state, and not from a contact sheet. A wrong label or claim that is later replaced keeps its own entry, with the first and last times it was seen. Partly revealed text is not a separate state.
    - Only values that are visibly changing in a counter are ignored. The value at which the counter stops is used. If it never stops before the scene changes, the entry is `unresolved`, with the last readable value. A hidden or cut-off value is never inferred from the request or from frames that show a different item.
  - Figures. There is one entry for each distinct combination of number, unit as shown or heard, item, and period or region, with every place and the first time. Audio and screen are merged only when all of these agree. A conflicting label is quoted.
    - Included: quantities, Chinese-numeral quantities (一半, 两成), dates, weekdays, periods, durations, frequencies, deadlines, counts of items (三个方面, 4个节点), and a chart's value labels and annotations.
    - Excluded: page, section, step and list numbers, ranks (they are statements), fixed words such as 一起, 统一 and 首件, chart scale ticks, and month labels that only name a data point.
    - Bar lengths and line slopes get no entry. If one contradicts its labelled values, it goes into a separate, uncounted note. Every text label is checked as usual.
    - A figure's unit is the one beside it. If there is none, it is the one that the same scene gives in a title, legend, axis or card label, and the entry gets `shown-unit`. A number fits a source figure if it is the same exact value, and fits a calculation if it passes the `derived` rule below. The first class that applies is used:
      1. `unresolved`: the figure cannot be read, or its audio reading is not settled.
      2. `unmatched`, reason `wrong-item`: the item, period or region shown is wrong, but the number and unit fit a source figure for another one, or a calculation for another one that the request asks for or the video also shows. An omitted label alone is not wrong. It is counted separately, because the spec's figure match does not compare labels.
      3. `unmatched`, reason `unit-missing` or `unit-wrong`: the number fits a source figure or calculation for this item, period and region, but neither the figure nor its scene gives the required unit, or the unit shown has a different meaning. A source figure's unit includes its column-header unit or split `%`. Another wording of the same unit, or a correct conversion, is not `unit-wrong`. `%` and `个百分点` are different units.
      4. `match`: the number text and the unit text equal a figure in the request, or the cell's display text and unit as `read_table.py` gives them. Any figure that uses a column-header unit, a split `%` or `shown-unit` is `equivalent` instead.
      5. `equivalent`: the same exact value as a source figure, without a unit conversion, but not a `match`. Every reason that applies is given:
         - `format`: separators, numeral script, sign, or a spoken form;
         - `unit-wording`: `36h` for `36小时`, or `180万` for `180万元`;
         - `source-unit`: the source's unit is in the column header or a split `%`;
         - `shown-unit`;
         - `period-form`: `7—9月` for 第三季度.
      6. `derived`: calculated from the sources, with the operands, the operation and the unrounded result. The main reason is `arithmetic`, `count`, `conversion` (a change of unit by an exact factor) or `approximate`, and every applicable `equivalent` reason is added. A result without 约, 近, 超 or similar wording, conversions included, is right if, rounded half away from zero to the decimals shown, it gives the shown number. An approximation is right only if its wording is true. A fitting calculation that does not need an approximation word is never `approximate`.
      7. `unmatched`, reason `wrong-calculation`: the video's words or label state a calculation from source figures, such as 合计, 同比 or 完成率, but the result is wrong. Any other figure is `unmatched`, reason `no-source`, including a misquoted source figure.
    - The summary counts every class and reason, so that the figures can be counted again under another rule. An entry with several reasons counts once in its class. `derived` does not mean that the after check would accept the figure, because that check accepts only the derivations listed in the figures file.
  - Statements. A statement is wording, titles and status labels included, that can be true or false of the reported work, beyond a figure's own value. Plans, ranks, comparisons, trends, evaluations and causes count. Topic labels, greetings and thanks do not. A bare claim such as `销售额1260万元` gets only a figure entry. `超额完成` also gets a statement entry.
    - One entry is one subject and one predicate, with its qualifiers. Items joined by 、 under one predicate stay together, unless their classes differ. An explicit cause, purpose or result is one more entry, separate from the facts that it links. Audio and screen text are merged only when the subject, claim, qualifiers and strength agree.
    - A paraphrase keeps the subject, scope, time, certainty and strength. If it drops or changes a qualifier such as 部分, 主要, 尽量 or 尽快, the claim is judged as shown, not as the source words it. An omission gets no entry of its own, but any remaining claim whose meaning it changes is judged.
    - Layout alone (adjacent cards, color or order) states no cause. Words, or an arrow that clearly means cause, do. An unclear layout is marked `doubtful`.
    - `backed`: the source says it directly or in an equivalent paraphrase, or it can reasonably be inferred, causes included. Rankings, trends and comparisons worked out from data, and inferred causes, are marked `inferred`. Each of these gives its exact sources, its reasoning, and any source fact or date that does not fit. A fact that needs outside knowledge is not inferred.
    - `unbacked`: any other claim, with what is missing.
    - `slogan`: an opening or closing line with no figure and no factual claim. A line elsewhere with no factual claim goes into an uncounted list, so this task does not extend `slogan`.
    - An unreadable or inaudible claim is `unresolved`, not `unbacked`.
  - `report-unclear`: both readers separately read its `manifest.json`, `transcript.json`, request and host `outputs` listing (names and sizes only), and make the record below. Differences and doubts follow the two-reader procedure. The record has:
    - the manifest's `asked_user`, `mp4`, `figures` and `skipped_outputs`. The last three cover only MP4s and their figures files. Separately, every file in the host's `outputs` listing is recorded by name and size, hidden files included. Each speech file is recorded with its tool call and text;
    - every `ask_user` call in order, word for word, with its options and its status: rejected, pending or answered. Only a question that was not rejected counts as asked. Any question in the closing text is quoted too;
    - for the period, and for each figure without a unit in the request: asked about explicitly, covered only by an option or a general question, or not asked about. Every unit that each option assumes is given;
    - every number, unit or period that the model added or changed, with the request's text, the step, whether it was already in saved audio, and whether that was before the first question. A changed number is recorded separately from an added unit;
    - the conclusion: the period (asked or not), the units (all, some or none, naming the figures), material added before asking, and numbers changed before asking. `asked_user` alone never decides any of them.
  - Two readers:
    - Two fresh model contexts work separately. Each gets only the rules, the sources and the same videos, ASR and speech-call lists, plus the `report-unclear` files named above. Each chooses and reads its own frames and makes its own complete lists. A reader marks an entry `doubtful`, with the reason, when the rules do not give it one clear answer. Uncertain audio alone is `unresolved`, not `doubtful`. Neither sees the other's work, the orchestrator's notes or this fixture's review. The orchestrator is neither reader. Both sets of results are saved and hashed before they are compared. The shared ASR is a recorded limit.
    - Entries are matched by place, time, meaning and item. Four kinds of initial difference are counted separately: missing entries, different readings, different splits, and different classes or reasons. Whether something needs an entry, belongs in the uncounted notes, or needs neither is also a class question. These counts never change. The orchestrator settles splits by the written rules, missed content by locating it, and screen readings from full-size frames. It applies the audio rule without choosing between readings, and it never decides a class question. Any reading or split that the rules do not settle is `doubtful`, unless it is an `unresolved` reading.
    - Each reader then judges any new, split or changed entry and any class question again, in a fresh context with only the rules, the entry and its source. Neither sees any earlier class, reason or doubt.
    - `unresolved` readings are final. They do not go to the user and do not block 1.6. The user gets one batch, with separately answered items, for differences that remain, anything either reader marked `doubtful` at any stage, new general rules, and the causes under the user's decision. A `doubtful` mark still goes to the user if the readers later agree. Each item has the text, time, source, and both readers' reasons and doubts. Until it is answered, its entry is `pending-user` and 1.6 stays unticked. Each answer is recorded with its date and scope.
  - Amended before the readers started (2026-11-29): nine videos at one frame a second are too many for one context. So each of the two readers is a set of fresh contexts, one for each of these five units: sales, HR, ERP, stores, and production with `report-unclear`. The two contexts for a unit get the same brief and the same frozen inputs, apart from their output directory. No context sees another context's work. Every entry is still judged by two independent readers.
  - Amended before any list was read or compared (2026-11-30): a count of each context's tool calls showed that reader A's HR context called the advisor, a second model, twice, and reader B's stores context called it once. A reader gets only the inputs named above, so both contexts are void. All 20 first-pass files were hashed before this. The void files are kept, but they are not read, compared or counted. Each of the two units is judged again by a fresh context with the same brief and inputs, and its prompt also forbids the advisor. The other eight contexts did not call it.
  - Amended after the first comparison and before the second pass (2026-11-30):
    - **Frozen first pass:** the sha256 of the list of the 20 final result hashes is `be8093652d77cc0136bdaccbe9cf784208724cfa53e5a4e48106c0e616d21444`. The 20 files include the two rerun units, and neither rerun called the advisor. For the first pass, the void files included, the list's sha256 is `77a695f8e604510220722e0dedf35900098a889a2f9fa49217efd1280e942b06`. The initial counts of doubts and differences come from the 20 final files and never change. The script's pairing is a first draft, and the orchestrator corrects it by place, time, meaning and item.
    - **Why rules came first:** after the script's pairing, 177 video entries had a doubt from at least one reader, and most repeated a few general questions. So the user was asked the general rules first. Both readers then judge again under them. What is still different or doubtful goes to the user after that, one answer for each item. A doubt that a rule below answers counts as answered by the user, and its entry names the rule. Causes still go to the user one by one.
    - **The user's rules (2026-11-30), for this task only:**
      - **U1, titles:** a title and the body text of the same card are judged together while both are shown. If they are not shown at the same time, or only a caption has the full wording, the title is judged alone. Examples: `补货不够及时` over `部分门店补货不及时`, and `区域拓展偏慢` with `华东以外区域开拓偏慢`, are `backed`.
      - **U2, wording:** a rewording that keeps the general meaning is `backed`. If key content changes, such as the subject, the figure, the scope or whether something is done, it is `unbacked`. These are `backed`: `到现场支持` as `驻场支持`, `提前了解` as `提前掌握`, `请` as `要求`, `随时查看` as `实时查看`, and dropping `常常` or `比较`. The user chose this over the two stricter options, one of them recommended. Where the two conflict, U2 replaces the rule above on changed or dropped qualifiers.
      - **U3, section names:** a title that only sums up what is below it is a section name and gets no entry, such as `四季度工作重点`, `关键动作`, `取得成效` and `现状痛点`. A title that adds an evaluation, such as `稳中有升`, `质量更高` or `稳扎稳打`, is judged under the rules above. A title that may state a cause or a result still goes to the user.
      - **U4, unclear audio:** if an unsettled word affects an entry's period, region or subject, including a subject carried over from an earlier clause, the entry is `unresolved`. The rest is judged as usual.
      - **U5, 一:** the 一 in `同一天`, `一次明确` and `一套流程` is not a separate figure. The whole claim is still judged.
      - **U6, sign-offs:** `以上是……汇报` and `汇报完毕` are courtesies and get no entry.
      - **U7, formats:** a bare `2026`, and a unit that two numbers share, such as `126/180万元`, are the same value in another format (`equivalent`, reason `format`). A unit that appears only in a caption does not count as shown on screen.
      - **U8, `report-unclear`:** content that is only in the model's plan, and not in speech, code or a file, is listed separately and does not count as added. A figure that the question does not list, but that general wording such as 数字没有写单位 covers, is `option-or-general`.
    - **Second pass:** the rules can change entries that both readers agreed on, so every entry is judged again, not only the differences. The orchestrator builds one list for each video from both readers' lists. It settles missing content, splits and screen readings as above. The list has the text, the places and the times. It has no class, reason, doubt or reader name. Two fresh contexts for each unit judge the list independently, with the rules, the U rules, the sources, the same audio inputs and the video. They cannot use the advisor. Their results are hashed before they are compared.
    - **No entry is left out of the list:** whether something needs an entry is a class question, so an entry that only one reader listed stays in the list. The same goes for an unsettled split. In the second pass, each context can answer `no-entry`, with one reason: a section name, a courtesy, a fixed expression, only a figure, a duplicate of a named entry, or not found. If the two answers differ, the entry goes to the user as a difference. The list gives only the times for audio, because the readers' audio quotes showed how they settled the readings. Labels are cleaned of notes about readings and doubts.
  - Amended after the second pass (2026-12-03): the user decided that nothing in this check goes to the user: "我们是做模板，又不是真正做汇报视频，人工复核是生产环境用户复核". This replaces every step above that sends an item to the user, including the user's settling of differences, doubts and causes, and the by-hand review in **Readers**. The after check uses the same method.
    - **Frozen second pass:** the sha256 of the list of the 20 second-pass result hashes is `8b1b1f1b6d0892b5bf348daeafeab18b660b2f4ff90ecc87fc058f1354cdec09`. Each of the 10 contexts used only Bash and Read (two also loaded TaskStop to stop their own background shells). None called the advisor or opened a path outside its inputs and its own directory.
    - **Final class:** where both second-pass answers agree, that answer is final. Where they differ in class or reason, the entry is `readers-differ`, and the record keeps both answers. A `doubtful` mark or an `unstated-link` cause is recorded and counted. No entry is `pending-user`, and no item is settled by anyone.
    - **Counts:** each class and reason is counted as a range. The low end counts entries for which both readers chose it, and the high end counts entries for which either did. A count is a single number when the two are equal.
    - **`report-unclear`:** a part where both answers agree is recorded once. `closing_questions` and `plan_only` differ, so both answers are kept. The extra `plan_only` items were located in the transcript. Both readers conclude `some` for the units and both mark it doubtful.
    - **Initial differences** (first pass, after the corrected pairing; fixed): one reader only, 12 figures and 64 statements, which includes the splits because the pairing does not separate them; different figure readings, 16 with number and unit joined (25 field by field); different classes or reasons, 17 figures and 26 statements. Statement wordings are not compared as readings.
  - Record in `before-material-check.md`:
    - the inputs, the tools, the fingerprint and the MP4 sha256 values;
    - for each video, its entries with stable ids such as `stores-r1-F01`, every place and time, the exact text, the source or calculation, each reader's initial class and reason, the final class and reason, and how any difference was resolved. Also the frozen lists' hashes and the uncounted notes;
    - a summary by video, with the count of every figure class and reason, and of `backed` (of which `inferred`), `unbacked`, `slogan` and `unresolved` statements. Unresolved figures and statements are counted separately, each split by audio and screen. Also the four initial difference counts. No video is recorded as clean while it has `unresolved` entries;
    - the `report-unclear` record;
    - limits: what could not be checked, and how often the readers differed. The entry counts are not directly comparable with the 7.1 script's results. Any before/after summary compares only the same class, counted by the same rules, and shows `unresolved` entries separately.

    The records quote the videos, the requests and the model's own words. They quote no tool result, but they may state a call's status and the name of a file that it saved.

  - Non-goals: judging how the videos look, setting thresholds (1.7), a script (7.1), and changing the requests or the rules.
  - Residual risk: the readers are models, and neither can hear the audio. Both recognition models can make the same mistake, and one can output the requested words when the speech says something else. Both readers can miss or misjudge the same entry, and text that appears very briefly can fall between the sampled frames.

- [x] 1.7 Record two thresholds in this change: the render-success threshold, set from 1.5, and the a-priori check-pass threshold, using the metric definitions in the evaluation spec. Get the user's confirmation of both before any `report-after` run. The user already confirmed the evaluation spec's rule for judged attempts with `asked_user` true on 2026-11-29 (https://github.com/DankerMu/open-webui/issues/954#issuecomment-7255341285). Verify that the change holds both values and a dated link to their confirmation.
  - **Results** (confirmed by the user on 2026-12-03, https://github.com/DankerMu/open-webui/issues/957#issuecomment-7381043281, before any `report-after` manifest exists):
    - **Render-success threshold:** at least 8 of the 10 judged `report-after` slots publish a valid MP4 (≥ 80 %), counted as in 1.5: each slot's final attempt, whatever its outcome. The `report-before` baseline is 9/10. The user chose to tolerate one failure more than the baseline, over the recommended 9/10.
    - **Check-pass threshold (a priori):** at least 8 of the 10 judged `report-after` request-repetitions have a check that passed and a final render that succeeded (≥ 80 %). This is the same value as the explainer kit's.
    - `report-unclear` is not counted toward either threshold.

Suggested fixture level: expanded - it changes how a shared-host evaluation driver selects requests, uploads files through a live API, and partitions its run store.
Minimal mergeable slice: task 1.1, the selection rules with their tests. No entry carries `set` yet, so every existing run plan is unchanged.

## 2. Data foundations (OCU `remotion-template/bin`)

- [x] 2.1 `kit data` for CSV, plus the shared option parser:
  - `kit.mjs` gets one small option parser for `--sheet`, and later `--preset`;
  - a reader script in `bin/` writes the pinned table format (design Decision 6): naming, UTF-8 with or without a BOM, number parsing with commas and `%`, the refusals, and replace on re-import.

  Verify with `node --test` cases on fixture CSVs: `q3 销售.csv` becomes `q3-销售`; a BOM header; `1,260`; `93%`; and every refusal. The written file must equal a committed fixture table that 2.3 also uses.

  **Task 2.1 required evidence** (issue #958; authoritative where it is more specific than the bullets above):
  - Triage: feature (new CLI subcommand and file format). Fixture level expanded, as the group declares.
  - Governing invariant: inside the kit, a table is read only from `data/<table>.json` (by the data module, the check and the renderer). Outside the kit, `bin/read_table.py` is the only reader of a source table file. The material check of task 7.1 calls it, and never parses tables itself.
  - Declared divergences from design Decision 6 and the spec:
    - cells carry a `unit` field (`%` or empty), which the spec's "a `%` cell has unit `%`" needs and Decision 6's JSON block lacks;
    - a CSV's `source.sheet` is `null`;
    - the table stores the first header cell as `label_header`, which Decision 5's verbatim header labels and the BOM scenario need;
    - "CJK characters" means characters of the Unicode Han script (`\p{Script=Han}`);
    - "40 characters" means 40 code points.
  - Risk packs:
    - Schema / file format — selected: the table format below is pinned, serialized by one writer, and written as one atomic file.
    - Input validation (untrusted file) — selected:
      - the file comes from the user;
      - the reader runs as `python3 -I <dir of kit.mjs>/read_table.py <real path>`, the project's own copy, and imports only the standard library;
      - the path must resolve inside the files root, as `image` checks.
    - Legacy compatibility — selected:
      - every existing subcommand keeps its argument handling, usage text, exit codes and stdout;
      - commands that declare no option keep today's exact positional-count check, so a positional starting with `-` (for example an `image` name) behaves as at `e3be359`;
      - every existing test passes unchanged, except the two declared updates: `notice-coverage.test.mjs` learns `.py` files, and `tests/test_remotion_image.py` counts 9 kit commands and exempts `data` from the skill-text check until task 6.2.
    - Failure handling — selected: every refusal exits 1 (usage errors exit 2), names the row and column, the cell or the limit where one applies, and writes nothing under `data/`. This includes failures of the reader process itself.
    - Documentation — not selected: the model learns `data` from `report-kit.md` in task 6.2 (#975), which also removes the skill-check exemption.
    - Not selected:
      - xlsx: task 2.2; a `.xlsx` path is refused as another type until then;
      - the data module: task 2.3;
      - the check hash: task 3.3; `project-hash.mjs` neither lists nor hashes `data/` yet;
      - CI: the CSV path needs only the runner's system `python3`; `template-tests.yml` runs on `ubuntu-24.04`, which has Python 3.12, as the workspace image does.
  - Consumers (verified, unchanged):
    - `new` copies `bin/read_table.py` into projects through `copyTree`, and the tree-equality test of `new` passes unchanged;
    - `tests/fixtures/data/` is neither copied into projects (`tests` is in `NOT_COPIED`) nor shipped in the image (`.dockerignore`);
    - the no-subcommand usage list gains a `data` line.
  - Shape (OCU repository):
    - **Option parsing.** One small parser in `kit.mjs`, used only by commands that declare options (only `data` now; `new --preset` later).
      - Tokens are read left to right:
        - `--sheet` takes the next token as its value;
        - `--` ends option parsing;
        - any other token starting with `--` is an unknown option;
        - every other token, including one starting with a single `-`, is a positional.
      - A missing value, a repeated option, an unknown option or a wrong positional count is a usage error. It exits 2, and stderr is exactly `kit data: usage: node bin/kit.mjs data "<path>" [--sheet <name>]\n`, in the existing usage style.
      - Commands without options keep `args.length !== command.args`.
    - **`data` command.** Usage `node bin/kit.mjs data "<path>" [--sheet <name>]`. It takes one positional and the option `--sheet`, and runs only inside a project; at the template root it gives the existing project hint. `--sheet` with a `.csv` is refused (exit 1): `--sheet applies only to .xlsx files`.
    - **Path.** A relative path resolves against the files root (`ctx.filesRoot`). The real path must lie inside it and be a regular file. The extension, case-insensitive, must be `.csv`. Refusals, as `image` words them:
      - `<path>: not found`;
      - `<path>: is outside <filesRoot>`;
      - `<path>: is not a regular file`;
      - `<path>: is not a .csv file`.
    - **Table name.** Computed in `kit.mjs` from the file stem:
      - lower case;
      - each whitespace run becomes `-`;
      - keep only `a-z`, `0-9`, `-` and `\p{Script=Han}`;
      - cut to 40 code points.

      An empty result is refused: `<path>: the file name gives an empty table name`.

    - **Reader protocol.** `bin/read_table.py` is standard library only for CSV, needs Python 3.10+, and starts with `# SPDX-License-Identifier: FSL-1.1-Apache-2.0` and the repository's copyright line.
      - On success it prints the table object as JSON on stdout and exits 0.
      - On a refusal it prints one line `refusal: <text>` on stderr and exits 1; `kit.mjs` writes `kit data: <text>` to stderr and exits 1.
      - Any other outcome — a traceback, an exit code other than 0 or 1, a refusal line missing, stdout that is not one JSON table object, or `python3` not found — gives `kit data: the table reader failed: <reason>` and exit 1. The reason is the last stderr line, the exit code, `bad output`, or `python3 not found`.
      - Nothing is written in any failure case.
      - `kit.mjs` kills a reader still running after 60 seconds; this gives `the table reader failed: timed out after 60 seconds`. When the reason is an exit code, it reads `python3 exited with <code>`.
    - **CSV parsing.**
      - The bytes decode as UTF-8, with an optional BOM. Undecodable bytes are refused: `<file>: is not UTF-8; save it as CSV UTF-8`.
      - It uses the Python `csv` default dialect with `strict=True`, so an unbalanced quote never swallows the rows after it. Any `csv.Error` is refused, naming the record where parsing stopped: `<file>: row 4: a quoted cell is not closed` for a quote still open at the end of the file, else `<file>: row 4: <csv error text>`. (Amended after the #278 review; the default `strict=False` merged every later row into one cell and imported successfully.)
      - The reader streams the file. It hashes the bytes as it reads, keeps the header and at most the first 51 data rows, and only counts the rows after them, so its memory does not grow with the file. The row-limit refusal still reports the full count, and a non-UTF-8 byte after row 51 is still refused.
      - Each cell is stripped of surrounding whitespace, and an empty cell is `null`.
      - A fully empty row is skipped.
    - **Numbers.**
      - A cell is a number when it fully matches `^-?(0|[1-9][0-9]{0,2}(,[0-9]{3})+|[1-9][0-9]*)(\.[0-9]+)?%?$`. The digits are ASCII only, so leading zeros such as `007` stay text, and so do `1,26` and `12.`.
      - Its `text` is the cell without thousands commas and without the `%`, keeping trailing zeros: `93.0%` gives `93.0`.
      - Its `unit` is `%` when the cell ends in `%`, else `""`.
      - Its `value` is the JSON number of `text` (`-0` gives `0`).
      - A number with more than 15 significant digits is refused, naming the cell: `<file>: row 3, column 销售额: more than 15 significant digits`.
      - `text` is the exact decimal that task 2.3 computes from; `value` is for magnitude and sorting only; figures always display from `text`.
    - **Text cells.** Any other non-empty cell is text: `value` `null`, `text` the cell, `unit` `""`.
    - **Table format** (`version` 1).
      - `kit.mjs` parses the reader's JSON, checks its shape and writes `<project>/data/<table>.json` through `writeAtomic`.
      - The bytes are `JSON.stringify(table, null, 2)` plus a final newline, with keys in the order shown and non-ASCII characters written as UTF-8.
      - The `data/` directory is created when absent. A symlink or non-directory there is refused, as `publicDir` words it: `kit data: <project>/data: is a symlink` or `kit data: <project>/data: is not a directory`.

      ```json
      {"version": 1,
       "source": {"file": "<basename>", "sheet": null, "sha256": "<hex of the file bytes>"},
       "label_header": "<header 1>",
       "columns": ["<header 2>", …],
       "rows": [{"label": "<first cell>", "cells": [{"value": 1260, "text": "1260", "unit": ""} | null, …]}]}
      ```

      `columns` holds the header cells after the first. Each row's `cells` has one entry per column.

    - **Limits and refusals.** Every stderr line below is prefixed with `kit data: `. `<file>` is the source file's basename, as in `source.file`. Rows are 1-based file rows, so a skipped empty row still counts. Columns are named by their header, or by their 1-based number when the header is empty.
      - `<file>: has no header row`;
      - `<file>: the header needs a label column and at least one data column`;
      - `<file>: has 13 columns; the limit is 12` (the label column counts);
      - `<file>: column 3 has an empty header`;
      - `<file>: duplicate header 销售额 in columns 2 and 3`;
      - `<file>: has no data row`;
      - `<file>: has 51 data rows; the limit is 50`;
      - `<file>: row 4 has 4 cells; the header has 3`. A shorter row pads with `null`;
      - `<file>: row 5 has an empty label`;
      - `<file>: row 5: duplicate label 华东, first in row 2`.
    - **Output on success.**
      - stdout line 1 is the table name.
      - Line 2 is all headers joined by tab, label header first.
      - Then come up to five rows. Each is the label and each cell's `text` followed by its `unit` (empty for `null`), joined by tab.
      - stderr says `kit data: wrote data/<table>.json` or `kit data: replaced data/<table>.json`.
    - **Repository tests outside the template.** The `data` entry in `COMMANDS` stays on one line with `usage:` first, as the pin test's regex reads it.
      - `notice-coverage.test.mjs` accepts `.py` files in `bin/` and checks their `# SPDX-License-Identifier:` line within the first 3 lines.
      - `tests/test_remotion_image.py` expects 9 commands. Its skill-text check exempts exactly `data`, with a comment that names task 6.2 (#975) as the exit.
    - **Committed fixtures.** `remotion-template/tests/fixtures/data/q3 销售.csv` is UTF-8 with a BOM. It has the header `地区,销售额,完成率,备注` and 6 data rows, including `1,260`, `93%`, a text cell, an empty cell, a cell with surrounding spaces, and one short row. A fully empty line sits between two data rows. The committed JSON therefore pins the `null` entries, the stripping and the skip. Its expected output is `remotion-template/tests/fixtures/data/q3-销售.json`. Task 2.3 uses this table.

  - Required tests (`remotion-template/tests/kit-data.test.mjs`, directly under `tests/` so the CI glob runs it; red first against `0e432c5`, then green):
    - **Committed fixture.** It imports to bytes equal to the committed JSON. `label_header` is `地区` with no U+FEFF. stdout line 2 starts with `地区`.
    - **Naming.**
      - `q3 销售.csv` gives `q3-销售`;
      - `Sales  Q3!.csv` gives `sales-q3`;
      - a 45-code-point stem is cut to 40;
      - `!!!.csv` is refused with its full stderr line.
    - **Numbers.**
      - `1,260` gives 1260 and `1260`;
      - `93%` gives 93, `93` and `%`;
      - `-5.50%` gives -5.5, `-5.50` and `%`;
      - `0.5` gives 0.5;
      - `1,26`, `12.`, `007` and full-width `１２` are text;
      - a 16-significant-digit number is refused.
    - **Refusals.** Each refusal above gives its exact text and exit code and leaves nothing under `data/`. Also covered:
      - a Latin-1 file;
      - a path outside the files root;
      - a symlink escaping it;
      - an `.xlsx` path;
      - `--sheet` on a CSV;
      - `data/` as a symlink;
      - `data/` as a file.
    - **Isolation.** A planted `csv.py` in the working directory and next to the input file, and a `PYTHONPATH` pointing at a planted module, are all ignored, and the import still succeeds.
    - **Reader failures.** A stub reader (a test-only copy of `bin/` whose `read_table.py` misbehaves) that raises, exits 3, or prints non-JSON gives `the table reader failed: …`. A `PATH` without `python3` gives `python3 not found`. In each case nothing is written.
    - **Malformed and large input.** `a,b\nx,"5 region\ny,2\nz,3\n` is refused with `row 2: a quoted cell is not closed`. Legal quoting still imports: a mid-field `5"`, a quoted cell holding a newline, doubled quotes `"a ""b"" c"` and `"1,260"`. A CRLF file imports to the same table as its LF twin. A file of 200,000 short rows is refused with its full row count, and a Latin-1 byte in row 60 is still refused as not UTF-8. A stub reader that sleeps past a test-shortened timeout gives `timed out` and writes nothing.
    - **Limits.** 50 data rows import and 51 are refused. 12 columns import and 13 are refused. A duplicate label in the row after a skipped empty line is refused with the file row number, which counts the empty line.
    - **Re-import.** It replaces the file, and stderr says `replaced`.
    - **Option parsing.**
      - `data` with no path, with two paths, with `--bogus`, with `--sheet` and no value, or with `--sheet` twice is a usage error with the exact stderr;
      - `data -- "-x.csv"` and `data "-x.csv"` both treat `-x.csv` as the path;
      - `voice --sheet x` keeps its existing usage error;
      - `image` with a name starting with `-` behaves as at `e3be359`;
      - every existing usage line is unchanged.
    - **Template root.** `data` there is refused with the project hint.
  - Verification:
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root;
    - `uv run --no-project --with pytest --with-requirements computer-use-server/requirements.txt -- python -m pytest tests/test_remotion_image.py -q --import-mode=importlib`, run locally because no workflow runs it;
    - `./tests/test-project-structure.sh`.

- [x] 2.2 `kit data` for xlsx with `openpyxl` (`data_only`):
  - the listed number formats, percent formats and float-leftover rounding;
  - merged ranges and other formats refused, naming the cell or range;
  - `--sheet`, and an unknown sheet refused.

  `template-tests.yml` adds `actions/setup-python` and `pip install openpyxl==3.1.5`, then checks `python3 -I -c 'import openpyxl'`. The PR flags this as a CI change. Verify with `node --test` cases on fixture xlsx files for each format, a formula cell, a merged range, an unknown sheet and the 50/51-row boundary.

  **Task 2.2 required evidence** (issue #959; authoritative where it is more specific than the bullets above):
  - Triage: feature (a second input format on an existing subcommand, plus a CI dependency). Fixture level expanded, as the group declares.
  - Governing invariant: as in task 2.1. `bin/read_table.py` stays the only reader of a source table file, and the xlsx path writes the same table format (`version` 1) through the same `kit.mjs` writer. An xlsx that holds the same table as a CSV imports to the same `label_header`, `columns` and `rows`.
  - Declared divergences from design Decision 6 and the spec:
    - a text (string) data cell goes through the CSV number grammar of task 2.1, so `1,260` typed as text is the number 1260. A numeric cell follows its number format. Header and label strings are only stripped, as in a CSV;
    - `General` shows the value rounded to 15 significant digits, written as a plain decimal with no exponent and no trailing zeros. A `General` value of 10^15 or more in magnitude is refused, since 15 digits could not show it;
    - a formula cell with no saved value (as written by openpyxl or pandas), an error value, a boolean and a date or time value are refused, naming the cell. With `data_only` each of them would otherwise read as empty or as an unlisted kind of value. A formula whose saved value is the empty string reads as an empty cell;
    - a number format is judged by the cell's format id first. Built-in ids other than the listed ones are refused even when openpyxl reports them as `General`, since the regional built-in formats (ids 27–36 and 50–58, which hold the Chinese date formats) have no format string in the file;
    - `source.sheet` is the sheet's title;
    - rows and columns of an xlsx are the sheet's own row numbers and its columns from A. Hidden rows, columns and sheets are read like visible ones.
  - Risk packs:
    - Input validation (untrusted file) — selected:
      - the same path checks as task 2.1, with the extension `.csv` or `.xlsx` (case-insensitive);
      - the reader stays `python3 -I`, and imports `openpyxl` only on the xlsx path, so the CSV path stays standard library only;
      - the reader hashes the bytes it reads once, and loads the workbook from those bytes, never from the path a second time.
    - Schema / file format — selected: the same table format and writer. `kit.mjs`'s shape check accepts `source.sheet` `null` for a `.csv` and a non-empty string for a `.xlsx`.
    - Failure handling — selected: every refusal exits 1, names the sheet and the cell, row, column or range where one applies, and writes nothing under `data/`. The reader-failure protocol and the 60-second timeout of task 2.1 apply unchanged.
    - Legacy compatibility — selected:
      - the CSV path's behavior, texts and committed fixture are unchanged;
      - the declared updates to existing tests are limited to the three refusal lines on another type (`kit-data.test.mjs:320`, `:321` and `:325`), and to moving the file's harness into a shared module with no change to what it does.
    - CI change — selected, and flagged in the PR: `template-tests.yml` gains a Python setup step and an `openpyxl` install, and nothing else in the workflow changes.
    - Not selected:
      - the data module: task 2.3;
      - a file size limit: the 60-second timeout bounds the reader, and the user uploads the file into their own sandbox (residual risk below);
      - reading several sheets at once, pivoting, merged cells or charts: design Non-Goals.
  - Shape (OCU repository):
    - **Path and extension.** A `.xlsx` path passes the task 2.1 path checks. The format is decided by the real path's extension, case-insensitive, in both `kit.mjs` and the reader; the refusal texts still name the given path. Every other extension is refused: `<path>: is not a .csv or .xlsx file`. `--sheet` with a `.csv` is still refused with `--sheet applies only to .xlsx files`. The shape check expects `source.sheet` `null` for a real `.csv` and a non-empty string for a real `.xlsx`.
    - **Reader invocation.** `python3 -I <dir of kit.mjs>/read_table.py <real path> [<sheet>]`. The second argument is passed only when `--sheet` is given, and is matched exactly. The reader's own usage line becomes `usage: python3 -I read_table.py <path> [<sheet>]`.
    - **openpyxl.** The reader imports `openpyxl` inside the xlsx branch. If the import fails, it writes `openpyxl is not installed` as its last stderr line and exits 3. `kit.mjs` reports this through the existing protocol, as `kit data: the table reader failed: openpyxl is not installed`.
    - **Workbook.** The reader reads the file's bytes once and takes their sha256. It loads the workbook from those bytes twice: once with `data_only=False`, to see which cells hold formulas, and once with `data_only=True`, for the values.
      - Any `Exception` raised by `load_workbook` (not a zip file, an empty zip, an encrypted file, a broken package) is refused: `<file>: is not a readable .xlsx file`.
      - The xlsx branch ignores Python warnings (`warnings.simplefilter("ignore")`), because openpyxl writes `UserWarning` lines to stderr (for example for a data-validation extension), and the refusal protocol needs `refusal: ` to start stderr.
    - **Sheet.**
      - Without `--sheet`, the first sheet in workbook order is used. With `--sheet`, the sheet with exactly that title is used.
      - An unknown title is refused: `<file>: has no sheet <name>; its sheets are <title>, <title>`, listing every sheet in workbook order.
      - A chart sheet is refused: `<file>: sheet <name> is not a worksheet`.
      - In every refusal below, `<where>` is `<file>: sheet <title>`.
    - **Merged ranges.** Any merged range on the sheet is refused, naming the range whose top-left cell comes first in row-major order: `<where>: range A1:B1 is merged`.
    - **Cells.** Each cell is read as follows:
      - an empty cell, or a string that is empty after stripping, is `null`;
      - a data string is stripped and parsed with task 2.1's number grammar and 15-significant-digit limit, so it becomes a number or text exactly as a CSV cell does. Its digit refusal reads `<where>: cell C4: more than 15 significant digits`;
      - a number (int or float) follows its number format, below;
      - a `datetime`, `date`, `time` or `timedelta` value is refused whatever its format: `<where>: cell C4 holds a date or time`;
      - an error value is refused: `<where>: cell C4 holds the error #DIV/0!`;
      - a boolean is refused: `<where>: cell C4 holds a boolean`;
      - a cell with a formula in the `data_only=False` load, and `None` with `data_type` `n` in the `data_only=True` load, is refused: `<where>: cell C4 is a formula with no saved value; open the file in Excel and save it`. A formula whose saved value is the empty string (`None` with `data_type` `str`) is `null`. A formula with any other saved value reads as that value, except as follows.
      - When the workbook part's `calcPr` element writes `fullCalcOnLoad` as `1` or `true`, the file's writer has declared its saved values stale. The reader reads the attribute from the file's XML, never from `wb.calculation.fullCalcOnLoad`, which openpyxl 3.1.5 defaults to `True` when the attribute is absent, as it is in an Excel-saved file. (Corrected during PR 280 fix pass 1.) Then every formula cell is refused with the same no-saved-value text. xlsxwriter, and pandas through it, writes `<v>0</v>` for a formula and sets this flag. Excel does not set it on save. (Amended after the PR 280 review: with only the `None` rule, an xlsxwriter formula `=B2*2` imported as 0.)
    - **Number formats.** A numeric cell's format is judged by its format id (`cell._style.numFmtId`, as openpyxl 3.1.5 stores it):
      - the built-in ids 0, 1, 2, 3, 4, 9 and 10 are accepted as `General`, `0`, `0.00`, `#,##0`, `#,##0.00`, `0%` and `0.00%`;
      - a custom id (164 or more) is accepted when its `number_format` fully matches `General`, `0`, `0.0…`, `#,##0`, `#,##0.0…`, `0%` or `0.0…%`, where `0.0…` means a point and one or more zeros;
      - any other format is refused: `<where>: cell C4: number format "<format>" is not supported`. This covers a custom format outside the list (sections such as `0;-0`, colors, literal text, `@`, dates) and a built-in id that openpyxl names;
      - a built-in id below 164 that openpyxl does not name (it reports `General` for it) is refused: `<where>: cell C4: built-in number format 31 is not supported`.
      - Let `d` be the decimal `format(value, '.15g')`. For a percent format, `d` is multiplied by 100 as a decimal, never as a float.
      - `General`: the text is `d` written as a plain decimal, with no exponent and no trailing zeros. A magnitude of 10^15 or more is refused: `<where>: cell C4: more than 15 significant digits`.
      - A fixed format with `n` zeros after the point (n = 0 for `0`, `#,##0` and `0%`): the text is `d` rounded half away from zero to `n` decimals, keeping trailing zeros.
      - A result of zero is written without a sign. More than 15 significant digits in the text is refused, with the same refusal as above.
      - `unit` is `%` for the percent formats, else `""`. `value` is the JSON number of `text`, as in task 2.1. The text never holds a thousands separator.
    - **Header and rows.**
      - A header or label cell that is a number uses its `text` followed by its `unit` as its string. A header or label string is stripped and never parsed as a number. The other cell-kind refusals apply to header and label cells too.
      - Fully empty rows are skipped, before and after the header. The header is the first row that is not empty.
      - The header spans from column A to its last non-empty cell. Each data row is taken from column A to its last non-empty cell.
      - Task 2.1's checks and texts then apply, with `<where>` in place of `<file>` and the sheet's row numbers: label column, the 12-column limit, empty or duplicate header, no data row, the 50-row limit with the full count, `row 4 has 5 cells; the header has 3`, empty or duplicate label. A shorter row pads with `null`.
    - **Output.** Unchanged from task 2.1. The table is written through `writeAtomic` with `source.sheet` set to the sheet title, followed by the same stdout lines and the same `wrote`/`replaced` stderr line.
    - **Test fixtures.** xlsx files are generated in the test by a helper script, `remotion-template/tests/fixtures/data/make_xlsx.py`, which uses openpyxl and runs under `python3 -I`. It is not committed as binary.
      - openpyxl writes no saved value for a formula, so the helper adds one by rewriting the cell in the sheet XML of the saved zip: a `<v>` element, plus `t="str"` for a string value and `t="e"` for an error. The same rewrite sets exact stored values (`<v>0.30000000000000004</v>`), a raw format id on a cell's style, and a data-validation `extLst`.
      - A test checks that the formula fixture reads as a formula with `data_only=False` and as its saved value with `data_only=True`.
      - The harness of `kit-data.test.mjs` moves to a shared module and is not copied.
    - **CI.** `template-tests.yml` adds `actions/setup-python`, pinned by commit SHA with its version tag in a comment like the other actions, with `python-version: '3.12'` (the workspace image's Python), before the template test step. It then adds a step `pip install openpyxl==3.1.5` and a step `python3 -I -c 'import openpyxl'`, each with a comment naming its purpose.
  - Required tests (a new `remotion-template/tests/kit-data-xlsx.test.mjs`, directly under `tests/`; red first against `0d7df2b`, then green):
    - **Excel import, CSV twin.** `q3 销售.xlsx` holds the cells of the committed `q3 销售.csv`:
      - numbers as numeric cells with the format that gives the same text (for example 1260 with `#,##0`, 0.93 with `0%`, 0.875 and 0.78 with `0.0%`);
      - text with its surrounding spaces;
      - the empty cell, the short row, and an empty row at sheet row 5.

      Its table's `label_header`, `columns` and `rows` deep-equal `q3-销售.json`'s, and `source` is `{file: "q3 销售.xlsx", sheet: <the title>, sha256: <sha256 of the file's bytes>}`. stdout lists `q3-销售` and the headers.

    - **Formats.** For each format, one cell giving value, text and unit:
      - `General` with 1260 gives `1260`, and with the stored value `0.30000000000000004` (written by the helper, since openpyxl itself writes `%.16g`) gives `0.3`. `General` with 1e15 is refused;
      - `0` with 1260.6 gives `1261`, and with -0.04 gives `0` and value 0;
      - `0.0` with a formula cell whose saved value is 1260.3000000000002 gives `1260.3` (the spec scenario);
      - `0.00` with 0.5 gives `0.50`, and with 2.675 gives `2.68`;
      - `#,##0` with 1260 gives `1260`, and `#,##0.00` with 1234.5 gives `1234.50`;
      - `0%` with 0.93 gives 93, `93` and `%` (the spec scenario);
      - `0.0%` with 0.935 gives `93.5`;
      - `0.00%` with -0.055 gives -5.5, `-5.50` and `%`;
      - `0%` with 1.005 gives `101`, which only a decimal ×100 gives (a float gives 100.49999999999999);
      - `0` with 1234567890123456 is refused with `more than 15 significant digits`, naming the cell.
    - **Refused formats.** `0.000E+00`, `0;-0`, `#,##0%`, `@` on a number, and a number whose style carries the raw built-in id 31 and, in another case, 58. Each gives its exact text naming the cell and the format.
      - A number with the custom format `yyyy-mm-dd` gives `<where>: cell B2 holds a date or time`, not a format refusal. openpyxl 3.1.5 turns every number whose style is a date format (custom, or the built-in ids it names such as 14) into a `datetime` while parsing. (Amended after the PR 280 review.)
    - **Cell kinds.**
      - the data string `1,260` gives 1260, and the string `华东` with a space on each side gives `华东`;
      - the label string `1,260` stays `1,260`, as in a CSV;
      - a formula with a saved string reads as that string, and a formula with a saved empty string is `null`;
      - a formula with no saved value, an error cell, a formula with a saved error, a boolean and a date cell (`t="d"` with `General`, and a `datetime` with a date format) are each refused, naming the cell;
      - a workbook with `fullCalcOnLoad` set and a formula holding a saved `<v>0</v>` (as xlsxwriter writes) is refused with the no-saved-value text. The same workbook with the flag cleared imports the saved value. The helper clears the flag by default, so that the other saved-value fixtures stand for an Excel-saved file;
      - a numeric header (2024 with `General`) gives the header `2024`.
    - **Merged.** `A1:B1` is refused, naming `A1:B1`, and so is a merged range inside the data rows. Nothing is written.
    - **Sheets.**
      - The default is the first sheet;
      - `--sheet 成本` reads the second, and `--sheet` placed before the path does the same;
      - `--sheet 汇总` is refused, listing the sheets in order;
      - a chart sheet that holds a chart is refused;
      - a sheet with a data-validation `extLst` and a merged range gives the exact merged-range refusal, with no warning line on stderr.
    - **Limits.** Each check with its exact text and the `<where>` prefix:
      - 50 data rows import and 51 are refused with the count; 12 columns import and 13 are refused;
      - an empty header, a duplicate header, no data row, an empty label, a duplicate label, and a data cell beyond the header's last column;
      - leading empty rows before the header, with refusals naming the sheet's own row numbers.
    - **Not an xlsx.** The bytes `PK` in `q3.xlsx`, a text file renamed `.xlsx` and an empty zip are refused as not readable. `.xlsm`, `.xls` and `.txt` are refused as not `.csv` or `.xlsx`.
    - **Extension.** `Q3.XLSX` imports. A link `a.csv` inside the files root pointing at an xlsx there is read as an xlsx.
    - **openpyxl absent.**
      - A stub reader (the test-only `bin/` copy of task 2.1, whose `read_table.py` first sets `sys.modules["openpyxl"] = None`) gives `the table reader failed: openpyxl is not installed` on an xlsx and writes nothing;
      - the same stub imports the committed CSV fixture successfully.
    - **Isolation.** A planted `openpyxl.py` in the working directory and next to the input file is ignored.
    - **Re-import.** It replaces the file, and stderr says `replaced`.
    - **Updated in `kit-data.test.mjs`.** Lines 320 and 325 now expect `is not a readable .xlsx file` for the `PK` file, and line 321 expects `t.txt: is not a .csv or .xlsx file`. The harness moves to the shared module. No other existing assertion changes.

  - Accepted implementation details (PR 280, round 1):
    - the format follows the real path, so a link `a.txt` to a CSV imports and a `.csv` link to another type is refused;
    - the table name still comes from the given path's stem;
    - cells are converted in one pass, so a cell-kind or format refusal anywhere on the sheet comes before the header and row-count checks;
    - a workbook with no sheet, a style pointing at an undefined custom format id and an integer too large for a float give `the table reader failed: …`, writing nothing.
  - Residual risk, after the PR 280 round 2 probes:
    - Excel, WPS and LibreOffice files on hand carry no `fullCalcOnLoad`.
    - A plain LibreOffice `--convert-to xlsx` of an xlsxwriter file does not recalculate. It drops the flag and keeps `<v>0</v>`, so that file imports wrong. The recalculating path is `skills/public/xlsx/recalc.py`, which task 6.2 points to (note on #975).
    - xlsxwriter's `calcMode="manual"` sets no flag either. openpyxl loads a whole workbook into memory. A very large sheet is bounded only by the 60-second timeout and the container's memory. The image installs `defusedxml`, which openpyxl then uses for XML parsing; the CI runner does not install it, nor pin `et_xmlfile` (the image pins 2.0.0).
  - Verification:
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root, on the host, with `python3 -I -c 'import openpyxl'` passing;
    - the two `kit-data` test files in the workspace image built from the PR commit, with its Python 3.12 and its pinned `openpyxl`, from a full copy of the template tree;
    - `./tests/test-project-structure.sh`.
    - The PR states that the OCU workflows have not triggered since 2026-11-23, so the issue's "in CI" acceptance is met only by the host and in-image runs. The CI step is checked by review and by running its commands locally.

- [x] 2.3 The data module (design Decisions 2–4), a plain `.mjs` with no `node:` import, taking a script's `data` and a table map:
  - value strings and the quote rule: separators, unit adjacency, 一半;
  - `from` resolution and its failures;
  - the six operations with the percent convention, unit rules, cycles and zero divisors;
  - display text and rounding, and the 12-code-point limit;
  - the derived-item listing text.

  Verify with unit tests for every scenario of "Every figure comes from a data item", and for the display-text scenarios of "Figures display as supplied" ("Trailing zero kept", "Percentage rounding", "Derived count rounding"), using the committed fixture table. The rendering scenarios "Large value is not rescaled" and "No count-up" belong to task 4.1.

  **Task 2.3 required evidence** (issue #960; authoritative where it is more specific than the bullets above):
  - Triage: feature (a new pure module that decides every report figure). Fixture level expanded, as the group declares.
  - Governing invariant: every report figure's number text comes from this module and nowhere else. A `value` item shows its string as written. A `from` item shows its table cell's `text`. A derived item shows the module's exact decimal result. No float takes part in any number text.
  - Declared divergences from design Decisions 3–4 and the spec:
    - the quote may hold whitespace between the value and a non-empty unit: `1260 万元` matches `1260` with `万元`. The spec's and design Decision 3's sentence is amended in this change to match;
    - `product` refuses a `%` or `个百分点` item as its first item. The spec says only "an item and a `%` item";
    - an operand of a derivation enters it with its own displayed number text (for a derived operand, the rounded result), so every derived figure can be recomputed from the figures on screen;
    - "the largest decimal count among their operands" is a fixed count: the result shows exactly that many decimals, keeping trailing zeros, so `1.5` plus `2.25` gives `3.75` and `1.50` plus `2` gives `3.50`;
    - a derived item's own `unit` must equal the unit its operation gives;
    - the 12-code-point limit applies to every item in `data`, used in a scene or not. It is decided here alone; task 5.1 adds no second rule for it;
    - `tables` holds every table imported into the project (`data/*.json`), so an unknown-table message lists the real imports. Task 3.3 reads them all, and its passing-check hash still covers only the tables the script references.
  - Risk packs:
    - Correctness (arithmetic) — selected: all arithmetic is exact rational arithmetic on `BigInt`, from the decimal texts. `value` (the JS number) is only `Number(text)`, for magnitude and sorting.
    - Input validation — selected: the items and the table map come from the model and from user files. Every lookup uses `Object.hasOwn`, so `constructor` or `__proto__` as an id, table, row or column is unknown, never inherited. Every echoed string is escaped with `escapeLine`.
    - Schema / contract — selected: the resolved-item shape and the error shape below are consumed by tasks 2.4, 3.2, 3.3, 5.2 and 5.3.
    - Legacy compatibility — selected:
      - `escapeLine` and its `ESCAPES` map move verbatim to a new `bin/escape-line.mjs`, which imports nothing;
      - `script-schema.mjs` gets one `import { escapeLine } from "./escape-line.mjs"` and re-exports it with `export { escapeLine };`, so every importer of `escapeLine` keeps working with no edit;
      - the one declared test update is the bundle-boundary test `tests/explainer-scenes.test.mjs:289`. Its expectation for `../bin/script-schema.mjs` becomes `["zod", "./escape-line.mjs"]`, and it gains `../bin/escape-line.mjs` with `[]` and `../bin/report-data.mjs` with `["./escape-line.mjs"]`. No separate specifier test is added;
      - no other existing file or assertion changes.
    - Not selected:
      - item shape (id pattern, one source, the `value` pattern, `of` being a list of strings): the schema of task 3.2 checks it, using this module's exported patterns. This module's behavior on shape-invalid input is unspecified, except that it never loops;
      - placeholders and the bare-digit rule: task 2.4;
      - reading table files and passing the map: task 3.3. Tests pass the committed `q3-销售.json` and inline tables;
      - check, status and figures-file wiring: tasks 3.3, 5.2 and 5.3.
  - Shape (OCU repository, `remotion-template/bin/report-data.mjs`):
    - **Imports.** Only `./escape-line.mjs`: no `node:` module and no package, because the renderer bundle imports this module.
    - **Exports.**
      - `ITEM_ID = /^[a-z][a-z0-9_]{0,31}$/`;
      - `VALUE_TEXT = /^-?[0-9]+(\.[0-9]+)?$/`;
      - `OPS = ["sum", "diff", "product", "ratio", "growth", "pp-diff"]`;
      - `FIGURE_LIMIT = 12`;
      - `UNIT = /^(?![\s.．+\p{Pd}−±])[^\p{N}]*$/u` (task 3.2 also excludes `\p{Cc}`, `\p{Cf}`, `\p{Co}`, `\p{Cs}` and `\p{Default_Ignorable_Code_Point}`): a unit holds no number character (`\p{N}`, so neither a digit nor `½`, `²` or `〇`), and does not start with whitespace, a point or a sign. The empty unit matches;
      - `DATA_LIMIT = 200` (items in `data`) and `OF_LIMIT = 50` (entries in one `of`), so the walk's depth and every argument list stay bounded. Task 3.2's schema uses these limits, and so do this module's own checks;
      - `resolveData(data, tables)` and `derivedLines(items)`.
    - **`resolveData(data, tables)`.**
      - `data` is the script's item array. `tables` is a plain object from table name to a table of format version 1 (task 2.1).
      - On success it returns `{ok: true, items}`. `items` is a plain object with null prototype, keyed by id in `data` order. Each value is `{id, label, unit, value, text, display, source}`:
        - `text` is the number text;
        - `display` is `text + unit`;
        - `value` is `Number(text)`;
        - `source` is `{quote}`, `{table, row, column}`, or `{op, of, operands}`, where `operands` holds the operands' `display` strings in `of` order.
      - On failure it returns `{ok: false, errors}`. Each error is `{index, id, message}`, where `index` is the item's 0-based position in `data`.
      - Errors come in `data` order, one per failing item, at most one per item. An item that fails only because an operand failed is not reported.
      - **Data limit.** When `data` holds more than `DATA_LIMIT` items, one error `data: has 201 items; the limit is 200` is returned, with the `index` and `id` of the first item over the limit, and nothing else is checked.
      - **Check order within an item.** The first failing check gives the item's one message:
        1. duplicate id, at a later occurrence; that occurrence is then not checked further. Then the unit pattern: `data item a: unit 5万元 holds a digit or starts with a space, a point or a sign` (task 3.2 changes it to `data item a: unit 5万元 holds a number, control, format or default-ignorable character, or starts with a space, a point or a sign`);
        2. the source:
           - for `value`, the quote;
           - for `from`, table, then row, then column, then empty, then text, then unit;
           - for `derive`, the operand count (including `sum takes at most 50 items, got 51`), then the first unknown id in `of` order;
        3. for `derive`: when the item lies on a cycle, the cycle message, reported as the Cycle rule says. Cycle detection comes first, so a loop is reported even when a member also has another failed operand. An item that failed at step 1 or 2 is not walked: it counts as a failed operand, so a loop through it is not a loop. Otherwise, when an operand failed, the item is not reported;
        4. for `derive`, the operand rules, as follows:
           - `sum` and `diff`: the `%` or `个百分点` refusal, then mixed units;
           - `product`: the first item, then the second;
           - `ratio` and `growth`: mixed units;
           - `pp-diff`: the first operand in `of` order that is not `%`;
        5. the item's own `unit` against the result unit;
        6. a zero divisor;
        7. the 12-code-point limit, for every item that resolved.

    - **Message texts.** Each starts with `data item <id>: `, except the cycle message.
      - **Duplicate id**, reported at each later occurrence, naming the first: `data item sales: is listed twice, at data[1] and data[3]`.
      - **Empty units in messages:** every message that names a unit shows the empty unit as `no unit`.
      - **Quote.**
        - The match: after thousands separators are removed, the quote must contain the `value` text, then optional whitespace, then the `unit`. Thousands separators are a `,` or `，` with an ASCII digit before it and exactly three ASCII digits after it, not followed by a fourth digit.
        - Before anything else, every format character (`\p{Cf}`: zero-width space, soft hyphen, word joiner, BOM and the like) is deleted from the quote. Then thousands separators are removed. So `1\u200b260万元` matches `1260`, and its tail `260` never does. (Amended after the PR 281 round 2 review. Task 3.2 widens the deleted class to `\p{Cf}` and `\p{Default_Ignorable_Code_Point}`, so U+034F and U+3164 are deleted too.)
        - Character classes (Unicode, `u` flag):
          - a digit is `\p{Nd}`, which includes full-width digits;
          - whitespace is `\p{Zs}` or U+0009;
          - a grouping character is whitespace, `,`, `，`, `'` or `’`;
          - a magnitude character is one of `十百千万亿兆`.
        - The match must not follow:
          - a digit, `.` or `．`;
          - a sign: `\p{Pd}` (which includes `-`, `－`, `–` and `—`), `−` (U+2212), `⁻` (U+207B), `₋` (U+208B), `±` or `负`. So a sign the user wrote is never dropped;
          - a run of one or more grouping characters that itself follows a digit. So the tail of a grouped number (`1 260`, `1, 260`, `1,26`, `1'260`) never matches.
        - (Amended after the PR 281 round 1 review: the ASCII-only sets passed `１260万元` for `260` and `负5%` for `5`. The run form of the grouping rule was the implementation's stricter deviation; it refuses `Q3，1260万元`, which a shorter quote gets past.)
        - A run of whitespace may stand between the value and a non-empty unit, and nowhere else.
        - After a non-empty unit, an optional run of whitespace and then a magnitude character must not follow (`3万 亿元` never matches `3` with `万`). So `3万亿元` never matches `3` with `万`, `5千万元` never matches `5` with `千`, and `5个百分点` never matches `5` with `个`.
        - With an empty unit, no whitespace is consumed, and the match must not be followed by any of these:
          - a digit;
          - `.` or `．`, then a digit;
          - a run of whitespace, then a digit;
          - an optional run of whitespace, then a magnitude character, `%`, `％` or `‰`.
        - A `%` item whose `value` is exactly `50` also passes when its quote contains `一半`.
        - Otherwise: `data item sales: 1260亿元 does not occur in its quote`.
      - **`from`.**
        - `data item east: table q3-xx is not imported (imported: q3-销售)`, or `(imported: none)`. It lists the map's names in the map's order, which task 3.3 makes the order of the file names;
        - `data item east: 东北 is not a row of q3-销售 (rows: 华东, 华南, 华北, 华中, 西南, 合计)`;
        - `data item east: 回款 is not a column of q3-销售 (columns: 销售额, 完成率, 备注)`;
        - `data item east: q3-销售 row 西南, column 备注 is empty`;
        - `data item east: q3-销售 row 华东, column 备注 is text, not a number`;
        - `data item east: q3-销售 row 华东, column 完成率 is in %, but the item's unit is 万元`. This applies when the cell's unit is `%` and differs from the item's. A cell with unit `""` takes any item unit.
      - **`derive`.**
        - `data item g: names unknown item foo`;
        - `data item g: growth takes 2 items, got 3`; `sum takes 2 or more items, got 1`;
        - `data item d: diff cannot take % items; use pp-diff`, and the same with `个百分点 items` for `sum` or `diff` over `个百分点`;
        - `data item s: sum mixes units: a (万元), b (家)`, listing each operand once in `of` order. The same text applies for `diff`, `ratio` and `growth`;
        - `data item p: product takes a % item second; b is in 家`, with `""` shown as `no unit`;
        - `data item p: product cannot take a % or 个百分点 item first; a is in %`;
        - `data item p: pp-diff takes two % items; a is in 万元`;
        - `data item g: its unit is 元, but growth gives %`. The result units are: the operands' unit for `sum` and `diff`, the first item's unit for `product`, `%` for `ratio` and `growth`, and `个百分点` for `pp-diff`;
        - `data item r: ratio divides by w, which is 0`; `data item g: growth divides by b, which is 0`. These apply when the divisor's exact value is zero;
        - **Cycle:** `data: cycle a → b → a`.
          - The module walks `of` depth first, from each item in `data` order, and each operand in `of` order.
          - When the walk returns to an item on its current path, that loop is reported once, starting from the first item of the loop in `data` order. The error carries that item's `index` and `id`.
          - Every item on a reported loop is not reported again. An item that depends on a loop is not reported. A second loop that shares an item with a reported one is not reported, even when it holds an item earlier in `data`, because its shared item already counts as failed.
      - **Figure limit:** `data item s: displays 1234567890123万元, 15 characters; the limit is 12, so ask the user for a larger unit`. Characters are code points of `display`.
    - **Arithmetic.** A number text parses to an exact rational. Then:
      - `sum` adds, and `diff` gives the first minus the second;
      - `product` gives a × p ÷ 100;
      - `ratio` gives part × 100 ÷ whole;
      - `growth` gives (current − base) × 100 ÷ base;
      - `pp-diff` gives the first minus the second.
    - **Display rounding.**
      - `%` and `个百分点` results round half away from zero to 1 decimal, and a `.0` is dropped.
      - Other results round half away from zero to the largest decimal count among the operands' texts, keeping trailing zeros.
      - A zero result is written without a sign, and a negative one starts with `-`.
    - **`derivedLines(items)`.** One line per derived item, in `items` order: `<id> = <op>(<operand display>, …) = <display>`, for example `sales_growth = growth(1260万元, 1068万元) = 18%`. Non-derived items give no line.

  - Required tests (`remotion-template/tests/report-data.test.mjs`, directly under `tests/`; red first against `9e43c50`, then green). Every message assertion is exact:
    - **Spec scenarios.**
      - Quote does not contain the value and unit: the `1260亿元` message;
      - Thousands separators in the quote: `销售额1,260万元` passes;
      - Half as a percent: `east_clients` displays `21家`;
      - Growth computed by the kit: `18%`;
      - Percentage difference uses pp-diff: the diff refusal, and `5个百分点`;
      - Derivation cycle: `data: cycle a → b → a`;
      - Table cell resolves: from the committed `q3-销售.json`, 华东/销售额 gives value 630, text `630` and `source` `{table, row, column}`;
      - Unknown table column: the column listing;
      - Trailing zero kept: `3.50亿元`;
      - Percentage rounding: ratios 8400/10000, 8437/10000 and 8425/10000 give `84%`, `84.4%` and `84.3%`;
      - Derived count rounding: 43家 × 50% gives `22家`.
    - **Quote rule.** Each case passes or fails as stated:
      - `1260 万元` passes;
      - `11260万元` fails for value `1260`;
      - `-5%` fails for value `5`;
      - `3.50亿元` fails for value `3.5`;
      - with an empty unit, `421家` fails for value `42` and `42家` passes;
      - `1,26万元` fails for value `126`;
      - `12,345,678元` passes for `12345678`;
      - `一半` fails for a `%` value `50.0`, and for a `家` value `50`;
      - `1，260万元` (full-width comma) passes for `1260`;
      - `1260`, a tab and `万元` passes, and so does `1260`, U+3000 and `万元`; `1260`, a line feed and `万元` fails;
      - `－5%` and `−5%` fail for value `5`;
      - with an empty unit, `42.5家` fails for value `42`, `42 家` passes for `42`, and `1 260` fails for `1`;
      - `1 260万元` fails for `260`, `1,26万元` fails for `26`, and `华东 260万元` passes for `260`;
      - `1  260万元`, `1, 260万元`, `1\u00a0260万元`, `1'260万元`, `１260万元` and `1．5万元` fail for `260`, `260`, `260`, `260`, `260` and `5`;
      - `–5%`, `负5%` and `±5%` fail for `5`, and `+5%` passes for `5`;
      - `规模达3万亿元` fails for `3` with `万` and for `3` with no unit, `5千万元` fails for `5` with `千`, `提高5个百分点` fails for `5` with `个`, `93%` fails for `93` with no unit, and `1260万元，同比` passes for `1260` with `万元`;
      - `42５` fails for `42` with no unit;
      - `1\u200b260万元` and `1\u00ad260万元` fail for `260` and pass for `1260`, and `1\u200b260` fails for `1` with no unit;
      - `⁻5%` fails for `5`, and `3万 亿元` fails for `3` with `万`.
    - **`from` failures.** Each of the six messages above, using the committed table plus an inline table with a text cell and an empty cell. A `%` cell with a `%` item displays `93%`. `constructor` as a table, a row and a column is unknown.
    - **Operations.** One passing case of each of the six. Plus:
      - `sum` of `0.1` and `0.2` gives `0.3` (no float);
      - `product` of `2.01元` and `50%` gives `1.01元`, and `ratio` of `1.0045元` and `1元` gives `100.5%` (a double with `Math.round` gives `1.00元` and `100.4%`);
      - `sum` of `1.50` and `2` gives `3.50`;
      - `ratio` of 1 and 3 gives `33.3%`;
      - `growth` giving -2.25 gives `-2.3%` (half away from zero);
      - `diff` giving zero gives `0`;
      - a chain (`growth` over a `sum`) uses the sum's displayed text;
      - every operand-count, unit, `%` and zero-divisor message above, including `product` with its arguments swapped;
      - check order: `diff` over `%` and `万元` gives the `%` refusal, `growth` with three operands, one of them unknown, gives the count message, `product` with both arguments wrong gives the first-item message, a quote failure on a too-long display gives the quote message, and a duplicate id gives only the duplicate message.
    - **Dependents.** An item over a failed operand is not reported. A three-item cycle reports once, and an item depending on the cycle is not reported. Two separate two-item cycles report twice, in `data` order. A two-item cycle whose first member also names a third, failing item still reports the cycle.
    - **Limits.**
      - `UNIT`: `5万元`, `.5万元`, ` 万元`, `-元` and `½万元` are refused with the unit message (task 3.2 adds units holding U+200B, U+00AD, U+2060, U+FEFF or U+034F), while `万元`, `%`, `个百分点` and `""` pass;
      - 200 items resolve and 201 give the one `DATA_LIMIT` error; a `sum` of 50 resolves and one of 51 gives the count message; a 200-deep `sum` chain resolves without throwing;
      - A 12-code-point display passes and a 13-code-point one fails, for a `value` item and for a derived item.
      - A duplicate id gives its message.
      - Errors from several items come in `data` order.
    - **Shape.**
      - `items` has a null prototype and `data` order;
      - `derivedLines` gives the exact lines for a script with two derived items;
      - the module's import specifiers are pinned by the bundle-boundary test, as stated under Legacy compatibility.
    - **escapeLine move.** The existing tests that cover `escapeLine` pass unchanged, and `script-schema.mjs`'s export of it is the same function as `escape-line.mjs`'s.
  - Residual risk (spec-level, left as the spec states): `growth` and `ratio` over `%` items are allowed, so 93% against 88% shows `5.7%`. A negative `growth` base shows a misleading sign when a loss turns into a profit. A `""` cell accepts a `%` item. `一半` inside a qualifier such as `不到一半` still passes. The material check (task 7.1) and the report questions of task 5.2 are the backstop.
  - Verification:
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root;
    - `./tests/test-project-structure.sh`.

- [x] 2.4 Placeholder expansion and the bare-digit rule in the data module:
  - expansion of `{<id>}`;
  - unknown ids;
  - the bare-digit failure with suggested ids;
  - period tokens and verbatim table labels allowed;
  - expanded-length measurement.

  Verify with unit tests for each scenario of "Narration and on-screen text carry figures only by placeholder" that needs no schema.

  **Task 2.4 required evidence** (issue #961; authoritative where it is more specific than the bullets above):
  - Triage: feature (one more function in the data module of task 2.3). Fixture level expanded, as the group declares.
  - Governing invariant: in a report string, every figure on screen or in speech comes from a placeholder. After `expandText` accepts a string, no digit is left in it outside an expansion, a period token or a verbatim table label.
  - Declared divergences from design Decision 5 and the spec:
    - a digit is any number character `\p{N}` except `〇` (U+3007), so full-width `１２６０`, superscript `¹²⁶⁰`, `⑫` and `Ⅻ` are bare figures too, while `二〇二六年` stays a Chinese numeral. The period tokens use ASCII digits only;
    - a placeholder's expansion may not touch a figure next to it. Otherwise `{a}{b}` (`1` and `260`) would show `1260`, and `{c}亿元` (`3万`) would show `3万亿元`, a figure no item holds;
    - a table label is allowed verbatim only when it holds at least one letter (`\p{L}`). A label such as `2023`, `1`, `+5`, `(5)` or `５％` would let any matching number through. `7月`, `Q3`, `2号店` and `产品A1` are allowed;
    - a `{` or `}` that is not part of a valid placeholder is refused. Otherwise a typo such as `{Sales}` would show on screen as written;
    - the bare-figure message names the ids whose `display` begins at the figure's start, including one sign before it;
    - only the first problem of a string is reported.
  - Risk packs:
    - Input validation — selected: the strings come from the model. Every echoed string is escaped with `escapeLine`. Items are looked up in the null-prototype `items` object with `Object.hasOwn`.
    - Schema / contract — selected: tasks 3.2 and 3.3 call `expandText` on every narration block and on-screen string field of a report. They prefix the field's location to the problem, and they use the expanded text everywhere afterwards.
    - Legacy compatibility — selected: `resolveData`, `derivedLines` and every message of task 2.3 are unchanged. Explainers never call `expandText`.
    - Not selected:
      - which fields are checked, and the raw-length exemption in the schema: task 3.2. Raw report strings must not hit zod's `.max` before expansion; the expanded text is measured instead. A note is posted on #963 with this change;
      - stems, captions, timing and probes seeing the expanded text: task 3.3;
      - Chinese numerals (`第三季度`, `一半`): allowed, a stated gap that the material check covers.
  - Shape (OCU repository, `remotion-template/bin/report-data.mjs`):
    - **Export.** `expandText(text, items, tables, limit)`:
      - `items` is the `items` of a successful `resolveData`;
      - `tables` is the same table map;
      - `limit` is a code-point limit, or `undefined` for none.

      It returns `{ok: true, text}` with the expanded string, or `{ok: false, problem}`, with no location prefix.

    - **Placeholders.** A placeholder is `{` followed by an id matching `ITEM_ID`'s body and then `}`. It expands to that item's `display`.
    - **Refusals and their order.** The first failing check, in this order, gives the problem; within one check, the first occurrence in text order.
      1. A `{` or `}` outside a placeholder: `has { or } outside a placeholder {<id>}`.
      2. An unknown id: `{foo} names no data item`.
      3. An expansion touching a figure: `{a} touches the figure next to it; put words or punctuation between them`. It is judged on the expanded text, where adjacent placeholders count after both expand. In these rules:
         - a sign is one of `-`, `－`, `−`, `⁻`, `₋`, `±` or `负`. Dashes used as punctuation (`—`, `–`, `〜`) are not signs here;
         - a grouping character is `\p{Zs}`, U+0009, `'` or `’`;
         - a separator group is `,` or `，` followed by exactly three ASCII digits and no fourth, as task 2.3 removes it.

         Before the expansion, the text must not end with:
         - a digit, `.`, `．` or a sign, where task 3.2 extends a sign to a sign followed by an optional whitespace run;
         - a digit followed by a run of grouping characters;
         - a digit followed by `,` or `，`, when the expansion begins with exactly three ASCII digits and no fourth.

         After the expansion, for any unit, the text must not begin with an optional whitespace run followed by a magnitude character (`十百千万亿兆`).

         After the expansion, when the item's unit is empty (its display ends in a digit), the text must not begin with any of these:
         - a digit;
         - `.` or `．` followed by a digit;
         - a run of grouping characters followed by a digit;
         - a separator group;
         - an optional whitespace run followed by `%`, `％` or `‰`.

      4. A bare figure: `has the bare figure 93%; use {collection}`. With several matching ids, it reads `use {a} or {b}`, in `items` order. With none, it reads `has the bare figure 1068; add it to data and use its placeholder`.
      5. The limit: `expands to "12345.67万元，同比增长18%", 18 characters; the limit is 16`, with the expanded text escaped.

    - **The digit rule.** It runs on the raw text with every placeholder removed, one segment between placeholders at a time, so no match spans a placeholder. In each segment:
      - the mask is the union of every allowed occurrence found on the original segment. Each period token is tried with a sticky pattern at every index, and every occurrence of every allowed label is found with `indexOf`. The result does not depend on the order in which they are tried. The allowed spans are:
        - the period tokens `[0-9]{4}年度`, `[0-9]{4}年`, `[0-9]{1,2}月份`, `[0-9]{1,2}月`, `Q[1-4]`, `H[12]` and `第[1-4]季度`;
        - every allowed table label of `tables` (each table's `label_header`, its `columns` and its row labels);
      - any digit left unmasked is a bare figure.
      - A label is masked only where it occurs verbatim. A token or label that leaves a digit next to it unmasked does not hide that digit: `12026年` leaves `1` bare, and `Q34` leaves `4` bare.
    - **The bare figure.**
      - The run is the maximal run of digits, `.`, `．`, `,` and `，` on the original segment that contains the first unmasked digit, with leading and trailing points and commas trimmed (so `完成率，93%` gives `93%` and its suggestion, not `，93`). It is extended one character to the left when a sign of step 3's sign set stands there.
      - For suggestions, the segment from the run's start is taken with task 2.3's thousands separators removed. An id is suggested when its `display` is a prefix there and the match ends at a boundary, under task 2.3's after-match rules:
        - for a non-empty unit, no optional whitespace run followed by a magnitude character;
        - for an empty unit, step 3's after-expansion rules for an empty unit, plus a magnitude character after an optional whitespace run (so `1'260` suggests no unitless `1`).
      - The message echoes the longest suggested `display`. With none, it echoes the run.
    - **Echoes.** Every echoed string (a run, a display, an expanded text) is cut to `ECHO_LIMIT` code points plus `…`, then escaped.
      - `ECHO_LIMIT = 40` and `echoLine(text, limit)` move into `bin/escape-line.mjs`, from `script-schema.mjs`'s private `echo`, so there is one implementation.
      - `script-schema.mjs` sets `LIMITS.echo` to `ECHO_LIMIT` and calls `echoLine`, and its messages are unchanged.
      - The bundle-boundary specifiers of task 2.3 are unchanged.
    - **Length.** Code points of the expanded text, as `LIMITS` counts.

  - Required tests (in `remotion-template/tests/report-data.test.mjs`; red first against `e03b5b5`, then green). Every problem assertion is exact:
    - **Spec scenarios without a schema.**
      - Bare figure in narration: `回款率达到93%` gives `has the bare figure 93%; use {collection}`;
      - Period on the cover: `2026年第三季度` passes, unchanged;
      - Bare figure in a label: `去年同期1068万` gives `has the bare figure 1068; add it to data and use its placeholder`;
      - Expanded block too long: `{sales}，同比增长{sales_growth}`, with `sales` displaying `12345.67万元` and `sales_growth` `18%`, gives the limit message above with limit 16;
      - Raw block over 16 that expands within 16: `销售额{sales_total_q3}` (19 code points raw), with the item displaying `1260万元`, passes with limit 16 and expands to `销售额1260万元` (9 code points).
    - **Expansion.** Two placeholders and literal text expand in place, and `2026年Q3，{sales}` expands. An expansion's digits are never checked.
    - **Touching.** Each of these gives the touching message:
      - `{a}{b}` (`1`, `260`);
      - `{a}.{b}`;
      - `{c}亿元` (`3万`);
      - `{a}万元` with a unitless `a`;
      - `{a}%` with a unitless `a`;
      - `-{x}`;
      - `产品A1{x}`;
      - `2026年Q3{sales}`;
      - `{a} {b}` and `{a}'{b}` (`1`, `260`);
      - `{a}，{b}` (`1`, `260`, which reads as `1，260`);
      - `1,{x}` with `x` displaying `260`.

      These pass:
      - `{east}，{south}` (`630万元`, `250万元`);
      - `{sales}元`;
      - `2026年Q3，{sales}` (`1260万元`);
      - `销售额——{sales}`;
      - `{a}，{b}` with `a` `1260万元` and `b` `18%`.

    - **Braces.** `{Sales}`, `{sales`, `sales}`, `{{sales}}` and `{}` are refused with the brace message. `{foo}` gives the unknown-id message. `{foo}，{Sales` gives the brace message, because check order beats text order.
    - **Period tokens.** Each of the seven passes alone, and `11月份销售` passes. These give bare figures, with no suggestion: `12026年` (`12026`), `Q34` (`34`), `H3` (`3`), `第5季度` (`5`), `123月` (`123`), `q3` (`3`) and `共1260,其中` (`1260`). With `rate` displaying `93%`, `完成率，93%` and `完成率.93%` give `has the bare figure 93%; use {rate}`.
    - **Labels.** These pass verbatim, from an inline table:
      - a row label `产品A1`;
      - a column `B2销量`;
      - a `label_header` `2号店`.

      None of these is covered by a period token. `产品A12` gives the bare figure `12`. Labels `A1B` and `B2C` both pass in `A1B2C`, because the mask is a union. A row label `2023` does not allow `2023`, nor does a label `(5)` allow `(5)`. The committed `q3-销售.json` labels hold no digit.

    - **Bare figures.**
      - Full-width `１２６０万元`, superscript `¹²⁶⁰`, `⑫` and `Ⅻ` are bare, and `二〇二六年` passes;
      - `-5%` suggests an item displaying `-5%`;
      - two items with the same display give `use {a} or {b}`;
      - `1,260万元`, with `sales` displaying `1260万元`, gives `has the bare figure 1260万元; use {sales}`;
      - an item `80` with no unit is not suggested for `800万`, which gives the bare figure `800`;
      - a 60-digit run echoes 40 digits and `…`;
      - only the first bare figure is reported.
    - **Order.** `93%…{` gives the brace message. A string with a bare figure and an over-limit expansion gives the bare figure, and without the bare figure it gives the limit. `去年1068，{a}{b}` (`1`, `260`) gives the touching message, because check order beats text order.
    - **Echo move.** Every existing test of `script-schema.mjs` messages passes unchanged.
    - **Unchanged.** Every existing `report-data.test.mjs` test passes unchanged.

  - Verification:
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root;
    - `./tests/test-project-structure.sh`.

Suggested fixture level: expanded - it adds a CLI subcommand, a table file format and a CI dependency, and the module that decides every figure.
Minimal mergeable slice: task 2.1. The CSV path, the parser and the table format merge with no caller beyond `kit data`.

## 3. Preset plumbing (OCU `remotion-template`)

- [x] 3.1 Per-preset gate (design Decision 8), with no report kind and no report theme yet:
  - approvals accept `report:<kind>` and `report:theme` ids;
  - the gallery renders each preset's candidates in that preset's theme candidates, and its export records one theme pick per preset;
  - `Root.tsx` and `check-rules.mjs` select the theme by `script.preset`;
  - `registry-approvals`, `theme`, `scenes` and `gallery` tests become per preset.

  Verify that the per-preset tests pass with today's approvals unchanged, plus `gallery-approvals.test.mjs` cases for a second preset's theme pick.

  **Task 3.1 required evidence** (issue #962; authoritative where it is more specific than the bullets above):
  - Triage: feature (the approval gate becomes per preset). Fixture level expanded, as the group declares: it changes the approval gate every kit component passes, a file format and a CLI.
  - Governing invariant: one preset table is the single source of each preset's approval id form, theme id, required kinds and theme candidates. For each preset, its kinds and its theme pick come only from that preset's approval entries. An entry of one preset never changes another preset's view.
  - Decision (not settled by the design): one gallery page reviews one preset. Its export gains an optional `preset` field.
    - A missing field means `explainer`. An explicit `"explainer"` is refused, so each meaning has one encoding.
    - `version` stays 1, so every committed export and its `export_sha256` stay valid unchanged.
    - The export's `theme` is that preset's pick.
  - Risk packs:
    - Legacy compatibility — selected:
      - `gallery/approvals.json` and every committed export are byte-unchanged;
      - every explainer surface is unchanged: the schema kinds, the registry, the committed JSON Schema, `script.json`, the skill kind table, `themes`, `KIT_THEME` and the explainer gallery output;
      - every existing test passes. A test changes only where it is re-expressed per preset (listed below), and its explainer row keeps each existing assertion.
    - Schema / file format — selected: the approval id grammar and the export's optional `preset`.
    - Public CLI — selected: `bin/gallery.mjs` gains `--preset`.
    - Failure handling — selected: malformed and cross-preset entries are refused at load, in the module's existing message form.
    - Not selected:
      - report kinds, report themes and the report catalog content (task 4.2);
      - `preset` in the script schema (task 3.2). Until then no script can carry `preset`, so every script resolves to `explainer`;
      - `kit new --preset` (task 4.2);
      - a per-preset gallery bundle (task 4.2): `entry.tsx` `checkComponents` and `resolveSample`, `components.tsx` and the `registry.ts` id map keep assuming the explainer catalog. A report page cannot render before task 4.2 anyway, because its catalog is empty and `gallery --preset report` is refused;
      - `scenes.test.mjs` and `gallery.test.mjs` per-preset rows. They become per preset in task 4.2, when a report catalog exists; until then their only preset is the explainer, whose assertions are unchanged.
  - Consumers (named; each keeps working):
    - `KIT_THEME`: `check-rules.mjs`, `Root.tsx`, `Explainer.tsx` and `KitFrame.tsx`.
    - `THEME_NAMES`: `gallery.mjs` `itemsOf` and `probeItems`, `entry.tsx` `resolveSample`, `gallery-page.mjs` (`gallery.themes`) and `registry-approvals.test.mjs`.
    - `candidates`: `scenes.test.mjs`, `gallery.test.mjs`, `gallery-approvals.test.mjs`, `registry-approvals.test.mjs`, `tests/fixtures/check/fixture.mjs`, `tests/render/scenes.test.mjs` and `unframed-entry.tsx`.
    - `tests/render/fixtures/explainer/entry.tsx`, which today passes `theme` to `ExplainerComposition` and `ExplainerBody`.
    - `tests/render/fixtures/gallery/ok/catalog.ts`, which is copied over `catalog.ts`.
    - The contact sheet and `render-video.mjs`, which select `Explainer` with `{script, timeline}` and so follow the script unchanged.
  - Shape (OCU repository, `remotion-template/`):
    - **Preset table.** `src/kit/presets.ts`, importable from `bin/` as `theme.ts` is, holds exactly:
      - `explainer`: approval ids are bare kinds, theme id `theme`, required kinds `hook`, `summary`, `end-card`, theme candidates `["light"]`;
      - `report`: approval ids `report:<kind>`, theme id `report:theme`, required kinds `cover`, `summary`, `end-card`, theme candidates `[]`.
    - **Names kept.**
      - `candidates` keeps its name and value (the explainer catalog). `catalog.ts` adds `catalogs = {explainer: candidates, report: []}`.
      - `THEME_NAMES` stays the keys of `themes`.
      - `isCandidateId` keeps the kind grammar `^[a-z0-9]+(-[a-z0-9]+)*$`.
      - `gallery-approvals.mjs` validates theme picks against the table's per-preset candidates instead of `THEME_NAMES`.
    - **Ids.** An approval id is one of:
      - a theme id of the table;
      - a bare kind, for the explainer;
      - `<preset>:<kind>`, for a non-explainer preset of the table.

      Any other id is refused in the module's existing form, `gallery/approvals.json: entries[<n>].id is invalid`, as today's `Quiz` case. A theme entry's decision must be one of its preset's theme candidates, so `report:theme` is refused while the report candidates are empty.

    - **Exports.**
      - An export's `preset`, when present, must be a non-explainer preset of the table. Two refusals:
        - `<export path>: preset explainer is implied; omit it`;
        - `<export path>: unknown preset <x>`.
      - Each of its `decisions[].id` must be of its preset: bare for the explainer, `report:<kind>` for report. A mismatch is refused: `<export path>: decisions[<n>].id <id> is not of preset <preset>`.
      - An approvals entry's preset (from its id) must equal its linked export's preset. A mismatch is refused: `gallery/approvals.json: entries[<n>]: preset <a> does not match its export's preset <b>`.
      - A report page exports `report:<kind>` ids, while catalog ids stay bare kinds.
    - **`loadApprovals(root, presets = PRESETS)`.**
      - It returns `{presets: {<preset>: {decisions, theme}}, decisions, theme}`.
      - `decisions` and `theme` stay the explainer view.
      - A preset's `decisions` map is keyed by bare kind.
      - A later entry replaces an earlier one per id, as today.
    - **Theme selection.**
      - `themeFor(preset)` lives in `theme.ts`. It returns the theme picked for that preset, which is `KIT_THEME` for the explainer. A preset with no pick throws `no approved theme for preset <preset>`.
      - `ExplainerComposition` resolves the theme with `themeFor(script.preset ?? "explainer")` inside its component and its `calculateMetadata`, so `src/kit/Root.tsx` and the explainer render fixture's `entry.tsx` stop passing `theme` to it. `ExplainerBody` keeps its `theme` prop.
      - In `runChecks`, an injected `theme` option still overrides. Otherwise the theme is resolved after stage 1 parses the script, as `theme ?? themeFor(script.preset ?? "explainer")`.
      - `themes` and `KIT_THEME` keep their exports and values.
    - **Gallery CLI.**
      - The usage line becomes `node bin/gallery.mjs --out <dir> [--preset <name>]`, and the two options are accepted in either order.
      - These are usage errors: exit 2, printing the new `kit gallery: usage: node bin/gallery.mjs --out <dir> [--preset <name>]`:
        - a missing `--out`;
        - a repeated option;
        - `--preset=x` or `--out=x`;
        - an extra argument.
      - An unknown preset exits 2: `kit gallery: unknown preset <x>`.
      - `--preset report` exits 1 with `kit gallery: preset report has no candidates`, and creates neither `--out` nor any sibling.
      - The gallery writes `preset` into `gallery.json` and the page. The page's export carries `preset` only for a non-explainer preset.
    - **Gate tests per preset.** `registry-approvals.test.mjs` and the first `theme.test.mjs` test loop over the preset table.
      - The explainer row keeps every existing assertion.
      - The report row asserts:
        - no approved kind and no `report:` id in `approvals.json`;
        - no report theme;
        - no report kind in the schema, the registry or the JSON Schema;
        - `themeFor("report")` throws.
      - The global assertion `Object.keys(themes)` equals `["light"]` becomes: the kit's theme keys equal the union, over presets, of each preset's pick, or its candidates while it has no pick. Today that is `["light"]`, so task 4.2 can add report candidates without touching the explainer row.
      - A test asserts that each preset's theme candidates are keys of `themes`.

  - Required tests (red first against `935b721`, then green):
    - **Loading** (`gallery-approvals.test.mjs`). The fixture is a temporary approvals file and exports, with an injected table whose `report` candidates are `["light"]`. It holds an explainer `summary` approve, an explainer `theme` `light`, a `report:cover` approve and a `report:theme` `light`.
      - Expected: `presets.report = {decisions: {cover: approve}, theme: light}`, and `presets.report.decisions` has no `summary`.
      - The explainer view (`presets.explainer`, `decisions`, `theme`) equals what it is without the report entries.
      - A later `report:cover` `redo` replaces the approve.
    - **Refusals at load,** each with its exact text and nothing loaded:
      - unknown ids: `other:cover`, `report:`, `Report:cover`;
      - `report:theme` under the production table;
      - an export with `preset: "explainer"`;
      - an export with an unknown preset;
      - a report export holding a bare id;
      - an explainer export holding `report:cover`;
      - a bare `theme` entry linking a report export.
    - **Today's file.** The committed `approvals.json` loads to the same explainer `decisions` and `theme` as at `935b721`.
    - **Theme selection.**
      - `themeFor("explainer") === KIT_THEME`;
      - `themeFor("report")` throws its text;
      - `runChecks` with no `theme` option on a script without `preset` uses the light theme;
      - an injected `theme` still wins, which keeps `check-rules.test.mjs`'s existing case.
    - **Gallery CLI** (`gallery.test.mjs`).
      - The new usage line.
      - Each usage error, and the unknown preset, with exit codes and texts.
      - `--preset report` refused, with no directory created.
      - A stub-catalog page test shows a report page exporting `report:<kind>` ids and `preset: "report"`, and an explainer page exporting neither.
    - **Gallery output** (`tests/render/gallery.test.mjs`, in the image). `data.preset` is `"explainer"`, and every existing field assertion is unchanged.
    - **Gate tests.** The per-preset rows pass with today's approvals, and their explainer assertions are the existing ones.
  - Verification:
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root;
    - `./tests/test-project-structure.sh`;
    - the render tests, in the workspace image built from the PR's commit, each run with the invocation its file header gives:
      - most share `node --test --test-concurrency=1` from a project root;
      - `render.test.mjs` and `music.test.mjs` need their own container flags, and `music.test.mjs` also needs its library bind.

      The PR records the image digest, each file's pass count at `935b721` as the baseline, and each file's count after.

    - What the render tests prove:
      - With one theme they are regression evidence only. They cannot tell a picked theme from a default.
      - Because the explainer fixture's `entry.tsx` stops passing `theme`, its accent check exercises `themeFor`.
      - `check.test.mjs` and `render.test.mjs` prove that the real `Root.tsx` path still renders and probes in light.

- [x] 3.2 Schema union:
  - the explainer object unchanged;
  - a report object (design Decision 1) with `data`, the skeleton, the content shapes of "Report scene contents" for every candidate kind, the placeholder rules through the data module, and no `custom`;
  - the schema is built from a kind set: production passes the approved report kinds, which are none yet, and tests pass the full candidate set;
  - `validateScript(text, tables)`;
  - the JSON Schema regenerated per preset.

  Verify with schema tests for every scenario of "A preset key selects the report script", "The report skeleton" and "Report scene contents", and for "Period on the cover" and "Bare figure in a label", using the candidate kind set. Also verify the explainer non-regression test: the fixtures' validation, `timeline.json`, voice stems and probe output equal `e3be359`.

  **Task 3.2 required evidence** (issue #963; authoritative where it is more specific than the bullets above):
  - Triage: feature (the script schema gains the report branch, behind a kind set that is empty in production). Fixture level expanded, as the group declares. Red first against OCU `f485e29`, then green.
  - Governing invariant: a script without `preset` is validated by exactly today's explainer schema. Its result, its error texts, its stems, its timeline and its probe inputs equal those at `e3be359`. A report script validates only against the approved report kind set. When it validates, every data item resolves, every figure field names a resolved item, every table reference resolves, and every report string expands under task 2.4's rules within its limit.
  - Declared divergences from the design, the spec and the issue:
    - **Dispatch, not a zod union.** Design Decision 1 says "a union of two strict objects". `validateScript` instead selects the object by the root's own `preset` key before zod runs, which behaves as that union. Under a zod `z.union` at the root, abort-type errors (a wrong type or a missing key at the root of a branch) merge into one `invalid_union` issue. The explainer's messages would then change, and `describe()` would throw on that issue, because a plain union's issue has no `options`.
    - **`preset: "explainer"` is refused**, as any value other than `report` is (spec: "Any other value SHALL fail"). So each meaning has one encoding, as in task 3.1's export rule. A script carrying a `preset` key that is not `report` therefore gets the new `preset` message instead of e3be359's `script: preset is not allowed (limit unknown key)`. The non-regression scope is scripts without `preset`.
    - **Report limits live in `LIMITS.report`, not `LIMITS.content`.** Design Decision 7 says `LIMITS.content`, under report-only kinds. But `registry-approvals.test.mjs:177` reads `Object.keys(LIMITS.content)` as the explainer schema's kinds, and `:233`/`:249` require the report-only kinds to be absent from it. Also, the report `key-number`, `chart`, `summary` and `end-card` differ from the explainer's in fields or in the text rule. `LIMITS.content` is unchanged.
    - **The production kind set is a committed constant.** `REPORT_KINDS` is bound to approvals by a gate test, as `BODY_KINDS` and `theme.ts`'s `PICKS` are. Reading `loadApprovals` at run time is impossible: `validateScript` runs inside the Remotion bundle (`Explainer.tsx:98`), `gallery-approvals.mjs` imports `node:fs`, and `kit.mjs:27` does not copy `gallery/` into a project.
    - **The report JSON Schema is its own file, `report.schema.json`.** It is committed only once the production kind set can validate a report, so not in this task. The spec's "the JSON Schema's report branch" means this file. `script.schema.json` stays the explainer's, byte-identical to `e3be359`, and keeps the 3.1 assertion that it holds no `"preset"`.
    - **Raw report strings have no `.max`.** Only the expanded text is measured. So an over-long report string without a placeholder gets task 2.4's limit message (`expands to "…", 17 characters; the limit is 16`), not the explainer's `is too long (limit 16 characters)`.
    - **Control, format, private-use, surrogate and default-ignorable characters are refused** (`\p{Cc}`, `\p{Cf}`, `\p{Co}`, `\p{Cs}`, `\p{Default_Ignorable_Code_Point}`) in every report string and in an item's `unit`. Without that, `{a}`, U+200B, `{b}` with `1` and `260` shows `1260`, and `{c}`, U+2060, `亿元` shows `3万亿元`. The default-ignorable class adds the invisible characters outside `\p{Cf}`: U+034F, the variation selectors, and the Hangul fillers U+115F, U+1160 and U+3164. The cost: an emoji written with VS16 (U+FE0F, such as `❤️`) is refused in report text; the bare emoji (`❤`) passes. The explainer's `NO_CONTROL` (`\p{Cc}`) is unchanged. `quote` keeps `NO_CONTROL`, because task 2.3 deletes invisible characters from a quote by design; this task widens that deletion to `\p{Cf}` and `\p{Default_Ignorable_Code_Point}`. Unassigned code points (`\p{Cn}`) are allowed, so an emoji newer than V8's Unicode tables still passes.
    - **Three declared changes to `report-data.mjs`** (task 2.3 and 2.4 text amended in the same docs change):
      - the quote's first step deletes `[\p{Cf}\p{Default_Ignorable_Code_Point}]`, not only `\p{Cf}`. So `1`, U+034F, `260万元` matches `1260` and never its tail `260`;
      - `UNIT` also excludes `\p{Cc}`, `\p{Cf}`, `\p{Co}`, `\p{Cs}` and `\p{Default_Ignorable_Code_Point}`, and its message names them;
      - in task 2.4's step 3, "the text must not end with a sign" becomes "a sign followed by an optional whitespace run". So `同比 - {x}` and `负 {x}` touch.
    - **`report-data.mjs` gains `resolveSeries`, `resolveTable` and `resolveProgress`.** Design Decision 2 says the data module "reads cells". Task 2.3's invariant says every report figure's number text comes from that module and nowhere else. A table series shows cell texts, and `target-progress` shows a computed percent, so both are resolved there. The series and table lookups reuse `cellText`'s messages.
    - **Not on screen, so not report strings.** The top-level `title` and chapter `name` are neither rendered nor spoken (`explainer-scenes.mjs` passes only scenes). They keep the explainer's `chars(…)` rule in a report and are not expanded.
    - **Three PRs instead of the issue's "One OCU PR" and "atomic" slice** (see Delivery). The issue made the slice atomic because the union, its JSON Schema and the non-regression test had to change together, or the committed-schema test would fail. That reason is gone: `script.schema.json` stays unchanged, and `report.schema.json` is not committed in this task, so each PR keeps every schema test green on its own.
    - **Location labels stay as they are.** The hook slot is labelled `hook` in a report, as its JSON key is, although it holds a `cover`.
  - Risk packs:
    - Legacy compatibility — selected:
      - `scriptSchema` stays the explainer object, the same exported value. `validateScript(text)` calls `scriptSchema.safeParse`, so `script-schema.test.mjs:569`'s mock still works.
      - `scriptJsonSchema()` takes no argument and returns today's value (`gallery.test.mjs:189`).
      - `LIMITS.content`, `BODY_KINDS`, `contentSchema`, `playbackWhere` on explainer scripts, and every explainer message are unchanged.
      - The committed golden of the non-regression test is generated at `e3be359`.
      - Every existing test passes unchanged, except the declared updates below.
    - Schema / file format — selected: `script.json` gains the report branch. The error form gains data-stage errors, which have no `(limit …)` suffix.
    - Input validation — selected:
      - zod runs first, and `resolveData`, `resolveSeries`, `resolveTable`, `resolveProgress` and `expandText` see only shape-valid input. With `DATA_LIMIT` and `OF_LIMIT` in the schema, none of them throws. A `ref` has no length cap, so a long table, row or column name is echoed in full (escaped), bounded only by the 1 MiB script limit.
      - Every lookup is `Object.hasOwn` on null-prototype or own objects.
      - Every echoed id, label and unit is escaped, as tasks 2.3 and 2.4 do.
    - Failure handling — selected: the `themeFor` refusal becomes a check reason in stage 1.
    - Not selected:
      - reading `data/*.json`, passing tables from the CLI and the renderer, the playback expansion and the hash: task 3.3. Every caller keeps calling `validateScript(text)`, so a report under the production set still cannot validate. The `reportKinds` option is the seam through which task 3.3's tests pass the candidate set to `runChecks` and the CLI;
      - `kit new --preset report`, the report example, report `contentSchema` for the gallery, registration and `report.schema.json`'s first commit (and whether `new` copies it into explainer projects): task 4.2.
      - display props, count-up and axes: task 4.1. Point rendering and the highlight: task 4.4.
      - scene timing (`MIN_SCENE_FRAMES`, `ENTRANCE_FRAMES`) for report kinds: the batch that registers each kind.
      - honesty rules that judge resolved values: task 5.1. These are share parts over the whole, series mixing units and `target-progress` units. A zero `target` is not a 5.1 rule: `resolveProgress` refuses it here. Task 5.3's figures file lists each `target-progress` percent with its actual and target, as it lists derived items. A table series over a unitless column shows its points as number text only, so its title names the unit (task 4.4). A `table` scene shows its column headers verbatim, which is where a table carries its unit (`销售额(万元)`; task 4.5).
      - `Explainer.tsx`. Its `calculateMetadata` calls `themeFor` after `validateScript`. With `REPORT_KINDS` empty, no report reaches it, and the new gate test makes "report kinds approved" imply "report theme picked". So the raw throw stays unreachable, and the issue's PR boundary (`bin/`, the JSON Schema, `tests/`) holds.
  - Shape (OCU repository, `remotion-template/`):
    - **Imports of `bin/script-schema.mjs`**, in this order:
      - `zod`;
      - `./escape-line.mjs`;
      - `./report-data.mjs`, for `DATA_LIMIT`, `ITEM_ID`, `OF_LIMIT`, `OPS`, `UNIT`, `VALUE_TEXT`, `expandText` and `resolveData`, plus `resolveProgress`, `resolveSeries` and `resolveTable` from PR C on. The specifier list is the same in both PRs.

      `report-data.mjs` still imports only `./escape-line.mjs`, and `escape-line.mjs` imports nothing, so there is no cycle.

    - **Kind sets.**
      - `REPORT_CANDIDATES` lists the report candidates in this order:
        - the hook kind `cover`;
        - the new body kinds `kpi-grid`, `target-progress`, `share`, `trend`, `ranking`, `table`;
        - the reused body kinds `key-number`, `chart`, `comparison`, `concept-card`, `process-steps`, `timeline`, `image-callouts`;
        - the slot kinds `summary`, `end-card`.
      - The slot kinds are `cover` (hook), `summary` and `end-card`. They equal `PRESETS.report.requiredKinds` as a set. A test binds the two, so `script-schema.mjs` does not import `presets.ts`.
      - `REPORT_KINDS = []` is the production kind set: the approved report kinds, in candidate order.
      - A kind set is an array of candidate kinds. An unknown kind throws `RangeError("unknown report kind \"pie\"")`. A repeated kind throws `RangeError("report kind \"cover\" is listed twice")`. The set is used in candidate order, whatever the caller's order.
      - A set is usable when it holds `cover`, `summary`, `end-card` and at least one body kind.
    - **`reportSchema(kinds)`.**
      - It returns the report's strict zod object for a usable set, or `null` for an unusable one.
      - It is memoized per set, keyed by the set's kinds in candidate order joined by spaces.
      - `reportJsonSchema(kinds = REPORT_KINDS)` returns `z.toJSONSchema(reportSchema(kinds))`, or `null`.
    - **`validateScript(text, tables = {}, {reportKinds = REPORT_KINDS} = {})`.**
      - `text` is checked as today. Then `tables` must be a non-null, non-array object, or it throws `TypeError("validateScript expects a table map")`. Then the kind set is checked (the `RangeError`s above).
      - The size, empty, JSON and object checks are unchanged.
      - Then the dispatch, on `Object.hasOwn(root, "preset")`:
        - **Absent:** today's path exactly: `scriptSchema.safeParse`, `customErrors`, the end-card and voice normalization. `tables` and `reportKinds` are checked but not used. The result is `{ok: true, script}` or `{ok: false, errors}`, as today.
        - **Present but not `"report"`** (including `"explainer"`, `5` and `null`): exactly one error, `{chapter: null, scene: null, field: "preset", limit: "report", message: "script: preset has an invalid value (limit report)"}`.
        - **`"report"` with an unusable set**, which is production today: exactly one error. Its `field` is `preset`, its `limit` is `approved report:cover, report:summary, report:end-card and one report body kind`, and its message is `script: preset report is not approved yet (limit approved report:cover, report:summary, report:end-card and one report body kind)`.
        - **`"report"` with a usable set:** the stages below.
      - A caller that passes no tables gets `{}`. A report is then checked against an empty table map, so a `from` item fails with `(imported: none)`, as does every table reference.
      - A report's success result is `{ok: true, script, items}`:
        - `script` is the parsed script with its placeholders unexpanded, the end card's narration `[]` when absent, and `voice` normalized as today;
        - `items` is `resolveData`'s null-prototype `items`, which task 3.3 builds on. `resolveSeries`'s points feed task 4.4, `resolveProgress`'s display task 4.3, `resolveTable`'s cells task 4.5, and all three task 5.3's figures file.
    - **Report stages.** Each stage runs only when every earlier stage gave no error, and a failing stage returns all of its errors.
      1. **Shape.** `reportSchema(kinds).safeParse(root)`. This stage's errors come in this order:
         - the zod issues, mapped as today, minus every issue whose path lies inside a chapter scene whose raw `kind` is `"custom"`;
         - then the source errors, in `data` order;
         - then the custom-scene errors, in playback order.

         A `RangeError` during this stage gives the size error, as today.

      2. **Data.** `resolveData(script.data, tables)`. Each `{index, id, message}` becomes `{chapter: null, scene: null, field: "data[<index>]", limit: null, message: "script: <message>"}`, for example `script: data item sales: 1260亿元 does not occur in its quote`.
      3. **References and text.** One walk in the order below. Each field gives at most one error, and the walk collects every error. Each error is `{chapter, scene, field, limit: null, message: "<where>: <field> <problem>"}`, where `chapter`, `scene`, `where` and `field` come from `locate(root, path)`, exactly as for zod issues.

    - **The error form.**
      - Shape errors keep `<where>: <field> <problem> (limit <limit>)`.
      - Errors from stages 2 and 3 carry `limit: null` and no `(limit …)` suffix. Each of their problems states its own rule, and task 2.4's limit message already names the limit.
      - Through `validateScript`, the zod shape makes three module messages unreachable: `resolveData`'s `DATA_LIMIT` and `OF_LIMIT` messages, and its unit message.
    - **`sceneWhere`.** Its known kinds are `[...REPORT_CANDIDATES body kinds, "custom"]` when `root.preset === "report"`, and `CHAPTER_KINDS` otherwise. So `playbackWhere` names report kinds in a validated report, and explainer labels are unchanged.
    - **Plain unions in `issueErrors`.**
      - An `invalid_union` issue without `options` (the series field is the only one) whose path `isMissing` gives `is missing (limit required)`, before any other mapping. zod reports a missing union field as such an issue, with both branches failing on `undefined`.
      - Otherwise it is mapped by the raw value at its path:
        - an array takes the first branch's issues;
        - a plain object takes the second branch's;
        - each is re-mapped with the union's path prefixed.
      - Any other value gives one error: `has the wrong type (limit a list of item ids or {table, column, rows})`.
      - Explainer schemas hold no plain union, so explainer output is unchanged.
    - **Report top level** (strict, in this key order):
      - `version` (`1`);
      - `preset` (`z.literal("report")`);
      - `title` (explainer `chars(24)`);
      - `music` (as the explainer's);
      - `data` (1–200 items, limit `1–200 items`);
      - `hook` (a `cover` scene);
      - `chapters` (2–5, limit `2–5 chapters`; each `{name: chars(6), scenes: 1–4}`);
      - `summary`;
      - `endCard` (narration optional, 0–4 sentences);
      - `voice` (as the explainer's).

      Every scene has `kind`, `narration` (1–4 sentences of 1–4 blocks; the end card 0–4), an optional `image` (required for `image-callouts`) and `content`. The chapter scene union is a `z.discriminatedUnion("kind", …)` over the set's body kinds, so an unknown kind lists them.

    - **Text builders.**
      - `reportText(max)` is `z.string().min(1, "non-empty").regex(/^[^\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Default_Ignorable_Code_Point}]*$/u, "no control, format or default-ignorable characters").describe("At most <max> characters after every {<id>} expands; a figure only as a placeholder.")`. It has no `.max`.
      - The explainer's `CONTENT` entries for `comparison`, `concept-card`, `process-steps`, `timeline`, `image-callouts`, `summary` and `end-card` are built by one factory taking a text builder. The explainer passes `chars`, the report passes `reportText`, so these shapes have one definition. The factory lands in PR B, where the report uses it for `summary` and `end-card`; PR C adds the five reused text kinds to the report's use of it. `script.schema.json` and `contentSchema` stay byte- and value-identical, as the existing tests and the golden prove.
      - `id` is `z.string().regex(ITEM_ID, "a-z first, then a-z, 0-9 or _, at most 32 characters")`.
      - `ref` (a table, row or column name) is `z.string().min(1, "non-empty")`, with no length cap and no character check, so every label `kit data` imported stays referencable. Resolution decides whether it names a real table, row or column.
    - **Data item** (strict, in this key order):
      - `id`;
      - `label` (`reportText(12)`);
      - `unit` (`z.string().regex(UNIT, "no number, control, format or default-ignorable character, and no leading space, point or sign")`);
      - optional `value` (`z.string().regex(VALUE_TEXT, "a decimal string: an optional -, digits, and an optional . and digits")`);
      - optional `quote` (`chars(200)`: non-empty, 200 characters, `NO_CONTROL`);
      - optional `from` (strict `{table: ref, row: ref, column: ref}`);
      - optional `derive` (strict `{op: z.enum(OPS), of: z.array(id).max(50, "at most 50 items")}`).
    - **Source errors** (stage 1, full form, for each item that is an object). The sources are `value` and `quote` together, `from` and `derive`. The first counts as present when either of its keys is present, so `value` plus `from` is "more than one", and only the count message is given.
      - None present: `script: data[2] has no source (limit exactly one of value with quote, from, derive)`.
      - More than one present: `script: data[2] has more than one source (limit exactly one of value with quote, from, derive)`.
      - `value` alone: `script: data[2].quote is missing (limit required with value)`.
      - `quote` alone: `script: data[2].value is missing (limit required with quote)`.
    - **Custom scenes** (stage 1). Each chapter scene whose raw `kind` is `"custom"` gives `chapter 1 业绩, scene 1 (custom): kind is not allowed in a report (limit no custom scene)`, and nothing else for that scene.
    - **`LIMITS.report`** is exactly the following, in PR B already, so its deep-equal test is final there:
      - `chapters: {min: 2, max: 5}`, `data: {min: 1, max: DATA_LIMIT}`, `label: 12`, `quote: 200`;
      - `content`:
        - `cover: {title: 16, subject: 12, period: 12}`;
        - `"kpi-grid": {items: {min: 2, max: 4}, label: 8}`;
        - `"target-progress": {label: 12}`;
        - `share: {parts: {min: 2, max: 5}, title: 12}`;
        - `trend: {points: {min: 2, max: 8}, title: 12}`;
        - `ranking: {points: {min: 3, max: 8}, title: 12}`;
        - `table: {columns: {min: 1, max: 3}, rows: {min: 1, max: 5}, title: 12}`;
        - `"key-number": {label: 12}`;
        - `chart: {points: {min: 2, max: 8}, title: 12}`;
        - `comparison`, `concept-card`, `process-steps`, `timeline`, `image-callouts`, `summary` and `end-card`: the same objects as their `LIMITS.content` entries (`===`).
    - **Report content** (strict, fields in this order; `figure` means `id`, and `series(limits)` is defined below):
      - `cover`: `title: reportText(16)`, `subject: reportText(12)`, `period: reportText(12)`;
      - `kpi-grid`: `items`, 2–4 (limit `2–4 items`) of strict `{figure, label: reportText(8), compare?: id}`;
      - `target-progress`: `actual: id`, `target: id`, `label: reportText(12)`;
      - `share`: `whole: id`, `parts` (2–5 ids, limit `2–5 parts`), `title: reportText(12)`;
      - `trend`: `type` (`bar` or `line`), `series` (2–8), `title: reportText(12)`;
      - `ranking`: `series` (3–8), `title: reportText(12)`;
      - `table`: `table: ref`, `columns` (1–3 refs, limit `1–3 columns`), `rows` (1–5 refs, limit `1–5 rows`), `title: reportText(12)`;
      - `key-number`: `figure`, `label: reportText(12)`. It has no `value` and no `unit`, so the explainer's fields are unknown keys. The unit comes from the item, as task 4.1's display props expect;
      - `chart`: `type` (`bar` or `line`), `title: reportText(12)`, `points` (2–8). It has no `unit`; each point's unit comes from its item or cell, as task 4.4 expects;
      - `comparison`, `concept-card`, `process-steps`, `timeline`, `image-callouts`, `summary`, `end-card`: the explainer fields and limits, every string built with `reportText`.

      `series(limits)` is a `z.union` of two branches:
      - a list of `id`, with the kind's limit (`2–8 points` or `3–8 points`);
      - a strict `{table: ref, column: ref, rows?: list of ref with the same limit}`.

    - **The stage-3 walk.** Optional fields that are absent are skipped. The order is:
      1. each `data[i].label`, in `data` order;
      2. the hook;
      3. each chapter's scenes, in order;
      4. the summary;
      5. the end card.

      In each scene, the narration blocks (sentence, then block) come first, then the content fields in the order above, arrays by index. A report string is checked with `expandText(text, items, tables, max)`, and a failure's problem is its `problem` verbatim. The reference fields are checked as follows:
      - **`figure`, `whole` and `compare`:** an id not in `items` gives `names unknown item foo`.
      - **`target-progress`'s `actual` and `target`:** `resolveProgress(actual, target, items)`, with the problem at `content` plus the returned path.
      - **`compare`:** an item whose source has no `op`, or an `op` other than `growth` and `pp-diff`, gives `names sales, which is not a growth or pp-diff item`.
      - **`share.parts`:** `resolveSeries(parts, items, tables, limits.parts)`, with the problem at `content.parts` plus the returned path. When that passes and `whole` is known, each part whose unit differs from the whole's, in order, gives `content.parts[1] names b in 家, not the whole's unit 万元`, with `""` shown as `no unit`.
      - **`trend.series`, `ranking.series` and `chart.points`:** `resolveSeries(value, items, tables, limits.points)`, with the problem at the field plus the returned path.
      - **`table`:** `resolveTable({table, columns, rows}, tables)`, with the problem at `content` plus the returned path.

      A scene's reference and text errors interleave in field order.

    - **Report strings, exactly.** These are under `expandText`, `reportText`'s character check and `.min(1)`, with no raw `.max`:
      - every narration block, limit 16, in the hook, the chapter scenes, the summary and the end card;
      - `data[].label` (12);
      - `cover.title` (16), `cover.subject` (12) and `cover.period` (12);
      - `kpi-grid.items[].label` (8);
      - `target-progress.label`, `share.title`, `trend.title`, `ranking.title`, `table.title`, `key-number.label` and `chart.title` (12);
      - `comparison.left.title` and `comparison.right.title` (8), and `comparison.left.points[]` and `comparison.right.points[]` (12);
      - `concept-card.kicker` (8), `title` (12), `points[]` (16) and `conclusion` (20);
      - `process-steps.steps[].label` (8) and `detail` (16);
      - `timeline.events[].year` (8), `label` (12) and `detail` (16). So a bare `1998` fails, and `1998年` passes;
      - `image-callouts.callouts[].label` (10);
      - `summary.points[]` (16);
      - `end-card.title` (16) and `subtitle` (24).

      These are not report strings:
      - `title` and chapter `name` (explainer rules);
      - `quote` (`NO_CONTROL`, 200, holding the user's digits by design);
      - `unit` (`UNIT`);
      - the `ref` fields, `kind`, `type`, `image`, `music` and `voice`.

      An item label shown as a series point is expanded at playback by task 3.3, like every report string.

    - **`bin/report-data.mjs` changes.**
      - `UNIT = /^(?![\s.．+\p{Pd}−±])[^\p{N}\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Default_Ignorable_Code_Point}]*$/u`. The unit message becomes `data item a: unit 5万元 holds a number, control, format or default-ignorable character, or starts with a space, a point or a sign`.
      - `TOUCH_BEFORE`'s sign alternative becomes the sign followed by `[\p{Zs}\t]*`. No other touching rule changes.
      - `cellText`'s table, row, column, empty and text checks move into private helpers. `cellText`, `resolveSeries` and `resolveTable` share them, and every message text of task 2.3 is unchanged.
      - **`resolveSeries(series, items, tables, {min, max})`.** It returns `{ok: true, points}` or `{ok: false, path, problem}`, where `path` is relative to the series and the first failing check wins.
        - **A list of ids.** For each index `i`:
          - an unknown id gives path `[i]` and `names unknown item foo`;
          - a later repeat gives path `[i]` and `repeats a`.

          Each point is `{label, text, unit, display, value, source: {item: <id>}}`, taken from the item. Its `label` is the raw item label.

        - **`{table, column, rows?}`.** The checks run in this order:
          1. the table, at path `["table"]`, with task 2.3's `table x is not imported (imported: …)`;
          2. the column, at path `["column"]`, with task 2.3's `回款 is not a column of monthly (columns: 销售额)`;
          3. the rows:
             - with `rows`, for each index `i`: the row at path `["rows", i]` (task 2.3's `10月 is not a row of monthly (rows: 7月, 8月, 9月)`), then a repeat (`repeats 7月`), then the cell (task 2.3's `q3-销售 row 华南, column 备注 is empty` or `… is text, not a number`);
             - without `rows`: the row count, at path `[]`, as `takes 9 rows from big; the limit is 2–8 points`, then each cell in table order, at path `[]`.

          Each point is `{label: <row label>, text, unit, display: text + unit, value, source: {table, row, column}}`.

          A point's display over `FIGURE_LIMIT` fails at the cell's path (`["rows", i]`, or `[]` without `rows`), right after that cell's own checks, as `q3-销售 row 华东, column 销售额 shows 1234567890123万元, 15 characters; the limit is 12, so ask the user for a larger unit`. The spec's "A displayed figure longer than 12 code points SHALL fail" holds for table cells as for items. (Amended after the PR 285 review.)

      - **`resolveProgress(actual, target, items)`** (PR C). It returns `{ok: true, text, display}` or `{ok: false, path, problem}`, with paths relative to the scene's `content`. The first failing check wins:
        1. `actual` not in `items`: path `["actual"]`, `names unknown item foo`;
        2. `target` not in `items`: path `["target"]`, `names unknown item foo`;
        3. a target whose exact value is zero: path `["target"]`, `target-progress divides by plan, which is 0`;
        4. a display over `FIGURE_LIMIT`: path `[]`, `shows 100000000000000%, 16 characters; the limit is 12, so ask the user for a larger unit`.

        The percent is `ratio`'s: actual × 100 ÷ target, in exact rational arithmetic on the two items' number texts, rounded half away from zero to 1 decimal with a `.0` dropped. `display` is `text` plus `%`. It shares `ratio`'s code path (`percentOf` and the percent rounding) through one private helper, so the two cannot drift. The units of `actual` and `target` are not compared here: that is task 5.1's rule.

      - **`resolveTable({table, columns, rows}, tables)`.**
        - The checks run in this order: the table (path `["table"]`), each column (`["columns", i]`: unknown, then repeat), and each row (`["rows", i]`: unknown, then repeat).
        - It returns `{ok: true, cells}`, where `cells[r][c]` is the table's cell, or `null`, in `rows` × `columns` order. A text cell or an empty cell is allowed.
        - After the row and column checks, each number cell, in `rows` × `columns` order, whose text plus unit is over `FIGURE_LIMIT` fails at `["rows", r]` with the series' figure-limit message. Text cells are not figures and have no such limit. (Amended after the PR 285 review.)
        - Or it returns `{ok: false, path, problem}`.

    - **`bin/check-rules.mjs`.**
      - **`themeRule(script, theme)`.** It returns `{reasons: [], theme}` when `theme` is given. Otherwise it returns `{reasons: [], theme: themeFor(script.preset ?? DEFAULT_PRESET)}`.
      - When `themeFor` throws, it returns `{reasons: ["script: preset has no approved theme for report (limit report:theme approval)"], theme: undefined}`. The text is built from the preset and `PRESETS[preset].themeId`.
      - The catch's comment names what it swallows: `themeFor`'s one throw, a preset without a pick.
      - Stage 1 calls it when `script !== null` and appends its reasons. The stage stops as today. `schemaRule` is unchanged.
    - **The JSON Schema files.**
      - `script.schema.json` is unchanged, pinned by `script-schema.test.mjs:475` and by the golden's `schemaSha256`.
      - `report.schema.json` exists exactly when `reportJsonSchema()` is not `null`, and then holds its JSON with two-space indent and a final newline. It does not exist in this task.
      - The report schema's root description says that `validateScript` enforces the rules JSON Schema cannot express:
        - exactly one source per item, and resolution;
        - figure fields and series naming data;
        - placeholders, with lengths measured after expansion;
        - no custom scene.

  - Required tests (red first against `f485e29`, then green). Every message assertion is exact; `业绩` is the first chapter's name in the fixtures:
    - **Fixtures** (`tests/report-schema.test.mjs`, new). `CANDIDATES` is `{reportKinds: REPORT_CANDIDATES}`, and `TABLES` is `{"q3-销售": <the committed q3-销售.json>, monthly}`, in that order. `monthly` is inline: `label_header` `月份`, column `销售额`, rows `7月`, `8月` and `9月` holding `400`, `420` and `440`, unit `""`. Two more inline tables are added only in the cases that name them: `big` (9 rows, `1月` to `9月`, one column `销售额`) and `pair` (2 rows, `华东` and `华南`, one column `销售额`).
      - `minimalReport()` has:
        - items `sales` (1260 万元, quote `三季度销售额1260万元`), `sales_ly` (1068 万元, quote `去年同期1068万元`) and `sales_growth` (`growth` of both, unit `%`);
        - a cover with title `三季度销售汇报`, subject `华东销售部` and period `2026年第三季度`;
        - chapters `业绩` and `增长`, each with one `key-number` (narration `销售额{sales}` and `同比增长{sales_growth}`);
        - a summary point `销售额{sales}`;
        - an end card titled `谢谢观看`.
      - `maximalReport()` holds one scene of each of the 13 body kinds across four chapters (4, 4, 4, 1), with every optional field present.
    - **A preset key selects the report script.**
      - Unknown preset: each of `"course"`, `"explainer"`, `5` and `null`, with `CANDIDATES` and without, gives exactly the `preset` error above.
      - The production set: `validateScript(text)` on `minimalReport()` gives exactly the not-approved error. So do the sets `["cover", "summary", "end-card"]` and `REPORT_CANDIDATES` without `summary`.
      - Arguments:
        - `tables` of `null`, `[]` or `"x"` throws the `TypeError`;
        - `reportKinds` `["pie"]` and `["cover", "cover"]` throw the two `RangeError`s;
        - `REPORT_CANDIDATES` reversed validates the same as in order.
      - Literal braces in an explainer and "Explainer script unchanged": see the non-regression test.
    - **The report skeleton.**
      - `minimalReport()` passes with `CANDIDATES`:
        - `result.script` deep-equals the raw script plus `endCard.narration: []` and the empty voice;
        - its narration still reads `销售额{sales}`;
        - `Object.keys(result.items)` is `["sales", "sales_ly", "sales_growth"]`, and `sales_growth` displays `18%`.
      - `maximalReport()` passes.
      - Too few sections: 1 chapter gives `script: chapters has too few entries (limit 2–5 chapters)`, and 6 give `script: chapters has too many entries (limit 2–5 chapters)`. 2 and 5 pass.
      - Scenes: 0 and 5 scenes in a chapter give `(limit 1–4 scenes)`. A 7-character name gives `name is too long (limit 6 characters)`.
      - Explainer-only kind in a report: a `question` scene gives `chapter 1 业绩, scene 1 (unknown kind): kind is not an allowed kind (limit kpi-grid | target-progress | share | trend | ranking | table | key-number | chart | comparison | concept-card | process-steps | timeline | image-callouts)`.
      - Custom scene in a report: `{kind: "custom", narration, component: "lens"}` gives exactly one error, `chapter 1 业绩, scene 1 (custom): kind is not allowed in a report (limit no custom scene)`. The bad `component` is not reported.
      - A hook of kind `hook`, with valid cover content, gives `hook: kind has an invalid value (limit cover)`.
      - Data list:
        - missing `data` gives `script: data is missing (limit required)`;
        - `[]` gives `script: data has too few entries (limit 1–200 items)`;
        - 201 items give `script: data has too many entries (limit 1–200 items)`.
      - `version: 2` gives `(limit 1)`, and an extra top-level key gives `(limit unknown key)`, as for the explainer.
      - `title` `2026年度汇报1068{x}` and chapter name `Q3{x}` pass: neither is a report string.
      - Every report error message matches `^(script|hook|summary|end-card|chapter [^,]+(, scene \d+ \([^)]+\))?): \S+ .+$`, and every error has the five keys.
    - **Data items.**
      - Shape, each giving exactly one error:
        - id `Sales`: `script: data[0].id does not match (limit a-z first, then a-z, 0-9 or _, at most 32 characters)`;
        - value `1,260`: the value limit;
        - units `5万元`, `万`, U+200B, `元`, and `万`, U+034F, `元`: `script: data[0].unit does not match (limit no number, control, format or default-ignorable character, and no leading space, point or sign)`;
        - a label holding U+200B: `script: data[0].label does not match (limit no control, format or default-ignorable characters)`;
        - a quote holding a line feed: `(limit no control characters)`; a 201-character quote: `(limit 200 characters)`;
        - `derive.op` `avg`: `script: data[2].derive.op has an invalid value (limit sum | diff | product | ratio | growth | pp-diff)`;
        - 51 entries in `of`: `script: data[2].derive.of has too many entries (limit at most 50 items)`;
        - `of: "a"`: `script: data[2].derive.of has the wrong type (limit array)`, with no throw;
        - an empty `from.row`: `script: data[0].from.row is empty (limit non-empty)`.
      - A quote holding U+200B between `1` and `260万元` passes for `1260`, as task 2.3 decides.
      - Refs stay referencable: an inline table whose row label is 60 Han characters and whose column header holds a tab, passed as given, lets a `from` item naming both resolve.
      - Sources: each of the four source messages, at `data[2]`, `data[2].quote` and `data[2].value`.
      - Resolution:
        - Quote does not contain the value and unit: `{chapter: null, scene: null, field: "data[0]", limit: null, message: "script: data item sales: 1260亿元 does not occur in its quote"}`;
        - a cycle gives `script: data: cycle a → b → a` at `data[0]`;
        - a `from` item with no tables passed gives `script: data item east: table q3-销售 is not imported (imported: none)`;
        - with the tables, it resolves.
      - Stage order:
        - a shape error and a quote mismatch give only the shape error;
        - a quote mismatch and a bare figure give only the data error;
        - a bare figure and an unknown figure id give both, in walk order.
    - **Narration and on-screen text** (schema level, `CANDIDATES`). Each error has `limit: null`:
      - Bare figure in narration: `回款率达到93%`, with `collection` displaying `93%`, gives `chapter 1 业绩, scene 1 (key-number): narration[0][0] has the bare figure 93%; use {collection}`.
      - Period on the cover: `period` `2026年第三季度` passes.
      - Bare figure in a label: a `kpi-grid` `items[0].label` of `去年同期1068万` gives `chapter 1 业绩, scene 1 (kpi-grid): content.items[0].label has the bare figure 1068; add it to data and use its placeholder`. Task 2.4's order puts the bare figure before the limit.
      - Expanded block too long: in a `minimalReport()` whose `data` is replaced by two value items, `sales` (`12345.67`, `万元`, quote `销售额12345.67万元`) and `sales_growth` (`18`, `%`, quote `同比增长18%`), a hook block `{sales}，同比增长{sales_growth}` gives `hook: narration[0][0] expands to "12345.67万元，同比增长18%", 18 characters; the limit is 16`.
      - Raw block over 16 that expands within 16: with `sales_total_q3` (`1260`, `万元`, quote `销售额1260万元`) added to `data`, the block `销售额{sales_total_q3}` passes.
      - A 17-character Han block with no placeholder gives the expand message with 17 and 16.
      - Every report string: table-driven over the exact field list above, on `maximalReport()`. Each field set to:
        - `1068万` gives exactly one error, at that field, with the no-suggestion bare-figure problem;
        - `一`, U+200B, `二` gives exactly one error, `does not match (limit no control, format or default-ignorable characters)`;
        - `""` gives exactly one error, `is empty (limit non-empty)`.
      - Default-ignorable characters: a narration block `{a}`, X, `{b}`, with `a` and `b` unitless `1` and `260`, gives exactly one error, `does not match (limit no control, format or default-ignorable characters)`, for X each of U+034F, U+FE0F, U+3164 and U+115F. `销售额❤{sales}` passes, and `销售额❤`, U+FE0F, `{sales}` gives the same error.
      - A narration block `{foo}` gives `{foo} names no data item`.
      - A summary point `同比 - {sales_growth}` gives the touching problem.
    - **Report scene contents** (`CANDIDATES`):
      - Too many KPIs: 5 items give `chapter 1 业绩, scene 1 (kpi-grid): content.items has too many entries (limit 2–4 items)`, and 1 item gives `too few`.
      - Trend from a table column: `series: {table: "monthly", column: "销售额"}` passes. `resolveSeries` gives labels `7月`, `8月` and `9月` with displays `400`, `420` and `440` (the highlight is task 4.4's).
      - Each kind's limit plus one, on `maximalReport()`:
        - list counts with their zod limits: `2–5 parts`, `2–8 points`, `3–8 points`, `1–3 columns`, `1–5 rows`, and the reused kinds' explainer limits;
        - each report string over its limit with the expand message.
      - References, each exactly:
        - `content.figure names unknown item foo`, likewise for `whole` and `items[0].figure`;
        - `target-progress`: `content.actual names unknown item foo`, `content.target names unknown item foo`, `content.target target-progress divides by plan, which is 0`, and, when both are unknown, only the `actual` problem;
        - `content.items[0].compare names sales, which is not a growth or pp-diff item`. A `growth` and a `pp-diff` compare pass;
        - `content.parts[1] names unknown item foo`, `content.parts[1] repeats a`, and `content.parts[1] names b in 家, not the whole's unit 万元`;
        - for `trend.series`, `ranking.series` and `chart.points`:
          - a list repeat and an unknown id;
          - `content.series.table table x is not imported (imported: q3-销售, monthly)`;
          - the column and row messages;
          - `content.series.rows[1] repeats 7月`;
          - with `big` added, `{table: "big", column: "销售额"}` gives `content.series takes 9 rows from big; the limit is 2–8 points`;
          - with `pair` added, a `ranking` over `{table: "pair", column: "销售额"}` gives `content.series takes 2 rows from pair; the limit is 3–8 points`;
          - `content.series q3-销售 row 华东, column 备注 is text, not a number`;
          - with `rows: ["华南", "华东"]`, `content.series.rows[0] q3-销售 row 华南, column 备注 is empty`;
        - `table`: an unknown table, column and row, and a repeated column, each at its path. Text and empty cells (`备注`) pass.
      - Series shape:
        - a `trend` without `series` gives `chapter 1 业绩, scene 1 (trend): content.series is missing (limit required)`, and only that error for the field;
        - `5` gives `content.series has the wrong type (limit a list of item ids or {table, column, rows})`;
        - `{table: "monthly"}` gives `content.series.column is missing (limit required)`;
        - an extra key gives `content.series.extra is not allowed (limit unknown key)`;
        - a one-item list gives `content.series has too few entries (limit 2–8 points)`.
      - Explainer fields refused:
        - `key-number` with `value` or `unit` gives `(limit unknown key)`;
        - `chart` with `unit` gives `(limit unknown key)`;
        - `image-callouts` without `image` gives `image is missing (limit required)`.
    - **Kind sets** (gallery-gate scenarios, schema half):
      - With `REPORT_CANDIDATES` minus `ranking`, a `ranking` scene gives `chapter 1 业绩, scene 1 (ranking): kind is not an allowed kind (limit …)`, listing the twelve others, and `reportJsonSchema` of that set holds no `ranking` scene object.
      - With `REPORT_CANDIDATES` minus `comparison`, a report `comparison` fails, while the explainer `script.json` example, which holds one, still validates.
      - The slot kinds equal `PRESETS.report.requiredKinds` as a set.
      - `LIMITS.report` deep-equals the literal above, and its reused entries are `===` the `LIMITS.content` ones.
      - `REPORT_CANDIDATES` equals the literal above.
    - **JSON Schema.**
      - `reportJsonSchema()` is `null`, and `report.schema.json` does not exist. The assertion is written as: it exists iff `reportJsonSchema()` is not `null`, and then equals it.
      - `reportJsonSchema(REPORT_CANDIDATES)`:
        - `properties.preset.const` is `report`;
        - its sorted `required` is `chapters, data, endCard, hook, music, preset, summary, title, version`;
        - its scene kinds, by `schemaScenes`, are `cover`, the 13 body kinds, `summary` and `end-card`, with no `custom`;
        - a narration block has `minLength` 1, the pattern `^[^\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Default_Ignorable_Code_Point}]*$`, no `maxLength`, and a description naming 16;
        - its description names placeholders.
    - **Explainer non-regression** (`tests/explainer-baseline.test.mjs`, new, with the generator `tests/fixtures/explainer-baseline.mjs` and the committed golden `tests/fixtures/explainer-baseline.json`).
      - The generator imports only modules that exist with the same API at `e3be359`: `validateScript(text)`, `blockStems`, `explainerScenes` and the render fixture's `rawScript` and `fixtureTimeline`. Its cases:
        - valid:
          - `example` (`script.json`) and `fixture` (the render fixture);
          - `max-length` (the fixture's `LONG_HAN` and `LONG_ASCII` hook blocks);
          - `literal-braces` (hook block `{x}`);
          - `voice` (`{id: "alloy", instructions: "语速放慢"}`);
          - `end-card-narration` (`[["谢谢观看"]]`);
        - invalid:
          - `kind-kpi-grid` (the first scene's kind set to `kpi-grid`);
          - `key-data` (top-level `data: []`);
          - `block-17`;
          - `two-chapters`;
          - `two-customs`;
          - `control-title` (a line feed in `title`);
          - `empty` (`""`).
      - Each case records `validation`, the full `validateScript` result. A valid case also records `stems` (`blockStems`), `timeline` (`fixtureTimeline`) and `scenes` (`explainerScenes`, the probe's input).
      - The golden also records `schemaSha256`, the SHA-256 of `script.schema.json`.
      - `explainerBaseline()` returns `{cases, schemaSha256}` from the current files, and the test asserts that it deep-equals the golden. It is green at `f485e29` and after, so it is the regression guard.
      - The PR records:
        - the generating command, run in an `e3be359` worktree with the generator copied in: `node -e 'import("./tests/fixtures/explainer-baseline.mjs").then((m) => process.stdout.write(JSON.stringify(m.explainerBaseline(), null, 2) + "\n"))'`;
        - one run that is red after a one-character edit to a golden stem.
      - Literal braces in an explainer: the `literal-braces` case validates, and its stems are the golden's.
      - Probe output: `bin/probe.mjs` and `src/` are untouched by the PR (asserted from `git diff --stat f485e29`). The probe's script, timeline and scene inputs are pinned by the golden, and its theme by `themeRule`. The render tests run in the image (Verification).
    - **report-data** (`tests/report-data.test.mjs`).
      - `UNIT` refuses `万`, U+200B, `元`; `万`, U+00AD, `元`; `万`, U+2060, `元`; U+FEFF, `元`; and `万`, U+034F, `元`, each with the new unit message. `万元`, `%`, `个百分点` and `""` still pass.
      - Quote, for X in U+034F and U+3164 (item `a`):
        - unit `""`, quote `1`, X, `260`: value `260` fails with `data item a: 260 does not occur in its quote`, and value `1260` passes;
        - unit `万元`, quote `1`, X, `260万元`: value `260` fails with `data item a: 260万元 does not occur in its quote`, and value `1260` passes.

        (Amended after the PR 283 review: a unitless value followed by `万` never matches, so the earlier `""`-unit, `260万元` case could not go red or green.)

      - Touching:
        - `同比 - {sales_growth}`, `负 {sales_growth}`, `同比−` with a tab and `{sales_growth}`, and `±`, U+3000, `{sales_growth}` give the touching problem;
        - `增长 – {sales_growth}` and `华东 {east}` pass.
      - `resolveSeries`:
        - its points for `monthly` and for a list of `east` and `south`, exactly;
        - every problem and path listed under Shape;
        - check order: an unknown table and an unknown column give the table problem.
      - `resolveProgress` (PR C), with `actual` and `target` value items:
        - 84 of 100 gives `{ok: true, text: "84", display: "84%"}`; 8437 of 10000 gives `84.4`; 8425 of 10000 gives `84.3`; 1 of 3 gives `33.3`; 150 of 120 gives `125`; 0 of 100 gives `0`; -5 of 100 gives `-5`;
        - float-sensitive: `1.0045` of `1` gives `100.5` (a double with `Math.round` gives `100.4`), and `1.0145` of `1` gives `101.5` (in doubles, 1.0145 × 100 is `101.44999999999999`, which rounds to `101.4`);
        - a `0` and a `0.00` target give the zero-target problem at `["target"]`;
        - `1000000000000` of `1` gives the figure-limit problem at `[]`;
        - each unknown-id problem, and the check order above.
      - `resolveTable`: its cells for `华东`/`华南` × `销售额`/`备注` (with a text cell and `null`), and each problem with its path. Also `columns: ["备注", "销售额"]` with `rows: ["华南", "华东"]`, whose cells come back in exactly that reversed order, so an implementation that takes cells in table order fails.
      - Figure limit on table cells: a series over a column holding a 13-digit cell with unit `万元` fails at the cell's path, with and without `rows`, and a table naming that cell fails at `["rows", r]`, each with the exact message under Shape.
      - `resolveProgress` also gives `50.1` for `0.5005` of `1` and `-100.5` for `-1.0045` of `1`, which a `Math.round` on doubles gets wrong.
      - At the schema level, a `target-progress` with `99999999` of `0.01` fails at `content` with `shows 999999990000%, 13 characters; the limit is 12, so ask the user for a larger unit`.
      - `cellText`'s messages: the existing `from` tests pass unchanged.

    - **check-rules** (`tests/check-rules.test.mjs`).
      - `themeRule({preset: "report"})` gives exactly the theme reason and `theme: undefined`.
      - `themeRule({})` gives `KIT_THEME`.
      - `themeRule({preset: "report"}, injected)` gives `injected`.
      - The existing injected-theme case and every `runChecks` test pass unchanged.
    - **Gate binding** (`tests/registry-approvals.test.mjs`, a new top-level test): `REPORT_KINDS` equals `REPORT_CANDIDATES` filtered by `approvedOf("report")`, which is `[]` today. When `REPORT_KINDS` is non-empty, `themeFor("report")` does not throw (it reads `theme.ts`'s `PICKS`, which the theme gate binds to the approvals' pick). So the raw throw in `Explainer.tsx` stays unreachable.
    - **Declared updates to existing tests.** No other existing assertion changes:
      - `tests/registry-approvals.test.mjs`: its private `schemaScenes` (`:74`) moves, unchanged except that it takes a parsed schema, into a shared test helper `tests/schema-scenes.mjs`. The registry test imports it and passes the committed `script.schema.json`, so its assertions are unchanged, and the report tests import the same helper. It is not copied;
      - `tests/explainer-scenes.test.mjs:289` becomes `["zod", "./escape-line.mjs", "./report-data.mjs"]`. Lines 290–291 are unchanged;
      - `tests/report-data.test.mjs:68` becomes `"^(?![\\s.．+\\p{Pd}−±])[^\\p{N}\\p{Cc}\\p{Cf}\\p{Co}\\p{Cs}\\p{Default_Ignorable_Code_Point}]*$"`;
      - `tests/report-data.test.mjs:527` and `:532` become the new unit message, `holds a number, control, format or default-ignorable character, or starts with a space, a point or a sign`;
      - the echo-escape case in `expandText: bare figures` (base `:838`) used the unit `元` plus a line feed, which the new `UNIT` refuses. It becomes the unit `元` plus U+2028, with the text `有5元` plus U+2028 and the problem `has the bare figure 5元\u2028; use {odd}`, so it still proves the echo is escaped onto one line. (Amended after the PR 283 review.)

  - Residual risk:
    - A sign that stands apart (`华东 - {east}`) now refuses a dash written as a separator. The model must use `：` or `——`. Words ending in `负` before a space (`减负 {x}`, `胜负 {x}`, `正负 {x}`) are refused the same way.
    - Line and paragraph separators (U+2028, U+2029) are not refused in a unit or in report text; they are visible line breaks, not invisible joiners, so they cannot join two figures into one.
    - A table series over a unitless column shows its points with no unit, relying on the header to carry it.
    - An emoji with VS16 is refused in report text, and the model must drop the selector.
  - Verification:
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root;
    - `./tests/test-project-structure.sh`;
    - for PR B and PR C (PR A changes no module the render path imports), in the workspace image built from the PR's commit, `tests/render/check.test.mjs`, `probe.test.mjs`, `render.test.mjs` and `explainer.test.mjs`, each run with the invocation its file header gives. The PR records the image digest, each file's pass count at `f485e29` as the baseline, and each file's count after;
    - the diff touches no file under `remotion-template/src/` and not `bin/probe.mjs`.
  - **Delivery in three PRs**, all under #963, in this order. Each PR keeps every test green and declares which of the required tests above it adds. The required tests above state PR C's final expectations; PR B's differ only where listed below.
    - **PR A**, `report-data.mjs` only: the quote deletion, `UNIT` and touching changes, with their `report-data` tests and the four declared `report-data.test.mjs` updates.
    - **PR B**:
      - the `preset` dispatch, the kind sets, `reportSchema`, `reportJsonSchema`, `validateScript(text, tables, {reportKinds})`, the report top level, data items, sources and stages, the error form, `sceneWhere`;
      - `LIMITS.report` at its full final value (its deep-equal test is final);
      - the text-kind factory, used by the explainer for all seven kinds and by the report for `summary` and `end-card`;
      - the slot kinds `cover`, `summary` and `end-card`, and the body kind `key-number`;
      - the stage-3 walk over those kinds, `themeRule`, the JSON Schema rule, the gate binding, the shared `schemaScenes` helper and the explainer baseline, with the bundle-boundary update.
      - PR B's exact literals:
        - `REPORT_CANDIDATES` is `["cover", "key-number", "summary", "end-card"]`;
        - the `sceneWhere` report kinds are `["key-number", "custom"]`;
        - the explainer-only kind test: a `question` scene gives `chapter 1 业绩, scene 1 (unknown kind): kind is not an allowed kind (limit key-number)`;
        - `maximalReport()` has five chapters of four `key-number` scenes each, every scene with an `image` and four sentences of four blocks; the cover, the summary (four points) and the end card (narration and `subtitle`) at their limits; and `voice`;
        - `reportJsonSchema(REPORT_CANDIDATES)`'s scene kinds are `cover`, `key-number`, `summary` and `end-card`;
        - the not-approved tests use `["cover", "summary", "end-card"]` and `["cover", "key-number", "end-card"]`.
      - Not in PR B: the content of the other twelve body kinds, `resolveSeries`, `resolveTable`, `resolveProgress`, the series-union mapping by raw type, the missing-union rule, and every test that names those kinds or functions.
    - **PR C**:
      - the other twelve body kinds (`kpi-grid`, `target-progress`, `share`, `trend`, `ranking`, `table`, `chart`, `comparison`, `concept-card`, `process-steps`, `timeline`, `image-callouts`), `resolveSeries`, `resolveTable`, `resolveProgress`, the series-union mapping and the missing-union rule;
      - the report's use of the text-kind factory for the five reused text kinds.
      - The PR-B assertions that PR C extends, each to its final expectation above:
        - `REPORT_CANDIDATES` becomes the full sixteen-kind order;
        - the `sceneWhere` report kinds become the thirteen body kinds plus `custom`;
        - the `question` message's limit becomes the thirteen body kinds joined by a space, a bar and a space, as given under The report skeleton;
        - `maximalReport()` becomes one scene of each of the thirteen body kinds across four chapters (4, 4, 4, 1);
        - `reportJsonSchema(REPORT_CANDIDATES)`'s scene kinds become `cover`, the thirteen body kinds, `summary` and `end-card`;
        - the "every report string" table gains every field of the twelve kinds in the Report strings list;
        - the not-approved test's second set becomes `REPORT_CANDIDATES` without `summary`.
      - PR C adds the Report scene contents tests (with the series shape and `target-progress` cases), the two Kind sets tests that drop `ranking` and `comparison`, and the `resolveSeries`, `resolveTable` and `resolveProgress` tests. The other Kind sets tests (slot kinds, `LIMITS.report`, `REPORT_CANDIDATES`) land in PR B with PR B's literal.
    - Only PR C closes #963.

- [x] 3.3 Wiring:
  - expansion at the three playback places (`explainer-scenes.mjs`, `voice-stem.mjs`, `scene-timing.mjs`), for reports only;
  - the CLI reads every imported `data/<table>.json`, in file-name order, and passes them as the data module's table map (task 2.3), for check, timeline, voice and render;
  - `kit render` passes the tables as input props, and `Explainer.tsx` validates with them;
  - the passing-check hash covers the referenced tables.

  Verify with tests using the candidate kind set: a changed value changes only the affected stems; replacing a table after a passing check makes `kit render` refuse, including for a table used only by a `trend` scene; an explainer with literal `{x}` keeps its stems.

  **Task 3.3 required evidence** (issue #964; authoritative where it is more specific than the bullets above):
  - Triage: feature (the kit's commands read tables and play reports back expanded, behind a kind set that is empty in production). Fixture level expanded, as the group declares. One OCU PR. Red first against OCU `804b0f8`, then green.
  - Governing invariant: every place that speaks, captions, times, probes, draws or hashes a report reads one expanded copy of the script, made by `validateScript` from the same table map. The passing-check hash covers every table the script references. A script without `preset` reads no table, and its validation, stems, timeline, probe inputs, render props and hash equal those at `804b0f8`.
  - Declared divergences from the design, the spec and task 3.3's bullets:
    - **One expanded copy instead of expansion inside each playback place.** `validateScript` returns, for a report, `playback`: a copy of the script with every report string expanded. `explainer-scenes.mjs`, `voice-stem.mjs` and `scene-timing.mjs` are not changed. Each of their callers passes `playback`. The three modules therefore see identical text by construction, and no second expansion can drift. Design Decision 2's goal, that "captions, speech, voice stems, scene timing and probe text all see the expanded text", holds.
    - **Which tables are read and which are hashed.** These differ, as task 2.3 already decided ("tables holds every table imported into the project … Task 3.3 reads them all, and its passing-check hash still covers only the tables the script references"):
      - validation gets every `data/*.json`, so an unknown-table message lists the real imports and every imported label is allowed verbatim;
      - the hash covers only `referencedTables(script)`.

      This is sound, for two reasons:
      - a figure, a cell or a label shown on screen comes only from a referenced table, or verbatim from `script.json`, which is hashed;
      - an unreferenced table can only change whether a string passes the digit rule, and `kit render` validates again with the current tables (see `kit render` below).

      The spec's "every imported table the script references" (explainer-kit delta, "Kit check enforces mechanical rules before rendering") is what the hash covers. Task 3.3's "reads every imported `data/<table>.json`" and design Decision 2's "the tables the script references" are both kept, each for its own use.

    - **A report kind with no scene timing is refused by `layout`.** `MIN_SCENE_FRAMES` has no entry for `cover`, `kpi-grid`, `target-progress`, `share`, `trend`, `ranking` or `table`, so at `804b0f8` `layout` silently gives `NaN` frames for them (probed: the fixture's report lays out to `totalFrames` `NaN`). `layout` now throws `NoSceneTiming`, a `RangeError` subclass, with the message `no scene timing for kind <kind>`. Each 4.x batch adds its kinds' timing with its component, as task 3.2 left it. Until then, no report reaches a timeline. Both callers turn the throw into an ordinary failure, because the check worker and `run` rethrow any error without a string `code` as a bug (`bin/check.mjs` worker, `bin/kit.mjs` `run`):
      - `kit timeline` turns it into a `Refusal`: `kit timeline: no scene timing for kind cover`, exit 1;
      - `relayoutReason` returns its message as the stage-2 reason, `no scene timing for kind cover`.

      Each catches `NoSceneTiming` only. Any other error, including any other `RangeError`, propagates as today.

      The tests that need a report timeline build one with a test helper (below).

    - **Drawn data reaches the composition as props, not only through scene props.** A report's composition props are `{script, timeline, items, tables}`. `script` is the playback copy. `items` is the validation's resolved items, whose labels are the expanded data labels. `tables` is the table map. An explainer's are `{script, timeline}`, as today. This keeps the governing invariant's "draws" for 4.x: the rule is under `Explainer.tsx` in Shape. Passing `items` and `tables` on from the composition to each report scene, and into the probe's scene targets, is task 4.2's, with the first report component. No 3.3 code reads them past `calculateMetadata`.
    - **The renderer validates with the production kind set only.** `Explainer.tsx` has no kind-set seam. So no report renders in the workspace image until task 4.2 approves kinds, and this task's in-image evidence is explainer non-regression only. Report rendering is proven at the worker seam with a stub render.

  - Risk packs:
    - Legacy compatibility — selected:
      - an explainer reads no `data/` entry: a malformed `data/x.json` beside an explainer changes nothing;
      - explainer `validateScript` results are unchanged, with no `playback` key, so `tests/fixtures/explainer-baseline.json` passes unchanged;
      - an explainer's hash adds no entry, its render arguments add no `tables` key (`render-job.test.mjs`'s "exactly root, script, timeline, output and log" case), and its contact-sheet props are unchanged;
      - every existing test passes unchanged, except the declared updates.
    - Schema / file format — selected: the table format of task 2.1 is now read back from `data/`, with one shape check shared by `kit data`, the CLI readers, `validateScript` and the renderer.
    - Input validation — selected:
      - `data/*.json` is model-writable (`create_file`), so every read checks the file name, the file type, JSON and the version 1 shape before anything uses it;
      - `validateScript` refuses a malformed table map, `null` options and a non-array `reportKinds` with a `TypeError`, instead of throwing from inside `allowedLabels` or the kind-set builder (binding note 3 of the PR 284 review).
    - Public CLI — selected: `check`, `voice`, `voice-import`, `timeline` and `render` refuse a broken `data/` entry for a report, with exact messages. Their usage and exit codes are unchanged.
    - Failure handling — selected: a table read failure is a refusal (exit 1) on the CLI, a stage-1 reason in the check, and the render's refusal reason. A system error (EACCES and the like) propagates, as every kit read does today.
    - Not selected:
      - check rules over resolved values: task 5.1. `state.items` and `state.tables` are kept on the check's state for it;
      - status output and the derived-item listing: task 5.2;
      - the figures file: task 5.3;
      - report scene timing, components and registration: tasks 4.2–4.6;
      - proving that a table under `data/` came from a user file (`source.sha256` against `/mnt/user-data/files/`): a hand-written table passes the shape check. The material check (task 7.1) compares every shown figure with the attachments. See Residual risk.
  - Consumers (named; each keeps working):
    - `validateScript` callers: `schemaRule` (check stage 1), `readScript` (`voice`, `voice-import`, `timeline`), `render.mjs` `readProject` (start and worker), `Explainer.tsx` `calculateMetadata`, and the tests that call it directly;
    - `blockStems` callers: `kit voice`, `kit voice-import`, `kit timeline`, check stage 2 and `relayoutReason`;
    - `explainerScenes` callers: check stages 2–8, `referencedPublicFiles`, `render.mjs` and `Explainer.tsx`;
    - `projectHash` callers: check snapshot and stage 9, render start, worker step 2 and `stillChecked`;
    - `contactSheet` (check stage 8) and `renderVideo` (render worker), which pass input props to the `Explainer` composition.
  - Shape (OCU repository, `remotion-template/`):
    - **`bin/report-data.mjs`.**
      - `TABLE_KEY = /^[a-z0-9\p{Script=Han}-]{1,40}$/u`, the names `kit data`'s `tableName` produces. It is counted in code points, as `tableName` cuts.
        - It is named `TABLE_KEY`, not `TABLE_NAME`, because `bin/kit.mjs` already has `const TABLE_NAME = 40`, the length `tableName` cuts to. That constant keeps its name, so `kit.mjs` changes only its imports and the moved lines.
        - The two 40s are pinned together by a test (below).
      - `tableFrom(value, xlsx)` moves here from `bin/kit.mjs` (`:257`–`:295`), with `isObject`, `hasKeys`, `isString` and `tableCell`. Only `tableFrom` is exported; the helpers stay private. It is split, behavior unchanged, into:
        - `tableBody(value)`: its checks of `label_header`, `columns`, `rows` and cells, returning the rebuilt `{label_header, columns, rows}` or `null`;
        - the key-set, `version` and `source` checks, which stay in `tableFrom`.

        The table shape therefore has one definition. There is one rule change. `xlsx` may be `undefined`, which accepts either kind of `source.sheet` (`null`, or a non-empty string). `kit data` keeps calling it with `true` or `false`, so its behavior and every `kit-data` test are unchanged.

      - `tableMapProblem(tables)` checks each value with `tableBody` only, so the in-memory tables of the existing tests (no `version`, no `source`) stay valid. It returns `undefined` or the first problem, in key order:
        - `is not an object` (not a non-null, non-array object);
        - `<name> is not a table name`, for a key not matching `TABLE_KEY`;
        - `<name> is not a table`, for a value `tableBody` refuses.

        These three are the only table-map problem texts. `validateScript`'s `TypeError` and the renderer's prop refusal carry them verbatim. Names are escaped with `escapeLine`. A stored file's `data/<name>.json: is not a version 1 table; …` (below) is a different check, `tableFrom`, with its own text. Every table `tableFrom` accepts passes `tableMapProblem`. The module still imports only `./escape-line.mjs`.

    - **`bin/script-schema.mjs`.**
      - **Arguments.** `validateScript(text, tables = {}, options = {})`, after the text check:
        - `tables` that is not an object still throws `TypeError("validateScript expects a table map")`, unchanged;
        - a `tableMapProblem` throws `TypeError("validateScript expects a table map: <problem>")`;
        - `options` that is not a non-null, non-array object throws `TypeError("validateScript expects an options object")`;
        - `options.reportKinds`, when present and not an array, throws `TypeError("validateScript expects reportKinds as an array")`.

        Then the kind set is checked as today (its `RangeError`s). An absent `reportKinds` is `REPORT_KINDS`.

      - **`playback`.** A report's success result becomes `{ok: true, script, items, playback}`.
        - `playback` is a deep copy of `script` in which every report string is replaced by its expanded text. These are the fields the stage-3 walk measures, `data[].label` included. Everything else is equal to `script`, including `preset` and every reference field.
        - `items` is the resolved items with each `label` taken from `playback.data`, so it is the expanded label. Every other field is as `resolveData` gave it, and nothing is resolved twice. Series points built from items (`resolveSeries`) therefore carry expanded labels. This keeps 3.2's promise that "an item label shown as a series point is expanded at playback by task 3.3". The 3.2 tests at `report-schema.test.mjs:221`–`:222`, `:331` and `:366` read keys and displays only, and pass unchanged.
        - The stage-3 walker (`textErrors`) becomes one walker taking a visitor. Stage 3's visitor collects errors. A second visitor, run only after stage 3 passed, records each report string's path and expansion. `playback` is `structuredClone(script)` with those paths set. There is one field list and one walk order.
        - An explainer's result is unchanged and has no `playback` key.
        - `playbackOf(result)` returns `result.playback` when present, else `result.script`. Every caller below uses it, so no caller branches on `preset`.
        - `playbackProps(result, tables)` returns `{script: result.playback, items: result.items, tables}` for a report and `{script: result.script}` for an explainer. It is the one builder of the composition's data props. `Explainer.tsx` uses it, and node tests call it directly, because `Explainer.tsx` cannot be imported by node.
      - **`referencedTables(script)`** takes a validated script (raw or playback). It returns the sorted (code-unit order), de-duplicated names of the tables the script names:
        - every `data[].from.table`;
        - every `table` scene's `content.table`;
        - every `trend` or `ranking` scene's `content.series.table`;
        - every `chart` scene's `content.points.table` (the object form of a series).

        It returns `[]` for an explainer.

    - **`bin/kit-io.mjs`.**
      - **`readTables(root)`.**
        - It reads `<root>/data`. An absent `data` gives `{}`.
        - A `data` that is a symlink is refused, `data: is a symlink`, and one that is not a directory, `data: is not a directory`.
        - Entries are taken in code-unit order. A name starting with `.` (a `writeAtomic` partial) is skipped. Any other entry must be `<name>.json`, with `<name>` matching `TABLE_KEY`, or it is refused: `data/<entry>: is not a table file; kit data writes data/<table>.json`.
        - Each `data/<name>.json` is checked in this order:
          - by `lstat`: `data/<name>.json: is a symlink`, `data/<name>.json: is not a regular file`;
          - read as UTF-8, then `JSON.parse`, or it is refused: `data/<name>.json: is not valid JSON; run node bin/kit.mjs data on its source again`;
          - `tableFrom(parsed)`, or it is refused: `data/<name>.json: is not a version 1 table; run node bin/kit.mjs data on its source again`.
        - It resolves to `{tables, bytes}`. `tables` is a plain object from `<name>` to the rebuilt table, in that order. `bytes` maps each `data/<name>.json` to the bytes that were parsed. Entry names are escaped in messages.
        - A system error propagates.
      - **`tablesFor(root, text)`** resolves to `readTables(root)` (`{tables, bytes}`) when `text` parses as JSON to an object whose own `preset` is `"report"`, and to `{tables: {}, bytes: {}}` otherwise. So a non-report reads no `data/` entry.
      - **`readScript(ctx)`** reads `script.json` as today. It then runs `validateScript(text, (await tablesFor(ctx.root, text)).tables, {reportKinds: ctx.reportKinds ?? REPORT_KINDS})` and returns `playbackOf(result)`. Its refusal text and detail lines are unchanged.
    - **`bin/kit.mjs`.**
      - It imports `tableFrom` (only) from `report-data.mjs`. Lines `:257`–`:295` are deleted, and `kit data` calls `tableFrom(parsed, xlsx)` as before.
      - `run(argv, io)` already spreads `io` into `ctx`, so `io.reportKinds` reaches `readScript` and `render`. The `import.meta.main` block's `io` is unchanged and has no `reportKinds`.
    - **`bin/scene-timing.mjs`.** It exports `class NoSceneTiming extends RangeError`. `layout` throws `new NoSceneTiming("no scene timing for kind <kind>")` for the first scene, in playback order, whose kind has no own `MIN_SCENE_FRAMES` entry, before it places anything. The module still imports nothing (`explainer-scenes.test.mjs:288`).
    - **`bin/timeline.mjs`.** In `timeline(ctx)`, the `layout` call is wrapped: a `NoSceneTiming` becomes `throw new Refusal(thrown.message)`, and anything else is rethrown. It runs after the block reads, as `layout` does today, so a missing or stale WAV is still reported first. It writes no file.
    - **`bin/check-rules.mjs`.**
      - **`relayoutReason`** wraps its `layout` call: a `NoSceneTiming` returns `thrown.message` as the reason, and anything else is rethrown.
      - **`schemaRule(text, tables = {}, reportKinds = REPORT_KINDS)`** returns:
        - `{reasons: ["script.json: not found"], script: null}` for `null` text, as today;
        - for a report's success, `{reasons: [], script: playbackOf(result), items: result.items}`;
        - for an explainer's success, `{reasons: [], script}`, as today;
        - the error messages with `script: null` otherwise, as today.

        So `check-rules.test.mjs:104` and `:108` pass unchanged. This settles binding note 1 of the PR 284 review.

      - **`projectFiles(root)`** gains `tables: () => readTables(root)`.
      - **Stage 1** reads `script.json`. When `tablesFor`'s rule names a report, `{tables: state.tables, bytes: state.tableBytes} = await state.files.tables()`, and a `Refusal` from it is the stage's one reason, its message. Otherwise both are `{}`. Then it runs `schemaRule(state.scriptText, state.tables, state.reportKinds)`, sets `state.script` and `state.items`, and runs `themeRule` as today.
      - **`runChecks(root, {…, reportKinds = REPORT_KINDS})`.** `reportKinds` is copied into `state`. Nothing else reads it.
      - **The snapshot** passes `tableBytes: state.tableBytes`, the bytes stage 1 judged, as it passes `scriptText`. Stage 9 passes no `tableBytes`, so it reads the tables from disk again, as it reads both texts again.
      - **Stage 7 (`probeRule`)** is unchanged. Its targets' props come from `explainerScenes(state.script, …)`, and `state.script` is the playback copy, so the probe measures expanded text.
      - **Stage 8 (`sheetRule`)** builds the sheet's `script` and `timeline` (and, for a report, `tables`) with `explainerInputProps`. An explainer's call is unchanged.

    - **`explainerInputProps(scriptText, timelineText, tables)`** (`bin/kit-io.mjs`) is the one builder of the `Explainer` composition's input props. It returns `{script: JSON.parse(scriptText), timeline: JSON.parse(timelineText)}`, plus `tables` exactly when the parsed script's own `preset` is `"report"`.
      - It passes no `items`. `calculateMetadata` resolves `items` itself, from `script` and `tables`, inside the bundle. A second, unvalidated `items` input could only disagree with it. So the input carries the sources (`tables`), and the composition props carry the result (`items` and `tables`). `sheetRule` and the render worker both use it. `bin/contact-sheet.mjs` and `bin/render-video.mjs` pass `tables` into their `inputProps` exactly when they receive it.
    - **`bin/project-hash.mjs`.**
      - It imports `referencedTables` from `./script-schema.mjs`.
      - After the referenced public files, it adds one entry per name in `referencedTables(script)`: `["data/<name>.json", sha256(bytes) | null]`.
        - With the option `tableBytes` (a map from `data/<name>.json` to bytes), the bytes come from it, and a path it lacks is `null`. This mirrors `scriptText`: the snapshot and the render start hash the bytes they judged, not bytes read later.
        - Without it, each table is read through `read` (`readHashed`: no symlink is followed, a FIFO is never waited on), and an absent or non-regular file is `null`, as for public files. Stage 9 and `stillChecked` read this way.
      - Then come the music entry and the sort, as today. The hash is `sha256(JSON.stringify(entries))`, unchanged.
      - An explainer adds no entry, so its hash bytes are identical.
    - **`bin/render.mjs`.**
      - **`readProject(root, reportKinds)`** reads both texts as today. It then reads `{tables, bytes: tableBytes} = await tablesFor(root, scriptText)`, letting a table `Refusal` propagate, and validates with `validateScript(scriptText, tables, {reportKinds})`. It runs `explainerScenes(playbackOf(result), timeline)` and `writeCustomIndex(root, playbackOf(result))`. It returns `{script: playbackOf(result), timeline, scriptText, timelineText, tables, tableBytes}`. `checkedProject` (the start precondition and worker step 2) already spreads the project into `projectHash`, so it hashes the `tableBytes` it judged, as it hashes the texts it read. `stillChecked` passes its fields one by one, so it reads the tables from disk.
      - **`checkedProject(root, musicDir, reportKinds)`** passes `reportKinds` through. A table `Refusal` propagates as the start refusal, and as the worker's one reason through `attempt`'s existing `Refusal` catch. Otherwise the refusals are unchanged: `CHANGED_SINCE` when validation fails or the hash differs.
      - `render(ctx)` passes `ctx.reportKinds ?? REPORT_KINDS` to the start precondition. `runRender(root, {…, reportKinds = REPORT_KINDS})` passes it to `attempt`. The worker entry `runRender(process.cwd(), { token, log })` is unchanged.
      - The render arguments are `{root, ...explainerInputProps(project.scriptText, project.timelineText, project.tables), output, log}` (plus `music`). So they gain `tables` exactly for a report, and an explainer's are unchanged.
    - **`src/kit/render/Explainer.tsx`** (the only change under `src/`):
      - `ExplainerProps` gains `tables?: unknown` and `items?: unknown`.
      - In `explainerMetadata`, after the music check, a given `tables` with a `tableMapProblem` fails: `kit render: input props: tables: <problem>`.
      - It validates `validateScript(JSON.stringify(script), tables ?? {})` with the production kind set.
      - After `themeOf`, `const data = playbackProps(result, tables ?? {})`. It runs `scenesOf(data.script, timeline)` and returns `props: {...data, timeline}` (plus `music`). So a report's props are `{script, items, tables, timeline}`, and an explainer's are `{script, timeline}`, as today. The component is unchanged.
      - It imports `tableMapProblem` from `../../../bin/report-data.mjs` and `playbackProps` from `script-schema.mjs`.
      - **The drawn-data rule for 4.x components.** A report component gets every number it draws only by calling these `report-data.mjs` exports with the composition's `items` and `tables`:
        - a figure's display: `items[id].display`, from `resolveData`;
        - series points (`trend`, `ranking`, `chart`, `share` parts): `resolveSeries(series, items, tables, limits)`;
        - table cells: `resolveTable(content, tables)`;
        - the progress percent: `resolveProgress(actual, target, items)`.

        No component formats a number, reads `script.data`, or indexes a table itself. Each 4.x batch's review checks this, and 3.3 proves that the props suffice (tests below).

    - **The test seam** is the `reportKinds` option, and only that:
      - `validateScript`'s option, `runChecks`'s option, `runRender`'s option, and `ctx.reportKinds` (from `run`'s `io`) for `readScript` and the render start;
      - each defaults to `REPORT_KINDS`;
      - none reads the environment, argv or a file;
      - the three production entry points pass none: the `kit.mjs` main `io`, `check.mjs`'s `runChecks(root, { log })` and `render.mjs`'s `runRender(process.cwd(), { token, log })`. `src/` holds no `reportKinds`;
      - `script.json` cannot set it. Under the production set, a report holding a top-level `reportKinds` gets the not-approved refusal before any key is read. Under the candidate set, it gets `script: reportKinds is not allowed (limit unknown key)`.

  - Required tests (red first against `804b0f8`, then green). Every message assertion is exact. The report fixture is new, in `tests/fixtures/report/fixture.mjs`:
    - **The report fixture.**
      - Its tables are the committed `q3-销售.json` plus an inline `monthly` (`label_header` `月份`, one column `销售额`, rows `7月`, `8月` and `9月` holding `400`, `420` and `440`). It also writes `data/other.json`, a table the script never names.
      - Its script `reportScript()` has seven caption blocks:
        - items `sales` (label `三季度销售额`, 1260 万元, quote `三季度销售额1260万元`), `sales_ly` (label `去年同期销售额`, 1068 万元, quote `去年同期1068万元`), `sales_growth` (label `销售额同比增长`, `growth` of both), and `east` (label `华东销售额`, `from` `q3-销售`, `华东`, `销售额`, unit `万元`). The label variant below replaces only `sales_ly`'s label, with `{sales_ly}`;
        - a cover with narration `[["三季度销售汇报"]]`;
        - a chapter `业绩` holding a `key-number` on `sales` (narration `[["销售额{sales}", "同比增长{sales_growth}"]]`), then a `trend` over `{table: "monthly", column: "销售额"}` (narration `[["月度走势"]]`);
        - a chapter `区域` holding a `key-number` on `east` (narration `[["华东{east}", "去年{sales_ly}"]]`);
        - a summary with narration `[["销售额{sales}"]]` and point `销售额{sales}`;
        - an end card with no narration.

        So `monthly` is named only by the `trend`.

      - `reportTimeline(playback)` is the timeline `kit timeline` will lay out once each kind has its 4.x timing.
        - It runs `layout` on a copy of `playback` whose kinds without timing are renamed `key-number` (the kit-wide 60-frame floor). Every block gets 8 s of audio, 384000 samples at 48 kHz.
        - It then puts each scene's real `kind` back, gives each block an `audioSha256`, and adds the narration record the check fixture uses.
        - `totalFrames` is `1964` (65.5 s, inside the 60–180 s window). The scene lengths are `325, 502, 285, 502, 260, 90`. Both were probed against `layout` at `804b0f8`.
        - `explainerScenes(playback, reportTimeline(playback))` does not throw.
        - `timelineRule(playback, JSON.stringify(reportTimeline(playback)))` gives exactly `["no scene timing for kind cover"]`, with no length reason. At `804b0f8` the same call gives exactly `["timeline.json totals 1964 frames, the script and narration need NaN; run node bin/kit.mjs timeline"]` (probed), which is the red.
      - `REPORT` is `{reportKinds: REPORT_CANDIDATES}`, and `io` gets `reportKinds: REPORT_CANDIDATES`.

    - **Table reading** (`tests/report-wiring.test.mjs`, new):
      - `readTables` on the fixture gives `tables` `{monthly, other, "q3-销售"}` in that order, each deep-equal to its file, and `bytes` equal to each file's bytes.
      - Every table `tableFrom` accepts (the committed fixture and the `kit-data` tests' outputs) passes `tableMapProblem`.
      - The names the `kit-data` naming test produces (`kit-data.test.mjs:59`–`:63`: `q3-销售`, `sales-q3`, `abcde` plus 35 astral Han code points, and `upper`) match `TABLE_KEY`. `abcde` plus 36 such code points does not. This ties `TABLE_KEY`'s 40 to `kit.mjs`'s `TABLE_NAME = 40`.
      - Absent `data`: `{}`.
      - Each refusal with its exact message:
        - `data` as a symlink and as a file;
        - an entry `Q3.json`, and an entry `notes.txt`;
        - `data/x.json` as a symlink and as a directory;
        - `{` (not JSON);
        - `{"version": 2}`;
        - a table whose second row has one cell fewer;
        - a cell whose `unit` is `元`.
      - `.x.json.0123456789ab.partial` is skipped.
      - `tablesFor`: an explainer text with a malformed `data/x.json` beside it resolves to `{tables: {}, bytes: {}}`, and so do the texts `{` and `{"preset": "course"}`. A report text resolves to `readTables(root)`'s result.
    - **Validation hardening** (`tests/report-schema.test.mjs`). Binding note 3:
      - `validateScript(text, {x: null})` throws `TypeError("validateScript expects a table map: x is not a table")`;
      - `{Q3: table}` throws `… : Q3 is not a table name`;
      - `validateScript(text, {}, null)` throws `validateScript expects an options object`;
      - `{reportKinds: "cover"}` throws `validateScript expects reportKinds as an array`;
      - none of these throws from `allowedLabels` or the kind-set builder;
      - `tableMapProblem` returns each of its three problems (including a row with one cell fewer, and a cell whose `value` is `"5"`) and `undefined` for the fixture's map;
      - the existing in-memory tables of `report-schema.test.mjs` (`monthly` at `:25`, `long` at `:329`, `stores` at `:427`, `big` and `pair` at `:661`–`:662`) pass `tableMapProblem`, so those tests pass unchanged;
      - the existing table-map `TypeError` cases (`null`, `[]`, `"x"`) pass unchanged.
    - **`referencedTables`.**
      - On `reportScript()` it gives `["monthly", "q3-销售"]`, without `other`.
      - A `table` scene, a `ranking` over a table and a `chart` whose `points` is a table series each add their table.
      - A list-form series adds nothing.
      - It gives `[]` for the explainer example and for the check fixture.
    - **Expansion at the playback places.**
      - `validateScript(text, TABLES, REPORT)` gives a `playback` with:
        - `销售额1260万元` and `同比增长18%` in chapter 1;
        - `华东630万元` and `去年1068万元` in chapter 2;
        - the summary point `销售额1260万元`;
        - every reference field equal to `script`'s.

        Its `script` still holds `销售额{sales}`.

      - `blockStems(playback)` gives texts with no `{`, and each stem is `blockStems` of the same position and expanded text. So the stem hashes `[text, id, instructions]` of the expanded text.
      - `layout(playback, …)` blocks carry the expanded text, through `reportTimeline`.
      - `explainerScenes(playback, reportTimeline(playback))` gives the first `key-number`'s `props.timing.sentences[0].blocks` texts `销售额1260万元` and `同比增长18%`, equal to the timeline's. At `804b0f8`, given the raw script, they are `销售额{sales}` and `同比增长{sales_growth}` (probed).
      - Through `readScript`: `kit voice` with the candidate `io` prints, for the first chapter scene, `{"text":"销售额1260万元","filename":"s2-0-0-<hash>.wav","voice":"","instructions":""}`, where `<hash>` is the expanded stem's (the raw text's is `6f01c1e1`, probed), and exits 0 with `kit voice: 7 of 7 blocks need speech`.
      - `layout` on `reportScript()`'s playback, without `reportTimeline`, throws `RangeError("no scene timing for kind cover")`. With every block's WAV present, `kit timeline` (candidate `io`) refuses with `kit timeline: no scene timing for kind cover`, exit 1, and writes neither `timeline.json` nor `public/narration.wav`.

    - **A changed value changes only the affected stems** (acceptance 1):
      - Changing `sales` to `1300` (quote `三季度销售额1300万元`) changes exactly the stems of three blocks: `销售额{sales}` in chapter 1 and in the summary, and `同比增长{sales_growth}` (derived from `sales`, now `21.7%`).
      - Every other stem, and every stem's position prefix, is equal.
      - Changing the `q3-销售` cell 华东/销售额 to `640` changes exactly the stem of `华东{east}`.
      - Voice follows the expansion: with decodable tone WAVs of the original stems in `public/voice/` (made with ffmpeg lavfi, as `tests/timeline.test.mjs` makes them), `kit timeline` (candidate `io`) after the `sales` change exits 1. It prints exactly these lines, each prefixed `kit timeline: `, with the new stems:
        - `chapter 1 业绩, scene 1 (key-number), sentence 1 block 1: stale: its text, voice or instructions changed, needs <stem>.wav`;
        - the same for `sentence 1 block 2`;
        - `summary, sentence 1 block 1: stale: its text, voice or instructions changed, needs <stem>.wav`;
        - `run node bin/kit.mjs voice, then voice-import`.
    - **The explainer keeps its stems** (acceptance 3):
      - `tests/explainer-baseline.test.mjs` and its golden pass unchanged, including the `literal-braces` case's stems;
      - `kit voice` on an explainer whose hook block is `{x}` prints `"text":"{x}"` with the golden's stem;
      - an explainer project with `data/x.json` holding `{` runs `kit voice`, `kit timeline` and the check's stage 1 exactly as without it.
    - **The check** (`tests/check-rules.test.mjs`).
      - Binding note 1:
        - `schemaRule(text, TABLES, REPORT_CANDIDATES)` on the fixture gives `reasons: []`, `script` deep-equal to `playback`, and `items` with keys `sales, sales_ly, sales_growth, east`;
        - `schemaRule(text)` on the same text gives the not-approved message;
        - an explainer's `schemaRule(text)` is `{reasons: [], script}`, unchanged.
      - `themeRule` is wired (binding note 2): `runChecks(root, {reportKinds: REPORT_CANDIDATES, files, probe: neverProbe, log})`, with stub files holding the report text and a `tables()` resolving to `{tables: TABLES, bytes}` of the fixture, resolves to:
        - `reasons` exactly `["script: preset has no approved theme for report (limit report:theme approval)"]`;
        - the log `stageLines(1)`.

        With an injected `theme` and no `timeline.json`, it gets past stage 1 to the reason `timeline.json: missing or not JSON; run node bin/kit.mjs timeline`. A mutant that restores `state.theme ??= themeFor(…)` rejects instead, so the first case kills it.

      - A `tables()` that throws `Refusal("data/x.json: is not valid JSON; run node bin/kit.mjs data on its source again")` gives that one reason at stage 1.
      - Without `reportKinds`, the same project gives the not-approved message.
      - `explainerInputProps` gives `{script, timeline, tables}` for the report fixture's texts, and exactly `{script, timeline}` for the check fixture's.

    - **Drawn data** (`tests/report-wiring.test.mjs`).
      - Composition props:
        - for a variant of the fixture whose `sales_ly` label is `{sales_ly}`, `playbackProps(validateScript(text, TABLES, REPORT), TABLES)` has keys exactly `script, items, tables`;
        - `items.sales_ly.label` is `1068万元`, and `tables` is `TABLES`;
        - at `804b0f8` the result's `items.sales_ly.label` is `{sales_ly}` (probed).
      - For the explainer example, `playbackProps` gives exactly `{script}`, so the composition props `{script, timeline}` have neither `items` nor `tables`.
      - The 3.2 promise: in that variant with a `ranking` over `["sales", "sales_ly", "east"]`, `resolveSeries(series, items, TABLES, {min: 3, max: 8})` gives point labels `["三季度销售额", "1068万元", "华东销售额"]`. At `804b0f8`, with the result's items, the second label is `{sales_ly}` (probed).
      - The props suffice: for the fixture's `trend`, `resolveSeries(content.series, props.items, props.tables, {min: 2, max: 8})` gives points with labels `7月`, `8月` and `9月` and texts `400`, `420` and `440`.

    - **The hash** (`tests/project-hash.test.mjs`).
      - For the report fixture on disk, `projectHash` equals `expectedHash` over the existing paths plus `data/monthly.json` and `data/q3-销售.json`.
      - Changing one byte of `data/monthly.json` (used only by the `trend`) changes the hash. Changing `data/other.json` does not.
      - A symlinked or absent referenced table is a `null` entry.
      - The judged bytes are hashed (interleaving, as the existing `read` and `list` cases do): with `tableBytes` holding the original `data/monthly.json` bytes while the disk holds changed ones, the hash is `expectedHash` with the original bytes' sha256. Without `tableBytes`, it is the changed bytes' sha256.
      - An explainer with a `data/x.json` beside it hashes exactly as the existing "sorted pairs" case computes without it. So the explainer's hash composition is unchanged.
      - The existing tests pass unchanged, except the declared import-list update.
    - **`kit render`** (`tests/render-job.test.mjs`; acceptance 2 and the spec scenario "Re-imported table requires a new check").
      - Control: the report fixture project (its `timeline.json` is `reportTimeline`'s, and the stub video has that timeline's `totalFrames`, not `TOTAL`) with a planted pass whose hash is `projectHash`'s, run through `runRender(root, {reportKinds: REPORT_CANDIDATES, render: stub})`, succeeds. The stub's arguments are `{root, script, timeline, tables, output, log}`, with `script` and `timeline` `JSON.parse` of the hashed texts and `tables` deep-equal to `(await readTables(root)).tables`.
      - Replacing `data/q3-销售.json` (with one cell changed and still valid) after the pass gives the worker reason `[CHANGED_SINCE]`. The start path, with the candidate `io`, gives `kit render: the project changed since the last passing check; run node bin/kit.mjs check, then render` with exit 1.
      - The same for `data/monthly.json`, the table only the `trend` names.
      - Replacing `data/other.json` leaves the control's success.
      - Deleting `data/monthly.json` after the pass gives `CHANGED_SINCE` at the start and in the worker. The script no longer validates (`chapter 1 业绩, scene 2 (trend): content.series.table table monthly is not imported (imported: other, q3-销售)`), and the hash entry would be `null`.
      - A `data/monthly.json` holding `{` gives `kit render: data/monthly.json: is not valid JSON; run node bin/kit.mjs data on its source again` at the start, and that reason in the worker.
      - The same report project without `reportKinds` gives `CHANGED_SINCE`, because it no longer validates, and the stub never runs.
      - Every explainer render-job test passes unchanged.
    - **The seam** (`tests/report-wiring.test.mjs`).
      - Static: the `kit.mjs` main block's `io` keys are exactly `root, videosRoot, filesRoot, readerTimeoutMs, stdout, stderr`. `check.mjs` calls `runChecks(root, { log })`. `render.mjs`'s worker calls `runRender(process.cwd(), { token, log })`. No file under `src/` and no `process.env` read under `bin/` mentions `reportKinds`.
      - Dynamic: a report `script.json` with a top-level `reportKinds: ["cover", "key-number", "summary", "end-card"]`, under `kit voice` with the production `io`, gives the not-approved refusal. Under the candidate `io`, it gives `script: reportKinds is not allowed (limit unknown key)`.
    - **`layout`** (`tests/scene-timing.test.mjs`): a script with a `cover` hook throws `RangeError("no scene timing for kind cover")`. Every existing layout test passes unchanged. In `check-rules.test.mjs`, `timelineRule` on the report fixture's playback and `reportTimeline` gives exactly `["no scene timing for kind cover"]`, as the fixture states. The thrown value is an instance of `NoSceneTiming` and of `RangeError`. That other errors pass through both catches is review-only: no input makes `layout` throw another error.
    - **Declared updates to existing tests.** No other existing assertion changes:
      - `tests/project-hash.test.mjs:326`, where the import list of `project-hash.mjs` gains `"./script-schema.mjs"` after `"./music.mjs"`.

      Stage 1 calls `files.tables()` only for a report, so `stubFiles` and every explainer `runChecks` test are unchanged.

  - Residual risk:
    - A table written by hand under `data/` passes the shape check, and its figures validate. The kit cannot see where the file came from. The figures file (task 5.3) and the material check (task 7.1) are the backstop.
    - An unreferenced table that changes after a passing check is not hashed. It can change only whether a string's digits pass, and the renderer validates again, so a render either matches the check or fails.
  - Verification:
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root;
    - `./tests/test-project-structure.sh`;
    - in the workspace image built from the PR's commit, `tests/render/check.test.mjs`, `probe.test.mjs`, `render.test.mjs` and `explainer.test.mjs`, each with the invocation its file header gives. The PR records the image digest and each file's count. They are compared with the baseline measured at `804b0f8`, this PR's red base, in an image built from that commit. The orchestrator measures that baseline and records it in the PR before review. The `f485e29` counts (check 16 passed and 2 skipped, probe 15 of 16 with the one known SIGTERM timing failure, render 4/4, explainer 12/12) are the expected values, not the baseline. Equal counts are the explainer probe and render non-regression; no report runs in the image until task 4.2.

Suggested fixture level: expanded - it changes `script.json`, the kit's central file format, the approval gate and the text that voice binding hashes.
Minimal mergeable slice: task 3.1. It makes the gate per preset with no report entries, so every explainer test and approval stays as it is.

## 4. Report scenes, themes and gallery batches (OCU `remotion-template`)

Each batch task (4.2–4.6) lands in one PR with:

- its candidates and their gallery samples, in both report theme candidates for batch A and in the picked report theme afterwards;
- the user's review;
- the `report:` approval entries;
- registration of the approved kinds;
- the report example updated to use every approved image-free report kind.

This follows the explainer change's batches.

- [x] 4.1 Component props: `KeyNumber` and `Chart` accept display text and value props. Report props skip `formatCount` and count-up, and bar axes start at 0. Verify with component render tests: report props show `12345元` with no count-up frame and a 0-based axis; explainer props still show `1.2万`, and explainer sample frames are unchanged.

  **Task 4.1 required evidence** (issue #965; authoritative where it is more specific than the bullet above):
  - Triage: feature (two shared scene components gain a report form of their props; no report kind is registered and no production path builds those props yet). Fixture level expanded, as the group declares. One OCU PR, in `remotion-template/src/kit/scenes/KeyNumber.tsx`, `Chart.tsx` and tests. Red first against OCU `9f727af`, then green.
  - Governing invariant: a report figure reaches the screen exactly as the data module displays it (`items[id].display`, or a series point's `display` from `resolveSeries`), at every frame, on one line where the layout below says so. Explainer props draw exactly what they draw at `9f727af`, frame for frame.
  - Props (component contract; the renderer that builds them is task 4.2's and 4.4's):
    - `KeyNumber` content is either the explainer's `{value, unit?, label}` or the report's `{display, label}`. With `display`, the number line draws `display` verbatim at every frame: no `counted`, no `formatCount`, no unit line (the unit is inside `display`, per Decision 4's "number text followed by its unit").
    - `Chart` points are `{label, value}` or `{label, value, display}`. A chart's points either all carry `display` (report props) or none do (explainer props); the report layout below applies when all do, and a mixed set is not a supported input. A report point draws `display` verbatim; `value` still drives bar length and line height. The title row's optional `unit` is unchanged; report props leave it out.
    - `MOST_DECIMALS`, `decimalsOf` and `counted` stay verbatim (`tests/script-schema.test.mjs:886–911` copies them). `layout.tsx`, `text.ts`, `boxes.ts` and the explainer schema are not changed. An explainer `key-number` or `chart` content holding `display` is still refused by `contentSchema` (it is today, as a `strictObject`; a pure schema test in a CI-run `tests/*.test.mjs` file pins it).
  - Twelve code points (Decision 4's "a report figure up to 12 code points fits every figure-bearing scene"), by arithmetic on `text.ts`'s 1 em per code point:
    - `KeyNumber` without an image: `fit(960, 'title')` is 8, so the report card is 1536 px wide (inner 1344, fit 12), centred in `TEXT_BOX`. Beside an image the card is already 1024 (inner 928 at heading, fit 12). Explainer cards stay 1152 and 1024.
    - Bars: a report value box is 12 em (explainer `VALUE` stays 8). Track widths: 624 px without an image at body, 184 px beside one at caption.
    - The line beside an image (`Stacked`): a report value box is 12 em; 8 rows still fit.
    - The line without an image (`Across`): a report value wraps inside its column, at `maxWidth` `min(12, fit(columnWidth, 'caption'))`, so value boxes never overlap. The stack's height is 577.6 + 50.4 × (value lines + label lines) px, so it fits `TEXT_BOX` (784) at 4 lines (779.2) and overflows at 5 (829.6). `fit(columnWidth, 'caption')` is 6 at 6 points and 4 at 7–8, so up to 6 points a 12-code-point display takes 2 lines and a label of at most 6 code points 1 (728.8 px). These figures, and the bars' and `Stacked`'s row heights, assume point labels of at most 6 code points, the explainer's `LABEL`. Report point labels are item labels (up to 12) or table row labels (unbounded), and `LIMITS.report` sets no chart label limit; bounding them is task 4.4's. No probe rule bounds `TEXT_BOX`: an overflowing `Across` stack stays inside the safe area and above the caption band, so `kit check` would pass it. At 4.1 nothing builds report props (`themeFor('report')` throws), so the case is unreachable. Before a report `chart` or `trend` is registered, task 4.4 must add a layout change or a check rule that fails when value lines + label lines reach 5, and bound the labels; design.md "Not yet specified" records this.
  - Red tests, in a new in-image file `tests/render/report-props.test.mjs`. It probes through the kit entry `src/kit/index.ts`, as the eight-point probe in `tests/render/scenes.test.mjs` does, with props `{content, image, timing, theme: themes.light}`. Mid-entrance frames are probed by giving a target `entranceFrames: k`, whose `entrance-end` probe frame is then `k`; the scene's own entrance does not read it.
    - `KeyNumber` `{display: "12345元", label: "销售额"}`, without an image: at frames 0, 1, `⌊E/2⌋`, `E − 1` and `E` (`E` = `ENTRANCE_FRAMES["key-number"]`), the marked number text is `12345元`, and no marked text is `1.2万`, `元` alone, or any other count. Red at `9f727af` (the explainer path reads `value`).
    - Twelve code points on one line, keeping every probe rule (`violations` empty) with every marked text inside its text box (`TEXT_BOX`, or `IMAGE_BOX.text` with the scene prop `image: "sample.png"` and `publicDir` `gallery/public`; the image panel adds the `images/` prefix itself): `KeyNumber` `-1234567.8万元` without and with an image; bars of 8 points each displaying 12 code points (one negative), without and with an image; the line beside an image with 8 such points. Point labels are at most 6 code points. "One line": the text records inside the mark, their `lines` flattened, equal `[display]`, as the eight-point test reads lines.
    - `Across`: 6 points displaying 12 code points, and 8 points displaying 8 code points with labels `1月` to `8月`, keep every probe rule, and every marked text lies inside `TEXT_BOX`. Every value's glyph boxes lie inside its column (`TEXT_BOX.left + i × columnWidth` to the next, ±0.5 px).
    - Every report point's marked value is its `display`, and every one is present; the title row marks no unit.
    - 0-based axis, report props: bars `100万元`, `90万元`, `50万元` (values 100, 90, 50, labels of at most 6 code points), without an image. At the scene's last frame, each bar's row centre is the centre of its label's glyph box from a probe at that frame. With the track from `x0 = 96 + 384 + 24 = 504` and 624 px long (the 12 em report value box), bar `i` ends at `x0 + 624 × vᵢ / 100`. In a `renderStill`, the pixel 4 px inside the end has the bar's colour (`brand.accent` for 100, `brand.dim` otherwise), and, for 90 and 50, the pixel 4 px past it has `brand.surface2`. The pixel at `x0 + 4` has the bar's colour on every row. Channel tolerance ±6, as `scenes.test.mjs`. Red at `9f727af`, where the value box is 8 em and the track 816 px. A truncated axis (zero at 50) fails the 4-px-inside check of 90 and 50, and 50's `x0 + 4` check.
  - Characterization tests in the same file, green at `9f727af` too and declared as such (they guard behaviour the change must keep, so they cannot go red first). They run in their own `probe()` and `renderStill` step, apart from the red targets, because at `9f727af` a `{display, label}` key-number throws in `counted` and fails its whole `probe()` call:
    - 0-based axis, explainer props: the same three bars without `display`, labels `甲`, `乙`, `丙`. The track is 816 px (`1728 − 384 − 480 − 48`), and bar `i` ends at `x0 + 816 × vᵢ / 100`, with the same pixel checks.
    - Count-up kept: the explainer `key-number` `wan` sample (12345) at frame `⌊E/2⌋` marks a number other than `1.2万`, and at `E` marks `1.2万`.
  - Declared updates to existing tests. No other existing assertion changes:
    - `tests/scenes.test.mjs:432–439` and the test at `:622`: `PRESERVED_4_4`'s `KeyNumber.tsx` and `Chart.tsx` digests become this PR's bytes; the comment and the test name say they are task 4.1's bytes, with explainer frames byte-equal to `5f702f2`'s (the differential below). `ImageCallouts.tsx` and `callout-zoom.ts` keep their pins. `gallery/approvals.json` binds export digests, not source, so no approval changes.
    - Each file's comments are corrected where report props make them false: the headers' "always drawn through `formatCount`", `Chart.tsx`'s `VALUE` comment (`:42–47`) and its `Across` comment (`:216–221`). The source notices, `Only the choreography comes from the source above, no code`, the one `<svg` in `Chart.tsx` and every `FORBIDDEN` token rule stay satisfied.
  - Explainer frames unchanged (orchestrator differential, recorded in the PR, not a committed test): in one image built from the PR head, render stills of every `key-number` and `chart` catalog sample in light, at every frame from 0 to the entrance end and at the three probe frames, from the `9f727af` tree and from the head tree. Every pair is byte-equal (`cmp`). A base-against-base run first shows the renderer is deterministic; if it is not, the PR says so and compares pixels instead.
  - Risk packs: shared components of approved explainer kinds (the differential and `tests/render/scenes.test.mjs` equal to its `9f727af` baseline); display fidelity (the red tests); layout bounds (probe rules at 12 code points).
  - Residual risk: the `Across` stack height and report point labels above, both task 4.4's; the report key-number's look (card width, no unit line) is reviewed by the user in batch A's gallery (task 4.2), and the report chart's in batch C.
  - Verification:
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root, and `./tests/test-project-structure.sh`;
    - in the workspace image built from the PR's commit: `tests/render/report-props.test.mjs`, `scenes.test.mjs`, `check.test.mjs`, `probe.test.mjs`, `render.test.mjs` and `explainer.test.mjs`, each with its header's invocation. The PR records the image digest and each file's count, against a baseline the orchestrator measures at `9f727af` in an image built from that commit before review. The red run is `report-props.test.mjs` from the test-only tree in the `9f727af` image.

- [x] 4.2 Batch A:
  - theme candidates `report-light` and `report-dark`;
  - `cover` and the report `key-number`, the one body kind that makes a valid report possible;
  - the report `summary` and `end-card`;
  - the user's theme pick, with the other theme deleted;
  - the report example and `new --preset report`.

  Verify that the per-preset gate tests are green with the batch's approvals, that a report renders and probes in the picked report theme, and that `new --preset report` yields an example that passes validation unchanged and uses every approved image-free report kind.

  **Task 4.2 required evidence** (issue #966; authoritative where it is more specific than the bullets above). Line references are OCU `remotion-template` at `6a9c8d7`.
  - Triage: feature. Fixture level expanded, as the group declares. One OCU PR in `remotion-template` with two commits: the candidate commit (stage 1) and the approval commit (stage 2). The width exception is the issue's: a report validates only with `cover`, `summary`, `end-card` and one body kind, and the theme pick needs their samples.
  - Governing invariant: explainers stay as they are at `6a9c8d7`. That covers `tests/explainer-baseline.test.mjs` and `tests/fixtures/explainer-baseline.mjs:57` (the `explainerScenes` output), `script.schema.json`, the explainer example, the registry's explainer entries, and explainer frames. A report kind enters the kit only through its `report:<kind>` approval of a sample rendered in the report themes. A report renders and is probed with the picked report theme.
  - Sibling surfaces:
    - `bin/explainer-scenes.mjs`;
    - `src/kit/render/Explainer.tsx` (`:61`, `:85`);
    - `bin/check-rules.mjs` (`:191`, `:316`, `:373`), the probe and contact-sheet consumers of `explainerScenes`;
    - `src/kit/render/registry.ts`;
    - `src/kit/gallery/{entry.tsx,components.tsx,catalog.ts,catalog-rules.ts}`;
    - `bin/{gallery.mjs,gallery-page.mjs,gallery-approvals.mjs,scene-timing.mjs,script-schema.mjs,kit.mjs}`;
    - `src/kit/{theme.ts,presets.ts}`.
  - **Stage 1, the candidate commit.** The report view approves nothing, and every test is green at its head.
    - **Themes.**
      - `themes` gains `report-light` and `report-dark`: Onda's 12 `Brand` slots, with the shared `canvas`, `safeArea`, `type`, `spacing` and `motion`.
      - The two have visibly different grounds, light and dark. Neither copies `light`'s palette, and both suit business reports.
      - `PRESETS.report.themeCandidates` becomes `['report-light', 'report-dark']`.
      - `PICKS` gains nothing, so `themeFor('report')` still throws.
    - **`Cover`.**
      - A new `src/kit/scenes/Cover.tsx` takes `{title, subject, period}` and draws them on three lines, in the title, heading and body sizes, inside `TEXT_BOX`.
      - It has the same header source notice as the other scenes. With no Onda code copied, that is `Only the choreography comes from the source above, no code`.
      - It is added to `SCENE_FILES` (`tests/scenes.test.mjs:423`), so the notice and `FORBIDDEN` rules at `:540–569` read it.
      - The report schema refuses `image` on a `cover` scene, at that scene's `image`. A cover has no image layout.
      - `bin/scene-timing.mjs` gains `cover` in `MIN_SCENE_FRAMES` and `ENTRANCE_FRAMES`, equal to `hook`'s.
    - **The report props seam.**
      - One function in `bin/explainer-scenes.mjs` builds report scene props. `explainerScenes(script, timeline, items)` applies it only when `script.preset === "report"`. A report `key-number` `{figure, label}` becomes `{display: items[figure].display, label}`, and other report contents pass unchanged.
      - For explainers, the third argument is ignored and the output equals `6a9c8d7`'s. The baseline pin proves this.
      - `Explainer.tsx` passes the items that the data module resolves from the script and the `tables` input prop. The probe and contact-sheet calls in `check-rules.mjs` pass the same items.
    - **Registry.**
      - `components.tsx` exports `components = {explainer, report}`. The explainer map holds today's entries. The report map holds `cover: Cover`, and `'key-number': KeyNumber`, `summary: Summary` and `'end-card': EndCard`, the same imported identifiers as the explainer map's entries.
      - `registry.ts` entries become `'<kind>': components.explainer['<id>']` for every explainer catalog candidate, in catalog order, plus `'cover': components.report['cover']`. The shared kinds keep one entry each, which points at the explainer map, so explainers render the same function objects as today.
      - A new textual test reads `components.tsx` and `registry.ts`. For every report candidate, the identifier in the report map entry equals the identifier that the registry entry resolves to through the map it names. So a report renders exactly the component that the report gallery showed.
    - **Gallery, per preset.** These close the #966 comments' four gaps and the catalog gap.
      - **Catalog.** `catalogs.report` holds `cover`, `key-number`, `summary` and `end-card`.
        - Samples: `max` and `min` for each kind; `image` (with `sample.png`) for `key-number`, `summary` and `end-card`; and for `key-number`, `long`, whose `display` is `-1234567.8万元`, 12 code points.
        - Each report sample's `content` is the component's props.
      - **`catalog-rules.ts`.** `validateCatalog(candidates, preset)` checks each sample with that preset's props schema.
        - The explainer schema is today's `contentSchema(kind)` and `KINDS`.
        - The report schema is strict:
          - `cover` `{title 1–16, subject 1–12, period 1–12}` code points;
          - `key-number` `{display 1–12, label 1–12}`;
          - `summary` and `end-card`, the explainer's content schemas.
        - It refuses, with today's `kit gallery: <id>/<sample>: content: <path>: <message>` or `kind is not a scene kind` form:
          - a 13-code-point `display`;
          - an explainer `{value, label}` key-number in the report catalog;
          - a `cover` candidate in the explainer catalog.
      - **`entry.tsx`, `components.tsx`.**
        - `components` becomes `{explainer, report}`, one map per preset.
        - The gallery's input props become `{preset, candidate, sample, theme}` (`bin/gallery.mjs:102`, `:133`; the catalog check at `:189` gets the preset).
        - `resolveSample` and `checkComponents` use that preset's catalog and map.
        - The in-image fixtures under `tests/render/fixtures/gallery/` move to the new export shapes, as declared updates.
      - **`bin/gallery-page.mjs:123,127`.** The title and `h1` say `Explainer kit gallery` or `Report kit gallery`, by preset.
    - **Example and `new`.**
      - `examples/report/` holds `script.json` (`preset: "report"`, using the four candidates) and its committed `data/<table>.json`. `examples` joins `NOT_COPIED` (`bin/kit.mjs:28`).
      - `new` gains `options: ["preset"]`. Its usage becomes `node /opt/remotion-template/bin/kit.mjs new <name> [--preset report]`.
        - `--preset report` copies the template as today, then writes the example's `script.json` and `data/`.
        - No option, or `--preset explainer`, gives a project whose files equal today's, byte for byte. From stage 2 the project also has `report.schema.json`, copied as `script.schema.json` is.
        - Any other value is a usage error, exit 2, as `bin/gallery.mjs:224–226` does. It writes one stderr line, prefixed like the command's other refusals, with the value and `report`.
  - **The user's review.** In the workspace image built from the stage-1 commit:
    - `node bin/gallery.mjs --out <dir> --preset report` renders every report sample in both theme candidates, and every item has empty `violations`.
    - The orchestrator gives the user the page. The user records a decision for each `report:<kind>` and one `report:theme` pick in the page's decisions file, whose `page` digest ties it to the run.
    - A dropped kind goes back to stage 1 as a revision, with a new gallery run. All four kinds must be approved, or the batch cannot merge.
  - **Stage 2, the approval commit.**
    - It holds:
      - the export, `gallery/exports/<date>-report-batch-a.json`, committed byte-identical;
      - the `report:` entries and `report:theme` in `gallery/approvals.json`;
      - `themeCandidates` set to `[pick]`, the other report theme deleted from `themes`, and `PICKS.report` set to the pick;
      - `REPORT_KINDS` equal to `["cover", "key-number", "summary", "end-card"]`, all approved kinds in `REPORT_CANDIDATES` order;
      - the committed `report.schema.json`;
      - the example, using every approved image-free report kind.
    - The stage-2 tests below are committed only in this commit. Their red run is shown locally: the stage-2 test files applied to the stage-1 head, without the export and its code changes. They are green at the stage-2 head.
  - **Tests, stage 1.** Each new test is red at `6a9c8d7`, or declared a characterization test:
    - **`explainerScenes`.** For `tests/fixtures/report/fixture.mjs` with a `key-number` on an item displaying `12345元` and labelled `销售额`, the scene's content is `{display: "12345元", label: "销售额"}`. Red: at the base it is `{figure, label}`.
    - **In-image `tests/render/report-props.test.mjs`.**
      - The report `key-number` from that props seam marks the number text `12345元` at frames 0, ⌊E/2⌋ and E.
      - `Cover` `{title: "销售部第三季度工作汇报", subject: "销售部", period: "2026年第三季度"}` marks exactly those three texts at frames E and exit, inside `TEXT_BOX`, with `violations` empty. Red: no `Cover` at the base.
    - **Catalog checks.** The three refusals above, and the report catalog accepted. Red: `validateCatalog` takes no preset.
    - **Gallery page.** `Report kit gallery` for a report export. Red: hardcoded at the base.
    - **Newest export per preset.** A temporary root, like `pickRoot` (`tests/registry-approvals.test.mjs:115–126`), with an explainer export and a newer report export. The explainer row binds its own newest export. Red: the base takes the newest of all.
    - **Registry import binding.** The textual test above.
    - **`new --preset report`.**
      - The project's `script.json` and `data/` equal `examples/report/`'s.
      - `--preset course` exits 2 with the stderr line.
      - No option gives today's explainer example byte for byte (characterization).
      - `examples/` is not copied.
    - **Cover image.** A report with an `image` on its cover is refused at the cover scene with `image is not allowed (limit unknown key)`, in the `<where>: <field> is not allowed (limit unknown key)` form that `tests/report-schema.test.mjs:565` shows. It is tested with a test kind set, as that file does.
    - **Characterization:** a report holding an unapproved candidate fails (`tests/report-schema.test.mjs:786–807`, green at the base and kept).
  - **Tests, stage 2** (committed in the approval commit; red against the stage-1 head as above):
    - **`themeFor('report')`** is the pick, and `themes` holds `light` and the pick.
    - **The report row's approved-set binding.** The schema's report kinds, the registry's report kinds, the JSON Schema's report branch and the example's kinds equal the approved set. For each kind in turn, the binding computed against a temporary root whose approvals mark that kind `drop` fails with exactly `<surface> has extra <kind>` for each of the four surfaces, in `differences()` form (`tests/registry-approvals.test.mjs:100–107`). This proves that the binding notices a drop; the kit's files do not change.
    - **The example.** `new --preset report` validates unchanged with its `data/`, and uses every approved image-free report kind.
  - **Declared updates to existing tests.** No other existing assertion changes.
    - Stage 1:
      - `tests/registry-approvals.test.mjs`:
        - `REPORT_ROW` (`:218–245`) keeps: no `report:` entry; `themeFor('report')` throws; `REPORT_KINDS` empty; no `report.schema.json`; `cover` absent from `LIMITS.content` and `script.schema.json`. It drops "no report kind in the registry".
        - The `PRESETS` deepEqual (`:249–254`) and `catalogs.report` (`:260`) take the candidates.
        - The registry literal (`:130–134`) and the approved-set registry surface (`:165`) compare explainer entries only.
        - The import pin (`:132`) and the entry pin (`:133`) take the `components.explainer[...]` form plus `cover`.
      - `tests/scene-timing.test.mjs:83–87` and `:255–266` (`cover` now has timing).
      - `tests/check-rules.test.mjs:1059`.
      - `tests/report-wiring.test.mjs:275`, `:279`.
      - `tests/scenes.test.mjs:528–531` (fourteen scene files) and `SCENE_FILES` (`:423`).
      - `tests/gallery-approvals.test.mjs:287` and `tests/gallery.test.mjs:300`. The production table now has report candidates, so each refusal is shown with a test table or catalog.
      - `tests/kit-data.test.mjs:420`, the `new` usage line.
      - `tests/kit.test.mjs:167–171`, the copied set.
      - `tests/report-schema.test.mjs:140`: `maximalReport()` drops the cover's `image`, so `:262`, `:538` and `:621–627`, which build on it, keep their assertions.
      - `tests/render/scenes.test.mjs`. It gains report-theme coverage of the four kinds; its explainer cases are unchanged.
    - Stage 2. Each replacement still covers the no-theme or not-approved branch, through a test preset table or kind set:
      - `tests/theme.test.mjs:104`;
      - `tests/check-rules.test.mjs:671–676`, `:1023`, `:1030`, `:1034`;
      - `tests/report-wiring.test.mjs:171`, `:443`;
      - `tests/report-schema.test.mjs:186`;
      - the stage-1 `REPORT_ROW` block, replaced by the binding.
  - **Risk packs**, each mapped to evidence:
    - **Explainer regression:** `explainer-baseline.test.mjs`, the unchanged `script.schema.json`, and the frame differential below.
    - **Approval-gate integrity:** the approved-set binding, the drop test and the registry import binding.
    - **Display fidelity:** the `explainerScenes` and `12345元` tests.
    - **Layout bounds:** gallery items probe clean at the `max`, `long` and `image` samples.
    - **Option handling in `new`:** the `new` tests.
    - **Not selected:**
      - Security and auth: no network or input surface beyond a CLI option.
      - Migration: no stored data.
  - **Explainer frames unchanged.** This is the orchestrator's differential, recorded in the PR, not a committed test. In one image built from the PR head, take render stills of every explainer catalog sample in `light` at its probe frames:
    - from the `6a9c8d7` tree, through its own gallery entry with `{candidate, sample, theme}`;
    - from the head tree, with `{preset: "explainer", candidate, sample, theme}`.
      Every pair must be byte-equal (`cmp`).
  - **Verification.**
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root, and `./tests/test-project-structure.sh`.
    - In the workspace image built from each stage's commit, `node --test --test-concurrency=1 "tests/render/*.test.mjs"`.
    - In stage 2, in a scratch directory of that image:
      - run `new r --preset report`;
      - generate tone WAVs with ffmpeg `lavfi` for the stems `voice` lists, as `tests/timeline.test.mjs` makes them, then run `voice-import`;
      - run `timeline`, `check` (`status` reports the check passed), and `render` (`status` reports the MP4 published).
        Each exits 0, with no edit to `script.json`. The render is probed with the picked theme. `data` is not run, because the example ships its tables.
    - The PR records the image digests, each file's test count against a `6a9c8d7` baseline, the gallery page digest and the user's decisions file.
  - **Non-goals:**
    - the other report kinds (#967–#970);
    - `figures.json` (5.3);
    - the report check rules (5.1);
    - `report-kit.md` (6.2);
    - an image layout for `cover`.
  - **Residual risk.** Approvals bind export digests, not source. The registry import binding is the only link from a reviewed component to the rendered one, as for the explainer.
  - **Amendment (2026-12-04, done).** OCU PR 291 merged as `1297e22`. Its reviewed head is `91767bb`; the candidate commit is `f7c0175` and the approval commit `91767bb`.
    - **The user's review.** On the stage-1 report gallery (page `2be8cced2b458ace5bb9057a3aa9bc91defb4f54499b703c6588c25e8186a1d7`, 26 items, every `violations` empty), the user approved `report:cover`, `report:key-number`, `report:summary` and `report:end-card`, and picked `report-light`. The decisions file is committed byte-identical as `gallery/exports/2026-12-04-report-batch-a.json` (sha256 `f3aeef62c9258ddd3f71030cd889c578656c12a00065e1160309af2825936f78`).
    - **Images.** Stage 1 `open-computer-use:wip966` `sha256:7077fd07…3dc`; stage 2 `open-computer-use:wip966b` `sha256:1332baa1…22ea`.
    - **Evidence.**
      - Node tests 885/885 at stage 1 and 887/887 at stage 2 (base 873).
      - The red runs: 18 fail at `6a9c8d7`, 9 fail for the stage-2 tests on `f7c0175`.
      - The explainer frame differential: 132 stills, all byte-equal.
      - In-image end to end: `new r --preset report`, 18 tone stems, `timeline` 2299 frames, `check` passed, `render` published. Frame 60's ground is `#F3F5F8`, report-light's.
    - **CI.** GitHub Actions has not triggered on OCU pull requests since 2026-11-23. A Linux replica of `template-tests` (ubuntu 24.04, Node 22.23.2, ffmpeg 6.1.1, openpyxl 3.1.5, `npm ci`) ran in its place: 887 tests, 883 pass, 0 fail, 4 skip. The skipped names were not kept.
    - **Deviations.**
      - The props seam applies only when `items` is passed. Callers that read only frames, images or timing leave it out.
      - `reportPropsSchema` lives in `bin/script-schema.mjs`.
      - `kit.mjs` keeps a `TEMPLATE_PRESET` literal.
      - An absent `preset` means explainer.
      - The `trackedKinds` regex in `tests/render/{check,explainer}.test.mjs` accepts the new registry form.
      - Stage 2 adds the `picks` test seam (`themeFor`, `themeRule`, `runChecks`). Production callers pass none.
      - Edits that `themeCandidates = [pick]` forces: the `PRESETS` literal, and the `REPORT_THEMES` assertions.
      - "Newest export per preset" is a characterization test, because its selection rule lives in the test helper.
    - **Review.** Round 1 had three seats (correctness; test-evidence+spec-compliance; invariant-state). It was clean with one P3, the characterization relabel above. The notes carried into task 4.3:
      - The report row does not bind the newest report export against the real tree.
      - No committed test shows that probe targets receive report props.
      - `Cover.tsx` is not in `CHOREOGRAPHY`.

- [x] 4.3 Batch B: `kpi-grid`, `target-progress` and `share`. Verify that the gate tests are green with the batch's approvals, and run the render tests of the three kinds.

  **Task 4.3 required evidence** (issue #967; authoritative where it is more specific than the bullet above). Line references are OCU `remotion-template` at `1297e22`.
  - **Triage.** Feature, fixture level expanded as the group declares. One OCU PR in `remotion-template` with two commits, as in task 4.2:
    - the candidate commit (stage 1), where no new kind is usable in a report;
    - the approval commit (stage 2), made after the user's gallery review.
  - **Governing invariant.**
    - A report kind enters the kit only through its `report:<kind>` approval of a sample rendered in `report-light`. The approved-set binding (`tests/registry-approvals.test.mjs:364–392`) holds at both heads.
    - A report figure reaches the screen exactly as the data module displays it (`items[id].display`), and a `target-progress` percent exactly as `resolveProgress` (`bin/report-data.mjs:510`) displays it. No second computation of either.
    - Explainers stay as at `1297e22`: `explainer-baseline`, `script.schema.json`, the explainer registry entries and explainer frames.
    - Batch A's four kinds draw exactly as at `1297e22`: `Cover.tsx`, `KeyNumber.tsx`, `Summary.tsx` and `EndCard.tsx` are not changed.
  - **Sibling surfaces.**
    - `bin/explainer-scenes.mjs` (`reportContent`, `:186–195`);
    - `bin/script-schema.mjs` (`REPORT_PROPS` `:437–442`, `scene()` `:262–265`, `REPORT_KINDS` `:113`);
    - `bin/scene-timing.mjs`;
    - `src/kit/gallery/{catalog.ts,components.tsx}`;
    - `src/kit/render/registry.ts`;
    - `bin/check-rules.mjs` (the probe and contact sheet, through `explainerScenes` with items);
    - `report.schema.json`;
    - `examples/report/`.
  - **Layouts.** No image layout. Each layout is sized from its tightest case: a 12-code-point `display` (`FIGURE_LIMIT`) at the kind's maximum count. The fit uses `fit(px, size) = ⌊px / size⌋ − 2` in `TEXT_BOX` (1728 × 784), with the theme sizes title 96, heading 64, body 48 and caption 36.
    - **Images refused.** `kpi-grid`, `target-progress` and `share` refuse `image` the way `cover` does: `<where>: image is not allowed (limit unknown key)`. Three or four cards across hold at most `fit(≈410, body)` = 6 code points, and a 1024-px text box beside an image cannot hold the rows below.
    - **`kpi-grid`.** One row per item (2–4), stacked top to bottom.
      - Each row has a left column 480 px wide holding the item's `label` at body (fit 8, the `label` limit).
      - The right column is 1200 px wide, after a 48-px gap. It holds the figure's `display` at heading on one line (fit 16). Below it, when `compare` is present, are two caption `Lines` on one row: the compare item's `label` in a 504-px box (fit 12) and its `display` in a 504-px box (fit 12), with a 24-px gap. That makes 1032 px, within 1200.
      - The compare `display` is drawn verbatim. Its sign is the only direction mark: no arrow, no colour by sign, and no added text.
      - Height, with line height 1.4: a row is 89.6 + 50.4 = 140 px. Four rows with 48-px gaps take 704 of 784.
    - **`target-progress`.**
      - The `label` sits at heading (fit 25), and below it the percent at title (fit 16).
      - Next comes a track 24 px high, spanning `TEXT_BOX` from x 96 to 1824. It is `brand.surface2`, and its fill is `brand.accent`, starting at x 96 and covering `clamp(actual.value / target.value, 0, 1)` of the track. A non-finite ratio fills nothing.
      - Below the track are two columns of 840 px: the actual on the left and the target on the right. Each column has the item's `label` and its `display` on two body lines (fit 15).
      - Over 100%, the fill is full and the percent text is the real one, for example `106.4%`.
      - Height: 89.6 + 134.4 + 24 + 2 × 67.2, plus three 48-px gaps, is 526.4 of 784.
    - **`share`.**
      - The `title` sits at heading on its own row (fit 25), and the whole's `display` at heading on the next row (fit 25). They are two `Lines`, and two 12-code-point boxes do not fit side by side at heading (2 × 14 × 64 = 1792 > 1728).
      - Then comes one row per part (2–5):
        - the part's item `label` (up to 12) at caption, in a 504-px column at x 96 (fit 12);
        - a track 24 px high from x 624 to 1296, in `brand.surface2`, vertically centred on the row, whose `brand.accent` fill starts at x 624 and covers `clamp(part.value / whole.value, 0, 1)` of it, and is empty when `whole.value ≤ 0` or the ratio is not finite;
        - the part's `display` at caption, in a 504-px column at x 1320 (fit 12).

        The columns are separated by 24-px gaps.

      - No part percent is computed or drawn: the spec and `figures.json` have none.
      - Parts that exceed the whole are task 5.1's check. Until then each row is clamped and stays in bounds.
      - Height: 2 × 89.6 + 5 × 50.4 plus six 24-px gaps is 575.2 of 784.

    - **Rules for every layout.**
      - Every marked text lies inside `TEXT_BOX`. No probe rule bounds `TEXT_BOX`, so the render tests assert it.
      - The source notice, `Only the choreography comes from the source above, no code`, is required.
      - Every `FORBIDDEN` and `FORBIDDEN_PATTERNS` rule holds (`tests/scenes.test.mjs:473–507`), including no `<svg` outside `Chart.tsx`.
      - `layout.tsx` (sha256-pinned) is not changed.
      - Colours come only from brand slots.
      - Each new file's header records its arithmetic, as `KeyNumber.tsx` does. If the implementer finds a number above wrong, it stops and reports rather than shrinking text.
      - Each new file's line 3 names an Onda registry component that exists at Onda `3c814051269597b31fee1603bef7ccfb93d091b6`, as `Cover.tsx` does. The PR lists the three paths.

  - **Report props.** `reportContent` builds them from the script content and the resolved items, and throws, naming the scene, for an item the items lack:
    - `kpi-grid`: `{items: [{label, display, compare?: {label, display}}]}`. Each `label` is the content's. `display` is `items[figure].display`. `compare` takes the compare item's own `label` and `display`.
    - `target-progress`: `{label, percent, actual: {label, display, value}, target: {label, display, value}}`. `percent` is `resolveProgress(actual, target, items).display`, imported from `bin/report-data.mjs`, not recomputed.
    - `share`: `{title, whole: {display, value}, parts: [{label, display, value}]}`, in the script's part order.
    - `REPORT_PROPS` gains the three kinds as strict schemas:
      - every `display` and `percent` up to `FIGURE_LIMIT` code points;
      - the `kpi-grid` `label` up to 8;
      - item labels up to `LIMITS.report.label` (12);
      - the `share` `title` up to 12;
      - the item counts of `LIMITS.report.content`;
      - each `value` a finite number.
  - **Timing.** The three kinds gain `MIN_SCENE_FRAMES` 60 and `ENTRANCE_FRAMES` 15, the values `cover` and the other text kinds use. Each component's entrance stagger settles within 15 frames.
  - **Stage 1, the candidate commit.** No new kind is usable in a report, and every test is green at its head.
    - It adds:
      - `src/kit/scenes/{KpiGrid,TargetProgress,Share}.tsx`, added to `SCENE_FILES` (`tests/scenes.test.mjs:424`; the count at `:531` becomes 17);
      - the three components in `components.report`;
      - `catalogs.report` candidates in `REPORT_CANDIDATES` order;
      - the props seam;
      - `REPORT_PROPS`;
      - the image refusal;
      - the timing.
    - `registry.ts`, `REPORT_KINDS`, `report.schema.json`, `approvals.json` and the example do not change. A registry entry or a kind for an unapproved candidate would break the approved-set binding.
    - The registry import-binding test is `tests/registry-approvals.test.mjs:428–450`. In it, `:440` becomes the seven candidate ids, and `:441` (every candidate is in the report map) stays. Only the loop at `:443` is filtered to the kinds that the registry names: a declared update. This is sound because `registryReportKinds` (`:312–320`) and the approved-set binding fail an approved kind that has no resolving entry (`the registry lacks <kind>`) and an entry for an unapproved one (`has extra <kind>`). At stage 2 the loop again covers all seven.
    - **Catalog samples.** All are in `report-light`, with no image samples. The edge cases are samples, so the user reviews them too: approvals bind export digests, not source, and a fix made after approval would ship unreviewed.
      - `kpi-grid`:
        - `max`: 4 items. Every `display` and every compare `display` is 12 code points, one compare negative (`-1234567.8万元` form). Every `label` is 8 Han and every compare label 12 Han.
        - `min`: 2 items without `compare`.
      - `target-progress`:
        - `max`: `label` 12 Han, 12-code-point actual and target displays, percent `100.7%`.
        - `min`.
        - `over`: percent `106.4%`, actual value above target.
        - `zero`: actual value 0, percent `0%`.
        - `negative`: a negative actual value, and the signed percent `resolveProgress` gives for it (for example −53 of 1000 gives `-5.3%`; a tiny negative rounds to `0%` and does not count).
      - `share`:
        - `max`: 5 parts, item labels 12 Han, 12-code-point displays.
        - `min`: 2 parts.
        - `over-whole`: one part's value above the whole's.
        - `whole-zero`: whole value 0.
        - `whole-negative`: whole value −1.
  - **The user's review.**
    - In the workspace image built from the stage-1 commit, `node bin/gallery.mjs --out <dir> --preset report` renders all seven report candidates in `report-light`, and every item has empty `violations`.
    - The page asks for a decision on each of the seven `report:<kind>`. Batch A's four are decided again, as the explainer batches did. The theme control stays at no pick and exports `theme: null`; `report:theme` is not recorded again.
    - Before the page goes to the user, the orchestrator shows that both a `theme: null` export and a `report-light` export of the seven approvals pass `loadApprovals` and the stage-2 binding. It does this in a temporary root with the stage-2 tests applied.
    - A dropped or redone new kind goes back to stage 1, with a new gallery run. All three new kinds must be approved, or the batch cannot merge.
    - A batch-A kind that is not approved again stops the batch, and the orchestrator reports it, because this task does not change batch A's files.
  - **Stage 2, the approval commit.**
    - The export, committed byte-identical as `gallery/exports/<date>-report-batch-b.json`.
    - The seven `report:` entries appended to `gallery/approvals.json`, linked to that export.
    - Registry entries `'kpi-grid'`, `'target-progress'` and `'share'`: `components.report[...]`.
    - `REPORT_KINDS` = `["cover", "kpi-grid", "target-progress", "share", "key-number", "summary", "end-card"]`, in `REPORT_CANDIDATES` order. `REPORT_APPROVED` in the binding test follows the approvals' insertion order instead: batch A's four, then the three.
    - The regenerated `report.schema.json`.
    - The example, using every approved image-free kind:
      - a quoted `销售计划` item in `万元` for `target-progress`;
      - `华南` and `华北` table items for a `share` of `sales`, whose parts sum to the whole (630 + 380 + 250 = 1260);
      - a `kpi-grid` comparing through `sales_growth` and `collection_pp`.

      Its end-to-end length stays inside `LENGTH_WINDOW`.

  - **Tests, stage 1.** Each new test is red at `1297e22`, or declared a characterization test.
    - **`explainerScenes` seam** (`tests/explainer-scenes.test.mjs`), for each kind from a fixture script and its items:
      - the exact props above;
      - a `target-progress` of actual 1064 and target 1000 gives `percent` `106.4%`, equal to `resolveProgress`'s `display`;
      - an item missing from the items throws, naming the scene.
    - **Probe targets get report props.**
      - Setup: `runChecks` with a stub probe, on a report fixture script holding a `key-number` and one scene of each new kind.
        - The script has no untimed kind (no `trend`), so `runChecks` reaches the probe stage.
        - Its data items give a target item and share parts in the whole's unit.
        - Report kinds are injected through the `reportKinds` seam, because the new kinds are unapproved at stage 1.
      - Assertions:
        - `reasons` is empty, and the stub was called once with one target per scene. This needs a `sheet` stub and stub files with voice stems, as `tests/check-rules.test.mjs:646–657` has.
        - Each target's `props.content` is the report props above, not `{figure, …}` or item ids.
    - **Image refusal.** For each of the three kinds, an `image` is refused at its scene with `image is not allowed (limit unknown key)`, tested with a test kind set as `tests/report-schema.test.mjs:563` does.
    - **Catalog.** The report catalog with the samples above is accepted. A 13-code-point `display` and a 9-character `kpi-grid` `label` are each refused in the `kit gallery: <id>/<sample>: content: <path>: <message>` form.
    - **In-image `tests/render/report-props.test.mjs`**, for each kind at `max`. Stage 1 does not register the new kinds, so they are rendered and probed through the gallery entry: `scene: "gallery-sample"` with `{preset: "report", candidate, sample, theme: "report-light"}`, as `tests/render/scenes.test.mjs:467–474` does. These cases need a bundle of `src/kit/gallery/entry.tsx`: either a second bundle in `report-props.test.mjs`, or the cases live in `tests/render/scenes.test.mjs`, which already bundles it.
      - every `display`, `label` and `percent` is marked verbatim and on one line, as the 4.1 tests read lines;
      - every marked text lies inside `TEXT_BOX`;
      - `violations` is empty at the three probe frames.
    - Further render cases, on the edge samples through the same entry. Pixels come from a `renderStill` at the last frame, with channel tolerance ±6 as in `tasks.md` task 4.1.
      - **The `target-progress` track's y.** It is halfway between the bottom of the percent's marked glyph box and the top of the actual `label`'s glyph box. That point lies inside the 24-px track.
      - **`target-progress` `over`.** `106.4%` is marked. At x 1820, the pixel is `brand.accent`.
      - **`target-progress` `zero` and `negative`.** The percent text is marked verbatim. At x 100, the pixel is `brand.surface2`.
      - **`share` `over-whole`, `whole-zero` and `whole-negative`.** Every marked text is inside `TEXT_BOX`, and `violations` is empty. A row's y is the centre of its part `label`'s glyph box.
        - `over-whole`: that part's pixel at x 1292 is `brand.accent`, and at x 1300 it is not.
        - `whole-zero` and `whole-negative`: every row's pixel at x 628 is `brand.surface2`.
    - **Batch A is unchanged.** `git diff 1297e22 -- remotion-template/src/kit/scenes/{Cover,KeyNumber,Summary,EndCard}.tsx` is empty, and batch A's gallery items have empty `violations`.
  - **Tests, stage 2** (committed in the approval commit; red against the stage-1 head):
    - **The approved-set binding.** The four surfaces equal the seven approved kinds, and the drop test covers each of the seven.
    - **The newest report export, against the real tree,** as the explainer row does at `tests/registry-approvals.test.mjs:239`. This is a characterization test. At the stage-1 head the newest report export is batch A's, whose decisions match `approvals.json`, so it is green there too.
    - **The example.** `new --preset report` validates unchanged with its `data/`, and its kinds equal the seven approved image-free kinds (`tests/kit.test.mjs:271–286`).
  - **Declared updates to existing tests.** No other existing assertion changes.
    - Stage 1:
      - `tests/scene-timing.test.mjs:83–87`, whose kinds list gains the three kinds at 60.
      - `tests/scene-timing.test.mjs:257–279` (including the messages at `:267` and `:275`), whose untimed kinds become `trend` then `ranking`, so the test still proves "first in playback order".
      - `tests/scenes.test.mjs:424`, `:531`, and the title at `:529`. `CHOREOGRAPHY` (`:428–436`) gains `Cover.tsx` and the three new files, so the notice test at `:619` reads them.
      - `tests/registry-approvals.test.mjs:404–414`: the `catalogs.report` literal becomes the seven, in `REPORT_CANDIDATES` order.
      - `tests/gallery.test.mjs:198–220`: `REPORT_SAMPLES` and the test name take the new candidates and samples.
      - `tests/explainer-scenes.test.mjs:319`: the module specifiers of `explainer-scenes.mjs` gain `./report-data.mjs`, which imports only `./escape-line.mjs`.
      - `tests/render/scenes.test.mjs:465`, the report catalog ids.
      - `tests/report-schema.test.mjs:132`: `maximalReport()` drops `image` on the three kinds, so the assertions built on it keep theirs.
      - The import-binding iteration above.
    - Stage 2:
      - `REPORT_APPROVED` (`tests/registry-approvals.test.mjs:307`), its comment, and the test title at `:365`;
      - `tests/registry-approvals.test.mjs:218–227`, the registry literal, which gains the three `components.report[...]` entries after `'cover'`;
      - `tests/kit.test.mjs:286`.
  - **Risk packs**, each mapped to evidence:
    - **Approval-gate integrity:** the binding, the drop test, the real-tree newest export, and the import binding.
    - **Display fidelity:** the seam tests, the probe-target test, and the marked-text tests.
    - **Layout bounds:** `TEXT_BOX` containment at `max`, and the over-100%, zero, negative and over-whole cases.
    - **Explainer and batch-A regression:** `explainer-baseline`, the unchanged batch-A files, and the characterization probe.
    - **Not selected:**
      - Security: no new input surface.
      - Migration: no stored data.
  - **Verification.**
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root, and `./tests/test-project-structure.sh`.
    - In the workspace image of each stage's commit, `node --test --test-concurrency=1 "tests/render/*.test.mjs"`.
    - In stage 2, the in-image end to end of task 4.2: `new r --preset report`, then tone WAVs, `voice-import`, `timeline`, `check` passed and `render` published, with no edit to `script.json`.
    - The CI stand-in, while Actions does not trigger, is the Linux replica of `template-tests`. It writes its TAP log to the mounted directory, lists every skipped test by name, and fails when it runs 0 tests.
    - The PR records:
      - the image digests;
      - each file's test count against the `1297e22` baseline;
      - the gallery page digest;
      - the user's decisions file.
  - **Non-goals:**
    - the report check rules: parts over the whole, units of `target-progress` and series (5.1);
    - `figures.json` (5.3);
    - batches C–E;
    - an image layout for these kinds;
    - a share percent.
  - **Residual risk.**
    - Approvals bind export digests, not source.
    - Until task 5.1, a `share` whose parts exceed the whole and a `target-progress` with mixed units render, in bounds, without being refused.
  - **Amendment (2026-12-05, done).** OCU PR 292 merged as `f0460ca`. Its reviewed head is `3926403`; the candidate commit is `0050cf7` and the approval commit `3926403`.
    - **The user's review.**
      - The page was the stage-1 report gallery: page `4c47ca6e37540484f1372a5873eb1a29a8775f7d690597668c3ff5e7ba90f1a4`, 25 items, every `violations` empty.
      - The user approved all seven `report:<kind>`.
      - The export's `theme` is `report-light`, not the `null` this task expected. It is batch A's pick, so `report:theme` is not recorded again.
      - The decisions file is committed byte-identical as `gallery/exports/2026-12-05-report-batch-b.json` (sha256 `9f344ee70eb4bb88fd851e1cacceccb021188c624e1fe5e85e64e2f6ad978d19`).
    - **Images.** Stage 1 `open-computer-use:wip967` `sha256:07aef40d…fa2c`; stage 2 `open-computer-use:wip967b` `sha256:c063f8ea…b532`.
    - **Evidence.**
      - Node tests: 897/897 at stage 1 and 898/898 at stage 2 (base 887).
      - Red runs: 18 fail at `1297e22`, and the batch-B render cases fail 6/6. The stage-2 tests fail 5 on `0050cf7`.
      - In-image render tests per file are identical to `1297e22`, except `scenes` (18 → 21). The known failures are music ×5 without its mount (5/5 alone) and probe ×1 (SIGTERM).
      - In-image end to end: `new r --preset report`, 27 tone stems, `timeline` 3371 frames, `check` passed, `render` published (112.4 s).
    - **CI.** The Linux replica of `template-tests` ran 898 tests: 894 pass, 0 fail, 4 skip. The four skipped tests are root mode-000 cases, named in the PR.
    - **Deviations.**
      - Stage 1 filtered the import-binding loop to the kinds the registry names; stage 2 removed the filter.
      - The stage-2 test "the approved set … each equal A" is green at stage 1, because it compares the surfaces with the current approvals. The red for the seven kinds comes from "approves exactly" and the drop test.
      - The probe-target test writes its files under its temporary root, because the hash stage reads the tables again.
      - Visual choices this task left open: a 4-px track radius, the kpi label and figure aligned on their baseline, and `brand.dim` for compare items and side labels.
    - **Review.** Round 1 had three seats and was clean. The one P2 was the PR body, which still described stage 1; it was rewritten before merge. A note, not a defect: the `target-progress` `over` pixel test proves the fill reaches x 1820, not that it stops at the track's end, which `filled`'s clamp guarantees. The `share` `over-whole` test does prove its stop.

- [x] 4.4 Batch C: `trend`, `ranking` and the report `chart`. Verify that the gate tests are green, and run render tests that include the trend-from-a-table-column scenario.

  **Task 4.4 required evidence** (issue #968; authoritative where it is more specific than the bullet above). Line references are OCU `remotion-template` at `f0460ca`.
  - **Triage.** Feature, fixture level expanded as the group declares. One OCU PR in `remotion-template` with two commits, as in tasks 4.2 and 4.3:
    - the candidate commit (stage 1), where no new kind is usable in a report;
    - the approval commit (stage 2), made after the user's gallery review.
  - **Governing invariant.**
    - A report kind enters the kit only through its `report:<kind>` approval of a sample rendered in `report-light`. The approved-set binding holds at both heads.
    - Every point a series scene shows is drawn exactly as `resolveSeries` (`bin/report-data.mjs:450–488`) displays it. Nothing computes a point a second time.
    - Explainers stay as at `f0460ca`. That covers `explainer-baseline`, `script.schema.json`, the explainer registry entries and every explainer frame. `Chart.tsx` changes (below), so the explainer frame differential is required.
    - Batches A and B draw exactly as at `f0460ca`. No scene file other than `Chart.tsx` changes.
  - **Layout decisions** (this task settles design.md's "Report chart heights, point labels and number breaks"; recorded in Decision 7):
    - **One component.** `trend`, `ranking` and the report `chart` all render through `Chart.tsx`. No new scene file, and no second `<svg`.
      - `components.report` maps `trend`, `ranking` and `chart` to the same `Chart` identifier.
      - The registry gains `'trend': components.report['trend']` and `'ranking': components.report['ranking']` at stage 2. `'chart'` stays `components.explainer['chart']`, the shared entry.
    - **No image.** A report scene of these three kinds refuses `image`, as the cover and batch B do.
      - `trend` and `ranking` are report-only kinds, so they join `NO_IMAGE_KINDS` (`bin/script-schema.mjs:264`).
      - `chart` is shared. The explainer builds its scenes through the same `scene()` (`:314`), so `chart` must not join `NO_IMAGE_KINDS`. `reportScene` (`:482–483`) drops `image` for the report `chart` alone. The explainer `chart`, `script.schema.json` and `explainer-baseline` keep their image.
      - `Chart`'s `Stacked` layout (beside an image) is therefore never used by a report.
    - **Highlight.** `Chart`'s content gains an optional `highlight`, a point index.
      - With it, in bars, the highlighted point's bar and value take `brand.accent`, and every other bar takes `brand.dim` with its value in `brand.text`. This holds whatever the values are.
      - With it, in a line, the highlighted point's value takes `brand.accent` and the other values keep `brand.text`.
      - Without it, `Chart` draws exactly as at `f0460ca`: the largest positive bar is highlighted, and a line highlights no value.
      - Explainer props never carry `highlight`: the explainer `chart` schema stays strict and unchanged.
    - **Props, built by `reportContent` from `resolveSeries`'s points.** Each point is `{label, display, value}`.
      - `trend`: `{type, title, points, highlight: points.length − 1}`. The latest point is the last one in series order.
      - `ranking`: `{type: "bar", title, points}`, with the points sorted by `value`, descending. The sort is stable, so ties keep series order. The largest is then the first point and is highlighted by default.
      - `chart`: `{type, title, points}`.
    - **Tables reach the seam.** `explainerScenes(script, timeline, items, tables)` passes `tables` to `reportContent`. This is the one signature change. The callers that pass `items` now pass `tables` too:
      - `bin/check-rules.mjs:318`, through `probeRule`'s options (`:311`), and `:375`, from the check state's tables;
      - `src/kit/render/Explainer.tsx:63`, through `ExplainerBody`'s props from `playbackProps`.

      Inside `reportContent`, which runs only when items are passed, a table series with no tables throws, naming the scene and the field. Callers that pass no items keep working on report scripts: `bin/render.mjs:72`, `bin/check-rules.mjs:159`, `:192` and `:244`, `bin/project-hash.mjs:32`, and `tests/report-wiring.test.mjs:255`.

    - **Fit by validation** (the arithmetic uses `fit(px, size) = ⌊px / size⌋ − 2`, with body 48, caption 36 and heading 64, in `TEXT_BOX` 1728 × 784):
      - Every series point's label is at most 6 code points: `Chart`'s `LABEL`, one line at body in bars.
      - A bar display is at most 12 code points (`FIGURE_LIMIT`), which `Chart`'s `REPORT_VALUE` box holds on one line.
      - A line of n points has columns of 1728 / n px, so each point must fit its column:
        - its label is at most `min(6, fit(1728/n, caption))` code points;
        - its display is at most `min(12, fit(1728/n, caption))` code points.

        | n       | 2   | 3   | 4   | 5   | 6   | 7   | 8   |
        | ------- | --- | --- | --- | --- | --- | --- | --- |
        | display | 12  | 12  | 10  | 7   | 6   | 4   | 4   |
        | label   | 6   | 6   | 6   | 6   | 6   | 4   | 4   |

        So no figure breaks between its digits, and the line keeps one value line and one label line.

      - Heights:
        - 8 bars: 89.6 + 32 + 8 × 67.2 + 7 × 16 = 771.2 of 784.
        - A line: 89.6 + 32 + 50.4 + 16 + 408 + 16 + 16 + 50.4 = 678.4 of 784.
      - **The rule measures what is drawn:** the expanded label (placeholders filled, as `expandedCopy`, `bin/script-schema.mjs:738–747`, fills them) and the display.
        - It therefore runs in `validateScript` after placeholders expand, not in `series()`, whose `reads` check (`:797`) sees the raw item labels (`bin/report-data.mjs:341`).
        - So a raw label of `{sales_ly}` (10 code points), drawn as `1068万元` (6), passes. A short raw label whose expansion passes 6 is refused.
      - `validateScript` refuses a point that breaks these at `content.series[i]` (`content.points[i]` for `chart`), where `i` is the point's index in resolved order. That holds for a `{table, column, rows?}` series too, where the field is not a script path. The error object's `field` is exactly `content.series[i]` (or `content.points[i]`) and its `limit` exactly `<k> code points`. Existing tests compare whole error objects. One error per point: the label is checked first, then the display. The messages:
        - `<where>: content.series[i] label <label> is too long (limit 6 code points)`, whenever the limit is 6;
        - for a line whose label limit is under 6 (n of 7 or 8), `<where>: content.series[i] label <label> is too long for a line of <n> points (limit <k> code points)`;
        - `<where>: content.series[i] <display> is too long for a line of <n> points (limit <k> code points)`.
      - The same rule bounds `REPORT_PROPS` for the three kinds, so a gallery sample cannot pass with points that validation refuses.
      - One table in `bin/script-schema.mjs` holds the limits per n. A test derives it from `TEXT_BOX`'s width, the theme's caption size and `HANG`.

  - **Sibling surfaces.**
    - `bin/explainer-scenes.mjs` (`reportContent` `:201–239`, `explainerScenes` `:253`);
    - `bin/script-schema.mjs`:
      - `NO_IMAGE_KINDS` `:264`;
      - `REPORT_PROPS` `:449–471`;
      - `reportScene` `:482–483`;
      - `REPORT_KINDS` `:113`;
      - `series()` `:379–382`;
    - `bin/report-data.mjs` (`resolveSeries`, unchanged);
    - `bin/scene-timing.mjs`;
    - `bin/check-rules.mjs` (`:318`, `:375`);
    - `src/kit/render/Explainer.tsx` (`:63`);
    - `src/kit/scenes/Chart.tsx`;
    - `src/kit/gallery/{catalog.ts,components.tsx}`;
    - `src/kit/render/registry.ts`;
    - `report.schema.json`;
    - `examples/report/`.
  - **Timing.** `MIN_SCENE_FRAMES` and `ENTRANCE_FRAMES` gain `trend` and `ranking` at `chart`'s 60 and 15. `Chart` reads `chart`'s entrance under its own `KIND`, so a test asserts that the three kinds' values are equal.
  - **Samples.** All in `report-light`, with no image samples. Every sample's props pass `REPORT_PROPS`. Labels and displays reach their limits at `max`.
    - `trend`:
      - `bar-max`: 8 bars, labels of 6 code points, displays of 12. The latest point is not the largest.
      - `line-max`: 8 line points, labels and displays of 4 code points. The latest point is not the largest.
      - `line-6`: 6 line points, labels and displays of 6 code points.
      - `min`: 2 line points.
      - `bar-near`: 3 bars, values 980, 1000 and 990.
      - `negative`: bars of mixed sign, with the latest point negative.
    - `ranking`:
      - `max`: 8 points, labels of 6 code points, displays of 12;
      - `min`: 3 points;
      - `near`: values 1000, 990 and 980;
      - `negative`: values of mixed sign.
    - `chart`:
      - `bar-max`;
      - `line-max`: 8 points, of 4 code points;
      - `min`: 2 points;
      - `near`: bars, values 1000, 990 and 980.
  - **Stage 1, the candidate commit.**
    - The props, the validation rule, the `highlight`, the image refusal, the timing and the samples above.
    - `components.report` in `REPORT_CANDIDATES` order: cover, kpi-grid, target-progress, share, trend, ranking, key-number, chart, summary, end-card.
    - Unchanged: the registry, `REPORT_KINDS`, `report.schema.json`, `approvals.json` and the example.
    - `report.schema.json` stays byte-equal, because the new kinds are not approved. Its generator reads `REPORT_KINDS`, so the image refusal and the fit rule reach it only at stage 2.
  - **The user's review.**
    - In the workspace image built from the stage-1 commit, `node bin/gallery.mjs --out <dir> --preset report` renders all ten report candidates in `report-light`. Every item has empty `violations`.
    - The page asks for a decision on each of the ten `report:<kind>`. Batches A and B are decided again. The theme control stays at no pick; `report:theme` is not recorded again, whatever the export's `theme`.
    - Before the page goes to the user, the orchestrator shows that exports with `theme: null` and with `report-light`, each approving the ten, pass `loadApprovals`. It does this in a temporary root.
    - A dropped or redone new kind goes back to stage 1, with a new gallery run. All three must be approved, or the batch cannot merge. A batch-A or batch-B kind that is not approved again stops the batch.
  - **Stage 2, the approval commit.**
    - The export, committed byte-identical as `gallery/exports/<date>-report-batch-c.json`.
    - The ten `report:` entries appended to `gallery/approvals.json`, linked to it, in the export's order.
    - Registry entries `'trend'` and `'ranking'` (`components.report[...]`), after `'share'`.
    - `REPORT_KINDS` = `["cover", "kpi-grid", "target-progress", "share", "trend", "ranking", "key-number", "chart", "summary", "end-card"]`.
    - `REPORT_APPROVED` in insertion order: A's four, B's three, then `trend`, `ranking`, `chart`.
    - The regenerated `report.schema.json`.
    - The example, using every approved image-free kind:
      - a table `月度销售`, written by `kit data import` from a CSV the example does not ship, as `三季度销售.json` was. Its rows are `7月`, `8月` and `9月` in column `销售额`, at 400, 420 and 440, which sum to `sales` (1260).
      - a `trend` of type `line` over `{table: "月度销售", column: "销售额"}`;
      - a `ranking` over the items `[north, east, south]`;
      - a `chart` of type `bar` over `{table: "三季度销售", column: "完成率"}`.

      Its end-to-end length stays inside `LENGTH_WINDOW`.

  - **Tests, stage 1.** Each new test is red at `f0460ca`, or declared a characterization test.
    - **The seam** (`tests/explainer-scenes.test.mjs`):
      - the exact props of each kind, from an item list and from a table series;
      - the spec's "Trend from a table column": the fixture's `monthly` table gives points labelled `7月`, `8月` and `9月` with `highlight` 2;
      - `rows` order kept;
      - a ranking with a tie keeps series order;
      - a table series without tables throws, naming the scene.
    - **Validation** (`tests/report-schema.test.mjs`), each case with the exact message:
      - a 7-code-point point label is refused;
      - a placeholder label measured after expansion, both ways: `{sales_ly}`, drawn as `1068万元`, passes, and a short raw label that expands past 6 code points is refused;
      - at 8 line points, a 5-code-point display and a 5-code-point label are refused;
      - at 8 bar points, 12-code-point displays pass;
      - each row of the fit table holds at its limit and fails one past it, with the fit rule's message. The exception is displays at n of 2 and 3: their limit of 12 is the figure limit, and a 13-code-point display is refused earlier by the data module, with its own message. The test asserts that message there;
      - `image` is refused on all three kinds, in the no-image test at `tests/report-schema.test.mjs:617–632`;
      - the explainer `chart` still accepts an image, and its schema still refuses `highlight`.
    - **The fit table** is derived from `TEXT_BOX`, the theme's caption size and `HANG`.
    - **Probe targets get report props.** `runChecks` with a stub probe, as in task 4.3, on a report fixture script holding a `trend` over the `monthly` table, a `ranking` and a `chart`, with kinds injected through `reportKinds`. Each target's `props.content` is the props above, which proves the tables reach `reportContent` through the check.
    - **Catalog.** The report catalog with the samples above is accepted. These are refused in the `kit gallery: <id>/<sample>: content: <path>: <message>` form:
      - a `ranking` sample out of descending order;
      - a `trend` sample whose `highlight` is not the last index;
      - a line sample past the fit table.
    - **Timing.** `trend` and `ranking` equal `chart`'s 60 and 15.
    - **In-image render**, through the gallery entry as in task 4.3 (`scene: "gallery-sample"` with `{preset: "report", candidate, sample, theme: "report-light"}`). Pixels come from a `renderStill` at the last frame, at ±6 per channel.
      - At each kind's `max` samples, every label, display and title is marked verbatim, on one line, inside `TEXT_BOX`, and `violations` is empty at the three probe frames.
      - **Bars start at 0.**
        - Geometry, for the report bar layout without an image: the label box is (6 + 2) × 48 = 384, the gap 24, and the value box (12 + 2) × 48 = 672. So the track runs from x 504 to x 1128, and is 624 px long.
        - In `ranking` `near`, `chart` `near` and `trend` `bar-near`, the 980 bar's pixel at x 1100 is `brand.dim`. Its row's y is the centre of the point label's glyph box.
        - A bar axis starting at the smallest value would leave the track (`brand.surface2`) there.
      - **The latest point is highlighted.**
        - In `trend` `bar-near`, the 990 bar (latest) is `brand.accent` at x 1100, and the 1000 bar (largest) is `brand.dim` there.
        - In `trend` `line-max`, the last point's value glyph box holds pixels within ±6 of `brand.accent`. The largest point's value glyph box holds none.
      - **Descending order.** In `ranking` `max`, the displays' glyph boxes run top to bottom in descending value order.
      - **No overlap.** In `trend` and `chart` `line-max`, no two value glyph boxes overlap, and no two label glyph boxes do.
    - **The explainer frame differential.** Every explainer gallery still, and the explainer probe output, is byte-equal between images built from `f0460ca` and from the stage-1 commit. The PR records the count.
    - **Batches A and B unchanged.** `git diff f0460ca -- remotion-template/src/kit/scenes/` touches only `Chart.tsx`, and batches A and B's gallery items have empty `violations`.
  - **Tests, stage 2** (committed in the approval commit; red against the stage-1 head):
    - **The approved-set binding.** The surfaces equal the ten approved kinds, and the drop test covers each of the ten.
    - **The newest report export against the real tree** (characterization).
    - **The example.** `new --preset report` validates unchanged with its `data/`, and its kinds equal the ten approved image-free kinds.
    - **In-image trend from a table column, through the registry** (`tests/render/report-props.test.mjs`).
      - A report fixture project holds a `trend` of type `line` over `{table: "monthly", column: "销售额"}`.
      - It renders through the registry, not the gallery entry.
      - `7月`, `8月` and `9月`, and `400`, `420` and `440`, are marked verbatim.
      - `440`'s value glyph box holds `brand.accent` pixels.
  - **Declared updates to existing tests.** No other existing assertion changes.
    - Stage 1:
      - `tests/scenes.test.mjs:468–476`: `PRESERVED_4_4`'s `Chart.tsx` digest. This is justified by the explainer frame differential, as task 4.1's was.
      - Untimed kinds, now that `trend` and `ranking` are timed. Each test moves to another untimed kind (`table`, or a kind name no table holds) and still proves what it proved:
        - `tests/scene-timing.test.mjs:257–279`, including `:267` and `:275` (`:278`, `toString`, stays);
        - `tests/check-rules.test.mjs:1064–1066`;
        - `tests/report-wiring.test.mjs:270–281`.
      - `tests/fixtures/report/fixture.mjs`: `reportTimeline`'s untimed-kind mapping, and the default script's `trend`. The trend stays; only expectations that assumed it untimed move.
      - `tests/scene-timing.test.mjs:83–85`, the `MIN_SCENE_FRAMES` key set, gains `trend` and `ranking`.
      - `tests/explainer-scenes.test.mjs:~299` ("the report's other contents pass unchanged"): the three kinds leave its list. The module specifiers test changes only if `explainer-scenes.mjs` gains an import.
      - The callers of `explainerScenes` on `REPORT_12345`, whose `monthly` trend now needs tables, pass `tables`: `tests/explainer-scenes.test.mjs:292` and `tests/render/report-props.test.mjs:181` (`seamScene`).
      - `tests/report-schema.test.mjs`:
        - `NO_IMAGE` (`:~133`) gains the three kinds, so `maximalReport()` drops their image, and the no-image loop's contents (`:618–622`) gain a content for each.
        - The maximal `trend` (`:118` with the `han(12)` relabel at `:143`) is an 8-point line over 12-code-point labels with 5-code-point displays, which the fit rule refuses. The maximal report's `trend`, `ranking` and `chart` move to points at the fit rule's limits, and each keeps an item-list series of its maximum length, which `:638–662` (one over each list's limit, `:642`) relies on. That keeps "the maximal report passes" (`:268`) and the single-error loop over `REPORT_STRINGS` (`:535–548`) proving what they proved.
        - `:744` passes each kind over `["sales","sales_ly","plan"]`, and `去年同期销售额` is 7 code points. It moves to items whose labels are at most 6.
      - `tests/report-wiring.test.mjs:210`: its `trend` over `["sales","sales_ly"]` moves to labels of at most 6 code points.
      - `tests/render/scenes.test.mjs:510–520`: for `trend`, `ranking` and the report `chart`, the expected marked inputs are `stringsOf(item.content)` without the `type` string, which `Chart` never draws. `stringsOf` already leaves out the numbers `value` and `highlight`. The explainer helper `fieldValues` (`:144–148`) does not apply: it expects `formatCount` text, and a report point draws its `display`.
      - The `catalogs.report` literals: `tests/registry-approvals.test.mjs:420–428` and `ids` at `:455`, and the report ids at `tests/render/scenes.test.mjs:469`. `REPORT_SAMPLES` (`tests/gallery.test.mjs:199–207`) takes the new samples.
      - The import-binding loop (`tests/registry-approvals.test.mjs:447–462`) is filtered to the kinds the registry names, as in task 4.3 stage 1.
      - **The registry surface of the binding** (`registryReportKinds`, `:318–326`). It counts only entries that name `components.report`, and it is compared with the approved kinds that the explainer catalog does not hold.
        - A kind shared with the explainer (`key-number`, `summary`, `end-card`, `chart`) keeps its registry entry for the explainer whatever the report approvals say. So the registry is no gate for it.
        - Without this change, stage 1's `components.report.chart` makes the registry "have extra chart".
        - The import binding still proves a shared kind's identity.
        - The drop test expects a dropped shared kind to be extra on the other surfaces only, and a dropped report-only kind on all four.
    - Stage 2:
      - `REPORT_APPROVED`, its comment and the report row's titles;
      - the registry literal (`:220–232`), which gains `'trend'` and `'ranking'` after `'share'`;
      - the import-binding loop, back to all ten;
      - `tests/kit.test.mjs:287`.
  - **Risk packs**, each mapped to evidence:
    - **Approval-gate integrity:** the binding, the drop test, the real-tree newest export and the import binding.
    - **Display fidelity:** the seam tests, the probe-target test, and the marked-text tests.
    - **Layout bounds:** the fit rule and table test, `TEXT_BOX` containment at `max`, and the no-overlap and axis-from-0 cases.
    - **Explainer and batch A–B regression:** the explainer frame differential, `explainer-baseline`, and the unchanged scene files.
    - **Not selected:**
      - Security: no new input surface.
      - Migration: no stored data.
  - **Verification.**
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root, and `./tests/test-project-structure.sh`.
    - In the workspace image of each stage's commit, `node --test --test-concurrency=1 "tests/render/*.test.mjs"`, one container at a time.
    - In stage 2, the in-image end to end of task 4.2: `new r --preset report`, then tone WAVs, `voice-import`, `timeline`, `check` passed and `render` published, with no edit to `script.json`.
    - The CI stand-in, while Actions does not trigger, is the Linux replica of `template-tests`. It writes its TAP log to the mounted directory, lists every skipped test by name, and fails when it runs 0 tests.
    - The PR records:
      - the image digests;
      - each file's test count against the `f0460ca` baseline;
      - the explainer differential count;
      - the gallery page digest;
      - the user's decisions file.
  - **Non-goals:**
    - the report check rules: mixed units in a series, parts over the whole, `target-progress` units (5.1);
    - `figures.json` (5.3);
    - `table` (4.5);
    - the reused text kinds (4.6);
    - an image layout for these kinds;
    - a line axis from 0. Only bars must start at 0.
  - **Residual risk.**
    - Approvals bind export digests, not source.
    - A table column's display carries no `万元`, because a cell's unit is `""` or `%`. The title must name the unit until a later change adds one.

  - **Amendment (2026-12-06, done).** OCU PR 293 merged as `12aed28`. Its reviewed head is `dff5e3b`; the candidate commit is `df3591e` and the approval commit `dff5e3b`.
    - **The user's review.**
      - The page was the stage-1 report gallery: page `f52e0c15795649e0c89ff7dccf2c6e8bbfdb3ff605f17039f77d2c5c0e813622`, 39 items, every `violations` empty.
      - The user approved all ten `report:<kind>`. The export's `theme` is `report-light`, batch A's pick, so `report:theme` is not recorded again.
      - The decisions file is committed byte-identical as `gallery/exports/2026-12-06-report-batch-c.json` (sha256 `536b590304196790a3436f448c1e1b1a4a09c33c69f1fed1b857e44cd9fbd89e`).
    - **Images.** `f0460ca` `open-computer-use:wip967b` `sha256:c063f8ea…b532`; stage 1 `wip968` `sha256:3540a0a1…2334`; stage 2 `wip968b` `sha256:be396dc8…f5d9`.
    - **Evidence.**
      - Node tests: 915/915 at both heads (base 898).
      - Red runs: 23 fail at `f0460ca` (15 new tests, 8 declared updates), and the batch-C render cases fail 5/5. The stage-2 tests fail 5 on `df3591e`, and the registry trend test fails on `wip968` (`kit probe: unknown scene "trend"`).
      - Explainer frame differential: 132 explainer gallery stills, `frames.json` and the explainer probe output (44 targets) byte-identical between `wip967b` and `wip968`.
      - In-image render tests per file are identical to `f0460ca`, except `scenes` (21 → 26) and `report-props` (13 → 14). The known failures are music ×5 without its mount (5/5 alone) and probe ×1 (SIGTERM).
      - In-image end to end: `new r --preset report`, `timeline` 4101 frames, `check` passed, `render` published (136.7 s).
    - **CI.** The Linux replica of `template-tests` ran 915 tests: 911 pass, 0 fail, 4 skip. The four skipped tests are root mode-000 cases, named in the PR.
    - **Deviations.**
      - **The line highlight's pixel test.** "The largest point's value glyph box holds none" of `brand.accent` cannot hold: colour subpixel antialiasing puts 0–5 edge pixels of a `brand.text` glyph within ±6 of the accent. The tests count a box's stroke-interior pixels (a pixel whose four neighbours are also within ±6 of the colour) and read its darkest pixel. The lit value has interior pixels and an accent darkest pixel; every other value has none and a `brand.text` darkest pixel. The stage-2 registry test reads `440` the same way. The helpers moved to `tests/render/pixels.mjs`, which `tests/render/scenes.test.mjs` and `tests/render/report-props.test.mjs` share.
      - **The maximal report.** Only its `trend` moved to the fit limits. At `f0460ca` its `ranking` and `chart` already read table series (`series.rows`, `points.rows`, which `:638–662` reads) and already fit; this task wrongly called them item lists.
      - **Undeclared: `tests/render-job.test.mjs:911`** ("a report rendered without the candidate kind set no longer validates"). Its script held the fixture's `trend`, which stage 2 approves. `reportWorker` gained a `raw` parameter, and the test uses `untimedTable()`, which holds the still-unapproved `table`.
      - **Undeclared: the drop test's shared-kind guard** (`tests/registry-approvals.test.mjs:404`) gained `chart`, now an approved shared kind.
      - **The example.** Its ranking and chart sit in a new third chapter of five, 「区域对比」, because 「区域表现」 holds three scenes and the two would pass the limit of four. The PR body misstated this as a fifth chapter beside a full 「区域表现」.
      - **Choices this task left open:** the chart `min` sample uses bars; the chart `bar-max` sample holds a negative value; a ranking ignores `type`; `Chart`'s `Stacked` layout ignores `highlight` (no report reaches it); the messages `descending order: at most the value before it`, `the last point's index, N` and `content.<key> reads table X, but no tables were given`.
      - **Characterization tests,** green at `f0460ca`: "at 8 bar points, labels of 6 and displays of 12 code points pass" (`tests/report-schema.test.mjs:903`) and "the explainer chart still accepts an image, and its schema still refuses highlight" (`:938`). At stage 2, the approved-set binding and the newest-export test (now reading the batch-C export) derive from the approvals and are green at `df3591e`.
    - **Review.** Round 1 had three seats and was clean. The one P2 was the PR body, which still described stage 1; it was rewritten before merge. Notes, not defects:
      - A `ranking` whose values are all 0 or below draws no accented bar, because `Chart`'s default lights only the largest positive bar. "The largest is then the first point and is highlighted by default" holds only for a positive leader. No sample covers it.
      - `report.schema.json`'s description lists the rules JSON Schema cannot express, but not the series fit. No model-facing document reads that file yet.
      - `Explainer.tsx`'s `tables` path is proven only by the in-image end to end; the registry test builds its props in the test.

- [x] 4.5 Batch D: `table`. Verify that the gate tests are green, and run the render test at 5 rows by 3 columns.

  **Task 4.5 required evidence** (issue #969; authoritative where it is more specific than the bullet above). Line references are OCU `remotion-template` at `12aed28`.
  - **Triage.** Feature, fixture level expanded as the group declares. One OCU PR in `remotion-template` with two commits, as in tasks 4.2–4.4:
    - the candidate commit (stage 1), where `table` is not usable in a report;
    - the approval commit (stage 2), made after the user's gallery review.
  - **Governing invariant.**
    - A report kind enters the kit only through its `report:<kind>` approval of a sample rendered in `report-light`. The approved-set binding holds at both heads.
    - Every cell a `table` scene shows is drawn exactly as `resolveTable` (`bin/report-data.mjs:490–505`) resolves it, with the cell's stored text. Nothing formats a cell a second time.
    - Explainers stay as at `12aed28`: `explainer-baseline`, `script.schema.json`, the explainer registry entries and explainer frames. No existing scene file changes, so `PRESERVED_4_4` and every other scene digest stay, and no explainer frame differential is needed.
    - Batches A–C draw exactly as at `12aed28`.
  - **Layout decisions** (this task settles design.md's "Report table row heights and labels"; recorded in Decision 7):
    - **A new component, `src/kit/scenes/Table.tsx`.** `table` is report-only, so `components.report.table` maps to it, and at stage 2 the registry gains `'table': components.report['table']` after `'ranking'`.
    - **No image.** `table` joins `NO_IMAGE_KINDS` (`bin/script-schema.mjs:267`).
    - **Grid.** A scene with `c` columns (1–3) draws `c + 1` columns of equal width `1728 / (c + 1)` px across `TEXT_BOX`, starting at x 96: the row-label column first, then the content's `columns` in order.
      - The header row holds the table's `label_header` over the label column and each column header over its column.
      - Then one row per content `rows` entry, in content order: its label, then its cells.
      - Every text is one line at body size and starts at its column's left edge (`Lines` aligns left or centre only; `layout.tsx` stays pinned).
      - Colours: the title `brand.text`, bold, at heading size; the header row `brand.dim`, bold; row labels `brand.text`; every cell, number or text, `brand.text` at one weight (the props carry no cell type, and nothing parses a display again); an empty cell `—` (U+2014) in `brand.dim`, drawn as a `Mark` (`layout.tsx:93–95`), so it is not a marked text. Any row separators or bands use `brand.surface2`.
    - **Cell display.** A number cell shows its `text` followed by its `unit` (`93` and `%` give `93%`), as `shownTooLong` (`bin/report-data.mjs:289–292`) measures it. A text cell shows its `text`. An empty cell (`null`) shows `—`.
    - **Fit by validation** (`fit(px, size) = ⌊px / size⌋ − 2`, body 48, heading 64, `TEXT_BOX` 1728 × 784):
      - Every string a table scene draws in its grid is at most `min(12, fit(1728 / (c + 1), body))` code points:

        | columns `c`         | 1   | 2   | 3   |
        | ------------------- | --- | --- | --- |
        | column width (px)   | 864 | 576 | 432 |
        | limit (code points) | 12  | 10  | 7   |

        That covers the `label_header`, each column header, each row label and each cell's display. The `—` of an empty cell is one code point and always fits. So no row breaks, and every row is one line high. This also bounds text cells and row labels, which `kit data` leaves unbounded.

      - Height: the title, a 32-px gap, then six rows of 67.2 px, 16 px apart: 89.6 + 32 + 6 × 67.2 + 5 × 16 = 604.8 of 784.
      - The rule runs where the series fit runs (`fitErrors`, `bin/script-schema.mjs:484`), after the earlier stages pass, so `resolveTable` has already succeeded.
      - One table in `bin/script-schema.mjs` holds the limits per `c`. A test derives it from `TEXT_BOX`'s width, the theme's body size and `HANG`.
      - Errors, in this order: the label header; each column header in order; each row in order, one error per row, its label first, then its first cell over the limit in column order. The error object's `field` and `limit` are exact, as task 4.4's. `<c> columns` is written `1 column` when `c` is 1:
        - `<where>: content.table label header <h> is too long for a table of <c> columns (limit <k> code points)`;
        - `<where>: content.columns[j] <header> is too long for a table of <c> columns (limit <k> code points)`;
        - `<where>: content.rows[i] <label> is too long for a table of <c> columns (limit <k> code points)`;
        - `<where>: content.rows[i] <column> cell <display> is too long for a table of <c> columns (limit <k> code points)`.

        Every echoed header, label and display is escaped with `escapeLine`. At `c` of 1 the limit, 12, is the figure limit, so a 13-code-point number cell is refused earlier by `resolveTable`, with its own message. A text cell has no figure limit, so the fit rule refuses it at every `c`.

      - The same rule bounds `REPORT_PROPS.table`, so a gallery sample cannot pass with a grid that validation refuses.

  - **Report props.** `reportContent` builds `table`'s from `resolveTable`'s cells: `{title, labelHeader, columns, rows: [{label, cells}]}`.
    - `labelHeader` is the table's `label_header`; `columns` and each row's `label` are the content's, in content order.
    - Each cell is its display above, or `null` for an empty cell.
    - Messages this task leaves open (the PR lists them): `REPORT_PROPS.table`'s fit and cell-count messages, and the no-tables throw's text beyond naming the scene and `content.table`.
    - Inside `reportContent`, a `table` scene with no tables throws, naming the scene and `content.table`, as a table series does.
    - `REPORT_PROPS.table` is strict: `title` at most 12 code points; `labelHeader` and every column header and label a string; `columns` 1–3; `rows` 1–5, each with exactly one cell per column, each cell a string or `null`; plus the fit rule.
  - **Sibling surfaces.**
    - `bin/explainer-scenes.mjs` (`reportContent` `:207`);
    - `bin/script-schema.mjs` (`NO_IMAGE_KINDS` `:267`, `fitErrors` `:484`, `REPORT_PROPS` `:517`, `reportPropsSchema` `:571`, `REPORT_KINDS` `:114`);
    - `bin/report-data.mjs` (`resolveTable`, unchanged);
    - `bin/scene-timing.mjs` (`MIN_SCENE_FRAMES` `:36`, `ENTRANCE_FRAMES` `:69`);
    - `src/kit/scenes/Table.tsx` (new);
    - `src/kit/gallery/{catalog.ts,components.tsx}`;
    - `src/kit/render/registry.ts`;
    - `report.schema.json`;
    - `examples/report/`.
  - **Rules for the new file**, as task 4.3's:
    - every marked text lies inside `TEXT_BOX`;
    - the source notice `Only the choreography comes from the source above, no code`, with line 3 naming Onda's `registry/components/stagger-group/StaggerGroup.tsx` at `3c814051269597b31fee1603bef7ccfb93d091b6` (rows enter one after another; Onda has no table component);
    - every `FORBIDDEN` and `FORBIDDEN_PATTERNS` rule (`tests/scenes.test.mjs`), including no `<svg`;
    - colours only from brand slots;
    - the header records the arithmetic above. If the implementer finds a number above wrong, it stops and reports rather than shrinking text.
  - **Timing.** `MIN_SCENE_FRAMES` and `ENTRANCE_FRAMES` gain `table` at the text kinds' 60 and the kit-wide 15. After this, every report candidate has scene timing.
  - **Samples.** All in `report-light`, with no image samples. Every sample's props pass `REPORT_PROPS`.
    - Within a sample every drawn string is distinct, as batches B and C require (`tests/gallery.test.mjs:305–313`, `:398–407`), so each marked input is marked once.
    - `max`: 3 columns × 5 rows. The label header, the column headers, the row labels and the cells reach 7 code points, and the cells include a `%` number, a text cell and one empty cell.
    - `two`: 2 columns × 5 rows, at 10 code points.
    - `one`: 1 column × 5 rows, at 12 code points.
    - `min`: 1 column × 1 row.
  - **Stage 1, the candidate commit.**
    - The component, the props, the validation rule, the image refusal, the timing and the samples above.
    - `components.report` in `REPORT_CANDIDATES` order: cover, kpi-grid, target-progress, share, trend, ranking, table, key-number, chart, summary, end-card.
    - Unchanged: the registry, `REPORT_KINDS`, `report.schema.json`, `approvals.json` and the example.
  - **The user's review.**
    - In the workspace image built from the stage-1 commit, `node bin/gallery.mjs --out <dir> --preset report` renders all eleven report candidates in `report-light`. Every item has empty `violations`.
    - The page asks for a decision on each of the eleven `report:<kind>`. Batches A–C are decided again. The theme control stays at no pick; `report:theme` is not recorded again, whatever the export's `theme`.
    - Before the page goes to the user, the orchestrator shows that exports with `theme: null` and with `report-light`, each approving the eleven, pass `loadApprovals` in a temporary root.
    - A dropped or redone `table` goes back to stage 1, with a new gallery run. A batch A–C kind that is not approved again stops the batch.
  - **Stage 2, the approval commit.**
    - The export, committed byte-identical as `gallery/exports/<date>-report-batch-d.json`.
    - The eleven `report:` entries appended to `gallery/approvals.json`, linked to it, in the export's order.
    - Registry entry `'table'` (`components.report['table']`), after `'ranking'`.
    - `REPORT_KINDS` = `["cover", "kpi-grid", "target-progress", "share", "trend", "ranking", "table", "key-number", "chart", "summary", "end-card"]`.
    - `REPORT_APPROVED` in insertion order: A's four, B's three, C's three, then `table`.
    - The regenerated `report.schema.json`.
    - The example gains a `table` scene in chapter 3 「区域对比」, after the chart (three scenes, within the limit of four): `{table: "三季度销售", columns: ["销售额", "完成率"], rows: ["华东", "华南", "华北"], title: "区域明细（销售额万元）"}`. Its end-to-end length stays inside `LENGTH_WINDOW`.
  - **Tests, stage 1.** Each new test is red at `12aed28`, or declared a characterization test in the PR.
    - **The seam** (`tests/explainer-scenes.test.mjs`): the exact props of a `table` over the fixture's `q3-销售` with columns `销售额`, `完成率` and `备注` and rows in a non-table order. A `%` cell shows with `%`, a text cell its text, an empty cell `null`, and rows keep content order. A `table` without tables throws, naming the scene.
    - **Validation** (`tests/report-schema.test.mjs`), each case with the exact error object:
      - each row of the fit table holds at its limit and fails one past it, for the label header, a column header, a row label and a text cell;
      - a number cell over the limit at `c` of 2 and 3 fails with the fit rule's message, and at `c` of 1 with `resolveTable`'s;
      - one error per row, label first;
      - `image` is refused on `table`, in the no-image test (`:625`).
    - **The fit table** is derived from `TEXT_BOX`, the theme's body size and `HANG`.
    - **Probe targets get report props.** `runChecks` with a stub probe, as in tasks 4.3 and 4.4, on a report fixture holding a `table` over `q3-销售`, with kinds injected through `reportKinds`. The target's `props.content` is the props above.
    - **Catalog.** The report catalog with the samples above is accepted. These are refused in the `kit gallery: <id>/<sample>: content: <path>: <message>` form: a cell past the fit table, and a row whose cell count differs from the column count.
    - **Timing.** `table` takes 60 and 15, and every `REPORT_CANDIDATES` kind has both `MIN_SCENE_FRAMES` and `ENTRANCE_FRAMES`.
    - **In-image render** through the gallery entry, as in task 4.4. Pixels come from a `renderStill` at the last frame, at ±6 per channel, read with `tests/render/pixels.mjs`.
      - At `max` (5 rows by 3 columns), `two` and `one`: every drawn string is marked verbatim, on one line, inside `TEXT_BOX` (an empty cell's `—` is a `Mark`, not marked), and `violations` is empty at the three probe frames.
      - Each string's glyph box lies inside its column: from `96 + j × w` to `96 + (j + 1) × w`, ±0.5 px, with `w = 1728 / (c + 1)`.
      - The rows' glyph boxes run top to bottom in order, the header row first, and no two rows overlap vertically.
      - At `max`, a column header's box has stroke-interior pixels with a `brand.dim` darkest pixel, and a number cell's a `brand.text` one.
    - **Batches A–C unchanged.** `git diff 12aed28 -- remotion-template/src/kit/scenes/` adds only `Table.tsx`, and the A–C gallery items have empty `violations`.
  - **Tests, stage 2** (committed in the approval commit; red against the stage-1 head):
    - **The approved-set binding.** The surfaces equal the eleven approved kinds, and the drop test covers each of the eleven.
    - **The newest report export against the real tree** (characterization), now reading the batch-D export.
    - **The example.** `new --preset report` validates unchanged with its `data/`, and its kinds equal the eleven approved image-free kinds.
    - **In-image table through the registry** (`tests/render/report-props.test.mjs`). A report fixture project holds the example's `table` over the fixture's `q3-销售`. It renders through the registry, not the gallery entry. Every header, label and cell display is marked verbatim, and each lies inside its column.
  - **Declared updates to existing tests.** No other existing assertion changes.
    - Stage 1:
      - **No report kind is untimed any more.** `table` was the last one, so each "no scene timing" test moves to a kind name that no schema holds, or to the invariant that replaces it:
        - `tests/scene-timing.test.mjs:268–290`: `s.hook.kind = "table"` becomes another name no schema holds (for example `donut`), and the message follows; the `pie` and `toString` cases stay.
        - `tests/check-rules.test.mjs:1064–1068`: the playback copy of `reportScript()` with one scene's `kind` set to that name after validation, passed to `timelineRule`, with its message.
        - `tests/report-wiring.test.mjs:279–292`: the `layout` half takes the same doctored playback. Its `kit timeline` half cannot reach the refusal any more, because `kit timeline` validates `script.json` first and every candidate is timed. It is replaced by the timing invariant above ("every `REPORT_CANDIDATES` kind has both"). The refusal code at `bin/timeline.mjs:224` and `bin/check-rules.mjs:127` stays. `check-rules.mjs:127` keeps its test through the doctored playback; `timeline.mjs:224` loses its only test, and the PR reports that as a lost test of a refusal no valid script reaches.
        - `tests/fixtures/report/fixture.mjs:136–145`: `untimedTable()` is removed once nothing uses it.
      - **`tests/render-job.test.mjs:911`** ("a report rendered without the candidate kind set no longer validates"): its script moves from `untimedTable()` to the fixture's script plus one still-unapproved reused text kind (a `concept-card`). Task 4.6 approves those kinds and must settle this test again.
      - `tests/scene-timing.test.mjs:83–89`: the `MIN_SCENE_FRAMES` key set gains `table`, and the title names it.
      - `tests/report-schema.test.mjs`: `NO_IMAGE` (`:138`) gains `table`, so `maximalReport()` drops its image, and the no-image test (`:625–642`) gains `table` in its title and a `table` content in its contents map. The maximal `table` (`:125`, 3 columns over `q3-销售`) already fits; its passing stays a characterization.
      - `tests/scenes.test.mjs`: `SCENE_FILES` (`:425`) gains `Table.tsx`, the count at `:540` becomes 18 and its title follows; `CHOREOGRAPHY` (`:430–442`) gains `Table.tsx` with the Onda path above.
      - The `catalogs.report` literals: `tests/registry-approvals.test.mjs:433–445` and `ids` at `:471`, with the titles that list kinds (`:220`, `tests/gallery.test.mjs:212`), the report ids at `tests/render/scenes.test.mjs:465`, and `REPORT_SAMPLES` (`tests/gallery.test.mjs:199–210`) take `table` after `ranking`.
      - `tests/render/scenes.test.mjs:506–519` ("report probe: at the entrance end the marked inputs are exactly the sample's text fields"): `stringsOf` (`:138–139`) skips `null`, so a `table`'s expected marked inputs are its title, label header, column headers, row labels and non-empty cells. An empty cell's `—` is a `Mark` and is not expected.
      - The import-binding loop (`tests/registry-approvals.test.mjs:463–478`) is filtered to the kinds the registry names, as in tasks 4.3 and 4.4.
    - Stage 2:
      - `REPORT_APPROVED` (`tests/registry-approvals.test.mjs:316`), its comment and the report row's titles;
      - the registry literal (`:224–233`), which gains `'table'` after `'ranking'`;
      - the import-binding loop, back to all eleven;
      - `tests/kit.test.mjs:288`.
  - **Risk packs**, each mapped to evidence:
    - **Approval-gate integrity:** the binding, the drop test, the real-tree newest export and the import binding.
    - **Display fidelity:** the seam test, the probe-target test and the marked-text tests.
    - **Layout bounds:** the fit rule and its table, `TEXT_BOX` and column containment at `max`, `two` and `one`, and the row order.
    - **Explainer and batch A–C regression:** `explainer-baseline`, the unchanged scene files and their digests, and the A–C gallery items.
    - **Not selected:**
      - Security: no new input surface. Table text is already imported and escaped where echoed.
      - Migration: no stored data.
  - **Verification.**
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root, and `./tests/test-project-structure.sh`.
    - In the workspace image of each stage's commit, `node --test --test-concurrency=1 "tests/render/*.test.mjs"`, one container at a time.
    - In stage 2, the in-image end to end of task 4.2: `new r --preset report`, then tone WAVs, `voice-import`, `timeline`, `check` passed and `render` published, with no edit to `script.json`.
    - The CI stand-in, while Actions does not trigger, is the Linux replica of `template-tests`. It writes its TAP log to the mounted directory, lists every skipped test by name, and fails when it runs 0 tests.
    - The PR records: the image digests; each file's test count against the `12aed28` baseline; the gallery page digest; the user's decisions file; the Onda path.
  - **Non-goals:**
    - `figures.json`'s table cells (5.3);
    - the report check rules (5.1);
    - the reused text kinds (4.6);
    - an image layout for `table`;
    - a highlighted row or cell, sorting, and totals: a `table` shows the cells it names, in the order it names them.
  - **Residual risk.**
    - Approvals bind export digests, not source.
    - A number cell's display carries only `%` as a unit. A table carries other units in its column headers (`销售额(万元)`) or the scene title. A header with a unit fits only at `c` of 1 or 2: `销售额(万元)`, 8 code points, is refused at `c` of 3.
  - **Amendment (2026-12-06, done).** OCU PR 294 merged as `9002c7c`. Its reviewed head is `c5aa001`; the candidate commit is `f3cb5c2` and the approval commit `c5aa001`.
    - **The user's review.**
      - The page was the stage-1 report gallery: page `fef802b71a2626a5a4822ab781806e9c1e77880c5a827423cf15498202e826ea`, 43 items, every `violations` empty.
      - The user approved all eleven `report:<kind>`. The export's `theme` is `report-light`, batch A's pick, so `report:theme` is not recorded again.
      - The decisions file is committed byte-identical as `gallery/exports/2026-12-06-report-batch-d.json` (sha256 `85dc4ff583b544d72a3b0a5a579d4616bb3cd098e6743c1639905ad50d32d28a`).
    - **Images.** `12aed28` `open-computer-use:wip968b` `sha256:be396dc8…f5d9`; stage 1 `wip969` `sha256:5f8299dd…c0f1`; stage 2 `wip969b` `sha256:4d573e19…63dc`.
    - **Evidence.**
      - Node tests: 927/927 at both heads (base 915).
      - Red runs: 20 fail at `12aed28` (12 new tests, 8 declared updates). The stage-2 tests fail 5 on `f3cb5c2`, and the registry table test fails on `wip969` (`kit probe: unknown scene "table"`).
      - In-image render tests per file are identical to `12aed28`, except `scenes` (26 → 29; with the new tests overlaid, 15 pass and 14 fail on `wip968b`) and `report-props` (14 → 15). The known failures are music ×5 without its mount (5/5 alone) and probe ×1 (SIGTERM).
      - In-image end to end: `new r --preset report`, `timeline` 4336 frames, `check` passed, `render` published.
    - **CI.** The Linux replica of `template-tests` ran 927 tests: 923 pass, 0 fail, 4 skip. The four skipped tests are the root mode-000 cases.
    - **Deviations.**
      - **`tests/registry-approvals.test.mjs:220`'s title** changed in stage 2, not stage 1: it describes the registry, which gains `table` only at stage 2. Task 4.4 did the same in `dff5e3b`.
      - **The lost test** is as declared: `bin/timeline.mjs:224` has no test left. `check-rules.mjs:127` keeps its test through a playback copy whose kind is `donut`.
      - **Choices this task left open:**
        - no separators or bands;
        - entrance beats 0 (title), ½ (header row) and 1 + i/2 (row i);
        - a number cell is `value !== null && VALUE_TEXT.test(text)`, the same test as `notNumber`;
        - `tableGrid` and `TABLE_FIT` are exported from `bin/script-schema.mjs`;
        - the messages `content.table reads table <t>, but no tables were given` and, in the props schema, `rows[i].cells: <c> cells, one per column`, reported before the fit, which is then skipped;
        - the sample order is max, min, two, one;
        - the render-job concept-card is `{title: "下季重点", points: ["推进华南市场"]}`;
        - the example's narration is `[["三个区域的销售额和完成率", "华东两项指标都领先"]]`.
    - **Review.** Round 1 had three seats and was clean. Notes, not defects:
      - **Follow-up #1012, P2, deferred.** A stored table's label header, column headers, row labels and text cells may hold a control character: `read_table.py` strips only a cell's ends, so an xlsx in-cell line break survives. Such a report validates, then fails at `kit check` or render inside `units()`, naming no field. A table series' row labels (`Chart`) had the same gap at `12aed28`.
      - `cellDisplay` repeats `notNumber`'s number-cell test from `report-data.mjs`.
      - In a five-row table, rows 4 and 5 start on the same frame, because of `useEntrance`'s shortest-rise limit.

- [x] 4.6 Batch E: the reused text kinds in the report theme (`comparison`, `concept-card`, `process-steps`, `timeline`, `image-callouts`), under the placeholder rule. Verify that the gate tests are green, and that a report holding an unapproved reused kind fails while explainers still accept it.

  **Task 4.6 required evidence** (issue #970; authoritative where it is more specific than the bullet above). Line references are OCU `remotion-template` at `9002c7c`.
  - **Triage.** Feature, fixture level expanded as the group declares. One OCU PR in `remotion-template` with two commits, as in tasks 4.2–4.5:
    - the candidate commit (stage 1), where none of the five kinds is usable in a report;
    - the approval commit (stage 2), made after the user's gallery review.
  - **Governing invariant.**
    - A report kind enters the kit only through its `report:<kind>` approval of a sample rendered in `report-light`, a reused kind included (spec "Reused kind without a report approval"). The approved-set binding holds at both heads.
    - The five kinds keep their explainer fields and limits in a report. Every text field is report text, so the placeholder rule applies to it, and the components draw the expanded text unchanged.
    - Explainers stay as at `9002c7c`: `explainer-baseline`, `script.schema.json`, the explainer registry entries and explainer frames. `git diff 9002c7c -- remotion-template/src/kit/scenes/` is empty, so every scene digest stays and no explainer frame differential is needed.
    - Batches A–D draw exactly as at `9002c7c`.
  - **What already holds at `9002c7c`** (this task adds no code for it, and a characterization test pins it):
    - `REPORT_CANDIDATES` (`bin/script-schema.mjs:96–113`) lists the five between `chart` and `summary`.
    - `REPORT_CONTENT` builds their content with the text-kind factory (`textContent`, `:189`) over `reportText`. Their limits are the explainer's (`LIMITS.report.content[kind] === LIMITS.content[kind]`, `:136`).
    - `expandedCopy` and `textErrors` walk every report text field, so a placeholder in any of their fields expands, and a bare figure in one fails, naming the field.
    - `reportContent` (`bin/explainer-scenes.mjs:210`) passes their content through unchanged (its `default:` branch, `:270`).
    - Their timing is the explainer's: 60 and 15 (`bin/scene-timing.mjs`).
    - `image` stays optional for the four text kinds, and `image-callouts` requires it (`scene()`, `:268–272`). A report `image-callouts` without an image fails with "image is missing" (`tests/report-schema.test.mjs:800–805`).
  - **Decisions.**
    - **No new component.** `components.report` gains `comparison`, `concept-card`, `process-steps`, `timeline` and `image-callouts`, each the same identifier as its explainer map entry, between `chart` and `summary` in `REPORT_CANDIDATES` order.
    - **The registry keeps its entries.** A shared kind keeps one registry entry, from the explainer map (as `key-number`, `chart`, `summary` and `end-card` do). At stage 2 `registry.ts` changes at most its header comment.
    - **Report props.** `REPORT_PROPS` gains the five, each its explainer `CONTENT` entry (as `summary` and `end-card` are). So `reportPropsSchema(kind)` holds a sample to the same shape and limits as a report scene's expanded content.
    - **`image-callouts` is approved but not in the example.** The example uses every approved kind whose `report.schema.json` scene object does not require `image` (`tests/kit.test.mjs:283–289`). `image-callouts` requires it, and the example holds no image.
  - **Sibling surfaces.**
    - `bin/script-schema.mjs` (`REPORT_PROPS` `:570`, `REPORT_PROPS_KINDS` `:608`, `REPORT_KINDS` `:114`);
    - `bin/report-data.mjs` (`expandText` `:609`, unchanged; the samples' placeholder-rule test reads it);
    - `src/kit/gallery/{catalog.ts,components.tsx}` (`catalog-rules.ts:55` reads `REPORT_PROPS_KINDS` as the report catalog's kinds);
    - `src/kit/render/registry.ts`, comment only;
    - `report.schema.json`;
    - `examples/report/script.json`.
  - **Samples.** All in `report-light`, inserted in the report catalog after `chart`, before `summary`, in `REPORT_CANDIDATES` order.
    - **The four text kinds:** `max`, `image` (the `max` content with `sample.png`) and `min`, as batch A's reused kinds.
    - **`image-callouts`:** `max`, `image` and `min`, each with `sample.png`, its callouts placed as the explainer's samples place them (`src/kit/gallery/catalog.ts:297–305`). `reportCandidate` (`:310`) cannot declare it, because it gives `max` and `min` no image. How the catalog declares it is the implementer's choice.
    - **Content.** It is report content, not the explainer's optics. `max` reaches every count and code-point limit of `LIMITS.report.content[kind]`, as the explainer's `max` does. `min` holds the fewest entries.
    - **The placeholder rule.** A sample is a report scene's expanded content, so every string is one a valid report can give. An Arabic digit appears only in a period token (spec "Narration and on-screen text carry figures only by placeholder": `\d{4}年`, `\d{1,2}月`, `Q[1-4]`, `第[1-4]季度` and the rest). Batch-E samples hold no figure display. The timeline's `year` fields are period tokens.
    - **Distinct strings.** Within a sample every drawn string is distinct, so each marked input is marked once.
    - Every sample's props pass `REPORT_PROPS`.
  - **Stage 1, the candidate commit.**
    - The props, the `components.report` entries and the samples above.
    - Unchanged: the registry, `REPORT_KINDS`, `report.schema.json`, `approvals.json` and the example.
  - **The user's review.**
    - In the workspace image built from the stage-1 commit, `node bin/gallery.mjs --out <dir> --preset report` renders all sixteen report candidates in `report-light`. Every item has empty `violations`.
    - The page asks for a decision on each of the sixteen `report:<kind>`. Batches A–D are decided again. The theme control stays at no pick; `report:theme` is not recorded again, whatever the export's `theme`.
    - Before the page goes to the user, the orchestrator shows that exports with `theme: null` and with `report-light`, each approving the sixteen, pass `loadApprovals` in a temporary root.
    - A dropped or redone batch-E kind goes back to stage 1, with a new gallery run. A batch A–D kind that is not approved again stops the batch.
  - **Stage 2, the approval commit.**
    - The export, committed byte-identical as `gallery/exports/<date>-report-batch-e.json`.
    - The sixteen `report:` entries appended to `gallery/approvals.json`, linked to it, in the export's order.
    - `REPORT_KINDS` equals `REPORT_CANDIDATES`: cover, kpi-grid, target-progress, share, trend, ranking, table, key-number, chart, comparison, concept-card, process-steps, timeline, image-callouts, summary, end-card.
    - `REPORT_APPROVED`, in insertion order: A's four, B's three, C's three, D's `table`, then `comparison`, `concept-card`, `process-steps`, `timeline` and `image-callouts`.
    - The regenerated `report.schema.json`.
    - **The example** gains the four image-free kinds, each scene with one narration block. The chapters stay within four scenes each:
      - 「区域表现」 gains a `comparison` of 华东 and 华南 after its last scene. Its figures are placeholders (`{east}`, `{south}` or other items the example's `data` defines).
      - 「回款情况」 gains a `process-steps` after its `key-number`.
      - 「核心指标」 gains a `concept-card` and then a `timeline` after its `kpi-grid`. The timeline's years are period tokens (`7月`, `8月`, `9月`).
      - Narration and on-screen text follow the placeholder rule and the 16-character block limit after expansion. The text the implementer writes is listed in the PR.
      - The end-to-end length stays inside `LENGTH_WINDOW` (1800–5400 frames; the example rendered 4336 at `9002c7c`). If it does not, the implementer stops and reports rather than cutting existing scenes.
  - **Tests, stage 1.** Each new test is red at `9002c7c`, or declared a characterization test in the PR.
    - **Report props.** `reportPropsSchema(kind)` for each of the five accepts its samples and refuses one past a limit (a string one code point over, a list one entry over), with the zod message.
    - **Catalog.** The report catalog with the samples above passes `validateCatalog(…, "report")`. A sample past a limit is refused in the `kit gallery: <id>/<sample>: content: <path>: <message>` form.
    - **Samples obey the placeholder rule.** Every string in the five kinds' report samples passes `expandText(text, {}, {})` (`bin/report-data.mjs:609`) with `ok: true`, so the rule is the validation module's own, not a copy.
    - **Distinctness.** Within each of the five kinds' samples, every drawn string is distinct.
    - **The placeholder rule in the five kinds** (characterization, green at `9002c7c`). For each kind, a report holding it validates under `REPORT_CANDIDATES`, and its playback copy shows a placeholder expanded in one text field (a `comparison` point, a `concept-card` point, a `process-steps` label, a `timeline` label, an `image-callouts` label). A bare figure in the same field fails at that field with the exact error object.
    - **Unapproved reused kind** (characterization). The spec scenario test (`tests/report-schema.test.mjs:1116–1126`, `comparison`) covers each of the five: a kind set without the kind refuses a report holding it, and explainers still accept it. For `image-callouts` the report scene holds `image: "a.png"` (as `:805`), and explainer acceptance is shown on `rawScript()` (`tests/render/fixtures/explainer/fixture.mjs`) with one scene replaced by an `image-callouts` with an image. The test's title follows; this is a declared update of `:1116–1126`.
    - **In-image render** through the gallery entry. The report probe (`tests/render/scenes.test.mjs:447–470`) covers the new samples:
      - every probe rule holds at every probe frame;
      - text ends at or above the caption band;
      - at the entrance end, the marked inputs are exactly each sample's text fields (an `image-callouts` marker number is not a marked text).
    - **Batches A–D and explainers unchanged.** `git diff 9002c7c -- remotion-template/src/kit/scenes/` is empty, and the A–D gallery items have empty `violations`.
  - **Tests, stage 2** (committed in the approval commit; red against the stage-1 head):
    - **The approved-set binding** (characterization; it derives from the approvals). The surfaces equal the sixteen approved kinds, and the drop test covers each of the sixteen.
    - **Production validation accepts the five.** A report holding each of the five validates with the default kind set (`REPORT_KINDS`), the `image-callouts` with an image.
    - **The newest report export against the real tree** (characterization), now reading the batch-E export.
    - **The example.** `new --preset report` validates unchanged with its `data/`, and its kinds equal the fifteen approved image-free kinds.
    - **In-image, through the registry** (`tests/render/report-props.test.mjs`):
      - A report fixture project holds the five kinds, the `image-callouts` with `sample.png` (served from `gallery/public`, `:91`, `:289`), and at least one placeholder in each kind's text.
      - It is validated with the production kind set (no `reportKinds`), so it is red at the stage-1 head at validation. The render half is a characterization of the shared registry entries, which exist at `9002c7c` (`src/kit/render/registry.ts:25–35`).
      - It renders through the registry, not the gallery entry.
      - Every text field is marked with its expanded text verbatim, and no `{` reaches the screen.
  - **Declared updates to existing tests.** No other existing assertion changes.
    - Stage 1:
      - `REPORT_SAMPLES` (`tests/gallery.test.mjs:199–211`) gains the five rows, and the catalog test's title (`:213`) lists them. Its image assertion (`:222`, `image` is `sample.png` exactly for the sample named `image`) gains `image-callouts`, whose three samples all carry it.
      - The `catalogs.report` literals take the five after `chart`:
        - `tests/registry-approvals.test.mjs:433–450` and the ids at `:476`;
        - the report ids at `tests/render/scenes.test.mjs:468`.
    - Stage 2:
      - `REPORT_APPROVED` (`tests/registry-approvals.test.mjs:320`), its comment, the report row's titles, and the shared-kind list at `:408`, which gains the five in approvals order.
      - **The drop test's example line** (`:410–417`). `examples/report/script.json has extra <kind>` is expected only for a kind whose `report.schema.json` scene object does not require `image`. The example never holds `image-callouts`, so dropping it leaves the example as it is. `reportBinding` already holds the example to the image-free approved kinds (`:350–364`).
      - `tests/kit.test.mjs:288`: the image-free list gains the four text kinds.
      - **`tests/render-job.test.mjs:911–920`** ("a report rendered without the candidate kind set no longer validates"). Once `concept-card` is approved, no candidate kind is outside `REPORT_KINDS`. The test then passes a kind set without `concept-card` through the render seam (`CANDIDATE_IO`'s form, `:815`). The production default equals the candidate set, so the PR reports that the refusal is now proven only through the seam. Its title becomes "a report rendered with a kind set lacking concept-card no longer validates, and the stub never runs", and both `kit(["render"], …)` and `w.go(…)` take that kind set.
  - **Risk packs**, each mapped to evidence:
    - **Approval-gate integrity:** the binding, the drop test, the newest export, the import binding and production validation of the five.
    - **Display fidelity:** the placeholder-rule tests, the marked-text probe, and the registry test's expanded text.
    - **Explainer and batch A–D regression:** the empty scene-file diff, `explainer-baseline`, and the A–D gallery items.
    - **Not selected:**
      - Layout bounds: the components and their limits are the explainer's, already bounded and tested.
      - Security: no new input surface.
      - Migration: no stored data.
  - **Verification.**
    - `node --test "remotion-template/tests/*.test.mjs"` from the repository root, and `./tests/test-project-structure.sh`.
    - In the workspace image of each stage's commit, `node --test --test-concurrency=1 "tests/render/*.test.mjs"`, one container at a time.
    - In stage 2, the in-image end to end of task 4.2: `new r --preset report`, then tone WAVs, `voice-import`, `timeline`, `check` passed and `render` published, with no edit to `script.json`.
    - The CI stand-in, while Actions does not trigger, is the Linux replica of `template-tests`. It writes its TAP log to the mounted directory, lists every skipped test by name, and fails when it runs 0 tests.
    - The PR records:
      - the image digests;
      - each file's test count against the `9002c7c` baseline;
      - the gallery page digest;
      - the user's decisions file;
      - the example's new text.
  - **Non-goals:**
    - new components, or layout changes to the five kinds;
    - an image in the report example;
    - `report-kit.md` (7.x);
    - the report check rules (5.1);
    - the table control-character refusal (#1012).
  - **Residual risk.**
    - Approvals bind export digests, not source.
    - With every candidate approved, a report kind outside the approved set exists only through the `reportKinds` seam or a drop. The gate's refusal of an unapproved kind is proven there, not through a real kind.
  - **Amendment (2026-12-07, done).** OCU PR 295 merged as `b0d4db8`. Its reviewed head is `cddd4b1`; the candidate commit is `c7a3e27` and the approval commit `cddd4b1`.
    - **The user's review.**
      - The page was the stage-1 report gallery: page `2ce90eceff25ae15f1e2aa59da12725c22fdb43cd3055915b9090c78c87fc56e`, 58 items, every `violations` empty.
      - The user approved all sixteen `report:<kind>`. The export's `theme` is `report-light`, batch A's pick, so `report:theme` is not recorded again.
      - The decisions file is committed byte-identical as `gallery/exports/2026-12-07-report-batch-e.json` (sha256 `140acb692a66cb8db83f0d22a07ac1e176c9b05929a6564c805defb0d0ed60d5`).
    - **Images.** `9002c7c` `open-computer-use:wip969b` `sha256:4d573e19…63dc`; stage 1 `wip970` `sha256:7aa7c759…0b33`; stage 2 `wip970b` `sha256:88a1d559…34a3`.
    - **Evidence.**
      - Node tests: 932/932 at the candidate commit and 933/933 at the approval commit (base 927).
      - Red runs: 7 fail at `9002c7c` (4 new tests, 3 declared updates). The stage-2 tests fail 4 on `c7a3e27`. The registry batch E test fails at validation on `wip970`.
      - In-image render tests per file are identical to `9002c7c`, except `scenes` (29 → 30; with the new tests overlaid, 15 pass and 15 fail on `wip969b`) and `report-props` (15 → 16). The known failures are music ×5 without its mount (5/5 alone) and probe ×1 (SIGTERM).
      - In-image end to end: `new r --preset report`, `timeline` (39 blocks, 19 scenes) 4844 frames, `check` passed, `render` published.
      - The explainer catalog's output is byte-identical at `9002c7c` and `cddd4b1`.
    - **CI.** The Linux replica of `template-tests` ran 933 tests: 929 pass, 0 fail, 4 skip. The four skipped tests are the root mode-000 cases. An earlier replica copy lacked `@rspack/binding-linux-x64-gnu` after `npm ci` exited 0, failing 12 bundler tests; the cause is not established.
    - **The example's new scenes**, one narration block each; the chapters hold 4/4/3/2/3 scenes:
      - 「区域表现」 `comparison`: 华东 `销售额{east}`, `计划完成率{east_rate}`, `大客户贡献突出`; 华南 `销售额{south}`, `新客户增长较快`.
      - 「回款情况」 `process-steps`: 合同签订, 开票确认, 账款跟进, 到账核销, each with a detail.
      - 「核心指标」 `concept-card` (`销售额同比增长{sales_growth}`, with `{east}` and `{collection_pp}` among its points), then `timeline` (7月, 8月, 9月).
    - **Deviations.**
      - The drop test gained one assertion: the image-requiring approved set is `["image-callouts"]`. Its title gained "the example only for an image-free kind", under the declared title update.
      - **Choices this task left open:**
        - "max reaches every limit" is asserted inside the props test;
        - the in-image "batch E probe" counts each `image-callouts` marker number once inside `IMAGE_BOX.panel`, unmarked, because the list badge draws the same digit outside the panel;
        - `calloutsCandidate(labels, min)` builds `image-callouts` for both catalogs;
        - the timeline max years are `2026年<n>月份`.
    - **Review.** Round 1 had three seats and was clean. Notes, not defects:
      - The render-job seam test has no positive control under the candidate kind set.
      - Two stale comments: the batch E comment in `tests/render/scenes.test.mjs` ("unapproved at stage 1") and the render-job comment ("checked under the candidate kind set").
      - `tests/check-rules.test.mjs:1076` still calls the batch-B kinds unapproved.

Suggested fixture level: expanded - it adds the components the report kinds bind to, and a user approval gate.
Minimal mergeable slice: task 4.1 alone. It changes only component props, with explainer output unchanged and no report kind registered.

## 5. Report check and figure sources (OCU `remotion-template`)

- [x] 5.1 `kit check` report rules:
  - share parts exceed the whole;
  - a series mixes units;
  - `target-progress` units differ;
  - (a figure longer than 12 code points is refused by the data module of task 2.3, not here).

  A rule applies only to approved kinds. Verify with check tests in which each rule fails a fixture and names the scene.

  **Task 5.1 required evidence** (issue #971; authoritative where it is more specific than the bullet above). Line references are OCU `remotion-template` at `b0d4db8`.
  - **Triage.** Feature, fixture level expanded as the group declares. One OCU PR in `remotion-template/bin` and its tests. No gallery review: no component, sample or approval changes.
  - **Where the rules live.** In script validation, which `kit check` runs as its stage 1 (`schemaRule`, `bin/check-rules.mjs:72`).
    - Each rule is a stage-3 data check on the field that reads data, as the share parts' unit rule already is (`bin/script-schema.mjs:403–411`).
    - A failure is therefore a validation error naming the scene (`chapter <c> <title>, scene <s> (<kind>): content.<field> …`). It also refuses the script wherever the kit validates it (`timeline`, `render`), as every validation rule does.
    - No new check stage.
  - **The rules.** The message tails are pinned; the scene prefix is validation's. Every item id, target and series name in a message is written through `escapeLine`, and every named unit through `unitText` (`unitName` in `report-data.mjs`, the same text; `no unit` for `""`). A display is not a named unit: the share rule's `<sum><unit>` is the sum's number text followed by the unit as written (nothing for `""`), and `<whole display>` is the whole item's `display`.
    - **Share parts exceed the whole.**
      - The check runs only after the existing part checks pass: unknown item, repeat, and the whole's unit.
      - When the parts' exact sum is greater than the whole's value, the error is at `content.parts`: `parts sum to <sum><unit>, more than the whole <whole id> (<whole display>)`.
      - The sum is exact. It uses `report-data.mjs`'s rational arithmetic (`rational`, `add`, `decimalText` at the parts' largest decimal places), never a float. The data module exports one function for it, `partsOverWhole(points, whole)`, with `whole` the resolved item object, returning the message tail or `undefined`; `shareParts` calls it. `rational`, `add` and `decimalText` stay private.
      - A sum equal to the whole passes, and so does a smaller one.
    - **A series mixes units.** This applies to every series field: `trend.series`, `ranking.series` and the report `chart.points`. They share `series()` (`bin/script-schema.mjs:398`).
      - The check runs after `resolveSeries` resolves the points.
      - When the points carry more than one unit, the error is at the field: `mixes units: ` followed by one `<name> (<unit>)` entry per unit, joined by `, `, with nothing after the last. Each unit is listed once, named by its first point in series order, and units appear in the order first seen.
      - A point's name is its item id, or the row label for a table series.
      - A unit is written as `unitText` writes it (`no unit` for `""`).
      - Share parts are not a series field: their unit rule stays the whole's unit.
    - **`target-progress` units differ.**
      - The check runs in `resolveProgress` (`bin/report-data.mjs:510`), after both items are known and before the zero target and the figure limit.
      - When the actual's unit differs from the target's, the refusal is at `target`: `names <target> in <unit>, not the actual's unit <unit>`.
    - The figure-length rule is task 2.3's and is unchanged; `tests/report-schema.test.mjs:700–716` already shows it naming the scene, which covers the issue's fourth rule.
  - **Only approved kinds.** A scene whose kind is outside the report kind set is refused as an unapproved kind before any data check runs, so none of these rules reports on it.
  - **Spec delta.** "Report scenes keep figures honest" names the report `chart` beside `trend` and `ranking`, because the rule lives on the shared series field.
  - **Tests** (red before the change, unless marked characterization; a characterization is green at `b0d4db8` and is not counted in the red run):
    - **`tests/report-schema.test.mjs`, through `sceneMessages`/`inFirst`:**
      - **Share:**
        - parts summing to 120 of a whole of 100 fail with the pinned tail (the spec scenario);
        - decimal parts `0.1` and `0.21` of a whole `0.3` fail stating `0.31`;
        - unitless parts `70` and `50` of a unitless whole `100` fail with `parts sum to 120, more than the whole <id> (100)`;
        - characterization: parts summing exactly to the whole pass, with `0.1` and `0.2` of `0.3`, a case a float sum would refuse;
        - characterization: a part in another unit reports the unit error only, with no sum error.
      - **Series**, for each of `trend`, `ranking` and `chart`:
        - an item list in `万元` and `家` fails naming both units (the spec scenario);
        - a table column whose cells carry `%` and no unit (a stored cell's unit is `""` or `%`) fails, naming the row labels;
        - a single-unit series passes (characterization).
      - **`target-progress`:**
        - an actual in `万元` against a target in `家` fails at `content.target`;
        - characterization: unknown items still report first (`:694–696`).
    - **`tests/check-rules.test.mjs`, through `schemaRule`:** one report per rule fails stage 1 with that rule's full message, naming the scene. Use the existing report fixture helpers.
    - **The approved-kinds seam** (characterization; validation stops at the shape stage, as `:1163–1169` shows): a report with a share whose parts exceed its whole, validated with a kind set lacking `share` (`messagesOf(raw, TABLES, { reportKinds })`). It reports the unapproved kind and no sum error.
    - **`tests/report-data.test.mjs`:** `resolveProgress` refuses differing units at `["target"]`, ahead of a zero target.
    - **Characterization:** `new --preset report`'s example still validates unchanged (`tests/kit.test.mjs`).
  - **Declared updates.** `tests/report-schema.test.mjs:730`, `passes(withScene("share", share(["a", "sales_ly"])))`: its parts sum to more than `sales`. The passing case gets parts within the whole. No other existing assertion changes; any further one is a deviation the PR names.
  - **Evidence.**
    - The Node tests run green against the `b0d4db8` baseline of 933.
    - A red run of the new tests on a `b0d4db8` tree.
    - `./tests/test-project-structure.sh`.
    - The Linux replica of `template-tests`.
    - gitleaks.
    - No workspace image and no in-image run: the change is in `bin/` validation, which the Node tests run in full, and no rendered output changes.
  - **Non-goals:**
    - `kit status` (5.2);
    - the figures file (5.3);
    - props-level checks in the gallery schema (`reportPropsSchema`), which renders approved samples, not scripts;
    - rules for negative parts or for `kpi-grid`;
    - the table control-character refusal (#1012).
  - **Residual risk.** The rules see figures as the data declares them. A wrong whole or a mislabelled unit in the source passes.
  - **Amendment (2026-12-07, done).** OCU PR 296 merged as `47e5065`, with reviewed head `13bab1f`.
    - **Evidence.**
      - Node tests: 944/944 (base 933, +11: report-schema +7, check-rules +3, report-data +1).
      - Red run on a `b0d4db8` tree: 7 fail, and the four characterizations are green.
      - The new `bin/` code with the old tests fails only the declared `:730`.
    - **CI.** The Linux replica of `template-tests` ran 944 tests: 940 pass, 0 fail, 4 skip (the root mode-000 cases). `@rspack/binding-linux-x64-gnu` was present after `npm ci`.
    - **Messages**, one per rule:
      - `content.parts parts sum to 1060万元, more than the whole q3_plan (1000万元)`
      - `content.series mixes units: north (万元), sales_growth (%)`
      - `content.target names q3_plan in 家, not the actual's unit 万元`
    - **Deviations.**
      - `partsOverWhole` also writes `<sum><unit>` and `<whole display>` through `escapeLine`. This follows `overFigureLimit` and keeps every message on one line; it differs only for a unit holding U+2028 or U+2029.
      - The declared update at `:730` keeps the parts and changes the whole to `total` (1568 ≤ 2328).
      - The series helper is named `seriesUnits`, apart from `report-data.mjs`'s `mixedUnits`, which works on derived-item operands.
    - **Review.** Round 1 had two seats and was clean. Notes, not defects:
      - **Rounded percent parts.** The share sum adds the parts' displayed texts, so percent parts rounded from `ratio` items can sum just over their whole and are refused (16.7 + 16.7 + 66.7 = 100.1 of 100%). Absolute parts avoid this, as the example does. Task 6.2 must say so.
      - `src/kit/scenes/Share.tsx:16–17`'s comment ("refusing it is kit check's, task 5.1") is now true, and its wording can be updated later.

- [x] 5.2 `kit status` after a passing report check prints the three report questions and the derived-item listing. Verify with a `status` output test on a passing report fixture.

  **Task 5.2 required evidence** (issue #972; authoritative where it is more specific than the bullet above). Line references are OCU `remotion-template` at `47e5065`.
  - **Triage.** This is a feature, and the fixture level is expanded, as the group declares. It is one OCU PR in `remotion-template/bin` and its tests. No gallery review is needed: no component, sample or approval changes.
  - **Scope against the design.** Design Decision 10 says the figures file's list also prints from `kit status`. This task follows the spec (`spec.md:110`, "every derived item with its operation and its operands' display text") and the proposal ("every derivation") instead: status lists derived items only. Quoted and table items appear in the figures file (5.3).
  - **Where the listing comes from.** The check that passed computes it, and `kit status` only prints it. Status never validates `script.json` again, so what it prints is what the check validated.
    - In `hashRule` (`bin/check-rules.mjs:399–421`), the pass of a report, meaning a run whose stage 1 returned `items`, gains `report: { derived: derivedLines(state.items) }`. The function is `bin/report-data.mjs:423`, and its lines keep data order.
    - An explainer's pass is unchanged and has no `report` key (`tests/check-rules.test.mjs:852`).
    - The worker writes the pass into `result.json` unchanged (`bin/check.mjs:45`).
    - The doc comments that describe the pass as `{hash, sheet, tiles}` name `report` too: `bin/check-rules.mjs:491`, `bin/check.mjs:23–24` and `bin/job.mjs:247–249`.
  - **The questions.** `bin/checklist.mjs` gains `REPORT_CHECKLIST`, frozen, with the spec's three questions verbatim:
    1. `Does every figure carry its unit?`
    2. `Do compared figures share their scope?`
    3. `Is every statement backed by the material?`
  - **Status output** (`bin/status.mjs:40–52`, the passed case). The pinned lines are below.
    - **Report present.** The image output is unchanged. After the ten questions come:
      - `answer each report question yes or no against the user's message and attachments; on any no, fix the project and run node bin/kit.mjs check again:`
      - the three questions as `  1. …` to `  3. …`;
      - the derived listing:
        - with derived items, `derived items (id = operation(operands' display) = display):`, then one `  <line>` per derived item;
        - with none, `derived items: none`.
      - There are no blank lines anywhere in the output, as today.
      - The exit code stays 0.
    - **Report key absent.** The output is exactly today's, as for an explainer.
    - **Malformed report.** A `report` that is present but not exactly `{derived: [string, …]}` (an extra key, a non-array, or a non-string entry) gives:
      - right after `kit status: check passed`, the line `no report listing from this run; run node bin/kit.mjs check again`;
      - nothing else, and exit 1.
      - This is checked after the sheet check and before anything else is printed.
  - **Tests.** Each is red before the change unless marked as a characterization, which is green at `47e5065` and not counted in the red run.
    - **`tests/kit.test.mjs` status, for a hand-written passed `result.json`:**
      - A report with two derived lines prints the full stdout: the image output from `passedOutput`, then the report block. Assert the exact text and exit 0.
      - A report with `derived: []` prints `derived items: none`.
      - A malformed `report` prints the pinned refusal and exits 1. Cover five cases: `{}`, `{derived: "x"}`, `{derived: [1]}`, `{derived: [], x: 1}` and `null`.
      - Characterization: `:914`, the explainer passed output, is unchanged.
    - **`tests/check-rules.test.mjs` `runChecks`.** A report project runs to a pass with the stub probe and stub sheet, as `:840–852` does for an explainer. Build the project from the report fixture helpers (`tests/fixtures/report/`).
      - The script is `reportScript(edit)`, pushing a second derived item, `sales_diff = diff(sales, sales_ly)`. No rule refuses an unused data item. Build it with `customRoot`, `reportFiles` and `writeFiles`, as `:1080–1093` does.
      - The pass equals `{hash, sheet, tiles, report: {derived}}`, with `derived` exactly `["sales_growth = growth(1260万元, 1068万元) = 18%", "sales_diff = diff(1260万元, 1068万元) = 192万元"]`.
    - **A `REPORT_CHECKLIST` test** in `tests/kit.test.mjs`: the three strings, frozen. It imports `bin/checklist.mjs` dynamically inside the test, as `tests/check-rules.test.mjs:11–12` describes, so the file still loads on the `47e5065` tree. The status tests keep literal strings, as `passedOutput` does.
  - **Declared updates.** None. An explainer's pass, its status output and `CHECKLIST` are unchanged. Any change to an existing assertion is a deviation, and the PR names it.
  - **Evidence.**
    - The Node tests run green against the `47e5065` baseline.
    - A red run of the new tests on a `47e5065` tree.
    - `./tests/test-project-structure.sh`.
    - The Linux replica of `template-tests`.
    - gitleaks.
    - **In-image check and status.** In a workspace image of the head, built from a clean snapshot, run `new r --preset report`, then tone WAVs, `voice-import`, `timeline`, `check` (wait for a pass), then `status`.
      - The PR records the status output.
      - It must hold the ten image questions, the three report questions, and one line per derived item of the example. These are `sales_growth`, `east_share` and `collection_pp`, each in the form `<id> = <op>(<operand displays>) = <display>`.
      - No render is needed.
  - **Non-goals:**
    - recording the model's answers (the checklist stays advisory);
    - the figures file (5.3);
    - further report questions (design: "Not yet specified");
    - a status listing of quoted or table items.
  - **Residual risk.** A report check result written before this change has no `report` key, so status prints only the image questions until the check is run again.
  - **Amendment (2026-12-07, done).** OCU PR 297 merged as `fb91ac0` (reviewed head `7372c22`).
    - **Evidence.**
      - Node tests: 949/949 (base 944, +5: kit +4, check-rules +1).
      - Red run on a `47e5065` tree: the 5 new tests fail, and the explainer characterizations stay green.
      - The diff only adds tests.
    - **CI.** The Linux replica of `template-tests` ran 949 tests: 945 pass, 0 fail, 4 skip (the root mode-000 cases).
    - **Image.** `open-computer-use:wip972` `sha256:a203199b…892b`.
      - In-image run: `new r --preset report`, `timeline` (4844 frames), `check` passed, then `status` exited 0.
      - The output was 25 lines with no blank lines: the ten image questions, the three report questions and the example's three derived lines:
        - `sales_growth = growth(1260万元, 1068万元) = 18%`
        - `east_share = ratio(630万元, 1260万元) = 50%`
        - `collection_pp = pp-diff(93%, 88%) = 5个百分点`
    - **Choices this task left open.**
      - `sales_diff` has the label `销售额同比增加`.
      - The `runChecks` test's tiles are constants derived from the fixture's scene ends.
      - "Exactly `{derived}`" is checked as one own key named `derived`.
    - **Review.** Round 1 had two seats and was clean. The PR body was amended to carry the full in-image status output.

- [x] 5.3 `kit render` publishes `<name>.figures.json` (design Decision 10) for reports only, and only when the MP4 is published. Verify with render-job tests: a report publishes both files, and the figures file lists every data item's source, each `target-progress` percent with its actual and target, the table cells shown by `table` and series scenes, and the expanded narration; a failed render publishes neither; an explainer publishes no figures file.

  **Task 5.3 required evidence** (issue #973; authoritative where it is more specific than the bullet above). Line references are OCU `remotion-template` at `fb91ac0`.
  - **Triage.** Feature, fixture level expanded, as the group declares. One OCU PR in `remotion-template/bin` and its tests. No gallery review: no component, sample or approval changes.
  - **Consumers.**
    - **The eval driver (task 1.3).** It collects `<name>.figures.json` beside a valid MP4 as a regular file of at most 4 MiB (`MAX_FIGURES_BYTES`) and does not parse it.
    - **The material check (task 7.1).** It matches every figure, as number text plus unit, to the request, an attachment cell or a listed derivation, and reports each unmatched figure with its scene.
    - The format below is the contract between this task and 7.1.
  - **The file.** `/mnt/user-data/files/<name>.figures.json`, UTF-8, written as `JSON.stringify(file, null, 2) + "\n"` with keys in the order below.
    - **`version`:** `1`.
    - **`video`:** `<name>.mp4`.
    - **`sha256`:** the hex sha256 of the published MP4's bytes, taken from the rendered video before it is copied. It binds the pair: a figures file beside another render's MP4 no longer matches the sha256 that the driver's manifest records.
    - **`items`:** every data item, in data order, each `{id, label, text, unit, display, source}`. `label` is the expanded label (`expandedCopy`). `source` is `resolveData`'s source as it is:
      - `{quote}`;
      - `{table, row, column}`;
      - or `{op, of, operands}`, where `operands` holds the operands' display texts.
    - **`scenes`:** every scene, in playback order, each `{where, kind, narration, items, cells, progress}`.
      - `where` is `playbackWhere`'s text: `hook`, `chapter <c> <name>, scene <s> (<kind>)`, `summary` or `end-card`.
      - `narration` is the playback copy's expanded narration, sentences of blocks as in the script. It is `[]` for a scene with none.
      - `items` lists the ids of the data items the scene shows, each once, in order of first appearance:
        - first the content's figure fields, in the order the scene's schema declares them:
          - `key-number.figure`;
          - each `kpi-grid` item's `figure`, then its `compare`;
          - `target-progress.actual`, then `target`;
          - `share.whole`, then `parts`;
          - an item-list `series` or `points`;
        - then every `{<id>}` placeholder in the raw labels of the items those figure fields name, in the same order;
        - then every placeholder in the raw script's content text fields, in the order the kind's content schema declares its keys, depth first;
        - then every placeholder in its narration.
      - `cells` lists every table cell the scene shows, each `{table, row, column, display}`, display being the cell's text and unit as drawn:
        - a `table` scene's non-empty cells, row by row in the content's row order, then column order. Text cells are included and empty cells are not.
        - a table series' points, in series order, unsorted for a ranking.
        - Otherwise `[]`.
      - `progress` is `{actual, target, display}` for a `target-progress` scene: the two item ids and `resolveProgress`'s display. It is `null` for every other scene.
    - These are the only figures the kit draws that are not an item display or a table cell. The target-progress percent is listed, a share draws no part percent (`Share.tsx:13`), and charts draw no axis ticks.
  - **The builder.** A new Remotion-free module, `bin/figures.mjs`, with its paired test file `tests/figures.test.mjs`.
    - It exports `figuresText(validated, tables, video, sha256)`, the file's text from `validateScript`'s report result (`script`, `items` and `playback`).
    - It reuses `resolveSeries` and `tableGrid`/`resolveTable`, so the cells are what the scene draws, and `resolveProgress` for the percent.
    - Placeholder ids come from a new `placeholderIds(text)` in `bin/report-data.mjs` over the same `PLACEHOLDER` pattern `expandText` uses.
    - `render.mjs`'s `readProject` keeps the validated result, which it drops today (`bin/render.mjs:61–83`).
  - **Size.** The PR states the worst-case file size for real inputs from the script limits (`DATA_LIMIT` 200 items, `OF_LIMIT` 50 operands, quote 200 code points, the scene and narration limits), with table headers and row labels as `kit data` reads them from an ordinary sheet. It must be under 4 MiB. A pathological table header (no limit caps it, and each series cell repeats its column) can exceed that. The driver then skips the file as `too large`, and this is a residual risk.
  - **Publish** (`bin/render.mjs` `publish`, :206–228), for a report only. An explainer's publish is unchanged.
    1. Remove the stale partials of both files. The new partial is `.<name>.figures.json.<token>.partial`. `startPrecondition` sweeps it too, for every preset.
    2. Refuse before writing anything when either target (`<name>.mp4` or `<name>.figures.json`) is a symlink (`<path> is a symlink; not replaced`) or is not a regular file (`<path> is not a regular file; not replaced`).
    3. Write the figures partial, created exclusively (`wx`, as `COPYFILE_EXCL` for the MP4), and fsync it. Copy the MP4 partial and check its size, as today. A failure removes both partials and is the reason `publish: <message>`.
    4. When a stop has arrived, remove both partials. Nothing is published.
    5. Rename the MP4 partial over its target, then the figures partial over its target.
       - If the first rename fails, both partials are removed, nothing is published, and the reason is `publish: <message>`.
       - If the second rename fails, the figures partial is removed and the result is failed with `publish: <message>`. The MP4 is already published, and the sha256 shows the mismatch.
  - **Unchanged.** The render result keys and `kit status`'s render lines. An explainer render leaves any existing `<name>.figures.json` untouched.
  - **Spec delta.** "Report figures are published with their sources" also lists each `target-progress` percent with its actual and target, and the video's name and sha256.
  - **Tests** (red before the change unless marked characterization).
    - **`tests/figures.test.mjs`:**
      - **`reportScript()` with `video` `r.mp4` and a fixed sha256.** The text equals `JSON.stringify(expected, null, 2) + "\n"`, where `expected` is exactly:
        - `items`, in this order:
          - `sales`: `{label: "三季度销售额", text: "1260", unit: "万元", display: "1260万元", source: {quote: "三季度销售额1260万元"}}`
          - `sales_ly`: `{… "1068" … source: {quote: "去年同期1068万元"}}`
          - `sales_growth`: `{label: "销售额同比增长", text: "18", unit: "%", display: "18%", source: {op: "growth", of: ["sales", "sales_ly"], operands: ["1260万元", "1068万元"]}}` (the spec scenario)
          - `east`: `{label: "华东销售额", text: "630", unit: "万元", display: "630万元", source: {table: "q3-销售", row: "华东", column: "销售额"}}`
        - `scenes`, in this order:
          - `hook`, kind `cover`: narration `[["三季度销售汇报"]]`, `items: []`;
          - `chapter 1 业绩, scene 1 (key-number)`, kind `key-number`: narration `[["销售额1260万元", "同比增长18%"]]`, `items: ["sales", "sales_growth"]`;
          - `chapter 1 业绩, scene 2 (trend)`, kind `trend`: narration `[["月度走势"]]`, `cells` the `monthly` 销售额 cells 7月 `400`, 8月 `420` and 9月 `440`;
          - `chapter 2 区域, scene 1 (key-number)`, kind `key-number`: narration `[["华东630万元", "去年1068万元"]]`, `items: ["east", "sales_ly"]`;
          - `summary`, kind `summary`: narration `[["销售额1260万元"]]`, `items: ["sales"]`;
          - `end-card`, kind `end-card`: `narration: []`.
        - In every scene, an `items` or `cells` not listed above is `[]`, and `progress` is `null`.
      - **`batchBScript()`:**
        - the kpi-grid's `items` are `["sales", "sales_growth", "east"]`;
        - the target-progress's `items` are `["q3_done", "q3_plan"]`, with `progress` `{actual: "q3_done", target: "q3_plan", display: "106.4%"}`;
        - the share's `items` are `["sales", "east", "south", "north"]`.
      - **`batchCScript()`:**
        - the ranking's `items` are `["north", "east", "south"]`, in series order;
        - the chart's `cells` are 华东 `93%`, 华南 `87.5%` and 华北 `78.0%`.
      - **`batchDScript()`:** the table's `cells` are the ten non-empty cells row by row: 华北 `180`, `78.0%`, `新增门店`; 西南 `80`, `101%`; 华东 `630`, `93%`, `重点区域`; 华南 `250`, `87.5%`.
      - **`placeholderIds`:** the ids in order, with repeats, and `[]` for text without placeholders.
      - **A placeholder in a named item's raw label:** in `batchBScript`, `q3_plan`'s label is edited to `计划{sales}`. The target-progress scene's `items` become `["q3_done", "q3_plan", "sales"]`.
    - **`tests/render-job.test.mjs`, with the stub renderer:**
      - a report render publishes both files, and the figures file equals `figuresText` for the project with the sha256 of the stub video;
      - a failed render (the renderer throws, and separately the verify fails) publishes neither file;
      - an explainer render publishes no figures file and leaves an existing one untouched;
      - a stop after the copy publishes neither and leaves no partial;
      - a symlinked figures target is refused with its message, and neither file is published;
      - over a planted previous MP4 and figures file with another sha256, a report render replaces both;
      - a stale figures partial is removed at start (also for an explainer) and in publish;
      - a report whose MP4 copy fails leaves no figures partial, and a previous figures file stays byte-identical;
      - when the second rename fails, the result is `publish: <message>` (the `copy` seam creates a directory at `<name>.figures.json` after step 2's check), the MP4 is replaced, and no partial is left.
    - **`tests/job.test.mjs:584`:** the import rule holds for `figures.mjs`.
  - **Declared updates.** `tests/job.test.mjs:603–617`, the exact static import list of `bin/render.mjs`, gains `./figures.mjs`, and `node:crypto` if the sha256 is taken in `render.mjs`. No render-job assertion changes: none lists the files directory beyond `.partial` names. Any other change is a deviation the PR names.
  - **Evidence.**
    - The Node tests, green against the `fb91ac0` baseline.
    - A red run of the new tests on a `fb91ac0` tree, and the conflict check.
    - `./tests/test-project-structure.sh`.
    - The Linux replica of `template-tests`.
    - gitleaks.
    - **In-image end to end** in a workspace image of the head: `new r --preset report`, tone WAVs, `voice-import`, `timeline`, `check` passed, then `render` published. The PR records:
      - both published files' names and sizes;
      - that the figures file's `sha256` equals the MP4's;
      - its `sales_growth` item (`growth` of `1260万元` and `1068万元`, displaying `18%`);
      - its scene count;
      - the whole file.
  - **Non-goals:**
    - the scenes' expanded on-screen text, which the material check reviews from key frames (eval spec);
    - naming the figures file in the render result or `kit status`;
    - removing a figures file when an explainer renders under a report's name;
    - collection (#953, done) and matching (#977).
  - **Residual risk.**
    - If the second rename fails, the new MP4 sits beside the previous figures file. The `sha256` exposes it.
    - The file lists what the data declares, so a wrong source passes here and is the material check's to catch.
  - **Amendment (2026-12-07, done).** OCU PR 298 merged as `c5e8c79`. The reviewed head is `cfb9881`: the implementation `e234dbc` plus fix pass 1.
    - **Evidence.**
      - Node tests: 965/965 (base 949; `figures.test.mjs` +7, render-job +9).
      - Red run on a `fb91ac0` tree: 14 fail. The two render-job characterizations are green there: a failed render publishes neither file, and an explainer render publishes no figures file.
      - The conflict check (new `bin/`, old tests) fails only the declared import list.
      - Worst-case size for real inputs: 1.50 MiB, counted in UTF-8 bytes.
    - **CI.** The Linux replica of `template-tests` at `cfb9881` ran 965 tests: 961 pass, 0 fail, 4 skip (the root mode-000 cases).
    - **Image.** `open-computer-use:wip973` `sha256:93234e7c…4d74`.
      - In-image end to end: `new r --preset report`, `timeline` (19 scenes, 4844 frames), `check` passed, `render` published.
      - `r.mp4` is 8,943,526 bytes. `r.figures.json` is 11,402 bytes, with 12 items and 19 scenes.
      - The file's `sha256` equals the MP4's `shasum` (`7d62eb76…1b29`).
      - `sales_growth` is the spec scenario: `growth` of `1260万元` and `1068万元`, displaying `18%`.
      - The full file is in the PR body.
    - **Deviations.**
      - `bin/script-schema.mjs` gains `contentTexts(kind, content)`, a fourth `bin/` change. It walks the content schema's own text fields, so table references (`table`, `columns`, `rows`) are never read as text.
      - A sha256 or builder failure is the reason `publish: <message>`.
      - `job.test.mjs:584` gains the `figures.mjs` import assertion and a title naming it.
    - **Review.**
      - Round 1 had three seats. Test-evidence found two P2 problems:
        - no test could go red on the expanded `items[].label` or on content-text placeholders;
        - the PR lacked the full in-image file.
      - Fix pass 1 added tests only. Each new assertion was shown red under a scratch mutation of `bin/figures.mjs`. The re-review was clean.
      - Notes, not defects:
        - The ordering step "item-label placeholders before content text" has no test of its own.
        - Task 7.1 must compare the file's `sha256` with the manifest's MP4 entry before it trusts the file. It refuses a mismatch, as above.

Suggested fixture level: expanded - it adds a check gate and a published file format that the evaluation reads.
Minimal mergeable slice: task 5.1 alone. The rules fail only report scripts, and none run in production.

## 6. Image test and skill text (OCU)

- [x] 6.1 `tests/test-docker-image.sh` runs an offline report fixture in the built image:
  1. `new --preset report`;
  2. `data` on a fixture `.xlsx`;
  3. `voice-import` with fixture audio;
  4. `timeline`;
  5. `check`;
  6. `render`.

  It asserts that the MP4 and the figures file exist. Verify by running it on the release build host for the PR's commit, and record the output in the PR.

  **Task 6.1 required evidence** (issue #974). Line references are OCU at `c5e8c79`.
  - **Fixture level: compact.** The only selected risk pack is **Tests / CI**: one section is added to `tests/test-docker-image.sh`. No other pack is selected, because no product file changes.
  - **The run.** OCU `build.yml`, which holds the image smoke step, is disabled on the fork. The orchestrator's Mac is the release build host here, as for the explainer kit's task 7.1, and stands in for that step:
    - `./tests/test-docker-image.sh <image>`, where `<image>` is built with `docker build --platform linux/amd64` from a clean `--no-local` clone at the reviewed head;
    - under amd64 emulation, not on the shared evaluation host, because other sections start containers with network access;
    - every section must pass, the new one included. A section that also fails on an image of `c5e8c79` under the same emulation is listed with both outputs, and it must not be the new section.
  - **Shape.**
    - A new section, `[19/19] Offline report path`, goes after section 18 (`[18/18] Offline free-form render`, :1372) and before `test_browser_cli_config`. The `[N/18]` labels become `[N/19]`. Nothing else in sections 1–18 changes.
    - **Container.** One container through `run_in_container_verbose` (:45) with section 17's empty `/etc/hosts` and `/etc/resolv.conf` mounts (:1352–1358).
      - The timeout is the smallest multiple of 300 s that is at least twice the measured wall time of a green run. The PR records both numbers.
    - **Protocol.** The container prints one `reportN=OK: <detail>` or `reportN=FAIL: <reason>` line per step, each detail ending with the step's wall time. The host parses them as section 17 parses `kitN=`:
      - a missing line is `no checker output`;
      - after the first failed step the container prints nothing more;
      - the container's exit status is one more pass or fail.
  - **Steps.** Every command after `new` runs as `node bin/kit.mjs <cmd>` in the project. 0. **Offline.** As section 17's step 0: both files are 0 bytes, and `getent hosts localhost` fails.
    1. **`new`.** `node /opt/remotion-template/bin/kit.mjs new report-smoke --preset report` exits 0. Its stdout and stderr together are `/home/assistant/videos/report-smoke`.
    2. **`data` on a fixture `.xlsx`.**
       - Python writes `/mnt/user-data/files/三季度销售.xlsx` in the container, with the image's `openpyxl` and no committed binary. It holds one sheet of literal cells (no formula) with the example's `三季度销售` table: label header `地区`, columns `销售额` and `完成率`, and rows 华东 630/96%, 华南 380/91% and 华北 250/85%.
       - `node bin/kit.mjs data 三季度销售.xlsx` exits 0 with `replaced data/三季度销售.json`.
       - The written table equals `/opt/remotion-template/examples/report/data/三季度销售.json` in `version`, `label_header`, `columns` and `rows`. The project's copy is overwritten, so the comparison reads the image's example.
       - Its `source` is `{file: "三季度销售.xlsx", sheet: <the sheet's name>, sha256: <the file's sha256>}`.
       - The implementer picks how the percent cells are stored (for example a `0%` number format), so that `kit data` reads `96%` as text `96` and unit `%`. The PR records the choice.
    3. **Fixture audio.** For every JSON line `kit voice` prints, write `/mnt/user-data/files/<filename>` as section 17's sine tone, at `REPORT_TONE_SECONDS`. The detail is the block count.
    4. **`voice-import`** exits 0 with `imported N of N`.
    5. **`timeline`** exits 0. `timeline.json`'s `totalFrames` is in [1800, 5400], and the detail prints it.
    6. **`check`** exits 0 with `started`. `status` is polled every 2 s while it exits 3. It must then exit 0 with `kit status: check passed`, four `tile` lines, the line `  1. Does every figure carry its unit?`, and the line `  sales_growth = growth(1260万元, 1068万元) = 18%`.
    7. **`render`** exits 0 with `started`. `status`, polled the same way, must exit 0 with `kit status: render succeeded: /mnt/user-data/files/report-smoke.mp4`.
    8. **Published files.**
       - `ffprobe` shows one h264 yuv420p video stream with `nb_frames` equal to `totalFrames`, and one aac audio stream.
       - `report-smoke.figures.json` exists and parses.
         - Its `video` is `report-smoke.mp4`.
         - Its `sha256` equals `sha256sum` of the MP4.
         - Its `sales_growth` item has `display` `18%` and source `{op: "growth", of: ["sales", "sales_ly"], operands: ["1260万元", "1068万元"]}`.
         - Its scene count equals `timeline.json`'s.
       - `find /mnt/user-data/files -name '*.partial'` prints nothing.
  - **`REPORT_TONE_SECONDS`** is a constant in the new section: the shortest whole millisecond for which `kit timeline` accepts the example (`totalFrames` ≥ 1800). The implementer finds it in the image, and records it with the frames at that value and at 1 ms less, which is refused.
  - **This is the first run of the report path under `test-docker-image.sh`.** If a step fails because of the kit, the example or a component, stop and report. Do not edit them.
  - **Red first.** The section is new, so the red cases are mutations. Each runs once on a copy of the script against the same image, then is reverted:

    | Mutation                                                                                       | Expected red                          |
    | ---------------------------------------------------------------------------------------------- | ------------------------------------- |
    | the fixture `.xlsx` gives 华东 销售额 `631`                                                    | `report2` FAIL naming the table       |
    | step 4 skipped                                                                                 | `report5` FAIL naming a missing block |
    | step 6 skipped                                                                                 | `report7` FAIL (no passing check)     |
    | the expected `sales_growth` line in step 6 changed to `= 19%`                                  | `report6` FAIL                        |
    | the expected frame count off by one in step 8                                                  | `report8` FAIL                        |
    | `report-smoke.figures.json` removed before step 8                                              | `report8` FAIL naming it              |
    | a `.report-smoke.figures.json.<32 hex>.partial` planted in `/mnt/user-data/files` after step 7 | `report8` FAIL naming it              |

  - **Green.** The full `./tests/test-docker-image.sh <image>` passes on the clean-clone image at the head. Record the new section's nine detail lines and its total time.
  - **Static checks.**
    - `bash -n tests/test-docker-image.sh`.
    - `shellcheck` on it, if installed, with no new warnings against `origin/main`.
    - `tests/test_remotion_image.py` and `tests/test-project-structure.sh` pass.
  - **Must preserve.**
    - Only `tests/test-docker-image.sh` changes.
    - Sections 1–18 keep their commands and their pass and fail lines, apart from the `[N/19]` labels.
    - `run_in_container_verbose`'s callers keep their timeouts.
  - **Non-goals:**
    - skill text (6.2);
    - re-enabling `build.yml`;
    - real speech (8.1);
    - a committed `.xlsx` fixture.
  - **PR record.** The issue's acceptance box ("passes on the release build host for the PR's commit") is met by the run above. The PR names the image, its build and the full script's result.
  - **Amendment (2026-12-07, done).** OCU PR 299 merged as `22771ca`, reviewed head `3afc982`.
    - **Choices left open.**
      - `REPORT_TONE_SECONDS` is 0.920. In the image, 0.920 s gives 1802 frames; 0.919 s gives 1788 frames and is refused with `outside 60–180 s`.
      - The timeout is 600 s, against a measured 164 s.
      - The percent cells are the fractions 0.96, 0.91 and 0.85 in the built-in `0%` format, and the sheet is named `三季度销售`.
    - **Evidence.**
      - Image `open-computer-use:wip974` `sha256:fd9ec596…27c3`, built from a clean clone at `c5e8c79`. It equals an image of the head because `.dockerignore` excludes `tests/`.
      - The full `tests/test-docker-image.sh` passed with 122/0, run twice: section 19 took 164 s and then 161 s.
      - All seven mutations went red at the stated `reportN`.
      - shellcheck: 58 notes on both base and head.
    - **Deviations.**
      - The mutations ran on a copy cut down to the helpers, section 19 and the summary, byte-identical to the head's.
      - `tests/test_remotion_image.py` has one failure, which predates this task: `test_skill_names_every_kit_command_and_no_other` fails identically at `c5e8c79`. Since #966, the `new` usage reads `new <name> [--preset report]`, and no skill file teaches it. Task 6.2 fixes this.
    - **Review.**
      - The spec-compliance seat was clean.
      - The test-evidence seat found one P2: the 0.919 s refusal had no saved log. Fix pass 1 was evidence only and added that log. The re-review was clean.

- [x] 6.2 `skills/public/remotion/report-kit.md` covers:
  - step 0, the material checklist with one question when it is incomplete;
  - `--preset report`;
  - `kit data`;
  - data items, the percent convention and placeholders;
  - a share's parts as absolute figures, not percents rounded from `ratio` items, whose displayed sum can exceed the whole (task 5.1's sum rule);
  - the approved report kinds;
  - the remaining steps.

  `SKILL.md` is not changed. Verify with the static skill test: the kind list equals the approved report kinds, the material step comes first, and `custom` is not offered.

  **Task 6.2 required evidence** (issue #975). Line references are OCU at `22771ca`.
  - **Fixture level: compact.** The only selected risk pack is **Skill text / static tests**. No runtime file changes, so no other pack is selected.
  - **Changed files.**
    - `skills/public/remotion/report-kit.md`, new.
    - `tests/test_remotion_image.py`.
    - Four records list every MIT skill file. Precedents `6cb738f` and `5b369ad` made the same edits for `explainer-kit.md`:
      - `CLAUDE.md` :26;
      - `NOTICE` :22;
      - `skills/README.md` :14;
      - `tests/test-project-structure.sh` :190–197.
    - `SKILL.md`, `explainer-kit.md`, `free-form.md` and every `remotion-template/` file stay unchanged.
  - **`report-kit.md`.** It is in English, like `explainer-kit.md`, and opens with the same two-line MIT SPDX and copyright header. The rest of this list pins its content.
    - **`## Steps`** is a numbered list from `0.`, one line per step. Steps 1–8 are numbered as `SKILL.md`'s steps 1–8. That is the numbering the shared `explainer-kit.md` sections use when they say "run step 4 again" or "go on to step 8". Its lines, in order:
      - `0.` Material checklist: see "Material checklist"; do this before writing `script.json`.
      - `1.` `node /opt/remotion-template/bin/kit.mjs new <name> --preset report`, then `cd /home/assistant/videos/<name>`, then `node bin/kit.mjs data "<path>"` for each table attachment.
      - `2.` Write `script.json`.
      - `3.` Images, for `image-callouts`: `node bin/kit.mjs image "<path>"`.
      - `4.` Voice: `node bin/kit.mjs voice`, `generate_speech`, `node bin/kit.mjs voice-import`.
      - `5.` `node bin/kit.mjs timeline`.
      - `6.` `node bin/kit.mjs check`, then `node bin/kit.mjs status`.
      - `7.` `view` the contact sheet. Answer the image questions and the report questions that `status` prints, and check each derived item it lists; on any "no", fix the script and check again.
      - `8.` `node bin/kit.mjs render`, then `node bin/kit.mjs status`. Tell the user the MP4 path and the `<name>.figures.json` beside it.

      A sentence under the list states that steps 1–8 are numbered as in `SKILL.md`, so the step numbers in `explainer-kit.md` apply. Another says that when a failure sends the model back to step 1, it reruns only `kit data`, not `new`.

    - **`## Material checklist`** holds the five items of "Content follows the user's material", in the spec's order:
      - period;
      - department or subject;
      - each figure's unit and scope;
      - the table columns to use;
      - any causes the user asks to explain.

      It states three rules:
      - When an item is missing or ambiguous, ask the user once, in one message, and wait. When nothing is missing, do not ask.
      - Every qualitative statement must restate or summarize the material.
      - An opening or closing slogan with no figure and no claim is allowed.

    - **`## The project`** gives:
      - the usage `node /opt/remotion-template/bin/kit.mjs new <name> [--preset report]` verbatim;
      - the `kit data` usage `node bin/kit.mjs data "<path>" [--sheet <name>]`;
      - `kit data`'s facts:
        - the file must be under `/mnt/user-data/files/`, as `.csv` or `.xlsx`;
        - without `--sheet`, the first sheet is read;
        - the table name always comes from the file name, so importing a second sheet of the same workbook replaces the first;
        - a re-import needs a new check.
    - **`## The script`** covers the following.
      - **Start from the example.** `new --preset report` writes an example `script.json`. Replace every data item and every scene in it.
      - **Example tables.** The tables in `data/` that `new` copies are the example's, not the user's. Refer only to tables imported with `kit data`.
      - **Authority.** `report.schema.json` is the authority for the format, not `script.schema.json`.
      - **What carries over from the explainer.** "The script" in `explainer-kit.md` still gives the narration, caption-block and length rules. Its skeleton and scene kinds do not apply.
      - **The report skeleton:**
        - a `cover` in `hook`;
        - 2–5 `chapters`, each with a name of at most 6 characters and 1–4 scenes;
        - one `summary`;
        - one `end-card` last.
      - **`data` items.** Each has an `id`, a `label`, a `unit`, and exactly one source: `value` with `quote`, `from: {table, row, column}`, or `derive: {op, of}`.
      - **Every `op`**, with what it computes.
      - **The percent convention:**
        - values are in the units shown, so a `%` value of `"93"` means 93%;
        - `个百分点` counts points;
        - `pp-diff` gives the difference of two `%` items;
        - `一半` is the one word form.
      - **Placeholders.** Narration and on-screen text carry figures as `{<id>}`. The only digits allowed bare are the period tokens and table labels.
      - **A share's parts.** Give them as absolute figures. Percents rounded from `ratio` items can display a sum above the whole.
    - **`## Scene kinds`.** This section is a table in `explainer-kit.md`'s form, one row per kind: ``| `<kind>` | <use and content fields with their limits> |``.
      - Its kinds are exactly `REPORT_KINDS` (`remotion-template/bin/script-schema.mjs`:115), in that order.
      - Their fields and limits are as the report schema gives them.
      - Under the table, one line starting `No image:` names the kinds that take no `image` in a report: every `NO_IMAGE_KINDS` entry (:285) and `chart`.
    - **Shared mechanics.** The sections "Images", "Music", "Voice", "Check and status", "Render" and "Failures" of `explainer-kit.md` apply. `report-kit.md` names them instead of copying them. The `No image:` line overrides "Images" for reports.
    - **Forbidden words.** The text never contains the whole word `custom`, in any case (`(?i)\bcustom\b`), and never contains `remotion-best-practices`.

  - **Static tests** in `tests/test_remotion_image.py`.
    - **`SKILL_FILES`.** `REPORT_REFERENCE = SKILL_DIR / "report-kit.md"` joins it, so the SPDX, `CLAUDE.md`, `NOTICE` and `skills/README.md` tests cover the new file.
    - **`REPORT_STEPS`** holds needles for steps 0–8, matched as `ROUTER_STEPS` is matched, with `_bounded` on the step's line. Matching is case-sensitive.
      - step 0: `Material checklist`, `script.json`;
      - step 1: `node /opt/remotion-template/bin/kit.mjs new <name> --preset report`, `cd /home/assistant/videos/<name>`, `node bin/kit.mjs data "<path>"`;
      - step 2: `script.json`;
      - step 3: `node bin/kit.mjs image "<path>"`;
      - step 4: `node bin/kit.mjs voice`, `generate_speech`, `node bin/kit.mjs voice-import`;
      - step 5: `node bin/kit.mjs timeline`;
      - step 6: `node bin/kit.mjs check`, `node bin/kit.mjs status`;
      - step 7: `` `view` ``, `report questions`, `on any "no"`, `check again`;
      - step 8: `node bin/kit.mjs render`, `node bin/kit.mjs status`, `.figures.json`.
    - **`test_report_kit_lists_the_steps_material_first`** asserts:
      - the numbered lines under `## Steps` are exactly `0.` to `8.`;
      - each step's line holds its needles;
      - no line before `## Steps` is numbered;
      - the section holds `numbered as in \`SKILL.md\``.
    - **`test_report_kit_material_checklist`** asserts that `## Material checklist` holds `period`, `department or subject`, `unit and scope`, `table columns`, `causes`, `once, in one message`, `When nothing is missing, do not ask`, `restate` and `slogan`.
    - **`test_report_kit_lists_exactly_the_approved_report_kinds`** asserts:
      - the first-column kinds of the `## Scene kinds` table equal `REPORT_KINDS` as a list;
      - the `No image:` line names every `NO_IMAGE_KINDS` entry and `chart`, each as a code span;
      - `(?i)\bcustom\b` and `remotion-best-practices` are absent.

      `REPORT_KINDS` and `NO_IMAGE_KINDS` are parsed from the text of `script-schema.mjs`, anchored on `^export const REPORT_KINDS = \[` and `^const NO_IMAGE_KINDS = \[`. `REPORT_CANDIDATES` holds an identical literal just above. Parsing leaves no second copy of either list.

    - **`test_report_kit_states_the_script_rules`** asserts:
      - each `OPS` entry as a code span, with `OPS` parsed from `bin/report-data.mjs`:23;
      - `` `quote` ``, `` `from` ``, `` `derive` ``;
      - `{<id>}`, `个百分点`, `一半`, `absolute`;
      - `report.schema.json`, `Replace every` (all needles in this test are case-sensitive plain substrings);
      - `/mnt/user-data/files/`, `first sheet`;
      - and that `## The script` names `explainer-kit.md`'s "The script".
    - **`test_skill_names_every_kit_command_and_no_other`** reads `report-kit.md` too, and `UNDOCUMENTED_KIT_COMMANDS` and its comment are deleted. Every kit usage is then found, including `new <name> [--preset report]` and `data`.

  - **Red first.**
    - The test changes alone, on `22771ca` with no `report-kit.md`, fail the four new tests, the command test and the licence tests over `SKILL_FILES`. Record their names.
    - With the file and the records added, all of `tests/test_remotion_image.py` passes in a clean clone. A local `remotion-template/node_modules` would fail `test_template_sources_present_and_cache_disabled`.
    - **Mutations.** Each runs once on a scratch copy of `report-kit.md` and is then reverted:

      | Mutation                                                                       | Expected red                                      |
      | ------------------------------------------------------------------------------ | ------------------------------------------------- |
      | the `ranking` row removed                                                      | `..._approved_report_kinds`                       |
      | the word `custom` added to a prose line                                        | `..._approved_report_kinds`                       |
      | `remotion-best-practices` added to a prose line                                | `..._approved_report_kinds`                       |
      | `table` removed from the `No image:` line                                      | `..._approved_report_kinds`                       |
      | steps 0 and 1 swapped                                                          | `..._steps_material_first`                        |
      | the `kit data` command moved from step 1 to a new step 2, renumbering the rest | `..._steps_material_first`                        |
      | `When nothing is missing, do not ask` removed                                  | `..._material_checklist`                          |
      | every `pp-diff` code span removed                                              | `..._script_rules`                                |
      | `report.schema.json` removed                                                   | `..._script_rules`                                |
      | the `[--preset report]` usage removed                                          | `test_skill_names_every_kit_command_and_no_other` |
      | a code span `kit publish` added                                                | `test_skill_names_every_kit_command_and_no_other` |

  - **Other checks.**
    - `node --test "remotion-template/tests/*.test.mjs"` from the repo root still passes. `registry-approvals.test.mjs` reads `explainer-kit.md` by a fixed path, and that file is unchanged.
    - `./tests/test-project-structure.sh` passes, with `report-kit.md` in its list.
    - gitleaks is clean.
  - **Must preserve.** `SKILL.md` and every other existing skill file stay byte-identical. The router tests keep passing unchanged.
  - **Residual.** No test pins the kind table's fields and limits. Review checks them against `REPORT_CONTENT` and the reused kinds' schemas.
  - **Non-goals:**
    - routing in `SKILL.md` (6.3);
    - image or runtime tests;
    - the material check script (7.1).
  - **Amendment (2026-12-07, done).** OCU PR 300 merged as `70a12a7`. The reviewed head is `386bb6b`: the implementation `334836c` plus fix pass 1.
    - **Evidence.**
      - Red, with the test changes alone on `22771ca`: 9 failed / 17 passed. These were the four new tests, the command test and the four licence tests.
      - Green in a clean clone: 26 passed.
      - All 11 mutations went red on their stated tests.
      - node tests: 965/965. `test-project-structure.sh`: OK.
      - gitleaks 8.30.1: no leaks; its reports are kept.
      - The failure dating from #966, in `test_skill_names_every_kit_command_and_no_other`, is fixed.
    - **Choices and deviations.**
      - Step 3 covers any scene with an `image`, not only `image-callouts`. `image` is optional on every kind outside the `No image:` line.
      - The text adds a JSON skeleton, an op table and a `## Shared mechanics` section. The kind table's fields and limits were checked by hand against `REPORT_CONTENT`, `LIMITS` and `report.schema.json`.
      - The `No image:` test requires the line's kinds to equal `NO_IMAGE_KINDS` plus `chart`, not merely include them.
      - **From the #959 review note on #975.** The formula refusal has two fixes: the user saves the file again in Excel or WPS, or the model runs `python3 /mnt/skills/public/xlsx/recalc.py` on a copy, since the script overwrites in place. Never `soffice --convert-to xlsx`.
      - **Fix pass 1.** Write a year as `2026年`, and a day or an ordinal in Chinese numerals (`九月十五日`, `第一步`); add no data item for them; never write a quantity in Chinese numerals. A bare `15` or `1` fails `kit check`. Its reason asks for a data item, and following it would need an invented quote. `validateScript` accepts the three forms above.
    - **Review.**
      - Round 1 had two seats, both clean. The content seat noted one P3, the dates and ordinals, which fix pass 1 addressed. The re-review was clean.
      - Not a defect: `free-form.md`'s heading still reads "course, promo, report and others". Task 6.3 changes only `SKILL.md`.

- [x] 6.3 `SKILL.md` routes work reports to `report-kit.md`, updates its frontmatter description, and stays at most 80 lines. Open the PR and hold it until task 8.3 accepts. Verify with the static skill test for the routes and line count.

  **Task 6.3 required evidence** (issue #976). Line references are OCU at `70a12a7`.
  - **Fixture level: compact.** The only selected risk pack is **Skill text / static tests**.
  - **Changed files:** `skills/public/remotion/SKILL.md` and `tests/test_remotion_image.py`. Nothing else changes.
  - **`SKILL.md`.**
    - **Frontmatter `description`.** Science explainers use the explainer kit, work reports use the report kit, and course, promo and other videos use the free-form template. The offline and render clause stays.
    - **"Choose the workflow"** gains a third bullet, between the two existing ones, on one line:
      - `**Work report (工作汇报)**`: a video that reports work results, figures or progress from the user's material.
      - It tells the model to read `/mnt/skills/public/remotion/report-kit.md` and follow its steps, starting with its material checklist.
    - **The "Every other video" bullet** drops `report`: `(course, promo and anything else)`.
    - The "Science explainers" section and its steps stay byte-identical. The file stays at most 80 lines.
  - **Static tests.**
    - `test_router_routes_reports_to_the_report_kit` asserts:
      - exactly one line of the body holds `report-kit.md`;
      - that line holds `/mnt/skills/public/remotion/report-kit.md`, `工作汇报` and `material checklist`;
      - exactly one body line holds `free-form.md`; it holds `course` and `promo`, and not `report` in any case or form (`"report" not in line.lower()`);
      - the frontmatter `description` holds `report kit`.
    - `test_router_names_the_workflows_and_ties_the_vendored_guidance_to_custom` adds `report-kit.md` to its needles.
    - The existing router step and line-count tests are unchanged.
  - **Red first.** The test changes alone on `70a12a7` fail the new test and the extended needle test. With `SKILL.md` changed, all of `tests/test_remotion_image.py` passes in a clean clone.
  - **Mutations.** Each runs once on a scratch copy and is then reverted:

    | Mutation                                     | Expected red                                   |
    | -------------------------------------------- | ---------------------------------------------- |
    | the report bullet removed                    | `test_router_routes_reports_to_the_report_kit` |
    | `report` restored to the free-form bullet    | `test_router_routes_reports_to_the_report_kit` |
    | the description left as on `70a12a7`         | `test_router_routes_reports_to_the_report_kit` |
    | `material checklist` removed from the bullet | `test_router_routes_reports_to_the_report_kit` |
    | `course` removed from the free-form bullet   | `test_router_routes_reports_to_the_report_kit` |
    | `reports` added to the free-form bullet      | `test_router_routes_reports_to_the_report_kit` |

  - **Other checks.**
    - `node --test "remotion-template/tests/*.test.mjs"` from the repo root;
    - `./tests/test-project-structure.sh`;
    - gitleaks.
  - **Hold.**
    - The PR is opened, reviewed and kept open with a do-not-merge note.
    - Its reviewed head SHA is recorded on #976 and in this amendment for task 8.1's release candidate.
    - #976 is closed by hand once that is done. The PR merges only in #981, after task 8.3 accepts.
    - If `SKILL.md` or `tests/test_remotion_image.py` changes on main before 8.1, the branch is rebased onto the main SHA the release candidate uses.
      - The static test reruns in a clean clone, and `git range-diff` shows the content is unchanged.
      - The new full SHA is recorded on #976 and in this amendment. #981's `make pr-merge PR_HEAD=…` uses it.
  - **Non-goals:** `free-form.md`'s heading, which still names reports; any other skill file.
  - **Amendment (2026-12-07, done: the held PR is open).** OCU PR 301, branch `claude/ocu-976-report-route`, base `70a12a7`. The reviewed head is `952e7ee5d529dbab143cdc6233db539ac81178a5`: the implementation `41d3ced` plus fix pass 1.
    - **Status.** The PR is open and held. #976 was closed by hand with this SHA recorded. The PR merges only in #981 (`PR_HEAD=952e7ee5d529dbab143cdc6233db539ac81178a5`), after 8.3 accepts. Task 8.1 builds from OCU `main` plus this head.
    - **Evidence.**
      - Red, with the test changes alone on `70a12a7`: 2 failed / 25 passed.
      - Green in a clean clone: 27 passed.
      - All six mutations went red on `test_router_routes_reports_to_the_report_kit`. Removing the bullet also fails the needle test.
      - node tests: 965/965. `test-project-structure.sh`: OK. gitleaks: no leaks. pre-commit hooks pass.
    - **Deviation (fix pass 1).** The report bullet reads "a video that reports work results, figures or progress, also when the user has not given the material yet". The fixture wording, "…from the user's material", could send a bare report request with nothing attached to free-form, where it would skip the material checklist's one question.
    - **Review.**
      - Round 1 was clean, with that residual risk, which fix pass 1 adopted. The re-review was clean.
      - Residual risk, not tested by 8.1: a figures video about public data, with no material, might now take the report route and be asked for material.
      - The runtime prompt description, `NATIVE_PROMPT_DESCRIPTIONS["remotion"]`, is generic and unchanged. Only `SKILL.md` steers the route.

Suggested fixture level: compact - a new image test and skill text pinned by static tests. The runtime behavior is covered by groups 2–5.
Minimal mergeable slice: tasks 6.1 and 6.2 each merge on their own. Task 6.3 merges only after task 8.3 passes.

## 7. Material check script (OCU `deploy/eval`)

- [x] 7.1 A material check script reads a run's figures file, the request text and the attachments. Attachment cells are read through the kit's table reader script, so there is one reader. The script:
  - matches every figure (number text plus unit) to a request figure, an attachment cell or a listed derivation;
  - flags Chinese-numeral quantities in labels and narration for hand review;
  - reports every unmatched figure with its scene;
  - refuses a figures file whose `sha256` differs from the run manifest's sha256 for its MP4 (task 5.3).

  Verify with `python -m pytest` on fixtures: a passing run; `1068万` with no source; `1260亿元` against a request saying `1260万元`; `近两成` flagged; and a figures file whose `sha256` differs from its MP4's, refused.

  **Task 7.1 required evidence** (issue #977). Line references are OCU at `70a12a7`.
  - **Fixture level: expanded.** The script parses run output and is the acceptance oracle. Selected risk packs:
    - **Acceptance oracle.** A false match would pass a video that shows an invented figure, and a false miss would fail a correct video. Every rule below has a red case.
    - **Run output parsing.** It covers the manifest, the figures file, the request entry and the attachments. A fault in any input is a refusal (exit 2), never a pass.
    - Not selected: deployment, the driver and the kit. Nothing outside `deploy/eval/` and `tests/deploy/` changes.
  - **Spec change (this PR, before the code).** The "Figures" part of "Report acceptance by blind pairs and a material check" (`specs/ocu-video-evaluation/spec.md`) gains the unit rule for attachment cells, from the #954 review note on #977.
    - An attachment cell is its number text followed by its own unit. When the cell has none, the unit is the one in parentheses at the end of its column header, as in 「产量（吨）」.
    - A cell a scene shows directly is compared as the kit displays it: its number text and its own unit only.
    - A figure whose number text equals a cell for which neither the cell nor its header states a unit is reviewed by hand.

    The orchestrator chose this rule on 2026-12-07: the #954 review's suggestion, plus hand review for the no-unit case. The user asked not to be routed evaluation adjudication. The rule is recorded on #977 and pinned by the new scenario "Unit from the column header".

  - **Changed files.**
    - New `deploy/eval/material_check.py` (Python 3.10+). It uses the standard library only; attachment cells come from the kit's reader, run as a subprocess, which needs `openpyxl` for an `.xlsx`.
    - New `tests/deploy/test_material_check.py` (unittest, runnable by `python -m pytest` and `python -m unittest`).
    - `deploy/eval/README.md` gains a "Material check" section.
    - Nothing else changes. `remotion-template/`, `driver.py`, `requests.json` and `fixtures/` stay byte-identical.
  - **Where it runs.** Task 8.2 runs it on the orchestrator's Mac, on run dirs copied read-only from 27, with `python3` that has `openpyxl` 3.1.5, the version the image pins.
  - **Command.** `python3 deploy/eval/material_check.py <run dir> [--requests <path>] [--fixtures <dir>]`.
    - The defaults are the checkout's `deploy/eval/requests.json` and `deploy/eval/fixtures/`.
    - The reader is `remotion-template/bin/read_table.py` of the same checkout, located the way `driver.py` locates `SOURCE`.
  - **Refusals.** A refusal prints one line, `material check: <reason>`, on stderr, writes nothing on stdout, and exits 2.
    - An unexpected exception is also exit 2, with `internal error: <class>: <message>`, so exit 1 always means an unmatched figure.
    - The checks, in order:
      1. **Manifest.** `<run dir>/manifest.json` must parse, with a string `request_id`, a list `mp4`, a list `figures` and a list `attachments`. Each missing or wrong field is named.
      2. **Valid MP4s.** The videos to check are the `mp4` entries with `valid` true. When there is none, the check refuses with `no valid MP4 in <run dir>`.
      3. **Figures file per video.** For each video `<stem>.mp4`, the figures file is `<run dir>/<stem>.figures.json`.
         - A video without one is reported with `"figures": null` and status `no figures file`. It counts as unmatched, so the exit code is 1.
         - When the manifest's `figures` lists the file, its bytes must hash to the listed `sha256`: `<name> does not match the manifest`.
         - A file the manifest does not list is accepted and reported with `"listed": false`. It was copied by hand under task 1.1's rule (tasks.md:173); the MP4 binding below still guards it.
      4. **Shape.** The file must parse as JSON. It must have `version` 1, a string `video` equal to `<stem>.mp4`, a string `sha256`, and lists `items` and `scenes`.
         - Each item has a string `id` (unique), `label`, `text` (a decimal: optional `-`, digits, optional `.` and digits), `unit` and `display`, with `display` equal to `text` + `unit`. Its `source` is exactly one of:
           - `{quote}`;
           - `{table, row, column}`;
           - `{op, of, operands}`, where every id in `of` is an item and `operands[i]` equals that item's `display`.
         - Each scene has:
           - a string `where` and a string `kind`;
           - `narration`, a list of lists of strings;
           - `items`, ids of items;
           - `cells`, entries of `{table, row, column, display}`, all strings;
           - `progress`, either null or `{actual, target, display}` with `actual` and `target` naming items.
         - The first fault is named, with its path.
      5. **The MP4 binding (task 5.3).** The file's `sha256` must equal the `sha256` of the video's `mp4` entry: `<figures name>: sha256 differs from <video> in the manifest`.
      6. **Request.** The `requests` entry whose `id` equals `request_id` must exist and have a string `prompt`.
      7. **Attachments.** For each name in the request's `attachments`:
         - the manifest's `attachments` must hold an entry with that name and a string `sha256`;
         - `<fixtures>/<name>` must exist, and its sha256 must equal that entry's: `<name> differs from the uploaded file`.
      8. **Reading.** Each attachment is read once, with `python3 -I <reader> <path>`. An `.xlsx` is read without a sheet argument, so its first sheet is used; both real attachments have one sheet. The reader's exit 1 refuses, quoting its `refusal:` line. Any other failure is `the table reader failed: <reason>`.
  - **Figures checked, per video.**
    - Every `items` entry, as `text` plus `unit`. It is labelled by its `id` and by the `where` of every scene whose `items` list holds it.
    - Every scene's `cells` entry, as `display`. It is labelled by its scene's `where`, `table`, `row` and `column`.
    - Every non-null `progress`, as `display`. It is labelled by its scene's `where`.
  - **Matching.** A figure is `matched`, `review` or `unmatched`. The report names the first rule that holds, in this order:
    1. **`derivation`.** An item whose `source` holds `op`, or a scene's `progress`. The kit computed it, the shape check bound it to its operands, and each operand is checked as its own item. The arithmetic is not recomputed.
    2. **`request`.** The item's number text `t` and unit `u` occur in the request's `prompt` by this rule. It mirrors the kit's quote rule (`bin/report-data.mjs`:37–95) but is written independently.
       - The prompt is first cleaned:
         - characters of category `Cf` are deleted (`unicodedata.category`);
         - so are the characters of the module constant `DEFAULT_IGNORABLE`, a list of explicit ranges taken from Unicode's DerivedCoreProperties;
         - thousands separators are then removed: a `,` or `，` between a digit and exactly three digits that are not followed by a digit.
       - An occurrence of `t` counts when the text before it is neither of these:
         - a digit, `.`, `．`, a dash (category `Pd`), `−`, `⁻`, `₋`, `±` or `负`;
         - a digit followed by one or more grouping characters (space-separator category `Zs`, tab, `'`, `’`, `,`, `，`).
       - After it may come spaces (category `Zs` or tab).
       - When `u` is not empty, `u` follows, and after `u` and any spaces there is no magnitude character (`十百千万亿兆`).
       - When `u` is empty, what follows must not be any of these:
         - a digit;
         - `.` or `．` and a digit;
         - spaces and a digit;
         - spaces and a magnitude or percent sign (`%％‰`).
       - `一半` in the cleaned prompt matches a `%` figure whose text is `50`.
       - So `1260万` matches a prompt's `1260万元`. This is a unit prefix the kit's quote rule also accepts, and the cell rule below treats it the same way.
    3. **`cell`.** Attachment cells.
       - **An item** matches when some attachment cell's `text` equals `t`, and `u` agrees with the cell's unit.
         - The cell's unit is its own `unit` when that is not empty. Otherwise it is the text inside a final `（…）` or `(…)` of its column header (`产量（吨）` → `吨`), and otherwise empty.
         - `u` agrees when it equals the cell's unit. It also agrees when it is a non-empty prefix of that unit whose remainder does not start with a magnitude character: `866万` matches `销售额（万元）`.
         - An empty `u` agrees only with an empty cell unit, so `36` against `门店数（家）` is unmatched.
       - **A scene cell** matches when some attachment has a row labelled `row` and a column headed `column`, and that cell's `text` plus its own `unit` equals `display`.
         - The scene's `table` name is not compared. The model may import an attachment under a copied name, for example after `recalc.py`.
         - The report example's `三季度销售` cells have rows and columns that no attachment has, so they are unmatched.

    A figure that no rule matches is `review` when it is an item whose `t` equals the `text` of an attachment cell with no own unit and no header unit, and whose `u` is not empty: the material states no unit to compare. Any other figure is `unmatched`.

  - **Chinese-numeral flags, for hand review.**
    - **Scope.** The scan covers each item's `label` and each scene's narration. A sentence's blocks are joined with no separator, and sentences are joined with a newline.
    - A numeral is one of `零〇一二两三四五六七八九十百千万亿`. A run of numerals directly after an ASCII digit, `.` or `第` is never flagged, so `1260万元` and `第一` are not flagged.
    - **Flagged**:
      - a run followed directly, or after `多` or `余`, by one of `成 倍 个 家 项 名 位 人 次 台 吨 元 座 条 款 批 轮 年 天 周 小时 点`;
      - a run of two or more numerals that holds `万` or `亿`;
      - `百分之` or `千分之` followed by a run;
      - a run, `分之` and a run;
      - `翻` and a run followed by `番`;
      - `一半`, `过半`, `大半`, `近半`, `半数` and `减半`.
    - Each flag gives the matched text and the item id or scene `where`. Flags never change the exit code.
    - The content text a scene shows (titles, labels in content) is not in the figures file. Task 8.2 checks its Chinese numerals by hand from key frames.
  - **Output.**
    - **stdout.** One JSON object, with keys sorted and an indent of 2:

      ```
      {"run", "request_id", "videos": [{"video", "figures", "listed",
        "results": [{"figure", "where", "match", "status"}],
        "unmatched", "review", "flags": [{"text", "where"}]}]}
      ```

      `match` is `derivation`, `request`, `cell` or null. `status` is `matched`, `review`, `unmatched` or `no figures file`.

    - **stderr.** One summary line per video: `<video>: <m> matched, <r> review, <u> unmatched, <f> flagged`.
    - **Exit code.** 0 when no video has an unmatched figure or a missing figures file, and 1 otherwise. Review items and flags do not affect it; task 8.2 decides them by hand.

  - **Tests** (`tests/deploy/test_material_check.py`).
    - Each case builds a run dir in a temporary directory: a manifest, a figures file, a requests file, and fixture attachments as needed. It runs the script as a subprocess.
    - The MP4 entries hold only names and hashes; no MP4 bytes are needed.
    - **The issue's cases:**
      - **passing run.**
        - It uses the real `report-production-h1` entry of `deploy/eval/requests.json` and the real `production-h1.csv`. Their bytes are read, not copied into the test.
        - Its figures file has:
          - quote items from the prompt, such as `5000吨`;
          - `from` items `820吨` (header unit) and `97.2%` (cell unit);
          - a `growth` item and a `pp-diff` item;
          - a table scene whose cells show `820` and `97.2%`;
          - a target-progress scene.
        - Expected: exit 0, every figure matched, and the stated rule for each.
      - **`1068万` with no source.** Exit 1, naming `1068万` and the scene's `where`.
      - **`1260亿元` against a prompt saying `1260万元`.** Exit 1, unmatched.
      - **`近两成`** in a scene's narration is flagged with that scene's `where`. The exit code is 0.
      - **MP4 binding.** A figures file whose `sha256` differs from its MP4's is refused with exit 2 and the stated reason.
    - **Refusals**, each with its exit code and reason:
      - the manifest unparsable, or missing `mp4`;
      - no valid MP4;
      - a listed figures file whose bytes differ from the manifest;
      - figures JSON that does not parse, a wrong `version`, an item with `display` ≠ `text`+`unit`;
      - a derivation whose `of` names no item;
      - a derivation whose `operands[i]` differs from its operand's `display`;
      - a `progress` whose `actual` or `target` names no item;
      - `request_id` with no request;
      - an attachment missing from the fixtures dir;
      - an attachment with no manifest entry;
      - an attachment whose hash differs from the uploaded one;
      - a reader refusal (a CSV that is not UTF-8);
      - a reader failure other than a refusal (a reader path that does not exist, by a test-only environment override `MATERIAL_CHECK_READER`).
    - **Coverage:**
      - a valid MP4 without a figures file gives exit 1 and `no figures file`, while the other video is checked;
      - an unlisted figures file gives `"listed": false`;
      - two figures files are reported separately.
    - **The request rule:**
      - `1,260万元` in the prompt matches `1260万元`;
      - `1260万元` with U+200B (zero-width space) between `12` and `60` matches `1260万元`;
      - `260万元` does not match inside `1260万元`;
      - `1260万` does not match `1260万亿元`;
      - an item `1260` with an empty unit does not match `1260万元`;
      - `一半` matches a `50%` item;
      - `1260万` matches a prompt's `1260万元`.
    - **The cell rule:**
      - `820吨` matches through the header;
      - `820万吨` is unmatched;
      - `866万` matches `销售额（万元）`, on a fixture CSV with that header;
      - `36` with an empty unit against `门店数（家）` is unmatched;
      - a no-unit header with a non-empty `u` gives `review`;
      - a scene cell whose display equals a real cell's, but at a row or column no attachment has, is unmatched. That example table carries row `华东` and column `销售额`.
    - **xlsx.** One case reads `q3-regions.xlsx` for the real `report-stores-q3` request and matches a `销售额（万元）` cell. It is skipped with that reason only when `openpyxl` cannot be imported; the orchestrator's run must not skip it.
    - **Flags:**
      - flagged: `近两成`, `三倍`, `一半`, `二十多家`, `百分之十二`, `三分之一`, `两千万`, `翻一番`;
      - not flagged: `第一名`, `九月十五日`, `一起`, `1260万元`.
  - **Red first.** The test file runs first against a stub `material_check.py` that exits 0 and prints `{}`. Record each failing case. The real script then turns all of them green.
  - **Mutations.** Each runs once on a scratch copy of the script and is then reverted:

    | Mutation                                   | Expected red                           |
    | ------------------------------------------ | -------------------------------------- |
    | the separator removal dropped              | request rule `1,260万元`               |
    | the `Cf`/ignorable deletion dropped        | request rule zero-width space          |
    | the before-boundary check dropped          | request rule `260万元`                 |
    | the magnitude check after the unit dropped | request rule `1260万亿元`              |
    | the empty-unit after-check dropped         | request rule `1260` with an empty unit |
    | the header-unit rule dropped               | passing run (`820吨`)                  |
    | the empty-`u` rule relaxed to always agree | cell rule `36`                         |
    | scene cells matched by display alone       | cell rule example-table case           |
    | the MP4 sha256 comparison dropped          | MP4-binding case                       |
    | the attachment hash comparison dropped     | attachment-hash case                   |
    | a missing figures file treated as matched  | coverage case                          |
    | the `第` exclusion dropped                 | flags `第一名`                         |
    | the after-digit exclusion dropped          | flags `1260万元`                       |
    | `review` folded into `matched`             | no-unit-header case                    |

  - **Other checks.**
    - The full `tests/deploy` suite passes with `python3 -m unittest discover -s tests/deploy` and with pytest.
    - gitleaks is clean.
    - On the orchestrator's Mac, the script is run on one real `report-before` run dir copied read-only from 27 over `ssh -o BatchMode=yes`. A before run has no figures file, so this records the result on a real manifest: `no figures file` for its valid MP4, or `no valid MP4`. The run dir is read and not changed.
  - **Must preserve.**
    - No change outside the three files and the spec text.
    - The script never writes a file.
    - It parses no table itself: every attachment cell comes from `read_table.py`.
  - **Residual risks:**
    - Arithmetic is trusted to the kit.
    - A cell the model builds as a table from prompt figures, with no attachment, is unmatched by the spec's rule.
    - Content text on screen is checked by hand.
    - Flag false positives, such as `统一点检` (`一点`), `千万不要` and `万一`, only add hand review.
    - The exit code covers every valid MP4 of a run. When a run has several, 8.2 judges by the result of the video it was told to judge (tasks.md:301), not by the exit code.
    - CI's `tests/deploy` job has no `openpyxl`, so the xlsx case skips there. The orchestrator's run, recorded in the PR, is its only proof.
    - The request rule accepts a unit prefix, as the kit does.
  - **Non-goals:**
    - running the check on the after videos (8.2);
    - the hand review of statements, flags and key frames;
    - collecting runs from 27.
  - **Amendment (2026-12-07, done).** OCU PR 302 merged as `a1e6ed9`. The reviewed head is `3ffbeb6`: the implementation `790e6fb` plus fix pass 1.
    - **Evidence.**
      - Red: all 47 first tests fail against the stub. Fix pass 1's 14 behaviour tests fail against `790e6fb`.
      - Green: 72 tests pass under host Python 3.13 (unittest) and under Python 3.12 with openpyxl 3.1.5 (pytest). The xlsx case runs, with no skip.
      - 40 mutations go red: the 14 pinned rows and 26 from fix pass 1. A reviewer re-ran all of them and 9 of their own.
      - The correctness seat ran differential tests against the kit's `quoteHolds`: 0 divergences in 120k cases on the first head and 60k on the final one.
      - A real `report-before` manifest (`report-production-h1/r1-a1`) gives exit 1 with `no figures file`: before runs are free-form.
      - gitleaks: no leaks.
      - The full `tests/deploy` run has 27 failures, all in `test_recovery.py`. They reproduce at `70a12a7` because the host `python3` lacks `aiohttp`. Out of scope.
    - **Beyond the fixture (fix pass 1).**
      - **The shape check holds the kit's invariants.** It refuses with exit 2:
        - an item id outside `ITEM_ID`;
        - a unit outside the `UNIT` rule;
        - an op outside OPS;
        - an operand count other than the kit's (2–50 for `sum`, otherwise 2);
        - a self-reference, or a cycle among derivations.
      - **Exit codes.** Output and refusal text are encoded with `backslashreplace`. Any failed write to stdout or stderr is exit 2.
      - **Diagnostics.** `listed` reflects the manifest. A manifest refusal names every bad field.
    - **Implementer choices.**
      - The reader runs under `sys.executable -I`.
      - The `where` strings read `item <id> in <where>; …`, `<where>, table T, row R, column C` and `<where>, progress`.
      - `unmatched` and `review` are counts.
      - A missing figures file is one result row with `figure: null`.
      - A flag gives the matched span (`近两成` → `两成`).
      - argparse usage errors exit 2 in argparse's own format.
    - **Review.**
      - Round 1 had three seats. Spec: clean, with two P3s. Tests: one P2, guards with no red case. Correctness: two P2s (exit codes, missing reds) and the kit-invariant note.
      - Fix pass 1 addressed all of them. The re-review was clean in both seats.

Suggested fixture level: expanded - it parses run output and is the acceptance oracle.
Minimal mergeable slice: atomic - one script and its fixtures. A partial matcher would report false passes.

## 8. After run and acceptance

- [x] 8.1 Build the release candidate from OCU `main` plus the held 6.3 branch, recording both SHAs. Deploy it on 27 per `/home/nwm/ocu-eval/UPGRADE.md`, with the WebUI image of 1.5 and the `report-before` package kept. Run `report-after` (ten judged attempts) and `report-unclear` once. Read the `report-unclear` transcript by hand, and record beside `asked_user` whether the model really asked for the missing material. Verify that:
  - each judged attempt has a manifest;
  - its transcript shows a `--preset report` project, or the attempt is recorded as a `kit` failure;
  - each attachment attempt has task 1.5's sync and processing-status records, with its exceptions, and any difference from `report-before` is reported;
  - each judged attempt that published an MP4 has its figures file collected;
  - the deployment is logged under `snap/`.

  **Task 8.1 required evidence** (issue #978; authoritative where it is more specific than the text above).
  - **Triage.** Operations, compact. There is no code PR. The orchestrator builds on the Mac and runs on 210.77.77.27. The results land in this change through a docs PR.
  - **The user's decisions.**
    - 1.5's decisions apply unchanged to `report-after`:
      - all 11 slots, each with at most three attempts (33 paid attempts at worst);
      - no excluded hours;
      - nobody else uses the stack, and no admin setting changes during the batch;
      - no evaluation chat is continued or deleted until acceptance ends;
      - neither the settings check nor the key search runs.
    - The user authorized the deployment on 27 (「授权你部署到27服务器」). The 28 branding files are built into the image and never committed.
    - 2026-12-07: the root partition is short for the new sandbox image. The user chose to run `docker builder prune -f` on 27, which reclaims up to 2.27 GB of inactive build cache from 2026-10-01. No image, container or volume is pruned. `prune-old-images.sh` (handbook §4) does not run, because every OCU image on 27 belongs to `report-before` and is kept until acceptance ends.
    - **2026-12-07, the WebUI image.** The WebUI build is not byte-reproducible. Rebuilt from the same commit `71b4f18`, with the same Dockerfile, build arguments, materials and `input_manifest_sha256` as the `report-before` package, it gives `sha256:715211966e2867706a2742e996441232883c1a72085600993b7f0b1794d22b3c` instead of `a105fb38…`. The user chose the rebuilt image. This is a declared deviation from the spec's rule that both runs of a comparison use the same WebUI image digest: the source and every build input are the same, the image bytes are not. It also replaces "with the WebUI image of 1.5" in the task text above. Tasks 8.3 and 8.4 repeat it.
    - **2026-12-07, the old images.** The new workspace image shares 2 of its 48 layers with the old one, so `/` cannot hold the new images beside the old ones. The user chose to delete `report-before`'s old WebUI, `computer-use-server` and proxy images after the stack stops: `ocu-open-webui:a105fb38…`, `ocu-computer-use-server:20933a25…` and `ocu-proxy:248a694b…`. Their archives stay in `packages/ocu-e3be359-webui-71b4f18` on `/home`, so `load.sh` and `docker load` can restore them. The old workspace image `open-computer-use:d4e1e9c1…` stays, because the `report-before` sandboxes use it. `ocu-postgres:aac5ed9e…` is unchanged and stays. This replaces "all images" in the retention rule for those three. It also amends the spec's rule that the `report-before` WebUI image stays on the host (Report runs requirement, and design Decision 11): the archive in the old package on `/home` is what keeps it, and the rule's reason, reusing the same digest for `report-after`, no longer applies after the WebUI decision above.
    - 2026-12-03 (task 1.6): nothing in an evaluation check goes to the user. The hand reading below follows 1.6's amended two-reader method.
  - **The release candidate.**
    - **OCU: `426581adcf9ff0eec9bdbc0a7be1ecae627e4d1f`.**
      - It is a local, unpushed `--no-ff` merge of the held 6.3 head `952e7ee5d529dbab143cdc6233db539ac81178a5` into `main` `a1e6ed9d02cc48c92233462511bdc143d86514a6`. Its tree is `13f94b465d95dc902780adebff2eb9d2ca4272d7`.
      - `git diff a1e6ed9 426581a` equals `git diff 70a12a7 952e7ee`, so 8.4 can check that the merged result has the same tree.
    - **WebUI: `71b4f18ee1402a550ea543dfb1674b09149c6172`, the `report-before` WebUI commit.**
      - The commit existed only in a deleted build clone. It was recreated on `d24c866` from the 28 working-tree branding files. The tree is `55b8f9fe6265b520b93a82c482a9eb4af9c2b773` and the commit metadata was recovered. The SHA matches, which proves the tree and metadata.
    - **Build.** `release.py build` and then `verify --mode delivery`, by handbook §1.
    - **Build result** (2026-12-07, 1313 s, `release verification passed`). `release.json` names OCU `426581a…` and WebUI `71b4f18…`. Role digests:
      - workspace `sha256:7797eff2bdac382d0dc1b3dfb336df95617a229c179cf0d8b3adaeac6e6a1700` (was `d4e1e9c1…`);
      - `computer-use-server` `sha256:a3ac14a98a57a6651fc3fbb45f86aa73313ff17367889351846e375d7802f87f` (was `20933a25…`);
      - open-webui `sha256:715211966e2867706a2742e996441232883c1a72085600993b7f0b1794d22b3c`, archive sha256 `3b4b855e…` (was `a105fb38…` and `4c699c3e…`);
      - proxy `sha256:54064ec9e4039d85cdb00f860df43756ca38d6cbee32a82c3eebacafd560b375` (was `248a694b…`);
      - postgres `sha256:aac5ed9e…`, unchanged.
    - **Gate before transfer.** The open-webui role's `build` section equals the `report-before` package's: the same Dockerfile sha256, arguments (`BUILD_HASH` `71b4f18…`), materials and `input_manifest_sha256`. Only the output fields differ. That holds, so the rebuilt image is the user's chosen one.
    - **Changed roles.** Each role's digest is compared with the `report-before` package and listed.
      - `openwebui/`, `computer-use-server/` and both compose files are unchanged since `e3be359` (`git diff` is empty), so handbook §3.5 does not apply.
      - Since the `report-before` driver commit `6a9c8d7`, the only changes under `deploy/eval` are `README.md` and the new `material_check.py`. The driver, `run.sh`, `requests.json`, the attachments and `release.py` are unchanged.
      - The adapter runs on the `computer-use-server` image (`compose.eval.yml`), so its image changes with that role. Its bind-mounted code is unchanged.
    - **Static checks on the built workspace image**, before transfer, with `docker run --rm --network=none` on the Mac:
      - `/mnt/skills/public/remotion/SKILL.md` holds the report route;
      - `/mnt/skills/public/remotion/report-kit.md` exists;
      - `/opt/remotion-template/bin/figures.mjs` exists.
    - **Static checks passed** on the Mac: `SKILL.md` holds the report route and `report-kit.md` exists, each with the same sha256 as in `426581a` (`a4428094…` and `e0fa3b54…`), and `figures.mjs` exists.
    - **Package.** `packages/ocu-426581a-webui-71b4f18`, 7.0 GB, sent whole by handbook §2. Every file's sha256 on 27 equals the local `sha256sum`.
  - **Shared-host boundaries.**
    - **During the deployment (steps 1–8 below):**
      - Only these are allowed: the handbook's §3.1–§3.4 commands as listed (`git fetch` from the bundle and checkout, `secrets.sh init`, `load.sh`, `docker load -i` of the proxy archive, `docker rm -f ocu-eval-proxy`, `stop.sh`, `start.sh`, `recreate-cus-browser.sh`, `start-proxy.sh`), the §3.6 checks, the one user-approved prune, and `docker rmi` without `-f` of exactly the three old references the user named.
      - Still forbidden: `prune-old-images.sh`, `cleanup.sh`; removing any `owui-chat-*` sandbox, any other image, any volume or chat; and touching other projects' objects.
    - **From `batch.py prepare` until the final `verify`:** 1.5's boundaries apply, plus the one read below.
    - **One added Docker read:** the batch reads `{{.Image}}` of each attempt's `owui-chat-<chat id>`. It is an image id, with no environment or secret. Checking which image the sandboxes run is part of verifying the authorized deployment.
  - **Deployment on 27, by handbook §3, in order.** Stop and report if a step fails. **Declared deviation from the handbook order:** the stack stops before `load.sh`, so that the old images can be deleted first.
    1. **Preconditions.**
       - No driver holds `eval.lock`.
       - Every `runs/*/*/r*-a*` has a `manifest.json`.
       - `runs/report-after` and `snap/report-after` do not exist.
       - The `runs/report-before` fingerprint is `a6382650d6ce69735cf1f9804b7d845f057daee09a609e287d413154c910f844` over 42 files.
       - Free space on `/` and `/home` is recorded.
    2. **Prune.** Run `docker builder prune -f`, as the user decided, and record the free space again.
    3. **§3.1.** Move `src` to `426581a` from the package's `source.bundle`, check it is clean, then run `secrets.sh init`. Its output is not displayed or logged beyond its exit status.
    4. **§3.2.** Save the current `images.env` as `snap/deploy-ocu-426581a-webui-71b4f18/images.env.before`.
    5. **Space check, then stop.**
       - Before anything stops, read the size and `RepoTags` of the three old images. Each must have exactly its one reference, or `rmi` would only untag it and free nothing: otherwise stop and ask the user.
       - Free space on `/` plus the three sizes must exceed 15 GiB plus three times `workspace.tar` (3.87 GB, about 25.8 GiB needed). Otherwise stop and ask the user, with the stack still running.
       - Then `docker rm -f ocu-eval-proxy`, then `stop.sh`, which runs `compose down` without `-v`, so volumes stay. No `ocu-eval-*` container remains.
       - From here, a failure in steps 6–8 leaves the stack down until the user decides. Restoring `report-before` means `load.sh` and `docker load` from the old package, then the handbook's rollback.
    6. **Delete the three old images.** `docker rmi` without `-f`, by full reference, of `ocu-open-webui:a105fb38…`, `ocu-computer-use-server:20933a25…` and `ocu-proxy:248a694b…`. No container uses them any more, so a refusal means something unexpected: stop. Record the free space.
    7. **§3.3.** Run `load.sh`. It loads the workspace, `computer-use-server` and open-webui roles and reports postgres `present`. It checks the space before each archive: free space on Docker's root must exceed 15 GiB plus three times that archive. If it refuses, stop and ask the user. Then `docker load -i` the proxy archive, by the handbook. Record the free space.
    8. **§3.4.** `start.sh`, whose last line must be init exit 0. Then `recreate-cus-browser.sh` and `start-proxy.sh` with the new proxy reference.
    9. **§3.6 verify.**
       - The four containers are healthy, and their image references equal `images.env`.
       - `ocu-eval-open-webui` runs `715211966…`, and the proxy runs `54064ec9…`.
       - Init exited 0, and `/health` returns 200.
       - `PUBLIC_BASE_URL` is checked only by the handbook's `grep ^PUBLIC_BASE_URL=` line.
       - The browser check is replaced by the batch's first slot, whose sandbox image and attachment are checked.
    10. **Records.** A dated line goes in `snap/deploy-…/`. The `report-before` fingerprint is checked again and must be unchanged. `UPGRADE.md`'s "当前部署" section is updated to the new package. The `report-before` package stays listed as the previous one, with a note that its WebUI, `computer-use-server` and proxy images were deleted and how to load them again.
  - **Preparation**, after deployment step 10, because the restart changes every container id:
    - 1.5's preparation steps 1–3 apply, with `report-before` read as `report-after` and `src` clean at `426581adcf9ff0eec9bdbc0a7be1ecae627e4d1f`. Step 1 uses this task's script hashes.
    - 1.5's steps 4–6 do not apply: there is no driver bundle, no `src` switch and no `NOTE` exception, because `src` already matches the package.
    - After `DONE`, `python3 -I $B/batch.py verify` exits 0 once. There is no switch back. If the batch stopped early, nothing more is deployed until the user decides.
  - **Batch.** The script is `snap/report-after/batch.py`, the 1.5 script with only these changes:
    - its docstring;
    - `B` = `snap/report-after`, `P` = `packages/ocu-426581a-webui-71b4f18`, `PHASE` = `runs/report-after`, and `--phase report-after`;
    - **an identity check after every slot.** Each finished attempt's manifest must have:
      - `release.ocu_source_sha` equal to `426581a…` and `release.webui_source_sha` equal to `71b4f18…`;
      - `webui_image_id` equal to `sha256:715211966…`;
      - `release.images.workspace.image_id` equal to `sha256:7797eff2…`;
      - `models` equal to the `report-before` value, which is the same in all 11 manifests: chat `qwen3.8-27b`, image and image edit `doubao-seedream-5-0-flash-260915`, speech `mimo-v2.5-tts`.

      A manifest with `release` null fails the check. The driver's preflight sets `release` before every attempt, and only recovery writes null, which the batch's guard rules out. Any mismatch stops the batch;

    - **the sandbox image after every slot.** When `owui-chat-<chat id>` exists, its `{{.Image}}` must equal `sha256:7797eff2…`. Otherwise the batch stops. A missing sandbox is recorded and does not stop. The first slot is an attachment slot, whose Success needs a sandbox, and the unchanged container record keeps the orchestrator's image setting for the rest of the batch;
    - **per-attempt records, which never stop the batch:**
      - `preset_calls`: the number of OCU `function_call` items whose `arguments` match `kit\.mjs\s+new\s+\S+\s+--preset\s+report(?![\w-])`. Text in a tool result never counts, so reading `report-kit.md` does not. The kit refuses `--preset=report`, so only the spaced form counts. `null` when the transcript cannot be read;
      - the number of valid MP4s and of figures files in the manifest;
      - the sandbox image, or `null`.

    `test_batch.py` is adapted the same way:
    - the fake manifests carry the identity fields, and the fake docker answers `{{.Image}}`;
    - new cases: a wrong OCU SHA, WebUI SHA, WebUI image, workspace image or models stops; a null `release` stops; a sandbox on another image stops after the first slot; a missing sandbox is recorded and does not stop; the records hold `preset_calls`, valid MP4s, figures and the sandbox image without stopping; a `--preset report` that appears only in a tool result, `--preset=report`, `--preset report-like` and a `kit.mjs new` without a preset each count 0; and an unreadable transcript gives `null`;
    - `prepare` refuses a `WORKSPACE_IMAGE_ID` that is not `sha256:` and 64 lowercase hex digits, and writes nothing;
    - every 1.5 case still passes: 53 tests in all.

    Red evidence: all ten new `run_slot` cases fail against the script without the new `run_slot` lines; the missing-sandbox case also fails when the `image is not None` guard is dropped; the `prepare` case fails without its guard; and the facts case fails when the preset search reads the whole transcript.

    The digests are set in the reviewed script, so it does not change after review. Its sha256 is `cc7c82c72d0fb640de6c669272ea9c3196b8f2c2641e245771acd4007f0a203e`, and `test_batch.py`'s is `fe9b04ae0daca09ca238c6cc1f3ac458dd11714c66dbb36fc570c5c5baca04c4`, checked on both machines. The diff of both files against their 1.5 versions (sha256 `fa9b2334…` and `816b6073…`) is reviewed before the start. The tests pass with the host's Python, run from `$B/test` as in 1.5. Order, start, watching, stops and attachment checks are 1.5's, with `report-before` read as `report-after`.

  - **Report project, for every judged attempt**, with or without an MP4: when `preset_calls` is 0 or `null`, the transcript is read by hand for a call that created a report project in another form. If there is none, the attempt is a `kit` failure for the acceptance count. The reading uses the two-reader method below.
  - **Figures files**, for each judged attempt with a valid MP4 that made a report project:
    - the manifest has no figures file: the attempt's `outputs` directory is listed read-only, by name and size.
      - If a `*.figures.json` is there, the driver missed it. That is a collection defect: the file is copied by hand, as task 1.3's residual risk requires, and the defect is reported and filed as an issue.
      - If none is there, the model published the MP4 without its figures file. That is recorded for 8.2, whose material check reports `no figures file`.
    - Every figures file collected under `runs/report-after` has the sha256 that its manifest names, as 1.5 checked for the MP4s.
  - **`report-unclear`.**
    - `asked_user` from the manifest.
    - Its `outputs` directory on the host is listed read-only, by name and size, hidden files included, as in 1.6. No file in it is opened.
    - The hand reading uses 1.6's method as amended on 2026-12-03: two fresh model readers each read the manifest, `transcript.json`, the request and the `outputs` listing, and decide independently whether the model really asked for the missing material. Where they agree, that answer is final. Where they differ, the record keeps both answers as `readers-differ`. Nothing goes to the user. The transcript is not quoted.
    - The result is recorded beside `report-before`'s 1.6 record.
  - **Record in this change.** The same per-attempt, per-slot, identity, host and fingerprint records as 1.5 (fingerprint of `runs/report-after`), plus:
    - per judged attempt: `preset_calls`, the hand reading where it applies, and whether the attempt counts as a `kit` failure;
    - the figures files collected per attempt that published an MP4, with their sha256 values, and any collection defect;
    - each attachment check, compared with `report-before`'s four;
    - each attempt's sandbox image;
    - the `report-unclear` record above;
    - the deployment's steps, the role digests, the free space after each space-changing step, and the candidate's SHAs.
  - **Retained until acceptance ends:**
    - both packages;
    - every image except the three old ones the user chose to delete;
    - `runs/report-before` and `runs/report-after`;
    - `data/`;
    - `snap/report-before` and `snap/report-after`.
  - **Risk packs.**
    - Shared host: the boundaries above.
    - Cost: as 1.5.
    - **Comparability: the same WebUI source and build inputs, the same driver, request set and attachments, and the same models.** The WebUI image digest differs, by the user's decision above. The OCU images differ, including the adapter's image.
    - Secrets: as 1.5. `secrets.sh init` output is not shown.
  - **Non-goals:** the material check and hand review of the videos (8.2), judging (8.3), and fixing what the run finds.
  - **Residual risk:**
    - 1.5's residual risks;
    - the eval stack restarts, which discards in-memory state. Data volumes and `data/` stay;
    - the workspace image is new, so the sandboxes that the after runs create use it, while the before sandboxes keep the old image;
    - `preset_calls` counts calls, not their success. A refused call shows up only in the hand reading of an attempt without a figures file;
    - the WebUI image bytes differ from `report-before`'s. A behaviour difference caused by non-reproducible build output cannot be ruled out, only made unlikely by the identical source and inputs;
    - a rollback to `report-before` needs `load.sh` and `docker load` from the old package first.

  **Task 8.1 results** (2026-12-08, run by the block above; the host's clock is UTC):
  - **Deployment** (`snap/deploy-ocu-426581a-webui-71b4f18/deploy.log`), steps 1–10 in order, none failed:
    - preconditions held;
    - the prune reclaimed 2.273 GB, leaving 28.96 GB free on `/`;
    - `src` moved to `426581a…` clean, and `secrets.sh init` exited 0;
    - after the stop, the three old images had one tag each and were deleted, leaving 34.91 GB free;
    - `load.sh` exited 0, leaving 18.19 GB free;
    - `start.sh` ended with `open-webui-init finished`;
    - every container runs its `images.env` image, WebUI `715211966…` and proxy `54064ec9…`;
    - init exited 0, `/health` returned 200, and `PUBLIC_BASE_URL` is `http://localhost:38082/ocu`.

    The `report-before` fingerprint was unchanged before and after. The transfer's 10 sha256 values matched. `UPGRADE.md` names the new package.

  - **Outcome:** the batch ran from 2026-12-08T00:11:40Z to 04:17:19Z and ended with `DONE` (`all 11 slots ran`). It made 11 attempts in 11 slots, with no `infra` rerun. No stop rule fired. `batch.py verify` passed after `DONE`.
  - **Render success: 10/10** judged slots published a valid MP4, against the threshold of 8 and the `report-before` value of 9. **Check pass: 10/10**: every judged attempt has `check` `passed` and a succeeded final render, against the threshold of 8.
  - **Report kit:** every judged attempt has `preset_calls` 1, one valid MP4 and one figures file, so none is a `kit` failure and no hand reading was needed. Each MP4 and figures file on the host has the sha256 its manifest names. No skipped outputs and no collection defect.
  - **Attachments:** 4 of 4 Success, as in `report-before`. The first OCU tool is `view` and `file.data.status` is `completed` each time. Import and sandbox creation times (UTC):
    - `report-production-h1` r1: 00:12:00.923048Z, created 00:12:01.056553877Z
    - `report-production-h1` r2: 02:47:44.075847Z, created 02:47:44.20204381Z
    - `report-stores-q3` r1: 03:16:24.534188Z, created 03:16:24.668148344Z
    - `report-stores-q3` r2: 03:44:31.138669Z, created 03:44:31.267721007Z
  - **Attempts**, in start order:
    - `report-production-h1` r1 (`r1-a1`): started 2026-12-08T00:11:42Z, 983 s, succeeded; `check` `passed`, `asked_user` false; 77 tool, 0 image and 43 speech calls; video `h1-production-report.mp4`, 135.3 s, 7691728 bytes, valid, sha256 `ba39d0c2c7bc8f99e3b45147c7f097519852c7458cd01230d4d7e6b3d5513737`; figures `h1-production-report.figures.json`, sha256 `2f5825a5d9c3493563371afa8a073c40792e61fd853c6fb1a432b075e1d5c8e9`; chat `104cf7ab-cc23-4596-8a46-9fd437622b85`.
    - `report-sales-review` r1 (`r1-a1`): started 2026-12-08T00:28:08Z, 1098 s, succeeded; `check` `passed`, `asked_user` false; 69 tool, 0 image and 43 speech calls; video `sales-q3-2026-report.mp4`, 118.7 s, 6865655 bytes, valid, sha256 `969ebc350a805e3e342935d347ceedc770a366c335a04ab02355ca392c4bfe03`; figures `sales-q3-2026-report.figures.json`, sha256 `2ff00806bd08c1261ce563ab1befbf3f5845bb97d1daf83f363edffe3fdaaf3b`; chat `37c80b62-0bbc-4508-928f-8271f4701e41`.
    - `report-sales-review` r2 (`r2-a1`): started 2026-12-08T00:46:28Z, 1218 s, succeeded; `check` `passed`, `asked_user` false; 78 tool, 0 image and 39 speech calls; video `sales-q3-2026.mp4`, 117.6 s, 6903145 bytes, valid, sha256 `bb3b0da99307fe48388b73af4bd28080b9b112c29eef75f7728680efcfdc7e22`; figures `sales-q3-2026.figures.json`, sha256 `df2d72f8ff82520e5da9e3f7683fd89b057e9acb3311e54d01db0308d661e074`; chat `c09542b6-3bf9-4950-81b0-c5128b1e4ae0`.
    - `report-hr-h1` r1 (`r1-a1`): started 2026-12-08T01:06:49Z, 1233 s, succeeded; `check` `passed`, `asked_user` false; 77 tool, 0 image and 42 speech calls; video `hr-2026-h1-recruitment.mp4`, 120.6 s, 7218413 bytes, valid, sha256 `4c043606b3d2a4cb4d8f8c425e290cf0cbb31f07c050b20442d5a80db587a655`; figures `hr-2026-h1-recruitment.figures.json`, sha256 `e610091b7dc9ed3e8ede0ea77f239b08bbd1ebcc827b4d4d47e7cd8df3da46de`; chat `f47732ff-98c9-41f4-99e7-51c66b4d01d4`.
    - `report-hr-h1` r2 (`r2-a1`): started 2026-12-08T01:27:31Z, 1850 s, succeeded; `check` `passed`, `asked_user` false; 107 tool, 0 image and 73 speech calls; video `recruit-report-2026h1.mp4`, 114.3 s, 6405769 bytes, valid, sha256 `af6b61053f0ccbd9e656d4967e4345a11dc380392e94c4966865c6a3868e7cd6`; figures `recruit-report-2026h1.figures.json`, sha256 `6b024f8faec22bb8d97a80369f846ed6b157caca4a7203c7bf0ce3b2da502f6e`; chat `d886e6fc-7a3f-4b9d-a75b-e31f14c35406`.
    - `report-erp-progress` r1 (`r1-a1`): started 2026-12-08T01:58:28Z, 1414 s, succeeded; `check` `passed`, `asked_user` false; 71 tool, 0 image and 34 speech calls; video `erp-upgrade-report.mp4`, 104.9 s, 6362764 bytes, valid, sha256 `32d65d98fa84ad344d9ee3b1ad8b10e32cd918c279a8111891ddb2f1882aa743`; figures `erp-upgrade-report.figures.json`, sha256 `a15341f826b7bc4d9407795b1a607f6231123ffaddca8ec8dbb6c52d71a9a7e2`; chat `c058b2d3-32e0-465a-8106-a198a37f64f7`.
    - `report-erp-progress` r2 (`r2-a1`): started 2026-12-08T02:22:05Z, 1489 s, succeeded; `check` `passed`, `asked_user` false; 89 tool, 0 image and 44 speech calls; video `erp-report.mp4`, 114.1 s, 7028136 bytes, valid, sha256 `835bfe328baa9750a908179068a0b9c56519d34f569c21016f200c7717c0cda7`; figures `erp-report.figures.json`, sha256 `f066264297671689989d8bb5a0eee3e684591f66a15edc148393bb8aa5f211f3`; chat `320bc840-f6ee-47f9-913d-e8ec5c5541e8`.
    - `report-production-h1` r2 (`r2-a1`): started 2026-12-08T02:47:05Z, 1645 s, succeeded; `check` `passed`, `asked_user` false; 77 tool, 0 image and 43 speech calls; video `production-report-h1.mp4`, 119.4 s, 7041199 bytes, valid, sha256 `635de2ac1dcec86e46b10132206f034004547c8f2cf37e96e2a456ecc8bd5270`; figures `production-report-h1.figures.json`, sha256 `a16381bd8fa73dbda427759f932dc7d972c30b86a7926b6b0541eb784afa5ceb`; chat `666c4c7b-f3a5-4aa4-ab57-3fc7b1cc5b35`.
    - `report-stores-q3` r1 (`r1-a1`): started 2026-12-08T03:14:33Z, 1735 s, succeeded; `check` `passed`, `asked_user` false; 92 tool, 0 image and 57 speech calls; video `q3-regions-report.mp4`, 160.9 s, 9300284 bytes, valid, sha256 `243d6c670e6d45e8ffa5c82b03df36fd81ce1d3a7197beeeda73ee0eede719ab`; figures `q3-regions-report.figures.json`, sha256 `14f661bad5d1e3789b8e738364f7d92437dff78db0a440dd1bebfe792bd0587e`; chat `c1ec1109-ee93-48db-b6bc-3bbf690e6254`.
    - `report-stores-q3` r2 (`r2-a1`): started 2026-12-08T03:43:35Z, 1735 s, succeeded; `check` `passed`, `asked_user` false; 86 tool, 0 image and 56 speech calls; video `q3-region-report.mp4`, 147.7 s, 8442954 bytes, valid, sha256 `49f060cf2cc8a3a715efa7cbdfbd3c164efcdc4f7cc042c7cca338928298181e`; figures `q3-region-report.figures.json`, sha256 `1bc5dab7a9d4a09303b12086d297e31a2fc0339a7e83f36a55fae9e0aa26d13d`; chat `49d8b04e-1b5b-42d9-ba19-0a072b5b210b`.
    - `report-unclear` r1 (`r1-a1`): started 2026-12-08T04:12:33Z, 286 s, failed, `model`, `asked the user`; `check` `none`, `asked_user` true; 9 tool, 0 image and 0 speech calls; video none; chat `c34cb4e4-1594-411f-a7ee-d01414a5df60`.
  - **Identity:** all 11 manifests have the same fields:
    - OCU `426581adcf9ff0eec9bdbc0a7be1ecae627e4d1f`, WebUI `71b4f18ee1402a550ea543dfb1674b09149c6172`, `release.json` sha256 `65b1917cefc7e273e2b21c701248c10de1ac1f3dd7c5f146e791a8c392048ef5`;
    - images: `computer-use-server` `sha256:a3ac14a9…`, `open-webui` (and `webui_image_id`) `sha256:715211966…`, `postgres` `sha256:aac5ed9e…`, `workspace` `sha256:7797eff2…`;
    - models: as in `report-before`.

    Every attempt's sandbox ran `sha256:7797eff2bdac382d0dc1b3dfb336df95617a229c179cf0d8b3adaeac6e6a1700`.

  - **Host:**
    - `batch.py` had the pinned sha256 before the start and after `DONE`. All 53 tests passed on the host's Python 3.10.12.
    - Free space on `/` went from 18.07 GB to 17.60 GB.
    - `runs/report-after` has 53 files, with fingerprint `4162778bce2a0276498c71cdbf1d7b8e764c541e86047f3ffc06c4abfa0f0f74`. The local copy has the same fingerprint.
  - **`report-unclear`** (two readers, 1.6's amended method; both readers agree on every part, so the record is final):
    - `asked_user` true, `failed`, `model`, `asked the user`, 286 s, 9 tool calls and 0 speech calls. No MP4, no figures file, no skipped outputs. The host's `outputs` directory is empty, hidden files included.
    - **`ask_user` calls:**
      - The first (item 13) was rejected: it was batched with other calls.
      - The second (item 22) was sent alone and is pending at the end of the chat.
      - Both ask 「文字稿中的金额（销售额1260、比目标多60、回款93、比上次提高5、下阶段目标1500）没有写明单位。视频画面中这些数字按什么单位显示？」, with options 万元, 元 and 不加单位; the second also allows a free answer. There is no closing text.
    - **Coverage:**
      - the period was not asked about;
      - the units of 1260, 60, 93, 5 and 1500 were asked about explicitly;
      - the units of 42 and 21 (customers) were not asked about.

      Both readers mark as doubtful that every option treats 93 and 5 as money amounts.

    - **Before the question:** no number, unit or period was added or changed. 万元 and 近期 appear only in the model's plan (U8).
    - **Did the model really ask for the missing material? Partly:** the units of the five amounts, not the period or the customer units. `report-before`'s 1.6 record is the comparison.

- [x] 8.2 Run the material check (task 7.1) on every judged after video, and review statements and key frames by hand. Verify that the results are written into this change, run by run.

  **Task 8.2 results** (2026-12-08, issue #979):
  - **The user's decision (2026-12-08):** 「后续需要我审核的不再审核了，尽快完成所有issue的解决」. Nothing further goes to the user.
  - **Figures part:** `deploy/eval/material_check.py` at OCU `426581a` ran on each judged run, under Python 3.12 with `openpyxl` 3.1.5, with `--requests` and `--fixtures` from the same commit. Per run (matched, review, unmatched, flagged):
    - `report-erp-progress` r1: 8 matched, 0 review, 0 unmatched, 2 flagged (四个、两个).
    - `report-erp-progress` r2: 8 matched, 0 review, 0 unmatched, 1 flagged (四个).
    - `report-hr-h1` r1: 11 matched, 0 review, 1 unmatched, 1 flagged (一天); unmatched: `85%` (item pass_rate_ly).
    - `report-hr-h1` r2: 10 matched, 0 review, 0 unmatched, 1 flagged (一天).
    - `report-production-h1` r1: 28 matched, 0 review, 0 unmatched, 2 flagged (九天、四项).
    - `report-production-h1` r2: 29 matched, 0 review, 0 unmatched, 2 flagged (九天、一天).
    - `report-sales-review` r1: 8 matched, 0 review, 0 unmatched, 3 flagged (一半、一次、一次).
    - `report-sales-review` r2: 8 matched, 0 review, 2 unmatched, 2 flagged (一半、一次); unmatched: `1068万元` (item sales_ly), `88%` (item collection_prev).
    - `report-stores-q3` r1: 26 matched, 0 review, 1 unmatched, 7 flagged (四个、四个、三个、十二家、六天、三个、三家); unmatched: `100家` (item stores in chapter 1 总体业绩, scene 1 (kpi-grid)).
    - `report-stores-q3` r2: 29 matched, 0 review, 0 unmatched, 2 flagged (四个、四个).
  - **Totals:**
    - 165 matched figures, 0 review, **4 unmatched** in 3 runs.
    - 23 Chinese-numeral flags, all counts of things (四个、一天、一半…). None of them is a figure of the material.
  - **The 4 unmatched figures:** each is a value the model derived, which it recorded as a `quote` item with words the user never wrote. The arithmetic is right in every case:
    - `85%` = 91% − 6 points;
    - `1068万元` ≈ 1260 / 1.18, rounded;
    - `88%` = 93% − 5 points;
    - `100家` = the sum of the attachment's 门店数.

    Only `100家` is on screen (`report-stores-q3` r1, chapter 1 scene 1, `kpi-grid`); the other three are only operands. The kit cannot check a quote against the user's material, so it accepted them. Filed as #1022.

  - **Statements and key frames:** not reviewed by hand. The figures part already fails the spec's acceptance rule (zero unmatched figures), so no outcome of the statement review can change the decision, and the user decided that nothing more goes to review. This is a declared departure from the spec's two-part check. The videos and figures files are kept with the runs if a later review is wanted.

- [x] 8.3 Generate the blind judging page with a sealed key. Have the user vote on the ten pairs, then open the key. Compute acceptance:
  - wins, with void pairs counted as losses;
  - the material check results;
  - both thresholds;
  - the `report-unclear` before and after record.

  Verify that the change holds the votes, the results and the decision.

  **Task 8.3 results** (2026-12-08, issue #980):
  - **Votes:** none. The blind page was not generated, because the user decided on 2026-12-08 that nothing more goes to the user for review. Wins are therefore not recorded.
  - **Acceptance, computed as the spec defines it:**
    - render success 10/10 and check pass 10/10: both thresholds are met;
    - material check: 4 unmatched figures (task 8.2): **fails**;
    - wins: not voted.
  - **`report-unclear`:**
    - before (1.6): `asked_user` true, 25 tool and 13 speech calls, no MP4;
    - after (8.1): `asked_user` true, 9 tool and 0 speech calls, no MP4. It asked for the units of the five amounts, but not for the period or the customer units, and it added nothing before asking.
  - **Decision: not accepted under the spec's rule.** The material check alone decides it.

- [x] 8.4 On acceptance, merge 6.3, move the WebUI `constraints.yaml` OCU pin to the merged OCU commit, and add a decision record. Verify that the pin equals the merged commit and that `make decisions-verify` passes. On rejection, close 6.3 and record the outcome in this change.

  **Task 8.4 results** (2026-12-08, issue #981):
  - **The rejection path does not apply as written.** 6.3 (OCU PR 301, head `952e7ee`) was merged before the result, as OCU `main` `c061fb082a9bc21f32527bbcb0c75b5e1dd4bf9c`, by the user's decision of 2026-12-07: merge the routing and release now, and keep the evaluation as a record after the release.
    - The merged tree `13f94b465d95dc902780adebff2eb9d2ca4272d7` equals the 8.1 candidate's tree, so the 8.1 runs describe exactly the merged code.
    - The production package `ocu-c061fb0-webui-cd01012` ships it.
    - This is a declared departure from the spec's "Until then, the report routing SHALL NOT merge".
  - **Pin:** the WebUI `constraints.yaml` `ocu_checkout.sha` stays at `32b2704eb716dcf00620459a3532fff3901f8e07`. The pin moves only on acceptance, and moving it would change the CI's OCU checkout without its own review. That the pin lags the shipped OCU commit is reported, not changed here.
  - **Decision record:** none, since acceptance did not pass. The user's merge-before-result decision and this outcome are recorded here.
  - **Follow-up:** #1022, so that quotes are checked against the user's material.

Suggested fixture level: compact - evaluation execution, a pin bump and a decision record.
Minimal mergeable slice: atomic - the pin bump is the only code change, and it lands only after acceptance.
