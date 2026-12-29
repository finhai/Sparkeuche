# SparKüche — Rollout-Roadmap & Einladungs-Leitfaden

Praktischer Fahrplan, um SparKüche sicher aus dem Heimnetz (`https://sparkueche.local`) für Freunde und erste Testhaushalte erreichbar zu machen — **kostenlos, verschlüsselt und ausschließlich per persönlicher Einladung**.

> **Wichtiger Status-Hinweis:** Laut [`PHASE_TRACKER.md`](../PHASE_TRACKER.md) warten **Bereich 5 (`Einstellungen & Admin`)** und **Bereich 6 (`Heute`)** noch auf deine manuelle Abschlussprüfung auf `sparkueche.local`. Erst nach bestandener Prüfung solltest du externe Einladungen verschicken.

---

## Phase A — Letzter Check auf `sparkueche.local`

1. **Aktuellen Stand auf den Server übernehmen & prüfen:**
   ```bash
   cd ~/Sparkueche-src
   bash ./scripts/migrate_to_local_server.sh --pull
   curl -fsS http://127.0.0.1:8502/api/health && echo ""
   ```
2. **Offene Prüflisten in [`PHASE_TRACKER.md`](../PHASE_TRACKER.md) durchgehen:**
   - **Bereich 5:** Einmalige Benutzernamen-Sperre nach Onboarding, Avatar-Farbe, `Einstellungen & Admin` auf PC & Handy-PWA.
   - **Bereich 6:** `Heute`-Ansicht (direkter Koch-Start, `+ Liste`, dringender Vorrat, Einkaufsliste, Budget & Angebote ohne Duplikate).
3. **Backup vor dem Start verifizieren:**
   Stelle sicher, dass aktuelle WAL-Backups in `~/Sparkueche_backups` liegen und sich prüfen lassen (`scripts/backup_db.py`).

---

## Phase B — Website von überall erreichbar machen (100 % kostenlos, ohne 30-Tage-Bestätigung)

Vergleich der wirklich kostenlosen Optionen — wähle **eine** aus:

| Option | Kosten | Router-Ports (80/443)? | Bestätigungs-E-Mails? | Hinweis |
| :--- | :--- | :--- | :--- | :--- |
| **1. Tailscale Funnel (`https://sparkueche.<tailnet>.ts.net`)** *(Empfohlen)* | **0 € dauerhaft** (Personal Plan, nicht-kommerziell) | **Nein** | **Keine** | Ideal, wenn schon ein anderer Server (z. B. No-IP) im Heimnetz Ports 80/443 belegt oder dein Anschluss DS-Lite/CGNAT nutzt. Freunde brauchen **kein** Tailscale – normaler HTTPS-Link mit Let's Encrypt. |
| **2. DuckDNS (`*.duckdns.org`) oder Dynu (`*.dynu.net`) + Caddy** | **0 € dauerhaft** | **Ja** (80/443) | **Keine** | Eigener Domain-Stil ohne No-IP-Klickpflicht. Achtung: Läuft dein anderer No-IP-Server im **selben** Heimnetz, können Ports 80/443 nur an **einen** Reverse-Proxy weitergeleitet werden. |
| **3. Cloudflare Tunnel + Access** *(optional)* | Free Tier + ca. 10 €/Jahr Domain | **Nein** | **Keine** | Nur nötig, falls du später eine eigene Wunsch-Domain (`.de`/`.com`) kaufst. |

*(Hinweis: Neue `dedyn.io`-Subdomains bei deSEC sind laut Anbieter pausiert und daher hier nicht als Sofort-Lösung eingeplant.)*

