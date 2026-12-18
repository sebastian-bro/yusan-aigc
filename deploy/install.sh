#!/usr/bin/env bash
# 御三万象 Linux 一键安装与零配置初始化脚本，自动准备 data 目录、生成强密钥并完成建表与健康检查

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.yml"
ENV_FILE="${PROJECT_ROOT}/.env"
DATA_DIR="${PROJECT_ROOT}/data"

log_info() { printf '[INFO] %s\n' "$*"; }
log_warn() { printf '[WARN] %s\n' "$*" >&2; }
log_error() { printf '[ERROR] %s\n' "$*" >&2; }
dc() { docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" "$@"; }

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

generate_hex() {
  local byte_len="$1"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "${byte_len}"
    return
  fi
  if [ -r /dev/urandom ]; then
    od -An -tx1 -N "${byte_len}" /dev/urandom | tr -d ' \n'
    printf '\n'
    return
  fi
  log_error "缺少 openssl 且无法读取 /dev/urandom，无法生成安全随机密钥。"
  exit 1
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

prepare_data_dir() {
  mkdir -p "${DATA_DIR}/backups"
  chmod 700 "${DATA_DIR}/backups"
  [ "$(id -u)" = "0" ] && chown -R 1000:1000 "${DATA_DIR}" 2>/dev/null || true
}

collect_site_config() {
  WEB_PORT="${WEB_PORT:-13100}"
  API_PORT="${API_PORT:-13101}"
  PG_PORT="${PG_PORT:-15432}"
  REDIS_PORT="${REDIS_PORT:-16379}"
  MINIO_API_PORT="${MINIO_API_PORT:-19000}"
  MINIO_CONSOLE_PORT="${MINIO_CONSOLE_PORT:-19001}"
  SERVER_IP="$(detect_server_ip)"

  printf '\n=== 1. 域名与站点信息 ===\n'
  prompt_value "访问域名（留空 IP 直连；填域名自动启用 Caddy HTTPS）" "${APP_DOMAIN:-}" APP_DOMAIN
  prompt_value "站点名称" "${BRAND_NAME:-御三万象}" BRAND_NAME
  APP_BASE_URL="$( [ -n "${APP_DOMAIN}" ] && printf 'https://%s' "${APP_DOMAIN}" || printf 'http://%s:%s' "${SERVER_IP}" "${WEB_PORT}" )"
}

collect_storage_config() {
  local storage_choice="" profiles=()
  printf '\n=== 2. 对象存储配置 ===\n  1) 内置 MinIO（单机零依赖，自动创建 yusan-media 桶）\n  2) 外部 S3 兼容存储（阿里云 OSS / 腾讯云 COS / Cloudflare R2）\n'
  prompt_value "请选择对象存储方式 (1/2)" "${STORAGE_CHOICE:-1}" storage_choice
  MINIO_ROOT_USER="yusanadmin"
  MINIO_ROOT_PASSWORD="$(generate_hex 16)"

  if [ "${storage_choice}" = "2" ] || [ "${storage_choice}" = "s3" ]; then
    STORAGE_PROVIDER="s3"
    prompt_value "S3 Endpoint URL（如 https://oss-cn-hangzhou.aliyuncs.com）" "${S3_ENDPOINT:-}" S3_ENDPOINT
    prompt_value "S3 Region" "${S3_REGION:-us-east-1}" S3_REGION
    prompt_value "S3 Bucket 名称" "${S3_BUCKET:-yusan-media}" S3_BUCKET
    prompt_value "S3 Access Key" "${S3_ACCESS_KEY:-}" S3_ACCESS_KEY
    prompt_value "S3 Secret Key" "${S3_SECRET_KEY:-}" S3_SECRET_KEY
    prompt_value "启用 Path-Style 访问 (true/false)" "${S3_FORCE_PATH_STYLE:-false}" S3_FORCE_PATH_STYLE
    prompt_value "对外媒体访问前缀 S3_PUBLIC_URL（可留空）" "${S3_PUBLIC_URL:-}" S3_PUBLIC_URL
    S3_INTERNAL_ENDPOINT="${S3_ENDPOINT}"
  else
    STORAGE_PROVIDER="minio"
    S3_REGION="us-east-1"
    S3_BUCKET="yusan-media"
    S3_ENDPOINT="http://localhost:${MINIO_API_PORT}"
    S3_INTERNAL_ENDPOINT="http://minio:9000"
    S3_PUBLIC_URL="http://${SERVER_IP}:${MINIO_API_PORT}/${S3_BUCKET}"
    S3_ACCESS_KEY="${MINIO_ROOT_USER}"
    S3_SECRET_KEY="${MINIO_ROOT_PASSWORD}"
    S3_FORCE_PATH_STYLE="true"
    profiles+=("minio")
  fi

  [ -n "${APP_DOMAIN}" ] && profiles+=("caddy")
  COMPOSE_PROFILES="$(IFS=,; printf '%s' "${profiles[*]}")"
}

backup_existing_env() {
  local backup_file
  if [ -f "${ENV_FILE}" ]; then
    backup_file="${ENV_FILE}.bak.$(date +%Y%m%d%H%M%S)"
    cp "${ENV_FILE}" "${backup_file}"
    chmod 600 "${backup_file}"
    log_warn "已备份原有 .env 至 ${backup_file}"
  fi
}

render_core_env() {
  local pg_pass="$1" redis_pass="$2"
  cat <<EOF
NODE_ENV=production
TZ=Asia/Shanghai
DATA_DIR=./data
COMPOSE_PROFILES=${COMPOSE_PROFILES}
BRAND_NAME=${BRAND_NAME}
APP_DOMAIN=${APP_DOMAIN}
APP_BASE_URL=${APP_BASE_URL}
WEB_PORT=${WEB_PORT}
API_PORT=${API_PORT}
PG_PORT=${PG_PORT}
REDIS_PORT=${REDIS_PORT}
MINIO_API_PORT=${MINIO_API_PORT}
MINIO_CONSOLE_PORT=${MINIO_CONSOLE_PORT}
POSTGRES_USER=yusan
POSTGRES_PASSWORD=${pg_pass}
POSTGRES_DB=yusan_ai
DATABASE_URL=postgresql://yusan:${pg_pass}@localhost:${PG_PORT}/yusan_ai?schema=public
REDIS_HOST=localhost
REDIS_PASSWORD=${redis_pass}
REDIS_PREFIX=yusan:
BULL_PREFIX=yusan:bull
REDIS_URL=redis://:${redis_pass}@localhost:${REDIS_PORT}/0
EOF
}

render_storage_and_secret_env() {
  local jwt_secret="$1" enc_key="$2"
  cat <<EOF
STORAGE_PROVIDER=${STORAGE_PROVIDER}
S3_ENDPOINT=${S3_ENDPOINT}
S3_INTERNAL_ENDPOINT=${S3_INTERNAL_ENDPOINT}
S3_PUBLIC_URL=${S3_PUBLIC_URL}
S3_REGION=${S3_REGION}
S3_BUCKET=${S3_BUCKET}
S3_ACCESS_KEY=${S3_ACCESS_KEY}
S3_SECRET_KEY=${S3_SECRET_KEY}
S3_FORCE_PATH_STYLE=${S3_FORCE_PATH_STYLE}
MINIO_ROOT_USER=${MINIO_ROOT_USER}
MINIO_ROOT_PASSWORD=${MINIO_ROOT_PASSWORD}
JWT_SECRET=${jwt_secret}
JWT_EXPIRES_IN=7d
ENCRYPTION_MASTER_KEY=${enc_key}
WORKER_CONCURRENCY=4
AI_HUB_MOCK_MODE=false
UPLOAD_MAX_SIZE_MB=20
VITE_API_BASE_URL=/api
VITE_BRAND_NAME=${BRAND_NAME}
EOF
}

write_env_file() {
  local jwt_secret enc_key pg_pass redis_pass
  jwt_secret="$(generate_hex 32)"
  enc_key="$(generate_hex 32)"
  pg_pass="$(generate_hex 16)"
  redis_pass="$(generate_hex 16)"
  backup_existing_env
  (
    umask 077
    {
      render_core_env "${pg_pass}" "${redis_pass}"
      render_storage_and_secret_env "${jwt_secret}" "${enc_key}"
    } > "${ENV_FILE}"
  )
  chmod 600 "${ENV_FILE}"
  log_info "已生成加密环境配置 ${ENV_FILE}（权限 600）"
}

wait_for_container_healthy() {
  local container="$1" timeout="${2:-60}" elapsed=0 status=""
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
  local url="$1" timeout="${2:-90}" elapsed=0
  if ! command -v curl >/dev/null 2>&1 && ! command -v wget >/dev/null 2>&1; then
    return 0
  fi
  while [ "${elapsed}" -lt "${timeout}" ]; do
    command -v curl >/dev/null 2>&1 && curl -fsS "${url}" >/dev/null 2>&1 && return 0
    command -v wget >/dev/null 2>&1 && wget -qO- "${url}" >/dev/null 2>&1 && return 0
    sleep 2
    elapsed=$((elapsed + 2))
  done
  log_error "健康检查失败：${url} 在 ${timeout}s 内未返回成功响应。"
  return 1
}

deploy_stack() {
  local infra_services=(postgres redis)
  [ "${STORAGE_PROVIDER}" = "minio" ] && infra_services+=(minio minio-init)

  log_info "启动基础数据服务：${infra_services[*]}"
  dc up -d "${infra_services[@]}"
  wait_for_container_healthy yusan_postgres 60
  wait_for_container_healthy yusan_redis 60

  log_info "构建应用镜像（api / worker / web）..."
  dc build

  log_info "执行数据库迁移与初始化种子..."
  dc run --rm --no-deps api sh -c "if [ -d apps/api/prisma/migrations ]; then pnpm --filter ./apps/api exec prisma migrate deploy; else pnpm --filter ./apps/api exec prisma db push --skip-generate; fi && pnpm --filter ./apps/api exec prisma db seed"

  log_info "启动全部服务..."
  dc up -d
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
  printf ' 首次初始化 : 首次访问首页自动进入一次性初始化向导（启用后自动永久关闭）\n'
  printf ' 接口健康   : http://127.0.0.1:%s/api/health\n' "${API_PORT}"
  printf ' 数据目录   : %s（独立隔离挂载至容器 /app/data）\n' "${DATA_DIR}"
  if [ "${STORAGE_PROVIDER}" = "minio" ]; then
    printf ' 对象存储   : 内置 MinIO（桶 %s，本机控制台 127.0.0.1:%s）\n' "${S3_BUCKET}" "${MINIO_CONSOLE_PORT}"
  else
    printf ' 对象存储   : 外部 S3 兼容存储（桶 %s）\n' "${S3_BUCKET}"
  fi
  printf ' 安全提示   : 请妥善备份 %s 与 %s/.secret，切勿泄露主密钥。\n' "${ENV_FILE}" "${DATA_DIR}"
  printf '========================================================\n'
}

main() {
  parse_args "$@"
  check_docker
  prepare_data_dir
  collect_site_config
  collect_storage_config
  write_env_file
  deploy_stack
  print_summary
}

main "$@"
