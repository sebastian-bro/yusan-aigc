#!/usr/bin/env bash
# 御三智能跨版本零数据丢失平滑升级脚本，执行一致性在线快照备份、增量迁移与持久化卷平滑重启

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.yml"
ENV_FILE="${PROJECT_ROOT}/.env"
DATA_DIR="${PROJECT_ROOT}/data"
BACKUP_DIR="${DATA_DIR}/backups"

log_info() { printf '[INFO] %s\n' "$*"; }
log_error() { printf '[ERROR] %s\n' "$*" >&2; }

dc() {
  if [ -f "${ENV_FILE}" ]; then
    docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" "$@"
  else
    docker compose -f "${COMPOSE_FILE}" "$@"
  fi
}

check_prerequisites() {
  if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
    log_error "Docker 或 Docker Compose v2 不可用。"
    exit 1
  fi
  if [ -f "${ENV_FILE}" ]; then
    set -a
    source "${ENV_FILE}"
    set +a
  fi
  mkdir -p "${BACKUP_DIR}"
  chmod 700 "${BACKUP_DIR}"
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

backup_database() {
  local timestamp backup_file
  timestamp="$(date +%Y%m%d_%H%M%S)"
  backup_file="${BACKUP_DIR}/yusan_pg_${timestamp}.sql.gz"

  log_info "确保 PostgreSQL 就绪并执行一致性在线快照备份..."
  dc up -d postgres
  wait_for_container_healthy yusan_postgres 60
  dc exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --single-transaction --clean --if-exists' | gzip > "${backup_file}"

  if [ ! -s "${backup_file}" ]; then
    rm -f "${backup_file}"
    log_error "数据库快照备份文件为空，升级已中止以保护存量数据。"
    exit 1
  fi
  chmod 600 "${backup_file}"
  BACKUP_FILE="${backup_file}"
  log_info "一致性快照备份完成：${BACKUP_FILE}"
}

rebuild_and_restart() {
  log_info "重新构建应用镜像..."
  dc build

  log_info "执行非破坏性 Prisma 增量迁移..."
  dc run --rm --no-deps api sh -c "if [ -d apps/api/prisma/migrations ]; then pnpm --filter ./apps/api exec prisma migrate deploy; else pnpm --filter ./apps/api exec prisma db push --skip-generate; fi"

  log_info "完整保留 data 目录与持久化卷（yusan_pg_data / yusan_redis_data / yusan_minio_data）平滑重启服务..."
  dc up -d --remove-orphans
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
  log_error "健康检查超时：${url}"
  return 1
}

verify_health() {
  wait_for_container_healthy yusan_api 90
  wait_for_container_healthy yusan_web 60
  wait_for_http "http://127.0.0.1:${API_PORT:-13101}/api/health" 30
  wait_for_http "http://127.0.0.1:${WEB_PORT:-13100}/api/health" 30
  log_info "升级后 API 与 Web 健康检查全部通过。"
}

main() {
  check_prerequisites
  backup_database
  rebuild_and_restart
  verify_health
  printf '\n[DONE] 跨版本平滑升级完成，存量数据、data 目录与持久化卷已完整保留。\n'
  printf '[DONE] 如需回滚数据库，可使用本次一致性快照：%s\n' "${BACKUP_FILE}"
}

main "$@"
