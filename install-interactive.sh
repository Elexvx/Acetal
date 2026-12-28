#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Acetal 交互安装版 (Interactive Installer)
# ------------------------------------------------------------------------------
# 适用于需要自定义数据库名、连接外部 PostgreSQL、指定端口/监听地址、自定义
# 管理员密码的部署场景。不会修改原始 deploy/compose.yml。
#
# 用法 / Usage:
#   bash install-interactive.sh            # 交互式配置并安装启动
#   bash install-interactive.sh start      # 使用已保存配置启动
#   bash install-interactive.sh stop       # 停止服务（保留数据）
#   bash install-interactive.sh restart    # 重启服务
#   bash install-interactive.sh status     # 查看状态
#   bash install-interactive.sh logs       # 查看日志
#   bash install-interactive.sh clean      # 清理容器、网络、数据卷与自定义配置
#   bash install-interactive.sh clean-all  # 彻底清理（含本地镜像）
# ==============================================================================

export PATH="/opt/homebrew/bin:/usr/local/bin:/Applications/Docker.app/Contents/Resources/bin:$HOME/.orbstack/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$SCRIPT_DIR"
ACTION="${1:-wizard}"
OS_NAME="$(uname -s)"
LINE="================================================================"

ENV_FILE="$PROJECT_DIR/deploy/.env"
CUSTOM_COMPOSE="$PROJECT_DIR/deploy/compose.custom.yml"
INSTALL_LOG="$PROJECT_DIR/.runtime/docker-interactive-install.log"

if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then
  C_RESET="$(printf '\033[0m')"
  C_BOLD="$(printf '\033[1m')"
  C_DIM="$(printf '\033[2m')"
  C_RED="$(printf '\033[31m')"
  C_GREEN="$(printf '\033[32m')"
  C_YELLOW="$(printf '\033[33m')"
  C_BLUE="$(printf '\033[34m')"
  C_CYAN="$(printf '\033[36m')"
else
  C_RESET="" C_BOLD="" C_DIM="" C_RED="" C_GREEN="" C_YELLOW="" C_BLUE="" C_CYAN=""
fi

SUDO_CMD=""
if [ "$(id -u)" -ne 0 ] && command -v sudo >/dev/null 2>&1; then
  case "$OS_NAME" in
    MINGW*|MSYS*|CYGWIN*) ;;
    *) SUDO_CMD="sudo" ;;
  esac
fi

DOCKER_CMD="docker"

banner() {
  printf "\n%s%s%s\n" "${C_CYAN}${C_BOLD}" "$LINE" "${C_RESET}"
  printf "%s  %s%s\n" "${C_CYAN}${C_BOLD}" "$1" "${C_RESET}"
  printf "%s  %s%s\n" "${C_CYAN}" "$2" "${C_RESET}"
  printf "%s%s%s\n" "${C_CYAN}${C_BOLD}" "$LINE" "${C_RESET}"
}

ok_log()   { printf "%s  ✓ %s%s\n" "${C_GREEN}" "$1" "${C_RESET}"; }
info_log() { printf "%s  -> %s%s\n" "${C_YELLOW}" "$1" "${C_RESET}"; }
warn_log() { printf "%s  ! %s%s\n" "${C_YELLOW}${C_BOLD}" "$1" "${C_RESET}"; }
die()      { printf "\n%s✗ %s%s\n" "${C_RED}${C_BOLD}" "$1" "${C_RESET}" >&2; exit 1; }

rand_hex() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$1"
  else
    od -An -tx1 -N "$1" /dev/urandom | tr -d ' \n'
  fi
}

rand_base64_32() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 32 | tr -d '\n'
  else
    head -c 32 /dev/urandom | base64 | tr -d '\n'
  fi
}

