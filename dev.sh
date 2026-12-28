#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Acetal 开发者一键启动与全量缓存刷新脚本 (Developer Launcher & Full Cache Refresh)
# ------------------------------------------------------------------------------
# 专为本地开发联调设计：
#   - 前端：Umi + Mako 开发模式 (HMR 毫秒级热更新，改 CSS/TSX/多语言保存即生效)
#   - 后端：本地 Spring Boot API (默认 8090，常驻核心已 100% 静态编译内置，
#           ACETAL_PLUGINS_FIXED_GRAPH=false 支持在应用市场自由安装/启停外部扩展插件)
#   - 数据库：直连本地 PostgreSQL（默认 127.0.0.1:5432/acetal，自动校验初始化）
#   - 文档预览：自动拉起本地隔离 Office Worker（可传 --no-office-worker 跳过）
#
# 用法 / Usage:
#   bash dev.sh refresh          # 【推荐】全量清缓存 -> 重建前后端与外部插件缓存/摘要 -> 拉起系统（保留数据库数据）
#   bash dev.sh rebuild          # 【彻底删旧重建】删除全部旧 lumira/acetal 数据库、角色、.runtime 与缓存，从零新建 acetal 并拉起
#   bash dev.sh clean            # 停止服务并清空全部本地编译/前端/插件运行缓存（保留数据库与上传文件）
#   bash dev.sh                  # 一键启动全部开发服务（热更新模式）
#   bash dev.sh start            # 同上
#   bash dev.sh stop             # 一键停止全部开发服务并清理残留端口进程
#   bash dev.sh restart          # 快速重启开发服务（不重编后端/插件，自动清理旧核心插件残留与陈旧锁）
#   bash dev.sh status           # 查看开发服务运行状态与端口
#   bash dev.sh logs [web|backend|office-worker|build]  # 实时查看日志
#   bash dev.sh clean-docker     # 一键彻底删除旧 Docker 部署（容器/网络/卷/镜像）
#
# 可选参数 / Flags:
#   --no-office-worker           # 跳过 Docker Office 文档预览容器，纯本地拉起后端 + 前端
#   --installed-only             # refresh 时仅重编框架与当前已注册仓库内插件（极速刷新模式）
# ==============================================================================

# 自动补齐 macOS Homebrew / OpenJDK 25 / pnpm / 系统工具 / Docker 常见路径
_CURRENT_USER="$(id -un 2>/dev/null || printf '')";
export PATH="${_CURRENT_USER:+/Users/${_CURRENT_USER}/Library/pnpm:/Users/${_CURRENT_USER}/.local/share/pnpm:}$HOME/Library/pnpm:$HOME/.local/share/pnpm:/opt/homebrew/opt/openjdk@25/bin:/opt/homebrew/bin:/usr/local/bin:/usr/sbin:/sbin:/Applications/Docker.app/Contents/Resources/bin:$HOME/.orbstack/bin:$PATH"
if [ -z "${JAVA_HOME:-}" ]; then
  if [ -d "/opt/homebrew/opt/openjdk@25/libexec/openjdk.jdk/Contents/Home" ]; then
    export JAVA_HOME="/opt/homebrew/opt/openjdk@25/libexec/openjdk.jdk/Contents/Home"
  elif [ -d "/usr/local/opt/openjdk@25/libexec/openjdk.jdk/Contents/Home" ]; then
    export JAVA_HOME="/usr/local/opt/openjdk@25/libexec/openjdk.jdk/Contents/Home"
  fi
fi
if [ -n "${_CURRENT_USER}" ] && [ "${HOME}" != "/Users/${_CURRENT_USER}" ] && [ ! -w "/Users/${_CURRENT_USER}/.m2" ]; then
  mkdir -p "${HOME}/.m2/repository"
  export MAVEN_OPTS="${MAVEN_OPTS:+$MAVEN_OPTS }-Duser.home=${HOME} -Dmaven.repo.local=${HOME}/.m2/repository"
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$SCRIPT_DIR"
LINE="================================================================"

ACTION="start"
NO_OFFICE_WORKER=0
INSTALLED_ONLY=0
LOG_TARGET="web"

if [ $# -gt 0 ] && [[ "${1}" != --* ]]; then
  ACTION="$1"
  shift
fi

while [ $# -gt 0 ]; do
  case "$1" in
    --no-office-worker)
      NO_OFFICE_WORKER=1
      ;;
    --installed-only)
      INSTALLED_ONLY=1
      ;;
    web|backend|office-worker|build)
      if [ "$ACTION" = "logs" ]; then
        LOG_TARGET="$1"
      else
        printf "未知参数: %s\n" "$1" >&2
        exit 1
      fi
      ;;
    *)
      printf "未知参数: %s\n" "$1" >&2
      exit 1
      ;;
  esac
  shift
done

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  C_RESET="$(printf '\033[0m')"
  C_BOLD="$(printf '\033[1m')"
  C_DIM="$(printf '\033[2m')"
  C_RED="$(printf '\033[31m')"
  C_GREEN="$(printf '\033[32m')"
  C_YELLOW="$(printf '\033[33m')"
  C_BLUE="$(printf '\033[1;34m')"
  C_CYAN="$(printf '\033[36m')"
else
  C_RESET="" C_BOLD="" C_DIM="" C_RED="" C_GREEN="" C_YELLOW="" C_BLUE="" C_CYAN=""
fi

banner() {
  printf "\n%s%s%s\n" "${C_CYAN}${C_BOLD}" "$LINE" "${C_RESET}"
  printf "%s  %s%s\n" "${C_CYAN}${C_BOLD}" "$1" "${C_RESET}"
  printf "%s  %s%s\n" "${C_CYAN}" "$2" "${C_RESET}"
  printf "%s%s%s\n" "${C_CYAN}${C_BOLD}" "$LINE" "${C_RESET}"
}
phase_log() { printf "\n%s[%s]%s %s%s%s\n" "${C_BLUE}" "$1" "${C_RESET}" "${C_BOLD}" "$2" "${C_RESET}"; }
ok_log()    { printf "%s  ✓ %s%s\n" "${C_GREEN}" "$1" "${C_RESET}"; }
info_log()  { printf "%s  -> %s%s\n" "${C_YELLOW}" "$1" "${C_RESET}"; }
warn_log()  { printf "%s  ! %s%s\n" "${C_YELLOW}${C_BOLD}" "$1" "${C_RESET}"; }
die()       { printf "\n%s✗ %s%s\n" "${C_RED}${C_BOLD}" "$1" "${C_RESET}" >&2; exit 1; }

