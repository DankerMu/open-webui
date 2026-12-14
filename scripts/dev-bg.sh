#!/usr/bin/env bash
# scripts/dev-bg.sh — dev-server lifecycle for agents: backend (uvicorn :8080)
# and frontend (vite :5173) detached, each in its own process group with a
# pidfile under .run/. Data goes to .run/data so smoke/seed/db-reset never touch
# backend/data (Forbidden: 删除/重建真实数据库).
# Only processes whose working directory resolves to this checkout's repository
# root are signalled or trusted; any other listener on the ports is left running
# and named (#667).
# usage: scripts/dev-bg.sh start|stop|status|logs|stage
set -u
repo_root="$(git rev-parse --show-toplevel)" || exit 2
cd "$repo_root" || exit 2
source scripts/dev-env.sh || exit 2
# A port's listeners come from netstat's socket table on macOS: a port-wide lsof reads every
# open file of every process and hung for minutes behind one with files on a network share (#1139).
case "$OSTYPE" in darwin*) port_scan=netstat ;; *) port_scan=lsof ;; esac
case "${1:-}" in
  start|stop|status)
    # Listener ownership comes from lsof (one process's working directory), the listeners of a
    # port from lsof or, on macOS, netstat. Without either every port reads as free, so stop
    # would skip the harness and start/status would trust a foreign server (#667).
    command -v lsof >/dev/null 2>&1 || { echo "dev-bg: '$1' requires lsof to tell this checkout's listeners from others; install lsof" >&2; exit 2; }
    [ "$port_scan" = lsof ] || command -v netstat >/dev/null 2>&1 || { echo "dev-bg: '$1' requires netstat to list a port's listeners on macOS" >&2; exit 2; } ;;
esac
mkdir -p "$DATA_DIR"
# uvicorn binds 127.0.0.1; localhost may resolve to ::1 first and reach a different listener.
HEALTH_URL="http://127.0.0.1:${BACKEND_PORT}/health"

# owned PID — the process's working directory resolves to this checkout's root. Another
# worktree (sibling, nested or sharing a path prefix), no repository, or an unreadable
# working directory is foreign. git prints physical paths on both sides.
owned() {
  local line cwd="" top
  while IFS= read -r line; do
    case "$line" in n*) cwd="${line#n}" ;; esac
  done < <(lsof -w -a -p "$1" -d cwd -Fn 2>/dev/null)
  [ -n "$cwd" ] || return 1
  top="$(git -C "$cwd" rev-parse --show-toplevel 2>/dev/null)" || return 1
  [ "$top" = "$repo_root" ]
}

alive() { local pid; [ -f "$1" ] && pid="$(cat "$1")" && kill -0 "$pid" 2>/dev/null && owned "$pid"; }

start_one() { # start_one NAME PIDFILE LOG CMD...
  name="$1"; pidfile="$2"; log="$3"; shift 3
  if alive "$pidfile"; then echo "$name already running (pid $(cat "$pidfile"))"; return 0; fi
  set -m
  "$@" > "$log" 2>&1 &
  echo $! > "$pidfile"
  set +m
}

# listeners PORT — pids listening on PORT, digits and newlines only. A scan that cannot be read
# must not read as "port free". netstat: the table is captured before it is parsed (no pipefail);
# its LISTEN rows whose local address ends in .PORT, the pid after the last colon of the
# name:pid field, which the header locates from the end of the row (a name may hold spaces).
# lsof: -w silences warnings, so any other output is an lsof failure.
listeners() {
  local out rc
  if [ "$port_scan" = netstat ]; then
    out="$(netstat -anv -p tcp 2>&1)"; rc=$?
    [ "$rc" -eq 0 ] || { echo "dev-bg: netstat failed on port $1: exit $rc" >&2; return 2; }
    out="$(printf '%s\n' "$out" | awk -v port="$1" '
      $1 == "Proto" { k = 0; for (i = NF; i > 0; i--) if ($i == "process:pid") { k = NF - i; break }; hdr = (i > 0); next }
      hdr && $1 ~ /^tcp/ && $6 == "LISTEN" {
        a = $4; sub(/.*\./, "", a); if (a != port) next
        f = $(NF - k); if (f !~ /:[0-9]+$/) { bad = 1; next }
        sub(/.*:/, "", f); if (!seen[f]++) print f
      }
      END { if (!hdr) exit 3; if (bad) exit 4 }')"; rc=$?
    case "$rc" in
      0) printf '%s' "$out"; return 0 ;;
      3) echo "dev-bg: netstat failed on port $1: no process:pid column" >&2 ;;
      4) echo "dev-bg: netstat failed on port $1: unreadable pid in a LISTEN row" >&2 ;;
      *) echo "dev-bg: netstat failed on port $1: awk exit $rc" >&2 ;;
    esac
    return 2
  fi
  out="$(lsof -w -nP -tiTCP:"$1" -sTCP:LISTEN 2>&1)"
  case "$out" in *[!0-9$'\n']*) echo "dev-bg: lsof failed on port $1: $out" >&2; return 2 ;; esac
  printf '%s' "$out"
}