ensure_docker_ready() {
  if ! command -v docker >/dev/null 2>&1; then
    die "未检测到 Docker，请先安装 Docker Desktop（macOS/Windows）或 Docker Engine（Linux）后再运行。"
  fi
  if docker info >/dev/null 2>&1; then
    DOCKER_CMD="docker"
  elif [ -n "$SUDO_CMD" ] && $SUDO_CMD docker info >/dev/null 2>&1; then
    DOCKER_CMD="$SUDO_CMD docker"
  else
    die "Docker 服务未运行，请先启动 Docker Desktop 或执行 sudo systemctl start docker。"
  fi
  if ! $DOCKER_CMD compose version >/dev/null 2>&1; then
    die "未检测到 Docker Compose v2，请升级 Docker 后重试。"
  fi
}

port_in_use() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"$port" -sTCP:LISTEN -P -n >/dev/null 2>&1
    return $?
  fi
  if command -v nc >/dev/null 2>&1; then
    nc -z 127.0.0.1 "$port" >/dev/null 2>&1
    return $?
  fi
  (echo >/dev/tcp/127.0.0.1/"$port") >/dev/null 2>&1
}

read_env_value() {
  local file="$1" key="$2" fallback="${3:-}"
  if [ ! -f "$file" ]; then
    printf "%s" "$fallback"
    return
  fi
  local val
  val="$(grep -E "^${key}=" "$file" | tail -n 1 | cut -d= -f2- | tr -d '\r' || true)"
  if [ -n "$val" ]; then printf "%s" "$val"; else printf "%s" "$fallback"; fi
}

compose_exec() {
  local args=(-f "$PROJECT_DIR/deploy/compose.yml")
  if [ -f "$CUSTOM_COMPOSE" ]; then
    args+=(-f "$CUSTOM_COMPOSE")
  fi
  args+=(--env-file "$ENV_FILE")
  $DOCKER_CMD compose "${args[@]}" "$@"
}

prompt_input() {
  local prompt_text="$1"
  local default_val="$2"
  local answer=""
  printf "%s? %s%s [%s%s%s]: " "${C_BLUE}${C_BOLD}" "$prompt_text" "${C_RESET}" "${C_CYAN}" "$default_val" "${C_RESET}" >&2
  read -r answer
  if [ -z "$answer" ]; then
    printf "%s" "$default_val"
  else
    printf "%s" "$answer"
  fi
}

prompt_secret() {
  local prompt_text="$1"
  local hint="$2"
  local answer=""
  printf "%s? %s%s (%s): " "${C_BLUE}${C_BOLD}" "$prompt_text" "${C_RESET}" "$hint" >&2
  read -r -s answer
  printf "\n" >&2
  printf "%s" "$answer"
}

prompt_yes_no() {
  local prompt_text="$1"
  local default_yn="$2" # y or n
  local hint="y/N"
  [ "$default_yn" = "y" ] && hint="Y/n"
  local answer=""
  printf "%s? %s%s [%s]: " "${C_BLUE}${C_BOLD}" "$prompt_text" "${C_RESET}" "$hint" >&2
  read -r answer
  answer="$(printf "%s" "$answer" | tr '[:upper:]' '[:lower:]')"
  if [ -z "$answer" ]; then
    answer="$default_yn"
  fi
  [ "$answer" = "y" ] || [ "$answer" = "yes" ]
}

validate_pg_ident() {
  printf "%s" "$1" | grep -Eq '^[a-zA-Z_][a-zA-Z0-9_]{0,62}$'
}

validate_port() {
  printf "%s" "$1" | grep -Eq '^[0-9]+$' && [ "$1" -ge 1 ] && [ "$1" -le 65535 ]
}

