#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if [[ ! -x .venv/bin/ruff ]] || [[ ! -x .venv/bin/pytest ]]; then
  if [[ -x .venv/bin/pip ]]; then
    echo "Installiere fehlende Prüfwerkzeuge (ruff, pytest) in .venv …"
    .venv/bin/pip install -q ruff pytest
  else
    echo "FEHLER: .venv/bin/ruff oder .venv/bin/pytest fehlt. Bitte zuerst '.venv/bin/pip install ruff pytest' ausführen." >&2
    exit 1
  fi
fi

.venv/bin/ruff check .
.venv/bin/pytest -q