resolve_backend_port() {
  if [ -n "${ACETAL_PORT:-}" ]; then
    printf "%s" "$ACETAL_PORT"
    return 0
  fi
  if [ -f "$PROJECT_DIR/.runtime/local.json" ] && command -v node >/dev/null 2>&1; then
    local cfg_port=""
    cfg_port="$(node -e '
      const fs = require("node:fs");
      try {
        const c = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
        if (c && c.ACETAL_PORT) process.stdout.write(String(c.ACETAL_PORT));
      } catch {}
    ' "$PROJECT_DIR/.runtime/local.json" 2>/dev/null || true)"
    if [ -n "$cfg_port" ]; then
      printf "%s" "$cfg_port"
      return 0
    fi
  fi
  printf "8090"
}

assert_not_pinned_for_cache_rewrite() {
  if [ -f "$PROJECT_DIR/.runtime/local-runtime.json" ]; then
    die "检测到当前工作区处于固定运行时保护模式 (.runtime/local-runtime.json)，拒绝执行破坏性缓存重写。"
  fi
}

port_in_use() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"$port" -sTCP:LISTEN -P -n >/dev/null 2>&1
    return $?
  fi
  (echo >/dev/tcp/127.0.0.1/"$port") >/dev/null 2>&1
}

docker_holding_port() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"$port" -sTCP:LISTEN -P -n 2>/dev/null | grep -qiE 'docker|com\.docke|vpnkit|orbstack'
    return $?
  fi
  return 1
}

clean_docker_stack() {
  banner "清理旧 Docker 部署（容器 / 网络 / 数据卷 / 镜像）" "Removing Legacy Docker Deployment"
  if ! command -v docker >/dev/null 2>&1; then
    warn_log "当前 PATH 中未找到 docker 命令，跳过 Docker 清理。"
    return 0
  fi
  info_log "停止并移除 Acetal Docker 容器、网络与数据卷..."
  if [ -f "$PROJECT_DIR/deploy/compose.yml" ] && [ -f "$PROJECT_DIR/deploy/.env" ]; then
    docker compose -f "$PROJECT_DIR/deploy/compose.yml" --env-file "$PROJECT_DIR/deploy/.env" down -v --remove-orphans >/dev/null 2>&1 || true
  fi
  docker rm -f acetal-edge-1 acetal-web-1 acetal-server-1 acetal-office-worker-1 acetal-database-1 >/dev/null 2>&1 || true
  docker volume rm -f acetal_postgres_data acetal_files_data >/dev/null 2>&1 || true
  docker network rm acetal_proxy acetal_default acetal_office-internal >/dev/null 2>&1 || true
  info_log "移除 5 个本地 Acetal Docker 镜像..."
  docker rmi -f acetal-database:18.6 acetal-office-worker acetal-server acetal-web acetal-edge >/dev/null 2>&1 || true
  rm -f "$PROJECT_DIR/deploy/.env" "$PROJECT_DIR/deploy/compose.custom.yml" "$PROJECT_DIR/.runtime/docker-install.log" "$PROJECT_DIR/.runtime/docker-build-rev"
  ok_log "旧 Docker 部署已彻底清理完成！"
}

clear_stale_runtime_lock() {
  local lock_file="$PROJECT_DIR/.runtime/local-runtime.lock"
  [ -f "$lock_file" ] || return 0
  if command -v node >/dev/null 2>&1; then
    local lock_status=""
    lock_status="$(node -e '
      const fs = require("node:fs");
      try {
        const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
        const pid = Number(data && data.pid);
        if (Number.isInteger(pid) && pid > 0) {
          try {
            process.kill(pid, 0);
            process.stdout.write(`ALIVE:${pid}`);
            process.exit(0);
          } catch {}
        }
      } catch {}
      process.stdout.write("STALE");
    ' "$lock_file" 2>/dev/null || printf "STALE")"
    if [[ "$lock_status" == ALIVE:* ]]; then
      die "检测到另一个运行时操作仍在执行 (${lock_status#ALIVE:})，请等待其完成后重试。"
    fi
  fi
  rm -f "$lock_file"
  ok_log "已清理上次中断遗留的运行时锁 (.runtime/local-runtime.lock)"
}

release_orphan_dev_ports() {
  local backend_port
  backend_port="$(resolve_backend_port)"
  check_docker_port_conflict
  if ! command -v lsof >/dev/null 2>&1; then
    return 0
  fi
  local port pids
  for port in 8010 8011 "$backend_port"; do
    if port_in_use "$port" && ! docker_holding_port "$port"; then
      pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null | tr '\n' ' ' | xargs || true)"
      if [ -n "$pids" ]; then
        warn_log "检测到端口 ${port} 存在未登记残留进程 (PID: ${pids})，正在清理..."
        # shellcheck disable=SC2086
        kill -TERM $pids >/dev/null 2>&1 || true
        local waited=0
        while port_in_use "$port" && [ "$waited" -lt 12 ]; do
          sleep 0.25
          waited=$((waited + 1))
        done
        if port_in_use "$port"; then
          pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null | tr '\n' ' ' | xargs || true)"
          if [ -n "$pids" ]; then
            # shellcheck disable=SC2086
            kill -KILL $pids >/dev/null 2>&1 || true
            sleep 0.5
          fi
        fi
        if port_in_use "$port"; then
          die "端口 ${port} 仍被进程占用且当前沙箱无权限终止，请在本机终端直接执行 bash dev.sh ${ACTION}。"
        fi
        ok_log "端口 ${port} 已释放"
      fi
    fi
  done
}

stop_all_cleanly() {
  (cd "$PROJECT_DIR" && node scripts/stop.mjs 2>/dev/null) || true
  release_orphan_dev_ports
  rm -f "$PROJECT_DIR/.runtime/processes.json"
  clear_stale_runtime_lock
}

