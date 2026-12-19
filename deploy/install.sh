#!/usr/bin/env bash
# 御三万象零配置 Docker 一键部署脚本，自动锁定默认 3000/3001 端口并拉起 SQLite 生产服务

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.yml"
ENV_FILE="${PROJECT_ROOT}/.env"
DATA_DIR="${PROJECT_ROOT}/data"

log_info() { printf '[INFO] %s\n' "$*"; }
log_warn() { printf '[WARN] %s\n' "$*" >&2; }
log_error() { printf '[ERROR] %s\n' "$*" >&2; }

dc() {
  if [ -f "${ENV_FILE}" ]; then
    docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" "$@"
  else
    docker compose -f "${COMPOSE_FILE}" "$@"
  fi
}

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
  if ! docker compose version >/dev/null 2>&1; then
    log_error "未检测到 Docker Compose v2 插件，请先安装 docker-compose-plugin。"
    exit 1
  fi
  if ! docker info >/dev/null 2>&1; then
    log_error "Docker 守护进程未运行或当前用户无权访问，请检查 systemctl status docker。"
    exit 1
  fi
  log_info "Docker 环境检测通过：$(docker compose version --short 2>/dev/null || docker compose version)"
}

prompt_value() {
  local label="$1" default_val="$2" target_var="$3" input=""
  if [ "${NONINTERACTIVE:-0}" = "1" ]; then
    printf -v "${target_var}" '%s' "${default_val}"
    return
  fi
  if [ -n "${default_val}" ]; then
    read -r -p "${label} [${default_val}]: " input || true
  else
    read -r -p "${label}: " input || true
  fi
  printf -v "${target_var}" '%s' "${input:-${default_val}}"
}

detect_server_ip() {
  local ip=""
  command -v hostname >/dev/null 2>&1 && ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  printf '%s' "${ip:-127.0.0.1}"
}

