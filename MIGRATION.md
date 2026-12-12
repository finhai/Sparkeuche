# SparKüche — Migrations- & Update-Anleitung (Server mit direktem Git-Zugriff)

Diese Anleitung beschreibt den **fehlerfreien Ablauf auf dem Heimserver** (`sparkueche.local` / `192.168.2.38`), wenn der Server **direkten Git-Zugriff** auf `finhai/Sparkeuche` hat.

---

## Wichtig vorab: Warum es ZWEI Verzeichnisse gibt

Im Git-Repository `finhai/Sparkeuche` liegt das **React/Vite-Frontend im Stammordner** (`package.json`, `src/`), während der **Python-Server im Unterordner `sparkueche/`** liegt (`sparkueche/server_app.py`, `sparkueche/deploy_configs/...`).

Die Systemdienste (`systemd`, `Caddy`, `Backup-Timer`) erwarten das Laufzeitverzeichnis jedoch direkt unter `/home/faule/Sparkueche` (d. h. `/home/faule/Sparkueche/server_app.py`, **nicht** `/home/faule/Sparkueche/sparkueche/server_app.py`).

| Verzeichnis | Zweck | Darf überschrieben / gepullt werden? |
| :--- | :--- | :--- |
| **`~/Sparkueche-src`** | Sauberer Git-Klon von `finhai/Sparkeuche` (Build-Quelle) | **Ja** (`git pull`, `npm run build:server`) |
| **`~/Sparkueche`** (`/home/faule/Sparkueche`) | Geschütztes Laufzeitverzeichnis für `systemd`, `.venv`, `.env`, `spar_kueche.db`, `data/` | **Nur per Migrations-Skript** (schützt DB, `.env`, `.venv`, `data/`) |

> **Wichtig:** Klon das Git-Repository **niemals direkt nach `~/Sparkueche`**, sondern immer nach `~/Sparkueche-src`. Falls das früher schon passiert ist, findest du weiter unten unter *„Fehlerbehebung → Fall 1“* die sichere Trennung ohne Datenverlust.

---

## 1. Voraussetzungen auf dem Server (einmalig prüfen)

Auf dem Server (`faule@sparkueche.local`) werden benötigt:
- **Git** mit Zugriff auf `finhai/Sparkeuche` (SSH-Key oder GitHub-Token)
- **Node.js ≥ 20 & npm** (für den React-PWA-Build)
- **Python 3.12 & `python3-venv`** (`sudo apt install -y python3-venv rsync`)
- **`sudo`-Rechte** für `systemd`, `caddy` und `/var/www/sparkueche-pwa`

Kurzprüfung per SSH auf dem Server:
```bash
node -v && npm -v && python3 --version && rsync --version | head -n 1
```

---

## 2. Erstmalige Einrichtung des Git-Klons auf dem Server

*(Überspringe diesen Abschnitt, wenn `~/Sparkueche-src` bereits existiert.)*

### Schritt A — GitHub-Zugriff testen & klonen
Falls du per SSH-Deploy-Key oder eigenem SSH-Key auf ein privates Repo zugreifst:
```bash
ssh -T git@github.com
# Erwartet: "Hi <user>! You've successfully authenticated..."
```
*(Bei einem neuen Server ohne SSH-Key: `ssh-keygen -t ed25519 -C "sparkueche-server"`, öffentlichen Schlüssel `~/.ssh/id_ed25519.pub` in GitHub unter **Repo → Settings → Deploy keys** eintragen.)*

Danach sauber nach `~/Sparkueche-src` klonen:
```bash
git clone git@github.com:finhai/Sparkeuche.git ~/Sparkueche-src
# Falls HTTPS statt SSH genutzt wird:
# git clone https://github.com/finhai/Sparkeuche.git ~/Sparkueche-src
```

### Schritt B — Bestehende Live-Daten prüfen & erste Migration starten
Falls `/home/faule/Sparkueche` bereits läuft (`spar_kueche.db`, `.env`, `data/`), bleiben diese Dateien beim Sync **vollständig erhalten**, und es wird vorab automatisch ein konsistentes WAL-Backup nach `/home/faule/Sparkueche_backups/` angelegt:

```bash
cd ~/Sparkueche-src
bash ./scripts/migrate_to_local_server.sh
```

Falls `~/Sparkueche/.env` zum ersten Mal angelegt wurde, einmalig Werte prüfen (`chmod 600` ist bereits gesetzt):
```bash
nano ~/Sparkueche/.env
```

