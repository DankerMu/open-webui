## Decisions

- **Zone name, not a mounted file.** `TZ=<IANA name>` is the only form that libc, Python, Node/ICU and PostgreSQL all honor. It needs tzdata in the image; six of seven images ship it, retention-guard gets `apk add tzdata`.
- **Resolution in `up.sh`.** `up.sh` already validates and exports deployment inputs before compose runs; the zone is one more. Order: `readlink -f /etc/localtime` under `/usr/share/zoneinfo/` → strip the prefix; else the first line of `/etc/timezone`. Accept only names matching `^[A-Za-z0-9_+-]+(/[A-Za-z0-9_+-]+)*$` that are regular files under `/usr/share/zoneinfo/`. On failure print `deploy: cannot resolve the host time zone …` and exit non-zero before any compose call. A host in UTC resolves to `Etc/UTC` (or `UTC`) like any other zone. Tests point the resolver at a fixture root rather than the real `/etc`; how is the implementer's choice, but the production path must read `/etc/localtime`, `/etc/timezone` and `/usr/share/zoneinfo` with no override in `runtime.env`.
- **Not a runtime.env value.** The zone follows the host, so it is derived at each `up.sh`, never stored. Changing the host zone takes effect on the next `up.sh`; existing sandboxes keep their old `TZ` until recreated.
- **Compose.** Each overlay service sets `TZ: ${OCU_HOST_TZ:?OCU_HOST_TZ is required}`. Services whose base environment is replaced with `!override` carry it inside that block. The base `docker-compose.yml` and `docker-compose.webui.yml` are unchanged.
- **PostgreSQL.** The overlay's postgres service sets `command: ["postgres", "-c", "timezone=${OCU_HOST_TZ}", "-c", "log_timezone=${OCU_HOST_TZ}"]` so an existing cluster changes too. Stored `timestamptz` values are UTC instants and are unaffected; Open WebUI stores epoch integers.
- **Sandboxes.** `_build_container_env` adds `TZ` from `os.environ` when it is set and non-empty; `extra_env` still wins. No new configuration variable.

## Risks

- Every compose service is recreated on the upgrade, because its environment changes; postgres and documentserver restart.
- Log lines and `date` output change from UTC to local time. Code that writes explicit UTC (`datetime.timezone.utc`, `…Z` timestamps) is unaffected.
