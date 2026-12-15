#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
COMPOSE_FILE="$SCRIPT_DIR/compose.yml"
ENV_FILE="${SERVICECHECK_ENV_FILE:-$SCRIPT_DIR/.env.production}"

archive="${1:-}"
confirmation="${2:-}"
[ -f "$ENV_FILE" ] || { echo "缺少生产环境文件：$ENV_FILE" >&2; exit 1; }
[ -n "$archive" ] && [ -f "$archive" ] || { echo "用法：restore.sh <backup.archive.gz> --confirm-drop" >&2; exit 1; }
[ "$confirmation" = "--confirm-drop" ] || { echo "恢复会覆盖 chanl-eval 数据库；请显式传入 --confirm-drop" >&2; exit 1; }

if [ -f "$archive.sha256" ]; then
  if command -v sha256sum >/dev/null; then
    sha256sum -c "$archive.sha256"
  else
    shasum -a 256 -c "$archive.sha256"
  fi
fi

docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T mongodb \
  sh -c 'exec mongorestore --quiet --username servicecheck --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --db chanl-eval --archive --gzip --drop' \
  < "$archive"

echo "MongoDB 恢复完成。Redis 临时 Key 不在备份中，请用户回模型设置重新配置。"
