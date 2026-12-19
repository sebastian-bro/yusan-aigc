#!/usr/bin/env bash
# 御三万象零配置 Docker 一键部署脚本，准备 data 目录、构建并拉起 SQLite 生产服务与健康检查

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

collect_config() {
  local storage_choice=""
  WEB_PORT="${WEB_PORT:-13100}"
  API_PORT="${API_PORT:-13101}"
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
  printf ' 访问地址   : %s\n' "${APP_BASE_URL}"
  printf ' 首次初始化 : 首次访问首页自动进入一次性初始化向导（启用后自动关闭）\n'
  printf ' 接口健康   : http://127.0.0.1:%s/api/health\n' "${API_PORT}"
  printf ' 数据目录   : %s（yusan.db / media / .secret / backups 独立隔离）\n' "${DATA_DIR}"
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
