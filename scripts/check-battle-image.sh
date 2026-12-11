#!/bin/sh
set -eu

case "${1:-}" in
    ''|-*) printf '%s\n' 'Usage: sh scripts/check-battle-image.sh LOCAL_BACKEND_IMAGE' >&2; exit 64 ;;
esac
[ "$#" -eq 1 ] || exit 64
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
wrapper=${GACHA_BUILD_WRAPPER:-"$root/scripts/build-half-cpu.sh"}
case "$wrapper" in
    /*) ;;
    *) printf '%s\n' 'GACHA_BUILD_WRAPPER must be an absolute path.' >&2; exit 64 ;;
esac
image=$(docker image inspect --format '{{.Id}}' "$1")

# Use the candidate's PATH and libraries, not the build host's Node executable.
exec sh "$wrapper" --run --rm --pull=never --network=none --read-only \
    --cap-drop=ALL --security-opt=no-new-privileges --memory=768m --pids-limit=128 \
    -v "$root/tests/battle-image-check.cjs:/probe/check.cjs:ro" \
    -v "$root/backend/model/gacha_battle_runtime.go:/probe/worker.go:ro" \
    -v "$root/backend/model/catalogs/gacha_migration_runtime.json:/probe/runtime.json:ro" \
    --entrypoint=node "$image" --v8-pool-size=1 --max-old-space-size=256 /probe/check.cjs
