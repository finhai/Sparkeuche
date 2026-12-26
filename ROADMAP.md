# SparKüche — Roadmap

Lebende Projekt-Roadmap für **SparKüche** (100 % lokale Küchen-, Vorrats-, Angebots-, Wochenplan- und strikt monatsisolierte Budget-App).
Fortschritt wird direkt per Checkbox gepflegt und bei jedem Release aktualisiert.

> **Aktueller Stand:** **Phase 0–4 abgeschlossen & Modifizierte Phase 5 (Härtung für öffentlichen Invite-Only-Betrieb auf dem Einzelserver) umgesetzt** — optionale TOTP-2FA + Recovery-Codes, admin-erstellte Einmal-Reset-Links, DSGVO-Export & endgültige Kontolöschung inkl. Medienbereinigung, Fair-Queuing (Round-Robin pro Konto über VRAM- & RAM-Lane), Tages-Kontingente, Speicherlimit, Überlastschutz (`429`/`503` mit `Retry-After`), Sicherheits-Audit-Logs sowie strikte CSP-/HSTS-Header (inkl. öffentlicher Let's-Encrypt-Caddy-Vorlage) sind implementiert und bereit für die Migration auf den Zielserver.

---

## Phase 0 — Sauberes Basis-Release & GitHub-Neustart (`v1.0`)

- [x] Hostname auf `sparkueche` umgestellt (`https://sparkueche.local` via Avahi, ohne Hilfsdienste)
- [x] UFW-Firewall strikt auf das lokale Netz (`192.168.2.0/24`) und benötigte Ports (`22/tcp`, `80/tcp`, `443/tcp`, `5353/udp`) begrenzt
- [x] Caddy-Reverse-Proxy mit `tls internal` und Sicherheits-Headern eingerichtet
- [x] Bestehende SQLite-Datenbank (`spar_kueche.db`, 13 Tabellen) gesichert und sauber auf Benutzerkonto #1 migriert
- [x] Lokale Benutzerkonten (`scrypt`-Passwort-Hashing, 5-Versuche-Sperre, Rollen `admin`/`member`, strikte Mandantentrennung pro Benutzer)
- [x] Automatisierte systemd-Timer eingerichtet: tägliches SQLite-WAL-Backup (`03:15`), wöchentliche Angebote (`Mo 07:00`), Ablauf-Prüfung (`08:30`)
- [x] SearXNG lokal (`127.0.0.1:8080`) mit `512m` RAM-Limit und `html`/`json`-Format aktiv
- [x] NVIDIA Persistence Mode für GTX 1070 Ti aktiviert
- [x] Saubere `.env` (`0600`) ohne Cloud-Schlüssel + Pre-Commit-Hook (`.githooks/pre-commit`)
- [x] Automatisches Backup einmal manuell testen und Wiederherstellung verifizieren (`scripts/backup_db.py --verify` / `--restore-to` mit `PRAGMA integrity_check` & Tabellenprüfung)
- [ ] Altes Verzeichnis (`/home/faule/Sparkueche_old_20261211`) & alte Rollback-Reste auf dem Host manuell prüfen und entfernen
- [x] Neues, sauberes privates GitHub-Repository anlegen und `v2.0` pushen (`finhai/Sparkeuche`)

---

## Phase 1 — Modernes Web-UI & native Anmeldung (`v2.0`, Option A)

- [x] Einprozess-Backend mit **FastAPI + Uvicorn** (`server_app.py` auf `127.0.0.1:8502`, `--workers 1`) für strikte GPU-FIFO-Serialisierung
- [x] Modernes **React + Tailwind PWA-Frontend** im dunklen Bordeaux-Plum-Design direkt vom Server ausgeliefert (gleiche Codebasis wie die Vorschau)
- [x] Echtes HTML-`<form>`-Login & Ersteinrichtung mit **nativer Passwortmanager-Unterstützung** (NordPass, Bitwarden, Browser)
- [x] Persistente **`HttpOnly; Secure; SameSite=Lax`** Cookie-Sitzungen (SHA-256-gehasht in SQLite) — Handys bleiben nach PWA-Neustart angemeldet
- [x] Zustandsändernde API-Routen gegen Fremdanfragen geschützt (`X-Requested-With` + `Origin`-Prüfung, kein Wildcard-CORS)
- [x] Authentifizierter Medien-Endpunkt (`/api/media`) mit Pfad-Eingrenzung pro Benutzerkonto
- [x] Rate-Limit auf Login & Ersteinrichtung sowie Upload-Größen- & Dateityp-Prüfung (inkl. Magic-Bytes)
- [x] Kontoverwaltung direkt in **7. Einstellungen** (Passwort ändern für alle, Haushaltskonten anlegen/deaktivieren/zurücksetzen für Admins)
- [x] Live-Status der lokalen Ollama-Warteschlange & Systemübersicht (Modelle, freier RAM, freier Speicher)
- [x] Live-Upgrade auf `sparkueche.local` eingespielt (`ruff`: 0 Fehler, `pytest`: 25/25, `/api/health` OK)
- [x] Legacy-Streamlit-Datei (`app.py`, `.streamlit/`, `ui/`, `patch_streamlit_pwa.py`) vollständig entfernt

---

## Phase 1.5 — Bilder, Non-Food-Deals, mehr Märkte & Standort (`v2.1`)

- [x] Angebotsbilder direkt aus Marktguru, Penny & REWE extrahieren und sicher lokal unter `data/offer_images/` zwischenspeichern (`/api/media` mit Pfad-Eingrenzung)
- [x] Ein-Klick-Nachladen fehlender Vorschaubilder (`POST /api/images/enrich`) für Angebote und Vorrat (Angebots-DB → OpenFoodFacts DE → lokales SearXNG)
- [x] Erweiterter SVG-Symbolkatalog (`ProductGlyph`, ~36 Motive) für Obst/Gemüse, Grundzutaten, Kaffee, Tiefkühl, Haushalt, Drogerie, Küche, Technik, Tierbedarf, Textilien & Garten — auch in Angeboten & Einkaufsliste
- [x] Non-Food-Angebote statt hartem Filter in 6 klare Kategorien einordnen (`Kochen`, `Snacks & Getränke`, `Haushalt & Reinigung`, `Drogerie & Pflege`, `Küche & Wohnen`, `Technik, Freizeit & Sonstiges`) inkl. Ein/Aus-Schalter
- [x] Vorrats-Kategorien (`Haushalt & Drogerie`, `Küche & Non-Food`) und eigene Budget-Kategorie (`Haushalt, Drogerie & Non-Food`) ergänzt
- [x] Marktkatalog auf **14 deutsche Ketten** erweitert (`Penny`, `Aldi Süd`, `Aldi Nord`, `Rewe`, `Edeka`, `Lidl`, `Kaufland`, `Netto Marken-Discount`, `Norma`, `Hit`, `Alnatura`, `dm`, `Rossmann`, `Müller`) plus eigene lokale Märkte & `Aldi`-Alias-Kompatibilität
- [x] Strukturierte, datensparsame Standort-Einstellungen (PLZ-Prüfung ohne Cloud-API-Schlüssel, automatische `Aldi Süd`/`Aldi Nord`-Erkennung, Suchradius-Anzeige, auswählbare REWE-Markt-ID)
- [x] Reine Preis- & Korbkosten-Berechnung **ohne Fahrt- oder Distanzkosten**: vergleichbare Grundpreise (`€/kg`, `€/l`, `€/WL`, `€/Stk.`), Markt-Zwischensummen & Ein-Klick-Wechsel zum günstigsten aktiven Angebot

---

## Phase 1.6 — Echte Produktfotos & Verpackungsarten (`v2.2`)

- [x] **78 echte Studio-Produktfotos** (`320×320`, lokal unter `/product-photos/` ausgeliefert, kein Cloud-Abruf) als Standard-Darstellung in Vorrat, Angeboten, Wochenplan, Einkaufsliste, Scan-Inbox und Handy-Ansicht (mit automatischem SVG-Fallback)
- [x] **Verpackungs- & Lagerart-Erkennung** für **10 Arten** (`Tube`, `Dose`, `Glas`, `Flasche`, `Karton`, `Becher`, `Beutel`, `Stück/Block`, `Frisch`, `Tiefkühl`) — z. B. *Tomatenmark (Tube)* vs. *Tomatenmark (Dose)* vs. *Dosentomaten* vs. *Passierte Tomaten (Flasche)* vs. *Tomatensauce (Glas)* vs. *Frische Tomaten*
- [x] Optionaler **Verpackung**-Auswahlschalter beim Hinzufügen, Bearbeiten und in der Foto-Prüfung (ohne riskante SQLite-Schemaänderung)
- [x] **HD-Bildcache auf dem Heimserver**: `384×384`-RGBA-Freistellung (statt `128×128`), `384×384`-WebP-Angebotsbilder (Qualität 90, statt `192×192`), OpenFoodFacts-DE-Vollbilder (`image_front_url`) zuerst, Verpackungs-Suchbegriff und strikter Ausschluss von Verpackungs- & Markenkonflikten beim Nachladen
- [x] **Live-Kandidatensuche & -Auswahl** in der Foto-Prüfung und per „Foto ändern“ für jeden Vorratsartikel direkt mit `/api/inventory/{id}/photo-candidates`, `/photo-pick` und `/photo-upload` verbunden
- [x] **Vergrößerungs-Ansicht (Lightbox)** per Klick auf Produktfotos inkl. Verpackungsangabe

---

## Phase 2 — Mobile- & PWA-Ausbau (`v2.3`)

- [x] Feste **untere Navigationsleiste** auf Smartphones (`Kamera`, `Vorrat`, `Einkauf`, `Kochen`, `Mehr` in `MobileView`)
- [x] **Offline-Modus, Supermarkt-Queue & PWA-Installation** (Workbox Service Worker + persistente Offline-Schreibwarteschlange für Einkaufsliste & Vorrat inkl. automatischem Re-Sync + In-App-Installationsdialog + Offline-Banner)
- [x] **Kamera-Barcode-Scanner** (`BarcodeScannerModal` via `@zxing/browser` direkt im Browser, manuell per Button statt Auto-Start) mit Abgleich gegen OpenFoodFacts DE & **Vorrats-Schnellaktionen** (`Verbrauchen -1`, `Anbruch`, `+1 Einlagern`) bei bereits bekannten Artikeln
- [x] **Mehr-Foto-Aufnahme** über die Rückkamera mit clientseitiger Komprimierung (`imageOrientation.ts` + Multi-Shot-Tray in `MobileView`)
- [x] **Wake Lock** im Koch-Modus (`CookingTab` & `MobileView` via Screen Wake Lock API), damit das Handy-Display beim Kochen nicht ausgeht
- [x] **PWA-Schnellaktionen (App-Shortcuts)** für „Einkaufsliste“, „Bon scannen“, „Koch-Modus“ und „Kalender“
- [x] Pull-to-Refresh und feinere Touch-Ziele (`≥ 44 px`) für einhändige Bedienung
- [x] **Portions-Skalierer & automatische Batch-Reste**: `1–8 Portionen` direkt auf Reste-Retter-Rezeptkarten, im aktiven Koch-Modus und mobil skalieren sowie übrige Portionen beim Abhaken als Vollgericht-Komponente (`Kühlschrank` 3 T. / `Gefrierfach` 60 T.) im Batch-Kalender sichern
- [x] **Native Mobil-Angebote, Einkaufssummen & Koch-Timer**: Touch-optimierter `Angebote`-Browser direkt in `MobileView` inkl. Leer-Status-Tags & Themen-Ausschlüssen, Markt-Gruppierung + Korb-Summe in der Einkaufsliste sowie Rezept-Umschalter, abhakbare Zutaten und persistenter Küchen-Timer im Koch-Modus
- [x] **Letzter-Stand-Modus (Offline & Hintergrund-Resumption)**: Lokaler Snapshot-Cache (`sparkueche_server_snapshot_v1`, `sparkueche_ui_session_v1`, `sparkueche_mobile_session_v1`), damit die App beim Wiederöffnen oder Server-/Netzwerkausfall direkt mit dem letzten bekannten Stand startet und Vorrat, Einkaufsliste & Koch-Modus jederzeit bedienbar bleiben

---

## Phase 3 — Erweiterte Kategorien, Tags & Küchen-Ergonomie (`v2.3`)

- [x] **Erweiterte & anpassbare Kategorien** (`INVENTORY_CATEGORIES` inkl. Vorrat/Kühl/Tiefkühl/Haushalt + eigene Kategorien pro Konto in `Einstellungen`)
- [x] **Freie Tags & Labels** für Artikel und Rezepte (`tags[]`, `customTags`, Filterung im Vorrat)
- [x] **Lagerorte** (`Kühlschrank`, `Gefrierfach`, `Vorratsschrank`, `Obstkorb`, `Eigener Ort` inkl. Filter, Sortierung & Massenverschiebung)
- [x] **Erweiterte Einheiten & Umrechnungen** (`g`, `kg`, `ml`, `l`, `Stück`, `Bund`, `Packung`, `Dose`, `Glas`, `Tube`, `Flasche`, `Becher` inkl. Portions-/Füllstandslogik)
- [x] **Allergene, Unverträglichkeiten & Ernährungs-Tags** (`DIETARY_TAG_OPTIONS`, Ausschlussregeln inkl. 7-Tage-Pause & dauerhafte Sperren, adaptive Geschmacks-Vorschläge)
- [x] **Ausbaubare Budget- & Angebots-Optionen** (eigene Budget-Kategorien, benutzerdefinierte Supermärkte/Prospekt-URLs, Monats-Sparziel)
- [x] **Haushalts- vs. Privatmodus**: Umschalter (`Haushalt` / `Privat`) pro Artikel, Einkaufsliste und Budget-Eintrag inkl. Bereichs-Filter
- [x] **Wischgesten (Swipe)** mobil für `-1`, „Angebrochen“ und „Erledigt“ (`SwipeRow` in `MobileView`)
- [x] **Batch-Foto-Audit** (`Foto-Prüfung & Katalog`) und schnelle **Mehrfachauswahl** im Vorrat (Sammel-Löschen, Sammel-Verschieben, Haushalt/Privat-Umschaltung)
- [x] **Grundvorrats-Regeln (Staples)**: automatische Prüfung knapper Basisartikel (`Grundvorrat & Aufräumen`) mit 1-Klick-Übernahme auf die Einkaufsliste

---

## Phase 3.5 — Monats-/Quartalsbilanzen, Datenschutz & Tab-Fokus (`v2.4`)

- [x] **Spar- & Monats-/Quartalsbilanzen**: automatisches Ersparnis-Protokoll (`Korb-Wechsel`, `Lebensmittel gerettet`, `Selbst gekocht`, `Angebots-Rabatt`, `Manuell`), Quartalsauswertung **Q1–Q4** mit Vorquartalsvergleich (`Q-over-Q`), 3-Monats-Verlauf, Sparquellen-Mix & Top-Märkte
- [x] **Vorratswert- & Küchenstatistik**: geschätzter Vorratswert, gefährdeter MHD-Wert, `Waste-Rescue-Score (0–100)`, Lagerort-/Kategorieverteilung & Export als **CSV** und **Markdown-Quartalsbericht**
- [x] **Power- & Datenschutz-Werkzeuge**: vollständiger JSON-Export/-Import, gezieltes Bereinigen alter Bons/Historie, „Diskret“-Modus (Beträge auf Übersicht maskieren), Notizen im Budget ausblenden, strikte lokale Bildauswahl (`icons_only`)
- [x] **Klare Tab-Unterkategorien**: fokussierte Sub-Navigation in **Vorrat**, **Kochen**, **Angebote**, **Wochenplan**, **Budget**, **Kalender** und **Einstellungen** (1-Klick „Alle Spar-Wechsel übernehmen“ im Korbvergleich)

---

## Phase 3.6 — Verknüpfte Geräte & einfacher Geräte-Kalender (`v2.5`)

- [x] **Geräte-übergreifende Echtzeit-Synchronisation (SSE + Tab-Handoff)**: Server-Sent-Events-Stream (`GET /api/events`) auf dem Heimserver sowie optionaler Cloud-/Kopplungs-Abgleich (`6-stelliger Code` & QR-Code `?pair=...`, Live-Präsenz, Umbenennen/Trennen, 1-Klick **Tab-Handoff** ans Handy)
- [x] **Vereinfachte Kalender-Übernahme auf Geräte**: Zielgeräte-Assistent (`iPhone/iPad`, `Android`, `Google Kalender`, `Mac/Outlook`), Bereichsfilter (`Alle`, `Nur Kochen & Batch`, `Nur Einkauf & Auftauen`), natives Direkt-Teilen (`.ics` via Web Share API), 1-Klick Google-Kalender-Termine und QR-Code-Übergabe aufs Handy
- [x] **Normalisierter Grundpreis-Vergleich (`€/kg`, `€/l`, `€/WL`, `€/Stk.`)**: Parsing deutscher Grundpreis-Angaben in **Angebote** & **Wochenplan** inkl. Markierung `Bester Grundpreis` bei vergleichbaren Produkten

---

## Phase 3.7 — Vollständiger Angebotsabruf, Status-Tags & Themen-Ausschlüsse (`v2.6`)

- [x] **Direkter REWE-Stationär-Adapter & breiterer Aggregator-Abruf**: Direkte Abfrage von `mobile-clients-api.rewe.de` inkl. Web-Fallback sowie erweiterte Prospekt-/Seitenabdeckung bei KaufDA & Marktguru
- [x] **Klare Leer-Status-Tags auf Markt-Chips**: Eindeutige Badges direkt am Markt-Chip bei `0` sichtbaren Angeboten (`Bot-Schutz`, `PDF/JS`, `Kein Feed`, `Fehler`, `Limit`, `0 · offen`, `0/N`) inkl. Ursache & schneller Prospekt-/Scan-Aktion
- [x] **Dauerhafte Angebots-Ausschlüsse & Küchen-Relevanzfilter**: 11 Themen-Gruppen (u. a. *Tierbedarf / Katzen- & Hundefutter*, *Baby*, *Alkohol & Tabak*, *Fleisch*, *Fisch*, *Süßigkeiten*, *Softdrinks*), eigene Stichwort-Sperren, 1-Klick Ausblenden pro Produkt, Preisobergrenze (€), Mindest-Rabatt (%) und Filter *„Passend zu Liste / knappem Vorrat“*

---

## Phase 3.8 — Volle Feature-Parität in der App- & Mobil-Ansicht (`v2.7`)

- [x] **Alle 9 App-Bereiche direkt in der App-Ansicht freigeschaltet**: `Übersicht & Status`, `Vorrat komplett`, `Scan-Inbox`, `Kochen & Rezepte`, `Angebote & Märkte`, `Wochenplan & Korb`, `Kalender & Sync`, `Budget & Quartale` und `Alle Einstellungen` direkt über **Mehr → Alle App-Bereiche (Vollfunktion)** sowie per **Vollansicht**-Umschalter in *Vorrat*, *Einkauf*, *Kochen*, *Wochenplan*, *Inbox*, *Budget*, *Kalender* und *Einstellungen* erreichbar (kein erzwungener PC-Wechsel)
- [x] **Nahtlose In-App-Navigation aus der Übersicht**: Kacheln und Schnelllinks in der mobilen `Übersicht` (`HomeTab`) springen direkt in den jeweiligen App-Bereich (`MobileView`), ohne die App-Ansicht zu verlassen
- [x] **Vollständiger mobiler Vorrat & Einkauf**: Verpackungsart-Auswahl (`PACKAGING_OPTIONS`), alle 8 Lagerorte (`STORAGE_LOCATIONS`), Kategorie- & `Haushalt`/`Privat`-Filter, Priorität (`Normal`/`Dringend`), 1-Klick-Fotoanreicherung (`Bildnachladen`) sowie direkter Spar- & Korbvergleichs-Hinweis in der Einkaufsliste
- [x] **Erweiterte mobile Angebots-Filter & Einstellungen**: Sortierung (`Preis`, `Grundpreis €/kg`, `Rabatt %`, `Markt`), Filter *„Passend zu Liste / Vorrat“*, Preislimit (€), Mindest-Rabatt (%), Snacks-/Non-Food-Schalter, eigene Stichwort-Sperren sowie Standort/PLZ (`Aldi Süd/Nord`), Max.-Kochzeit, Abneigungen, Bildmodus, Diskret-Modus, Start-Tab, Küchengeräte-Schnellwahl und 1-Klick-JSON-Backup direkt mobil unter **Mehr → Einstellungen**

---

## Phase 3.9 — Präzise Verpackungs-, Stück- & Würzmittel-Logik, Doku & Onboarding (`v2.8`)

- [x] **Interaktive 5-Schritte-Ersteinrichtung (`IntroSetupModal`) & Benutzerhandbücher (`docs/BENUTZERHANDBUCH_DESKTOP.md`, `docs/BENUTZERHANDBUCH_MOBIL.md`, `guide.md`)**: geführter Start-Assistent für Farbthema, Standort/PLZ (`Aldi Süd/Nord`), Ernährung & Kochrhythmus, Küchengeräte/Lagergrößen und Monatsbudget inkl. vollständig bebildertem Desktop- und Handy-Handbuch sowie `README.md`
- [x] **Mobile Layout-Härtung & vollständige Bild-/Katalog-Parität**: überlauffreie Toolbars auf `390 px`, Produkt- & Angebotsfotos mobil nachladen/hochladen/wechseln, eigener Produktkatalog, manuelle Angebote & eigene Märkte, Korbvergleich, Koch-Q&A sowie Bildmodus-/Datenschutz-Schalter direkt in `MobileView`
- [x] **Intelligentes Öffnen von Packungen, Multipacks & Stückzahl-Abzug**: Multipacks (`3×200 g`, `6×1,25 l`) werden in einzelne Untereinheiten aufgelöst; Stückzahl-Packungen (`10 Stk.`, `8 Scheiben`, `65 Tabs`) bieten direkt beim Öffnen einen Stück-Abzug (`QuickOpenDeductBar` & `−1/+1`-Stepper) statt Prozent-Schätzungen
- [x] **Feindosierung für Würzmittel, Saucen, Öle & Gewürze**: Erkennung von Sojasauce, Senf, Chiliöl, Ketchup, Pasten & Gewürzen mit feinen Schritten (`−1 TL`, `−1 EL`, `−2 g`/`−5 g`, `−5 %`/`−10 %`, `1–100 %`-Raster) statt grober `¼`-Sprünge — inkl. Schutz vor Komplettverbrauch beim automatischen Kochen-Abzug
- [x] **Automatische MHD-Vorschläge nach Verpackungsart & Sammel-Verbrauch bei Mehrpersonen-Portionen**: `suggestShelfLifeProfile` schlägt anhand von Produktname, Kategorie, Verpackung (`Tube`, `Dose`, `Glas`, `Flasche`, `Becher`, `Frisch`, `Tiefkühl`) und Lagerort (`Gefrierfach`) realistische Haltbarkeiten vor und nach Öffnung vor; `applyMultiServingConsumption` rechnet beim Kochen und Abhaken im Wochenplan (PC & Mobil) alle verwendeten Vorratszutaten proportional für 1–12 Personen über Gewicht, Volumen, Stück-zu-Gramm-Umrechnung und Reste-Portionen ab

---

## Phase 3.10 — Live-Vorrats-Planer, Anlass-Präferenzen & Strenge Szenario-Suche (`v2.9`)

- [x] **Live-Vorratsabgleich & dynamische Reste-Rettung ohne Altlasten**: Jede Vorratsänderung, jeder Bon-Scan und jedes abgehakte Gericht aktualisiert `usedFromPantry` / `buyItems` live (`refreshMealPlanWithLiveData`) inkl. virtueller Mehr-Tage-Bestandsabbuchung, Änderungshinweis im Wochenplan und automatischen Kombi-Ideen für beliebige dringende Vorräte (z. B. *Avocado, Romana-Salatherzen, Champignons, Gourmetschinken*)
- [x] **Strenge Filterung nach allen aktiven Vorgaben**: Unverträglichkeits-/Ernährungs-Tags (`Laktosefrei`, `Glutenfrei`, `Schweinefleischfrei / Halal`, `Nussfrei`, …), vorhandene Küchengeräte (`equipment`), Wochen-Obergrenzen (`max_per_week`), `assumeBasicPantry`, Tageszeit-/Wochenend-Kochzeiten sowie hartes Budget-Limit (`strictBudgetEnforcement`)
- [x] **Erweiterte „Küche & Vorlieben“-Steuerung**: Lieblings-Milch & Käse-Favoriten, **Anlass- & Kombinations-Regeln** (z. B. *Parmesan → Nudelgerichte*, *Hafermilch Barista → Kaffee & Porridge*), Ernährungsfokus, Abwasch-Toleranz, Frühstücks-Gewohnheit und maximale Wochen-Wiederholungen
- [x] **6 Planungs-Szenarien & vollwertiger Einzel-Tag-Tausch**: Auswahl direkt im Plan-Assistenten (*Ausgewogen & Vorrat*, *Kühlschrank leer*, *Striktes Budget*, *Batch & Fokus*, *High-Protein*, *Gäste & Wochenende*) sowie präferenztreues Einzel-Tag-Umplanen (`replanSingleDay`) mit Reste- und Angebots-Integration

---

## Phase 3.11 — Server-First Thin Client & Minimaler Gerätespeicher (Abschluss Phase 3, `v2.10`)

- [x] **Vollständige Kontodaten-Auslagerung auf den Server**: `stapleRules`, `savingsLog`, `mealPlanChat`, `mealSlots`, `workSchedule`, `storePlaces`, `offersStaleAfterDays`, `defaultPlanDays` sowie Bereinigung alter Bons (`DELETE /api/receipts/purge`) und der Kochhistorie (`DELETE /api/cooked-recipes`) laufen direkt über das Benutzerkonto in SQLite/Cloud statt über wachsende lokale Browser-Speicher
- [x] **Minimaler Gerätespeicher (`lowDeviceStorage`, Standard aktiv)**: Browser & Handys entfernen Inline-Base64-Bilder aus Offline-Snapshots (`compactStateForDeviceCache({ serverSlim: true })`), laden produktive Fotos über `/api/media` bzw. Studio-Assets und belassen bei aktiver Server-/Cloud-Verbindung Angebots-, Rezept-, Bon- und Chat-Verläufe ausschließlich auf dem Server
- [x] **Flüchtige RAM-Caches für Katalog & Lazy-Foto-Funde**: Produktkatalog- und Bildsuch-Caches schreiben im Server-First-Modus nicht mehr in `localStorage`, sondern arbeiten rein im Arbeitsspeicher
- [x] **Transparenz & 1-Klick-Cache-Reset**: Live-Speichermessung (`measureDeviceStorageKb`: Gesamt, Snapshot, Queue, Bildcache) sowie 1-Klick *„Geräte-Cache leeren“* direkt in **Einstellungen → Datenschutz & Historie** und in den mobilen Einstellungen (`MobileView`)

---

## Phase 4 — Sicherer Fernzugriff & Wartungskomfort (`v2.4`)

- [x] Kurzanleitung & Setup-Vorlage für **WireGuard oder Tailscale** direkt in **7. Einstellungen** (sicherer Zugriff unterwegs im Supermarkt, ohne öffentliche Ports am Router zu öffnen)
- [x] **Backup-Download & SHA-256-Integritätsprüfung** direkt in **7. Einstellungen** (inkl. Anzeige des letzten Backup-Laufs & Prüfsummen-Verifikation)
- [x] **Automatisiertes Update- & Migrations-Skript** mit Vorab-WAL-Backup, automatischer Node-Installation (`--no-package-lock --legacy-peer-deps`), Frontend-Build (`npm run build:server`), Prüflauf (`ruff` + `pytest`), SQLite-Backup-Schutz (`*.db*` / `*.bak-*`) und `deploy_server.sh` (`scripts/migrate_to_local_server.sh`, `sparkueche/scripts/update_server.sh` & `MIGRATION.md`)
- [x] Konfigurierbare **Ablauf- & Auftau-Benachrichtigungen** (lokale Browser-Push-Benachrichtigungen mit Vorlaufzeit & Test-Versand in **7. Einstellungen** & mobil unter **Mehr**)
- [x] **Systemgesteuerte FIFO-LLM-Warteschlange & automatische Produktfoto-Zuordnung** (volle lokale LLM-Leistung ohne manuelle Budget-/Thread-Regler sowie automatische Foto-Auswahl über 78 Studio-Fotos, Katalog & OpenFoodFacts DE)
- [x] **Dual-LLM-RAM/VRAM-Betrieb (`num_gpu=0` Parallel-Lane) mit sicheren Server-Defaults**: Leichtgewichtige Aufgaben (Angebots-Kategorisierung/JSON-Refinement und Koch-Rückfragen) laufen bei ausreichend freiem Arbeitsspeicher (Mindest-RAM-Reserve ≥ `4096 MB`, Standard `6144 MB`, reine Loopback-Bindung) parallel zur GPU-FIFO-Queue — zentral vom Server gesteuert ohne Endnutzer-Zugriff auf Modell- oder Offload-Einstellungen
- [x] **Einladungspflichtiger Zugang (Invite-Only)**: Keine öffentliche Registrierung; neue Haushaltsmitglieder erhalten zeitlich begrenzte, atomar einlösbare Einladungslinks (`/?invite=...`, Admin-Verwaltung in Einstellungen) bzw. im Cloud-Sync nur durch expliziten Kopplungscode des Host-Admins

---

## Redefinition: Was eine vollständige Software ausmacht (Komplett-Architektur)

Eine „vollständige“ SparKüche-Software bedeutet nicht nur einzelne Features, sondern ein durchgängiges Produktionssystem über fünf verbindliche Säulen:

1. **Server-First Datensouveränität & minimaler Gerätespeicher**: Jedes Endgerät (Desktop-Browser, Handy-PWA) ist ein entbehrlicher Thin Client. 100 % der Kontodaten (Vorräte, Verläufe, Bons, Chat, Präferenzen, Medien unter `/api/media`) gehören dem Backend; auf dem Gerät verbleiben nur ein schlanker Offline-Notkern und ausstehende Supermarkt-Schreibaktionen ohne Medien-Bloat.
2. **Hybride KI-Pipeline mit Hardwareschutz (VRAM + RAM Parallelbetrieb)**: Schwere Vision-/Planungs-Prompts werden seriell per FIFO auf der GPU ausgeführt; schnelle Text-/Refiner-Aufgaben weichen automatisch in freien System-RAM (`num_gpu=0`) aus, solange definierte RAM-Reserven eingehalten werden — mit Live-Status, ETA und Abbruchmöglichkeit.
3. **Echte Desktop-/Mobil-Parität & Offline-Resilienz**: Alle 9 Funktionsbereiche, KI-Assistenten, Grundpreis-Vergleiche, Batch-Kalender und Einstellungen sind mobil wie am Desktop vollwertig nutzbar, gekoppelt über Echtzeit-Sync (`SSE` / Cloud-Group) und eine konfliktsichere Offline-Schreibwarteschlange.
4. **Harte Sicherheit, Isolation & Wiederherstellbarkeit**: Kryptografische Sessions (`scrypt` + `HttpOnly`-Cookies), strikte Benutzer- und Pfad-Eingrenzung auf jeder API-Route, datensparsame Maskierungs- und Bereinigungswerkzeuge sowie verifizierte Backups (SQLite-WAL + SHA-256 + Update-Rollbacks).
5. **Automatisierte Qualitäts- & Test-Gates**: Jede Änderung an Domänenlogik, API-Verträgen oder UI muss durch TypeScript-Build (`tsc` + `vite build`), Frontend-Unit-Tests (`node --test`) sowie Python-Backend-, Queue- und Isolations-Tests (`pytest` + `ruff`) verifiziert sein.

---

## Phase 5 (Modifiziert) — Härtung für sicheren öffentlichen Invite-Only-Betrieb (`v3.0`)

Abgestimmt auf den **einzelnen Heimserver (`FastAPI + SQLite + Ollama`, 100 % lokal)** und das **Invite-Only-Modell** — ohne unnötigen Multi-Host-SaaS-Overhead (kein externes SMTP, Redis/Celery, PostgreSQL oder S3):

### 5.1 Zugriff, 2FA, Reset-Links & DSGVO-Kontrolle
- [x] **Strikte Content-Security-Policy (CSP)** direkt vom Server & über Caddy inkl. `Strict-Transport-Security` (HSTS bei HTTPS) sowie kommentierter **Let's-Encrypt-Domain-Vorlage** in `deploy_configs/Caddyfile`
- [ ] Öffentliche Domain + DNS auf dem Zielrouter freischalten und Let's-Encrypt-Block im `Caddyfile` aktivieren
- [x] **Einmalige Passwort-Reset-Links (`/?reset=...`)** vom Admin generierbar (gehasht in `password_reset_tokens`, 24 h gültig, meldet alte Sitzungen & MFA-Challenges ab — ohne externen Mailserver)
- [x] **Einladungscodes / Invite-Only-Modus** (Admin-gesteuert mit Ablaufdatum & Nutzungslimit, ohne öffentliche Registrierung)
- [x] Optionales **2FA (RFC 6238 TOTP / Authenticator-App)** inkl. QR-Code, 2-stufiger Login-Prüfung (`mfa_challenges`) und 6 gehashten Einmal-Wiederherstellungscodes (`user_totp`)
- [x] **DSGVO-Kontofunktionen**: vollständiger JSON-Server-Export mit SHA-256-Prüfsumme (`GET /api/account/export`) sowie unwiderrufliche Kontolöschung (`DELETE /api/account` inkl. Medienverzeichnis `data/user_<id>/` und Schutz des letzten aktiven Admins)

### 5.2 Fair-Queuing, Kontingente & Überlastschutz (GPU-/RAM-Stabilität)
- [x] **Fair-Queuing (Round-Robin pro Konto)** auf VRAM- und RAM-Lane in `services/llm_queue.py` inkl. Starvation-Schutz (`90 s`), sodass kein Einzelkonto andere eingeladene Nutzer blockieren kann
- [x] **Live-Auftragsstatus & Abbruch** via `/api/queue` & `/api/events` (SSE-Stream inkl. `fairQueuing`-Status)
- [x] **Tägliche Nutzungs-Kontingente (Quotas)** pro Benutzerkonto in SQLite (`usage_quotas` für Scans, Rezepte, Wochenpläne, Rückfragen & Geräte-Erkennung)
- [x] **Mehrstufiges Rate-Limiting** pro IP und pro Benutzerkonto (`_AUTH_LIMITER`, `_WRITE_LIMITER`, `_LLM_USER_LIMITER`)
- [x] **Medien-Speicherlimit pro Konto** (`SPARKUECHE_MAX_USER_STORAGE_MB`, Standard `250 MB`) zusätzlich zu Upload-Größen-, Seiten- & Magic-Byte-Prüfungen
- [x] **Überlastschutz (`LLMOverloadError`)**: saubere HTTP-`429`/`503`-Antwort mit `Retry-After`-Header bei voller Warteschlange oder aktivem Konto-Limit

### 5.3 Audit-Logs, Beobachtbarkeit & Qualitätssicherung
- [x] **Sicherheits-Audit-Logs** (`security_audit_logs`, automatisch auf max. `2.000` Einträge begrenzt, IP-Maskierung, ohne Geheimnisse oder Bon-Inhalte) inkl. Admin-Ansicht (`/api/admin/audit-logs`)
- [x] **Erweiterter Admin-Systemstatus** (`GET /api/system/status`): zeigt Ollama, RAM-Offload, `fairQueuing`, aktuelles SQLite-Backup-Archiv (`spar_kueche_*.db.gz`), Medienverbrauch, Tages-Kontingente & letzte Audit-Ereignisse
- [x] **Automatisierte Tests** für TOTP-2FA, Recovery-Codes, Reset-Tokens, DSGVO-Export/-Löschung, Kontingente, Audit-Logs, CSP-/HSTS-Header, `429`/`503` `Retry-After` und Round-Robin-Fair-Queuing (`test_auth_and_isolation.py`, `test_llm_queue_and_icons.py`, `test_phase5_http.py`)
- [x] **Hochlast-, Parallelitäts- & Backpressure-Stresstests** für SQLite-WAL-Konkurrenz inkl. Live-Backup, LLM-Queue-Überlastung, IP-Rate-Limiter sowie große Vorrats-/Angebots-Datensätze im Frontend (`sparkueche/tests/test_stress_load.py`, `src/lib/stress.test.ts`)
- [ ] Optional bei späterem Hardware-Wachstum über einen Einzel-Host hinaus: externe Datenbank / verteilte Worker / Prometheus-Export

---

## Phase 6 — Native App-Shell (`Capacitor`) & Selbstgehostete OTA-Updates (`v3.1`)

Ziel: **maximale Performance, Stabilität, Sicherheit und eine echte eingebaute Kamera** mit geführter Mehr-Foto-Kassenbon-Aufnahme — **ohne** die App bei jedem Feature-Update neu installieren zu müssen (100 % lokal auf `sparkueche.local`, ohne Cloud-Zwang).

### 6.1 Native Shell & Wiederverwendung des bestehenden Frontends
- [ ] **Capacitor-Wrapper (`android/` & optional `ios/`)** um das bestehende React/Vite-Frontend aufbauen (100 % Wiederverwendung der UI, kein kompletter Neubau nötig)
- [ ] **Lokale Trust-/HTTPS-Konfiguration** für `https://sparkueche.local` inkl. sauberer Zertifikats-Unterstützung (verhindert blockierte Kameras oder Cookie-Verluste durch Browser-Warnungen)
- [ ] **Sicherer nativer Speicher** (`Android Keystore` / `iOS Keychain`) für Sitzungstoken sowie optionales **Biometrie-Entsperren** (Fingerabdruck / Face ID)
- [ ] **Verlässliches Wake Lock & lokale Push-Benachrichtigungen** (MHD-/Auftau-Hinweise und Koch-Timer direkt nativ, unabhängig von Browser-Tab-Drosselung)
- [ ] **Natives Share-Target / OS-Teilen-Menü**: PDF-eBons direkt aus Lidl Plus, REWE, Dateien oder E-Mail an SparKüche teilen

### 6.2 Eingebaute Kamera, Barcode-Scanner & Geführter Mehr-Foto-Bon
- [ ] **Nativer Dokumenten- & Bon-Scanner** (Android: *Google ML Kit Document Scanner* / iOS: *VisionKit*) mit Autofokus, Blitz/Taschenlampe, Echtzeit-Kantenerkennung und Hardware-Auslöser statt fehleranfälligem Browser-`getUserMedia`
- [ ] **Interaktive Mehr-Foto-Anleitung direkt im Sucher**: Live-Führung für lange Kassenbons (*Teil 1: Oben mit Markt & Datum* → *~20 % Überlappungs-Rahmen* → *Teil N bis SUMME*) inkl. direkter Vollständigkeitsprüfung vor dem Senden
- [ ] **Nativer Barcode-Scanner** (ML Kit / Vision) für schnelles EAN-13-Scannen auch bei schlechtem Supermarkt-Licht

### 6.3 Lokaler Update-Flow ohne App-Neuinstallation (Self-Hosted OTA + Rollback)
- [ ] **Trennung von Shell & Web-Bundle**: Die native App-Shell wird nur bei Änderungen an nativen Plugins/Berechtigungen neu installiert (selten); UI, Logik und Workflows liegen als signiertes Web-Bundle (`dist/`) auf `sparkueche.local`
- [ ] **Signierter Update-Endpunkt auf dem Heimserver** (`GET /api/app-update/manifest` + `GET /api/app-update/bundle/<version>.zip`): liefert Versionsnummer, kompatible Mindest-Shell-Version (`minNativeVersion`), **SHA-256-Prüfsumme** und **Ed25519-Signatur**
- [ ] **Stiller Hintergrund-Abgleich (`@capgo/capacitor-updater` im Self-Hosted-Modus)**: App startet immer sofort aus dem lokalen Cache (auch offline im Supermarkt), lädt neue Bundles lautlos im Hintergrund, prüft Signatur + Prüfsumme und aktiviert sie beim nächsten Start (oder über das ruhige *„Neue Version verfügbar · Aktualisieren“*-Banner)
- [ ] **Automatisches Rollback (Absturzschutz)**: Meldet ein neues Web-Bundle nach dem Start keinen erfolgreichen *Ready-Handshake*, springt die native Shell automatisch auf die letzte stabile Version zurück
- [ ] **Ein-Befehl-Release im bestehenden Server-Skript**: `scripts/migrate_to_local_server.sh --pull` baut `frontend_dist`, signiert das neue OTA-Bundle atomar und veröffentlicht es zusammen mit dem Server-Update — Endnutzer müssen keine neue APK installieren
- [ ] **Sichere Direkt-Verteilung der Basis-APK**: signiertes Android-Release-APK lokal über `https://sparkueche.local` (nur eingeloggt) bereitstellen; optional später Google Play Internal Testing / iOS TestFlight

