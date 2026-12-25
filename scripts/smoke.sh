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
seed_begin || exit $?
seed_account || exit $?
printf 'seed_email=%s\nseed_password=%s\nocu_internal_token=%s\n' \
  "$SEED_EMAIL" "$SEED_PASSWORD" "$OCU_INTERNAL_TOKEN" > "$seed_scratch/secrets" || exit $?
seed_transport hurl --test smoke/*.hurl --variable base_url=http://localhost:8080 \
  --secrets-file "$seed_scratch/secrets" || exit $?
# Use the existing seed session over stdin. Keep this child in the foreground
# so the shell waits for its owned account cleanup even on interruption.
seed_check_interrupt
.venv/bin/python scripts/smoke_proxy_skills.py < "$seed_scratch/response"