classify() { # classify PORT — sets owned_pids and foreign_pids (space-separated)
  local pids p
  owned_pids=""; foreign_pids=""
  pids="$(listeners "$1")" || return 2
  for p in $pids; do
    if owned "$p"; then owned_pids="$owned_pids $p"; else foreign_pids="$foreign_pids $p"; fi
  done
}

# serving_owned PORT — only this checkout's listeners hold PORT. A curl that succeeds proves
# nothing on its own: another worktree's server, or one the scan does not list (another
# user or root, to lsof), answers just as well (#667). 2 when the scan fails.
serving_owned() { classify "$1" || return 2; [ -n "$owned_pids" ] && [ -z "$foreign_pids" ]; }

describe() { printf 'port %s, pid %s (%s)' "$1" "$2" "$(ps -o command= -p "$2" 2>/dev/null)"; }

name_foreign() { # name_foreign PORT PREFIX — one stderr line per foreign listener; 1 when any
  local p
  for p in $foreign_pids; do echo "$2: foreign listener on $(describe "$1" "$p")" >&2; done
  [ -z "$foreign_pids" ]
}

stop_one() { # stop_one NAME PIDFILE PORT
  local name="$1" pidfile="$2" port="$3" pid pgid i p remembered="" dying="" never="" scan_rc=""
  if [ -f "$pidfile" ]; then
    pid="$(cat "$pidfile")"
    # start_one's `set -m` makes the recorded pid its group's leader. A reused pid that is
    # not a leader, or that shares dev-bg's own group (the caller's shell), is stale: its
    # group holds processes dev-bg never started, possibly the caller itself.
    pgid="$(ps -o pgid= -p "$pid" 2>/dev/null | tr -d ' ')"
    if owned "$pid" && [ "$pgid" = "$pid" ] && [ "$pgid" != "$(ps -o pgid= -p $$ | tr -d ' ')" ]; then
      # Remember the port's owned listeners before the kill: one still exiting afterwards no
      # longer attributes, and must be waited for rather than named foreign (#1143). A failed
      # scan still lets the group be killed and the pidfile go, then fails stop.
      if classify "$port"; then remembered="$owned_pids"; else scan_rc=2; fi
      kill -- "-$pgid" 2>/dev/null || true
    else echo "$name: stale pidfile (pid $pid does not lead a process group of this checkout) — removed, nothing signalled" >&2; fi
    rm -f "$pidfile"
  else echo "$name: no pidfile — not running (or started outside dev-bg)"; fi
  [ -z "$scan_rc" ] || return 2
  # Orphan sweep by port, not argv: `uv run` / `npx` re-spawn the real server outside
  # the tracked process group on some platforms. Only owned listeners are signalled;
  # wait for them to go (<=10s), escalate to SIGKILL, and fail loud if one survives.
  # A remembered pid that no longer attributes is dying: waited for, never signalled again
  # (the pid may be reused) and never named foreign.
  for i in $(seq 1 21); do
    classify "$port" || return 2
    remembered="$remembered $owned_pids"; dying=""; never=""
    for p in $foreign_pids; do
      case " $remembered " in *" $p "*) dying="$dying $p" ;; *) never="$never $p" ;; esac
    done
    foreign_pids="$never"
    if [ -z "$owned_pids$dying" ] || [ "$i" -gt 20 ]; then break; fi
    # shellcheck disable=SC2086 # owned_pids is a space-separated pid list
    if [ -z "$owned_pids" ]; then :; elif [ "$i" -ge 10 ]; then kill -9 $owned_pids 2>/dev/null || true; else kill $owned_pids 2>/dev/null || true; fi
    sleep 0.5
  done
  name_foreign "$port" "$name: leaving running" || true
  if [ -n "$owned_pids$dying" ]; then echo "$name: port $port still held by pid(s)$owned_pids$dying" >&2; return 1; fi
  echo "$name stopped (port $port free of this checkout's listeners)"
}