ensure_local_prereqs() {
  command -v node >/dev/null 2>&1 || die "未检测到 Node.js，请先安装 Node.js >=26.15.1 <27。"
  if [ -n "${JAVA_HOME:-}" ] && [ -x "${JAVA_HOME}/bin/java" ]; then
    ok_log "JDK 就绪: ${JAVA_HOME}"
  elif command -v java >/dev/null 2>&1; then
    ok_log "JDK 就绪: $(command -v java)"
  else
    die "未检测到 JDK 25，请先安装 OpenJDK 25 (brew install openjdk@25)。"
  fi

  # 检查本机 PostgreSQL
  if ! port_in_use 5432; then
    warn_log "未检测到 127.0.0.1:5432 上的 PostgreSQL，尝试启动 Homebrew PostgreSQL..."
    if command -v brew >/dev/null 2>&1; then
      brew services start postgresql@18 >/dev/null 2>&1 \
        || brew services start postgresql@17 >/dev/null 2>&1 \
        || brew services start postgresql@16 >/dev/null 2>&1 \
        || brew services start postgresql >/dev/null 2>&1 || true
      sleep 2
    fi
    port_in_use 5432 || die "本地 PostgreSQL (5432) 未运行，请先启动 PostgreSQL 后再试。"
  fi
  ok_log "本地 PostgreSQL (5432) 运行正常"

  # 如果尚未初始化 .runtime/local.json，自动准备本地开发库
  if [ ! -f "$PROJECT_DIR/.runtime/local.json" ]; then
    info_log "首次开发启动：正在初始化本地开发数据库配置 (.runtime/local.json)..."
    (cd "$PROJECT_DIR" && node scripts/init-local.mjs)
  fi

  if [ ! -f "$PROJECT_DIR/apps/web/node_modules/@umijs/max/bin/max.js" ]; then
    info_log "检测到前端依赖尚未就绪，正在执行 pnpm install --frozen-lockfile..."
    (cd "$PROJECT_DIR" && pnpm install --frozen-lockfile)
  fi
}

check_docker_port_conflict() {
  if port_in_use 8010 && docker_holding_port 8010; then
    warn_log "检测到旧 Docker 部署仍占用端口 8010！"
    if [ -t 0 ]; then
      printf "%s? 是否立即停止并清理旧 Docker 容器以释放 8010 端口？%s [Y/n]: " "${C_YELLOW}${C_BOLD}" "${C_RESET}"
      local ans=""
      read -r ans
      ans="$(printf "%s" "$ans" | tr '[:upper:]' '[:lower:]')"
      if [ -z "$ans" ] || [ "$ans" = "y" ] || [ "$ans" = "yes" ]; then
        clean_docker_stack
        sleep 1
      else
        die "端口 8010 仍被 Docker 占用，请先执行 bash dev.sh clean-docker 或 bash install.sh stop。"
      fi
    else
      die "端口 8010 被 Docker 占用，请先执行 bash dev.sh clean-docker 或 bash install.sh stop。"
    fi
  fi
}

purge_all_caches() {
  assert_not_pinned_for_cache_rewrite
  info_log "清理前端 Umi / Mako / TypeScript 增量缓存（.umi、.runtime/web-dev、node_modules/.cache）..."
  rm -rf \
    "$PROJECT_DIR/apps/web/src/.umi" \
    "$PROJECT_DIR/apps/web/src/.umi-production" \
    "$PROJECT_DIR/apps/web/.umi" \
    "$PROJECT_DIR/apps/web/.umi-production" \
    "$PROJECT_DIR/apps/web/dist" \
    "$PROJECT_DIR/apps/web/tsconfig.tsbuildinfo" \
    "$PROJECT_DIR/apps/web/node_modules/.cache" \
    "$PROJECT_DIR/node_modules/.cache" \
    "$PROJECT_DIR/.runtime/web-dev"

  info_log "清理后端与 SDK 框架构建缓存（backend/target、framework/*/target、临时隔离 platform-server-*.jar）..."
  rm -rf "$PROJECT_DIR/backend/target" "$PROJECT_DIR/framework/target"
  if [ -d "$PROJECT_DIR/framework" ]; then
    find "$PROJECT_DIR/framework" -maxdepth 2 -type d -name target -exec rm -rf {} +
  fi
  rm -f \
    "$PROJECT_DIR"/.runtime/platform-server-*.jar \
    "$PROJECT_DIR/.runtime/build.log" \
    "$PROJECT_DIR/.runtime/backend.log" \
    "$PROJECT_DIR/.runtime/web.log"

  info_log "清理外部插件打包缓存与 PF4J 已加载副本（plugins/*/dist、dist/plugin-marketplace、.runtime/plugins/loaded）..."
  if [ "$INSTALLED_ONLY" -eq 0 ] && [ -d "$PROJECT_DIR/plugins" ]; then
    find "$PROJECT_DIR/plugins" -maxdepth 2 -type d -name dist -exec rm -rf {} +
  fi
  rm -rf \
    "$PROJECT_DIR/dist/plugin-marketplace" \
    "$PROJECT_DIR/.runtime/plugins/loaded"

  ok_log "全量缓存已清空（已保留 .runtime/local.json、.runtime/files、.runtime/backups 与 PostgreSQL 业务数据）"
}

