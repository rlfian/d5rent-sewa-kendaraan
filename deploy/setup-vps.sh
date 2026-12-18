#!/bin/sh
# Pemasangan sekali di VPS untuk deploy otomatis dari GitHub Actions. Jalankan sebagai root:
#   sudo sh deploy/setup-vps.sh <user-ssh> "<kunci-publik-deploy>"
# Contoh:
#   sudo sh deploy/setup-vps.sh rio "ssh-ed25519 AAAA... github-actions-deploy"
# Yang dilakukan:
#   1. Menyalin deploy/drivefive-deploy.sh ke /usr/local/bin/drivefive-deploy (milik root, 755),
#      sehingga isi repo tidak bisa mengubah skrip yang dijalankan sebagai root.
#   2. Sudoers: <user> boleh menjalankan HANYA skrip itu tanpa password.
#   3. authorized_keys <user>: kunci deploy dipaksa menjalankan skrip itu saja
#      (tanpa shell, tanpa port forwarding, tanpa PTY).
set -eu

USER_SSH="${1:?Sebutkan user SSH, misalnya rio}"
PUBKEY="${2:?Sebutkan kunci publik deploy di antara tanda kutip}"
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"

[ "$(id -u)" -eq 0 ] || { echo "Jalankan dengan sudo." >&2; exit 1; }
id "$USER_SSH" >/dev/null 2>&1 || { echo "User $USER_SSH tidak ada." >&2; exit 1; }
case "$PUBKEY" in
  ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-*) ;;
  *) echo "Kunci publik tidak dikenali." >&2; exit 1 ;;
esac

install -o root -g root -m 755 "$SRC_DIR/drivefive-deploy.sh" /usr/local/bin/drivefive-deploy
echo "OK  /usr/local/bin/drivefive-deploy"

SUDOERS=/etc/sudoers.d/drivefive-deploy
TMP="$(mktemp)"
echo "$USER_SSH ALL=(root) NOPASSWD: /usr/local/bin/drivefive-deploy" > "$TMP"
visudo -cf "$TMP" >/dev/null
install -o root -g root -m 440 "$TMP" "$SUDOERS"
rm -f "$TMP"
echo "OK  $SUDOERS"

HOME_DIR="$(getent passwd "$USER_SSH" | cut -d: -f6)"
AK="$HOME_DIR/.ssh/authorized_keys"
install -d -o "$USER_SSH" -g "$USER_SSH" -m 700 "$HOME_DIR/.ssh"
touch "$AK"
KEYBODY="$(echo "$PUBKEY" | awk '{print $2}')"
if grep -q "$KEYBODY" "$AK"; then
  echo "OK  kunci deploy sudah ada di $AK"
else
  # $SSH_ORIGINAL_COMMAND = SHA commit dari workflow; divalidasi oleh skrip deploy.
  printf '%s %s\n' 'command="sudo -n /usr/local/bin/drivefive-deploy \"$SSH_ORIGINAL_COMMAND\"",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty' "$PUBKEY" >> "$AK"
  echo "OK  kunci deploy ditambahkan ke $AK (dibatasi ke skrip deploy)"
fi
chown "$USER_SSH:$USER_SSH" "$AK"
chmod 600 "$AK"

echo
echo "Selesai. Uji dari komputer lain:  ssh -i <kunci-privat-deploy> -p <port> $USER_SSH@<host>"