*(Nur bei komplett neuer Server-Hardware ohne bestehende Ollama-Modelle: einmalig `cd ~/Sparkueche && ./deploy_configs/ollama/create_models.sh` und `./scripts/harden_host.sh` ausführen.)*

---

## 3. Standard-Update direkt auf dem Server (Alltag)

Sobald neue Commits im Repository (`main`) liegen, reicht auf dem Server **ein einziger Befehl**:

```bash
cd ~/Sparkueche-src
bash ./scripts/migrate_to_local_server.sh --pull
```

*(Alternativ explizit in zwei Schritten: `git pull --ff-only origin main && bash ./scripts/migrate_to_local_server.sh`.)*

### Was `bash ./scripts/migrate_to_local_server.sh --pull` automatisch erledigt:
1. **`[0/5]` Git-Sync:** Prüft auf sauberes Arbeitsverzeichnis und führt `git pull --ff-only` aus.
2. **`[1/5]` Frontend-Build:** Prüft einen Hash über `package.json` / `package-lock.json` — installiert neue npm-Pakete automatisch (auch wenn `node_modules` schon existiert!) und baut das React-PWA-Frontend nach `sparkueche/frontend_dist/`.
3. **`[2/5]` Vorab-WAL-Backup:** Erstellt per `scripts/backup_db.py` ein konsistentes Online-Backup von `~/Sparkueche/spar_kueche.db` nach `/home/faule/Sparkueche_backups/`.
4. **`[3/5]` Geschützter `rsync`:** Synchronisiert Server-Code & `frontend_dist` nach `/home/faule/Sparkueche/`. Ausdrücklich **ausgeschlossen (`--exclude`)** bleiben:
   - `.env`, `.env.*`
   - `.venv/`
   - `spar_kueche.db*`, `*.db*`, `*.bak-*`, `*.sqlite*`
   - `data/` (Bon-, Produkt- & Angebotsbilder)
   - `*.crt`, `*.key`, `*.pem`, `.git/`
5. **`[4/5]` Python-Umgebung:** Aktualisiert `.venv` inklusive `requirements.txt`, `ruff` und `pytest` und legt bei Bedarf `.env` aus `.env.example` an (`0600`).
6. **`[5/5]` Tests, PWA & Neustart (`deploy_server.sh`):**
   - Führt `ruff check .` und `pytest -q` aus.
   - Synchronisiert `frontend_dist` + PWA-Manifest, Service Worker (`sw.js`, `workbox-*.js`) und Icons nach `/var/www/sparkueche-pwa/`.
   - Validiert `/etc/caddy/Caddyfile`, lädt Caddy neu, aktualisiert `systemd`-Units/Timer, startet `sparkueche.service` neu und prüft `/api/health`.

---

## 4. Verifikation nach der Migration

```bash
# 1) Dienste & Timer prüfen
systemctl status sparkueche caddy ollama --no-pager
systemctl list-timers 'sparkueche*' --no-pager

# 2) Lokaler API-Healthcheck
curl -fsS http://127.0.0.1:8502/api/health && echo ""

# 3) HTTPS & PWA über Caddy prüfen
curl -fkI https://sparkueche.local/manifest.webmanifest | head -n 5

# 4) Logs bei Bedarf prüfen
journalctl -u sparkueche -n 50 --no-pager
```

---

## 5. Bekannte Probleme & Fehlerbehebung

### Fall 1: Repo wurde versehentlich direkt nach `/home/faule/Sparkueche` geklont
**Symptom:** `server_app.py` liegt unter `/home/faule/Sparkueche/sparkueche/server_app.py`, `systemd` findet sie nicht, oder `migrate_to_local_server.sh` meldet `Quell-Repository und Laufzeitverzeichnis sind identisch`.

**Sichere Lösung (ohne Datenbank- oder Bilderverlust):**
```bash
sudo systemctl stop sparkueche || true
mv /home/faule/Sparkueche /home/faule/Sparkueche-src
mkdir -p /home/faule/Sparkueche

# Falls im alten Verzeichnis bereits DB, .env oder data/ lagen, herüberholen:
for f in spar_kueche.db spar_kueche.db-wal spar_kueche.db-shm .env; do
  [[ -e "/home/faule/Sparkueche-src/$f" ]] && mv "/home/faule/Sparkueche-src/$f" /home/faule/Sparkueche/
  [[ -e "/home/faule/Sparkueche-src/sparkueche/$f" ]] && mv "/home/faule/Sparkueche-src/sparkueche/$f" /home/faule/Sparkueche/
done
[[ -d /home/faule/Sparkueche-src/sparkueche/data ]] && mv /home/faule/Sparkueche-src/sparkueche/data /home/faule/Sparkueche/

cd /home/faule/Sparkueche-src
bash ./scripts/migrate_to_local_server.sh
```

