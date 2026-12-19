#!/usr/bin/env bash
# 御三万象单端口 3000 零配置 Docker 一键部署脚本，严格执行 PORT 优先与 data/port.lock 永久锁定

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.yml"
ENV_FILE="${PROJECT_ROOT}/.env"
DATA_DIR="${PROJECT_ROOT}/data"
CALLER_EXPLICIT_PORT="${PORT:-}"
PORT_LOCK_WRITE_NEEDED=0

log_info() { printf '[INFO] %s\n' "$*"; }
log_warn() { printf '[WARN] %s\n' "$*" >&2; }
log_error() { printf '[ERROR] %s\n' "$*" >&2; }
dc() { if [ -f "${ENV_FILE}" ]; then docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" "$@"; else docker compose -f "${COMPOSE_FILE}" "$@"; fi; }

parse_args() {
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --yes|-y) NONINTERACTIVE=1 ;;
      -h|--help) printf '用法: bash deploy/install.sh [--yes]\n  --yes, -y  零配置无人值守模式（等同 NONINTERACTIVE=1）\n'; exit 0 ;;
      *) log_error "未知参数：$1（支持 --yes / -y / --help）"; exit 1 ;;
    esac
    shift
  done
}

check_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    log_error "未检测到 Docker，请先执行：curl -fsSL https://get.docker.com | sh && systemctl enable --now docker"
    exit 1
  fi
  if ! docker compose version >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
    log_error "Docker Compose v2 插件不可用或守护进程未运行，请检查 systemctl status docker。"
    exit 1
  fi
  log_info "Docker 环境检测通过：$(docker compose version --short 2>/dev/null || docker compose version)"
}

prompt_value() {
  local label="$1" default_val="$2" target_var="$3" input=""
  [ "${NONINTERACTIVE:-0}" = "1" ] && printf -v "${target_var}" '%s' "${default_val}" && return
  if [ -n "${default_val}" ]; then read -r -p "${label} [${default_val}]: " input || true; else read -r -p "${label}: " input || true; fi
  printf -v "${target_var}" '%s' "${input:-${default_val}}"
}

