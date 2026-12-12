#!/usr/bin/env bash
set -euo pipefail

# SparKüche — Ein-Befehl-Migration auf den lokalen Heimserver (sparkueche.local)
#
# Verwendung:
#   1) Direkt auf dem Heimserver (im geklonten Repository-Stamm):
#        ./scripts/migrate_to_local_server.sh
#
#   2) Von deinem PC/Laptop per SSH auf den Heimserver:
#        ./scripts/migrate_to_local_server.sh faule@sparkueche.local
#      oder mit benutzerdefiniertem Zielpfad:
#        TARGET_DIR=/home/faule/Sparkueche ./scripts/migrate_to_local_server.sh faule@192.168.2.38

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
TARGET_HOST="${1:-${TARGET_HOST:-}}"
TARGET_DIR="${TARGET_DIR:-/home/faule/Sparkueche}"

echo "=== SparKüche — Migration auf lokalen Server ==="
echo "Quell-Repository : ${REPO_ROOT}"
echo "Ziel-Verzeichnis : ${TARGET_HOST:+${TARGET_HOST}:}${TARGET_DIR}"
echo ""

echo "[1/5] Node-Abhängigkeiten prüfen & Frontend für Server bauen (sparkueche/frontend_dist) …"
cd "${REPO_ROOT}"
if [[ ! -d node_modules ]] || [[ ! -x node_modules/.bin/vite ]]; then
  if [[ -f package-lock.json ]]; then
    npm ci --legacy-peer-deps
  else
    npm install --no-package-lock --legacy-peer-deps
  fi
fi
npm run build:server
if [[ ! -f "${REPO_ROOT}/sparkueche/frontend_dist/index.html" ]]; then
  echo "FEHLER: sparkueche/frontend_dist/index.html wurde nicht erzeugt." >&2
  exit 1
fi
echo "Frontend gebaut ($(find "${REPO_ROOT}/sparkueche/frontend_dist" -type f | wc -l) Dateien inkl. Studio-Produktfotos)."

if [[ -n "${TARGET_HOST}" ]]; then
  echo "[2/5] Vorab-Backup auf ${TARGET_HOST} erstellen (bestehende SQLite-DB schützen) …"
  ssh "${TARGET_HOST}" "bash -lc '
    if [[ -f \"${TARGET_DIR}/spar_kueche.db\" ]] && [[ -x \"${TARGET_DIR}/.venv/bin/python3\" ]]; then
      cd \"${TARGET_DIR}\" && PYTHONPATH=\"${TARGET_DIR}\" \"${TARGET_DIR}/.venv/bin/python3\" scripts/backup_db.py
    fi
  '"

  echo "[3/5] Server-Code & frontend_dist per rsync nach ${TARGET_HOST}:${TARGET_DIR} übertragen …"
  echo "      (Geschützt: .env, .venv/, spar_kueche.db*, data/, Backups)"
  ssh "${TARGET_HOST}" "mkdir -p \"${TARGET_DIR}\""
  rsync -avz --delete \
    --exclude='.env' \
    --exclude='.env.*' \
    --exclude='.venv/' \
    --exclude='__pycache__/' \
    --exclude='.pytest_cache/' \
    --exclude='.ruff_cache/' \
    --exclude='*.db*' \
    --exclude='*.bak-*' \
    --exclude='*.sqlite*' \
    --exclude='data/' \
    --exclude='*.crt' \
    --exclude='*.key' \
    --exclude='*.pem' \
    "${REPO_ROOT}/sparkueche/" "${TARGET_HOST}:${TARGET_DIR}/"

  echo "[4/5] Python-Umgebung & Berechtigungen auf ${TARGET_HOST} aktualisieren …"
  ssh -t "${TARGET_HOST}" "bash -lc '
    set -euo pipefail
    cd \"${TARGET_DIR}\"
    chmod +x scripts/*.sh
    [[ -f .githooks/pre-commit ]] && chmod +x .githooks/pre-commit || true
    [[ -f .env ]] || { cp -n .env.example .env && chmod 600 .env; }
    if [[ ! -d .venv ]]; then
      python3 -m venv .venv
    fi
    .venv/bin/pip install -q --upgrade pip
    .venv/bin/pip install -q -r requirements.txt
    echo \"[5/5] deploy_server.sh auf ${TARGET_HOST} ausführen …\"
    ./scripts/deploy_server.sh
  '"
else
  echo "[2/5] Lokales Vorab-Backup prüfen …"
  if [[ -f "${TARGET_DIR}/spar_kueche.db" ]] && [[ -x "${TARGET_DIR}/.venv/bin/python3" ]]; then
    (cd "${TARGET_DIR}" && PYTHONPATH="${TARGET_DIR}" "${TARGET_DIR}/.venv/bin/python3" scripts/backup_db.py)
  fi

  if [[ "${REPO_ROOT}/sparkueche" != "${TARGET_DIR}" ]]; then
    echo "[3/5] Dateien lokal nach ${TARGET_DIR} synchronisieren (.env, .venv, DB & data/ bleiben erhalten) …"
    mkdir -p "${TARGET_DIR}"
    if command -v rsync >/dev/null 2>&1; then
      rsync -a --delete \
        --exclude='.env' \
        --exclude='.env.*' \
        --exclude='.venv/' \
        --exclude='__pycache__/' \
        --exclude='.pytest_cache/' \
        --exclude='.ruff_cache/' \
        --exclude='*.db*' \
        --exclude='*.bak-*' \
        --exclude='*.sqlite*' \
        --exclude='data/' \
        --exclude='*.crt' \
        --exclude='*.key' \
        --exclude='*.pem' \
        "${REPO_ROOT}/sparkueche/" "${TARGET_DIR}/"
    else
      tar -C "${REPO_ROOT}/sparkueche" \
        --exclude='.env' --exclude='.env.*' --exclude='.venv' --exclude='__pycache__' \
        --exclude='*.db*' --exclude='*.sqlite*' --exclude='data' -cf - . | tar -C "${TARGET_DIR}" -xf -
    fi
  else
    echo "[3/5] Ausführung direkt im Zielverzeichnis ${TARGET_DIR} …"
  fi

  echo "[4/5] Python-Umgebung & Konfiguration in ${TARGET_DIR} aktualisieren …"
  cd "${TARGET_DIR}"
  chmod +x scripts/*.sh
  [[ -f .githooks/pre-commit ]] && chmod +x .githooks/pre-commit || true
  [[ -f .env ]] || { cp -n .env.example .env && chmod 600 .env; }
  if [[ ! -d .venv ]]; then
    python3 -m venv .venv
  fi
  .venv/bin/pip install -q --upgrade pip
  .venv/bin/pip install -q -r requirements.txt

  echo "[5/5] deploy_server.sh ausführen …"
  ./scripts/deploy_server.sh
fi

echo ""
echo "=== Migration abgeschlossen! SparKüche erreichbar unter: https://sparkueche.local ==="
