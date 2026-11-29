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
# Daily email copy: the encrypted files zipped and mailed off the server.
# Recipient: /etc/zana/backup-to, else admin@zanaride.rw (forwards to the owner).
# The files stay AES-256 encrypted inside the zip; the passphrase never leaves
# this server (/root/.zana-backup-pass), so a leaked mailbox leaks nothing.
BACKUP_TO="${ZANA_BACKUP_TO:-$(cat /etc/zana/backup-to 2>/dev/null || echo admin@zanaride.rw)}"
if [ -n "$BACKUP_TO" ] && [ "${ZANA_BACKUP_EMAIL:-1}" = 1 ]; then
  python3 - "$OUT" "$TS" "$BACKUP_TO" <<'PY' && touch /var/lib/zana-backup/offsite.ok || echo "backup email failed"
import sys, os, glob, zipfile, subprocess, email.message
out, ts, to = sys.argv[1:4]
files = sorted(glob.glob(f"{out}/zana-{ts}-*.gpg"))
limit = 15 * 1024 * 1024   # base64 adds a third: stays under the 25 MB mail limits
core = [f for f in files if "media" not in f]
media = [f for f in files if "media" in f]
pick, size, skipped = [], 0, []
for f in core + media:
    n = os.path.getsize(f)
    if size + n <= limit: pick.append(f); size += n
    else: skipped.append(os.path.basename(f))
zpath = f"/tmp/zana-backup-{ts}.zip"
with zipfile.ZipFile(zpath, "w", zipfile.ZIP_STORED) as z:  # already compressed + encrypted
    for f in pick: z.write(f, os.path.basename(f))
m = email.message.EmailMessage()
m["From"] = "Zana Backups <noreply@zanaride.rw>"
m["To"] = to
m["Subject"] = f"Zana daily backup {ts}"
m["Auto-Submitted"] = "auto-generated"
lines = [f"Daily Zana backup, {ts} (server time).", "", "Included:"] + [f"  {os.path.basename(f)}  ({os.path.getsize(f)//1024} KB)" for f in pick]
if skipped: lines += ["", "Too large to email (kept on the server, 14 days):"] + [f"  {s}" for s in skipped]
lines += ["", "The files are AES-256 encrypted. The passphrase is on the server at /root/.zana-backup-pass;",
          "keep a copy of it somewhere safe (a password manager), never in this mailbox.",
          "Decrypt: gpg -d zana-...-db.dump.gpg > db.dump"]
m.set_content("\n".join(lines))
with open(zpath, "rb") as fh:
    m.add_attachment(fh.read(), maintype="application", subtype="zip", filename=os.path.basename(zpath))
os.remove(zpath)
subprocess.run(["/usr/sbin/sendmail", "-t", "-f", "noreply@zanaride.rw"], input=m.as_bytes(), check=True)
print(f"emailed {len(pick)} files ({size//1024} KB) to {to.split('@')[0][:1]}***@{to.split('@')[-1]}")
PY
fi
echo "backup $TS ok"
