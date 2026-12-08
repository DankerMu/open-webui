## Decisions

- **Where it is injected.** A filter `inlet`, because filters run before upstream applies the model's own system prompt (`middleware.py:2635` vs `routers/openai.py:1511`). The filter _prepends_ to the first system message (or inserts one), so the result does not depend on filter priority relative to `computer_link_filter`, which appends. Final order: the model's own system prompt (upstream prepends it after filters, `utils/misc.py:682`), then the company prompt, then the user's Chat Controls system prompt, then the Computer Use prompt. Structured (list) system content: prepend a text part rather than coercing to `str()`; implementer checks what `computer_link_filter` does and stays consistent where sensible.
- **Task requests.** Title, tag and follow-up generation do not need the company prompt; if those requests pass through filter inlets, skip them (check `__metadata__` for the task marker upstream sets). Verify rather than assume.
- **Path.** Inside the container: a fixed directory, e.g. `/etc/ocu/prompts/system-prompt.md`, as a filter constant, not a valve (a valve would be an admin-editable path into the container's filesystem). On the host: `$DEPLOY_ROOT/prompts/`. If `up.sh` has no reliable handle on `$DEPLOY_ROOT`, add one runtime.env key (e.g. `OCU_PROMPTS_DIR`) that the bootstrap writes and `up.sh` requires; prefer deriving it from what `up.sh` already knows. Document whichever is chosen.
- **Reading.** Read the file on every inlet (it is small; no cache, no mtime). Decode as UTF-8; strip only to decide emptiness, inject the content as written. Limit 64 KiB, checked before decoding.
- **Failures.** In `up.sh`: refuse before any compose call. In the filter: raise an exception whose message names the file and the problem, so Open WebUI shows an error to the user and the admin notices; never return the body unchanged on a configuration error. Empty file is not an error.
- **No templating.** `{{CURRENT_DATE}}` and other Open WebUI prompt variables are not substituted (upstream substitutes before filters run); the docs say so.
- **Admin control.** The filter is a normal global function; an admin can deactivate it in 管理员面板 > 函数, which stops injection.

## Risks

- Every request carries the file's tokens; the 64 KiB cap bounds it, the docs advise keeping it short.
- A bad edit (invalid UTF-8, too large) makes chats fail until fixed; that is the intended loud failure.