resolve_data_dir() {
  local raw_dir="${DATA_HOST_DIR:-}"
  if [ -z "${raw_dir}" ]; then
    DATA_DIR="${PROJECT_ROOT}/data"
  elif [[ "${raw_dir}" = /* ]]; then
    DATA_DIR="${raw_dir}"
  else
    DATA_DIR="$(cd "${SCRIPT_DIR}" && mkdir -p "${raw_dir}" && cd "${raw_dir}" && pwd)"
  fi
}

prepare_data_dirs() {
  resolve_data_dir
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
    ! lsof -iTCP:"${port}" -sTCP:LISTEN -Pn >/dev/null 2>&1
    return
  fi
  if command -v netstat >/dev/null 2>&1; then
    ! netstat -ltn 2>/dev/null | awk '{print $4}' | grep -Eq "(:|\\.)${port}$"
    return
  fi
  if (exec 3<>/dev/tcp/127.0.0.1/"${port}") 2>/dev/null; then
    exec 3>&-
    return 1
  fi
  return 0
}

find_next_free_port() {
  local port="$1" max_port="${2:-3999}" excluded="${3:-}"
  while [ "${port}" -le "${max_port}" ]; do
    if [ "${port}" != "${excluded}" ] && is_port_free "${port}"; then
      printf '%s' "${port}"
      return 0
    fi
    port=$((port + 1))
  done
  log_error "在 ${1}-${max_port} 范围内未找到可用空闲端口。"
  exit 1
}

read_locked_port() {
  local ports_file="$1" key="$2"
  grep -Eo "\"${key}\"[[:space:]]*:[[:space:]]*[0-9]+" "${ports_file}" 2>/dev/null | head -n 1 | grep -Eo '[0-9]+$' || true
}

resolve_or_lock_ports() {
  local ports_file="${DATA_DIR}/ports.json" locked_web="" locked_api="" tmp_file="" locked_at=""
  if [ -f "${ports_file}" ]; then
    locked_web="$(read_locked_port "${ports_file}" webPort)"
    locked_api="$(read_locked_port "${ports_file}" apiPort)"
    if [ -n "${locked_web}" ] && [ -n "${locked_api}" ] && [ "${locked_web}" != "${locked_api}" ]; then
      WEB_PORT="${locked_web}"
      API_PORT="${locked_api}"
      log_info "已读取永久锁定端口配置 ${ports_file}（Web=${WEB_PORT}, API=${API_PORT}）"
      return 0
    fi
    log_error "端口锁文件 ${ports_file} 格式损坏，请修复或删除后重试。"
    exit 1
  fi
  [ -z "${WEB_PORT:-}" ] && WEB_PORT="$(find_next_free_port 3000 3999)"
  [ -z "${API_PORT:-}" ] && API_PORT="$(find_next_free_port "$((WEB_PORT + 1))" 3999 "${WEB_PORT}")"
  if [ "${WEB_PORT}" = "${API_PORT}" ]; then
    log_error "前端端口与后端端口不能相同（${WEB_PORT}）。"
    exit 1
  fi
  locked_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  tmp_file="${ports_file}.tmp.$$"
  printf '{"webPort":%s,"apiPort":%s,"lockedAt":"%s"}\n' "${WEB_PORT}" "${API_PORT}" "${locked_at}" > "${tmp_file}"
  [ "$(id -u)" = "0" ] && chown 1000:1000 "${tmp_file}"
  chmod 644 "${tmp_file}"
  mv -f "${tmp_file}" "${ports_file}"
  log_info "首次部署已永久锁定端口至 ${ports_file}（Web=${WEB_PORT}, API=${API_PORT}）"
}

collect_config() {
  local storage_choice=""
  resolve_or_lock_ports
  SERVER_IP="$(detect_server_ip)"

  printf '\n=== 1. 域名与站点信息 ===\n'
  prompt_value "访问域名（留空 IP 直连；填域名自动启用 Caddy HTTPS）" "${APP_DOMAIN:-}" APP_DOMAIN
  prompt_value "站点名称" "${BRAND_NAME:-御三万象}" BRAND_NAME
  APP_BASE_URL="$( [ -n "${APP_DOMAIN}" ] && printf 'https://%s' "${APP_DOMAIN}" || printf 'http://%s:%s' "${SERVER_IP}" "${WEB_PORT}" )"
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
    S3_ENDPOINT=""
    S3_REGION="us-east-1"
    S3_BUCKET="yusan-media"
    S3_ACCESS_KEY=""
    S3_SECRET_KEY=""
    S3_PUBLIC_URL=""
  fi
}

write_optional_env() {
  local backup_file
  if [ -f "${ENV_FILE}" ]; then
    backup_file="${ENV_FILE}.bak.$(date +%Y%m%d%H%M%S)"
    cp "${ENV_FILE}" "${backup_file}"
    chmod 600 "${backup_file}"
    log_warn "已备份原有 .env 至 ${backup_file}"
  fi
  (
    umask 077
    cat > "${ENV_FILE}" <<EOF
NODE_ENV=production
TZ=Asia/Shanghai
COMPOSE_PROFILES=${COMPOSE_PROFILES}
BRAND_NAME=${BRAND_NAME}
APP_DOMAIN=${APP_DOMAIN}
APP_BASE_URL=${APP_BASE_URL}
WEB_PORT=${WEB_PORT}
API_PORT=${API_PORT}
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
  log_info "已写入精简部署配置 ${ENV_FILE}（运行密钥将自动持久化至 ${DATA_DIR}/.secret）"
}

wait_for_container_healthy() {
  local container="$1" timeout="${2:-90}" elapsed=0 status=""
  while [ "${elapsed}" -lt "${timeout}" ]; do
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${container}" 2>/dev/null || true)"
    [ "${status}" = "healthy" ] && return 0
    sleep 2
    elapsed=$((elapsed + 2))
  done
  log_error "容器 ${container} 在 ${timeout}s 内未就绪（当前状态：${status:-unknown}）。"
  return 1
}

wait_for_http() {
  local url="$1" timeout="${2:-60}" elapsed=0
  if ! command -v curl >/dev/null 2>&1 && ! command -v wget >/dev/null 2>&1; then
    return 0
  fi
  while [ "${elapsed}" -lt "${timeout}" ]; do
    command -v curl >/dev/null 2>&1 && curl -fsS "${url}" >/dev/null 2>&1 && return 0
    command -v wget >/dev/null 2>&1 && wget -qO- "${url}" >/dev/null 2>&1 && return 0
    sleep 2
    elapsed=$((elapsed + 2))
  done
  log_error "健康检查失败：${url} 在 ${timeout}s 内未返回 200 OK。"
  return 1
}

deploy_stack() {
  log_info "构建并启动轻量生产容器（api / web）..."
  dc up -d --build
  wait_for_container_healthy yusan_api 90
  wait_for_container_healthy yusan_web 60
  wait_for_http "http://127.0.0.1:${API_PORT}/api/health" 30
  wait_for_http "http://127.0.0.1:${WEB_PORT}/api/health" 30
  log_info "所有核心服务健康检查已通过。"
}

print_summary() {
  printf '\n========================================================\n'
  printf ' %s v0.1.0 部署完成\n' "${BRAND_NAME}"
  printf '========================================================\n'
  printf ' 访问地址   : %s（本机 http://localhost:%s）\n' "${APP_BASE_URL}" "${WEB_PORT}"
  printf ' 锁定端口   : Web=%s / API=%s（永久锁定于 %s/ports.json）\n' "${WEB_PORT}" "${API_PORT}" "${DATA_DIR}"
  printf ' 首次初始化 : 首次访问首页自动进入一次性初始化向导（启用后自动关闭）\n'
  printf ' 接口健康   : http://127.0.0.1:%s/api/health\n' "${API_PORT}"
  printf ' 数据目录   : %s（yusan.db / media / .secret / ports.json / backups）\n' "${DATA_DIR}"
  if [ "${STORAGE_MODE}" = "s3" ]; then
    printf ' 媒体存储   : 外部 S3 兼容存储（桶 %s）\n' "${S3_BUCKET}"
  else
    printf ' 媒体存储   : 本地独立目录 %s/media\n' "${DATA_DIR}"
  fi
  printf ' 安全提示   : 请妥善备份 %s 目录，切勿泄露 .secret 加密主密钥。\n' "${DATA_DIR}"
  printf '========================================================\n'
}

main() {
  parse_args "$@"
  check_docker
  prepare_data_dirs
  collect_config
  write_optional_env
  deploy_stack
  print_summary
}

main "$@"
