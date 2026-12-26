#!/usr/bin/env bash
set -euo pipefail
trap 'rc=$?; echo "FEHLER in ${BASH_SOURCE[0]} Zeile ${LINENO} (Exit ${rc}): ${BASH_COMMAND}" >&2' ERR

# SparKüche — Ein-Befehl-Migration auf den lokalen Heimserver (sparkueche.local)
#
# Verwendung:
#   1) Direkt auf dem Heimserver (im geklonten Repository-Stamm, z. B. ~/Sparkueche-src):
#        ./scripts/migrate_to_local_server.sh
#        ./scripts/migrate_to_local_server.sh --pull
#
#   2) Von deinem PC/Laptop per SSH auf den Heimserver:
#        ./scripts/migrate_to_local_server.sh faule@sparkueche.local
#      oder mit benutzerdefiniertem Zielpfad:
#        TARGET_DIR=/home/faule/Sparkueche ./scripts/migrate_to_local_server.sh faule@192.168.2.38

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
DO_PULL="${GIT_PULL:-0}"
TARGET_HOST="${TARGET_HOST:-}"

for arg in "$@"; do
  case "${arg}" in
    --pull)
      DO_PULL=1
      ;;
    -h|--help)
      sed -n '5,15p' "${BASH_SOURCE[0]}"
      exit 0
      ;;
    *)
      if [[ -z "${TARGET_HOST}" ]]; then
        TARGET_HOST="${arg}"
      else
        echo "Unbekanntes Argument: ${arg}" >&2
        exit 2
      fi
      ;;
  esac
done

DEFAULT_HOME="${HOME:-/home/faule}"
if [[ -d /home/faule ]]; then
  TARGET_DIR="${TARGET_DIR:-/home/faule/Sparkueche}"
else
  TARGET_DIR="${TARGET_DIR:-${DEFAULT_HOME}/Sparkueche}"
fi
TARGET_DIR="${TARGET_DIR%/}"

echo "=== SparKüche — Migration auf lokalen Server ==="
echo "Quell-Repository : ${REPO_ROOT}"
echo "Ziel-Verzeichnis : ${TARGET_HOST:+${TARGET_HOST}:}${TARGET_DIR}"
echo ""

if [[ -z "${TARGET_HOST}" ]] && [[ "${REPO_ROOT}" == "${TARGET_DIR}" ]]; then
  cat >&2 <<EOF
FEHLER: Quell-Repository und Laufzeitverzeichnis sind identisch (${REPO_ROOT})!
Das Git-Repo 'finhai/Sparkeuche' enthält das Python-Backend im Unterordner 'sparkueche/',
während systemd das Laufzeitverzeichnis direkt unter '${TARGET_DIR}/server_app.py' erwartet.

Saubere Trennung (ohne Datenverlust):
  sudo systemctl stop sparkueche || true
  mv "${TARGET_DIR}" "${TARGET_DIR}-src"
  mkdir -p "${TARGET_DIR}"
  # Falls dort schon eine alte DB/.env/data lag, in ${TARGET_DIR} behalten bzw. zurückkopieren
  cd "${TARGET_DIR}-src" && ./scripts/migrate_to_local_server.sh
EOF
  exit 1
fi

cd "${REPO_ROOT}"

if [[ "${DO_PULL}" == "1" ]]; then
  if [[ -d "${REPO_ROOT}/.git" ]]; then
    echo "[0/5] Git-Stand aktualisieren (git pull --ff-only) …"
    if ! git diff --quiet -- ':!sparkueche/frontend_dist'; then
      echo "WARNUNG: Lokale Änderungen an getrackten Dateien gefunden:" >&2
      git status --short >&2
      echo "Bitte zuerst sichern/zurücksetzen (z. B. 'git stash' oder 'git checkout -- .')." >&2
      exit 1
    fi
    CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
    git pull --ff-only origin "${CURRENT_BRANCH}"
  else
    echo "WARNUNG: --pull angegeben, aber ${REPO_ROOT} ist kein Git-Repository." >&2
  fi
fi

echo "[1/5] Node-Abhängigkeiten prüfen & Frontend für Server bauen (sparkueche/frontend_dist) …"
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "FEHLER: node / npm nicht gefunden. Bitte Node.js (>= 20) installieren." >&2
  exit 1
