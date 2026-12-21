#!/usr/bin/env bash
# scripts/lint-scoped.sh — L3 lint / size / complexity gate on the fork's change
# scope, with a per-file ratchet against the frozen baseline:
#   * files ADDED by the fork  -> zero violations, <= 800 lines (full L3 gate)
#   * files MODIFIED upstream  -> violation count and line count may not rise
#     above what the baseline revision already had (counts only go down)
# Thresholds: constraints.yaml size_limits (800 lines, complexity 15 via ruff
# C901 / eslint complexity). Exempted paths: constraints.yaml exemptions.
# An eslint crash on either side fails the file unless size_limits.eslint_crash_exemptions
# lists it (today MessageInput.svelte and ConsecutiveDetailsGroup.svelte, until eslint no
# longer crashes on the file or its baseline); a listed file keeps its line limit.
# A linter that did not run to completion on either side fails the file, and no exemption waives
# it: eslint without the crash banner counts only on exit 0, or exit 1 with a path:line:col: line;
# ruff counts only on exit 0 with no finding line, or exit 1 with one (#1227).
set -u
repo_root="$(git rev-parse --show-toplevel)" || exit 2
cd "$repo_root" || exit 2
max_lines="$(sed -n '/^size_limits:/,/^testing:/p' constraints.yaml | sed -n '/max_file_lines:/,/severity/p' | sed -n 's/^ *value: *\([0-9]*\).*/\1/p' | head -n 1)"
base="$(sed -n 's/^  rev: *"\([0-9a-f]*\)".*/\1/p' constraints.yaml | head -n 1)"
[ -n "$max_lines" ] || { echo "lint-scoped: cannot read size_limits.max_file_lines from constraints.yaml" >&2; exit 2; }

# Only the file-line ceiling is overridden; linter violation ratchets still run.
# One parse emits both lists, tagged: "bounded PATH CEILING" and "crash PATH".
size_lists="$(node --input-type=module <<'NODE'
import { readFileSync } from 'node:fs';

try {
  const { parse } = await import('yaml');
  const config = parse(readFileSync('constraints.yaml', 'utf8'));
  const entries = config?.size_limits?.max_file_lines?.bounded_overrides ?? [];
  if (!Array.isArray(entries)) throw new Error('bounded max_file_lines entries must be a list');
  const crashes = config?.size_limits?.eslint_crash_exemptions ?? [];
  if (!Array.isArray(crashes)) throw new Error('eslint_crash_exemptions must be a list');
  const nonemptyText = (value) => typeof value === 'string' && value.trim().length > 0;
  const scopedPath = (path) => nonemptyText(path) && path.trim() === path &&
    !path.startsWith('/') && !/[\t\r\n\\]/.test(path) &&
    !path.split('/').some((part) => !part || part === '.' || part === '..');
  const documented = (entry) => entry && scopedPath(entry.path) &&
    nonemptyText(entry.reason) && nonemptyText(entry.exit_condition);
  const seen = new Set();
  for (const entry of entries) {
    if (!documented(entry) || !Number.isSafeInteger(entry.ceiling) || entry.ceiling <= 0) {
      throw new Error('invalid bounded max_file_lines entry');
    }
    if (seen.has(entry.path)) throw new Error(`duplicate bounded max_file_lines path: ${entry.path}`);
    seen.add(entry.path);
    process.stdout.write(`bounded\t${entry.path}\t${entry.ceiling}\n`);
  }
  const crashSeen = new Set();
  for (const entry of crashes) {
    if (!documented(entry)) throw new Error('invalid eslint_crash_exemptions entry');
    if (crashSeen.has(entry.path)) throw new Error(`duplicate eslint_crash_exemptions path: ${entry.path}`);
    crashSeen.add(entry.path);
    process.stdout.write(`crash\t${entry.path}\n`);
  }
} catch (error) {
  console.error(`lint-scoped: ${error.message}`);
  process.exitCode = 2;
}
NODE
)" || exit 2
line_overrides="$(printf '%s\n' "$size_lists" | awk -F'\t' '$1 == "bounded" { print $2 "\t" $3 }')"
crash_exemptions="$(printf '%s\n' "$size_lists" | awk -F'\t' '$1 == "crash" { print $2 }')"

bounded_ceiling() {
  local target="$1" path ceiling
  while IFS="$(printf '\t')" read -r path ceiling; do
    if [ "$path" = "$target" ]; then printf '%s' "$ceiling"; return; fi
  done <<< "$line_overrides"
}

crash_exempt() { [ -n "$crash_exemptions" ] && printf '%s\n' "$crash_exemptions" | grep -qxF -- "$1"; }

