# SparKüche — Repository-Leitfaden

## Überblick
100 % lokales, mehrbenutzerfähiges Küchen-, Vorrats-, Angebots-, Wochenplan- und Budgetsystem für den Linux-Heimserver `192.168.2.38` (`sparkueche.local`) im Pfad `/home/faule/Sparkueche`.

## Nicht verhandelbare Regeln
- **Nur lokale KI (serverseitig gesperrt):** Sämtliche LLM- und Vision-Aufrufe laufen über `ollama.service` (`http://127.0.0.1:11434`, Loopback erzwungen) und die FIFO-/RAM-Warteschlange in `services/llm_queue.py` (inklusive Limit pro Konto via `SPARKUECHE_MAX_LLM_PER_USER` und sicherem `ramMinFreeMb >= 4096` über `config.get_server_llm_profile()`). Endnutzer haben keinen Zugriff auf Modell- oder Dual-LLM-Einstellungen. Keine externen KI-SDKs oder Cloud-Fallbacks (geprüft durch `tests/test_local_only.py`).
- **Lokale Konten, Invite-Only & Trennung:** Passwörter werden mit `scrypt` (Zufalls-Salt) gespeichert, Sitzungs-Tokens nur als SHA-256-Hash in `sessions` und als `HttpOnly; Secure; SameSite=Lax`-Cookie. Nach 5 Fehlversuchen greift eine 5-Minuten-Sperre. Die öffentliche Registrierung ist geschlossen (`inviteOnly: true`); nach dem ersten Admin-Konto sind neue Konten nur durch direkte Admin-Anlage oder zeitlich begrenzte Einladungslinks (`/api/admin/invitations` → `/api/auth/accept-invite`) möglich. Altdaten aus Einzelbenutzer-Datenbanken werden zerstörungsfrei Konto `1` zugeordnet. Wochenangebote (`offers`) werden geteilt, alle übrigen Tabellen und hochgeladenen Produktbilder (`data/user_<id>/images/`) sind strikt pro `user_id` getrennt.
- **Ein UI-/API-Prozess:** Ausschließlich FastAPI + Uvicorn (`server_app:app`, `--workers 1`) auf `127.0.0.1:8502` mit gebündeltem React + Tailwind PWA-Frontend (`frontend_dist/`) hinter Caddy (`tls internal`, nur Ports `80` und `443`) und Handy-Modus (`/?view=mobile`). Legacy-Streamlit-Code ist vollständig entfernt.
- **Sicherheit:** Externe HTTP-Requests laufen ausschließlich über `services/net_safety.py`; lokale Bildpfade bleiben auf `data/user_<id>/` bzw. geteilte Icons begrenzt; HTML-Texte werden mit `html.escape(..., quote=True)` maskiert; SQL nutzt ausschließlich Parameterbindung; `.githooks/pre-commit` blockiert `.env`, Datenbanken, Zertifikate, private Nutzerbilder und Schlüssel-Muster.
- **Strikt monatsisoliertes Budget:** Keine stillen Überträge über Monatsgrenzen.

## Einrichtung & Migration auf den Server
```bash
# Im geklonten Repository-Stamm (lokal auf dem Server oder per SSH auf faule@sparkueche.local):
chmod +x scripts/migrate_to_local_server.sh sparkueche/scripts/*.sh sparkueche/.githooks/pre-commit
./scripts/migrate_to_local_server.sh                # direkt auf dem Server
# oder von deinem PC/Laptop per SSH:
./scripts/migrate_to_local_server.sh faule@sparkueche.local
```
Für bestehende Installationen direkt in `/home/faule/Sparkueche`:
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
