#!/bin/sh
# Disposable CI host; invoke through scripts/build-half-cpu.sh --run.
set -eu
export DEBIAN_FRONTEND=noninteractive GOMAXPROCS=1
# Go fixtures write evidence with 0600 inside a root-owned container. Make only
# this disposable artifact directory readable by the Actions uploader, even on
# failure; never change source or production permissions.
trap 'find /out -type d -exec chmod a+rx {} +; find /out -type f -exec chmod a+r {} +' EXIT
apt-get update -qq
apt-get install -qy --no-install-recommends ca-certificates curl gcc libc6-dev git mysql-server postgresql python3 xz-utils
curl -fsSL 'https://go.dev/dl/?mode=json&include=all' -o /tmp/go-downloads.json
curl -fsSL https://go.dev/dl/go1.25.5.linux-amd64.tar.gz -o /tmp/go.tar.gz
python3 - <<'PY'
import hashlib,json
rows=json.load(open('/tmp/go-downloads.json'))
expected=next(f['sha256'] for r in rows if r['version']=='go1.25.5' for f in r['files'] if f['filename']=='go1.25.5.linux-amd64.tar.gz')
assert hashlib.sha256(open('/tmp/go.tar.gz','rb').read()).hexdigest()==expected
PY
tar -C /usr/local -xzf /tmp/go.tar.gz
curl -fsSL https://nodejs.org/dist/v24.23.0/node-v24.23.0-linux-x64.tar.xz -o /tmp/node.tar.xz
curl -fsSL https://nodejs.org/dist/v24.23.0/SHASUMS256.txt -o /tmp/node-sums.txt
python3 - <<'PY'
import hashlib
expected=next(line.split()[0] for line in open('/tmp/node-sums.txt') if line.rstrip().endswith('node-v24.23.0-linux-x64.tar.xz'))
assert hashlib.file_digest(open('/tmp/node.tar.xz','rb'),'sha256').hexdigest()==expected
PY
tar -C /usr/local -xJf /tmp/node.tar.xz
export PATH="/usr/local/go/bin:/usr/local/node-v24.23.0-linux-x64/bin:/usr/lib/postgresql/16/bin:$PATH"
baseline=${GACHA_REVIEW_BASELINE:-df5a91c6fc92597225fecbecf00200ff13823885}
mkdir -p /tmp/baseline /out
git -c safe.directory=/src -C /src archive "$baseline" | tar -C /tmp/baseline -xf -
git -c safe.directory=/src -C /src rev-parse HEAD > /out/candidate-commit.txt
printf '%s\n' "$baseline" > /out/baseline-commit.txt
# Existing opt-in balance searches are not needed for this data/UI update.
export GACHA_HIGH_SEAS_SEEDS=3
sh /src/tests/database/run.sh /src /tmp/baseline /out