exempt_re="$(sed -n '/^exemptions:/,/^baseline:/p' constraints.yaml | sed -n 's/^ *- path: *"\([^"]*\)".*/\1/p' | sed 's/[.[\*^$]/\\&/g' | paste -sd'|' -)"
is_exempt() { [ -n "$exempt_re" ] && printf '%s' "$1" | grep -Eq "^($exempt_re)"; }

tmp="$(mktemp -d "${TMPDIR:-/tmp}/lint-scoped.XXXXXX")"
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/out" "$tmp/cmp"
# Files are checked in parallel (one eslint process per file dominates the run); every
# worker writes only under its own index, and verdicts are printed in scope order.
jobs="$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2)"

# count_violations TOOL FILE -> prints an integer, "crashed" when eslint crashed, or "failed:<exit>"
# when the linter did not run to completion: an exit code or output that does not mean "checked".
count_violations() {
  local tool="$1" f="$2" out rc n
  case "$tool" in
    ruff) out="$(uv run --quiet ruff check --output-format concise --quiet "$f" 2>/dev/null)"; rc=$?
          n="$(printf '%s' "$out" | grep -c ':')"
          if { [ "$rc" -eq 0 ] && [ "$n" -eq 0 ]; } || { [ "$rc" -eq 1 ] && [ "$n" -gt 0 ]; }; then printf '%s' "$n"; else printf 'failed:%s' "$rc"; fi ;;
    eslint) out="$(npx --no-install eslint --no-eslintrc -c .eslintrc.cjs -f unix "$f" 2>&1)"; rc=$?
            # A crashed linter is not a clean file: never a count, check_file gives it its own verdict.
            if printf '%s' "$out" | grep -q 'Oops! Something went wrong'; then printf 'crashed'; return; fi
            n="$(printf '%s' "$out" | grep -Ec '^[^ ].*:[0-9]+:[0-9]+:')"
            if [ "$rc" -eq 0 ] || { [ "$rc" -eq 1 ] && [ "$n" -gt 0 ]; }; then printf '%s' "$n"; else printf 'failed:%s' "$rc"; fi ;;
  esac
}

base_copy() { # base_copy PATH -> path of baseline version or empty when added
  local f="$1" out="$tmp/base/$1"
  mkdir -p "$(dirname "$out")"
  git show "$base:$f" > "$out" 2>/dev/null && printf '%s' "$out"
}

# crash_verdict PATH CUR_V BASE_V: reports an eslint crash or a stale exemption; returns 0 when
# the violation counts are still compared, 1 when a crash replaced them (reported or waived).
crash_verdict() {
  local f="$1" cur_v="$2" base_v="$3" fix="add a documented eslint_crash_exemptions entry or fix the crash"
  if [ "$cur_v" != crashed ] && [ "$base_v" != crashed ]; then
    if crash_exempt "$f"; then report "$f" "stale eslint crash exemption for $f (remove the constraints.yaml entry)"; fi
    return 0
  fi
  if crash_exempt "$f"; then
    printf '  %s  %s\n' "$f" "eslint check waived: eslint crashed and constraints.yaml eslint_crash_exemptions lists the file (line limit still enforced)" >> "$out.note"
    return 1
  fi
  if [ "$cur_v" = crashed ]; then report "$f" "eslint crashed on $f — $fix"; fi
  if [ "$base_v" = crashed ]; then report "$f" "eslint crashed on the baseline of $f — $fix"; fi
  return 1
}

# tool_failed PATH TOOL CUR_V BASE_V: reports each side the linter did not run to completion on;
# returns 0 when either side failed. A value that is neither a count nor "crashed" (an empty one
# included) is such a failure, so it never reaches crash_verdict or a numeric comparison.
tool_failed() {
  local f="$1" tool="$2" cur_v="$3" base_v="$4" hit=1
  if ! counted "$cur_v"; then hit=0; report "$f" "$tool did not run to completion on $f (exit $(exit_of "$cur_v")) — check the toolchain"; fi
  if ! counted "$base_v"; then hit=0; report "$f" "$tool did not run to completion on the baseline of $f (exit $(exit_of "$base_v")) — check the toolchain"; fi
  return "$hit"
}
counted() { case "$1" in crashed) return 0 ;; ''|*[!0-9]*) return 1 ;; esac; }
exit_of() { case "$1" in failed:?*) printf '%s' "${1#failed:}" ;; *) printf 'unknown' ;; esac; }

