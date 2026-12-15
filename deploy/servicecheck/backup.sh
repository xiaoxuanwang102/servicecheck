#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
COMPOSE_FILE="$SCRIPT_DIR/compose.yml"
ENV_FILE="${SERVICECHECK_ENV_FILE:-$SCRIPT_DIR/.env.production}"
BACKUP_DIR="${SERVICECHECK_BACKUP_DIR:-$SCRIPT_DIR/backups}"

[ -f "$ENV_FILE" ] || { echo "缺少生产环境文件：$ENV_FILE" >&2; exit 1; }
mkdir -p "$BACKUP_DIR"
timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
archive="$BACKUP_DIR/servicecheck-$timestamp.archive.gz"

docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T mongodb \
  sh -c 'exec mongodump --quiet --username servicecheck --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --db chanl-eval --archive --gzip' \
  > "$archive"

test -s "$archive"
if command -v sha256sum >/dev/null; then
  sha256sum "$archive" > "$archive.sha256"
else
  shasum -a 256 "$archive" > "$archive.sha256"
fi
chmod 600 "$archive" "$archive.sha256"
echo "$archive"
echo "Redis 未备份：临时 API Key 与运行中队列会按设计丢失。"
