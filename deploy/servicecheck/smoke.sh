#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${1:-${SERVICECHECK_BASE_URL:-}}"
[ -n "$BASE_URL" ] || { echo "用法：smoke.sh https://servicecheck.example.com" >&2; exit 1; }
BASE_URL="${BASE_URL%/}"

for command in curl jq; do
  command -v "$command" >/dev/null || { echo "缺少命令：$command" >&2; exit 1; }
done

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT
jar_a="$tmp_dir/a.cookies"
jar_b="$tmp_dir/b.cookies"
headers="$tmp_dir/workspace.headers"

expect_status() {
  local expected="$1" url="$2"
  local actual
  actual="$(curl -sS -o /dev/null -w '%{http_code}' "$url")"
  [ "$actual" = "$expected" ] || { echo "$url 期望 $expected，实际 $actual" >&2; exit 1; }
}

expect_status 200 "$BASE_URL/"
expect_status 200 "$BASE_URL/health/live"
expect_status 200 "$BASE_URL/health/ready"
for path in conversation-tasks evaluation-tasks optimization-tasks; do
  expect_status 200 "$BASE_URL/$path"
done

curl -sS -D "$headers" -c "$jar_a" "$BASE_URL/api/v1/workspace" > "$tmp_dir/workspace-a.json"
curl -sS -c "$jar_b" "$BASE_URL/api/v1/workspace" > "$tmp_dir/workspace-b.json"
grep -qi 'set-cookie:.*HttpOnly' "$headers"
grep -qi 'set-cookie:.*Secure' "$headers"
grep -qi 'set-cookie:.*SameSite=Lax' "$headers"

curl -sS -b "$jar_a" "$BASE_URL/api/v1/servicecheck/projects" > "$tmp_dir/projects.json"
project_id="$(jq -r '.projects[] | select(.isDemo == true) | .id' "$tmp_dir/projects.json" | head -n 1)"
[ -n "$project_id" ] && [ "$project_id" != null ] || { echo "未找到只读演示项目" >&2; exit 1; }

cross_status="$(curl -sS -b "$jar_b" -o /dev/null -w '%{http_code}' "$BASE_URL/api/v1/servicecheck/projects/$project_id")"
[ "$cross_status" = 404 ] || { echo "跨工作区读取未被拒绝：$cross_status" >&2; exit 1; }

curl -sS -b "$jar_a" "$BASE_URL/api/v1/servicecheck/projects/$project_id/optimization-tasks" > "$tmp_dir/tasks.json"
task_id="$(jq -r '(.tasks // .)[]? | select(.isDemo == true) | (.id // ._id)' "$tmp_dir/tasks.json" | head -n 1)"
if [ -n "$task_id" ] && [ "$task_id" != null ]; then
  curl -sS -b "$jar_a" "$BASE_URL/api/v1/servicecheck/projects/$project_id/optimization-tasks/$task_id/export?format=json" > "$tmp_dir/export.json"
  if grep -Eqi 'api[_-]?key|workspaceId|rawResponse|hidden.*(transcript|expected)' "$tmp_dir/export.json"; then
    echo "安全导出包含禁止字段" >&2
    exit 1
  fi
fi

dd if=/dev/zero of="$tmp_dir/too-large.txt" bs=1048576 count=2 status=none
printf x >> "$tmp_dir/too-large.txt"
upload_status="$(curl -sS -b "$jar_a" -o /dev/null -w '%{http_code}' -F "file=@$tmp_dir/too-large.txt;type=text/plain" "$BASE_URL/api/v1/servicecheck/knowledge-files/parse")"
[ "$upload_status" = 413 ] || { echo "超大小上传期望 413，实际 $upload_status" >&2; exit 1; }

echo "ServiceCheck smoke 通过：同源页面、健康、Cookie、演示项目、任务中心、跨工作区隔离、上传限制与安全导出。"