resolve_installed_bundled_plugins() {
  (cd "$PROJECT_DIR" && node --input-type=module - <<'EOF'
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { readLocalRuntime } from "./scripts/local-runtime-config.mjs";
import { parseLocalPluginDatabaseConfig } from "./scripts/local-plugin-inventory.mjs";

const root = process.cwd();
const bootstrapFile = path.join(root, "plugins/bootstrap.json");
const bootstrap = existsSync(bootstrapFile) ? JSON.parse(readFileSync(bootstrapFile, "utf8")) : [];
const wanted = new Set(bootstrap);
try {
  const runtime = readLocalRuntime(root);
  const conn = parseLocalPluginDatabaseConfig(runtime.config);
  const env = { ...process.env, PGPASSWORD: conn.password };
  if (conn.sslmode) env.PGSSLMODE = conn.sslmode;
  const sql = `
    SELECT COALESCE(json_agg(DISTINCT id), '[]'::json)::text FROM (
      SELECT module_id AS id FROM public.platform_plugin_artifact
      UNION
      SELECT module_id AS id FROM public.platform_plugin_installation
    ) t WHERE to_regclass('public.platform_plugin_artifact') IS NOT NULL;
  `;
  const res = spawnSync(conn.psqlBin || "psql", [
    "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1",
    "--host", conn.host, "--port", String(conn.port),
    "--username", conn.user, "--dbname", conn.databaseName,
    "-c", sql,
  ], { encoding: "utf8", env });
  if (res.status === 0 && res.stdout.trim()) {
    for (const id of JSON.parse(res.stdout.trim())) wanted.add(id);
  }
} catch {}
const bundled = [...wanted].filter((id) => existsSync(path.join(root, "plugins", id, "plugin.json"))).sort();
process.stdout.write(bundled.join(" "));
EOF
  )
}

