#!/usr/bin/env bash
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/checkout" "$work/backups"
touch "$work/checkout/compose.deploy.yaml"
cat > "$work/bin/id" <<'SH'
#!/bin/sh
echo 0
SH
cat > "$work/bin/stat" <<'SH'
#!/bin/sh
echo 0
SH
cat > "$work/bin/docker" <<'SH'
#!/bin/sh
printf "%s\n" "$*" >> "$DOCKER_LOG"
case "$*" in
  *pg_dump*) cat > "$DOCKER_STDIN"; [ "${FAIL_DUMP:-0}" = 0 ] || exit 1; printf 'valid dump' ;;
  *pg_restore*) [ "${FAIL_VERIFY:-0}" = 0 ] || exit 1; cat >/dev/null ;;
  *) exit 1 ;;
esac
SH
chmod +x "$work/bin/"*
export PATH="$work/bin:$PATH" DOCKER_LOG="$work/docker.log" DOCKER_STDIN="$work/docker-stdin"
script=$(cd "$(dirname "$0")" && pwd)/backup.sh
printf "parent input\n" | bash "$script" private "$work/checkout" "$work/backups" 2
[ ! -s "$DOCKER_STDIN" ]
[ "$(find "$work/backups/private" -name '*.dump' | wc -l)" -eq 1 ]
if FAIL_DUMP=1 bash "$script" private "$work/checkout" "$work/backups" 2; then exit 1; fi
[ "$(find "$work/backups/private" -type f ! -name '.lock' | wc -l)" -eq 1 ]
if FAIL_VERIFY=1 bash "$script" private "$work/checkout" "$work/backups" 2; then exit 1; fi
[ "$(find "$work/backups/private" -type f ! -name '.lock' | wc -l)" -eq 1 ]
bash "$script" website "$work/checkout" "$work/backups" 2
[ "$(find "$work/backups/website" -name '*.dump' | wc -l)" -eq 1 ]
grep -F 'exec -T postgres sh -lc pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' "$DOCKER_LOG" >/dev/null
grep -F 'exec -T website-postgres sh -lc pg_dump -U "$POSTGRES_USER" -d "${WEBSITE_DATABASE_NAME:-travel_club_website}" -Fc' "$DOCKER_LOG" >/dev/null
for i in 1 2 3; do bash "$script" private "$work/checkout" "$work/backups" 2; done
[ "$(find "$work/backups/private" -name '*.dump' | wc -l)" -eq 2 ]
echo 'backup tests passed'
