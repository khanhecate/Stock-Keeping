#!/usr/bin/env bash
# Jalankan aplikasi desktop JavaFX.
#
# Alamat database, password, dan server Web diisi di layar login saat pertama kali dibuka.
# scripts/.env.local (tidak ikut git) opsional: JAVA_HOME, MVN, dan isian awal form
# (DB_HOST, DB_PORT, DB_NAME, DB_USER, WEB_URL). DB_PASSWORD di file itu tidak dipakai lagi.
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -f scripts/.env.local ]; then
  set -a; . scripts/.env.local; set +a
fi

unset DB_PASSWORD # password hanya dari layar login
MVN="${MVN:-$(command -v mvn || true)}"
[ -n "$MVN" ] || { echo "Maven tidak ditemukan. Pasang Maven atau set MVN=/path/ke/mvn"; exit 1; }

echo ">> Menjalankan aplikasi..."
exec "$MVN" -q -B javafx:run
