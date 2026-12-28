#!/usr/bin/env bash
# 一次性 CI 部署；只清理当前 run 的 compose 项目。Disposable CI, no saved configurations.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && -n ${GITHUB_RUN_ID:-} && -n ${GITHUB_RUN_ATTEMPT:-} ]]
root=$(pwd)
export ACETAL_BROWSER_CI_MODE=${ACETAL_BROWSER_CI_MODE:-immutable}
[[ $ACETAL_BROWSER_CI_MODE == immutable || $ACETAL_BROWSER_CI_MODE == dynamic ]]
work=".runtime/browser-ci/$ACETAL_BROWSER_CI_MODE"
mkdir -p "$work/evidence"
umask 077
export ACETAL_BROWSER_CI_CONFIG="$root/$work/private.json"
python3 - <<'PY'
import os,json,secrets,base64
from pathlib import Path
root=Path('.runtime/browser-ci')/os.environ['ACETAL_BROWSER_CI_MODE']
password=secrets.token_urlsafe(32)
env={'ACETAL_DB_BOOTSTRAP_PASSWORD':secrets.token_urlsafe(32),'ACETAL_DB_PASSWORD':secrets.token_urlsafe(32),'ACETAL_DB_MIGRATION_PASSWORD':secrets.token_urlsafe(32),'ACETAL_BOOTSTRAP_PASSWORD':password,'ACETAL_SECRET_KEYS':'primary='+base64.b64encode(secrets.token_bytes(32)).decode(),'ACETAL_SECRET_ACTIVE_KEY':'primary','ACETAL_OFFICE_WORKER_TOKEN':secrets.token_urlsafe(48),'ACETAL_COOKIE_SECURE':'false'}
(root/'private.env').write_text('\n'.join(f'{k}={v}' for k,v in env.items())+'\n')
(root/'private.json').write_text(json.dumps({'runId':os.environ['GITHUB_RUN_ID'],'mode':os.environ['ACETAL_BROWSER_CI_MODE'],'bootstrapPassword':password}))
PY
fixed=true
debug=false
profile=production
if [[ $ACETAL_BROWSER_CI_MODE == dynamic ]]; then fixed=false; debug=true; profile=qa; fi
cat > "$work/compose.override.yml" <<YAML
services:
  database:
    image: acetal-database:ci
  server:
    image: acetal-server:ci
    environment:
      SPRING_PROFILES_ACTIVE: "$profile"
      ACETAL_PLUGINS_FIXED_GRAPH: "$fixed"
      ACETAL_SMS_DEBUG_ENABLED: "$debug"
  office-worker:
    image: acetal-office-worker:ci
  web:
    image: acetal-web:ci
  edge:
    image: acetal-edge:ci
YAML
project="acetal-browser-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}-${ACETAL_BROWSER_CI_MODE}"
compose=(docker compose --project-name "$project" --env-file "$root/$work/private.env" -f deploy/compose.yml -f "$root/$work/compose.override.yml")
cleanup() {
  status=$?
  # 日志和原始 trace 可能含合成凭据，不自动上传。
  # Logs and raw traces may include synthetic secrets; never upload them automatically.
  database_id=$("${compose[@]}" ps --all --quiet database) || status=1
  if [[ $database_id =~ ^[a-f0-9]{12,64}$ ]]; then
    paused=$(docker inspect --format '{{.State.Paused}}' "$database_id") || status=1
    if [[ $paused == true ]]; then "${compose[@]}" unpause database || status=1; fi
  elif [[ -n $database_id ]]; then status=1; fi
  "${compose[@]}" logs --no-color > "$work/private-services.log" 2>&1 || true
  if ! "${compose[@]}" down --volumes --remove-orphans; then status=1; fi
  exit "$status"
}
trap cleanup EXIT
"${compose[@]}" up --no-build --detach --wait --wait-timeout 240
# 验证真实启动后的对象所有权及历史权限，不输出任何凭据。
# Verify ownership and history permissions after real startup without printing credentials.
"${compose[@]}" exec -T database psql -U acetal_bootstrap -d acetal -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF has_schema_privilege('acetal','public','CREATE') OR pg_has_role('acetal','acetal_migrator','MEMBER') THEN
    RAISE EXCEPTION 'runtime role has migration privileges';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='flyway_schema_history') THEN
    RAISE EXCEPTION 'global migration history missing';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND (tableowner <> 'acetal_migrator'
      OR (tablename LIKE '%schema_history' AND has_table_privilege('acetal',quote_ident(schemaname)||'.'||quote_ident(tablename),'INSERT,UPDATE,DELETE')))) THEN
    RAISE EXCEPTION 'application ownership or migration history grants incorrect';
  END IF;
END $$;
SQL
node scripts/ci-browser-acceptance.mjs
