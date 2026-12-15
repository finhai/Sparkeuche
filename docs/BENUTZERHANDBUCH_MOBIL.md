# SparKüche — Ausführliches Benutzerhandbuch für Mobil (`Handy-Modus`)

Der **Handy-Modus (`MobileView`)** von SparKüche ist speziell für die **einhändige Bedienung im Supermarkt, vor dem Kühlschrank und am Herd** optimiert — mit großen Touch-Zielen (`≥ 44 px`), Wischgesten (`Swipe`), Kamera- & Barcode-Scanner, Bildschirm-Wachhaltefunktion (`Wake-Lock`), Offline-Warteschlange und **100 % Funktionsparität** über den Hub **Mehr**.

> **Tipp:** Im Kopf der App kannst du jederzeit nahtlos zwischen **Handy-Modus** und **PC-Ansicht** wechseln. Auf Touch-Smartphones startet automatisch der Handy-Modus; als installierte **PWA** („Zum Home-Bildschirm hinzufügen“) stehen dir außerdem App-Schnellaktionen direkt auf dem Startbildschirm zur Verfügung. Die Desktop-Anleitung findest du im [Desktop-Benutzerhandbuch (`BENUTZERHANDBUCH_DESKTOP.md`)](./BENUTZERHANDBUCH_DESKTOP.md).

---

## Inhaltsverzeichnis

