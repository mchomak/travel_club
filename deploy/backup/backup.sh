#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

if [[ $# -ne 4 || $(id -u) != 0 ]]; then
  echo "Usage (as root): $0 private|website CHECKOUT BACKUP_DIR RETAIN_COUNT" >&2
  exit 2
fi
kind=$1 checkout=$2 root=$3 retain=$4
case "$kind" in
  private) service=postgres; db='"$POSTGRES_DB"' ;;
  website) service=website-postgres; db='"${WEBSITE_DATABASE_NAME:-travel_club_website}"' ;;
  *) echo "Unknown backup target" >&2; exit 2 ;;
esac
[[ $retain =~ ^[1-9][0-9]*$ && ${#retain} -le 4 ]] || { echo "Invalid retention count" >&2; exit 2; }
[[ $checkout = /* && $root = /* && -f $checkout/compose.deploy.yaml ]] || { echo "Use absolute checkout and backup paths" >&2; exit 2; }
[[ ! -L $root && ! -L $root/$kind ]] || { echo "Backup directories must not be symlinks" >&2; exit 1; }
install -d -m 0700 -- "$root" "$root/$kind"
[[ $(stat -c %u "$root") = 0 && $(stat -c %u "$root/$kind") = 0 ]] || { echo "Backup directories must be root-owned" >&2; exit 1; }
chmod 0700 -- "$root" "$root/$kind"
exec 9>"$root/$kind/.lock"
flock -n 9 || { echo "Backup already running: $kind" >&2; exit 1; }
cd "$checkout"
compose=(docker compose -p travel_club -f compose.deploy.yaml)
tmp=$(mktemp "$root/$kind/.dump.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
"${compose[@]}" exec -T "$service" sh -lc "pg_dump -U \"\$POSTGRES_USER\" -d $db -Fc" < /dev/null > "$tmp"
test -s "$tmp"
"${compose[@]}" exec -T "$service" pg_restore --list < "$tmp" > /dev/null
# A unique suffix avoids collisions between runs started in the same second.
name="$(date -u +%Y%m%dT%H%M%S%N)-$(basename "$tmp" | cut -d. -f3).dump"
mv -- "$tmp" "$root/$kind/$name"
trap - EXIT
# Only delete our own completed dumps, after the new archive has been verified.
find "$root/$kind" -maxdepth 1 -type f -name '????????T???????????????-????????.dump' -printf '%f\n' |
  LC_ALL=C sort -r | tail -n "+$((retain + 1))" |
  while IFS= read -r old; do rm -f -- "$root/$kind/$old"; done
printf 'Backup verified: %s\n' "$root/$kind/$name"
