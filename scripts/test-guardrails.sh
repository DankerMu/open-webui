#!/usr/bin/env bash
# scripts/test-guardrails.sh — proves each wired guard actually rejects what it
# claims to reject (dual assertion: clean tree accepted first, then one staged
# violation per guard must be rejected AND named). Exit 126/127 counts as FAIL.
set -u

repo_root="$(git rev-parse --show-toplevel)" || exit 1
tmp="$(mktemp -d "${TMPDIR:-/tmp}/guardrails.XXXXXX")"
wt="$tmp/wt"

cleanup() {
  cd "$repo_root" || exit 1
  # Case 10 stand-ins lead their own groups once setsid ran; before that only the pid exists.
  for p in ${standins:-}; do kill -- "-$p" 2>/dev/null || kill "$p" 2>/dev/null || true; done
  git worktree remove --force "$wt" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT

git -C "$repo_root" worktree add --quiet --detach "$wt" || {
  echo "FATAL: could not create temp worktree (need at least one commit)" >&2
  exit 1
}
# Guards under test come from the working tree, not HEAD, so a not-yet-committed
# guard is exercised as written.
for f in .git-hooks/check-naming.sh .git-hooks/commit-msg .pre-commit-config.yaml constraints.yaml Makefile AGENTS.md CONTEXT.md; do
  [ -e "$repo_root/$f" ] && { mkdir -p "$wt/$(dirname "$f")"; cp "$repo_root/$f" "$wt/$f"; }
done
for d in scripts docs; do
  [ -d "$repo_root/$d" ] && { rm -rf "${wt:?}/$d"; cp -R "$repo_root/$d" "$wt/$d"; }
done
cd "$wt" || exit 1

pass=0
fail=0

# names_all OUTPUT REQUIRED — true when OUTPUT contains every line of REQUIRED (one string per line).
names_all() {
  local r
  while IFS= read -r r; do
    printf '%s\n' "$1" | grep -qF -- "$r" || return 1
  done <<EOF
$2
EOF
}

expect_reject() {
  name="$1"; reason="$2"; shift 2
  out=$("$@" 2>&1); rc=$?
  if [ "$rc" -eq 0 ]; then
    echo "FAIL  $name — guard ACCEPTED the violation (phantom enforcement)"; fail=$((fail + 1))
  elif [ "$rc" -eq 126 ] || [ "$rc" -eq 127 ]; then
    echo "FAIL  $name — guard not runnable (exit $rc): missing tool or non-executable hook"; fail=$((fail + 1))
  elif ! names_all "$out" "$reason"; then
    echo "FAIL  $name — exited $rc without naming \"$reason\" — crash, not rejection:"
    printf '%s\n' "$out" | sed 's/^/        /'; fail=$((fail + 1))
  else
    echo "PASS  $name — guard rejected the violation and named it (exit $rc)"; pass=$((pass + 1))
  fi
}

skip() { echo "SKIP  $1 — $2 (a skipped guard is a readiness gap, not a pass)"; }

expect_accept() {
  name="$1"; shift
  if "$@" >/dev/null 2>&1; then
    echo "PASS  $name — guard accepts the clean tree"; pass=$((pass + 1))
  else
    echo "FAIL  $name — guard REJECTED the clean tree (always-failing guard or broken setup)"; fail=$((fail + 1))
  fi
}

# expect_accept_with NAME REQUIRED_TEXT CMD... — passes only on exit 0 with every line of REQUIRED_TEXT
# in the combined output, so an accept proves the step ran rather than that it was skipped.
expect_accept_with() {
  name="$1"; required="$2"; shift 2
  out=$("$@" 2>&1); rc=$?
  if [ "$rc" -eq 0 ] && names_all "$out" "$required"; then
    echo "PASS  $name — guard accepted and printed the required text"; pass=$((pass + 1))
  else
    echo "FAIL  $name — exited $rc; required exit 0 and \"$required\":"
    printf '%s\n' "$out" | sed 's/^/        /'; fail=$((fail + 1))
  fi
}

# 0. Clean-state baseline.
expect_accept "naming guard (clean tree)" bash .git-hooks/check-naming.sh
goodmsg="$tmp/goodmsg"; echo "feat(ocu): add workspace route" > "$goodmsg"
expect_accept "commit-msg guard (good message)" bash .git-hooks/commit-msg "$goodmsg"
expect_accept "doc-gate (clean tree)" bash scripts/doc-gate.sh
expect_accept "decisions-verify (clean tree)" python3 scripts/decisions-verify.py

# 1. Naming guard — forbidden suffix.
echo "guardrail self-test" > "foo_v2.py"
git add "foo_v2.py"
expect_reject "naming guard (foo_v2.py)" "forbidden naming suffix" bash .git-hooks/check-naming.sh
git reset --quiet -- "foo_v2.py"; rm -f "foo_v2.py"

# 2. Scratchpad guard — forbidden directory.
mkdir -p scratch; echo "guardrail self-test" > scratch/note.txt
git add scratch/note.txt
expect_reject "scratchpad guard (scratch/)" "scratchpad directory" bash .git-hooks/check-naming.sh
git reset --quiet -- scratch/note.txt; rm -rf scratch

# 2b. Scratchpad guard — OpenSpec frozen archive is exempt (constraints.yaml exemptions).
mkdir -p openspec/changes/archive/2026-01-01-sample; echo "guardrail self-test" > openspec/changes/archive/2026-01-01-sample/proposal.md
git add openspec/changes/archive/2026-01-01-sample/proposal.md
expect_accept "scratchpad guard (openspec archive exempt)" bash .git-hooks/check-naming.sh
git reset --quiet -- openspec/changes/archive/2026-01-01-sample/proposal.md; rm -rf openspec/changes

# 3. Write-time naming guard (path-argument mode, used by .claude hook).
expect_reject "naming guard write-time (src/lib/foo_new.ts)" "naming violation (write-time)" \
  bash .git-hooks/check-naming.sh "src/lib/foo_new.ts"

# 4. Commit-message guard.
badmsg="$tmp/badmsg"; echo "bad message" > "$badmsg"
expect_reject "commit-msg guard (\"bad message\")" "Commit message must use Conventional Commits" \
  bash .git-hooks/commit-msg "$badmsg"

# 5. doc-gate — AGENTS.md documents a make target that does not exist.
cp AGENTS.md "$tmp/AGENTS.bak"
printf '\n| Phantom | `make phantom-target-xyz` |\n' >> AGENTS.md
expect_reject "doc-gate (phantom make target)" "no target 'phantom-target-xyz'" bash scripts/doc-gate.sh
cp "$tmp/AGENTS.bak" AGENTS.md

# 6. decisions-verify — record with a kind outside the allowed set.
mkdir -p docs/decisions/proposed/bogus-kind
printf -- '---\nid: 2026-01-01-bogus\ntitle: bogus\nkind: bogus-kind\nstatus: proposed\ndate: 2026-01-01\n---\n# bogus\n' > docs/decisions/proposed/bogus-kind/2026-01-01-bogus.md
expect_reject "decisions-verify (bogus kind)" "not in architecture" python3 scripts/decisions-verify.py
rm -rf docs/decisions/proposed/bogus-kind

# 7. Large-file guard (pre-commit check-added-large-files, 500 KB ceiling).
dd if=/dev/zero of=generated.bin bs=1024 count=600 2>/dev/null
git add generated.bin
if [ -f .pre-commit-config.yaml ] && (cd "$repo_root" && uv run --quiet pre-commit --version >/dev/null 2>&1); then
  expect_reject "large-file guard (600 KB generated.bin)" "exceeds" \
    sh -c "cd '$wt' && uv run --project '$repo_root' --quiet pre-commit run check-added-large-files --files generated.bin"
else
  skip "large-file guard" "pre-commit not installed (run: make setup)"
fi
git reset --quiet -- generated.bin; rm -f generated.bin

# 8. Secret scan (gitleaks) — staged fake private key.
if command -v gitleaks >/dev/null 2>&1; then
  # Marker assembled at runtime so this script itself never contains a key literal.
  k="RSA PRIVATE KEY"
  printf -- '-----BEGIN %s-----\nMIIBOgIBAAJBAKj34GkxFhD90vcNLYLInFEX6Ppy1tPf9Cnzj4p4WGeKLs1Pt8Qu\n-----END %s-----\n' "$k" "$k" > leaked_key.pem
  git add leaked_key.pem
  expect_reject "secret scan (gitleaks, staged private key)" "leaks found" gitleaks git --staged --no-banner --exit-code 1 .
  git reset --quiet -- leaked_key.pem; rm -f leaked_key.pem
else
  skip "secret scan" "gitleaks not on PATH"
fi

# 9. A bounded line ceiling changes only the exact file's size allowance.
size_fixture="$tmp/line-ceiling"
mkdir -p "$size_fixture/scripts" "$size_fixture/src/lib/components/chat"
cp "$repo_root/scripts/lint-scoped.sh" "$repo_root/scripts/change-scope.sh" "$size_fixture/scripts/"
cp "$repo_root/.eslintrc.cjs" "$repo_root/constraints.yaml" "$size_fixture/"
printf 'node_modules/\n' > "$size_fixture/.gitignore"
ln -s "$repo_root/node_modules" "$size_fixture/node_modules"
git -C "$size_fixture" init --quiet || exit 1
git -C "$size_fixture" config user.name "Guardrail fixture"
git -C "$size_fixture" config user.email "guardrail@example.invalid"
git -C "$size_fixture" config commit.gpgsign false
git -C "$size_fixture" config core.hooksPath "$size_fixture/.git/hooks"

sized_svelte() {
  local path="$1" lines="$2" i
  {
    printf '<script lang="ts">\nexport const title = "Scoped fixture";\n</script>\n'
    for ((i = 3; i < lines; i++)); do printf '\n'; done
  } > "$size_fixture/$path"
}

# crash_svelte PATH [LINES]: a real eslint crash, a Svelte `$:` declaration that
# @typescript-eslint/no-unused-vars cannot type (#1218), padded to LINES lines.
crash_svelte() {
  local path="$1" lines="${2:-3}" i
  {
    printf '<script lang="ts">\n$: unusedComputed = 1;\n</script>\n'
    for ((i = 3; i < lines; i++)); do printf '\n'; done
  } > "$size_fixture/$path"
}

chat_path="src/lib/components/chat/Chat.svelte"
sized_svelte "$chat_path" 3
# Committed in the freeze commit, so a changed copy has status M; unchanged, each stays out of scope.
crash_both="src/lib/components/chat/CrashBoth.svelte"
crash_base="src/lib/components/chat/CrashBaseline.svelte"
lints_clean="src/lib/components/chat/LintsClean.svelte"
crash_svelte "$crash_both"
crash_svelte "$crash_base"
sized_svelte "$lints_clean" 3
ruff_py="backend/ruff_sample.py"
mkdir -p "$size_fixture/backend" && printf 'value = 1\n' > "$size_fixture/$ruff_py"
git -C "$size_fixture" add . || exit 1
git -C "$size_fixture" commit --quiet -m "test: freeze scoped gate fixture" || exit 1
size_base="$(git -C "$size_fixture" rev-parse HEAD)"
awk -v rev="$size_base" '
  /^  rev: / { print "  rev: \"" rev "\""; next }
  { print }
' "$repo_root/constraints.yaml" > "$size_fixture/constraints.yaml"
size_template="$tmp/line-ceiling-template.yaml"
cp "$size_fixture/constraints.yaml" "$size_template"

# crash_exemption_variant ENTRIES_JSON [OUTPUT]: the template with size_limits.eslint_crash_exemptions
# set to ENTRIES_JSON, written with the yaml library into OUTPUT (default: the fixture's constraints.yaml).
crash_exemption_variant() {
  local output="${2:-$size_fixture/constraints.yaml}"
  (cd "$size_fixture" && node --input-type=module - "$size_template" "$output" "$1" <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs';
import { parseDocument } from 'yaml';

const [template, output, entries] = process.argv.slice(2);
const doc = parseDocument(readFileSync(template, 'utf8'));
doc.setIn(['size_limits', 'eslint_crash_exemptions'], doc.createNode(JSON.parse(entries)));
writeFileSync(output, doc.toString({ lineWidth: 0 }));
NODE
  )
}
crash_entry() { printf '{"path":"%s","reason":"Guardrail crash sample.","exit_condition":"Remove with the sample."}' "$1"; }
# The real list names files this fixture lacks, so the template starts with an empty one.
crash_exemption_variant '[]' "$tmp/crash-template.yaml" && mv "$tmp/crash-template.yaml" "$size_template" || exit 1
cp "$size_template" "$size_fixture/constraints.yaml"

override_variant() {
  local style="$1" fragment="$tmp/bounded-stanza.yaml"
  (cd "$size_fixture" && node --input-type=module - "$size_template" "$fragment" "$style" <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs';
import { parse, stringify } from 'yaml';

const [template, fragment, style] = process.argv.slice(2);
const config = parse(readFileSync(template, 'utf8'));
const styles = { double: 'QUOTE_DOUBLE', single: 'QUOTE_SINGLE', plain: 'PLAIN', formatted: 'QUOTE_DOUBLE' };
writeFileSync(fragment, stringify({
  bounded_overrides: config.size_limits.max_file_lines.bounded_overrides
}, { defaultKeyType: 'PLAIN', defaultStringType: styles[style] }));
NODE
  ) || return 1
  if [ "$style" = "formatted" ]; then
    (cd "$size_fixture" && npx --no-install prettier --config "$repo_root/.prettierrc" --parser yaml --write "$fragment") || return 1
  fi
  node --input-type=module - "$size_template" "$fragment" "$size_fixture/constraints.yaml" <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs';

const [template, fragment, output] = process.argv.slice(2);
const source = readFileSync(template, 'utf8');
const start = source.indexOf('    bounded_overrides:\n');
const end = source.indexOf('  max_complexity:', start);
if (start < 0 || end < 0) throw new Error('bounded stanza fixture boundaries missing');
const stanza = readFileSync(fragment, 'utf8').trimEnd().split('\n')
  .map((line) => `    ${line}`).join('\n') + '\n';
writeFileSync(output, source.slice(0, start) + stanza + source.slice(end));
NODE
}

scoped_size_gate() { (cd "$size_fixture" && bash scripts/lint-scoped.sh); }

# shim_gate TOOL BODY: one gate run with a /bin/sh TOOL running BODY first on PATH (#1227). PATH changes
# only inside the subshell, and the shim is deleted after the run, so no later case sees it.
shim_dir="$tmp/lint-shim"
shim_gate() {
  local rc
  { mkdir -p "$shim_dir" && printf '#!/bin/sh\n%s\n' "$2" > "$shim_dir/$1" && chmod +x "$shim_dir/$1"; } || return 125
  (PATH="$shim_dir:$PATH" && cd "$size_fixture" && bash scripts/lint-scoped.sh); rc=$?
  rm -f "$shim_dir/$1"
  return "$rc"
}

# names_none OUTPUT FORBIDDEN — true when OUTPUT contains no line of FORBIDDEN (one string per line).
names_none() {
  local r
  while IFS= read -r r; do
    printf '%s\n' "$1" | grep -qF -- "$r" && return 1
  done <<EOF
$2
EOF
  return 0
}

# expect_reject_without NAME REQUIRED FORBIDDEN CMD...: expect_reject that also fails on any FORBIDDEN line.
expect_reject_without() {
  name="$1"; reason="$2"; forbidden="$3"; shift 3
  out=$("$@" 2>&1); rc=$?
  if [ "$rc" -ne 0 ] && [ "$rc" -ne 126 ] && [ "$rc" -ne 127 ] && names_all "$out" "$reason" && names_none "$out" "$forbidden"; then
    echo "PASS  $name — guard rejected the violation for the named reason only (exit $rc)"; pass=$((pass + 1))
  else
    echo "FAIL  $name — exited $rc; required a rejection naming \"$reason\" and none of \"$forbidden\":"
    printf '%s\n' "$out" | sed 's/^/        /'; fail=$((fail + 1))
  fi
}

sized_svelte "$chat_path" 4688
for style in double single plain formatted; do
  override_variant "$style" || exit 1
  expect_accept "bounded Chat ceiling ($style YAML, 4688 lines)" scoped_size_gate
done
sized_svelte "$chat_path" 4689
expect_reject "bounded Chat ceiling (4689 lines)" "4689 lines, expected <= 4688" scoped_size_gate
sized_svelte "$chat_path" 4688
other_path="src/lib/components/chat/Chat.svelte.extra.svelte"
sized_svelte "$other_path" 801
expect_reject "bounded ceiling exact-path isolation" "801 lines, expected <= 800" scoped_size_gate
rm -f "$size_fixture/$other_path"

{
  printf '<script lang="ts">\nexport function choose(value: number) {\n'
  for ((i = 0; i < 16; i++)); do printf '  if (value === %s) return %s;\n' "$i" "$i"; done
  printf '  return -1;\n}\n</script>\n'
  for ((i = 21; i < 4688; i++)); do printf '\n'; done
} > "$size_fixture/$chat_path"
complexity_output="$(cd "$size_fixture" && npx --no-install eslint --no-eslintrc -c .eslintrc.cjs -f unix "$chat_path" 2>&1)"
complexity_status=$?
if [ "$complexity_status" -eq 1 ] && printf '%s\n' "$complexity_output" | grep -qF '[Error/complexity]'; then
  expect_reject "bounded Chat ceiling retains complexity gate" "eslint violations rose 0 -> 1" scoped_size_gate
else
  echo "FAIL  bounded Chat complexity fixture — expected a real complexity violation, not another lint failure"
  printf '%s\n' "$complexity_output"
  fail=$((fail + 1))
fi
sized_svelte "$chat_path" 3

# A crashed eslint is its own verdict (#1218). Each case changes only its own file and list, then restores both.
# expect_config_error NAME REASON CMD...: exit status exactly 2 (expect_reject accepts any non-zero).
expect_config_error() {
  name="$1"; reason="$2"; shift 2
  out=$("$@" 2>&1); rc=$?
  if [ "$rc" -eq 2 ] && names_all "$out" "$reason"; then
    echo "PASS  $name — guard refused the configuration (exit 2)"; pass=$((pass + 1))
  else
    echo "FAIL  $name — exited $rc; required exit 2 and \"$reason\":"
    printf '%s\n' "$out" | sed 's/^/        /'; fail=$((fail + 1))
  fi
}
crash_probe="$(cd "$size_fixture" && npx --no-install eslint --no-eslintrc -c .eslintrc.cjs -f unix "$crash_both" 2>&1)"
if printf '%s\n' "$crash_probe" | grep -qF 'Oops! Something went wrong'; then
  crash_added="src/lib/components/chat/CrashAdded.svelte"
  crash_svelte "$crash_both" 4
  expect_reject "eslint crash on both sides, no entry" "eslint crashed on $crash_both — add a documented eslint_crash_exemptions entry
eslint crashed on the baseline of $crash_both — add a documented eslint_crash_exemptions entry" scoped_size_gate
  crash_exemption_variant "[$(crash_entry "$crash_both")]" || exit 1
  expect_accept_with "eslint crash with an entry" "$crash_both  eslint check waived" scoped_size_gate
  crash_svelte "$crash_both"
  sized_svelte "$lints_clean" 4
  crash_exemption_variant "[$(crash_entry "$lints_clean")]" || exit 1
  expect_reject "stale eslint crash exemption" "stale eslint crash exemption for $lints_clean" scoped_size_gate
  sized_svelte "$lints_clean" 3
  crash_exemption_variant '[]' || exit 1
  crash_svelte "$crash_added"
  expect_reject "fork-added eslint crash" "eslint crashed on $crash_added — add a documented" scoped_size_gate
  for malformed in "{\"path\":\"$crash_added\",\"exit_condition\":\"Remove.\"}" "{\"path\":\"$crash_added\",\"reason\":\"Crash.\"}" \
    "$(crash_entry "$crash_added"),$(crash_entry "$crash_added")"; do
    crash_exemption_variant "[$malformed]" || exit 1
    expect_config_error "malformed eslint crash exemption [$malformed]" "lint-scoped:
eslint_crash_exemptions" scoped_size_gate
  done
  crash_svelte "$crash_added" 801
  crash_exemption_variant "[$(crash_entry "$crash_added")]" || exit 1
  expect_reject "exempted eslint crash keeps the line limit" "$crash_added  eslint check waived
$crash_added  801 lines, expected <= 800" scoped_size_gate
  rm -f "$size_fixture/$crash_added"
  crash_exemption_variant '[]' || exit 1
  sized_svelte "$crash_base" 3
  expect_reject "baseline-only eslint crash" "eslint crashed on the baseline of $crash_base" scoped_size_gate
  crash_svelte "$crash_base"
  crash_exemption_variant "[$(crash_entry src/lib/components/chat/Missing.svelte)]" || exit 1
  expect_reject "dangling eslint crash exemption" "eslint crash exemption for src/lib/components/chat/Missing.svelte matches no scoped eslint file" scoped_size_gate
  # (m) The current version really crashes while eslint fails on the baseline copy (under $tmp/cmp/):
  # a failed side is never waived, so the crash on the other side yields no waived note.
  real_npx="$(command -v npx)"
  crash_svelte "$crash_base" 4
  crash_exemption_variant "[$(crash_entry "$crash_base")]" || exit 1
  expect_reject_without "eslint fails on the baseline of a crash-exempt file" \
    "eslint did not run to completion on the baseline of $crash_base (exit 1)" "eslint check waived
stale eslint crash exemption
eslint did not run to completion on $crash_base (exit" \
    shim_gate npx "case \"\$*\" in */cmp/*) exit 1 ;; esac
exec \"$real_npx\" \"\$@\""
  crash_svelte "$crash_base"
  crash_exemption_variant '[]' || exit 1
else
  echo "FAIL  eslint crash fixture — the \$: sample no longer crashes eslint; replace it before trusting the crash cases"
  printf '%s\n' "$crash_probe"
  fail=$((fail + 1))
fi

# A linter that did not run to completion is a failure, never a count of 0 and never waived (#1227).
# (i) npx cannot start eslint, on a crash-exempt modified file: not stale, not waived, not dangling.
crash_svelte "$crash_both" 4
crash_exemption_variant "[$(crash_entry "$crash_both")]" || exit 1
expect_reject_without "eslint fails without the crash banner on a crash-exempt file" \
  "eslint did not run to completion on $crash_both (exit 1)
eslint did not run to completion on the baseline of $crash_both (exit 1)" "all conform
stale eslint crash exemption
eslint check waived
matches no scoped eslint file" \
  shim_gate npx "printf 'npm error could not determine executable to run\n' >&2; exit 1"
crash_svelte "$crash_both"
crash_exemption_variant '[]' || exit 1
sized_svelte "$lints_clean" 4
# (j) exit 1 with no path:line:col: line, (l) exit 2 without the Oops banner.
expect_reject "eslint exit 1 with unparseable output" "eslint did not run to completion on $lints_clean (exit 1)" \
  shim_gate npx "printf 'eslint: unexpected output\n'; exit 1"
expect_reject_without "eslint exit 2 without the crash banner" "eslint did not run to completion on $lints_clean (exit 2)" \
  "eslint crashed on" shim_gate npx "printf 'TypeError: x\n'; exit 2"
sized_svelte "$lints_clean" 3
# (n) The same failure on an untracked, fork-added file: no baseline side to blame, still never a pass.
tool_added="src/lib/components/chat/ToolAdded.svelte"
sized_svelte "$tool_added" 3
expect_reject_without "eslint fails on a fork-added file" "eslint did not run to completion on $tool_added (exit 1)" \
  "all conform
baseline of $tool_added" \
  shim_gate npx "printf 'npm error could not determine executable to run\n' >&2; exit 1"
rm -f "$size_fixture/$tool_added"
# (k) A uv shim stands in for ruff: real ruff is absent here (no uv project; not on PATH on CI).
printf 'value = 2\n' > "$size_fixture/$ruff_py"
expect_accept_with "ruff exit 0 without findings" "1 scoped file(s) checked, all conform" shim_gate uv "exit 0"
expect_reject "ruff findings keep the ratchet" "ruff violations rose 0 -> 1" shim_gate uv 'for a; do f="$a"; done
case "$f" in */cmp/*) exit 0 ;; esac
printf "%s:1:1: F401 x\n" "$f"; exit 1'
expect_reject "ruff exit 1 without a finding line" "ruff did not run to completion on $ruff_py (exit 1)" shim_gate uv "exit 1"
expect_reject_without "ruff exit 2" "ruff did not run to completion on $ruff_py (exit 2)" "all conform" \
  shim_gate uv "printf 'error: ruff failed\n' >&2; exit 2"
printf 'value = 1\n' > "$size_fixture/$ruff_py"

# 10. dev-bg touches only listeners this checkout owns (#667). Runs inside $wt on free
# high ports chosen at run time, never 8080/5173 or the real pidfiles. Every stand-in
# leads its own process group (os.setsid), and only stand-ins are signalled here.
standin="$tmp/listener-standin.py"
cat > "$standin" <<'PY'
import http.server
import os
import sys

cwd, portfile = sys.argv[1], sys.argv[2]
os.setsid()
os.chdir(cwd)
if len(sys.argv) > 3 and os.fork():
    os.wait()
    sys.exit(0)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=cwd, **kwargs)

    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
with open(portfile + ".tmp", "w") as f:
    f.write(f"{server.server_address[1]} {os.getpid()}\n")
os.rename(portfile + ".tmp", portfile)
server.serve_forever()
PY
standins=""
standin_seq=0

start_standin() { # start_standin CWD [fork] -> standin_pid (group leader), standin_port, standin_server
  local f i
  standin_seq=$((standin_seq + 1)); f="$tmp/standin.$standin_seq"
  mkdir -p "$1" && : > "$1/health"
  python3 "$standin" "$1" "$f" ${2:+fork} &
  standin_pid=$!; standins="$standins $standin_pid"
  for i in $(seq 1 100); do [ -s "$f" ] && break; sleep 0.1; done
  read -r standin_port standin_server < "$f" || { echo "FATAL: stand-in listener in $1 did not start" >&2; exit 1; }
}

stop_standins() {
  local p
  # kill fails for a group dev-bg already stopped (cases c, d) or a stand-in killed before its
  # setsid; wait returns the signal status.
  for p in $standins; do kill -- "-$p" 2>/dev/null || kill "$p" 2>/dev/null || true; wait "$p" 2>/dev/null || true; done
  standins=""
}

running() { local s; s="$(ps -o stat= -p "$1" 2>/dev/null | tr -d ' ')"; [ -n "$s" ] && [ "${s#Z}" = "$s" ]; }
free_port() { python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'; }
idle_port() { local p; p="$(free_port)"; while [ "$p" = "$1" ]; do p="$(free_port)"; done; printf '%s' "$p"; }
names() { printf '%s\n' "$out" | grep -F -- "$1" | grep -F -- "$2" | grep -qF listener-standin.py; }
has() { printf '%s\n' "$out" | grep -qF -- "$1"; }

devbg() { # devbg BACKEND_PORT FRONTEND_PORT ARGS... -> out, rc, took (seconds)
  local backend="$1" frontend="$2" t0=$SECONDS; shift 2
  out="$( (unset DATA_DIR FRONTEND_BUILD_DIR STATIC_DIR; PATH="${devbg_path:-$PATH}" BACKEND_PORT="$backend" FRONTEND_PORT="$frontend" bash scripts/dev-bg.sh "$@") 2>&1)"; rc=$?
  took=$((SECONDS - t0))
}

verdict() { # verdict NAME FAILURES (empty = pass)
  if [ -z "$2" ]; then echo "PASS  $1 (${took}s)"; pass=$((pass + 1)); return; fi
  echo "FAIL  $1 —$2 (exit $rc, ${took}s):"; printf '%s\n' "$out" | sed 's/^/        /'; fail=$((fail + 1))
}

# On Darwin dev-bg reads a port's listeners from netstat's socket table, elsewhere from lsof (#1139).
case "$OSTYPE" in darwin*) darwin=1 ;; *) darwin="" ;; esac
darwin_only() { [ -n "$darwin" ] && return 0; skip "$1" "Darwin only: netstat lists a port's listeners on macOS"; return 1; }
# Darwin fakes: an lsof that logs every call without -p to $portwide, then runs the real one; a
# netstat printing the macOS title, its header plus one column (so a fixed offset misses), and the rows $netstat_table names.
darwin_fakes() {
  marker_lsof="$tmp/marker-lsof-bin"; fake_netstat="$tmp/fake-netstat-bin"; portwide="$tmp/portwide-lsof"
  mkdir -p "$marker_lsof" "$fake_netstat"
  cat > "$marker_lsof/lsof" <<SH
#!/bin/sh
for a in "\$@"; do [ "\$a" = "-p" ] && exec "$(command -v lsof)" "\$@"; done
echo "lsof \$*" >> "$portwide"
exec "$(command -v lsof)" "\$@"
SH
  cat > "$fake_netstat/netstat" <<'SH'
#!/bin/sh
row() { printf '%-10s 0      0  %-22s *.*                    %-22s 0            0  131072  131072 %20s  00100 00000106 00000000037abacc 00000000 00000800      1      0 000000 0\n' "$1" "$2" "${4:-LISTEN}" "$3"; } # row PROTO LOCAL NAME:PID [STATE]
echo "Active Internet connections (including servers)"
[ "${netstat_table:-}" = nopid ] && { echo "Proto Recv-Q Send-Q  Local Address          Foreign Address        (state)"; exit 0; }
echo "Proto Recv-Q Send-Q  Local Address                                 Foreign Address                               (state)          rxbytes      txbytes  rhiwat  shiwat          process:pid    state  options           gencnt    flags   flags1 usecnt rtncnt fltrs added"
case "${netstat_table:-}" in
  canned) row tcp6 "::1.$table_port" "Code Helper (P:u:$table_pid"; row tcp6 "fe80::1%lo0.$table_port" "Code Helper (P:u:$table_pid"
    row tcp46 "*.$table_port" "node:$table_pid46"; row tcp4 "127.0.0.1.1$table_port" "decoy:$decoy_pid"; row tcp4 "127.0.0.1.${table_port}0" "decoy:$decoy_pid"
    row tcp4 "127.0.0.1.$table_port" "decoy:$decoy_pid" TIME_WAIT ;;
  garbled) row tcp4 "127.0.0.1.$garble_port" "garbled" ;;
  failing) exit 1 ;;
  dying) p="$("${0%/*}/../dying-row")"; [ -z "$p" ] || row tcp4 "127.0.0.1.$dying_port" "Python:$p" ;;
esac
exit 0
SH
  chmod +x "$marker_lsof/lsof" "$fake_netstat/netstat"
}
[ -z "$darwin" ] || darwin_fakes

foreign_dir="$wt-foreign" # shares the string prefix of $wt; not in any repository
git init -q "$wt/.run/nested" || exit 1

foreign_stop_case() { # foreign_stop_case NAME CWD
  local pid port scan t0 why=""
  start_standin "$2"; pid=$standin_pid; port=$standin_port
  # One port-wide scan (netstat's table on Darwin) is the unit of stop's cost; the 10 s sweep wait is what must vanish.
  t0=$SECONDS; if [ -n "$darwin" ]; then netstat -anv -p tcp; else lsof -tiTCP:"$port" -sTCP:LISTEN; fi >/dev/null 2>&1
  scan=$((SECONDS - t0))
  devbg "$(idle_port "$port")" "$port" stop
  running "$pid" || why="$why listener killed;"
  [ "$rc" -eq 0 ] || why="$why exit not 0;"
  names "$port" "$pid" || why="$why no line naming port $port, pid $pid and command;"
  [ "$took" -le $((3 * scan + 5)) ] || why="$why took ${took}s, bound $((3 * scan + 5))s (scan ${scan}s);"
  verdict "$1" "$why"
  stop_standins
}
foreign_stop_case "dev-bg stop leaves a foreign listener (10a)" "$foreign_dir"
foreign_stop_case "dev-bg stop leaves a nested-repository listener (10a2)" "$wt/.run/nested"

start_standin "$foreign_dir"; pid=$standin_pid; port=$standin_port
rm -rf .run/backend.pid .run/frontend.pid .run/frontend-build
devbg "$port" "$(idle_port "$port")" start
created=""
for f in .run/backend.pid .run/frontend.pid .run/frontend-build .run/backend-static; do [ -e "$f" ] && created="$created $f"; done
# A dev-bg that ignores the foreign holder starts real servers in $wt; stop those fresh groups now.
for n in backend frontend; do [ -f ".run/$n.pid" ] && { kill -- "-$(cat ".run/$n.pid")" 2>/dev/null || true; rm -f ".run/$n.pid"; }; done
why=""
[ "$rc" -eq 1 ] || why="$why exit not 1;"
names "$port" "$pid" || why="$why no line naming port $port, pid $pid and command;"
[ -z "$created" ] || why="$why created$created;"
verdict "dev-bg start refuses a foreign listener before staging (10b)" "$why"
rm -rf .run/frontend-build
stop_standins

start_standin "$wt/.run/owned"; pid=$standin_pid; port=$standin_port
devbg "$port" "$(idle_port "$port")" stop
why=""
[ "$rc" -eq 0 ] || why="$why exit not 0;"
running "$pid" && why="$why owned orphan survived;"
curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$port/" && why="$why port $port still answers;"
verdict "dev-bg stop sweeps an owned orphan (10c)" "$why"
stop_standins

start_standin "$wt/.run/owned" fork; parent=$standin_pid; child=$standin_server; port=$standin_port
echo "$parent" > .run/frontend.pid
devbg "$(idle_port "$port")" "$port" stop
why=""
[ "$rc" -eq 0 ] || why="$why exit not 0;"
running "$parent" && why="$why group leader $parent survived;"
running "$child" && why="$why port-holding child $child survived;"
[ -f .run/frontend.pid ] && why="$why pidfile kept;"
verdict "dev-bg stop stops an owned process group (10d)" "$why"
stop_standins

start_standin "$foreign_dir"; port=$standin_port
devbg "$port" "$(idle_port "$port")" status
why=""
[ "$rc" -eq 1 ] || why="$why exit not 1;"
has "health: foreign listener on $port" || why="$why no 'health: foreign listener on $port';"
verdict "dev-bg status refuses a foreign backend answering /health (10e)" "$why"
stop_standins
start_standin "$foreign_dir"; port=$standin_port
devbg "$(idle_port "$port")" "$port" status
why=""
has "health: foreign listener on $port" || why="$why no 'health: foreign listener on $port';"
verdict "dev-bg status names a foreign frontend listener (10e)" "$why"
stop_standins

start_standin "$foreign_dir"; pid=$standin_pid; port=$standin_port
echo "$pid" > .run/backend.pid
devbg "$(idle_port "$port")" "$(idle_port "$port")" stop
why=""
[ "$rc" -eq 0 ] || why="$why exit not 0;"
running "$pid" || why="$why stale pid $pid signalled;"
[ -f .run/backend.pid ] && why="$why pidfile kept;"
has "stale" || why="$why not reported as stale;"
verdict "dev-bg stop removes a stale pidfile without signalling (10f)" "$why"
rm -f .run/backend.pid
stop_standins

no_lsof="$tmp/no-lsof-bin"; mkdir -p "$no_lsof"
for t in git ps cat mkdir rm cp tr seq sleep tail curl; do ln -s "$(command -v "$t")" "$no_lsof/$t"; done
bash_abs="$(command -v bash)"
start_standin "$wt/.run/owned"; pid=$standin_pid; port=$standin_port
other="$(idle_port "$port")"
echo "$pid" > .run/backend.pid
t0=$SECONDS
out="$( (unset DATA_DIR FRONTEND_BUILD_DIR STATIC_DIR; PATH="$no_lsof" BACKEND_PORT="$port" FRONTEND_PORT="$other" "$bash_abs" scripts/dev-bg.sh stop) 2>&1)"; rc=$?
took=$((SECONDS - t0))
why=""
[ "$rc" -eq 2 ] || why="$why exit not 2;"
has "lsof" || why="$why lsof not named;"
running "$pid" || why="$why owned pid $pid signalled;"
[ -f .run/backend.pid ] || why="$why pidfile removed;"
verdict "dev-bg stop without lsof fails loud and signals nothing (10g)" "$why"
if darwin_only "dev-bg stop without netstat fails loud and signals nothing (10g)"; then
  no_netstat="$tmp/no-netstat-bin"; mkdir -p "$no_netstat"
  for t in git ps cat mkdir rm cp tr seq sleep tail curl lsof awk; do ln -s "$(command -v "$t")" "$no_netstat/$t"; done
  t0=$SECONDS; out="$( (unset DATA_DIR FRONTEND_BUILD_DIR STATIC_DIR; PATH="$no_netstat" BACKEND_PORT="$port" FRONTEND_PORT="$other" "$bash_abs" scripts/dev-bg.sh stop) 2>&1)"; rc=$?
  took=$((SECONDS - t0)); why=""
  [ "$rc" -eq 2 ] || why="$why exit not 2;"
  has "requires netstat" || why="$why netstat not named;"
  running "$pid" || why="$why owned pid $pid signalled;"
  [ -f .run/backend.pid ] || why="$why pidfile removed;"
  verdict "dev-bg stop without netstat fails loud and signals nothing (10g)" "$why"
fi
rm -rf .run/backend.pid .run/frontend-build
t0=$SECONDS
out="$( (unset DATA_DIR FRONTEND_BUILD_DIR STATIC_DIR; PATH="$no_lsof" "$bash_abs" scripts/dev-bg.sh stage) 2>&1)"; rc=$?
took=$((SECONDS - t0))
why=""
[ "$rc" -eq 0 ] || why="$why exit not 0;"
[ -d .run/frontend-build/static ] || why="$why nothing staged;"
verdict "dev-bg stage without lsof still stages (10g)" "$why"
rm -rf .run/frontend-build
stop_standins

start_standin "$wt/.run/owned" fork; parent=$standin_pid; child=$standin_server
echo "$child" > .run/frontend.pid # owned, but its group's leader is $parent
devbg "$(idle_port 0)" "$(idle_port 0)" stop
why=""
[ "$rc" -eq 0 ] || why="$why exit not 0;"
running "$child" || why="$why non-leader $child signalled;"
running "$parent" || why="$why its group leader $parent signalled;"
[ -f .run/frontend.pid ] && why="$why pidfile kept;"
has "frontend: stale pidfile" || why="$why not reported as stale;"
verdict "dev-bg stop never signals the group of a non-leader pid (10j)" "$why"
rm -f .run/frontend.pid
stop_standins

# dying-row: the scan of a listener that is exiting (#1143). It prints $dying_pid while that
# process runs (running()'s ps test, since a killed stand-in stays a zombie until reaped), once
# more on the first scan after it has gone (marker post-exit), then nothing (marker drained).
# With $dying_stuck set it keeps printing $dying_pid after the process has gone and never drains.
cat > "$tmp/dying-row" <<'SH'
#!/bin/sh
s="$(ps -o stat= -p "$dying_pid" 2>/dev/null | tr -d ' ')"
if [ -n "$s" ] && [ "${s#Z}" = "$s" ]; then :
elif [ -n "${dying_stuck:-}" ]; then :
elif [ ! -e "$dying_state/post-exit" ]; then : > "$dying_state/post-exit"
else : > "$dying_state/drained"; exit 0; fi
echo "$dying_pid"
SH
chmod +x "$tmp/dying-row"
# Fake lsof: per-pid queries (-p) reach the real one; port-wide scans print nothing, as for
# a listener lsof cannot attribute (another user, root), except a non-pid line for the port
# in $garble_port and dying-row's answer for the port in $dying_port.
fake_lsof="$tmp/fake-lsof-bin"; mkdir -p "$fake_lsof"
cat > "$fake_lsof/lsof" <<SH
#!/bin/sh
for a in "\$@"; do [ "\$a" = "-p" ] && exec "$(command -v lsof)" "\$@"; done
case " \$* " in *"TCP:\${garble_port:-none} "*) echo "lsof: unreadable kernel table" ;; esac
case " \$* " in *"TCP:\${dying_port:-none} "*) exec "$tmp/dying-row" ;; esac
exit 0
SH
chmod +x "$fake_lsof/lsof"
# On Darwin the scan is netstat's table: 10i gets the header only, 10k a garbled row for $garble_port.
if [ -n "$darwin" ]; then scan_tool=netstat; devbg_path="$fake_netstat:$PATH"; else scan_tool=lsof; devbg_path="$fake_lsof:$PATH"; fi

start_standin "$foreign_dir"; port=$standin_port
devbg "$port" "$(idle_port "$port")" status
why=""
[ "$rc" -eq 1 ] || why="$why exit not 1;"
has "health: listener on $port is not this checkout's" || why="$why no 'health: listener on $port is not this checkout's';"
has "health: OK" && why="$why reported health: OK;"
verdict "dev-bg status refuses an unattributable listener answering /health (10i)" "$why"
stop_standins

rm -f .run/backend.pid .run/frontend.pid
frontend="$(idle_port 0)"
export garble_port="$frontend" netstat_table=garbled
devbg "$(idle_port "$frontend")" "$frontend" stop
unset garble_port netstat_table
why=""
[ "$rc" -eq 2 ] || why="$why exit not 2;"
has "$scan_tool failed on port $frontend" || why="$why frontend $scan_tool failure not named;"
verdict "dev-bg stop exits with the frontend's $scan_tool failure (10k)" "$why"

netstat_fail_case() { # netstat_fail_case NAME TABLE CMD REQUIRED — a table that cannot be read is exit 2
  darwin_only "$1" || return 0
  local port; port="$(idle_port 0)"
  export netstat_table="$2"; devbg "$(idle_port "$port")" "$port" "$3"; unset netstat_table
  why=""; [ "$rc" -eq 2 ] || why="$why exit not 2;"
  has "netstat failed on port" && has "$4" || why="$why no 'netstat failed on port' with '$4';"
  has "health: OK" && why="$why reported health: OK;"
  verdict "$1" "$why"
}
netstat_fail_case "dev-bg stop exits 2 when netstat exits 1 (10k)" failing stop ": exit 1"
netstat_fail_case "dev-bg stop exits 2 on a table without process:pid (10k)" nopid stop "no process:pid column"
netstat_fail_case "dev-bg status exits 2 on a table without process:pid (10k)" nopid status "no process:pid column"

if darwin_only "dev-bg stop and status make no port-wide lsof call (10l)"; then
  devbg_path="$marker_lsof:$PATH"; rm -f "$portwide"
  start_standin "$foreign_dir"; pid=$standin_pid; port=$standin_port
  devbg "$(idle_port "$port")" "$port" stop; why=""
  running "$pid" || why="$why listener killed;"
  [ "$rc" -eq 0 ] || why="$why stop exit not 0;"
  names "$port" "$pid" || why="$why stop named no port $port, pid $pid and command;"
  devbg "$port" "$(idle_port "$port")" status
  [ "$rc" -eq 1 ] || why="$why status exit not 1;"
  has "health: foreign listener on $port" || why="$why no 'health: foreign listener on $port';"
  [ -s "$portwide" ] && why="$why port-wide: $(tr '\n' ';' < "$portwide")"
  verdict "dev-bg stop and status make no port-wide lsof call (10l)" "$why"
  stop_standins
fi

# The table names the stand-in on an idle port, so only a scan that reads it finds the stand-in there.
if darwin_only "dev-bg reads a macOS table: one pid on two tcp6 rows (zone; spaces and colons in its name), one on tcp46; no suffix, prefix or non-LISTEN decoy (10m)"; then
  start_standin "$foreign_dir"; decoy=$standin_pid
  start_standin "$foreign_dir"; pid46=$standin_pid
  start_standin "$foreign_dir"; pid=$standin_pid; port="$(idle_port "$standin_port")"
  export netstat_table=canned table_port="$port" table_pid="$pid" table_pid46="$pid46" decoy_pid="$decoy"
  devbg_path="$fake_netstat:$PATH"; devbg "$(idle_port "$port")" "$port" stop
  unset netstat_table table_port table_pid table_pid46 decoy_pid; why=""
  [ "$rc" -eq 0 ] || why="$why exit not 0;"
  running "$pid" && running "$pid46" || why="$why listener killed;"
  for p in "$pid" "$pid46"; do [ "$(printf '%s\n' "$out" | grep -cF "foreign listener on port $port, pid $p ")" -eq 1 ] || why="$why pid $p not named exactly once;"; done
  has "pid $decoy " && why="$why decoy pid $decoy named;"
  verdict "dev-bg reads a macOS table: one pid on two tcp6 rows (zone; spaces and colons in its name), one on tcp46; no suffix, prefix or non-LISTEN decoy (10m)" "$why"
  stop_standins
fi

# The backend pidfile names an owned leader that only the fake scan lists, on an idle port: while it
# runs, and once more after it has gone, as a socket table or an exiting process shows it (#1143).
start_standin "$wt/.run/owned"; pid=$standin_pid; port="$(idle_port "$standin_port")"
rm -rf "$tmp/dying" .run/frontend.pid; mkdir -p "$tmp/dying"; echo "$pid" > .run/backend.pid
export netstat_table=dying dying_pid="$pid" dying_port="$port" dying_state="$tmp/dying"
if [ -n "$darwin" ]; then devbg_path="$fake_netstat:$PATH"; else devbg_path="$fake_lsof:$PATH"; fi
devbg "$port" "$(idle_port "$port")" stop
unset netstat_table dying_pid dying_port dying_state; why=""
[ "$rc" -eq 0 ] || why="$why exit not 0;"
has "foreign listener" && why="$why named a foreign listener;"
has "backend stopped" || why="$why no 'backend stopped';"
running "$pid" && why="$why stand-in $pid survived;"
[ -e "$tmp/dying/post-exit" ] || why="$why no scan after the stand-in had gone;"
[ -e "$tmp/dying/drained" ] || why="$why returned before the post-exit row drained;"
verdict "dev-bg stop waits for its own dying listener and names nothing foreign (10n)" "$why"
rm -f .run/backend.pid
stop_standins

# No pidfile: the sweep's first round signals the owned orphan, and only the pids the sweep
# remembers keep the row it leaves after exiting from being named foreign (#1143).
start_standin "$wt/.run/owned"; pid=$standin_pid; port="$(idle_port "$standin_port")"
rm -rf "$tmp/dying" .run/backend.pid .run/frontend.pid; mkdir -p "$tmp/dying"
export netstat_table=dying dying_pid="$pid" dying_port="$port" dying_state="$tmp/dying"
devbg "$port" "$(idle_port "$port")" stop
unset netstat_table dying_pid dying_port dying_state; why=""
[ "$rc" -eq 0 ] || why="$why exit not 0;"
has "foreign listener" && why="$why named a foreign listener;"
has "backend stopped" || why="$why no 'backend stopped';"
running "$pid" && why="$why stand-in $pid survived;"
[ -e "$tmp/dying/post-exit" ] || why="$why no scan after the stand-in had gone;"
[ -e "$tmp/dying/drained" ] || why="$why returned before the post-exit row drained;"
verdict "dev-bg stop waits for a dying orphan it signalled without a pidfile (10o)" "$why"
stop_standins

# A dying row that never goes: the sweep gives up after its 21 rounds and names the pid (#1143).
start_standin "$wt/.run/owned"; pid=$standin_pid; port="$(idle_port "$standin_port")"
rm -rf "$tmp/dying" .run/frontend.pid; mkdir -p "$tmp/dying"; echo "$pid" > .run/backend.pid
export netstat_table=dying dying_pid="$pid" dying_port="$port" dying_state="$tmp/dying" dying_stuck=1
devbg "$port" "$(idle_port "$port")" stop
unset netstat_table dying_pid dying_port dying_state dying_stuck; why=""
[ "$rc" -eq 1 ] || why="$why exit not 1;"
printf '%s\n' "$out" | grep -qxF "backend: port $port still held by pid(s) $pid" || why="$why no 'backend: port $port still held by pid(s) $pid';"
has "foreign listener" && why="$why named a foreign listener;"
running "$pid" && why="$why stand-in $pid survived;"
verdict "dev-bg stop fails loud on a dying listener that never goes (10p)" "$why"
rm -f .run/backend.pid
stop_standins

# The backend scan fails before the kill: the owned group still goes, and so does its pidfile.
# Nothing waits for the group after the kill, so poll for it (#1143). stop returns before the
# sweep, so the failure is named once; a sweep that ran would scan the port again and name it twice.
start_standin "$wt/.run/owned" fork; parent=$standin_pid; child=$standin_server; port="$(idle_port "$standin_port")"
rm -f .run/frontend.pid; echo "$parent" > .run/backend.pid
export garble_port="$port" netstat_table=garbled
devbg "$port" "$(idle_port "$port")" stop
unset garble_port netstat_table; why=""
for i in $(seq 1 50); do running "$parent" || running "$child" || break; sleep 0.1; done
[ "$rc" -eq 2 ] || why="$why exit not 2;"
[ "$(printf '%s\n' "$out" | grep -cF "$scan_tool failed on port $port")" -eq 1 ] || why="$why backend $scan_tool failure not named exactly once;"
running "$parent" && why="$why group leader $parent survived;"
running "$child" && why="$why port-holding child $child survived;"
[ -f .run/backend.pid ] && why="$why pidfile kept;"
verdict "dev-bg stop still stops the group and removes its pidfile when the scan fails (10q)" "$why"
rm -f .run/backend.pid
stop_standins
unset devbg_path

# 11. Backend imports leave the tracked static tree and backend/data alone (#695). The probe
# runs the main checkout's interpreter against $wt's backend and exits before importing
# open_webui.config unless open_webui resolves inside $wt: the main checkout's editable install
# points at its own backend, whose tracked tree a wrong resolution would wipe.
if [ -e "$repo_root/backend/conftest.py" ]; then cp "$repo_root/backend/conftest.py" "$wt/backend/conftest.py"; else rm -f "$wt/backend/conftest.py"; fi
cat > "$wt/backend/test_static_probe.py" <<'PY'
import importlib.util
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
(HERE / 'static-probe.collected').touch()


def test_backend_import_keeps_tracked_static():
    origin = Path(importlib.util.find_spec('open_webui').origin).resolve()
    if not origin.is_relative_to(HERE):
        print(f'static probe: open_webui resolves to {origin}, outside {HERE}', file=sys.stderr, flush=True)
        os._exit(3)
    import open_webui.config  # noqa: F401


if __name__ == '__main__':
    test_backend_import_keeps_tracked_static()
PY
wt_top="$(git -C "$wt" rev-parse --show-toplevel)" # physical, as dev-env.sh and the conftest see it
tracked_static="$wt_top/backend/open_webui/static"
static_state() { local f; for f in "$tracked_static"/*; do [ -f "$f" ] && cksum "$f"; done; }
reset_static() { # tracked static at HEAD plus one uncommitted edit, as a branding change leaves it
  git -C "$wt" checkout --quiet -- backend/open_webui/static || exit 1
  printf 'guardrail branding edit\n' >> "$tracked_static/favicon.png"
  rm -rf "$wt_top/backend/data/webui.db" "$wt_top/backend/static-probe.collected" "$wt_top/.run/backend-static" "$wt_top/.run/x" "$tmp/x"
  static_before="$(static_state)"
}
isolated() { # isolated [VAR=VALUE...] CMD... — in $wt, no inherited harness path -> out, err, rc, took
  local t0=$SECONDS
  # env.py exits without WEBUI_SECRET_KEY before config.py reaches the static wipe under test.
  (cd "$wt_top" && unset DATA_DIR FRONTEND_BUILD_DIR STATIC_DIR DATABASE_URL && exec env WEBUI_SECRET_KEY=guardrail-probe "$@") > "$tmp/probe.out" 2> "$tmp/probe.err"; rc=$?
  took=$((SECONDS - t0)); err="$(cat "$tmp/probe.err")"; out="$(cat "$tmp/probe.out" "$tmp/probe.err")"
}
pytest_probe=(sh -c 'cd backend && exec "$0" -m pytest -q -p no:cacheprovider test_static_probe.py' "$repo_root/.venv/bin/python")
devenv_probe=(bash -c 'source scripts/dev-env.sh && stage_frontend_assets && echo "resolved STATIC_DIR=$STATIC_DIR" && cd backend && exec "$0" test_static_probe.py' "$repo_root/.venv/bin/python")

reset_static
isolated "${pytest_probe[@]}"
why=""
[ "$rc" -eq 0 ] || why="$why exit not 0;"
[ "$(static_state)" = "$static_before" ] || why="$why tracked static changed;"
[ -e "$wt_top/backend/data/webui.db" ] && why="$why backend/data/webui.db created;"
verdict "backend pytest keeps tracked static and backend/data (11a)" "$why"

reset_static
isolated FRONTEND_BUILD_DIR="$wt_top/.run/pytest/frontend-build" STATIC_DIR="$tmp/x" "${pytest_probe[@]}"
why=""
[ "$rc" -ne 0 ] || why="$why exit 0;"
printf '%s\n' "$err" | grep -qF STATIC_DIR || why="$why stderr does not name STATIC_DIR;"
[ -e "$wt_top/backend/static-probe.collected" ] && why="$why probe collected;"
[ "$(static_state)" = "$static_before" ] || why="$why tracked static changed;"
[ -e "$tmp/x" ] && why="$why $tmp/x written;"
verdict "backend pytest refuses an inherited STATIC_DIR outside .run (11b)" "$why"

reset_static
isolated "${devenv_probe[@]}"
why=""
[ "$rc" -eq 0 ] || why="$why exit not 0;"
has "resolved STATIC_DIR=$wt_top/.run/backend-static" || why="$why STATIC_DIR not derived as .run/backend-static;"
[ -d "$wt_top/.run/backend-static/fonts" ] || why="$why tracked subdirectories not seeded;"
cmp -s "$wt_top/.run/backend-static/favicon.png" "$wt_top/static/static/favicon.png" || why="$why favicon not refilled;"
[ "$(static_state)" = "$static_before" ] || why="$why tracked static changed;"
verdict "dev-env derives an owned STATIC_DIR (11c)" "$why"

reset_static
isolated STATIC_DIR="$wt_top/.run/x/static" "${devenv_probe[@]}"
why=""
[ "$rc" -eq 0 ] || why="$why exit not 0;"
has "resolved STATIC_DIR=$wt_top/.run/x/static" || why="$why caller STATIC_DIR not kept;"
[ "$(static_state)" = "$static_before" ] || why="$why tracked static changed;"
verdict "dev-env keeps a caller STATIC_DIR under .run (11d)" "$why"

mkdir -p "$wt_top/.run" && ln -sfn "$wt_top/backend/open_webui" "$wt_top/.run/link"
for refused in "outside .run:$tmp/x" "dot-dot:$wt_top/.run/../backend/open_webui/static" "symlinked parent:$wt_top/.run/link/static" \
  "double slash:$wt_top/.run//" "frontend static:$wt_top/.run/frontend-build/static" "data dir:$wt_top/.run/data"; do
  reset_static
  isolated STATIC_DIR="${refused#*:}" "${devenv_probe[@]}"
  why=""
  [ "$rc" -ne 0 ] || why="$why exit 0;"
  printf '%s\n' "$err" | grep -qF STATIC_DIR || why="$why stderr does not name STATIC_DIR;"
  has "resolved STATIC_DIR=" && why="$why staged anyway;"
  [ "$(static_state)" = "$static_before" ] || why="$why tracked static changed;"
  verdict "dev-env refuses a caller STATIC_DIR, ${refused%%:*} (11e)" "$why"
done
rm -f "$wt_top/.run/link"
owned_data="$wt_top/.run/data/workspace-ui-guardrail"
for refused in "owned data dir:$owned_data" "shared data dir above an owned one:$wt_top/.run/data"; do
  reset_static
  isolated DATA_DIR="$owned_data" STATIC_DIR="${refused#*:}" "${devenv_probe[@]}"
  why=""
  [ "$rc" -ne 0 ] || why="$why exit 0;"
  printf '%s\n' "$err" | grep -qF STATIC_DIR || why="$why stderr does not name STATIC_DIR;"
  has "resolved STATIC_DIR=" && why="$why staged anyway;"
  verdict "dev-env refuses a caller STATIC_DIR, ${refused%%:*} (11e)" "$why"
done
unset owned_data

# An inherited pair is validated, never restaged; half a pair would leave the inherited half wiped
# and unrefilled, so the conftest refuses it before collection.
for half in FRONTEND_BUILD_DIR="$wt_top/.run/frontend-build" STATIC_DIR="$wt_top/.run/backend-static"; do
  reset_static
  mkdir -p "$wt_top/.run/backend-static" && printf 'owner\n' > "$wt_top/.run/backend-static/marker"
  isolated "$half" "${pytest_probe[@]}"
  why=""
  [ "$rc" -ne 0 ] || why="$why exit 0;"
  printf '%s\n' "$err" | grep -qF FRONTEND_BUILD_DIR || why="$why stderr does not name FRONTEND_BUILD_DIR;"
  printf '%s\n' "$err" | grep -qF STATIC_DIR || why="$why stderr does not name STATIC_DIR;"
  [ -e "$wt_top/backend/static-probe.collected" ] && why="$why probe collected;"
  [ -e "$wt_top/.run/backend-static/marker" ] || why="$why owned STATIC_DIR wiped;"
  [ "$(static_state)" = "$static_before" ] || why="$why tracked static changed;"
  verdict "backend pytest refuses half an inherited pair, ${half%%=*} (11f)" "$why"
done

reset_static
rm -rf "$wt_top/.run/data"
# A file-free refill source: config.py's refill must not be what creates the inherited STATIC_DIR,
# and staging (rm -rf of FRONTEND_BUILD_DIR/static) would delete the marker directory.
rm -rf "$wt_top/.run/frontend-build/static" && mkdir -p "$wt_top/.run/frontend-build/static/owner-marker"
isolated FRONTEND_BUILD_DIR="$wt_top/.run/frontend-build" STATIC_DIR="$wt_top/.run/x/static" "${pytest_probe[@]}"
why=""
[ "$rc" -eq 0 ] || why="$why exit not 0;"
[ -d "$wt_top/.run/x/static" ] || why="$why inherited STATIC_DIR not created;"
[ -e "$wt_top/.run/x/static/fonts" ] && why="$why inherited STATIC_DIR restaged;"
[ -d "$wt_top/.run/data" ] || why="$why DATA_DIR not created;"
[ -d "$wt_top/.run/frontend-build/static/owner-marker" ] || why="$why inherited FRONTEND_BUILD_DIR restaged;"
[ "$(static_state)" = "$static_before" ] || why="$why tracked static changed;"
verdict "backend pytest keeps an inherited pair and creates missing directories (11g)" "$why"
rm -rf "$wt_top/.run/frontend-build/static/owner-marker"

# 12. Scoped knip step (#735): an in-scope dead export and an unreadable knip report each fail it.
# --only knip skips vulture, whose `uv run` would sync a fresh .venv in $wt. The node_modules
# link is ignored (.gitignore), so it never enters the change scope.
ln -s "$repo_root/node_modules" "$wt/node_modules"
knip_gate() { bash scripts/anti-drift.sh --only knip; }
expect_accept "knip gate (clean tree)" knip_gate
printf 'export const used = 1;\nexport function dead() {}\n' > src/lib/knip-probe.ts
printf "import { used } from './knip-probe';\n" > src/lib/knip-probe.test.ts
expect_reject "knip gate (in-scope dead export)" "src/lib/knip-probe.ts  unused export: dead" knip_gate
rm -f src/lib/knip-probe.ts src/lib/knip-probe.test.ts
# In an upstream file the fork modified (M), upstream's own dead exports are advisory, but a
# fork-added one blocks.
m_file=src/lib/stores/index.ts
printf 'export const knipProbeDead = 1;\n' >> "$m_file"
if bash scripts/change-scope.sh --status --ext ts | grep -qxF "$(printf 'M\t%s' "$m_file")"; then
  expect_reject "knip gate (fork-added export in a modified upstream file)" "$m_file  unused export: knipProbeDead" knip_gate
else
  echo "FAIL  knip gate fixture — $m_file is not an M file in the change scope"; fail=$((fail + 1))
fi
git checkout --quiet -- "$m_file"
# A stand-in npx prints $knip_standin_out for knip and exits 1, as knip does on any finding.
fake_npx="$tmp/fake-npx-bin"; mkdir -p "$fake_npx"
cat > "$fake_npx/npx" <<'SH'
#!/bin/sh
for a in "$@"; do [ "$a" = knip ] && { printf '%s' "$knip_standin_out"; exit 1; }; done
echo "fake npx: only knip is stubbed, got: $*" >&2; exit 99
SH
chmod +x "$fake_npx/npx"
for payload in "empty:" "non-JSON:knip crashed" "no issues list:{}"; do
  expect_reject "knip gate (stand-in knip prints ${payload%%:*})" "knip report unreadable" \
    env PATH="$fake_npx:$PATH" knip_standin_out="${payload#*:}" bash scripts/anti-drift.sh --only knip
done

# 13. Scoped vulture step (#773): findings on upstream lines of a modified (M) file are advisory;
# A-file findings, fork-touched M lines and every unreadable vulture outcome block. A stand-in uv
# replaces `uv run`, which would sync a fresh .venv in $wt.
fake_uv="$tmp/fake-uv-bin"; mkdir -p "$fake_uv"
cat > "$fake_uv/uv" <<'SH'
#!/bin/sh
case "$*" in
  "run --quiet vulture "*" --min-confidence 80")
    [ -n "${vulture_standin_out:-}" ] && printf '%s\n' "$vulture_standin_out"
    [ -n "${vulture_standin_err:-}" ] && printf '%s\n' "$vulture_standin_err" >&2
    exit "${vulture_standin_rc:?}" ;;
esac
echo "fake uv: only 'uv run --quiet vulture … --min-confidence 80' is stubbed, got: $*" >&2; exit 99
SH
chmod +x "$fake_uv/uv"
vulture_gate() { # vulture_gate STDOUT STDERR EXIT — the stand-in vulture prints these and exits so
  env PATH="$fake_uv:$PATH" vulture_standin_out="$1" vulture_standin_err="$2" vulture_standin_rc="$3" \
    bash scripts/anti-drift.sh --only vulture
}
vm=backend/open_webui/main.py; va=backend/conftest.py
vulture_fixture=""
py_scope="$(bash scripts/change-scope.sh --status --ext py)"
printf '%s\n' "$py_scope" | grep -qxF "$(printf 'M\t%s' "$vm")" || vulture_fixture="$vulture_fixture $vm is not an M file in the change scope;"
printf '%s\n' "$py_scope" | grep -qxF "$(printf 'A\t%s' "$va")" || vulture_fixture="$vulture_fixture $va is not an A file in the change scope;"
[ "$(sed -n 17p "$vm")" = "from fastapi import (" ] || vulture_fixture="$vulture_fixture $vm:17 is not 'from fastapi import (';"
[ "$(sed -n 18p "$vm")" = "    Depends," ] || vulture_fixture="$vulture_fixture $vm:18 is not '    Depends,';"
# Independent oracle for the fork line set: lines 17 and 18 must lie outside every +start[,count] hunk.
git diff --no-color --no-ext-diff -U0 "$(bash scripts/change-scope.sh --base)" -- "$vm" \
  | awk '/^@@ /{ split($3, h, ","); s = substr(h[1], 2) + 0; n = (2 in h) ? h[2] + 0 : 1
                  if ((17 >= s && 17 < s + n) || (18 >= s && 18 < s + n)) bad = 1 } END { exit bad }' \
  || vulture_fixture="$vulture_fixture $vm:17 or :18 is a fork line;"
if [ -n "$vulture_fixture" ]; then
  echo "FAIL  vulture gate fixture —$vulture_fixture"; fail=$((fail + 1))
else
  finding_a="$vm:17: unused import 'Depends' (90% confidence)"
  finding_af="$va:1: unused import 'os' (90% confidence)"
  expect_accept_with "vulture gate (g) exit 0, no output" "--- dead code (vulture" vulture_gate "" "" 0
  expect_accept_with "vulture gate (a) upstream import in an M file is advisory" "$finding_a  advisory (upstream)" \
    vulture_gate "$finding_a" "" 3
  expect_reject "vulture gate (b) vulture exits 2" "vulture failed (exit 2)" vulture_gate "" "usage error" 2
  expect_reject "vulture gate (c) unparsable finding line" "vulture output unreadable: garbage" vulture_gate "garbage" "" 3
  expect_reject "vulture gate (d) exit 3 without output" "vulture output unreadable" vulture_gate "" "" 3
  expect_reject "vulture gate (i) input error beside a finding" "vulture failed (input error)" \
    vulture_gate "$finding_a" "$vm:3: invalid syntax at \"x\"" 3
  expect_reject "vulture gate (i) line-less syntax error beside a finding" "vulture failed (input error)" \
    vulture_gate "$finding_a" "$vm:None: source code string cannot contain null bytes" 3
  expect_reject "vulture gate exit 0 with a finding line" "vulture output unreadable" vulture_gate "$finding_a" "" 0
  expect_reject "vulture gate (j) A finding blocks, M upstream finding advisory, one run" \
    "$(printf '%s\n%s\n%s' "anti-drift: vulture reports unused code in scoped Python files" "$finding_af" "$finding_a  advisory (upstream)")" \
    vulture_gate "$(printf '%s\n%s' "$finding_a" "$finding_af")" "" 3
  expect_accept_with "vulture gate (k) a Python warning on stderr does not block" "--- dead code (vulture" \
    vulture_gate "" "$vm:1: SyntaxWarning: invalid escape sequence '\d'" 0
  printf 'import json as fork_probe_json\n' >> "$vm"
  finding_e="$vm:$(wc -l < "$vm" | tr -d ' '): unused import 'fork_probe_json' (90% confidence)"
  expect_reject "vulture gate (e) fork-added import in an M file" "$finding_e" vulture_gate "$finding_e" "" 3
  git checkout --quiet -- "$vm"
  expect_reject "vulture gate (f) finding in an A file" "$finding_af" vulture_gate "$finding_af" "" 3
  awk '{ print } NR == 18 { print "    sep," }' "$vm" > "$tmp/main.py" && cat "$tmp/main.py" > "$vm"
  finding_h="$vm:17: unused import 'sep' (90% confidence)"
  expect_reject "vulture gate (h) fork-added name in an upstream multi-line import" "$finding_h" \
    vulture_gate "$finding_h" "" 3
  git checkout --quiet -- "$vm"
  expect_reject "vulture gate (unknown --only value)" "--only accepts 'knip' or 'vulture'" \
    bash scripts/anti-drift.sh --only jscpd
fi

# 14. Duplicate-code step (#1145): test files count. A pair of identical *.test.ts files added to
# the scope raises the clone count the gate's jscpd step reports by exactly one. The count, not
# the exit code, is asserted: the verdict is the aggregate over the whole scope, which one pair
# cannot flip. The probes sit inside $wt on relative paths, because jscpd honours .gitignore and
# its `var/` entry hides macOS's $TMPDIR. The vulture stand-in reports nothing.
jscpd_clones() { # prints N from the gate's "Found N exact clones" line; empty when the line is missing
  env PATH="$fake_uv:$PATH" vulture_standin_out="" vulture_standin_err="" vulture_standin_rc=0 \
    bash scripts/anti-drift.sh 2>&1 | sed -n 's/^Duplications detection: Found \([0-9][0-9]*\) exact clones .*/\1/p' | head -n 1
}
t0=$SECONDS; n0="$(jscpd_clones)"; took0=$((SECONDS - t0))
for p in a b; do
  cat > "src/lib/jscpd-probe-$p.test.ts" <<'TS'
const jscpdProbeLedger: Record<string, number> = { jscpdAlpha: 11, jscpdBeta: 23, jscpdGamma: 37 };
function jscpdProbeTotal(jscpdProbeInput: Record<string, number>): number {
	let jscpdProbeSum = 0;
	for (const jscpdProbeKey of Object.keys(jscpdProbeInput)) {
		jscpdProbeSum += jscpdProbeInput[jscpdProbeKey] * 3 + jscpdProbeKey.length;
	}
	return jscpdProbeSum;
}
jscpdProbeTotal(jscpdProbeLedger);
TS
done
t0=$SECONDS; n1="$(jscpd_clones)"; took1=$((SECONDS - t0))
rm -f src/lib/jscpd-probe-a.test.ts src/lib/jscpd-probe-b.test.ts
if [ -z "$n0" ] || [ -z "$n1" ]; then
  echo "FAIL  jscpd gate (identical test files count) — no 'Found N exact clones' line (N0='$n0', N1='$n1')"; fail=$((fail + 1))
elif [ "$n1" -ne $((n0 + 1)) ]; then
  echo "FAIL  jscpd gate (identical test files count) — clone count $n0 -> $n1, expected $((n0 + 1)) (${took0}s, ${took1}s)"; fail=$((fail + 1))
else
  echo "PASS  jscpd gate (identical test files count) — clone count $n0 -> $n1 (${took0}s, ${took1}s)"; pass=$((pass + 1))
fi

echo
echo "guardrail self-test: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