# --- Management subcommands ---
case "$ACTION" in
  stop|down)
    ensure_docker_ready
    info_log "正在停止 Acetal 服务（保留数据卷）..."
    compose_exec stop
    ok_log "已停止所有 Acetal 容器。"
    exit 0
    ;;
  status)
    ensure_docker_ready
    banner "Acetal 运行状态 (交互安装版)" "Acetal Status (Interactive)"
    compose_exec ps
    PORT_VAL="$(read_env_value "$ENV_FILE" "ACETAL_HTTP_PORT" "8010")"
    printf "\n  访问地址: %shttp://127.0.0.1:%s/user/login%s\n\n" "${C_CYAN}${C_BOLD}" "$PORT_VAL" "${C_RESET}"
    exit 0
    ;;
  logs)
    ensure_docker_ready
    shift || true
    compose_exec logs -f --tail=100 "$@"
    exit 0
    ;;
  restart)
    ensure_docker_ready
    info_log "正在重启 Acetal 服务..."
    compose_exec restart
    ok_log "重启完成。"
    exit 0
    ;;
  start|up)
    ensure_docker_ready
    [ -f "$ENV_FILE" ] || die "未找到 deploy/.env，请先运行 bash install-interactive.sh 完成交互配置。"
    info_log "正在按已保存配置启动 Acetal..."
    if [ "$(read_env_value "$ENV_FILE" "ACETAL_DB_MODE" "embedded")" = "external" ]; then
      compose_exec up -d --no-deps --remove-orphans office-worker server web edge
    else
      compose_exec up -d --remove-orphans
    fi
    ok_log "服务已启动，运行 bash install-interactive.sh status 查看状态。"
    exit 0
    ;;
  clean|clean-all)
    ensure_docker_ready
    banner "清理 Acetal Docker 环境与自定义配置" "Cleaning Acetal Docker Environment"
    if [ -f "$ENV_FILE" ]; then
      compose_exec down -v --remove-orphans >/dev/null 2>&1 || true
    fi
    $DOCKER_CMD rm -f acetal-edge-1 acetal-web-1 acetal-server-1 acetal-office-worker-1 acetal-database-1 >/dev/null 2>&1 || true
    $DOCKER_CMD volume rm -f acetal_postgres_data acetal_files_data >/dev/null 2>&1 || true
    $DOCKER_CMD network rm acetal_proxy acetal_default acetal_office-internal >/dev/null 2>&1 || true
    if [ "$ACTION" = "clean-all" ]; then
      info_log "正在删除本地 5 个 Acetal Docker 镜像..."
      $DOCKER_CMD rmi -f acetal-database:18.6 acetal-office-worker acetal-server acetal-web acetal-edge >/dev/null 2>&1 || true
    fi
    rm -f "$ENV_FILE" "$CUSTOM_COMPOSE" "$INSTALL_LOG" "$PROJECT_DIR/.runtime/docker-build-rev"
    ok_log "清理完成。"
    exit 0
    ;;
  wizard) ;;
  *)
    die "未知参数: ${ACTION}（支持: wizard/默认 | start | stop | restart | status | logs | clean | clean-all）"
    ;;
esac

# --- Interactive Wizard ---
[ -f "$PROJECT_DIR/deploy/compose.yml" ] || die "未找到 deploy/compose.yml，请在 acetal 根目录执行。"
ensure_docker_ready

banner "Acetal 交互式安装向导" "Acetal Interactive Installer"
printf "%s  说明：直接回车可使用方括号 [默认值]；本向导不会改动你的任何业务源码。%s\n\n" "${C_DIM}" "${C_RESET}"

# 1. Database mode
printf "%s[1/4] 数据库配置%s\n" "${C_BOLD}" "${C_RESET}"
printf "  1) 内置 Docker PostgreSQL 18.6（自动建库建角色，推荐）\n"
printf "  2) 连接已有外部 PostgreSQL 数据库（例如本机或独立数据库服务器）\n"
DB_CHOICE="$(prompt_input "请选择数据库方式 (1 或 2)" "1")"

DB_MODE="embedded"
DB_HOST="database"
DB_PORT="5432"
DB_NAME="acetal"
DB_APP_USER="acetal"
DB_MIGRATION_USER="acetal_migrator"
DB_BOOTSTRAP_PW="$(rand_hex 20)"
DB_APP_PW="$(rand_hex 20)"
DB_MIGRATION_PW="$(rand_hex 20)"
DB_REQUIRE_UNPRIVILEGED="true"

