#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive GOMAXPROCS=1
# Review input is data, never shell syntax or a moving branch name. The workflow
# fetches this object before mounting the repository read-only into the container.
fixture_baseline=8877d515dcb59b481709a266d25ea9e156a57213
baseline=${GACHA_REVIEW_BASELINE:-$fixture_baseline}
export GACHA_REVIEW_BASELINE_SHA="$baseline"
if [ "${#baseline}" -ne 40 ]; then
  printf '%s\n' 'review baseline must be a lowercase 40-character Git commit SHA' >&2
  exit 2
fi
case "$baseline" in *[!0-9a-f]*) printf '%s\n' 'invalid review baseline SHA' >&2; exit 2;; esac
apt-get update -qq
apt-get install -qy --no-install-recommends ca-certificates curl gcc libc6-dev git mysql-server postgresql python3
python3 - <<'PY'
import json,os,re,subprocess
from pathlib import Path
baseline=os.environ['GACHA_REVIEW_BASELINE_SHA']
if not re.fullmatch(r'[0-9a-f]{40}',baseline):
    raise SystemExit('review baseline must be a lowercase 40-character Git commit SHA')
git=['git','-c','safe.directory=/src','-C','/src']
subprocess.check_call(git+['cat-file','-e',baseline+'^{commit}'])
candidate=subprocess.check_output(git+['rev-parse','HEAD'],text=True).strip()
Path('/out').mkdir(parents=True,exist_ok=True)
Path('/out/review-revisions.json').write_text(json.dumps({
    'baseline_sha':baseline,'candidate_sha':candidate,
    'fixture_sha':'8877d515dcb59b481709a266d25ea9e156a57213',
    'baseline_mode':'custom' if os.environ.get('GACHA_REVIEW_BASELINE') else 'fixed',
},indent=2)+'\n')
PY
service mysql start
service postgresql start
runuser -u postgres -- createuser root
mysql --protocol=socket -e 'CREATE DATABASE gacha_upgrade_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
runuser -u postgres -- createdb -O root gacha_upgrade_test
curl -fsSL https://go.dev/dl/?mode=json\&include=all -o /tmp/go-downloads.json
curl -fsSL https://go.dev/dl/go1.25.5.linux-amd64.tar.gz -o /tmp/go.tar.gz
python3 - <<'PY'
import hashlib,json
rows=json.load(open('/tmp/go-downloads.json'))
expected=next(f['sha256'] for r in rows if r['version']=='go1.25.5' for f in r['files'] if f['filename']=='go1.25.5.linux-amd64.tar.gz')
assert hashlib.sha256(open('/tmp/go.tar.gz','rb').read()).hexdigest()==expected
PY
tar -xzf /tmp/go.tar.gz -C /tmp
export PATH=/tmp/go/bin:$PATH
export GACHA_REQUIRE_DB_MATRIX=1
export GACHA_REVIEW_OUTPUT=/out
export TEST_MYSQL_DSN='root@unix(/var/run/mysqld/mysqld.sock)/gacha_authority_test?parseTime=true'
export TEST_POSTGRES_DSN='host=/var/run/postgresql user=root dbname=gacha_authority_test sslmode=disable'
harness=/src/docs/pr-six-unit-guilds/harness
status=0
for phase in baseline candidate; do
  mysql --protocol=socket -e 'DROP DATABASE IF EXISTS gacha_authority_test; CREATE DATABASE gacha_authority_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
  runuser -u postgres -- dropdb --if-exists gacha_authority_test
  runuser -u postgres -- createdb -O root gacha_authority_test
  workspace=$(mktemp -d)
  source=/src
  if [ "$phase" = baseline ]; then
    source=$(mktemp -d)
    git -c safe.directory=/src -c core.autocrlf=false -C /src archive "$baseline" backend | tar -x -C "$source"
  fi
  cd "$workspace"
  python3 "$harness/setup.py" "$source" "$harness" "/out/$phase-source-hashes.json" "$fixture_baseline"
  go mod edit -require=github.com/gin-gonic/gin@v1.10.1 -require=github.com/glebarez/sqlite@v1.11.0 -require=gorm.io/driver/mysql@v1.6.0 -require=gorm.io/driver/postgres@v1.6.0
  if [ "$phase" = baseline ] && [ -n "${GACHA_REVIEW_BASELINE:-}" ] && [ "$baseline" = 34ee691c5a7dd25bfab07ae86447794fd457158c ]; then
    raw_status=0
    REVIEW_PHASE=baseline go test -mod=mod -p 1 -parallel 1 -count=1 -timeout=12m -json ./model ./controller -skip '^TestReview' > /out/baseline-raw-tests.jsonl 2> /out/baseline-raw-build.txt || raw_status=$?
    # Do not hide the original failure. Only the three verified test compile errors
    # may be adapted, after recording the raw result and exact before/after hashes.
    python3 "$harness/baseline_compat.py" "$workspace" /out "$baseline" "$raw_status"
  fi
  # Only the fixed historical baseline has an exact known-failure allowance.
  # A supplied source snapshot must pass every test; the audited test-only
  # fixture adapter above has a separately reported failing raw-baseline result.
  REVIEW_PHASE="$phase" go test -mod=mod -p 1 -parallel 1 -count=1 -timeout=12m -json ./model ./controller -skip '^TestReview' > "/out/$phase-tests.jsonl" 2> "/out/$phase-build.txt" || { if [ "$phase" = candidate ] || [ -n "${GACHA_REVIEW_BASELINE:-}" ]; then status=1; fi; }
  if [ "$phase" = baseline ]; then case_name=TestReviewProduceLegacy; else case_name=TestReviewUpgradeLegacy; fi
  REVIEW_PHASE="$phase" go test -mod=mod -p 1 -parallel 1 -count=1 -timeout=8m -json ./model -run "^$case_name$" > "/out/$phase-upgrade-tests.jsonl" 2> "/out/$phase-upgrade-build.txt" || status=1
  if [ "$phase" = candidate ]; then
    go test -mod=mod -p 1 -parallel 1 -count=1 -timeout=8m -json ./model -run '^TestReviewActualGuildCombatCorpus$' > /out/actual-combat-tests.jsonl 2> /out/actual-combat-build.txt || status=1
  fi
  if [ -s "/out/$phase-build.txt" ]; then cat "/out/$phase-build.txt"; fi
done
python3 "$harness/summarize.py"
exit "$status"