fi

DEPS_HASH_FILE="${REPO_ROOT}/node_modules/.sparkueche-deps.sha256"
HASH_FILES=("${REPO_ROOT}/package.json")
if [[ -f "${REPO_ROOT}/package-lock.json" ]]; then
  HASH_FILES+=("${REPO_ROOT}/package-lock.json")
fi
if command -v sha256sum >/dev/null 2>&1; then
  CURRENT_DEPS_HASH="$(cat "${HASH_FILES[@]}" | sha256sum | awk '{print $1}')"
else
  CURRENT_DEPS_HASH="$(cat "${HASH_FILES[@]}" | cksum | awk '{print $1}')"
fi
PREV_DEPS_HASH="$(cat "${DEPS_HASH_FILE}" 2>/dev/null || true)"

if [[ ! -d node_modules ]] || [[ ! -x node_modules/.bin/vite ]] || [[ "${CURRENT_DEPS_HASH}" != "${PREV_DEPS_HASH}" ]]; then
  if [[ -f package-lock.json ]]; then
    npm ci --legacy-peer-deps
  else
    npm install --no-package-lock --legacy-peer-deps
  fi
  mkdir -p "${REPO_ROOT}/node_modules"
  printf '%s\n' "${CURRENT_DEPS_HASH}" > "${DEPS_HASH_FILE}"
fi

npm run build:server
if [[ ! -f "${REPO_ROOT}/sparkueche/frontend_dist/index.html" ]]; then
  echo "FEHLER: sparkueche/frontend_dist/index.html wurde nicht erzeugt." >&2
  exit 1
fi
echo "Frontend gebaut ($(find "${REPO_ROOT}/sparkueche/frontend_dist" -type f | wc -l) Dateien inkl. Studio-Produktfotos)."

RSYNC_EXCLUDES=(
  --exclude='.git/'
  --exclude='.git'
  --include='.env.example'
  --exclude='.env'
  --exclude='.env.*'
  --exclude='.venv/'
  --exclude='__pycache__/'
  --exclude='.pytest_cache/'
  --exclude='.ruff_cache/'
  --exclude='.cache/'
  --exclude='*.db*'
  --exclude='*.bak-*'
  --exclude='*.sqlite*'
  --exclude='data/'
  --exclude='*.crt'
  --exclude='*.key'
  --exclude='*.pem'
)

ensure_target_env() {
  local target_dir="$1"
  if [[ ! -f "${target_dir}/.env" ]]; then
    if [[ -f "${target_dir}/.env.example" ]]; then
      cp -n "${target_dir}/.env.example" "${target_dir}/.env"
    else
      touch "${target_dir}/.env"
    fi
    chmod 600 "${target_dir}/.env"
  fi
}

