#!/usr/bin/env bash
set -euo pipefail

# SparKüche — Sicheres Server-Update mit Vorab-WAL-Backup, Tests und Rollback-Info

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT}"

echo "=== SparKüche Server-Update ==="
if [[ -f "${ROOT}/spar_kueche.db" ]] && [[ -x "${ROOT}/.venv/bin/python3" ]]; then
  echo "[1/4] SQLite-WAL-Backup erstellen …"
  BACKUP_FILE="$(PYTHONPATH="${ROOT}" "${ROOT}/.venv/bin/python3" "${ROOT}/scripts/backup_db.py")"
  echo "      ${BACKUP_FILE}"
else
  echo "[1/4] Keine bestehende spar_kueche.db gefunden — Ersteinrichtung."
fi

if [[ -d "${ROOT}/.git" ]]; then
  echo "[2/4] Git-Arbeitsstand prüfen …"
  git status --short || true
else
  echo "[2/4] Kein .git-Verzeichnis in ${ROOT} — übersprungen."
fi

REPO_PARENT="$(cd "${ROOT}/.." && pwd)"
if [[ -f "${REPO_PARENT}/package.json" ]] && command -v npm >/dev/null 2>&1; then
  echo "[3/4] Frontend aktualisieren (npm run build:server) …"
  (
    cd "${REPO_PARENT}"
    if [[ ! -d node_modules ]] || [[ ! -x node_modules/.bin/vite ]]; then
      if [[ -f package-lock.json ]]; then
        npm ci --legacy-peer-deps
      else
        npm install --no-package-lock --legacy-peer-deps
      fi
    fi
    npm run build:server
  )
else
  echo "[3/4] Verwende vorhandenes frontend_dist …"
fi

echo "[4/4] Prüfungen & Deployment starten …"
"${ROOT}/scripts/deploy_server.sh"
