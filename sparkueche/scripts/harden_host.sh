#!/usr/bin/env bash
set -euo pipefail

LAN_SUBNET="${SPARKUECHE_LAN_SUBNET:-192.168.2.0/24}"
TARGET_HOST="${SPARKUECHE_HOSTNAME:-sparkueche}"
SEARXNG_CFG="${SEARXNG_SETTINGS_PATH:-/home/faule/searxng/settings.yml}"

echo "[1/5] Hostname prüfen (${TARGET_HOST}) …"
current_host="$(hostnamectl --static 2>/dev/null || hostname)"
if [[ "${current_host}" != "${TARGET_HOST}" ]]; then
  sudo hostnamectl set-hostname "${TARGET_HOST}"
  echo "  Hostname geändert: ${current_host} -> ${TARGET_HOST}"
else
  echo "  Hostname ist bereits ${TARGET_HOST}."
fi
if grep -Eq '^127\.0\.1\.1[[:space:]]' /etc/hosts; then
  sudo sed -i -E "s|^127\.0\.1\.1[[:space:]].*|127.0.1.1 ${TARGET_HOST}|" /etc/hosts
else
  printf '127.0.1.1 %s\n' "${TARGET_HOST}" | sudo tee -a /etc/hosts >/dev/null
fi

echo "[2/5] Überflüssige Alt-Dienste abschalten (sparkueche-mdns, sparkueche-api) …"
if [[ -f /etc/avahi/hosts ]]; then
  sudo sed -i '/sparkueche\.local/d' /etc/avahi/hosts
fi
for legacy_svc in sparkueche-mdns.service sparkueche-api.service; do
  if systemctl list-unit-files | grep -q "^${legacy_svc}"; then
    sudo systemctl disable --now "${legacy_svc}" || true
  fi
  if [[ -f "/etc/systemd/system/${legacy_svc}" ]]; then
    sudo rm -f "/etc/systemd/system/${legacy_svc}"
  fi
done
sudo systemctl daemon-reload
sudo systemctl enable --now avahi-daemon
sudo systemctl restart avahi-daemon

echo "[3/5] Firewall (UFW) strikt auf LAN ${LAN_SUBNET} begrenzen …"
if command -v ufw >/dev/null 2>&1; then
  lan_prefix="$(echo "${LAN_SUBNET}" | awk -F. '{print $1"."$2"."$3"."}')"
  if [[ -n "${SSH_CONNECTION:-}" ]] && [[ "${ALLOW_UFW_RESET:-0}" != "1" ]]; then
    client_ip="${SSH_CONNECTION%% *}"
    if [[ "${client_ip}" != "${lan_prefix}"* ]]; then
      echo "ABBRUCH zum Aussperrschutz: Deine SSH-IP (${client_ip}) liegt nicht in ${LAN_SUBNET}." >&2
      echo "Falls gewollt, erneut mit ALLOW_UFW_RESET=1 ausführen." >&2
      exit 1
    fi
  fi
  sudo ufw --force reset
  sudo ufw default deny incoming
  sudo ufw default allow outgoing
  sudo ufw default deny routed
  sudo ufw allow from "${LAN_SUBNET}" to any port 22 proto tcp comment 'SSH nur LAN'
  sudo ufw allow from "${LAN_SUBNET}" to any port 80 proto tcp comment 'Caddy HTTP nur LAN'
  sudo ufw allow from "${LAN_SUBNET}" to any port 443 proto tcp comment 'Caddy HTTPS nur LAN'
  sudo ufw allow from "${LAN_SUBNET}" to any port 5353 proto udp comment 'mDNS nur LAN'
  sudo ufw --force enable
  sudo ufw status numbered
else
  echo "  UFW nicht installiert — übersprungen."
fi

echo "[4/5] SearXNG JSON-Format aktivieren & RAM-Limit (512 MB) setzen …"
if [[ -f "${SEARXNG_CFG}" ]]; then
  cp -n "${SEARXNG_CFG}" "${SEARXNG_CFG}.bak" || true
  changed="$(python3 - "${SEARXNG_CFG}" <<'PY'
import re
import sys
from pathlib import Path

path = Path(sys.argv[1])
text = path.read_text(encoding="utf-8")
if re.search(r"^\s*-\s*json\s*$", text, re.MULTILINE):
    print("0")
    sys.exit(0)

m = re.search(r"^(\s*)formats:\s*$", text, re.MULTILINE)
if m:
    indent = m.group(1) + "  "
    pos = m.end()
    updated = text[:pos] + f"\n{indent}- json" + text[pos:]
else:
    m_search = re.search(r"^search:\s*$", text, re.MULTILINE)
    if m_search:
        pos = m_search.end()
        updated = text[:pos] + "\n  formats:\n    - html\n    - json" + text[pos:]
    else:
        updated = text.rstrip() + "\n\nsearch:\n  formats:\n    - html\n    - json\n"

path.write_text(updated, encoding="utf-8")
print("1")
PY
)"
  if command -v docker >/dev/null 2>&1 && docker ps -a --format '{{.Names}}' | grep -qx 'searxng'; then
    docker update --memory 512m --memory-swap 512m searxng >/dev/null || true
    if [[ "${changed}" == "1" ]]; then
      echo "  '- json' ergänzt — starte searxng neu …"
      docker restart searxng >/dev/null
    else
      echo "  '- json' war bereits aktiv."
    fi
  fi
else
  echo "  ${SEARXNG_CFG} nicht gefunden — übersprungen."
fi

echo "[5/5] NVIDIA Persistence Mode aktivieren …"
if command -v nvidia-smi >/dev/null 2>&1; then
  sudo nvidia-smi -pm 1 || true
fi
if systemctl list-unit-files | grep -q '^nvidia-persistenced\.service'; then
  sudo systemctl enable --now nvidia-persistenced.service || true
fi

echo "Host-Härtung abgeschlossen."
