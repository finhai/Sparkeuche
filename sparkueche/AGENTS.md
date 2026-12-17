# SparKüche — Repository-Leitfaden

## Überblick
100 % lokales, mehrbenutzerfähiges Küchen-, Vorrats-, Angebots-, Wochenplan- und Budgetsystem für den Linux-Heimserver `192.168.2.38` (`sparkueche.local`).
- **Git-Quell-Repository:** `/home/faule/Sparkueche-src` (`~/Sparkueche-src`, Klon von `finhai/Sparkeuche`)
- **Geschütztes Laufzeitverzeichnis (`systemd`):** `/home/faule/Sparkueche` (`~/Sparkueche`, enthält `server_app.py`, `.venv/`, `.env`, `spar_kueche.db`, `data/`)
- **Automatische DB-Backups:** `/home/faule/Sparkueche_backups` (`~/Sparkueche_backups`)
Siehe auch die Stamm-Datei [`../AGENTS.md`](../AGENTS.md) und [`../MIGRATION.md`](../MIGRATION.md).

## Nicht verhandelbare Regeln
- **Nur lokale KI & Fair-Queuing (serverseitig gesperrt):** Sämtliche LLM- und Vision-Aufrufe laufen über `ollama.service` (`http://127.0.0.1:11434`, Loopback erzwungen) und die Fair-Queuing-/RAM-Offload-Warteschlange in `services/llm_queue.py` (Round-Robin pro Benutzerkonto, Starvation-Schutz `90 s`, Konto-Limit via `SPARKUECHE_MAX_LLM_PER_USER`, HTTP `429`/`503` mit `Retry-After` über `LLMOverloadError`, sicheres `ramMinFreeMb >= 4096` via `config.get_server_llm_profile()`). Endnutzer haben keinen Zugriff auf Modell- oder Dual-LLM-Einstellungen. Keine externen KI-SDKs oder Cloud-Fallbacks (geprüft durch `tests/test_local_only.py`).
- **Lokale Konten, Invite-Only, 2FA & Trennung:** Passwörter werden mit `scrypt` (Zufalls-Salt) gespeichert, Sitzungs-Tokens, Reset-Links (`/?reset=...`) und MFA-Challenges nur als SHA-256-Hash in SQLite und Cookies als `HttpOnly; Secure; SameSite=Lax`. Optionales RFC-6238-TOTP-2FA (`user_totp` + 6 gehashte Recovery-Codes) wird rein per Python-Standardbibliothek geprüft. Nach 5 Fehlversuchen greift eine 5-Minuten-Sperre. Die öffentliche Registrierung ist geschlossen (`inviteOnly: true`). Wochenangebote (`offers`) werden geteilt; alle übrigen Tabellen, Tages-Kontingente (`usage_quotas`) und hochgeladenen Produktbilder (`data/user_<id>/images/`, Standardlimit `SPARKUECHE_MAX_USER_STORAGE_MB=250`) sind strikt pro `user_id` getrennt und per DSGVO-Export (`/api/account/export`) bzw. Kontolöschung (`DELETE /api/account`, Schutz des letzten aktiven Admins) selbst verwaltbar.
- **Ein UI-/API-Prozess:** Ausschließlich FastAPI + Uvicorn (`server_app:app`, `--workers 1`) auf `127.0.0.1:8502` mit gebündeltem React + Tailwind PWA-Frontend (`frontend_dist/`) hinter Caddy (LAN `tls internal` oder öffentliche Let's-Encrypt-Vorlage in `deploy_configs/Caddyfile` mit strikter CSP & HSTS) und Handy-Modus (`/?view=mobile`). Legacy-Streamlit-Code ist vollständig entfernt.
- **Sicherheit & Audit:** Externe HTTP-Requests laufen ausschließlich über `services/net_safety.py`; lokale Bildpfade bleiben auf `data/user_<id>/` bzw. geteilte Icons begrenzt; HTML-Texte werden mit `html.escape(..., quote=True)` maskiert; SQL nutzt ausschließlich Parameterbindung; sicherheitsrelevante Auth-/Admin-Ereignisse landen datensparsam (ohne Klartext-Geheimnisse oder Bon-Inhalte, IP maskiert) in `security_audit_logs`; `.githooks/pre-commit` blockiert `.env`, Datenbanken, Zertifikate, private Nutzerbilder und Schlüssel-Muster.
- **Strikt monatsisoliertes Budget:** Keine stillen Überträge über Monatsgrenzen.

## Einrichtung & Migration auf den Server
```bash
# Im Git-Quell-Klon ~/Sparkueche-src (Standard-Update inkl. git pull, Frontend-Build, WAL-Backup & deploy_server.sh):
cd ~/Sparkueche-src
bash ./scripts/migrate_to_local_server.sh --pull

# Oder von deinem PC/Laptop per SSH auf faule@sparkueche.local:
./scripts/migrate_to_local_server.sh faule@sparkueche.local
```
Für bestehende Installationen direkt in `/home/faule/Sparkueche` (ohne Git-Pull):
```bash
cd /home/faule/Sparkueche
cp -n .env.example .env && chmod 600 .env
./scripts/harden_host.sh
./scripts/update_server.sh
```
(Vorhandene Ollama-Modelle `sparkueche-koch` und `sparkueche-scanner` bleiben unverändert; `deploy_configs/ollama/create_models.sh` ist nur bei kompletter Neuinstallation nötig.)

## Hilfsdienste & Timer
- `ollama.service` (`127.0.0.1:11434`): `sparkueche-koch` (Basis `qwen3:8b`), `sparkueche-scanner` (Basis `qwen3-vl:4b-instruct`).
- `SearXNG` (`127.0.0.1:8080`, `format=json`, 512 MB RAM-Limit): Rezept-Quellprüfung, Angebots- und Bild-Fallback.
- `caddy.service`: HTTPS (`tls internal`, Ports `80`/`443`), Sicherheits-Header, `/caddy-root.crt`, PWA-Assets aus `/var/www/sparkueche-pwa`, Reverse Proxy auf `127.0.0.1:8502`.
- `avahi-daemon`: veröffentlicht `sparkueche.local` direkt über den System-Hostnamen `sparkueche` (`sparkueche-mdns.service` entfällt).
- `sparkueche-backup.timer` (täglich 03:15): sicheres Online-WAL-Backup nach `/home/faule/Sparkueche_backups` (gzip, `0700`/`0600`, 14 Tage).
- `sparkueche-offers.timer` (Montag 07:00): automatischer Wochenangebots-Abruf.
- `sparkueche-expiry.timer` (täglich 08:30): optionale Ablauf-Erinnerung über `SPARKUECHE_NTFY_URL` (ohne URL inaktiv).
