#!/usr/bin/env bash
# 御三万象跨版本零数据丢失平滑升级脚本，升级前通过 SQLite VACUUM INTO 执行一致性在线快照备份

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.yml"
ENV_FILE="${PROJECT_ROOT}/.env"
DATA_DIR=""
BACKUP_DIR=""
BACKUP_FILE=""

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

resolve_data_dir() {
  local raw_dir="${DATA_HOST_DIR:-}"
  if [ -z "${raw_dir}" ]; then
    DATA_DIR="${PROJECT_ROOT}/data"
  elif [[ "${raw_dir}" = /* ]]; then
    DATA_DIR="${raw_dir}"
  else
    DATA_DIR="$(cd "${SCRIPT_DIR}" && mkdir -p "${raw_dir}" && cd "${raw_dir}" && pwd)"
  fi
  BACKUP_DIR="${DATA_DIR}/backups"
}

read_locked_port() {
  local ports_file="$1" key="$2"
  grep -Eo "\"${key}\"[[:space:]]*:[[:space:]]*[0-9]+" "${ports_file}" 2>/dev/null | head -n 1 | grep -Eo '[0-9]+$' || true
}

load_locked_ports() {
  local ports_file="${DATA_DIR}/ports.json" locked_web="" locked_api=""
  if [ -f "${ports_file}" ]; then
    locked_web="$(read_locked_port "${ports_file}" webPort)"
    locked_api="$(read_locked_port "${ports_file}" apiPort)"
    [ -z "${WEB_PORT:-}" ] && [ -n "${locked_web}" ] && WEB_PORT="${locked_web}"
    [ -z "${API_PORT:-}" ] && [ -n "${locked_api}" ] && API_PORT="${locked_api}"
  fi
  export WEB_PORT="${WEB_PORT:-3000}"
  export API_PORT="${API_PORT:-3001}"
}

ensure_data_permissions() {
  mkdir -p "${DATA_DIR}/media" "${BACKUP_DIR}"
  if [ "$(id -u)" = "0" ]; then
    chown -R 1000:1000 "${DATA_DIR}"
    chmod 700 "${BACKUP_DIR}"
  elif [ "$(id -u)" = "1000" ]; then
    chmod 700 "${BACKUP_DIR}"
  else
    chmod 777 "${DATA_DIR}" "${DATA_DIR}/media" "${BACKUP_DIR}"
    log_warn "当前宿主机 UID ($(id -u)) 非 1000，已放宽 ${DATA_DIR} 写权限以供容器 node (UID 1000) 写入；生产建议执行 sudo chown -R 1000:1000 \"${DATA_DIR}\" && chmod 700 \"${BACKUP_DIR}\"。"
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
  resolve_data_dir
  load_locked_ports
  ensure_data_permissions
}

copy_static_sqlite_files() {
  local host_snapshot="$1"
  log_warn "容器与宿主机 sqlite3 均不可用，回退复制静态 SQLite 文件（含 WAL/SHM）。"
  cp "${DATA_DIR}/yusan.db" "${host_snapshot}"
  if [ -f "${DATA_DIR}/yusan.db-wal" ]; then
    cp "${DATA_DIR}/yusan.db-wal" "${host_snapshot}-wal"
    chmod 600 "${host_snapshot}-wal"
  fi
  if [ -f "${DATA_DIR}/yusan.db-shm" ]; then
    cp "${DATA_DIR}/yusan.db-shm" "${host_snapshot}-shm"
    chmod 600 "${host_snapshot}-shm"
  fi
}

backup_sqlite_database() {
  local timestamp snapshot_name container_snapshot host_snapshot escaped_container escaped_host running api_image
  timestamp="$(date +%Y%m%d_%H%M%S)"
  snapshot_name="yusan-pre-upgrade-${timestamp}.db"
  container_snapshot="/app/data/backups/${snapshot_name}"
  host_snapshot="${BACKUP_DIR}/${snapshot_name}"
  escaped_container="${container_snapshot//\'/\'\'}"
  escaped_host="${host_snapshot//\'/\'\'}"
  running="$(docker inspect --format '{{.State.Running}}' yusan_api 2>/dev/null || printf 'false')"
  api_image="$(dc images -q api 2>/dev/null | awk 'NR==1{print; exit}' || true)"

  if [ "${running}" = "true" ] && dc exec -T api test -f /app/data/yusan.db; then
    log_info "通过运行中容器执行 SQLite 一致性在线快照（VACUUM INTO）..."
    dc exec -T api sqlite3 -cmd ".timeout 10000" /app/data/yusan.db "VACUUM INTO '${escaped_container}'"
  elif [ -f "${DATA_DIR}/yusan.db" ]; then
    if command -v sqlite3 >/dev/null 2>&1; then
      log_info "容器已停止，使用宿主机 sqlite3 执行一致性快照（VACUUM INTO）..."
      sqlite3 -cmd ".timeout 10000" "${DATA_DIR}/yusan.db" "VACUUM INTO '${escaped_host}'"
    elif [ -n "${api_image}" ]; then
      log_info "容器已停止，使用现有 API 镜像内 sqlite3 执行一致性快照（VACUUM INTO）..."
      dc run --rm --no-deps --entrypoint sqlite3 api -cmd ".timeout 10000" /app/data/yusan.db "VACUUM INTO '${escaped_container}'"
    else
      copy_static_sqlite_files "${host_snapshot}"
    fi
  else
    log_info "未检测到存量 yusan.db（首次部署环境），跳过升级前快照。"
    return 0
  fi

  if [ ! -s "${host_snapshot}" ]; then
    rm -f "${host_snapshot}" "${host_snapshot}-wal" "${host_snapshot}-shm"
    log_error "SQLite 快照文件为空，升级已中止以保护存量数据。"
    exit 1
  fi
  [ "$(id -u)" = "0" ] && chown 1000:1000 "${host_snapshot}"
  chmod 600 "${host_snapshot}"
  BACKUP_FILE="${host_snapshot}"
  log_info "SQLite 一致性快照已完成：${BACKUP_FILE}"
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
  log_error "健康检查超时：${url}"
  return 1
}

rebuild_and_restart() {
  log_info "完整保留 ${DATA_DIR} 目录（yusan.db / media / .secret / ports.json / backups），重建并平滑重启容器（Web=${WEB_PORT}, API=${API_PORT}）..."
  dc up -d --build --remove-orphans
  wait_for_container_healthy yusan_api 90
  wait_for_container_healthy yusan_web 60
  wait_for_http "http://127.0.0.1:${API_PORT:-3001}/api/health" 30
  wait_for_http "http://127.0.0.1:${WEB_PORT:-3000}/api/health" 30
  log_info "升级后 API 与 Web 健康检查全部通过。"
}

main() {
  check_prerequisites
  backup_sqlite_database
  rebuild_and_restart
  printf '\n[DONE] 跨版本平滑升级完成，data 目录与锁定端口（Web=%s / API=%s）已完整保留。\n' "${WEB_PORT}" "${API_PORT}"
  if [ -n "${BACKUP_FILE}" ]; then
    printf '[DONE] 升级前一致性快照路径：%s\n' "${BACKUP_FILE}"
  fi
}

main "$@"
