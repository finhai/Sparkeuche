# SparKüche — Ausführliches Benutzerhandbuch für Desktop (`PC-Ansicht`)

**SparKüche** ist dein lokaler Haushalts-, Vorrats-, Angebots-, Wochenplan- und Budget-Manager für deutsche Supermärkte (**Penny**, **Aldi Süd / Aldi Nord**, **Lidl**, **Rewe**, **Edeka**, **Kaufland**, **Netto Marken-Discount**, **Norma**, **Hit**, **Alnatura**, **dm**, **Rossmann**, **Müller**, **Go Asia** sowie eigene lokale Märkte). Dieses Handbuch erklärt alle Funktionen der **Desktop-Ansicht (`PC-Ansicht`)** ab `1024 px` Bildschirmbreite Schritt für Schritt — von der Ersteinrichtung über alle 9 Haupt-Tabs bis zu Backups, Geräte-Synchronisation und Fernzugriff.

> **Hinweis zu Bedienelementen:** Exakte Beschriftungen der Benutzeroberfläche stehen in **Fettschrift** (z. B. **Vorrat**, **Wochenplan**, **Einstellungen**). Für die Smartphone-Bedienung gibt es das eigene [Mobile-Benutzerhandbuch (`BENUTZERHANDBUCH_MOBIL.md`)](./BENUTZERHANDBUCH_MOBIL.md).

---

## Inhaltsverzeichnis