case "${1:-}" in
  stage) stage_frontend_assets || exit 2 ;;
  start)
    # Preflight before staging or starting anything: a foreign holder of either port
    # refuses the start; an owned listener without a live pidfile is an orphan to sweep.
    refused=""
    classify "$BACKEND_PORT" || exit 2; backend_owned="$owned_pids"; name_foreign "$BACKEND_PORT" "dev-bg: refusing to start" || refused=1
    classify "$FRONTEND_PORT" || exit 2; frontend_owned="$owned_pids"; name_foreign "$FRONTEND_PORT" "dev-bg: refusing to start" || refused=1
    [ -z "$refused" ] || exit 1
    if [ -n "$backend_owned" ] && ! alive .run/backend.pid; then stop_one backend .run/backend.pid "$BACKEND_PORT" || exit 1; fi
    if [ -n "$frontend_owned" ] && ! alive .run/frontend.pid; then stop_one frontend .run/frontend.pid "$FRONTEND_PORT" || exit 1; fi
    stage_frontend_assets || exit 2
    start_one backend .run/backend.pid .run/backend.log \
      sh -c "cd backend && exec uv run --quiet uvicorn open_webui.main:app --host 127.0.0.1 --port $BACKEND_PORT"
    # Ready only while the started process lives and this checkout's listener answers: a
    # server that lost the bind race must not adopt the winner's port (#667).
    for i in $(seq 1 180); do
      if ! alive .run/backend.pid; then echo "backend exited before readiness; last log lines:" >&2; tail -n 20 .run/backend.log >&2; exit 1; fi
      if curl -fsS "$HEALTH_URL" >/dev/null 2>&1 && serving_owned "$BACKEND_PORT"; then echo "backend ready (pid $(cat .run/backend.pid)) — $HEALTH_URL"; break; fi
      sleep 1
      [ "$i" -eq 180 ] && { echo "backend not ready after 180s; last log lines:" >&2; tail -n 20 .run/backend.log >&2; stop_one backend .run/backend.pid "$BACKEND_PORT"; exit 1; }
    done
    start_one frontend .run/frontend.pid .run/frontend.log \
      sh -c "exec npx --no-install vite dev --port $FRONTEND_PORT --strictPort"
    # localhost, not 127.0.0.1: vite's default host may bind ::1 only.
    for i in $(seq 1 60); do
      if ! alive .run/frontend.pid; then echo "frontend exited before readiness; last log lines:" >&2; tail -n 20 .run/frontend.log >&2; exit 1; fi
      if curl -fsS "http://localhost:${FRONTEND_PORT}/" >/dev/null 2>&1 && serving_owned "$FRONTEND_PORT"; then echo "frontend ready (pid $(cat .run/frontend.pid)) — http://localhost:${FRONTEND_PORT}"; exit 0; fi
      sleep 1
    done
    echo "frontend not ready after 60s; last log lines:" >&2; tail -n 20 .run/frontend.log >&2; exit 1 ;;
  stop) # The worse outcome wins: 2 the scan failed, 1 an owned listener survived.
    stop_one frontend .run/frontend.pid "$FRONTEND_PORT"; frc=$?
    stop_one backend .run/backend.pid "$BACKEND_PORT"; brc=$?
    [ "$frc" -gt "$brc" ] && exit "$frc"; exit "$brc" ;;
  status)
    for n in backend frontend; do
      if alive ".run/$n.pid"; then echo "$n: pid $(cat ".run/$n.pid") (running)"; else echo "$n: not running"; fi
    done
    # A server this checkout did not start is never reported healthy (#667).
    foreign=""
    for port in "$BACKEND_PORT" "$FRONTEND_PORT"; do
      classify "$port" || exit 2
      for p in $foreign_pids; do echo "health: foreign listener on $port (pid $p)"; foreign=1; done
    done
    [ -z "$foreign" ] || exit 1
    curl -fsS "$HEALTH_URL" >/dev/null 2>&1 || { echo "health: UNREACHABLE ($HEALTH_URL)"; exit 1; }
    serving_owned "$BACKEND_PORT"; case $? in
      0) echo "health: OK ($HEALTH_URL)" ;;
      2) exit 2 ;;
      *) echo "health: listener on $BACKEND_PORT is not this checkout's ($HEALTH_URL)"; exit 1 ;;
    esac ;;
  logs) tail -n 100 -f .run/backend.log .run/frontend.log ;;
  *) echo "usage: $0 start|stop|status|logs|stage" >&2; exit 2 ;;
esac
