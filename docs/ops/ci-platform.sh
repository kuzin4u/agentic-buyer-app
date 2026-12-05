#!/bin/bash
# Прогон CI Платформы по ci.yml у дежурства чата (РП83): обычный пользователь ci, PostgreSQL 16, база заново.
# Вызов: sudo bash ci-platform.sh <путь к клону agentic-ps-platform> <коммит>   → итог в /home/ci/ci-итог.txt
# CI=1 на шаге 08 обязателен: стражи под it.runIf(process.env.CI) (перечень миграций) без него пропускаются
# молча — замер дежурства 06.12: pg.test.ts + registry-store-pg.test.ts дают 25/25 при CI=1 и 24+1 без него.
set -e
SRC="$1"; REF="$2"
[ -n "$SRC" ] && [ -n "$REF" ] || { echo "нужны: путь к клону и коммит"; exit 2; }
id ci >/dev/null 2>&1 || useradd -m -s /bin/bash ci
CA=/root/.ccr/ca-bundle.crt; [ -f "$CA" ] && install -o ci -m 644 "$CA" /home/ci/ca.crt
PGBIN=$(ls -d /usr/lib/postgresql/16/bin 2>/dev/null) || { echo "нет PostgreSQL 16"; exit 3; }
if ! pgrep -f "$PGBIN/postgres" >/dev/null; then
  rm -rf /home/ci/pgdata; chown ci /home/ci
  su ci -c "$PGBIN/initdb -D /home/ci/pgdata -U postgres -A trust >/dev/null"
  su ci -c "$PGBIN/pg_ctl -D /home/ci/pgdata -o '-p 5432 -k /tmp' -l /home/ci/pg.log start >/dev/null"; sleep 2
fi
psql -h /tmp -U postgres -qc "DROP DATABASE IF EXISTS platform" -c "DROP ROLE IF EXISTS platform"
psql -h /tmp -U postgres -qc "CREATE ROLE platform LOGIN PASSWORD 'platform'" -c "CREATE DATABASE platform OWNER platform"
rm -rf /home/ci/run && mkdir -p /home/ci/run && git clone -q "$SRC" /home/ci/run/p && git -C /home/ci/run/p checkout -q "$REF"
chown -R ci:ci /home/ci
cat > /home/ci/run.sh <<'IN'
cd /home/ci/run/p
export HOME=/home/ci NODE_EXTRA_CA_CERTS=/home/ci/ca.crt SSL_CERT_FILE=/home/ci/ca.crt GIT_SSL_CAINFO=/home/ci/ca.crt npm_config_cache=/home/ci/.npm npm_config_cafile=/home/ci/ca.crt
step() { n="$1"; shift; t=$SECONDS; "$@" > "/home/ci/log-$n.txt" 2>&1; rc=$?; echo "$n: код $rc ($((SECONDS-t)) с)"; [ $rc -ne 0 ] && tail -30 "/home/ci/log-$n.txt"; return 0; }
git log --oneline -1
step 01-npm-ci npm ci
step 02-audit npm audit --omit=dev --audit-level=high
step 03-audit-ci npx audit-ci --config audit-ci.json
step 04-gen-shared npm run gen:shared:check
step 05-check npm run check
step 06-lint npm run lint
step 07-build npm run build
CI=1 DATABASE_URL=postgres://platform:platform@localhost:5432/platform step 08-test npm test
step 09-install-pack npm run test:install -- --pack
step 10-secrets python3 .claude/hooks/scan_secrets.py .
grep -E "Test Files|Tests " /home/ci/log-08-test.txt
echo "Не покрыто: Node 20.19, CodeQL, docker compose config, установка по git+https"
IN
su ci -c "env HTTPS_PROXY=$HTTPS_PROXY https_proxy=$HTTPS_PROXY bash /home/ci/run.sh" > /home/ci/ci-итог.txt 2>&1
cat /home/ci/ci-итог.txt
