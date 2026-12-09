#!/bin/sh
# Run inside a disposable Ubuntu test container via build-half-cpu.sh --run.
# Needs Go >=1.25, Python 3, GCC, MySQL and PostgreSQL; never a production DB.
set -eu
candidate=${1:?candidate source directory}
baseline=${2:?immutable deployed source directory}
out=${3:-/out}
harness="$candidate/tests/database"
export GOMAXPROCS=1 GACHA_REQUIRE_DB_MATRIX=1 GACHA_REVIEW_OUTPUT="$out"
export GACHA_HIGH_SEAS_SEEDS=${GACHA_HIGH_SEAS_SEEDS:-32}
mkdir -p "$out" /tmp/archipelago-mysql /tmp/archipelago-postgres /var/run/mysqld /var/run/postgresql
# Upgrade fixtures deliberately use this fixed private artifact directory.
[ "$out" = /out ] || ln -s "$out" /out
chown mysql:mysql /tmp/archipelago-mysql /var/run/mysqld
chown postgres:postgres /tmp/archipelago-postgres /var/run/postgresql
mysqld --initialize-insecure --user=mysql --datadir=/tmp/archipelago-mysql > "$out/mysql-init.log" 2>&1
mysqld --user=mysql --datadir=/tmp/archipelago-mysql --socket=/var/run/mysqld/mysqld.sock --skip-networking > "$out/mysql-server.log" 2>&1 &
pg_bin=$(dirname "$(command -v initdb)")
su postgres -s /bin/sh -c "'$pg_bin/initdb' -D /tmp/archipelago-postgres -A trust" > "$out/postgres-init.log" 2>&1
su postgres -s /bin/sh -c "'$pg_bin/pg_ctl' -D /tmp/archipelago-postgres -l /tmp/archipelago-postgres/server.log -o '-k /var/run/postgresql -h localhost' -w start" > "$out/postgres-start.log" 2>&1
for attempt in 1 2 3 4 5 6 7 8 9 10; do
    if mysqladmin --socket=/var/run/mysqld/mysqld.sock ping >/dev/null 2>&1; then break; fi
    sleep 1
done
mysql --socket=/var/run/mysqld/mysqld.sock -e 'CREATE DATABASE gacha_upgrade_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
su postgres -s /bin/sh -c "'$pg_bin/createuser' -h /var/run/postgresql root; '$pg_bin/createdb' -h /var/run/postgresql -O root gacha_upgrade_test"
export TEST_MYSQL_DSN='root@unix(/var/run/mysqld/mysqld.sock)/gacha_authority_test?parseTime=true'
export TEST_POSTGRES_DSN='host=/var/run/postgresql user=root dbname=gacha_authority_test sslmode=disable'
status=0
for phase in ${GACHA_REVIEW_PHASES:-baseline candidate}; do
    case "$phase" in baseline|candidate) ;; *) printf '%s\n' 'Invalid review phase' >&2; exit 2;; esac
    mysql --socket=/var/run/mysqld/mysqld.sock -e 'DROP DATABASE IF EXISTS gacha_authority_test; CREATE DATABASE gacha_authority_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci'
    su postgres -s /bin/sh -c "'$pg_bin/dropdb' -h /var/run/postgresql --if-exists gacha_authority_test; '$pg_bin/createdb' -h /var/run/postgresql -O root gacha_authority_test"
    source="$candidate"
    [ "$phase" != baseline ] || source="$baseline"
    workspace=$(mktemp -d)
    python3 "$harness/setup.py" "$source" "$harness" "$workspace" "$out/$phase-source-hashes.json"
    cd "$workspace"
    go mod edit -require=github.com/gin-gonic/gin@v1.10.1 -require=github.com/glebarez/sqlite@v1.11.0 -require=gorm.io/driver/mysql@v1.6.0 -require=gorm.io/driver/postgres@v1.6.0
    if [ "${GACHA_REVIEW_UPGRADE_ONLY:-0}" != 1 ]; then
        REVIEW_PHASE="$phase" go test -mod=mod -p 1 -parallel 1 -count=1 -timeout=120m -json ./model ./controller -run "${GACHA_REVIEW_TEST_FILTER:-.}" -skip "^TestReview" > "$out/$phase-tests.jsonl" 2> "$out/$phase-build.log" || status=1
    fi
    if [ "${GACHA_REVIEW_TESTS_ONLY:-0}" != 1 ]; then
        case_name=TestReviewUpgradeLegacy
        [ "$phase" != baseline ] || case_name=TestReviewProduceLegacy
        REVIEW_PHASE="$phase" go test -mod=mod -p 1 -parallel 1 -count=1 -timeout=15m -json ./model -run "^$case_name$" > "$out/$phase-upgrade-tests.jsonl" 2> "$out/$phase-upgrade-build.log" || status=1
    fi
done
if [ "${GACHA_REVIEW_UPGRADE_ONLY:-0}" != 1 ] && [ -z "${GACHA_REVIEW_TEST_FILTER:-}" ]; then
    test -s "$out/voyage-catalog.json"
    (
        cd "$candidate"
        GACHA_VOYAGE_CATALOG="$out/voyage-catalog.json" node --v8-pool-size=1 \
            --test --test-concurrency=1 tests/economy-check.js
    ) > "$out/economy-tests.log" 2>&1 || status=1
fi
python3 - "$out" <<'PY'
import json,sys
from pathlib import Path
root=Path(sys.argv[1]);summary={}
for path in sorted(root.glob('*tests.jsonl')):
    counts={};failures=[];output={}
    for line in path.read_text().splitlines():
        try:row=json.loads(line)
        except ValueError:continue
        key=(row.get('Package',''),row.get('Test',''))
        if row.get('Action')=='build-output':print(row.get('Output',''),end='')
        if row.get('Output'):output.setdefault(key,[]).append(row['Output'])
        if row.get('Action') in ('pass','fail','skip'):
            action=row['Action'];counts[action]=counts.get(action,0)+1
            if action=='fail':failures.append(key)
    summary[path.name]={'events':counts,'failures':failures}
    print(path.name,counts)
    for key in failures:
        print('FAILED', '/'.join(key))
        print(''.join(output.get(key,[]))[-5000:])
for path in sorted(root.glob('*build.log')):
    # Dependency downloads are routine; emit compiler diagnostics only.
    lines=[line for line in path.read_text().splitlines() if not line.startswith('go: downloading')]
    if lines:print(path.name,'\n'.join(lines[-40:]))
(root/'test-summary.json').write_text(json.dumps(summary,indent=2)+'\n')
PY
exit "$status"