prepare_data_dirs() {
  local raw_dir="${DATA_HOST_DIR:-}"
  if [ -z "${raw_dir}" ]; then
    DATA_DIR="${PROJECT_ROOT}/data"
  elif [[ "${raw_dir}" = /* ]]; then
    DATA_DIR="${raw_dir}"
  else
    DATA_DIR="$(cd "${SCRIPT_DIR}" && mkdir -p "${raw_dir}" && cd "${raw_dir}" && pwd)"
  fi
  mkdir -p "${DATA_DIR}/media" "${DATA_DIR}/backups"
  if [ "$(id -u)" = "0" ]; then
    chown -R 1000:1000 "${DATA_DIR}"
    chmod 700 "${DATA_DIR}/backups"
  elif [ "$(id -u)" = "1000" ]; then
    chmod 700 "${DATA_DIR}/backups"
  else
    chmod 777 "${DATA_DIR}" "${DATA_DIR}/media" "${DATA_DIR}/backups"
    log_warn "当前宿主机 UID ($(id -u)) 非 1000，已放宽 ${DATA_DIR} 写权限以供容器 node (UID 1000) 写入；生产建议执行 sudo chown -R 1000:1000 \"${DATA_DIR}\" && chmod 700 \"${DATA_DIR}/backups\"。"
  fi
}

is_port_free() {
  local port="$1"
  if command -v ss >/dev/null 2>&1; then
    [ -z "$(ss -H -ltn "sport = :${port}" 2>/dev/null || true)" ]
    return
  fi
  if command -v lsof >/dev/null 2>&1; then
    lsof -iTCP:"${port}" -sTCP:LISTEN -Pn >/dev/null 2>&1 && return 1
    [ "$(id -u)" = "0" ] && return 0
  elif command -v netstat >/dev/null 2>&1; then
    ! netstat -ltn 2>/dev/null | awk '{print $4}' | grep -Eq "(:|\\.)${port}$"
    return
  fi
  if (exec 3<>/dev/tcp/127.0.0.1/"${port}") 2>/dev/null; then exec 3>&-; return 1; fi
  if (exec 3<>/dev/tcp/::1/"${port}") 2>/dev/null; then exec 3>&-; return 1; fi
  return 0
}

is_yusan_holding_port() {
  local port="$1" mapped=""
  mapped="$(docker port yusan_api 3000/tcp 2>/dev/null | awk -F: '{print $NF}' | head -n 1 || true)"
  [ -n "${mapped}" ] && [ "${mapped}" = "${port}" ]
}

read_port_lock() {
  grep -Eo '"port"[[:space:]]*:[[:space:]]*[0-9]+' "$1" 2>/dev/null | head -n 1 | grep -Eo '[0-9]+$' || true
}

read_env_explicit_port() {
  [ -f "${ENV_FILE}" ] || return 0
  grep -E '^[[:space:]]*PORT=[0-9]+' "${ENV_FILE}" 2>/dev/null | tail -n 1 | sed -E 's/^[[:space:]]*PORT=([0-9]+).*/\1/' || true
}

find_next_free_port() {
  local start_port="$1" max_attempts="${2:-100}" i=0 candidate=0
  while [ "${i}" -lt "${max_attempts}" ]; do
    candidate=$((start_port + i))
    if is_port_free "${candidate}"; then
      printf '%s' "${candidate}"
      return 0
    fi
    i=$((i + 1))
  done
  log_error "从端口 ${start_port} 起连续 ${max_attempts} 个端口均被占用，启动失败。"
  exit 1
}

resolve_install_port() {
  local lock_file="${DATA_DIR}/port.lock" explicit_port="${CALLER_EXPLICIT_PORT}" env_port="" locked_port=""
  if [ -z "${explicit_port}" ] && [ ! -f "${lock_file}" ]; then
    env_port="$(read_env_explicit_port)"
    [ -n "${env_port}" ] && explicit_port="${env_port}"
  fi
  if [ -n "${explicit_port}" ]; then
    if ! [[ "${explicit_port}" =~ ^[0-9]+$ ]] || [ "${explicit_port}" -lt 1024 ] || [ "${explicit_port}" -gt 65535 ]; then
      log_error "显式指定的 PORT=${explicit_port} 无效（需为 1024~65535 整数）。"
      exit 1
    fi
    if ! is_port_free "${explicit_port}" && ! is_yusan_holding_port "${explicit_port}"; then
      log_error "显式指定的端口 ${explicit_port} 已被占用，安装失败（不触发自动顺延）。"
      exit 1
    fi
    PORT="${explicit_port}"
    PORT_LOCK_WRITE_NEEDED=0
    log_info "使用显式指定端口 PORT=${PORT}（不读写 ${lock_file}）"
    return 0
  fi
  if [ -f "${lock_file}" ]; then
    locked_port="$(read_port_lock "${lock_file}")"
    if ! [[ "${locked_port}" =~ ^[0-9]+$ ]]; then
      log_error "端口锁文件 ${lock_file} 格式损坏，请修复或删除后重试。"
      exit 1
    fi
    if ! is_port_free "${locked_port}" && ! is_yusan_holding_port "${locked_port}"; then
      log_error "端口 ${locked_port} 已被其他进程占用（已永久锁定于 ${lock_file}）。请先释放端口或用 PORT=新端口 临时覆盖（禁止自动漂移）。"
      exit 1
    fi
    PORT="${locked_port}"
    PORT_LOCK_WRITE_NEEDED=0
    log_info "已沿用永久锁定端口 PORT=${PORT}（${lock_file}）"
    return 0
  fi
  PORT="$(find_next_free_port 3000 100)"
  PORT_LOCK_WRITE_NEEDED=1
  log_info "首次部署探测到可用端口 PORT=${PORT}（将在容器就绪后永久锁定至 ${lock_file}）"
}

write_port_lock_post_bind() {
  local lock_file="${DATA_DIR}/port.lock" tmp_file="" locked_at=""
  [ "${PORT_LOCK_WRITE_NEEDED}" = "1" ] || return 0
  locked_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  tmp_file="${lock_file}.tmp.$$"
  printf '{"port":%s,"lockedAt":"%s"}\n' "${PORT}" "${locked_at}" > "${tmp_file}"
  [ "$(id -u)" = "0" ] && chown 1000:1000 "${tmp_file}"
  chmod 644 "${tmp_file}"
  mv -f "${tmp_file}" "${lock_file}"
  log_info "服务已就绪，端口 PORT=${PORT} 已永久锁定至 ${lock_file}"
}

collect_config() {
  local storage_choice=""
  resolve_install_port
  printf '\n=== 1. 域名与站点信息 ===\n'
  prompt_value "访问域名（留空本机直连；填域名自动启用 Caddy HTTPS）" "${APP_DOMAIN:-}" APP_DOMAIN
  prompt_value "站点名称" "${BRAND_NAME:-御三万象}" BRAND_NAME
  APP_BASE_URL="$( [ -n "${APP_DOMAIN}" ] && printf 'https://%s' "${APP_DOMAIN}" || printf 'http://localhost:%s' "${PORT}" )"
  COMPOSE_PROFILES="$( [ -n "${APP_DOMAIN}" ] && printf 'https' || printf '' )"

  printf '\n=== 2. 媒体存储方式 ===\n  1) 本地独立目录 data/media（零配置推荐）\n  2) 外部 S3 兼容存储（阿里云 OSS / 腾讯云 COS / Cloudflare R2）\n'
  prompt_value "请选择媒体存储方式 (1/2)" "${STORAGE_CHOICE:-1}" storage_choice
  if [ "${storage_choice}" = "2" ] || [ "${storage_choice}" = "s3" ]; then
    STORAGE_MODE="s3"
    prompt_value "S3 Endpoint URL" "${S3_ENDPOINT:-}" S3_ENDPOINT
    prompt_value "S3 Region" "${S3_REGION:-us-east-1}" S3_REGION
    prompt_value "S3 Bucket 名称" "${S3_BUCKET:-yusan-media}" S3_BUCKET
    prompt_value "S3 Access Key" "${S3_ACCESS_KEY:-}" S3_ACCESS_KEY
    prompt_value "S3 Secret Key" "${S3_SECRET_KEY:-}" S3_SECRET_KEY
    prompt_value "对外访问前缀 S3_PUBLIC_URL（可留空走同源代理）" "${S3_PUBLIC_URL:-}" S3_PUBLIC_URL
  else
    STORAGE_MODE="local"
    S3_ENDPOINT="" S3_REGION="us-east-1" S3_BUCKET="yusan-media"
    S3_ACCESS_KEY="" S3_SECRET_KEY="" S3_PUBLIC_URL=""
  fi
}

write_deploy_env() {
  local backup_file="" env_port_line="PORT=${PORT}" locked_port=""
  if [ -n "${CALLER_EXPLICIT_PORT}" ]; then
    locked_port="$(read_port_lock "${DATA_DIR}/port.lock")"
    env_port_line="$( [ -n "${locked_port}" ] && printf 'PORT=%s' "${locked_port}" || printf '# PORT=3000' )"
  fi
  if [ -f "${ENV_FILE}" ]; then
    backup_file="${ENV_FILE}.bak.$(date +%Y%m%d%H%M%S)"
    cp "${ENV_FILE}" "${backup_file}" && chmod 600 "${backup_file}"
    log_warn "已备份原有 .env 至 ${backup_file}"
  fi
  (
    umask 077
    cat > "${ENV_FILE}" <<EOF
NODE_ENV=production
TZ=Asia/Shanghai
HOST=0.0.0.0
${env_port_line}
COMPOSE_PROFILES=${COMPOSE_PROFILES}
BRAND_NAME=${BRAND_NAME}
APP_DOMAIN=${APP_DOMAIN}
APP_BASE_URL=${APP_BASE_URL}
S3_ENDPOINT=${S3_ENDPOINT}
S3_PUBLIC_URL=${S3_PUBLIC_URL}
S3_REGION=${S3_REGION}
S3_BUCKET=${S3_BUCKET}
S3_ACCESS_KEY=${S3_ACCESS_KEY}
S3_SECRET_KEY=${S3_SECRET_KEY}
S3_FORCE_PATH_STYLE=true
UPLOAD_MAX_SIZE_MB=20
VITE_API_BASE_URL=/api
VITE_BRAND_NAME=${BRAND_NAME}
EOF
  )
  chmod 600 "${ENV_FILE}"
  log_info "已写入部署配置 ${ENV_FILE}（运行密钥自动持久化至 ${DATA_DIR}/.secret）"
}

wait_for_container_healthy() {
  local container="$1" timeout="${2:-90}" elapsed=0 status=""
  while [ "${elapsed}" -lt "${timeout}" ]; do
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${container}" 2>/dev/null || true)"
    [ "${status}" = "healthy" ] && return 0
    sleep 2 && elapsed=$((elapsed + 2))
  done
  log_error "容器 ${container} 在 ${timeout}s 内未就绪（当前状态：${status:-unknown}）。"
  return 1
}

wait_for_http() {
  local url="$1" timeout="${2:-60}" elapsed=0
  command -v curl >/dev/null 2>&1 || command -v wget >/dev/null 2>&1 || return 0
  while [ "${elapsed}" -lt "${timeout}" ]; do
    command -v curl >/dev/null 2>&1 && curl -fsS "${url}" >/dev/null 2>&1 && return 0
    command -v wget >/dev/null 2>&1 && wget -qO- "${url}" >/dev/null 2>&1 && return 0
    sleep 2 && elapsed=$((elapsed + 2))
  done
  log_error "健康检查失败：${url} 在 ${timeout}s 内未返回 200 OK。"
  return 1
}

deploy_stack() {
  log_info "构建并启动统一单端口容器（yusan_api -> http://localhost:${PORT}）..."
  PORT="${PORT}" dc up -d --build
  wait_for_container_healthy yusan_api 90
  wait_for_http "http://localhost:${PORT}/api/health" 30
  write_port_lock_post_bind
  log_info "服务健康检查已通过。"
}

print_summary() {
  printf '\n========================================================\n'
  printf ' %s v0.1.1 部署完成\n' "${BRAND_NAME}"
  printf ' 访问地址   : %s（本机 http://localhost:%s）\n' "${APP_BASE_URL}" "${PORT}"
  printf ' 接口健康   : http://localhost:%s/api/health\n' "${PORT}"
  printf ' 首次初始化 : 首次访问首页自动进入一次性初始化向导（启用后自动关闭）\n'
  printf ' 数据目录   : %s（yusan.db / media / .secret / port.lock / backups）\n' "${DATA_DIR}"
  printf ' 安全提示   : 请妥善备份 %s 目录，切勿泄露 .secret 加密主密钥。\n' "${DATA_DIR}"
  printf '========================================================\n'
}

main() {
  parse_args "$@"
  check_docker
  prepare_data_dirs
  collect_config
  write_deploy_env
  deploy_stack
  print_summary
}

main "$@"
