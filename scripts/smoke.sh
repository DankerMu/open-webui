#!/usr/bin/env bash
# Generic smoke shares seed's resolved credentials and private transport lifetime.
# Anchor to this script's checkout before credentials exist: an unanchored
# smoke/*.hurl would expand in the caller's cwd and hand the secrets file to a
# foreign fixture set (or find none), and a bare `bash smoke.sh` has no slash to
# strip for locating seed.sh. Builtins only: an external dirname that fails
# inside $(...) would silently resolve the root to /. Empty CDPATH because an
# exported CDPATH would resolve the relative `scripts/..` against a foreign
# directory (and echo the result).
case "${BASH_SOURCE[0]}" in */*) smoke_dir="${BASH_SOURCE[0]%/*}" ;; *) smoke_dir=. ;; esac
CDPATH='' cd -- "$smoke_dir/.." || exit $?
# The internal registry key is the running server's: dev-env.sh exports the same
# OCU_INTERNAL_TOKEN default or override that make dev-bg started it with.
source scripts/dev-env.sh || exit $?
source scripts/seed.sh || exit $?
# Keep seed, Hurl and the employee session on the same owned loopback server.
[[ "$BACKEND_PORT" = 8080 ]] || { echo "smoke requires BACKEND_PORT=8080" >&2; exit 2; }
export BASE_URL=http://127.0.0.1:8080 NO_PROXY=127.0.0.1 no_proxy=127.0.0.1
seed_begin || exit $?
seed_account || exit $?
printf 'seed_email=%s\nseed_password=%s\nocu_internal_token=%s\n' \
  "$SEED_EMAIL" "$SEED_PASSWORD" "$OCU_INTERNAL_TOKEN" > "$seed_scratch/secrets" || exit $?
seed_transport hurl --test smoke/*.hurl --variable base_url="$BASE_URL" \
  --secrets-file "$seed_scratch/secrets" || exit $?
seed_session="$seed_scratch/response"
seed_transport .venv/bin/python scripts/smoke_proxy_skills.py
