#!/usr/bin/env bash
set -euo pipefail
trap 'rc=$?; echo "FEHLER in ${BASH_SOURCE[0]} Zeile ${LINENO} (Exit ${rc}): ${BASH_COMMAND}" >&2' ERR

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

SRC_REPO=""
REPO_PARENT="$(cd "${ROOT}/.." && pwd)"
if [[ -f "${REPO_PARENT}/package.json" ]]; then
  SRC_REPO="${REPO_PARENT}"
elif [[ -f "${SPARKUECHE_SRC_DIR:-$HOME/Sparkueche-src}/package.json" ]]; then
  SRC_REPO="${SPARKUECHE_SRC_DIR:-$HOME/Sparkueche-src}"
fi

if [[ -n "${SRC_REPO}" ]] && [[ -d "${SRC_REPO}/.git" ]]; then
  echo "[2/4] Git-Arbeitsstand in ${SRC_REPO} prüfen …"
  git -C "${SRC_REPO}" status --short || true
elif [[ -d "${ROOT}/.git" ]]; then
  echo "[2/4] Git-Arbeitsstand prüfen …"
  git status --short || true
else
  echo "[2/4] Kein .git-Verzeichnis gefunden — für Git-Pull-Updates '${HOME}/Sparkueche-src/scripts/migrate_to_local_server.sh --pull' nutzen."
fi

if [[ -n "${SRC_REPO}" ]] && [[ "${SRC_REPO}" != "${REPO_PARENT}" ]] && [[ -x "${SRC_REPO}/scripts/migrate_to_local_server.sh" ]]; then
  echo "[3/4] Quell-Repository erkannt (${SRC_REPO}) — delegiere an migrate_to_local_server.sh …"
  exec "${SRC_REPO}/scripts/migrate_to_local_server.sh"
fi

if [[ -f "${REPO_PARENT}/package.json" ]] && command -v npm >/dev/null 2>&1; then
  echo "[3/4] Frontend aktualisieren (npm run build:server) …"
  (
    cd "${REPO_PARENT}"
    DEPS_HASH_FILE="${REPO_PARENT}/node_modules/.sparkueche-deps.sha256"
    HASH_FILES=("${REPO_PARENT}/package.json")
    if [[ -f "${REPO_PARENT}/package-lock.json" ]]; then
      HASH_FILES+=("${REPO_PARENT}/package-lock.json")
    fi
    CURRENT_HASH="$(cat "${HASH_FILES[@]}" | sha256sum | awk '{print $1}')"
    PREV_HASH="$(cat "${DEPS_HASH_FILE}" 2>/dev/null || true)"
    if [[ ! -d node_modules ]] || [[ ! -x node_modules/.bin/vite ]] || [[ "${CURRENT_HASH}" != "${PREV_HASH}" ]]; then
      if [[ -f package-lock.json ]]; then
        npm ci --legacy-peer-deps
      else
        npm install --no-package-lock --legacy-peer-deps
      fi
      mkdir -p node_modules
      printf '%s\n' "${CURRENT_HASH}" > "${DEPS_HASH_FILE}"
    fi
    npm run build:server
  )
else
  echo "[3/4] Verwende vorhandenes frontend_dist …"
fi

if [[ -x "${ROOT}/.venv/bin/pip" ]] && [[ ! -x "${ROOT}/.venv/bin/ruff" || ! -x "${ROOT}/.venv/bin/pytest" ]]; then
  "${ROOT}/.venv/bin/pip" install -q ruff pytest
fi

echo "[4/4] Prüfungen & Deployment starten …"
"${ROOT}/scripts/deploy_server.sh"