if [ "$DB_CHOICE" = "2" ]; then
  DB_MODE="external"
  default_ext_host="host.docker.internal"
  [ "$OS_NAME" = "Linux" ] && default_ext_host="127.0.0.1"
  DB_HOST="$(prompt_input "外部 PostgreSQL 主机地址（容器内访问宿主机可用 host.docker.internal）" "$default_ext_host")"
  while true; do
    DB_PORT="$(prompt_input "外部 PostgreSQL 端口" "5432")"
    validate_port "$DB_PORT" && break
    warn_log "端口必须是 1~65535 的整数。"
  done
  while true; do
    DB_NAME="$(prompt_input "目标数据库名称" "acetal")"
    validate_pg_ident "$DB_NAME" && break
    warn_log "数据库名仅支持字母、数字和下划线，且不能以数字开头。"
  done
  while true; do
    DB_APP_USER="$(prompt_input "数据库业务账号" "acetal")"
    validate_pg_ident "$DB_APP_USER" && break
    warn_log "用户名仅支持字母、数字和下划线。"
  done
  while true; do
    DB_APP_PW="$(prompt_secret "数据库业务账号密码" "必填")"
    [ -n "$DB_APP_PW" ] && break
    warn_log "密码不能为空。"
  done
  DB_MIGRATION_USER="$(prompt_input "数据库迁移账号（如与业务账号相同直接回车）" "$DB_APP_USER")"
  if [ "$DB_MIGRATION_USER" = "$DB_APP_USER" ]; then
    DB_MIGRATION_PW="$DB_APP_PW"
  else
    while true; do
      DB_MIGRATION_PW="$(prompt_secret "数据库迁移账号密码" "必填")"
      [ -n "$DB_MIGRATION_PW" ] && break
      warn_log "迁移账号密码不能为空。"
    done
  fi
  DB_REQUIRE_UNPRIVILEGED="false"
else
  while true; do
    DB_NAME="$(prompt_input "自定义数据库名称" "acetal")"
    validate_pg_ident "$DB_NAME" && break
    warn_log "数据库名仅支持字母、数字和下划线，且不能以数字开头。"
  done
  while true; do
    DB_APP_USER="$(prompt_input "数据库业务用户名" "acetal")"
    validate_pg_ident "$DB_APP_USER" && break
    warn_log "用户名仅支持字母、数字和下划线。"
  done
  while true; do
    DB_MIGRATION_USER="$(prompt_input "数据库迁移用户名" "acetal_migrator")"
    validate_pg_ident "$DB_MIGRATION_USER" && [ "$DB_MIGRATION_USER" != "$DB_APP_USER" ] && break
    warn_log "迁移用户名仅支持字母/数字/下划线，且需与业务用户名不同。"
  done
fi

# 2. Network & Port
printf "\n%s[2/4] 端口与访问地址配置%s\n" "${C_BOLD}" "${C_RESET}"
while true; do
  HTTP_PORT="$(prompt_input "Web 控制台访问端口" "8010")"
  if ! validate_port "$HTTP_PORT"; then
    warn_log "端口必须是 1~65535 的整数。"
    continue
  fi
  if port_in_use "$HTTP_PORT"; then
    warn_log "检测到端口 ${HTTP_PORT} 当前已被占用。"
    if prompt_yes_no "仍要使用端口 ${HTTP_PORT} 吗？（选 N 可更换其他端口）" "n"; then
      break
    fi
  else
    break
  fi
done

DEFAULT_BIND="127.0.0.1"
[ "$OS_NAME" = "Linux" ] && DEFAULT_BIND="0.0.0.0"
BIND_HOST="$(prompt_input "监听地址（仅本机填 127.0.0.1，允许局域网/公网填 0.0.0.0）" "$DEFAULT_BIND")"

COOKIE_SECURE="false"
if prompt_yes_no "是否通过 HTTPS 访问并启用 Secure Cookie？" "n"; then
  COOKIE_SECURE="true"
