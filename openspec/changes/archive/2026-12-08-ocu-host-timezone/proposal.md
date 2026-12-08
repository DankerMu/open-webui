## Why

Every deployed container (open-webui, open-webui-init, postgres, computer-use-server, workspace, documentserver, retention-guard, proxy, messages-ingress) and every chat sandbox runs in UTC, because neither the compose files nor sandbox creation set a time zone. The acceptance VPS is Asia/Shanghai, so `date`, file times and logs in the sandbox are eight hours off. The owner asked that containers follow the host's zone, not a fixed one (#708).

## What Changes

- `deploy/up.sh` resolves the host's IANA zone name on every run: the target of `/etc/localtime` with the `/usr/share/zoneinfo/` prefix removed, falling back to `/etc/timezone`. It refuses to start when no name resolves or the name is not a regular file under the host's `/usr/share/zoneinfo/`. It exports the name as `OCU_HOST_TZ`.
- Every service in the deployment overlay (`compose.core.override.yml`, `compose.webui.override.yml`, `compose.proxy.yml`) gets `TZ: ${OCU_HOST_TZ:?…}`, including inside the `environment: !override` blocks.
- postgres also starts with `-c timezone=… -c log_timezone=…`, because an initialized cluster keeps the zone written into `postgresql.conf` at initdb.
- computer-use-server forwards its own `TZ` to every sandbox it creates; nothing is added when `TZ` is unset (the plain `docker-compose.yml` development path is unchanged).
- The retention-guard image installs `tzdata`; without it musl silently falls back to UTC.
- NETWORK-HARDENING gains the upgrade steps, and states that a host zone change takes effect after `up.sh` is re-run and sandboxes are recreated.

Rejected, both measured on the shipped images:

- Binding host `/etc/localtime` onto `/etc/localtime`: in four images it is a symlink to `Etc/UTC`, so runc mounts over `/usr/share/zoneinfo/Etc/UTC`, and `TZ=UTC` and `ZoneInfo("Etc/UTC")` then return local time.
- `TZ=:/etc/host-localtime` with a neutral bind mount: libc follows it, but Node/ICU (Remotion, Chrome, ONLYOFFICE) gets no zone name (`Intl…timeZone` is `undefined`) and a fixed offset.

## Capabilities

### New Capabilities

- `ocu-host-timezone`

## Impact

OCU: `deploy/up.sh`, the three overlay compose files, `computer-use-server/docker_manager.py`, `deploy/production-like-test/retention/Dockerfile`, tests, NETWORK-HARDENING, CHANGELOG. Images: computer-use-server and retention-guard change. Deployment: re-run `up.sh` (every service is recreated) and remove existing sandboxes once; no init re-run. WebUI: none.