### Empfohlener Ablauf mit Tailscale Funnel (0 €, kein Port-Konflikt)
1. Kostenloses Tailscale-Konto anlegen (Personal Plan). *(Hinweis: Den Tailnet-Namen kann man im Free-Plan nur per „Rename tailnet…“ **neu auswürfeln**, nicht frei eintippen — z. B. `sparkueche.<wort-wort>.ts.net`. Nach dem Ausstellen von Zertifikaten besser nicht mehr ändern.)*
2. `tailscale` auf dem SparKüche-Server installieren und anmelden (`sudo tailscale up --hostname=sparkueche`).
3. Im Tailscale-Admin prüfen, dass unter **DNS** sowohl **MagicDNS** als auch **HTTPS Certificates** aktiv sind (sind bei neuen Konten meist schon an).
4. Unter **Access controls → JSON editor** Funnel über `nodeAttrs` freischalten (`"target": ["autogroup:member"], "attr": ["funnel"]`) — alternativ öffnet `tailscale funnel` einen Direktlink zur Freigabe.
5. SparKüche über Caddy auf einem lokalen HTTP-Port bereitstellen (damit CSP-Sicherheitsheader & PWA-Dateien aktiv bleiben) und per `sudo tailscale funnel --bg --https=443 http://127.0.0.1:<lokaler-port>` öffentlich per HTTPS freigeben.
6. Deine neue URL (`https://sparkueche.<tailnet>.ts.net`) in `/home/faule/Sparkueche/.env` als `APP_PUBLIC_URL=` eintragen und in deinem Google-OAuth-Client als JavaScript-Origin ergänzen (für den optionalen Google-Kalender-Sync).

