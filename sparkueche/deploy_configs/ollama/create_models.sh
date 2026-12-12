#!/usr/bin/env bash
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FORCE="${1:-}"

create_if_needed() {
  local name="$1"
  local modelfile="$2"
  if ollama list | awk '{print $1}' | grep -Eq "^${name}(:latest)?$" && [[ "$FORCE" != "--force" ]]; then
    echo "Modell '${name}' existiert bereits (mit --force neu erstellen)."
    return
  fi
  echo "Erstelle lokales Ollama-Modell '${name}' aus ${modelfile} ..."
  ollama create "$name" -f "$modelfile"
}

create_if_needed "sparkueche-koch" "${DIR}/Modelfile.koch"
create_if_needed "sparkueche-scanner" "${DIR}/Modelfile.scanner"
