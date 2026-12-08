## 1. Fixture

- [x] 1.1 Proposal, design, tasks, spec.

## 2. Risk packs

Legacy compatibility (dev compose without `TZ`; explicit UTC unaffected), deployment (every service recreated; refuse when unresolvable), data (postgres zone change leaves stored instants unchanged).

## 3. Evidence

- a. OCU pytest, red first:
  - `_build_container_env` adds `TZ` when the server has it, omits it when unset or empty, and `extra_env` overrides it;
  - `up.sh` resolves the zone from a `/etc/localtime` link, falls back to `/etc/timezone`, and refuses (non-zero, before compose) for an unresolvable host, a name with `..`, or a name with no zone file;
  - the resolved compose documents give every overlay service `TZ` equal to the host zone, including services with `environment: !override`;
  - postgres's resolved command carries `timezone` and `log_timezone`;
  - the retention-guard Dockerfile installs `tzdata`.
- b. Mutation proof: drop the sandbox forwarding; drop `TZ` from one `!override` block; skip the zone-file check.
- c. Real engine on the acceptance VPS after packaging: `date` in every service container and in a new sandbox prints CST; `TZ=UTC date` in a sandbox prints UTC; `psql -c 'show timezone'` and `show log_timezone` print `Asia/Shanghai`.

## 4. Implement

- [x] 4.1 OCU host time zone (#708).
- [x] 4.2 Package with #706/#707: rebuild, VPS upgrade, evidence c; DEPLOY-AGENT note.