### Fall 2: `git pull` bricht ab („local changes would be overwritten“ / `diverged branches`) oder `Permission denied`
Meist wurden auf dem Server Dateien berührt (z. B. `chmod` auf Skripte oder generierte Dateien). Nach `git reset --hard` ist das Skript evtl. nicht mehr ausführbar (`0644`), daher immer mit `bash` starten:
```bash
cd ~/Sparkueche-src
git status
# Wenn auf dem Server keine eigenen Commits gewünscht sind:
git fetch origin
git reset --hard origin/main
bash ./scripts/migrate_to_local_server.sh
```
*(Laufzeitdaten in `~/Sparkueche/` wie DB, `.env` und `data/` werden von `git reset --hard` in `~/Sparkueche-src` **nicht** berührt.)*

### Fall 3: `cp: cannot stat '.env.example': No such file or directory`
**Ursache (behoben):** Früher fehlte `sparkueche/.env.example`, sodass `migrate_to_local_server.sh` bei frischen Installationen abbrach. Jetzt ist `sparkueche/.env.example` enthalten und das Skript hat zusätzlich einen Fallback.

### Fall 4: `.venv/bin/ruff: No such file or directory` oder fehlendes `pytest`
**Ursache (behoben):** `ruff` und `pytest` standen nicht in `requirements.txt`. Die Skripte installieren jetzt automatisch `ruff` und `pytest` mit in `.venv`. Falls du manuell prüfen möchtest:
```bash
cd ~/Sparkueche && .venv/bin/pip install ruff pytest && ./scripts/check.sh
```

### Fall 5: `npm run build:server` fehlt ein Paket nach `git pull`
**Ursache (behoben):** Früher wurde `npm install` übersprungen, sobald `node_modules/` existierte. Jetzt prüft `migrate_to_local_server.sh` einen SHA-256-Hash auf `package.json` und installiert bei Änderungen automatisch nach. Manuell erzwingen:
```bash
cd ~/Sparkueche-src && rm -f node_modules/.sparkueche-deps.sha256 && bash ./scripts/migrate_to_local_server.sh
```

### Fall 6: `sudo` bricht beim Update ohne Passwort-Prompt ab
`deploy_server.sh` ruft `sudo` für `systemd`, `caddy` und `/var/www/sparkueche-pwa` auf. Starte `bash ./scripts/migrate_to_local_server.sh` in einer interaktiven SSH-Sitzung (Terminal) oder führe vorab `sudo -v` aus.

### Fall 7: Alte PWA-Ansicht im Handy-Browser trotz Update
`deploy_server.sh` kopiert jetzt auch `manifest.webmanifest`, `sw.js` und `workbox-*.js` aus `frontend_dist/` nach `/var/www/sparkueche-pwa/`. Falls ein Gerät noch den alten Service Worker cached: auf dem Smartphone die Seite einmal hart neu laden (oder PWA schließen und neu öffnen).

---

## 6. Rollback im Fehlerfall

### A) Auf vorherigen Git-Commit zurückrollen
```bash
cd ~/Sparkueche-src
git log -n 5 --oneline
git checkout <VORHERIGER_COMMIT_HASH>
bash ./scripts/migrate_to_local_server.sh
# Zurück auf main später mit: git checkout main
```

### B) SQLite-Datenbank aus dem Vorab-Backup wiederherstellen
Vor jedem Lauf von `migrate_to_local_server.sh` wird ein Backup unter `/home/faule/Sparkueche_backups/` angelegt:
```bash
ls -lht /home/faule/Sparkueche_backups/ | head -n 10

sudo systemctl stop sparkueche
cd ~/Sparkueche
cp spar_kueche.db spar_kueche.db.pre-rollback
rm -f spar_kueche.db-wal spar_kueche.db-shm
gzip -dc /home/faule/Sparkueche_backups/spar_kueche_<ZEITSTEMPEL>.db.gz > spar_kueche.db
chmod 600 spar_kueche.db
sudo systemctl start sparkueche
```
