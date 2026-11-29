#!/usr/bin/env bash
# Nightly Zana backup. Encrypted database dump + config, kept 14 days
# locally and copied off-server when an rclone remote named "zana-offsite"
# exists (Cloudflare R2, Backblaze B2, Google Drive, S3 ...).
# Restore: gpg --batch --pinentry-mode loopback --passphrase-file /root/.zana-backup-pass -d FILE.gpg > db.dump
#          docker exec -i zana-api-package-postgres-1 pg_restore -U zana -d zana_db --clean < db.dump
set -euo pipefail
OUT=/root/zana-backups/nightly
PASS=/root/.zana-backup-pass
mkdir -p "$OUT" /var/lib/zana-backup
[ -f "$PASS" ] || { umask 077; openssl rand -base64 48 > "$PASS"; }
TS=$(date +%Y%m%d-%H%M)
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

docker exec zana-api-package-postgres-1 pg_dump -U zana -Fc zana_db > "$TMP/db.dump"
# Prove the dump is readable before trusting it.
docker exec -i zana-api-package-postgres-1 pg_restore --list < "$TMP/db.dump" > /dev/null

tar czf "$TMP/config.tgz" -C /root/zana-api-package docker-compose.yml .env Dockerfile 2>/dev/null || true
tar czf "$TMP/mail.tgz" /etc/postfix /etc/opendkim /etc/opendkim.conf 2>/dev/null || true

enc() { gpg --batch --yes --pinentry-mode loopback --passphrase-file "$PASS" --symmetric --cipher-algo AES256 -o "$2" "$1"; }
for f in db.dump config.tgz mail.tgz; do enc "$TMP/$f" "$OUT/zana-$TS-$f.gpg"; done

# Sundays: media volumes too.
if [ "$(date +%u)" = 7 ]; then
  for v in zana-api-package_zana_media_data zana-api-package_zana_private_media_data; do
    docker run --rm -v "$v":/data:ro -v "$TMP":/out alpine tar czf "/out/$v.tgz" -C /data . 2>/dev/null || continue
    enc "$TMP/$v.tgz" "$OUT/zana-$TS-$v.tgz.gpg"
  done
fi
chmod 600 "$OUT"/*.gpg

find "$OUT" -name 'zana-*.gpg' -mtime +14 -delete
find /root/zana-backups -maxdepth 1 -name 'db-*.dump' -mtime +10 -delete
find /root/zana-backups -maxdepth 1 -name 'api-src-*.tgz' -mtime +10 -delete

if command -v rclone >/dev/null && rclone listremotes 2>/dev/null | grep -q '^zana-offsite:'; then
  rclone copy "$OUT" zana-offsite:zana-backups --include "zana-$TS-*" --transfers 2 \
    && rclone delete zana-offsite:zana-backups --min-age 30d \
    && touch /var/lib/zana-backup/offsite.ok
fi
echo "backup $TS ok"