# check_file INDEX STATUS TOOL PATH: the verdict for one file, under $tmp/out/INDEX.
check_file() {
  local idx="$1" st="$2" tool="$3" f="$4" out="$tmp/out/$1"
  local cur_v cur_l bounded line_ceiling bc cmp base_v base_l compare=1
  report() { printf '  %s  %s\n' "$1" "$2" >> "$out.report"; : > "$out.fail"; }
  cur_v="$(count_violations "$tool" "$f")"
  cur_l="$(wc -l < "$f" | tr -d ' ')"
  bounded="$(bounded_ceiling "$f")"
  line_ceiling="${bounded:-$max_lines}"
  if [ "$st" = "A" ]; then
    if tool_failed "$f" "$tool" "$cur_v" 0; then compare=0
    elif [ "$tool" = eslint ] && ! crash_verdict "$f" "$cur_v" 0; then compare=0; fi
    if [ "$compare" -eq 1 ] && [ "$cur_v" -gt 0 ]; then report "$f" "$cur_v $tool violation(s) in a fork-added file — expected 0 (run: uv run ruff check $f / npx eslint $f)"; fi
    if [ "$cur_l" -gt "$line_ceiling" ]; then report "$f" "$cur_l lines, expected <= $line_ceiling (split by responsibility; see AGENTS.md § Conventions)"; fi
  else
    bc="$(base_copy "$f")"
    if [ -z "$bc" ]; then base_v=0; base_l=0; else
      # Linted under its own name in a per-file directory: parallel workers never share a copy.
      cmp="$tmp/cmp/$idx"; mkdir -p "$cmp"; cp "$bc" "$cmp/$(basename "$f")"
      base_v="$(count_violations "$tool" "$cmp/$(basename "$f")")"
      base_l="$(wc -l < "$bc" | tr -d ' ')"
    fi
    # A side the linter did not finish is neither waived nor stale: crash_verdict never sees it.
    if tool_failed "$f" "$tool" "$cur_v" "$base_v"; then compare=0
    elif [ "$tool" = eslint ] && ! crash_verdict "$f" "$cur_v" "$base_v"; then compare=0; fi
    if [ "$compare" -eq 1 ] && [ "$cur_v" -gt "$base_v" ]; then report "$f" "$tool violations rose $base_v -> $cur_v vs baseline $base (fix the new ones; never raise the ceiling)"; fi
    if [ -n "$bounded" ]; then
      if [ "$cur_l" -gt "$bounded" ]; then report "$f" "$cur_l lines, expected <= $bounded (bounded max_file_lines ceiling; see constraints.yaml)"; fi
    elif [ "$cur_l" -gt "$max_lines" ] && [ "$cur_l" -gt "$base_l" ]; then
      report "$f" "grew $base_l -> $cur_l lines while already over $max_lines (move new code into a new module)"
    fi
  fi
  : > "$out.done"
}

checked=0
: > "$tmp/queue"
while IFS="$(printf '\t')" read -r st f; do
  is_exempt "$f" && continue
  case "$f" in
    *.py) tool=ruff ;;
    *.ts|*.js|*.cjs|*.mjs|*.svelte) tool=eslint ;;
    *) continue ;;
  esac
  checked=$((checked + 1))
  printf '%s\0%s\0%s\0%s\0' "$checked" "$st" "$tool" "$f" >> "$tmp/queue"
done <<EOF2
$(bash scripts/change-scope.sh --status)
EOF2

export tmp base max_lines line_overrides crash_exemptions
export -f count_violations base_copy bounded_ceiling crash_exempt crash_verdict tool_failed counted exit_of check_file
# shellcheck disable=SC2016
xargs -0 -n 4 -P "$jobs" bash -c 'check_file "$@"' _ < "$tmp/queue"

fail=0
i=0
eslint_scoped=""
while IFS= read -r -d '' idx && IFS= read -r -d '' st && IFS= read -r -d '' tool && IFS= read -r -d '' f; do
  i=$((i + 1))
  [ "$tool" = eslint ] && eslint_scoped="$eslint_scoped$f
"
  # A worker that died before its verdict is a failed check, never a pass.
  if [ ! -e "$tmp/out/$idx.done" ]; then fail=1; printf '  %s  %s\n' "$f" "lint-scoped worker did not finish (see errors above)"; continue; fi
  [ -e "$tmp/out/$idx.report" ] && cat "$tmp/out/$idx.report"
  [ -e "$tmp/out/$idx.note" ] && cat "$tmp/out/$idx.note"
  [ -e "$tmp/out/$idx.fail" ] && fail=1
done < "$tmp/queue"
[ "$i" -eq "$checked" ] || { echo "lint-scoped: queued $checked file(s) but read back $i" >&2; exit 2; }
# An entry for a file no worker linted with eslint (deleted, reverted, exempted, not eslint) is dangling.
while IFS= read -r f; do
  [ -n "$f" ] || continue
  printf '%s' "$eslint_scoped" | grep -qxF -- "$f" && continue
  fail=1; printf '  %s  %s\n' "$f" "eslint crash exemption for $f matches no scoped eslint file (remove the constraints.yaml entry)"
done <<< "$crash_exemptions"

if [ "$fail" -ne 0 ]; then
  echo "lint-scoped: violations above (ratchet vs baseline $base). See AGENTS.md § Enforcement Index." >&2
  exit 1
fi
echo "lint-scoped: $checked scoped file(s) checked, all conform."