if [[ -n "${TARGET_HOST}" ]]; then
  echo "[2/5] Vorab-Backup auf ${TARGET_HOST} erstellen (bestehende SQLite-DB schützen) …"
  ssh "${TARGET_HOST}" "if [[ -f \"${TARGET_DIR}/spar_kueche.db\" ]] && [[ -x \"${TARGET_DIR}/.venv/bin/python3\" ]]; then cd \"${TARGET_DIR}\" && PYTHONPATH=\"${TARGET_DIR}\" \"${TARGET_DIR}/.venv/bin/python3\" - --db-path \"${TARGET_DIR}/spar_kueche.db\"; fi" < "${REPO_ROOT}/sparkueche/scripts/backup_db.py"

  echo "[3/5] Server-Code & frontend_dist per rsync nach ${TARGET_HOST}:${TARGET_DIR} übertragen …"
  echo "      (Geschützt: .env, .venv/, spar_kueche.db*, data/, Backups)"
  ssh "${TARGET_HOST}" "mkdir -p \"${TARGET_DIR}\""
  rsync -avz --delete "${RSYNC_EXCLUDES[@]}" \
    "${REPO_ROOT}/sparkueche/" "${TARGET_HOST}:${TARGET_DIR}/"
  if [[ ! -f "${REPO_ROOT}/sparkueche/.env.example" ]] && [[ -f "${REPO_ROOT}/.env.example" ]]; then
    rsync -avz "${REPO_ROOT}/.env.example" "${TARGET_HOST}:${TARGET_DIR}/.env.example"
  fi

  echo "[4/5] Python-Umgebung & Berechtigungen auf ${TARGET_HOST} aktualisieren …"
  ssh -t "${TARGET_HOST}" "bash -lc '
    set -euo pipefail
    cd \"${TARGET_DIR}\"
    chmod +x scripts/*.sh
    [[ -f .githooks/pre-commit ]] && chmod +x .githooks/pre-commit || true
    if [[ ! -f .env ]]; then
      if [[ -f .env.example ]]; then
        cp -n .env.example .env
      else
        touch .env
      fi
      chmod 600 .env
    fi
    if [[ ! -d .venv ]]; then
      python3 -m venv .venv || { echo \"FEHLER: python3-venv fehlt (sudo apt install python3-venv).\" >&2; exit 1; }
    fi
    .venv/bin/pip install -q --upgrade pip
    .venv/bin/pip install -q -r requirements.txt ruff pytest
    .venv/bin/pip install -q rapidocr onnxruntime opencv-python-headless || echo \"Hinweis: Optionales RapidOCR-Paket unter $(.venv/bin/python3 -V) übersprungen — nutze Tesseract + Vision.\"
    echo \"[5/5] deploy_server.sh auf ${TARGET_HOST} ausführen …\"
    ./scripts/deploy_server.sh
  '"
else
  echo "[2/5] Lokales Vorab-Backup prüfen …"
  if [[ -f "${TARGET_DIR}/spar_kueche.db" ]] && [[ -x "${TARGET_DIR}/.venv/bin/python3" ]]; then
    PYTHONPATH="${REPO_ROOT}/sparkueche" "${TARGET_DIR}/.venv/bin/python3" \
      "${REPO_ROOT}/sparkueche/scripts/backup_db.py" \
      --db-path "${TARGET_DIR}/spar_kueche.db"
  fi

  if [[ "${REPO_ROOT}/sparkueche" != "${TARGET_DIR}" ]]; then
    echo "[3/5] Dateien lokal nach ${TARGET_DIR} synchronisieren (.env, .venv, DB & data/ bleiben erhalten) …"
    mkdir -p "${TARGET_DIR}"
    if command -v rsync >/dev/null 2>&1; then
      rsync -a --delete "${RSYNC_EXCLUDES[@]}" \
        "${REPO_ROOT}/sparkueche/" "${TARGET_DIR}/"
      if [[ ! -f "${REPO_ROOT}/sparkueche/.env.example" ]] && [[ -f "${REPO_ROOT}/.env.example" ]]; then
        cp -f "${REPO_ROOT}/.env.example" "${TARGET_DIR}/.env.example"
      fi
    else
      tar -C "${REPO_ROOT}/sparkueche" \
        --exclude='.git' --exclude='.env' --exclude='.env.*' --exclude='.venv' --exclude='__pycache__' \
        --exclude='*.db*' --exclude='*.sqlite*' --exclude='data' -cf - . | tar -C "${TARGET_DIR}" -xf -
    fi
  else
    echo "[3/5] Ausführung direkt im Zielverzeichnis ${TARGET_DIR} …"
  fi

  echo "[4/5] Python-Umgebung & Konfiguration in ${TARGET_DIR} aktualisieren …"
  cd "${TARGET_DIR}"
  chmod +x scripts/*.sh
  [[ -f .githooks/pre-commit ]] && chmod +x .githooks/pre-commit || true
  ensure_target_env "${TARGET_DIR}"
  if [[ ! -d .venv ]]; then
    python3 -m venv .venv || { echo "FEHLER: python3-venv fehlt (sudo apt install python3-venv)." >&2; exit 1; }
  fi
  .venv/bin/pip install -q --upgrade pip
  .venv/bin/pip install -q -r requirements.txt ruff pytest
  .venv/bin/pip install -q rapidocr onnxruntime opencv-python-headless || echo "Hinweis: Optionales RapidOCR-Paket unter $(.venv/bin/python3 -V) übersprungen — nutze Tesseract + Vision."

  echo "[5/5] deploy_server.sh ausführen …"
  ./scripts/deploy_server.sh
fi

echo ""
echo "=== Migration abgeschlossen! SparKüche erreichbar unter: https://sparkueche.local ==="