1. [Ersteinrichtung: Der 5-Schritte-Assistent (`Ersteinrichtung`)](#1-ersteinrichtung-der-5-schritte-assistent-ersteinrichtung)
2. [Farbthemen, Dichte & Bild-Datenschutz (`Farbthema`)](#2-farbthemen-dichte--bild-datenschutz-farbthema)
3. [Kopfzeile, Geräte-Kopplung & Live-Sync (`Geräte`)](#3-kopfzeile-geräte-kopplung--live-sync-geräte)
4. [Alle 9 Desktop-Tabs im Detail](#4-alle-9-desktop-tabs-im-detail)
   - [4.1 Übersicht (`Home`)](#41-übersicht-home)
   - [4.2 Vorrat (`Inventory`)](#42-vorrat-inventory)
   - [4.3 Inbox (`Scan-Eingang`)](#43-inbox-scan-eingang)
   - [4.4 Kochen (`Reste-Retter & Koch-Modus`)](#44-kochen-reste-retter--koch-modus)
   - [4.5 Angebote (`Angebote & Grundpreise`)](#45-angebote-angebote--grundpreise)
   - [4.6 Wochenplan (`Planer, Einkaufsliste & Korbvergleich`)](#46-wochenplan-planer-einkaufsliste--korbvergleich)
   - [4.7 Kalender (`Batch-Kochen, Gefrierfach & iCal`)](#47-kalender-batch-kochen-gefrierfach--ical)
   - [4.8 Budget (`Monats-Pacing, Quartale & Spar-Bilanz`)](#48-budget-monats-pacing-quartale--spar-bilanz)
   - [4.9 Einstellungen (`Küche & Vorlieben, Märkte, Sync & Backups`)](#49-einstellungen-küche--vorlieben-märkte-sync--backups)
5. [Tipps für den optimalen Wochen-Workflow](#5-tipps-für-den-optimalen-wochen-workflow)

---

## 1. Ersteinrichtung: Der 5-Schritte-Assistent (`Ersteinrichtung`)

Beim ersten Start öffnet sich automatisch der interaktive **5-Schritte-Assistent**. Du kannst ihn später jederzeit unter **Einstellungen → Oberfläche & Ansicht → Ersteinrichtung starten** wieder öffnen.

### Schritt 1 — Design & Ansicht (`Design & Ansicht`)
- **Farbthema wählen**: Sofortige Live-Vorschau von **Dark Bordeaux**, **Nachtblau**, **Tannengrün** und **Tageslicht (Hell)**.
- **Informationsdichte**: Steuere über **Minimal**, **Standard** oder **Alle Details**, wie viele Zusatzspalten und Preis-/Nährwert-Hinweise in Listen angezeigt werden.
- **Produktbilder-Modus**: Wähle zwischen **Echte Fotos**, **Echte + Studio** (inkl. 78 lokaler Studio-Produktfotos) oder **Nur Symbole**.
- **Handy-Startansicht**: Lege fest, welcher Tab auf dem Smartphone direkt beim Öffnen startet (z. B. **Einkaufsliste**, **Vorrat**, **Kochen** oder **Kamera & Scan**).

![Ersteinrichtung Schritt 1 — Design & Thema](screenshots/setup-wizard-step1-theme.png)

### Schritt 2 — Standort & Märkte (`Standort & Märkte`)
- **PLZ & Ort / Stadtteil**: Nach Eingabe deiner Postleitzahl erkennt SparKüche automatisch, ob bei dir **Aldi Süd** oder **Aldi Nord** gilt.
- **Nachbarorte & Umkreis (km)**: Erweitert den regionalen Prospekt-Abruf (z. B. `1–50 km`) sowie die optionale Entfernungsbewertung für deine Lieblingsmärkte.
- **Bevorzugte Supermärkte & Standard-Markt**: Aktiviere genau deine Stamm-Märkte aus dem 14-Ketten-Katalog und lege bei Bedarf einen **Standard-Markt** fest.
- **Angebots-Themen & Ausschlüsse**: Entscheide, ob **Snacks & Getränke** sowie **Haushalt & Drogerie (Non-Food)** erscheinen sollen, und schließe dauerhaft irrelevante Themen (z. B. *Tierbedarf*, *Baby*, *Alkohol*, *Fleisch*, *Fisch*, *Süßigkeiten*) aus.

![Ersteinrichtung Schritt 2 — Standort & Märkte](screenshots/setup-wizard-step2-location.png)

### Schritt 3 — Ernährung, Geschmack & Lernmodus (`Ernährung & Stil`)
- **Ernährungsform, Unverträglichkeiten & Schärfegrad**: Lege Grundkost (z. B. *Alles*, *Vegetarisch*, *Vegan*, *Pescetarisch*, *High-Protein*), Unverträglichkeits-Tags (*Laktosefrei*, *Glutenfrei*, *Schweinefleischfrei / Halal*, *Nussfrei* u. v. m.) sowie dein Kochlevel fest.
- **Kochrhythmus, Personenanzahl & Zeitlimits**: Definiere Standard-Portionen (`1–8 P.`), maximale Kochzeit unter der Woche (`maxPrepMinutes`) und am Wochenende (`weekendMaxPrepMinutes`).
- **Vorlieben, Abneigungen & Basisvorrat**: Wähle Lieblingsküchen, Kochstile, Abneigungen / No-Gos sowie ob **Salz, Pfeffer, Öl & Basisgewürze** als vorhanden vorausgesetzt werden (`Basisvorrat voraussetzen`).
- **Mitlernende Vorlieben**: Optional lernt SparKüche lokal aus gekochten und getauschten Gerichten mit und schlägt Verbesserungen immer erst als **1-Klick-Vorschlagskarte** vor (nie heimlich).

![Ersteinrichtung Schritt 3 — Ernährung & Stil](screenshots/setup-wizard-step3-taste.png)

### Schritt 4 — Küchengeräte & Lagerkapazität (`Geräte & Vorrat`)
- **Küchengeräte**: Hake vorhandene Geräte ab (**Backofen**, **Heißluftfritteuse (Airfryer)**, **Reiskocher**, **Wok**, **Standmixer / Pürierstab**, **Küchenwaage** u. a.). Der Wochenplan filtert Rezepte strikt danach, sodass kein Rezept mit fehlendem Ofen oder fehlender Fritteuse vorgeschlagen wird.
  > **Tipp ohne Küchenwaage:** Ist **Küchenwaage** deaktiviert, rechnet SparKüche Rezeptmengen automatisch in praktische **EL-, TL-, Tassen- und Stück-Angaben** um!
- **Lagergrößen**: Wähle **Klein**, **Mittel** oder **Groß** für **Vorratsschrank**, **Kühlschrank** und **Gefrierfach**.
- **Angebots-Vorratstrategie**: Lege fest, wie stark Trockenvorrat bei guten Rabatten aufgestockt wird (*Stark auf Trockenvorrat*, *Ausgewogen*, *Zurückhaltend* oder *Aus*).

![Ersteinrichtung Schritt 4 — Geräte & Lager](screenshots/setup-wizard-step4-storage.png)

### Schritt 5 — Monatsbudget & Datenschutz (`Budget & Privatsphäre`)
- **Monatsbudgets (€/Monat)**: Eigene Limits für *Kochen & Grundnahrungsmittel*, *Snacks, Süßes & Getränke*, *Auswärts / Bäcker / Sonstiges* und *Haushalt, Drogerie & Non-Food* plus **Monatliches Sparziel (€)**.
- **Standard-Bereich (`Haushalt` / `Privat`)**: Bestimmt, welchem Bereich neue Einträge standardmäßig zugeordnet werden.
- **Diskret-Modus & Foto-Datenschutz**: Maskiere Beträge auf der Übersicht (`••• €`), blockiere auf Wunsch externe OpenFoodFacts-Abfragen und aktiviere tägliche Ablauf- und Auftau-Hinweise.

![Ersteinrichtung Schritt 5 — Budget & Datenschutz](screenshots/setup-wizard-step5-budget.png)

---

## 2. Farbthemen, Dichte & Bild-Datenschutz (`Farbthema`)

Unter **Einstellungen → Oberfläche & Ansicht** stehen jederzeit **4 abgestimmte Themen** zur Wahl:

| Farbthema | Stil & Einsatzbereich | Vorschau |
| :--- | :--- | :--- |
| **Dark Bordeaux** | Standard-Modus in warmem Bordeaux-Plum — augenschonend am Abend | ![Dark Bordeaux](screenshots/theme-bordeaux.png) |
| **Nachtblau** | Kühles Dunkelblau mit klaren Kontrasten | ![Nachtblau](screenshots/theme-midnight.png) |
| **Tannengrün** | Ruhiges Waldgrün mit Salbei-Akzenten | ![Tannengrün](screenshots/theme-forest.png) |
| **Tageslicht (Hell)** | Helles Pergament-Design für sehr helle Küchen & Tageslicht | ![Tageslicht](screenshots/theme-light.png) |

---

## 3. Kopfzeile, Geräte-Kopplung & Live-Sync (`Geräte`)

In der oberen Leiste hast du immer Schnellzugriff auf:
- **9 Desktop-Tabs** (`Übersicht` bis `Einstellungen`)
- **Ansichtswechsel (`PC-Ansicht` / `Handy-Modus`)**: Wechselt ohne Datenverlust direkt in die kompakte Smartphone-Oberfläche (oder zurück).
- **Diskret**: Blendet Euro-Beträge sofort aus oder wieder ein.
- **Geräte (`Verknüpfte Geräte & Live-Sync`)**:
  - Kopple Smartphone und PC per **6-stelligem Kopplungscode** oder **QR-Code** (`?pair=...`), auf Wunsch auch über den Haushalts-Cloud-Abgleich.
  - Sende über **Tab übergeben (Handoff)** jedes geöffnete Rezept, die Einkaufsliste oder den Wochenplan direkt mit 1 Klick ans Handy.

![Verknüpfte Geräte & QR-Kopplung](screenshots/feature-linked-devices.png)

---

## 4. Alle 9 Desktop-Tabs im Detail

### 4.1 Übersicht (`Home`)

Deine tägliche Küchen-Leitstelle auf einen Blick:
- **4 Kennzahlen-Karten (KPIs)**:
  1. **Jetzt verbrauchen**: Kritische Artikel mit kurzem MHD oder geöffneten Packungen.
  2. **Offene Inbox**: Ungeprüfte Handy-Fotos, Kassenzettel oder Prospekte.
  3. **Einkaufsliste**: Offene Positionen inklusive geschätzter Korb-Summe.
  4. **Restbudget Kochen**: Verbleibendes Monatsbudget inkl. erlaubter Wochen-/Tagesrate (`€/Woche`).
- **Dringender Vorrat & Schnellaktionen**: Direkt aus der Übersicht per **−** eine Einheit verbrauchen oder per **🛒** auf die Einkaufsliste setzen.
- **Aktive Top-Angebote & Schnelle Reste-Retter**: Zeigt passende Schnäppchen und sofort kochbare Ideen gegen Lebensmittelverschwendung.

![Desktop — Übersicht](screenshots/desktop-home.png)

---

### 4.2 Vorrat (`Inventory`)

Vollständige Bestandsführung nach **FIFO-Prinzip** (älteste / geöffnete Packungen immer zuerst):
- **3 Unter-Tabs**:
  - **Aktiver Vorrat**: Listen-, Mini-Foto-, Kompakt- oder Tabellenansicht, Filter nach Kategorie, Status (*Kritisch*, *Diese Woche*, *Geöffnet*), Lagerort (`8 Orte`), freien Tags sowie `Haushalt` / `Privat`.
  - **Foto-Prüfung & Katalog**: Abgleich und Zuweisung von Produktfotos gegen den lokalen **Produktkatalog (`Katalog`)**, die **78 Studio-Fotos** oder eigene Uploads.
  - **Grundvorrat & Aufräumen**: Überwacht deine Mindestbestände für Basis- und Haushaltsartikel (z. B. *Milch*, *Olivenöl*, *Spaghetti*, *Klopapier*, *Spülmittel*) inklusive Strategie (*Nur bei echtem Angebot* vs. *Immer nachkaufen*) und 1-Klick-Übernahme auf die Einkaufsliste.
- **Schnell-Erfassung mit automatischem Verpackungs-MHD**:
  - Beim Anlegen neuer Artikel schlägt SparKüche basierend auf **Verpackungsart** (`Dose`, `Glas`, `Tube`, `Flasche`, `Karton`, `Becher`, `Beutel`, `Stück/Block`, `Frisch`, `Tiefkühl`), Kategorie und **Lagerort** automatisch passende **Haltbarkeits-Tage (`Tage`)** und **Offen-haltbar-Tage** vor (z. B. *Dose im Vorratsschrank: 540 Tage / nach Öffnen 4 Tage*, *Tube: 180 / 28 Tage*, *Tiefkühl: 120 Tage*).
  - **Multipacks** (z. B. `3×200 g`, `6×1,25 l`) werden beim Anlegen oder Öffnen automatisch in einzelne Untereinheiten zerlegt.
  - **Stückzahl-Packungen** (`10 Stk.`, `8 Scheiben`, `65 Tabs`) bieten direkt beim Öffnen einen schnellen Stück-Abzug (`QuickOpenDeductBar`).
  - **Würzmittel, Saucen, Öle & Gewürze** nutzen eine eigene Feindosierung (`−1 TL`, `−1 EL`, `−2 g`, `−5 %`, `1–100 %`-Regler) statt grober Viertel-Sprünge.
- **Detail-Bestandseditor (`Bearbeiten`)**: Verwalte ungeöffnete vs. einzeln verfolgte geöffnete Packungen, ziehe exakte Mengen (`-50 g`, `-100 g`, `-250 g`, `−1 TL`) ab, erfasse gekochte Reste nach Portionen und passe Verpackung, Lagerort oder MHD-Datum an.

![Desktop — Vorrat](screenshots/desktop-vorrat.png)

*Der inline **Bestands-Editor** trennt verschlossene Reserven von angebrochenen Packungen inkl. eigenem Ablaufdatum nach dem Öffnen:*

![Feature — Vorrat Stock-Editor](screenshots/feature-vorrat-stock-editor.png)

---

### 4.3 Inbox (`Scan-Eingang`)

Sammelstelle für alle mobil fotografierten oder am PC hochgeladenen Belege und Produktfotos vor der Verbuchung:
- **Kassenbons & Kontrast-Bon**: Automatische Texterkennung inkl. Kontrastverstärkung für blasse blaue Thermobons (**Kontrast-Bon (Blau)**) und digitaler **eBon-Textimport** (`0 % KI`).
- **Prüfung vor Übernahme**: Korrigiere einzelne Zeilen (Name, Menge, Kategorie, Markt, Preis, MHD-Vorschlag), markiere Non-Food/Pfand sauber aus und buche per 1 Klick gleichzeitig in **Vorrat** und **Budget** (oder in **Angebote** bei Prospektscans).

![Desktop — Inbox](screenshots/desktop-inbox.png)

---

### 4.4 Kochen (`Reste-Retter & Koch-Modus`)

Verwandelt knappe und angebrochene Vorräte gezielt in konkrete Gerichte:
- **3 Unter-Tabs**:
  - **Reste-Retter**: Sortierbare Rezeptvorschläge nach *Vorrat-Treffer*, *Kosten*, *Kochzeit*, *Portionen* oder *Schärfe*.
  - **Aktiver Koch-Modus**: Schritt-für-Schritt-Anleitung zum Abhaken, eingebaute **Portions-Skalierung (1–8 Portionen)**, Umrechnung auf **EL / Tassen / Stück** ohne Küchenwaage, **Nachkaufen**-Buttons bei fehlenden Einzelzutaten und Rückfragen an den Koch (**Frag den Koch**).
  - **Kochhistorie**: Protokoll aller gekochten Gerichte inkl. automatisch abgezogener Zutaten und geretteter Euro-Beträge.
- **Sammel-Verbrauch bei Mehrpersonen-Portionen & Batch-Reste**:
  - Vor dem Abhaken zeigt dir eine **Sammel-Verbrauch-Vorschau**, exakt wie viel bei der eingestellten Personenzahl (z. B. `4 Portionen`) von deinen Vorräten abgezogen wird — Gewichte (`g`, `kg`, `ml`, `l`), Stückzahlen (`Scheiben`, `Stk.`, `Eier`), Reste (`Portionen`) und Gewürze/Öle werden proportional über alle geöffneten und geschlossenen Packungen abgebucht.
  - Übrige Portionen lassen sich beim Abhaken direkt als **Batch-Rest** im *Kühlschrank (3 Tage)* oder *Gefrierfach (60 Tage)* für Vorrat und Kalender sichern.

![Desktop — Kochen](screenshots/desktop-kochen.png)

---

### 4.5 Angebote (`Angebote & Grundpreise`)

Regionaler Preis- und Prospektvergleich für alle 14 deutschen Ketten und eigene Märkte:
- **Abruf & Leer-Status-Tags**: Mit **Alle abrufen** aktualisierst du Prospekte für deine PLZ. Märkte ohne Treffer zeigen direkt am Chip die genaue Ursache (z. B. `Bot-Schutz`, `PDF/JS`, `Kein Feed`, `Fehler`).
- **Normalisierte Grundpreise (`€/kg`, `€/l`, `€/WL`, `€/Stk.`)**: Vergleicht unterschiedliche Packungsgrößen objektiv und hebt echte Bestpreise mit **Bester Grundpreis** hervor.
- **Themen- & Qualitätsfilter**: Filtere nach **Kochen & Frische**, **Snacks & Getränke**, **Non-Food & Haushalt**, *„Passend zu Liste / knappem Vorrat“*, Preislimit (€), Mindest-Rabatt (%) oder eigenen Stichwort-Sperren.
- **Eigene Märkte & manuelle Angebote**: Ergänze unter **Märkte & Abruf** lokale Lieblingsläden samt Prospekt-URL oder trage Handzettel-Schnäppchen direkt über **Eigenes Angebot ergänzen** ein.

![Desktop — Angebote](screenshots/desktop-angebote.png)

---

### 4.6 Wochenplan (`Planer, Einkaufsliste & Korbvergleich`)

Intelligente Wochenplanung streng innerhalb all deiner Vorgaben:
- **3 Unter-Tabs**: **Wochenplan**, **Einkaufsliste** und **Korb- & Sparvergleich**.
- **Assistent mit 6 Planungs-Szenarien (`Planungs-Assistent`)**:
  - *Ausgewogen & Vorrat*, *Kühlschrank leer (Resteverwertung maximal)*, *Striktes Budget*, *Batch & Fokus (Vorkochen)*, *High-Protein* oder *Gäste & Wochenende*.
  - Durchsucht strikt nur Rezepte passend zu **Ernährungsform**, **Unverträglichkeiten (`dietaryTags`)**, **vorhandenen Küchengeräten**, **Wochen-Limits (`max_per_week`)**, **Zeitbudget** (Werktag vs. Wochenende), **Budget-Obergrenze** und deinen **Anlass-Regeln** (z. B. *Parmesan → Nudelgerichte*).
- **Live-Vorratsabgleich ohne Altlasten**:
  - Sobald sich dein **Vorrat** ändert (Einkauf gebucht, Artikel gelöscht, Zutat verbraucht oder Bon gescannt), aktualisiert der Wochenplan **sofort live** alle *Vorrat*- und *Einkaufen*-Badges sowie die erwarteten Zusatzkosten — inklusive Hinweis-Banner, falls kritische Reste neu aufgetaucht sind.
  - **Mehrtags-Abbuchung**: Plant Tag 1 bereits deine letzten `150 g Gourmetschinken` oder `2 Avocados` ein, weiß Tag 2 automatisch, dass diese Menge verbraucht ist.
- **Direktes Abhaken & Sammel-Verbrauch pro Mahlzeit**:
  - Über **Gekocht (N P.)** direkt am Gericht (z. B. Abendessen für `2 P.` oder `4 P.`) rechnet SparKüche alle Vorratszutaten für die gewählte Personenzahl gesammelt ab.
- **Einzel-Tag tauschen (`Tauschen`) & Wochenplan-Chat**: Tausche jeden beliebigen Tag präferenztreu neu oder verfeinere Tage im **Wochenplan-Berater**.
- **Einkaufsliste & Korbvergleich**: Gruppiere nach *Markt*, *Kategorie* oder *Liste*, trenne *Haushalt* / *Privat*, prüfe Markt-Zwischensummen und übernehme mit **Alle Spar-Wechsel übernehmen** sofort alle günstigeren Angebots-Alternativen.

![Desktop — Wochenplan](screenshots/desktop-wochenplan.png)

*Im **Korb- & Sparvergleich** siehst du alle fehlenden Zutaten nach Markt gebündelt inklusive Ersparnis gegenüber Einzelkauf:*

![Feature — Wochenplan Einkaufsliste & Korbvergleich](screenshots/feature-wochenplan-korbvergleich.png)

---

### 4.7 Kalender (`Batch-Kochen, Gefrierfach & iCal`)

Verknüpft deinen Alltag direkt mit Küche und Gefrierfach:
- **2- oder 4-Wochen-Ansicht**: Definiere für jeden Tag den Tagesmodus (*Normal kochen*, *Batch-Tag*, *Schnell / Aufwärmen*, *Reste aufbrauchen*, *Einkaufstag*, *Auswärts / Kein Kochen*) sowie die Personenanzahl.
- **Auswärts-Sperren**: Markierte *Auswärts*-Tage blockieren im Wochenplan automatisch den Vorratsverbrauch.
- **Batch-Dosen & Gefrierfach**: Überwache belegte Meal-Prep-Dosen (`0/8 Dosen belegt`), verknüpfe Vorgekochtes mit künftigen Tagen und nutze automatische Auftau-Hinweise.
- **Kalender-Export (`Auf Gerät übernehmen`)**: Lade `.ics`-Dateien mit Filter (*Alle*, *Nur Kochen & Batch*, *Nur Einkauf & Auftauen*) herunter, teile direkt ans Smartphone oder kopiere die Abo-URL für Apple Kalender, Google Kalender oder Outlook.

![Desktop — Kalender](screenshots/desktop-kalender.png)

---

### 4.8 Budget (`Monats-Pacing, Quartale & Spar-Bilanz`)

Strikt monatsisolierte Kostenkontrolle und echte Ersparnis-Messung:
- **4 Unter-Tabs**: **Monat & Pacing**, **Monats- & Quartalsbilanz**, **Statistiken & Vorratswert** und **Ausgaben & Bons**.
- **Pacing-Karten**: Fortschrittsbalken pro Kategorie zeigen Ist-Ausgaben, Restbudget, verbleibende Monatstage und erlaubte Ausgaben pro Woche.
- **Spar-Bilanz (`Savings Ledger`)**: Summiert automatische Ersparnisse aus *Angebots-Rabatten*, *Korb-Wechseln*, *geretteten Lebensmitteln* und *Selbst-Gekocht vs. Auswärts*.
- **Quartalsberichte (Q1–Q4) & Vorratswert**: Zeigt `Q-over-Q`-Vergleiche, deinen geschätzten Vorratswert, gefährdeten MHD-Wert, `Waste-Rescue-Score (0–100)` sowie **CSV-** und **Markdown-Quartalsexport**.

![Desktop — Budget](screenshots/desktop-budget.png)

---

### 4.9 Einstellungen (`Küche & Vorlieben, Märkte, Sync & Backups`)

Alle Haushaltsparameter sauber in Themen-Reitern geordnet:
- **Oberfläche & Ansicht**: Farbthema, Informationsdichte, Bildmodus, Handy-Startansicht, Taste-Learning und Button **Ersteinrichtung starten**.
- **Küche & Vorlieben (erweitert)**:
  - Ernährung, Unverträglichkeiten (`dietaryTags`), Kochzeiten (Werktag/Wochenende), Standard-Portionen, Basisvorrat-Schalter, striktes Budget-Limit.
  - **Kochstile, Lieblingsküchen & Lebensmittelgruppen** (inkl. Brotzeit, Ofengerichte, Meal-Prep, High-Protein-Küche).
  - **Lieblings-Milch & Käse-Favoriten**: Markiere z. B. *Hafermilch Barista*, *Frische Vollmilch*, *Parmesan / Grana Padano*, *Feta*, *Mozzarella*.
  - **Anlass- & Kombinations-Regeln**: Lege konkrete Paarungen per Preset oder frei fest — z. B. **Parmesan → Nudelgerichte**, **Feta → Auflauf & Salate** oder **Hafermilch Barista → Kaffee & Porridge** (einzeln aktivierbar oder löschbar).
  - **Ernährungsfokus, Abwasch-Toleranz, Morgenroutine & maximale Wochen-Wiederholungen**.
- **Geräte & Lager**, **Standort & Märkte** (inkl. Favoriten-Markt & Distanzbestätigung), **Grundvorrat & Regeln**, **Mitteilungen & Sync** (Ablauf-Push + `WireGuard`/`Tailscale`-Anleitung) sowie **Datenschutz & Verlauf** (Server-First **Minimaler Gerätespeicher**, **Geräte-Cache leeren**, **DSGVO Server-Export mit SHA-256**, JSON-Vollbackup, CSV-Export, Historie-Reset mit Erhalt des Vorrats sowie unwiderrufliche **Kontolöschung**).
- **Konto & Sicherheit / System** (im Server-Modus): Passwort ändern, **2FA per Authenticator-App (TOTP + 6 Einmal-Wiederherstellungscodes)**, Einsicht in eigenes Medien-Speicherlimit & heutige KI-Kontingente sowie für Admins: **Invite-Only-Einladungslinks (`/?invite=...`)**, **Einmal-Passwort-Reset-Links (`/?reset=...`)**, Haushaltskonten-Verwaltung, Live-Ollama-/Queue-Diagnose und **Sicherheits-Audit-Logs**.

![Desktop — Einstellungen](screenshots/desktop-einstellungen.png)

---

## 5. Tipps für den optimalen Wochen-Workflow

1. **Montags nach Angeboten planen**: Klicke unter **Angebote** auf **Alle abrufen**, prüfe die **Besten Grundpreise** und starte im **Wochenplan** den **Planungs-Assistenten** mit passendem Szenario (*Ausgewogen*, *Kühlschrank leer* oder *Striktes Budget*).
2. **Einkaufen unterwegs & sofort abhaken**: Übergib die **Einkaufsliste** per **Geräte → Tab übergeben** ans Smartphone, hake Artikel im Supermarkt per Wisch ab und übernimm sie mit 1 Tipp in **Vorrat** und **Budget**.
3. **Kochen ohne Resteverlust**: Starte abends unter **Kochen** (oder direkt am Tag im **Wochenplan**) das Gericht mit passender Personenzahl — SparKüche rechnet Gewichte, Stückzahlen und Gewürze gesammelt aus dem Vorrat ab und aktualisiert den Wochenplan für den nächsten Tag sofort live.
