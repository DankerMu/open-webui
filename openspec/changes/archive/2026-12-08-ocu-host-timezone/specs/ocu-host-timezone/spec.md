## ADDED Requirements

### Requirement: Containers follow the host time zone

The deployment SHALL resolve the host's IANA time zone name each time `deploy/up.sh` runs, and SHALL set it as `TZ` on every deployed service and on every sandbox created afterwards. When the host zone cannot be resolved to a valid zone file, `up.sh` SHALL refuse to start.

#### Scenario: Host in Asia/Shanghai

- **WHEN** the host's `/etc/localtime` points to `/usr/share/zoneinfo/Asia/Shanghai` and `up.sh` runs
- **THEN** every overlay service's resolved environment has `TZ=Asia/Shanghai`, postgres reports `timezone` and `log_timezone` as `Asia/Shanghai`, and a sandbox created afterwards has `TZ=Asia/Shanghai`

#### Scenario: Host zone cannot be resolved

- **WHEN** `/etc/localtime` is not a link into `/usr/share/zoneinfo/` and `/etc/timezone` is missing or names no zone file
- **THEN** `up.sh` exits non-zero with a message naming the time zone, before any compose command

#### Scenario: Explicit UTC stays UTC

- **WHEN** a process in any container runs with `TZ=UTC` or reads `ZoneInfo("Etc/UTC")`
- **THEN** it gets UTC, not the host's zone

#### Scenario: Development compose without TZ

- **WHEN** computer-use-server runs without `TZ` in its environment
- **THEN** sandboxes are created without a `TZ` variable, as before
