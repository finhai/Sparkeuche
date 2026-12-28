#!/usr/bin/env bash
set -euo pipefail
trap 'rc=$?; echo "FEHLER in ${BASH_SOURCE[0]} Zeile ${LINENO} (Exit ${rc}): ${BASH_COMMAND}" >&2' ERR

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LAN_SUBNET="${SPARKUECHE_LAN_SUBNET:-192.168.2.0/24}"

echo "[1/7] Git-Sicherheits-Hook & Dateirechte setzen …"
if [[ -d "${ROOT}/.git" ]] && [[ -f "${ROOT}/.githooks/pre-commit" ]]; then
  chmod +x "${ROOT}/.githooks/pre-commit"
  git -C "${ROOT}" config core.hooksPath .githooks
fi
mkdir -p "${ROOT}/data"
chmod 0700 "${ROOT}/data"
[[ -f "${ROOT}/.env" ]] && chmod 0600 "${ROOT}/.env"
[[ -f "${ROOT}/spar_kueche.db" ]] && chmod 0600 "${ROOT}/spar_kueche.db"

echo "[2/7] Prüfungen (ruff + pytest) …"
"${ROOT}/scripts/check.sh"

echo "[2.5/7] Frontend-Build (frontend_dist) & Vorab-Backup prüfen …"
REPO_PARENT="$(cd "${ROOT}/.." && pwd)"
if [[ -f "${REPO_PARENT}/package.json" ]] && command -v npm >/dev/null 2>&1; then
  if [[ -d "${REPO_PARENT}/node_modules" ]]; then
    (cd "${REPO_PARENT}" && npm run build)
    rm -rf "${ROOT}/frontend_dist"
    cp -r "${REPO_PARENT}/dist" "${ROOT}/frontend_dist"
  fi
fi
if [[ ! -f "${ROOT}/frontend_dist/index.html" ]]; then
  echo "FEHLER: ${ROOT}/frontend_dist/index.html fehlt! Bitte zuerst 'npm run build:server' ausführen." >&2
  exit 1
fi
if [[ -f "${ROOT}/spar_kueche.db" ]] && [[ -x "${ROOT}/.venv/bin/python3" ]]; then
  PYTHONPATH="${ROOT}" "${ROOT}/.venv/bin/python3" "${ROOT}/scripts/backup_db.py" || echo "Hinweis: Vorab-Backup übersprungen."
fi

echo "[3/7] PWA-Dateien nach /var/www/sparkueche-pwa synchronisieren …"
sudo install -d -m 0755 /var/www/sparkueche-pwa
# Remove stale hashed Workbox runtimes so sw.js and its runtime never mismatch
sudo rm -f /var/www/sparkueche-pwa/workbox-*.js
for pwa_file in manifest.webmanifest sw.js registerSW.js pwa-192x192.png pwa-512x512.png pwa-maskable-512x512.png apple-touch-icon.png icon.svg; do
  if [[ -f "${ROOT}/frontend_dist/${pwa_file}" ]]; then
    sudo cp -f "${ROOT}/frontend_dist/${pwa_file}" /var/www/sparkueche-pwa/
  elif [[ -f "${ROOT}/deploy_configs/pwa/${pwa_file}" ]]; then
    sudo cp -f "${ROOT}/deploy_configs/pwa/${pwa_file}" /var/www/sparkueche-pwa/
  fi
done
for wb_file in "${ROOT}/frontend_dist/"workbox-*.js; do
  if [[ -f "${wb_file}" ]]; then
    sudo cp -f "${wb_file}" /var/www/sparkueche-pwa/
  fi
done
sudo chmod 0644 /var/www/sparkueche-pwa/*

echo "[4/7] systemd-Dienst & Timer installieren …"
if [[ -f /etc/avahi/hosts ]]; then
  sudo sed -i '/sparkueche\.local/d' /etc/avahi/hosts
fi
sudo install -m 0644 "${ROOT}/deploy_configs/sparkueche.service" /etc/systemd/system/sparkueche.service
for unit in "${ROOT}/deploy_configs/systemd/"*.service "${ROOT}/deploy_configs/systemd/"*.timer; do
  sudo install -m 0644 "${unit}" "/etc/systemd/system/$(basename "${unit}")"
done

current_host="$(hostnamectl --static 2>/dev/null || hostname)"
if [[ "${current_host}" == "sparkueche" ]]; then
  if systemctl list-unit-files | grep -q '^sparkueche-mdns\.service'; then
    sudo systemctl disable --now sparkueche-mdns.service || true
  fi
  sudo rm -f /etc/systemd/system/sparkueche-mdns.service
else
  sudo install -m 0644 "${ROOT}/deploy_configs/sparkueche-mdns.service" /etc/systemd/system/sparkueche-mdns.service
fi

if systemctl list-unit-files | grep -q '^sparkueche-api\.service'; then
  sudo systemctl disable --now sparkueche-api.service || true
  sudo rm -f /etc/systemd/system/sparkueche-api.service
fi

sudo systemctl daemon-reload
sudo systemctl enable --now avahi-daemon sparkueche
if [[ "${current_host}" != "sparkueche" ]]; then
  sudo systemctl enable --now sparkueche-mdns
fi
sudo systemctl enable --now sparkueche-backup.timer sparkueche-offers.timer sparkueche-expiry.timer

echo "[5/7] Caddyfile prüfen & neu laden …"
sudo install -m 0644 "${ROOT}/deploy_configs/Caddyfile" /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy

echo "[6/7] LAN-Firewall-Basis prüfen (strikter Reset via scripts/harden_host.sh) …"
if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q "Status: active"; then
  sudo ufw allow from "${LAN_SUBNET}" to any port 80 proto tcp >/dev/null
  sudo ufw allow from "${LAN_SUBNET}" to any port 443 proto tcp >/dev/null
  sudo ufw allow from "${LAN_SUBNET}" to any port 5353 proto udp >/dev/null
fi

echo "[7/7] Dienst neu starten & Healthcheck …"
sudo systemctl restart sparkueche
for svc in sparkueche caddy avahi-daemon ollama; do
  printf "  %-22s %s\n" "$svc" "$(systemctl is-active "$svc" || true)"
done
for tmr in sparkueche-backup.timer sparkueche-offers.timer sparkueche-expiry.timer; do
  printf "  %-22s %s\n" "$tmr" "$(systemctl is-active "$tmr" || true)"
done
sleep 2
curl -fsS http://127.0.0.1:8502/api/health && echo " OK"