fi

# 3. Admin & Plugins
printf "\n%s[3/4] 管理员与插件模式%s\n" "${C_BOLD}" "${C_RESET}"
ADMIN_PW_INPUT="$(prompt_secret "初始管理员 admin 密码" "直接回车将自动生成随机强密码")"
if [ -n "$ADMIN_PW_INPUT" ]; then
  ADMIN_PW="$ADMIN_PW_INPUT"
else
  ADMIN_PW="Acetal!$(rand_hex 8)"
fi

FIXED_GRAPH="true"
if prompt_yes_no "是否允许在后台动态安装/启用 9 个可选扩展插件（AI/支付/MFA/工单等）？" "y"; then
  FIXED_GRAPH="false"
fi

# 4. Summary & Confirm
printf "\n%s[4/4] 配置确认%s\n" "${C_BOLD}" "${C_RESET}"
printf "  数据库模式 : %s\n" "$([ "$DB_MODE" = "embedded" ] && echo "内置 Docker PostgreSQL 18.6" || echo "外部 PostgreSQL (${DB_HOST}:${DB_PORT})")"
printf "  数据库名称 : %s\n" "$DB_NAME"
printf "  业务/迁移  : %s / %s\n" "$DB_APP_USER" "$DB_MIGRATION_USER"
printf "  访问地址   : http://%s:%s/user/login\n" "$([ "$BIND_HOST" = "0.0.0.0" ] && echo "127.0.0.1" || echo "$BIND_HOST")" "$HTTP_PORT"
printf "  监听地址   : %s:%s (Cookie Secure: %s)\n" "$BIND_HOST" "$HTTP_PORT" "$COOKIE_SECURE"
printf "  插件图谱   : %s\n" "$([ "$FIXED_GRAPH" = "false" ] && echo "开放模式（允许动态安装扩展插件）" || echo "锁定模式（仅 15 个核心插件）")"
printf "\n"

if ! prompt_yes_no "确认写入配置并启动安装？" "y"; then
  info_log "已取消安装，未修改任何文件。"
  exit 0
fi

# Write deploy/.env
SECRET_KEY="primary=$(rand_base64_32)"
WORKER_TOKEN="$(rand_hex 48)"
DB_URL="jdbc:postgresql://${DB_HOST}:${DB_PORT}/${DB_NAME}"

mkdir -p "$PROJECT_DIR/.runtime"
umask 077
cat >"$ENV_FILE" <<EOF
# Generated by Acetal Interactive Installer (mode 0600)
ACETAL_DB_MODE=${DB_MODE}
ACETAL_DB_NAME=${DB_NAME}
ACETAL_DB_HOST=${DB_HOST}
ACETAL_DB_PORT=${DB_PORT}
ACETAL_DB_URL=${DB_URL}
ACETAL_DB_USER=${DB_APP_USER}
ACETAL_DB_MIGRATION_USER=${DB_MIGRATION_USER}
ACETAL_DB_REQUIRE_UNPRIVILEGED=${DB_REQUIRE_UNPRIVILEGED}
ACETAL_PLUGINS_FIXED_GRAPH=${FIXED_GRAPH}
ACETAL_BIND_HOST=${BIND_HOST}
ACETAL_HTTP_PORT=${HTTP_PORT}
ACETAL_COOKIE_SECURE=${COOKIE_SECURE}
ACETAL_DB_BOOTSTRAP_PASSWORD=${DB_BOOTSTRAP_PW}
ACETAL_DB_PASSWORD=${DB_APP_PW}
ACETAL_DB_MIGRATION_PASSWORD=${DB_MIGRATION_PW}
ACETAL_SECRET_KEYS=${SECRET_KEY}
ACETAL_SECRET_ACTIVE_KEY=primary
ACETAL_BOOTSTRAP_PASSWORD=${ADMIN_PW}
ACETAL_OFFICE_WORKER_TOKEN=${WORKER_TOKEN}
EOF
chmod 600 "$ENV_FILE" 2>/dev/null || true
ok_log "已写入配置: deploy/.env"

