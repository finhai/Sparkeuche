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

## Phase B — Website von überall erreichbar machen (kostenlos & sicher)

Vergleich der drei sinnvollsten Optionen — wähle **eine** aus:

| Option | Kosten | Router-Ports öffnen? | Empfehlung |
| :--- | :--- | :--- | :--- |
| **1. Cloudflare Tunnel + Cloudflare Access** *(Empfohlen)* | Kostenlos (Free Tier; Domain ca. 10 €/Jahr) | **Nein** | Beste Mischung aus HTTPS, DDoS-Schutz und zusätzlicher E-Mail-Zutrittskontrolle **vor** dem App-Login. |
| **2. Tailscale** | Kostenlos (bis 3 Nutzer / private Netze) | **Nein** | Ideal für sehr kleine Testgruppen (2–3 Personen), ohne die Seite öffentlich ins Internet zu stellen. |
| **3. Eigene Domain + Caddy (Let's Encrypt)** | Domain-Gebühr | **Ja** (80/443) | Vorlage liegt bereits auskommentiert in [`sparkueche/deploy_configs/Caddyfile`](../sparkueche/deploy_configs/Caddyfile). |

### Empfohlener Ablauf mit Cloudflare Tunnel + Access
1. Eigene Domain bei Cloudflare hinterlegen (Free Plan).
2. `cloudflared` auf dem Server installieren, Tunnel anlegen und auf `http://127.0.0.1:8502` zeigen lassen.
3. Im Cloudflare-Dashboard unter **Zero Trust → Access** eine Application für deine Domain erstellen:
   - Regel **Allow**: nur die E-Mail-Adressen deiner eingeladenen Freunde.
   - So kann niemand ohne freigegebene E-Mail überhaupt den SparKüche-Login sehen.
4. *(Wichtig für Google-Kalender-Sync)*: In der CSP (`sparkueche/deploy_configs/Caddyfile`) sind `apis.google.com`, `accounts.google.com` und `firebaseapp.com` bereits eingetragen. Hinterlege deine finale `https://`-Domain zusätzlich in den autorisierten JavaScript-Origins deines Google-OAuth-Clients.

### Umgebungsvariablen auf dem Server (`/home/faule/Sparkueche/.env`)
Nutze die Liste aus [`.env.example`](../.env.example) als Referenz (niemals Geheimnisse ins Git einchecken):
- **`APP_PUBLIC_URL=`** auf deine erreichbare URL setzen (z. B. `https://kueche.deine-domain.de`), damit Anmelde-Links in jeder Einladungs-E-Mail direkt stimmen.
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
