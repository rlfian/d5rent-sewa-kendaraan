#!/bin/sh
# Skrip deploy DriveFive di VPS. Dipasang (disalin, milik root) ke /usr/local/bin/drivefive-deploy
# oleh deploy/setup-vps.sh dan dijalankan lewat sudo oleh kunci SSH deploy GitHub Actions.
# Argumen opsional: SHA commit (40 karakter hex) yang harus sudah ada di origin/main.
# Langkah: git fetch -> fast-forward ke origin/main -> docker compose up -d --build
#          -> tunggu app sehat -> bila gagal, kembali ke commit sebelumnya.
set -eu

APP_DIR="${DRIVEFIVE_DIR:-/root/d5rent-sewa-kendaraan}"
SHA="${1:-}"

case "$SHA" in
  "") ;;
  *[!0-9a-f]*) echo "Argumen bukan SHA commit." >&2; exit 2 ;;
  *) [ "${#SHA}" -eq 40 ] || { echo "SHA commit harus 40 karakter." >&2; exit 2; } ;;
esac

# /run hanya bisa ditulis root; /var/lock bisa ditulis semua user (file milik user lain
# di sana tidak bisa dibuka root karena fs.protected_regular, sehingga deploy macet).
exec 9>/run/drivefive-deploy.lock
flock -w 600 9 || { echo "Deploy lain masih berjalan." >&2; exit 75; }

cd "$APP_DIR"
log() { echo "[$(date -u +%H:%M:%S)] $*"; }

git fetch --quiet origin main
if [ -n "$SHA" ] && ! git merge-base --is-ancestor "$SHA" origin/main; then
  echo "Commit $SHA tidak ada di origin/main." >&2
  exit 1
fi

SEBELUM="$(git rev-parse HEAD)"
if [ "$SEBELUM" = "$(git rev-parse origin/main)" ]; then
  log "Sudah versi terbaru ($(git rev-parse --short HEAD)); tetap memastikan kontainer berjalan."
fi
git merge --ff-only --quiet origin/main
log "Kode: $(git rev-parse --short "$SEBELUM") -> $(git rev-parse --short HEAD)"

tunggu_sehat() {
  i=0
  while [ "$i" -lt 40 ]; do
    cid="$(docker compose ps -q app)"
    status="$(docker inspect -f '{{.State.Health.Status}}' "$cid" 2>/dev/null || echo unknown)"
    [ "$status" = "healthy" ] && return 0
    i=$((i + 1))
    sleep 3
  done
  return 1
}

log "Build dan jalankan ulang kontainer..."
docker compose up -d --build --remove-orphans

if tunggu_sehat; then
  docker image prune -f >/dev/null 2>&1 || true
  log "Deploy berhasil: $(git rev-parse --short HEAD)"
  exit 0
fi

log "App tidak sehat. Log terakhir:"
docker compose logs --tail 40 app || true
log "Rollback ke $(git rev-parse --short "$SEBELUM")..."
git reset --hard --quiet "$SEBELUM"
docker compose up -d --build --remove-orphans
tunggu_sehat && log "Rollback selesai, app sehat." || log "Rollback selesai, app MASIH tidak sehat: periksa manual."
exit 1