sync_plugin_runtime_cache() {
  info_log "正在同步常驻内置核心状态与外部扩展插件至运行时批准图..."
  (cd "$PROJECT_DIR" && node --input-type=module - <<'EOF'
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import zlib from "node:zlib";
import {
  readLocalRuntime,
  withLocalRuntimeLock,
} from "./scripts/local-runtime-config.mjs";
import {
  normalizePersistedPluginManifest,
  parseLocalPluginDatabaseConfig,
} from "./scripts/local-plugin-inventory.mjs";

const root = process.cwd();
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const BUILTIN_CORE_MODULES = [
  "authentication-console",
  "directory",
  "navigation-console",
  "profile-console",
  "site-console",
];
const BUILTIN_CORE_SET = new Set(BUILTIN_CORE_MODULES);

function flywayChecksum(filePath) {
  let content = readFileSync(filePath, "utf8");
  if (content.charCodeAt(0) === 0xfeff) content = content.slice(1);
  const lines = content.split(/\r\n|\r|\n/);
  if (/\r\n$|\r$|\n$/.test(content)) lines.pop();
  let crc = 0;
  for (const line of lines) {
    crc = zlib.crc32(Buffer.from(line, "utf8"), crc);
  }
  return crc | 0;
}

function sqlQuoteLiteral(value) {
  const tag = `acetal_${randomBytes(8).toString("hex")}`;
  return `$${tag}$${String(value)}$${tag}$`;
}

function toPersistedManifest(diskManifest) {
  const base = normalizePersistedPluginManifest(diskManifest);
  const rawRules = Array.isArray(diskManifest.apiRules) ? diskManifest.apiRules : [];
  return {
    ...base,
    apiRules: base.apiRules.map((rule, index) => ({
      ...rule,
      authorityScopes: rule.authorityScopes ?? {},
      pageReadOnly: rawRules[index]?.pageReadOnly === true,
    })),
  };
}

await withLocalRuntimeLock(root, "dev-refresh", async () => {
  const localRuntime = readLocalRuntime(root);
  if (localRuntime.pinned) {
    throw new Error("Pinned local runtime (.runtime/local-runtime.json) refuses automatic plugin digest rewrite.");
  }
  const config = localRuntime.config;
  const pluginsRoot =
    typeof config.ACETAL_PLUGINS_PATH === "string" && config.ACETAL_PLUGINS_PATH.trim()
      ? path.resolve(root, config.ACETAL_PLUGINS_PATH)
      : path.resolve(root, ".runtime", "plugins");
  const artifactsRoot = path.resolve(pluginsRoot, "artifacts");
  const loadedRoot = path.resolve(pluginsRoot, "loaded");

  rmSync(loadedRoot, { recursive: true, force: true });
  mkdirSync(loadedRoot, { recursive: true });
  mkdirSync(artifactsRoot, { recursive: true });

  const conn = parseLocalPluginDatabaseConfig(config);
  const runPsql = (sql) => {
    const env = { ...process.env, PGPASSWORD: conn.password };
    if (conn.sslmode) env.PGSSLMODE = conn.sslmode;
    const args = [
      "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1",
      "--host", conn.host,
      "--port", String(conn.port),
      "--username", conn.user,
      "--dbname", conn.databaseName,
      "-f", "-",
    ];
    let cmd = conn.psqlBin || "psql";
    let cmdArgs = args;
    if (conn.dockerContainer) {
      cmd = "docker";
      cmdArgs = ["exec", "-i", "-e", "PGPASSWORD"];
      if (conn.sslmode) cmdArgs.push("-e", "PGSSLMODE");
      cmdArgs.push(conn.dockerContainer, "psql", ...args);
    }
    const res = spawnSync(cmd, cmdArgs, {
      input: sql,
      encoding: "utf8",
      env,
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    if (res.error || res.status !== 0) {
      throw new Error(`PostgreSQL 同步失败: ${(res.stderr || res.error?.message || "").trim()}`);
    }
    return res.stdout.trim();
  };

  const schemaStateRaw = runPsql(`
    SELECT json_build_object(
      'hasFlywayHistory', to_regclass('public.flyway_schema_history') IS NOT NULL,
      'hasRoleAuthority', to_regclass('public.platform_role_authority') IS NOT NULL,
      'hasBootstrapTable', to_regclass('public.platform_plugin_bootstrap') IS NOT NULL,
      'hasNodeTable', to_regclass('public.platform_plugin_runtime_node') IS NOT NULL,
      'hasOperationTable', to_regclass('public.platform_plugin_operation') IS NOT NULL
    )::text;
  `);
  const schemaState = JSON.parse(schemaStateRaw);

  const mainSqlFile = path.join(root, "backend/src/main/resources/db/migration/main.sql");
  if (existsSync(mainSqlFile) && (schemaState.hasFlywayHistory || schemaState.hasRoleAuthority)) {
    const expectedChecksum = flywayChecksum(mainSqlFile);
    const currentChecksumRaw = schemaState.hasFlywayHistory
      ? runPsql(`
          SELECT COALESCE(
            (SELECT checksum::text FROM public.flyway_schema_history WHERE version = '1' AND success ORDER BY installed_rank DESC LIMIT 1),
            ''
          );
        `)
      : "";
    const repairLines = ["BEGIN;"];
    let checksumUpdated = false;
    if (currentChecksumRaw !== "" && Number(currentChecksumRaw) !== expectedChecksum) {
      repairLines.push(
        `UPDATE public.flyway_schema_history SET checksum = ${expectedChecksum} WHERE version = '1' AND success AND checksum IS DISTINCT FROM ${expectedChecksum};`,
      );
      checksumUpdated = true;
    }
    if (schemaState.hasRoleAuthority) {
      const mainSqlContent = readFileSync(mainSqlFile, "utf8");
      const adminId = "00000000-0000-0000-0000-000000000052";
      const seedPerms = [
        ...new Set(
          [...mainSqlContent.matchAll(/\('00000000-0000-0000-0000-000000000052',\s*'([^']+)'\)/g)].map((m) => m[1]),
        ),
      ];
      if (seedPerms.length > 0) {
        const valuesSql = seedPerms
          .map((perm) => `('${adminId}', ${sqlQuoteLiteral(perm)})`)
          .join(", ");
        repairLines.push(
          `INSERT INTO public.platform_role_authority (role_id, authority) VALUES ${valuesSql} ON CONFLICT DO NOTHING;`,
        );
        repairLines.push(
          `DELETE FROM public.platform_role_authority WHERE role_id = '${adminId}' AND authority IN ('platform:security:captcha-access', 'platform:security:captcha-update') AND (to_regclass('public.platform_plugin_installation') IS NULL OR NOT EXISTS (SELECT 1 FROM public.platform_plugin_installation WHERE module_id = 'captcha' AND installed = true));`,
        );
      }
    }
    repairLines.push("COMMIT;");
    runPsql(repairLines.join("\n"));
    if (checksumUpdated) {
      console.log(
        `  ✓ 已自动对齐单基线 main.sql Flyway 校验和 (${currentChecksumRaw} -> ${expectedChecksum}) 并补齐管理员 53 项内置权限种子`,
      );
    }
  }
  if (!schemaState.hasBootstrapTable) {
    rmSync(artifactsRoot, { recursive: true, force: true });
    mkdirSync(artifactsRoot, { recursive: true });
    console.log("  ✓ 数据库尚未执行首次迁移，已清空插件运行时目录（将在启动时自动初始化）");
    return;
  }

  const builtinIdsSql = BUILTIN_CORE_MODULES.map((id) => sqlQuoteLiteral(id)).join(", ");
  let cleanupSql = "BEGIN;\n";
  if (schemaState.hasNodeTable) {
    cleanupSql += "DELETE FROM public.platform_plugin_runtime_node;\n";
  }
  if (schemaState.hasOperationTable) {
    cleanupSql += `
      UPDATE public.platform_plugin_operation
         SET status = 'FAILED',
             error_code = 'pluginOperationInterrupted',
             step = 'cleared on local dev refresh',
             lease_expires_at = NULL,
             updated_at = now()
       WHERE status IN ('QUEUED', 'RUNNING');
    `;
  }
  // 清理已静态内置到宿主的 5 个常驻核心模块的旧 PF4J 插件表记录
  cleanupSql += `DELETE FROM public.platform_plugin_installation WHERE module_id IN (${builtinIdsSql});\n`;
  cleanupSql += `DELETE FROM public.platform_plugin_artifact WHERE module_id IN (${builtinIdsSql});\n`;
  cleanupSql += `DELETE FROM public.platform_module_state WHERE module_id IN (${builtinIdsSql});\n`;
  cleanupSql += `INSERT INTO public.platform_plugin_bootstrap (id) VALUES (1) ON CONFLICT (id) DO NOTHING;\n`;
  cleanupSql += "COMMIT;\n";
  runPsql(cleanupSql);

  const dbSnapshot = JSON.parse(runPsql(`
    SELECT json_build_object(
      'artifacts', COALESCE((
        SELECT json_agg(row_to_json(a) ORDER BY a.module_id)
        FROM (SELECT module_id, version, digest FROM public.platform_plugin_artifact) a
      ), '[]'::json),
      'installations', COALESCE((
        SELECT json_agg(row_to_json(i) ORDER BY i.module_id)
        FROM (SELECT module_id, digest, installed, explicit_install FROM public.platform_plugin_installation) i
      ), '[]'::json)
    )::text;
  `));

  const bootstrapFile = path.join(root, "plugins/bootstrap.json");
  const bootstrapIds = (existsSync(bootstrapFile) ? JSON.parse(readFileSync(bootstrapFile, "utf8")) : [])
    .filter((id) => !BUILTIN_CORE_SET.has(id));
  const bootstrapSet = new Set(bootstrapIds);
  const existingInstallMap = new Map(dbSnapshot.installations.map((row) => [row.module_id, row]));
  const targetIds = new Set(
    [
      ...bootstrapIds,
      ...dbSnapshot.artifacts.map((row) => row.module_id),
      ...dbSnapshot.installations.map((row) => row.module_id),
    ].filter((id) => !BUILTIN_CORE_SET.has(id)),
  );

  const queue = [...targetIds];
  while (queue.length > 0) {
    const id = queue.shift();
    const manifestFile = path.join(root, "plugins", id, "plugin.json");
    if (!existsSync(manifestFile)) continue;
    const descriptor = JSON.parse(readFileSync(manifestFile, "utf8"));
    for (const dep of descriptor.dependencies || []) {
      const depId = typeof dep === "string" ? dep : dep?.id;
      if (
        depId &&
        !BUILTIN_CORE_SET.has(depId) &&
        existsSync(path.join(root, "plugins", depId, "plugin.json")) &&
        !targetIds.has(depId)
      ) {
        targetIds.add(depId);
        queue.push(depId);
      }
    }
  }

  const bundledRecords = [];
  const externalKeepDigests = new Set();
  const orphanedExternalModules = new Set();
  const orphanedExternalDigests = new Set();

  for (const id of [...targetIds].sort()) {
    const manifestFile = path.join(root, "plugins", id, "plugin.json");
    if (!existsSync(manifestFile)) {
      const instRow = existingInstallMap.get(id);
      for (const row of dbSnapshot.artifacts) {
        if (row.module_id !== id) continue;
        if (existsSync(path.join(artifactsRoot, row.digest, "plugin.json"))) {
          externalKeepDigests.add(row.digest);
        } else {
          orphanedExternalDigests.add(row.digest);
        }
      }
      if (
        instRow &&
        (!instRow.digest || !existsSync(path.join(artifactsRoot, instRow.digest, "plugin.json")))
      ) {
        orphanedExternalModules.add(id);
      }
      continue;
    }
    const descriptor = JSON.parse(readFileSync(manifestFile, "utf8"));
    const archivePath = path.join(root, "plugins", id, "dist", `${id}-${descriptor.version}.acetal-plugin.zip`);
    if (!existsSync(archivePath)) {
      throw new Error(`缺少已编译的插件归档包: ${path.relative(root, archivePath)}`);
    }
    const digest = sha256(readFileSync(archivePath));
    const tempDir = path.join(artifactsRoot, `.refresh-${id}-${process.pid}`);
    const destDir = path.join(artifactsRoot, digest);
    rmSync(tempDir, { recursive: true, force: true });
    mkdirSync(tempDir, { recursive: true });
    const unzipRes = spawnSync("unzip", ["-q", archivePath, "-d", tempDir], { encoding: "utf8" });
    if (unzipRes.status !== 0) {
      rmSync(tempDir, { recursive: true, force: true });
      throw new Error(`解包插件 ${id} 失败: ${unzipRes.stderr}`);
    }
    const diskManifest = JSON.parse(readFileSync(path.join(tempDir, "plugin.json"), "utf8"));
    for (const [relFile, fileDigest] of Object.entries(diskManifest.files || {})) {
      const actual = sha256(readFileSync(path.join(tempDir, relFile)));
      if (actual !== fileDigest) {
        rmSync(tempDir, { recursive: true, force: true });
        throw new Error(`插件 ${id} 内部文件摘要不一致: ${relFile}`);
      }
    }
    rmSync(destDir, { recursive: true, force: true });
    renameSync(tempDir, destDir);

    const prevInst = existingInstallMap.get(id);
    const isBootstrapped = bootstrapSet.has(id);
    const hasInstallationRow = isBootstrapped || Boolean(prevInst);
    const installed = isBootstrapped ? true : Boolean(prevInst?.installed);
    const explicitInstall = isBootstrapped ? true : Boolean(prevInst?.explicit_install);

    bundledRecords.push({
      id,
      version: descriptor.version,
      digest,
      manifestJson: JSON.stringify(toPersistedManifest(diskManifest)),
      isBootstrapped,
      hasInstallationRow,
      installed,
      explicitInstall,
    });
  }

  const keepDigests = new Set([
    ...bundledRecords.map((r) => r.digest),
    ...externalKeepDigests,
  ]);
  let prunedDirs = 0;
  for (const entry of readdirSync(artifactsRoot, { withFileTypes: true })) {
    if (!keepDigests.has(entry.name)) {
      rmSync(path.join(artifactsRoot, entry.name), { recursive: true, force: true });
      prunedDirs += 1;
    }
  }

  if (bundledRecords.length > 0 || orphanedExternalModules.size > 0 || orphanedExternalDigests.size > 0) {
    const txLines = ["BEGIN;"];
    if (orphanedExternalModules.size > 0) {
      const orphanModSql = [...orphanedExternalModules].map((id) => sqlQuoteLiteral(id)).join(", ");
      txLines.push(`DELETE FROM public.platform_plugin_installation WHERE module_id IN (${orphanModSql});`);
      txLines.push(`UPDATE public.platform_module_state SET enabled = false, suspended_by_dependency = false WHERE module_id IN (${orphanModSql});`);
    }
    if (orphanedExternalDigests.size > 0) {
      const orphanDigSql = [...orphanedExternalDigests].map((d) => sqlQuoteLiteral(d)).join(", ");
      txLines.push(`DELETE FROM public.platform_plugin_installation WHERE digest IN (${orphanDigSql});`);
      txLines.push(`DELETE FROM public.platform_plugin_artifact WHERE digest IN (${orphanDigSql});`);
    }
    if (bundledRecords.length > 0) {
      const idListSql = bundledRecords.map((r) => sqlQuoteLiteral(r.id)).join(", ");
      txLines.push(`DELETE FROM public.platform_plugin_installation WHERE module_id IN (${idListSql});`);
      txLines.push(`DELETE FROM public.platform_plugin_artifact WHERE module_id IN (${idListSql});`);
      for (const rec of bundledRecords) {
        txLines.push(
          `INSERT INTO public.platform_plugin_artifact (digest, module_id, version, manifest) VALUES (${sqlQuoteLiteral(rec.digest)}, ${sqlQuoteLiteral(rec.id)}, ${sqlQuoteLiteral(rec.version)}, CAST(${sqlQuoteLiteral(rec.manifestJson)} AS jsonb));`,
        );
        if (rec.hasInstallationRow) {
          txLines.push(
            `INSERT INTO public.platform_plugin_installation (module_id, digest, installed, explicit_install, updated_at) VALUES (${sqlQuoteLiteral(rec.id)}, ${sqlQuoteLiteral(rec.digest)}, ${rec.installed ? "true" : "false"}, ${rec.explicitInstall ? "true" : "false"}, now());`,
          );
        }
        if (rec.isBootstrapped) {
          txLines.push(
            `INSERT INTO public.platform_module_state (id, module_id, enabled, version, suspended_by_dependency) VALUES (gen_random_uuid(), ${sqlQuoteLiteral(rec.id)}, true, 1, false) ON CONFLICT (module_id) DO NOTHING;`,
          );
        }
      }
    }
    txLines.push("COMMIT;");
    runPsql(txLines.join("\n"));
    if (orphanedExternalModules.size > 0 || orphanedExternalDigests.size > 0) {
      console.log(
        `  ! 已自动清理本地缺失制品目录的外部插件残留记录 (模块: ${orphanedExternalModules.size}, 制品: ${orphanedExternalDigests.size})`,
      );
    }
  }

  const graphParts = JSON.parse(runPsql(`
    SELECT json_build_object(
      'artifacts', COALESCE((SELECT jsonb_agg(jsonb_build_array(module_id, version, digest) ORDER BY module_id, version, digest) FROM public.platform_plugin_artifact), '[]'::jsonb)::text,
      'installations', COALESCE((SELECT jsonb_agg(jsonb_build_array(module_id, digest, installed, explicit_install) ORDER BY module_id) FROM public.platform_plugin_installation), '[]'::jsonb)::text,
      'moduleStates', COALESCE((SELECT jsonb_agg(jsonb_build_array(module_id, enabled, version) ORDER BY module_id) FROM public.platform_module_state), '[]'::jsonb)::text
    )::text;
  `));
  const graphRevision = sha256(
    Buffer.from(
      JSON.stringify({
        artifacts: graphParts.artifacts,
        installations: graphParts.installations,
        moduleStates: graphParts.moduleStates,
      }),
      "utf8",
    ),
  );
  runPsql(`
    INSERT INTO public.platform_plugin_graph_approval (id, graph_revision, approved_at, approved_by)
    VALUES (1, ${sqlQuoteLiteral(graphRevision)}, now(), 'dev-refresh')
    ON CONFLICT (id) DO UPDATE
      SET graph_revision = EXCLUDED.graph_revision,
          approved_at = now(),
          approved_by = EXCLUDED.approved_by;
  `);

  console.log(
    `  ✓ 常驻核心已静态内置（当前外部扩展插件 ${bundledRecords.length + externalKeepDigests.size} 个），清理 ${prunedDirs} 个旧制品目录 (graph=${graphRevision.slice(0, 12)}...)`,
  );
});
EOF
  )
}

build_all_artifacts() {
  ensure_local_prereqs

  info_log "预生成前端 Umi 路由/插件类型与 PDF.js 静态资源缓存 (max setup)..."
  (cd "$PROJECT_DIR/apps/web" && NODE_ENV=development node ./node_modules/@umijs/max/bin/max.js setup)
  ok_log "前端 Umi 开发缓存已全新重建"

  if [ "$INSTALLED_ONLY" -eq 1 ]; then
    local target_plugins=""
    target_plugins="$(resolve_installed_bundled_plugins)"
    if [ -n "$target_plugins" ]; then
      info_log "编译 SDK 框架与当前已注册仓库内插件包 (${target_plugins})..."
      # shellcheck disable=SC2086
      (cd "$PROJECT_DIR" && node scripts/build-plugins.mjs $target_plugins)
    else
      info_log "编译 SDK 框架与插件隔离类路径 (常驻核心已内置，无额外已安装仓库插件)..."
      (cd "$PROJECT_DIR" && node scripts/build-plugins.mjs --core-only)
    fi
  else
    info_log "全量重新编译 SDK 框架与全部仓库内扩展插件包 (build-plugins.mjs)..."
    (cd "$PROJECT_DIR" && node scripts/build-plugins.mjs)
  fi
  info_log "同步更新 plugins/approved-graph.json 锁定摘要..."
  (cd "$PROJECT_DIR" && node scripts/plugin-runtime-lock.mjs --core-only plugins/approved-graph.json)
  ok_log "插件框架与归档包已全新构建完成"

  info_log "全量全新编译宿主后端 JAR（含 5 个常驻内置核心模块）..."
  (cd "$PROJECT_DIR" && ./backend/mvnw -f framework/pom.xml -B -DskipTests install && ./backend/mvnw -f backend/pom.xml -B -Dmaven.test.skip=true clean package)
  ok_log "宿主后端 JAR 已全新编译完成"
}

rebuild_all_caches() {
  build_all_artifacts
  sync_plugin_runtime_cache
}

start_dev() {
  local skip_banner="${1:-0}"
  if [ "$skip_banner" -eq 0 ]; then
    banner "Acetal 开发者模式一键启动 (实时热更新 HMR)" "Acetal Developer Mode (Instant Hot Reload)"
  fi
  ensure_local_prereqs
  check_docker_port_conflict
  clear_stale_runtime_lock

  # 强制以开发模式启动（严禁 ACETAL_WEB_MODE=production，且允许自由装卸可选扩展插件）
  unset ACETAL_WEB_MODE || true
  export ACETAL_PLUGINS_FIXED_GRAPH="${ACETAL_PLUGINS_FIXED_GRAPH:-false}"

  # 若传了 --no-office-worker，或未启动 Docker 且未指定外部 Office Worker，自动跳过 Docker 文档预览容器
  local _ow_proto="http"
  local _ow_host="127.0.0.1"
  if [ "$NO_OFFICE_WORKER" -eq 1 ]; then
    info_log "已指定 --no-office-worker，跳过 Office 文档预览容器。"
    export ACETAL_OFFICE_WORKER_URL="${_ow_proto}://${_ow_host}:18091"
    export ACETAL_OFFICE_WORKER_TOKEN="dev-local-office-worker-disabled"
  elif [ -z "${ACETAL_OFFICE_WORKER_URL:-}" ] && { ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; }; then
    warn_log "未检测到运行中的 Docker，将跳过 Office 文档预览容器，直接以纯本地模式启动后端 + 前端热更新。"
    export ACETAL_OFFICE_WORKER_URL="${_ow_proto}://${_ow_host}:18091"
    export ACETAL_OFFICE_WORKER_TOKEN="dev-local-office-worker-disabled"
  fi

  info_log "正在拉起全部开发服务（后端 API + 前端 Umi/Mako 实时热更新）..."
  (cd "$PROJECT_DIR" && node scripts/start.mjs)

  printf "\n%s  开发热更新与刷新说明 (Dev & Refresh Tips):%s\n" "${C_GREEN}${C_BOLD}" "${C_RESET}"
  printf "    • 修改 %sapps/web/src/**%s（CSS / TSX / 多语言文案）保存后浏览器自动热更新，无需重启。\n" "${C_CYAN}" "${C_RESET}"
  printf "    • 改了后端 / 插件 / 遇到奇怪报错：%sbash dev.sh refresh%s（全量清缓存 + 重建缓存 + 同步插件摘要 + 拉起）。\n" "${C_CYAN}" "${C_RESET}"
  printf "    • 仅快速刷新核心与已装插件：%sbash dev.sh refresh --installed-only%s\n" "${C_CYAN}" "${C_RESET}"
  printf "    • 查看实时日志：%sbash dev.sh logs web%s 或 %sbash dev.sh logs backend%s\n" "${C_CYAN}" "${C_RESET}" "${C_CYAN}" "${C_RESET}"
  printf "    • 停止开发服务：%sbash dev.sh stop%s\n\n" "${C_CYAN}" "${C_RESET}"
}

refresh_dev() {
  local refresh_start
  refresh_start="$(date +%s)"
  banner "Acetal 本地部署全量清缓存 + 重建 + 重启" "Full Cache Purge, Rebuild & Clean Restart"
  assert_not_pinned_for_cache_rewrite

  phase_log "1/4" "停止运行中服务并释放残留端口与死锁..."
  stop_all_cleanly

  phase_log "2/4" "清空全量前端 / 后端 / 框架 / 插件缓存..."
  purge_all_caches

  phase_log "3/4" "重新生成全部缓存、编译产物并同步插件运行时摘要..."
  rebuild_all_caches

  phase_log "4/4" "拉起后端与前端服务并执行就绪与静态资源校验..."
  start_dev 1

  local elapsed=$(( $(date +%s) - refresh_start ))
  ok_log "全量清缓存 + 重建 + 启动全部完成（总耗时 ${elapsed}s）"
}

rebuild_all_clean_slate() {
  local rebuild_start
  rebuild_start="$(date +%s)"
  banner "Acetal 彻底删旧 + 全量从零重建（清空旧库 / 旧 .runtime / 全量缓存）" "Clean-Slate Full Wipe & Rebuild from Zero"
  ensure_local_prereqs
  INSTALLED_ONLY=0

  phase_log "1/5" "停止运行中服务并释放残留端口..."
  stop_all_cleanly

  phase_log "2/5" "彻底删除旧数据库（全部 lumira* / acetal*）、旧角色与整个 .runtime 历史目录..."
  local psql_bin="${PSQL_BIN:-psql}"
  local pg_host="${PGHOST:-127.0.0.1}"
  local pg_port="${PGPORT:-5432}"
  local old_dbs=""
  old_dbs="$("$psql_bin" -X -h "$pg_host" -p "$pg_port" -d postgres -At -v ON_ERROR_STOP=1 -c "SELECT datname FROM pg_database WHERE datistemplate = false AND datname ~ '^(lumira|acetal)(_|\$)';" || true)"
  if [ -n "$old_dbs" ]; then
    while IFS= read -r db_name; do
      [ -n "$db_name" ] || continue
      local escaped_db="${db_name//\"/\"\"}"
      info_log "删除旧数据库: ${db_name}"
      "$psql_bin" -X -h "$pg_host" -p "$pg_port" -d postgres -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS \"${escaped_db}\" WITH (FORCE);"
    done <<< "$old_dbs"
  fi
  "$psql_bin" -X -h "$pg_host" -p "$pg_port" -d postgres -v ON_ERROR_STOP=1 -q <<'SQL'
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname ~ '^(lumira|acetal)(_|$)' LOOP
    EXECUTE format('DROP OWNED BY %I CASCADE', r.rolname);
    EXECUTE format('DROP ROLE %I', r.rolname);
  END LOOP;
END $$;
SQL
  rm -rf "$PROJECT_DIR/.runtime"
  ok_log "已彻底删除全部旧 PostgreSQL 数据库/角色（lumira* & acetal*）与整个 .runtime 目录"

  phase_log "3/5" "清空全量前端 / 后端 / 框架 / 插件缓存并创建全新 acetal 数据库..."
  purge_all_caches
  (cd "$PROJECT_DIR" && node scripts/init-local.mjs)
  ok_log "全新 acetal 数据库与 .runtime/local.json 已创建完成"

  phase_log "4/5" "重新编译全部前端缓存、插件框架与宿主后端 JAR..."
  rebuild_all_caches

  phase_log "5/5" "拉起全新后端与前端服务并执行就绪校验..."
  start_dev 1

  local elapsed=$(( $(date +%s) - rebuild_start ))
  ok_log "彻底删旧 + 从零全量重建并启动完成（总耗时 ${elapsed}s）"
  info_log "查看全新初始管理员引导密码: jq -r .ACETAL_BOOTSTRAP_PASSWORD .runtime/local.json"
}

case "$ACTION" in
  start|up)
    start_dev
    ;;
  stop|down)
    stop_all_cleanly
    ;;
  restart)
    stop_all_cleanly
    rm -f "$PROJECT_DIR"/.runtime/platform-server-*.jar
    if [ ! -f "$PROJECT_DIR/.runtime/local-runtime.json" ]; then
      sync_plugin_runtime_cache
    fi
    start_dev
    ;;
  refresh|reload|clean-start)
    refresh_dev
    ;;
  rebuild|reset-all)
    rebuild_all_clean_slate
    ;;
  build-cache)
    banner "重建全部前端 / 插件 / 后端缓存产物" "Rebuilding All Frontend, Plugin & Backend Artifacts"
    build_all_artifacts
    ;;
  clean|clean-cache)
    banner "停止服务并清空全部本地构建与运行缓存" "Stopping Services & Purging Local Caches"
    stop_all_cleanly
    purge_all_caches
    ;;
  status)
    (cd "$PROJECT_DIR" && node scripts/status.mjs)
    ;;
  logs)
    LOG_FILE="$PROJECT_DIR/.runtime/${LOG_TARGET}.log"
    [ -f "$LOG_FILE" ] || die "日志文件不存在: ${LOG_FILE}（可选: web | backend | office-worker | build）"
    info_log "正在实时追踪日志: ${LOG_FILE}（按 Ctrl+C 退出）"
    tail -n 100 -f "$LOG_FILE"
    ;;
  clean-docker)
    clean_docker_stack
    ;;
  *)
    die "未知命令: ${ACTION}（支持: refresh | rebuild | clean | start | stop | restart | status | logs [web|backend|office-worker|build] | clean-docker）"
    ;;
esac
