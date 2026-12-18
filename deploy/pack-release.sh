#!/usr/bin/env bash
# 御三万象双包脱敏发版脚本，委托 scripts/release.mjs 在 releases/v<version>/ 输出成品与校验文件

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
RELEASE_SCRIPT="${PROJECT_ROOT}/scripts/release.mjs"

log_error() { printf '[ERROR] %s\n' "$*" >&2; }

main() {
  if ! command -v node >/dev/null 2>&1; then
    log_error "未找到 Node.js，无法执行发版脚本。"
    exit 1
  fi
  if [ ! -f "${RELEASE_SCRIPT}" ]; then
    log_error "未找到发版核心脚本：${RELEASE_SCRIPT}"
    exit 1
  fi
  exec node "${RELEASE_SCRIPT}" "$@"
}

main "$@"
