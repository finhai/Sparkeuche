# SparKüche — Git- & Heimserver-Migrationsanleitung (`sparkueche.local`)

Diese Anleitung beschreibt den sauberen Ablauf, um Änderungen aus deinem lokalen Git-Repository (`finhai/Sparkeuche`) auf deinen Heimserver (`~/Sparkueche`, erreichbar unter `https://sparkueche.local`) zu übertragen — **ohne** Datenbank, `.env`, hochgeladene Bilder oder `.venv` zu überschreiben.

---

## 1. Änderungen lokal ins Git-Repository übernehmen & pushen

> **Hinweis:** Innerhalb von AI Studio gibt es kein `.git`-Verzeichnis. Exportiere oder übernehme die aktualisierten Projektdateien zuerst in dein lokales Arbeitsverzeichnis (z. B. `~/Sparkueche-src`) und prüfe mit `git status`, dass keine sensiblen Laufzeitdaten verfolgt werden.

```bash
cd ~/Sparkueche-src
git status

# Sicherheits-Check: .env, *.db*, data/ und node_modules dürfen NICHT im Commit landen
git add -A
git status
git commit -m "feat: offline supermarket queue, SSE live sync, barcode quick actions, unit-price comparison, portion scaler & migration fix"
git push origin main
```

---

## 2. Empfohlenes Update auf dem Heimserver (Sauber-Sync via `~/Sparkueche-src`)

Auf dem Heimserver bleibt `~/Sparkueche` dein geschütztes Laufzeitverzeichnis, während `~/Sparkueche-src` der saubere Git-Klon ist.

### Schritt 1 — Neuesten Stand holen
```bash
cd ~/Sparkueche-src
git pull --ff-only origin main
```

*(Falls `~/Sparkueche-src` noch nicht existiert: `git clone https://github.com/finhai/Sparkeuche.git ~/Sparkueche-src`)*

### Schritt 2 — Migration & Deployment starten
```bash
cd ~/Sparkueche-src
chmod +x ./scripts/migrate_to_local_server.sh
./scripts/migrate_to_local_server.sh
```

**Was das Skript automatisch erledigt:**
1. **Node-Abhängigkeiten & Frontend-Build:** Installiert fehlende Pakete automatisch mit `npm install --no-package-lock --legacy-peer-deps` (falls `package-lock.json` fehlt) bzw. `npm ci --legacy-peer-deps` und baut das React/PWA-Frontend direkt nach `sparkueche/frontend_dist`.
2. **Vorab-WAL-Backup:** Erstellt vor jeder Änderung über `scripts/backup_db.py` ein konsistentes SQLite-WAL-Backup deiner bestehenden `spar_kueche.db`.
3. **Geschützter Dateisync:** Synchronisiert Server-Code & `frontend_dist` nach `~/Sparkueche`. Ausdrücklich geschützt (`--exclude`) bleiben:
   - `.env`, `.env.*`
   - `.venv/`
   - `spar_kueche.db*`, `*.db*`, `*.bak-*`, `*.sqlite*`
   - `data/` (Bon- & Angebotsbilder)
   - `*.crt`, `*.key`, `*.pem`
4. **Python-Pakete & Prüfungen:** Aktualisiert `.venv`, führt `ruff check .` und `pytest -q` aus (`scripts/check.sh`).
5. **Systemdienste & Caddy:** Installiert PWA-Assets nach `/var/www/sparkueche-pwa`, prüft `/etc/caddy/Caddyfile`, startet `sparkueche.service` neu und prüft `/api/health`.

### Optional: Vom PC/Laptop direkt per SSH migrieren
```bash
./scripts/migrate_to_local_server.sh faule@sparkueche.local
```

---

## 3. Alternative: Direktes In-Place-Update in `~/Sparkueche`

Falls du `update_server.sh` direkt innerhalb einer vollständigen Struktur verwendest (inkl. `package.json` im Elternverzeichnis):

```bash
cd ~/Sparkueche
chmod +x ./scripts/update_server.sh
./scripts/update_server.sh
```

---

## 4. Verifikation nach der Migration

Prüfe nach dem Durchlauf kurz Dienste, API, Tests und Echtzeit-Stream:

```bash
# 1) Dienste & Timer prüfen
systemctl status sparkueche caddy --no-pager

# 2) Lokaler API-Healthcheck
curl -fsS http://127.0.0.1:8502/api/health && echo ""

# 3) Python-Testsuite manuell prüfen
cd ~/Sparkueche && .venv/bin/pytest -q

# 4) Logs im Blick behalten (optional)
journalctl -u sparkueche -n 50 --no-pager
```

---

## 5. Rollback im Fehlerfall

Vor jeder Migration wird ein konsistentes Backup angelegt. Falls du auf den Stand vor dem Update zurückkehren musst:

```bash
cd ~/Sparkueche
sudo systemctl stop sparkueche

# Aktuelle DB sichern und letztes Backup wiederherstellen
ls -lh spar_kueche.db* data/backups/ 2>/dev/null || true
# Beispiel für Wiederherstellung eines konkreten Backups:
# cp spar_kueche.db spar_kueche.db.pre-rollback
# rm -f spar_kueche.db-wal spar_kueche.db-shm
# cp <PFAD_ZUM_BACKUP> spar_kueche.db && chmod 600 spar_kueche.db

sudo systemctl start sparkueche
```

---

## 6. Hinweis zu HTTPS, Handy-Zertifikatswarnung & späterem Launch

### Warum zeigt das Handy beim lokalen Zugriff eine Zertifikatswarnung?
Im Heimnetz läuft `https://sparkueche.local` über Caddy mit `tls internal` (eigene lokale Stammzertifizierungsstelle), weil öffentliche Let's-Encrypt-Zertifikate keine `.local`-Adressen im Heimnetz ausstellen dürfen.

**Einmalige Lösung für eigene Smartphones im Heimnetz:**
1. Auf dem Handy **`http://sparkueche.local/caddy-root.crt`** öffnen und herunterladen.
2. **iOS/iPadOS:** *Einstellungen → Geladenes Profil* installieren, danach *Einstellungen → Allgemein → Info → Zertifikatsvertrauenseinstellungen* für die Caddy Root CA aktivieren.
3. **Android:** *Einstellungen → Sicherheit → Verschlüsselung & Anmeldedaten → Zertifikat installieren → CA-Zertifikat*.

### Ist das beim späteren öffentlichen Launch (Phase 5) noch ein Problem?
**Nein.** Sobald SparKüche unter einer echten Domain (z. B. `app.deinedomain.de`) öffentlich betrieben wird, ersetzt Caddy `tls internal` automatisch durch reguläres **Let's Encrypt TLS**. Jeder Browser und jede PWA auf iOS/Android vertraut der Seite dann sofort **ohne Zertifikatsinstallation und ohne Warnmeldung** — ebenso entfällt beim Verknüpfen über dieselbe Domain jeder Zertifikats-Dialog.