# Write non-intrusive compose override
if [ "$DB_MODE" = "embedded" ]; then
  cat >"$CUSTOM_COMPOSE" <<EOF
services:
  database:
    environment:
      POSTGRES_DB: \${ACETAL_DB_NAME:-acetal}
      ACETAL_DB_APP_USER: \${ACETAL_DB_USER:-acetal}
      ACETAL_DB_MIGRATION_USER: \${ACETAL_DB_MIGRATION_USER:-acetal_migrator}
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U acetal_bootstrap -d \${ACETAL_DB_NAME:-acetal}"]
  server:
    environment:
      ACETAL_DB_URL: \${ACETAL_DB_URL}
      ACETAL_DB_USER: \${ACETAL_DB_USER}
      ACETAL_DB_MIGRATION_USER: \${ACETAL_DB_MIGRATION_USER}
      ACETAL_DB_REQUIRE_UNPRIVILEGED: \${ACETAL_DB_REQUIRE_UNPRIVILEGED:-true}
      ACETAL_PLUGINS_FIXED_GRAPH: \${ACETAL_PLUGINS_FIXED_GRAPH:-false}
EOF
else
  cat >"$CUSTOM_COMPOSE" <<EOF
services:
  server:
    depends_on:
      office-worker:
        condition: service_healthy
    extra_hosts:
      - "host.docker.internal:host-gateway"
    environment:
      ACETAL_DB_URL: \${ACETAL_DB_URL}
      ACETAL_DB_USER: \${ACETAL_DB_USER}
      ACETAL_DB_MIGRATION_USER: \${ACETAL_DB_MIGRATION_USER}
      ACETAL_DB_REQUIRE_UNPRIVILEGED: \${ACETAL_DB_REQUIRE_UNPRIVILEGED:-false}
      ACETAL_PLUGINS_FIXED_GRAPH: \${ACETAL_PLUGINS_FIXED_GRAPH:-false}
EOF
fi
ok_log "已生成自定义编排覆盖文件: deploy/compose.custom.yml"

# Launch stack
info_log "正在构建并启动服务（日志: .runtime/docker-interactive-install.log）..."
: >"$INSTALL_LOG"
if [ "$DB_MODE" = "external" ]; then
  compose_exec up -d --build --no-deps --remove-orphans office-worker server web edge 2>&1 | tee -a "$INSTALL_LOG"
else
  compose_exec up -d --build --remove-orphans 2>&1 | tee -a "$INSTALL_LOG"
fi

# Wait for readiness
URL="http://127.0.0.1:${HTTP_PORT}/user/login"
info_log "等待服务健康就绪 (${URL})..."
WAITED=0
while [ "$WAITED" -lt 180 ]; do
  CODE="$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 "$URL" || true)"
  if [ "$CODE" = "200" ]; then
    break
  fi
  sleep 2
  WAITED=$((WAITED + 2))
done

if [ "$WAITED" -ge 180 ]; then
  die "等待超时，请运行 bash install-interactive.sh logs 排查原因。"
fi

banner "Acetal 交互安装完成" "Acetal Interactive Setup Ready"
printf "  访问地址 : %shttp://127.0.0.1:%s/user/login%s\n" "${C_CYAN}${C_BOLD}" "$HTTP_PORT" "${C_RESET}"
printf "  数据库   : %s (%s)\n" "$DB_NAME" "$DB_URL"
printf "  初始账号 : %sadmin%s\n" "${C_YELLOW}${C_BOLD}" "${C_RESET}"
printf "  初始密码 : %s%s%s\n" "${C_YELLOW}${C_BOLD}" "$ADMIN_PW" "${C_RESET}"
printf "  停止服务 : %sbash install-interactive.sh stop%s\n" "${C_CYAN}" "${C_RESET}"
printf "  查看日志 : %sbash install-interactive.sh logs%s\n\n" "${C_CYAN}" "${C_RESET}"