1. [Installation als App (PWA) & Offline-Modus](#1-installation-als-app-pwa--offline-modus)
2. [Navigation im Handy-Modus (5 untere Tabs)](#2-navigation-im-handy-modus-5-untere-tabs)
3. [Alle 5 Haupt-Tabs & der Vollfunktions-Hub](#3-alle-5-haupt-tabs--der-vollfunktions-hub)
   - [3.1 Kamera (`Kassenbon, Barcode & Geräte-Scan`)](#31-kamera-kassenbon-barcode--geräte-scan)
   - [3.2 Vorrat (`Schnell-Check, Fotos, Verpackungen & MHD-Vorschlag`)](#32-vorrat-schnell-check-fotos-verpackungen--mhd-vorschlag)
   - [3.3 Einkauf (`Wisch-Liste, Angebote, Korb & Wochenplan`)](#33-einkauf-wisch-liste-angebote-korb--wochenplan)
   - [3.4 Kochen (`Koch-Modus, Timer, Wake-Lock & Sammel-Verbrauch`)](#34-kochen-koch-modus-timer--wake-lock--sammel-verbrauch)
   - [3.5 Mehr (`Vollfunktions-Hub für alle 9 Bereiche & Mobil-Einstellungen`)](#35-mehr-vollfunktions-hub-für-alle-9-bereiche--mobil-einstellungen)
4. [Geräte-Kopplung & PC-zu-Handy-Übergabe (`Geräte`)](#4-geräte-kopplung--pc-zu-handy-übergabe-geräte)
5. [Schnelle Gesten- & Kurzübersicht](#5-schnelle-gesten---kurzübersicht)

---

## 1. Installation als App (PWA) & Offline-Modus

- **App installieren**: Tippe auf die Schaltfläche **App installieren** (oder im Browser auf *Zum Home-Bildschirm / Installieren*). Danach startet SparKüche im Vollbild wie eine native App inklusive Schnell-Shortcuts für *Einkaufsliste*, *Bon scannen*, *Koch-Modus* und *Kalender*.
- **Im Supermarkt ohne Empfang weiterarbeiten**: Der lokale **Letzter-Stand-Cache** lädt deine letzte Einkaufsliste, Vorräte und Rezepte sofort ohne Netz. Änderungen an der Einkaufsliste oder am Vorrat landen sicher in der **Offline-Warteschlange** und synchronisieren sich automatisch, sobald wieder WLAN oder Mobilfunk verfügbar ist.

---

## 2. Navigation im Handy-Modus (5 untere Tabs)

Unten am Bildschirm erreichst du mit dem Daumen jederzeit die 5 Kernbereiche:

1. **Kamera** — Belege, EAN-Barcodes, Vorratsfotos, Prospekte & digitale eBons
2. **Vorrat** — Dringende Reste zuerst, Anbruch-/Stück-Abzug, Fotos & Katalog
3. **Einkauf** — Wisch-Einkaufsliste, regionale Angebote & Wochenplan
4. **Kochen** — Schritt-für-Schritt-Kochmodus, Timer, Reste-Retter & Sammel-Verbrauch
5. **Mehr** — Alle 9 App-Bereiche in Vollfunktion, Budget, Kalender, Inbox & Einstellungen

---

## 3. Alle 5 Haupt-Tabs & der Vollfunktions-Hub

### 3.1 Kamera (`Kassenbon, Barcode & Geräte-Scan`)

Entwickelt für schnelle Erfassung direkt beim Einkaufen oder Einräumen:
- **Datenschutzfreundliche Kamera**: Die Live-Kamera startet niemals ungefragt beim Seitenaufruf — erst beim Tippen auf **Live-Vorschau starten** (alternativ kannst du direkt über den Auslöser oder die Galerie Fotos hochladen).
- **4 Scan-Modi**:
  - **Auto**: Erkennt automatisch, ob es sich um einen Kassenbon, Vorratsartikel oder Prospekt handelt.
  - **Kassenbon** inkl. Schalter **Kontrast-Bon (Blau)** für blasse blaue Thermopapier-Bons + **Mehr-Foto-Aufnahme** für lange Einkaufszettel.
  - **Vorrat**: Produktfoto oder Mindesthaltbarkeits-Stapel erfassen.
  - **Prospekt**: Papier-Handzettel abfotografieren und in **Angebote** übernehmen.
- **Digitaler eBon (`Text einfügen`)**: Füge kopierten Text aus REWE-, Lidl-, Penny- oder Edeka-App-Belegen ein — SparKüche zerlegt Artikel, Mengen, Preise und Steuern zu **100 % lokal ohne KI**.
- **Barcode-Scanner (`Barcode`)**: Scannt EAN-Codes live per Rückkamera (oder manuelle Eingabe), gleicht gegen **OpenFoodFacts DE** ab und bietet bei bekannten Artikeln direkte Schnellbuttons (**Verbrauchen -1**, **Anbruch**, **+1 Einlagern**).
- **Geräte-Erkennung (`Gerät`)**: Identifiziert Küchengeräte (z. B. Airfryer, Reiskocher) per Foto und trägt sie für den Wochenplan ein.

![Mobil — Kamera Tab](screenshots/mobile-camera.png)

---

### 3.2 Vorrat (`Schnell-Check, Fotos, Verpackungen & MHD-Vorschlag`)

Behalte Kühlschrank, Gefrierfach und Vorratsschrank in Sekunden im Griff:
- **Dringlichkeit & Filter**: Filter nach **Alle**, **Bald fällig**, **Angebrochen**, Kategorie, **8 Lagerorten**, `Haushalt` / `Privat` oder direkter Suche.
- **Direkte Mengen- & Anbruch-Aktionen**:
  - Tippe auf **−** / **+**, **Öffnen** (markiert eine geschlossene Packung als angebrochen inkl. verkürzter Haltbarkeit nach dem Öffnen) oder **Nachkaufen** für die Einkaufsliste.
  - Bei **Stückzahl-Packungen** (*10 Stk.*, *8 Scheiben*, *65 Tabs*) erscheint direkt beim Öffnen ein Stück-Abzug; **Multipacks** (*3×200 g*) lösen sich sauber in Einzelpackungen auf; **Würzmittel & Öle** zeigen feine TL-/EL-/Prozent-Schritte.
- **Hinzufügen mit automatischem Verpackungs-MHD (`+ Artikel`)**:
  - Sobald du Produktname, **Kategorie**, **Verpackung** (*Dose*, *Glas*, *Tube*, *Flasche*, *Karton*, *Becher*, *Beutel*, *Stück/Block*, *Frisch*, *Tiefkühl*) oder **Lagerort** auswählst, berechnet SparKüche automatisch die passende **Haltbarkeit in Tagen (`Haltbar (T.)`)** und die **Offen-Haltbarkeit**.
- **Fotos & Produktkatalog mobil**:
  - **Bilder neu laden** ergänzt fehlende Fotos per 1 Tipp; auf jedem Artikel kannst du per **Foto** Kandidaten suchen oder direkt abfotografieren.
  - Über **Katalog** verwaltest du eigene Produkt-Einträge & Barcodes direkt am Handy; **Auswahl** schaltet Mehrfach-Löschen/-Verschieben frei; **Vollansicht** öffnet die komplette Desktop-Tabelle mobil.

![Mobil — Vorrat Tab](screenshots/mobile-inventory.png)

---

### 3.3 Einkauf (`Wisch-Liste, Angebote, Korb & Wochenplan`)

Der Tab **Einkauf** bündelt Einkaufen, Sparen und Wochenplanung in **3 Unter-Tabs**: **Liste**, **Angebote** und **Planer**.

#### Unter-Tab `Liste`
- **Einhändiges Abhaken per Wischgeste**: Tippe einen Artikel an oder **wische nach rechts (`→`)**, um ihn im Laden abzuhaken.
- **Nach Markt sortiert & Korb-Summe**: Artikel erscheinen nach Supermarkt gruppiert; Inline-Hinweise zeigen dir direkt günstigere **Angebots-Alternativen** zum 1-Tipp-Tausch.
- **Produktfoto → Einkaufsliste & Schnell-Scan**: Über **Produktfoto** (oder das Kamera-/Barcode-Symbol neben **Schnell ergänzen …**) fotografierst du leere Packungen wie die letzte *Küchenrolle* oder eine Packung *Spülmaschinentabs* — das Produkt wird automatisch erkannt und mit passendem Markt und Kategorie direkt auf deine Einkaufsliste gesetzt.
- **Mit Partner teilen (z. B. zweites Handy)**: Über **Mit Partner teilen** oben rechts in der Liste verbindest du ein zweites Handy per QR-Code oder 6-stelligem Kopplungscode, sodass Einkaufsliste und Abgehakt-Status in Echtzeit synchron bleiben.
- **Abschluss**: Mit **Abhaken → Vorrat & Budget** landen alle erledigten Artikel am Ende des Einkaufs gleichzeitig im Vorrat und als Monatsausgabe im Budget.

![Mobil — Einkauf Liste](screenshots/mobile-shopping.png)

#### Unter-Tab `Angebote`
- **Aktuelle Prospekte & Grundpreise**: Sortiere nach *Preis*, *Grundpreis (€/kg, €/l)*, *Rabatt %* oder *Markt* und filtere nach *Passend zu Liste / Vorrat*, Preisobergrenze oder Mindest-Rabatt.
- **Volle Mobil-Verwaltung**: **Abrufen** lädt frische Prospekte, **Bilder neu laden** ergänzt Produktbilder, **+ Angebot** erfasst eigene Schnäppchen inkl. Grundpreis-Rechner und **+ Markt** legt lokale Läden an. Mit **Auf Liste** wandert jedes Angebot sofort auf deine Einkaufsliste.

![Mobil — Einkauf Angebote](screenshots/mobile-shopping-offers.png)

#### Unter-Tab `Planer`
- **1–4-Wochenplan (bis 28 Tage) & eigene Gerichte**: Du kannst nicht nur automatisch planen, sondern direkt eigene Gerichte eintragen und über den **Zutaten-Unterslot (`+ Zutat (Unterslot)`)** gezielt benötigte Zutaten hinterlegen — auch ohne Kochrezept.
- **Meine Gerichte (Wunschliste & Auto-Plan)**: Lege unter **Meine Gerichte** deine Lieblings- und Schnellgerichte (z. B. *Spinatlasagne*, *Tiefkühlpizza*) samt Zutaten ab und fülle per 1-Tipp automatisch einen **1-, 2-, 3- oder 4-Wochenplan** (Arbeitstage bevorzugen dabei schnelle/TK-Gerichte).
- **Gedrückt halten zum Tauschen (`Long-Press`) & `▼ +1 Tag`**: Halte einen geplanten Eintrag kurz gedrückt (oder tippe auf **Tauschen**) und tippe dann auf ein anderes Gericht, um beide Tage sofort zu tauschen (z. B. *Spinatlasagne* heute gegen *Tiefkühlpizza* morgen); über **▼ +1 Tag** schiebst du ein Gericht direkt auf den nächsten Tag.
- **Wirklich gegessen / Entfallen / Anderes gegessen & Liste abgleichen**: Hake jedes Gericht als **Gegessen**, **Entfallen** oder **Anderes gegessen** (mit eigenem Text, z. B. *Auswärts*) ab. Über **Liste abgleichen** übernimmt SparKüche nur den tatsächlichen offenen Bedarf in die Einkaufsliste.
- **Live-Abgleich & Korbvergleich**: Alle Änderungen aus deinem mobilen **Vorrat** aktualisieren geplante Tage sofort live; über **Plan-Assistent** wählst du eines der **6 Planungs-Szenarien** und über **Warenkorb-Vergleich** die günstigsten Märkte.

---

### 3.4 Kochen (`Koch-Modus, Timer, Wake-Lock & Sammel-Verbrauch`)

Dein verlässlicher Helfer direkt neben Herd und Schneidebrett:
- **Reste-Retter & Koch-Modus**: Generiere passende Rezepte für dringende Vorräte (**Ideen generieren**), prüfe fehlende Zutaten (**Prüfen**), skaliere **Portionen (1–8)** per **− / +** und frage bei Bedarf über **Frag den Koch** nach Alternativen.
- **Bildschirm bleibt wach (`Bildschirm wach` / Wake-Lock)**: Aktiviere den Wake-Lock-Schalter im aktiven Kochmodus, damit sich dein Smartphone während des Kochens nicht abschaltet.
- **Integrierter Küchentimer & abhakbare Schritte**: Hake Zutaten und Zubereitungsschritte per Tipp ab und starte den Countdown-Timer direkt im Rezept.
- **Sammel-Verbrauch beim Abhaken (`Als gekocht abhaken`)**:
  - Die eingestellte Personen-/Portionen-Anzahl rechnet alle verwendeten Zutaten (Gramm, Milliliter, Stückzahlen, Würzmittel-Schritte und Reste) gesammelt und FIFO-genau aus deinem Vorrat ab.
  - Übrige Portionen speicherst du vor dem Abhaken direkt als **Batch-Rest** (*Kühlschrank 3 T.* oder *Gefrierfach 60 T.*).

![Mobil — Kochen Tab](screenshots/mobile-cook.png)

---

### 3.5 Mehr (`Vollfunktions-Hub für alle 9 Bereiche & Mobil-Einstellungen`)

Über **Mehr** verzichtest du mobil auf keine einzige Desktop-Funktion:
- **Schnelle Mobil-Werkzeuge & Vollansichten**: Springe mit 1 Tipp zu **Übersicht & Status**, **Vorrat komplett**, **Scan-Inbox**, **Kochen & Rezepte**, **Angebote & Märkte**, **Wochenplan & Korb**, **Kalender & Sync**, **Budget & Quartale** oder **Alle Einstellungen** — jeder Bereich öffnet sich sauber angepasst mit eigenem Zurück-Kopf.
- **Schnell-Einstellungen direkt in `Mehr → Einstellungen`**:
  - **PLZ & Aldi Süd/Nord-Erkennung**, Standard-Portionen, Max.-Kochzeit, Abneigungen und **Einrichtung** (5-Schritte-Assistent).
  - **Farbthema** (`Dark Bordeaux`, `Nachtblau`, `Tannengrün`, `Tageslicht`), **Informationsdichte**, **Diskret-Modus** und **Start-Tab**.
  - **Bilder, Katalog & Datenschutz**: *Bilder in Listen*, *Externe Produktfotos erlauben*, *Alle Fotos neu laden* und direkter Zugriff auf den **Produktkatalog**.
  - **Märkte-Auswahl (aufklappbar)**, Küchengeräte, Ablauf-Mitteilungen & 1-Klick-JSON-Backup (sowie **Geräte-Cache leeren** im Server-First-Sparmodus). Die einzelnen Märkte klappen erst auf, wenn du auf **Märkte (N aktiv)** tippst — so bleibt die Seite ordentlich.
  - Konto-Sicherheit (**2FA / TOTP**, Passwort, Einladungen, Reset-Links, **DSGVO-Export & Kontolöschung**) steht dir jederzeit über **Mehr → Alle App-Bereiche → Alle Einstellungen** zur Verfügung.

![Mobil — Mehr Full-Parity Hub](screenshots/mobile-more.png)

*Unter **Mehr → Einstellungen** passt du Themen, PLZ, Datenschutz, Bildmodus, Geräte und Backups daumenfreundlich an:*

![Mobil — Schnelleinstellungen](screenshots/mobile-settings.png)

---

## 4. Geräte-Kopplung & PC-zu-Handy-Übergabe (`Geräte`)

1. Tippe oben rechts auf **Geräte** (oder unter **Mehr → Verknüpfte Geräte & Live-Sync**).
2. Scanne am Handy den **QR-Code** des Desktops oder gib den **6-stelligen Kopplungscode** ein.
3. Sobald beide Geräte verbunden sind, aktualisieren sich Vorrat, Einkaufsliste und Wochenplan in Echtzeit; per **Tab übergeben** schickst du ein Rezept vom PC direkt in den mobilen Kochmodus oder deine Einkaufsliste direkt auf das Smartphone.

---

## 5. Schnelle Gesten- & Kurzübersicht

| Aufgabe unterwegs | Schnellster Weg im Handy-Modus |
| :--- | :--- |
| Artikel im Supermarkt abhaken | **Einkauf → Liste → Rechts wischen (`→`)** oder Zeile antippen |
| Produktfoto (z. B. leere Küchenrolle / Tabs) auf Liste | **Einkauf → Liste → Produktfoto** (Kamera oder Galerie) |
| Einkaufsliste mit zweitem Handy / Partner synchronisieren | **Einkauf → Liste → Mit Partner teilen** (QR-Code oder Code) |
| Eigenes Gericht + Zutaten-Unterslot planen | **Einkauf → Planer → + Eigenes Gericht** oder **+ Zutat (Unterslot)** |
| Geplante Gerichte per langem Tippen tauschen | **Einkauf → Planer → Gericht gedrückt halten** (oder **▼ +1 Tag**) |
| Gegessen / Entfallen / Anderes gegessen abhaken | **Einkauf → Planer → Gegessen / Entfallen / Anderes gegessen → Liste abgleichen** |
| Erledigten Einkauf in Vorrat & Budget buchen | **Einkauf → Liste → Abhaken → Vorrat & Budget** |
| EAN-Barcode direkt auf Liste oder in Vorrat scannen | **Kamera → Barcode** (oder Barcode-Icon in **Einkauf → Liste**) |
| Blassen blauen Kassenbon fotografieren | **Kamera → Kassenbon → Kontrast-Bon (Blau)** aktivieren |
| Digitalen REWE-/Lidl-/Penny-eBon importieren | **Kamera → Text einfügen** (100 % lokal ohne KI) |
| Packung anbrechen & Stück/Menge exakt abziehen | **Vorrat → Öffnen** (bei Stückzahl/Würzmitteln direkt Feinschritt wählen) |
| Bildschirm beim Kochen wach halten | **Kochen → Aktiv → Bildschirm wach** |
| Märkte einmalig einstellen & wieder einklappen | **Mehr → Einstellungen → Märkte (N aktiv)** antippen |
| Alle 9 Desktop-Werkzeuge am Handy öffnen | **Mehr → Alle App-Bereiche (Vollfunktion)** |