### Alternative: DuckDNS / Dynu + Caddy (0 €, klassisches DDNS)
1. Bei **DuckDNS** (bis 5 kostenlose Subdomains, z. B. `sparkueche-kueche.duckdns.org`) oder **Dynu** (`*.dynu.net`) registrieren.
2. Kleinen automatischen IP-Updater (systemd-Timer / Cronjob alle 5–10 Min.) einrichten.
3. In [`sparkueche/deploy_configs/Caddyfile`](../sparkueche/deploy_configs/Caddyfile) den vorbereiteten Template-Block am Ende mit deinem Hostnamen aktivieren (Let's Encrypt läuft automatisch).
4. Falls dein anderer No-IP-Server im selben Heimnetz hängt, dort im bestehenden Reverse-Proxy einfach den neuen Hostnamen auf SparKüche (`http://192.168.2.38:<port>`) weiterleiten.

### Umgebungsvariablen auf dem Server (`/home/faule/Sparkueche/.env`)
Nutze die Liste aus [`.env.example`](../.env.example) als Referenz (niemals Geheimnisse ins Git einchecken):
- **`APP_PUBLIC_URL=`** auf deine erreichbare URL setzen (z. B. `https://sparkueche.<tailnet>.ts.net` oder `https://dein-name.duckdns.org`), damit Anmelde-Links in jeder Einladungs-E-Mail direkt stimmen.
- **Optionaler E-Mail-Versand (SMTP):**
  - *Ohne SMTP* funktioniert alles sofort im **Vorschau-Modus**: Einladungen lassen sich kopieren oder per `mailto:` im eigenen E-Mail-Programm absenden.
  - *Mit SMTP* (`SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`) versendet `Admin → Einladen` die HTML-/Text-Mail direkt.

Danach einmal neu starten:
```bash
sudo systemctl restart sparkueche.service
```

---

## Phase C — Erste Einladungen & Haushalte für Freunde erstellen

### Wie Haushalte in SparKüche funktionieren (ehrliche Übersicht)
Jedes SparKüche-Konto ist in SQLite strikt von allen anderen Konten isoliert. Es gibt **kein** Multi-E-Mail-Konto-Sharing innerhalb desselben Datenbestands — stattdessen zwei klare, bewährte Modelle:

1. **Gemeinsamer Haushalt (Partner / WG):**
   - Erstelle **eine** Einladung für den Haushalt.
   - Die erste Person loggt sich ein, wählt einen Benutzernamen & ein starkes Passwort (optional 2FA) und koppelt weitere Handys oder PCs bequem per QR-Code unter **`Einstellungen → Geräte & Sync`**.
   - Pro Artikel und Ausgabe kann innerhalb des Kontos zwischen **`Haushalt`** und **`Privat`** umgeschaltet werden.
2. **Getrennte Haushalte (Freunde / eigene Wohnung):**
   - Erstelle für jede Person bzw. jeden Haushalt **eine eigene Einladung per E-Mail**.
   - Alle Vorräte, Pläne, Bons und Budgets bleiben komplett voneinander getrennt — auch vor dir als Admin (Benutzername, Anzeigename und E-Mail bleiben nach dem ersten Login privat).

### Schritt-für-Schritt im Admin-Bereich
1. Öffne **`Admin → Einladen`** (`Per E-Mail einladen`).
2. E-Mail-Adresse eingeben, Rolle (`Mitglied`) und Gültigkeit (z. B. 7 Tage) wählen, optional persönliche Begrüßung hinzufügen.
3. **`Einladung & Startpasswort erstellen`** klicken.
   - Die automatisch erzeugte E-Mail (`sparkueche/services/invite_mailer.py`) enthält bereits:
     - Persönlichen Anmelde-Link & Einmal-Startpasswort
     - 3-Schritte-Start (inkl. 2FA-Hinweis)
     - **Haushalt-Anleitung** (Paar/WG vs. getrennte Freunde)
     - **Kurzanleitung zu allen 5 Bereichen** (`Heute`, `Vorrat & Scannen`, `Plan & Einkauf` inkl. App-Preis-Tags, `Kochen` mit Multi-Timer/PiP, `Budget & Kalender`)
     - Handy-App-Installation (iPhone Safari / Android Chrome) & Desktop-Hinweis
4. Prüfe nach dem Versand, ob der Account aktiv wird. Das Einmal-Passwort kann bei Verlust jederzeit über **`Reset-Link`** oder **`Startpasswort`** neu ausgestellt werden.

---

## Phase D — Kurze Begleitnachricht (z. B. Signal / WhatsApp)

```text
Hey! Ich habe dir gerade deinen persönlichen Zugang zu SparKüche per E-Mail geschickt.
Kurz die wichtigsten Infos:
- Link & Einmal-Startpasswort stehen in der Mail (bitte beim ersten Login direkt eigenen Benutzernamen & eigenes Passwort wählen).
- Falls ihr als Paar/WG zusammen kocht: einfach ein gemeinsames Konto nutzen und das zweite Handy per QR-Code unter Einstellungen → Geräte & Sync koppeln.
- Am Handy lohnt sich „Zum Home-Bildschirm“ (iPhone Safari) bzw. „App installieren“ (Android Chrome).
Sag kurz Bescheid, wenn du drin bist oder irgendwo hängst!
```

---

## Phase E — Laufender Betrieb & Sicherheit

- **Starte klein:** Zuerst 1–2 enge Freunde testen lassen, Rückmeldungen zu Alltags-Workflows (Scan, Plan, Einkauf, Timer) sammeln, erst dann erweitern.
- **Einladungen pausieren:** Im Admin-Bereich jederzeit über **`Einladungs-Regeln`** möglich, falls vorübergehend keine neuen Konten entstehen sollen.
- **Sitzungen trennen / Konten sperren:** Bei Geräteverlust unter `Admin` sofort **`Trennen`** oder **`Sperren`**.
- **2FA empfehlen:** Weise aktive Tester kurz auf **`Einstellungen → Sicherheit`** (TOTP-App wie Aegis, Bitwarden, Google/Apple Authenticator) hin.
- **Regelmäßige Backups prüfen:** Tägliche Backups laufen in `~/Sparkueche_backups` (14 Tage Aufbewahrung). Einmal im Quartal kurz eine Sicherung probeweise auf Lesbarkeit testen.
