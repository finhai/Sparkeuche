# SparKüche — User & First-Setup Guide

**SparKüche** is a local-first kitchen, pantry, grocery deals, meal planning, and monthly budget manager designed for German supermarkets (**Aldi Süd / Aldi Nord**, **Lidl**, **Rewe**, **Edeka**, **Penny**, **Kaufland**, **dm**, **Go Asia**, and custom URLs). It runs smoothly on both **Desktop (`PC-Ansicht`)** and **Mobile (`Handy-Modus`)**, supports **4 built-in themes**, and includes an interactive **5-step Intro Setup Wizard (`Ersteinrichtung`)** so you can tailor every detail before SparKüche's adaptive taste memory learns your cooking habits over time.

> **Language note:** The SparKüche interface uses German labels. Throughout this guide, exact UI labels appear in **bold** (e.g., **Übersicht**, **Vorrat**, **Einstellungen**) so you can find every control immediately.

---

## Table of Contents

1. [First-Time Setup: The 5-Step Intro Wizard (`Ersteinrichtung`)](#1-first-time-setup-the-5-step-intro-wizard-ersteinrichtung)
2. [Themes & Appearance (`Farbthema`)](#2-themes--appearance-farbthema)
3. [Post-Setup Checklist & Device Sync (`Geräte`)](#3-post-setup-checklist--device-sync-geräte)
4. [Desktop View (`PC-Ansicht`): All 9 Tabs Explained](#4-desktop-view-pc-ansicht-all-9-tabs-explained)
   - [4.1 Übersicht (`Home`)](#41-übersicht-home)
   - [4.2 Vorrat (`Inventory`)](#42-vorrat-inventory)
   - [4.3 Inbox (`Scan-Eingang`)](#43-inbox-scan-eingang)
   - [4.4 Kochen (`Cooking & Reste-Retter`)](#44-kochen-cooking--reste-retter)
   - [4.5 Angebote (`Weekly Offers`)](#45-angebote-weekly-offers)
   - [4.6 Wochenplan (`Meal Planner & Shopping`)](#46-wochenplan-meal-planner--shopping)
   - [4.7 Kalender (`Batch Freezer & Charges`)](#47-kalender-batch-freezer--charges)
   - [4.8 Budget (`Monthly & Quarterly Analytics`)](#48-budget-monthly--quarterly-analytics)
   - [4.9 Einstellungen (`Settings`)](#49-einstellungen-settings)
5. [Mobile View (`Handy-Modus`): All 5 Bottom Tabs & Full-Parity Hub](#5-mobile-view-handy-modus-all-5-bottom-tabs--full-parity-hub)
   - [5.1 Kamera (`Scan, Barcode & Appliance Studio`)](#51-kamera-scan-barcode--appliance-studio)
   - [5.2 Vorrat (`Quick Expiry & Full Parity`)](#52-vorrat-quick-expiry--full-parity)
   - [5.3 Einkauf (`Swipe Shopping, Angebote & Planer`)](#53-einkauf-swipe-shopping-angebote--planer)
   - [5.4 Kochen (`Step-by-Step Cook Mode, Timer & Wake-Lock`)](#54-kochen-step-by-step-cook-mode-timer--wake-lock)
   - [5.5 Mehr (`Full-Parity Hub & Mobile Quick Settings`)](#55-mehr-full-parity-hub--mobile-quick-settings)
6. [Desktop vs. Mobile View: Complete Comparison](#6-desktop-vs-mobile-view-complete-comparison)

---

## 1. First-Time Setup: The 5-Step Intro Wizard (`Ersteinrichtung`)

When you launch SparKüche for the first time, the **Ersteinrichtung** wizard opens automatically (you can re-open it at any time via **Einstellungen → Oberfläche & Ansicht → Ersteinrichtung starten**, or on mobile under **Mehr → Einstellungen → Einrichtung**).

### Step 1 — Design & View (`Design & Ansicht`)
Choose how SparKüche looks and behaves on both desktop and phone:
- **Farbthema wählen**: Instant live preview of all 4 color themes (**Dark Bordeaux**, **Nachtblau**, **Tannengrün**, **Tageslicht (Hell)**).
- **Informationsdichte**: Pick **Minimal**, **Standard**, or **Alle Details** to control how many columns and badges show inside lists.
- **Produktbilder-Modus**: Choose between **Echte Fotos** (real item photos), **Fotos + Studio** (real + studio catalog images), or **Nur Symbole** (distraction-free monograms).
- **Handy-Startansicht**: Pick which tab opens first on your phone (**Einkaufsliste**, **Vorrat**, **Kochen**, or **Kamera & Scan**) — camera access never starts unexpectedly unless you tap it.

![Intro Setup Step 1 — Design & Theme](docs/screenshots/setup-wizard-step1-theme.png)

### Step 2 — Location & Supermarkets (`Standort & Märkte`)
Configure local flyer & price matching:
- **PLZ & Ort / Stadtteil**: Enter your German postal code (e.g., `85635`) and city. SparKüche automatically detects whether your region belongs to **Aldi Süd** or **Aldi Nord**.
- **Nachbarorte & Umkreis (km)**: Add nearby towns and search radius (`1–50 km`) to improve regional flyer discovery.
- **Bevorzugte Supermärkte**: Toggle the chains you shop at (**Penny**, **Aldi Süd/Nord**, **Rewe**, **Edeka**, **Lidl**, **Kaufland**, **dm**, **Go Asia**) and optionally set a **Standard-Markt** for quick-adds.
- **Angebots-Filter**: Enable or disable **Snacks & Getränke**, **Haushalt & Drogerie (Non-Food)**, and permanently mute irrelevant themes like pet food, baby products, alcohol, meat, fish, or sweets.

![Intro Setup Step 2 — Location & Supermarkets](docs/screenshots/setup-wizard-step2-location.png)

### Step 3 — Diet, Taste & Adaptive Learning (`Ernährung & Stil`)
Teach SparKüche your baseline preferences before day-to-day learning kicks in:
- **Ernährungsform, Schärfegrad & Kocherfahrung**: Set your dietary style, spice tolerance, and skill level.
- **Kochrhythmus, Portionen & Max. Minuten**: Configure default household servings, weekday prep limit, weekend prep limit, and whether you cook fresh daily or batch-cook.
- **Lieblingsküchen, Unverträglichkeiten & Vorrat**: Tap favorite cuisines, allergies/tags (e.g., lactose-free, high-protein), preferred pantry staples, and comma-separated **Abneigungen / No-Gos** (e.g., coriander, olives).
- **Mitlernende Vorlieben aktivieren**: When enabled, SparKüche quietly notices locally which cuisines, prep times, or swaps you favor and surfaces gentle one-click confirmation cards instead of changing settings behind your back.

![Intro Setup Step 3 — Diet & Taste](docs/screenshots/setup-wizard-step3-taste.png)

### Step 4 — Kitchen Equipment & Storage (`Geräte & Vorrat`)
Match recipes and bulk-buy advice to your physical kitchen:
- **Verfügbare Küchengeräte**: Check off appliances (**Backofen**, **Heißluftfritteuse (Airfryer)**, **Reiskocher**, **Wok**, **Küchenwaage**, etc.). Note: unchecking **Küchenwaage** switches recipe measurements to intuitive spoon/cup/piece amounts (**EL, Tassen & Stück**)!
- **Lagerkapazität**: Set **Vorratsschrank** (dry pantry), **Kühlschrank** (fridge), and **Gefrierfach** (freezer) sizes (`Klein` / `Mittel` / `Groß`).
- **Angebots-Vorratstrategie**: Decide whether weekly planning aggressively stocks up on discounted dry staples (**Stark auf Trockenvorrat**), stays **Ausgewogen**, buys **Zurückhaltend**, or turns stock-up off.

![Intro Setup Step 4 — Equipment & Storage](docs/screenshots/setup-wizard-step4-storage.png)

### Step 5 — Budget & Privacy (`Budget & Privatsphäre`)
Lock in your monthly guardrails and finish setup:
- **Monatsbudgets (€/Monat)**: Set separate monthly caps for *Kochen & Grundnahrungsmittel*, *Snacks, Süßes & Getränke*, *Auswärts / Bäcker / Sonstiges*, and *Haushalt, Drogerie & Non-Food*, plus a **Monatliches Sparziel (€)**.
- **Standard-Bereich**: Default quick additions to **Haushalt (geteilt)** or **Privat**.
- **Diskret-Modus**: Mask Euro amounts on the dashboard as `••• €`.
- **Strikter Lokal-Bildmodus**: Restrict imagery strictly to local studio assets without external OpenFoodFacts lookups.
- **Tägliche Ablauf- & Auftau-Hinweise**: Opt in to daily browser alerts for expiring fridge items and frozen leftovers to thaw.

![Intro Setup Step 5 — Budget & Privacy](docs/screenshots/setup-wizard-step5-budget.png)

---

## 2. Themes & Appearance (`Farbthema`)

You can switch between **4 themes** at any time in **Einstellungen → Oberfläche & Ansicht** (Desktop) or **Mehr → Einstellungen → Farbthema** (Mobile):

| Theme | Style & Best For | Preview |
| :--- | :--- | :--- |
| **Dark Bordeaux** | Warm plum-dark default; low eye strain in evening kitchens | ![Dark Bordeaux Theme](docs/screenshots/theme-bordeaux.png) |
| **Nachtblau** | Cool deep-navy & cobalt contrast | ![Nachtblau Theme](docs/screenshots/theme-midnight.png) |
| **Tannengrün** | Calm dark forest green & sage tones | ![Tannengrün Theme](docs/screenshots/theme-forest.png) |
| **Tageslicht (Hell)** | High-contrast warm parchment daylight theme for bright kitchens | ![Tageslicht Theme](docs/screenshots/theme-light.png) |

---

## 3. Post-Setup Checklist & Device Sync (`Geräte`)

After finishing the **Ersteinrichtung** wizard, do these two quick checks for the smoothest experience:

1. **Fetch Regional Offers (`Angebote → Alle abrufen`)**: Click **Alle abrufen** in **Angebote** (or **Einkauf → Angebote → Abrufen** on mobile) so SparKüche pulls the latest discounts for your PLZ and selected supermarkets.
2. **Link Your Phone & PC (`Geräte` button in the top bar)**:
   - Sign in with Google to initialize cloud household sync (`syncGroups`), or generate a temporary **Kopplungscode / QR-Code** to link your phone to your desktop session.
   - Use **Tab übergeben (Handoff)** inside **Verknüpfte Geräte & Live-Sync** to beam any open Desktop recipe or shopping list straight to your smartphone (and vice versa).

![Linked Devices & QR Pairing Modal](docs/screenshots/feature-linked-devices.png)

---

## 4. Desktop View (`PC-Ansicht`): All 9 Tabs Explained

On Desktop (`1024px+` or **PC-Ansicht** toggle in the header), SparKüche gives you full multi-column density across **9 top-level navigation tabs**.

### 4.1 Übersicht (`Home`)
Your daily kitchen command center:
- **4 KPI Tiles**: Urgent/critical items expiring soon (**Jetzt verbrauchen**), unchecked mobile scans (**Offene Inbox**), open shopping items (**Einkaufsliste**), and remaining monthly cooking budget (**Restbudget Kochen**) with daily/weekly pacing.
- **Dringender Vorrat**: Lists expiring and opened items sorted by urgency, with one-click **🛒 (Nachkaufen)** and **− (1 Einheit verbrauchen)** buttons.
- **Gute Angebote aktiv & Schnelle Retter**: Shows high-value supermarket deals and instant **Reste-Retter** rescue suggestions tailored to what is about to expire.
- **Diskret toggle**: Masks all currency totals on screen with a single click.

![Desktop — Übersicht Tab](docs/screenshots/desktop-home.png)

### 4.2 Vorrat (`Inventory`)
Full pantry, fridge, and freezer management with FIFO open-package tracking:
- **3 Sub-Tabs**: **Aktiver Vorrat**, **Foto-Prüfung & Katalog** (verify or assign product photos), and **Grundvorrat & Aufräumen** (staple minimums + one-click replenishment).
- **Quick Add & Batch Select**: Add items with quantity, pack size, category, and shelf life; switch between **Mini-Fotos**, **Ohne Fotos**, and **Tabelle** views; or toggle **Mehrfachauswahl** for bulk edits.
- **Stock & Open-Pack Editor (`Bearbeiten`)**: Track sealed packs separately from opened containers, deduct preset amounts (`-50 g`, `-100 g`, `-250 g`), adjust fill level, log leftovers, set **Lagerort** & **MHD**, and assign custom tags.

![Desktop — Vorrat Tab](docs/screenshots/desktop-vorrat.png)

*Opening the inline Stock Editor (`InventoryStockEditor`) lets you manage unopened packs, open one pack with automatic shortened post-open shelf life, and deduct exact amounts:*

![Feature — Vorrat Stock Editor](docs/screenshots/feature-vorrat-stock-editor.png)

### 4.3 Inbox (`Scan-Eingang`)
Staging area where receipts, pantry product photos, and supermarket flyers photographed on your phone (or uploaded on Desktop) land for review:
- **Review & Edit Before Committing**: Inspect detected items, prices, quantities, and store names before writing them to **Vorrat**, **Angebote**, or **Budget**.
- **Receipt OCR & Text Paste**: Supports image uploads, blue thermal-paper contrast enhancement (`Kontrast-Bon`), and raw digital **eBon** text pasting.

![Desktop — Inbox Tab](docs/screenshots/desktop-inbox.png)

### 4.4 Kochen (`Cooking & Reste-Retter`)
Turn urgent pantry ingredients into dinner with zero waste:
- **3 Sub-Tabs**: **Reste-Retter** (smart suggestions ranked by expiring & opened items), **Aktiver Koch-Modus** (step-by-step checkable cooking guide), and **Kochhistorie**.
- **Smart Recipe Cards**: Shows missing vs. available ingredients, estimated extra cost (`Zusatzkosten`), **2-Gerichte-Kombi** batch ideas, inline ingredient exclusions (`×`), live **− / + Portionen** scaling, **Ähnliche Rezepte suchen**, and recipe follow-up Q&A (**Rückfrage**).
- **Measurement Adaptation**: Automatically displays intuitive **EL, Tassen & Stück** when no kitchen scale is configured in Settings.

![Desktop — Kochen Tab](docs/screenshots/desktop-kochen.png)

### 4.5 Angebote (`Weekly Offers`)
Compare supermarket flyers and unit prices across all configured chains:
- **Category & Store Filter Pills**: Filter by **Kochen & Frische**, **Snacks & Getränke**, **Non-Food & Haushalt**, or individual stores (**Penny**, **Aldi Süd/Nord**, **Rewe**, **Edeka**, **Lidl**, **Kaufland**, **dm**, **Go Asia**).
- **Base Price Comparison**: Automatically computes €/kg or €/l (`1,78 €/kg · Bester Grundpreis`) so you immediately see which store has the true lowest unit price.
- **Custom Stores & Manual Deals**: Add local/independent stores under **Märkte & Abruf** or enter your own offer in the quick bar (**Eigenes Angebot ergänzen**).

![Desktop — Angebote Tab](docs/screenshots/desktop-angebote.png)

### 4.6 Wochenplan (`Meal Planner & Shopping`)
Plan a full week around your budget, calendar, and supermarket deals:
- **3 Sub-Tabs**: **Wochenplan (7 days)**, **Einkaufsliste**, and **Korb- & Sparvergleich**.
- **7-Day Plan + Week-Plan Chat Assistant**: Rotate the week (**Woche rotieren**), swap single days (**Tag neu planen**), or chat with the Week Plan Assistant to adjust days for busy evenings, batch leftovers, or specific ingredients.
- **Unified Shopping List & Basket Comparison**: Group items by **Markt**, **Kategorie**, or **Liste**; split **Haushalt** vs. **Privat** scopes; queue offer swaps; and compare supermarket basket totals side by side.

![Desktop — Wochenplan Tab](docs/screenshots/desktop-wochenplan.png)

*Inside the **Einkaufsliste** and **Korb- & Sparvergleich** sub-tabs, items are grouped per store with priorities and one-click checkout/transfer actions:*

![Feature — Wochenplan Einkaufsliste & Korbvergleich](docs/screenshots/feature-wochenplan-korbvergleich.png)

### 4.7 Kalender (`Batch Freezer & Charges`)
Coordinate cooking days, busy evenings, and pre-cooked freezer batches:
- **2-Week / 4-Week Calendar Grid**: Assign each day a cooking rule (*Normal kochen*, *Batch-Tag*, *Schnell / Aufwärmen*, *Reste aufbrauchen*, *Einkaufstag*, *Auswärts / Kein Kochen*).
- **Batch Container & Freezer Tracking**: Track occupied meal-prep boxes (`0/8 Dosen belegt`), link a cooked batch to a future reheat day, and get thaw reminders.
- **iCal Subscription & Export (`Auf Gerät übernehmen`)**: Download `.ics` files or copy live WebCal feeds into Apple Calendar, Google Calendar, or Thunderbird.

![Desktop — Kalender Tab](docs/screenshots/desktop-kalender.png)

### 4.8 Budget (`Monthly & Quarterly Analytics`)
Strict month-isolated spending and real savings accountability:
- **Monthly Pacing Cards**: Visual progress bars per budget category showing spent amount, remaining free budget, days left in the month, and allowable €/week pace.
- **Spar-Bilanz (Savings Ledger)**: Combines offer discounts, basket switches, rescued expiring ingredients, and home-cooked vs. eating-out savings toward your monthly goal.
- **Sub-Tabs**: Switch between **Monat & Pacing**, **Monats- & Quartalsbilanz**, **Statistiken & Vorratswert**, and **Ausgaben & Bons** (plus quick manual booking at the bottom).

![Desktop — Budget Tab](docs/screenshots/desktop-budget.png)

### 4.9 Einstellungen (`Settings`)
Organize household preferences cleanly across structured sub-tabs:
- **Oberfläche & Ansicht**: Theme switcher (**Farbthema**), **Ersteinrichtung starten** button, information density presets, per-field visibility toggles, product photo mode, mobile start tab, and adaptive taste learning toggle.
- **Standort & Märkte**, **Ernährung & Stil**, **Geräte & Lager**, **Vorrat & Regeln**, **Mitteilungen & Sync**, **Datenschutz & Verlauf** (low-storage thin-client toggle, device cache reset, **GDPR account export with SHA-256**, verified JSON backups, CSV exports, history reset keeping pantry, and irrevocable **account deletion**), and **Konto & System** (optional **TOTP 2FA** + recovery codes, daily AI quotas & storage overview, plus admin invite-only links, one-time reset links, and security audit logs).

![Desktop — Einstellungen Tab](docs/screenshots/desktop-einstellungen.png)

---

## 5. Mobile View (`Handy-Modus`): All 5 Bottom Tabs & Full-Parity Hub

Switch to **Handy-Modus** at any time via the header toggle (or SparKüche activates it automatically on touch smartphones). Mobile prioritizes large `44px+` touch targets, bottom-thumb navigation across **5 tabs**, and instant one-handed workflows—while still keeping **100% feature parity** with Desktop via the **Mehr** hub.

### 5.1 Kamera (`Scan, Barcode & Appliance Studio`)
Built for supermarket aisles, pantry shelves, and paper receipts:
- **Privacy-Safe Camera**: Live viewfinder never activates on page load—tap **Live-Vorschau starten** (or use the shutter/gallery upload buttons) when ready.
- **4 Modes**: **Auto**, **Kassenbon** (with optional **Kontrast-Bon (Blau)** toggle for faint blue thermal receipts), **Vorrat**, and **Prospekt**.
- **Barcode & Appliance Modals**: Dedicated **Barcode** scanner (EAN lookup + direct pantry/shopping add) and **Gerät** identifier (scan kitchen appliances to log equipment capabilities).
- **Digital eBon Paste (`Text einfügen`)**: Paste digital receipt text from Rewe/Lidl/Penny apps with **0% AI** local parsing.

![Mobile — Kamera Tab](docs/screenshots/mobile-camera.png)

### 5.2 Vorrat (`Full Pantry, Photos & Catalog Parity`)
Fast on-the-go fridge & pantry check with complete photo and catalog controls:
- **Urgency-First Cards & Bulk Mode**: Filter by status (`Alle`, `Bald fällig`, `Angebrochen`), scope, category, or storage location; tap **−** / **+** to adjust quantity, **Öffnen** to mark a sealed pack opened, **Nachkaufen** to add to your shopping list, or **Auswahl** for multi-select move/delete.
- **Photo Reload, Picker & Catalog**: Tap **Bilder neu laden** in the toolbar to re-fetch missing photos, open **Foto** on any item to search candidates or upload/capture your own photo, or tap **Katalog** to manage saved product entries and barcodes directly on mobile.
- **Privacy & Display Controls**: Toggle **Anzeige** (`Minimal`, `Standard`, `Alle Details`), switch photo modes (`Echte Fotos`, `Fotos + Studio`, `Nur Symbole`), or tap **Externe Fotos aktivieren & laden** / **Vollansicht** anytime.

![Mobile — Vorrat Tab](docs/screenshots/mobile-inventory.png)

### 5.3 Einkauf (`Swipe Shopping, Angebote & Planer`)
Designed for fast, one-handed grocery runs with full offer & basket tools:
- **3 In-Tab Sub-Views**: **Liste**, **Angebote**, and **Planer**.
- **Swipe Gestures & Smart Swaps**: Tap or **swipe right (`rechts wischen`)** on any row to check it off in the store; group by store (**Nach Markt**), filter **Haushalt / Privat**, delete single items, or tap inline cheaper-offer swap badges and **Korb & Planer**.
- **Inline Barcode Quick-Add**: Tap the barcode icon left of **Schnell ergänzen …** to scan an item directly onto the list.
- **Full Mobile Offers & Stores (`Angebote`)**: Tap **Abrufen** or **Alle Katalog-Märkte** to update flyers, **Bilder neu laden** / per-item **Foto** to refresh deal photos, **+ Angebot** for manual deals with automatic €/kg unit pricing, **+ Markt** for custom stores, plus **Filter** and **Bericht** logs.

![Mobile — Einkauf Liste Tab](docs/screenshots/mobile-shopping.png)

*Switching to **Angebote** inside the mobile **Einkauf** tab lets you browse deals, reload deal photos, add custom offers/stores, and push items to your list with one tap (**Auf Liste**):*

![Mobile — Einkauf Angebote Sub-Tab](docs/screenshots/mobile-shopping-offers.png)

### 5.4 Kochen (`Step-by-Step Cook Mode, Reste-Retter & Q&A`)
Countertop companion while standing at the stove:
- **Kochmodus**: Large tappable steps, built-in **countdown timer**, **screen Wake-Lock (`Bildschirm wach`)** toggle so your phone never dims mid-stir, **Frag den Koch** Q&A, **Nie wieder** recipe exclusion, and live serving scaling.
- **Reste-Retter & Rezepte**: Generate fresh rescue ideas (**Ideen generieren**), check ingredient pricing (**Prüfen**), scale portions, ask recipe follow-up questions, or tap **Vollansicht** for full desktop cooking filters.

![Mobile — Kochen Tab](docs/screenshots/mobile-cook.png)

### 5.5 Mehr (`Full-Parity Hub & Mobile Quick Settings`)
The **Mehr** tab ensures you never have to switch to a PC to access any feature:
- **Schnelle Mobil-Werkzeuge**: Instant jumps to **Scan-Inbox**, **Budget & Bons**, **Kalender & Reste**, and **Einstellungen**.
- **Alle App-Bereiche (Vollfunktion)**: Opens any of the 9 Desktop modules cleanly inside Mobile with a back header.
- **Mobile Settings (`Einstellungen`)**: Quick-edit servings, **PLZ & Aldi Süd/Nord** detection, **Bilder, Katalog & Datenschutz** (`Bilder in Listen`, **Externe Produktfotos erlauben**, **Alle Fotos neu laden**, **Produktkatalog**), **Informationsdichte**, **Farbthema** selector, **Einrichtung** wizard launcher, discreet mode, store chips, and appliance toggles.

![Mobile — Mehr Full-Parity Hub](docs/screenshots/mobile-more.png)

*Tapping **Einstellungen** inside **Mehr** opens thumb-friendly mobile settings including image/catalog privacy controls, the 4-theme picker, and the Intro Setup launcher:*

![Mobile — Quick Settings](docs/screenshots/mobile-settings.png)

---

## 6. Desktop vs. Mobile View: Complete Comparison

You can toggle seamlessly between **PC-Ansicht** and **Handy-Modus** in the top header without losing state, and even synchronize both across devices using **Geräte**.

| Area | Desktop View (`PC-Ansicht`) | Mobile View (`Handy-Modus`) |
| :--- | :--- | :--- |
| **Navigation Architecture** | Top horizontal bar with **9 tabs** (`Übersicht`, `Vorrat`, `Inbox`, `Kochen`, `Angebote`, `Wochenplan`, `Kalender`, `Budget`, `Einstellungen`) | Fixed bottom thumb bar with **5 tabs** (`Kamera`, `Vorrat`, `Einkauf`, `Kochen`, `Mehr`) + **Mehr** Full-Parity Hub for all 9 sections |
| **Dashboard & Analytics** | **Übersicht** & **Budget** open as dedicated multi-column dashboards with full pacing bars & quarterly tables | Accessed via **Mehr → Übersicht & Status** / **Budget & Bons** (`Vollfunktion` view) |
| **Camera, Receipt & Barcode Capture** | File upload, drag-and-drop & digital **eBon** text paste inside **Inbox** | Dedicated **Kamera** tab with tap-to-start live viewfinder, **Kontrast-Bon (Blau)** receipt mode, live **EAN Barcode** scanner, and **Gerät** appliance photo recognition |
| **Shopping List & Offers Workflow** | Multi-column **Wochenplan → Einkaufsliste** paired with **Angebote** & **Korb- & Sparvergleich** | Streamlined **Einkauf → Liste** with **swipe-right to check off**, inline swap pills, **Angebote** (reload photos, **+ Angebot**, **+ Markt**, **Filter**), and **Planer** (**Warenkorb-Vergleich**) |
| **Pantry (`Vorrat`) & Product Photos** | Full table, **Mini-Fotos**, inline **Stock Editor**, catalog photo verification & bulk multi-select | Urgency-first cards, **Bilder neu laden**, per-item **Foto** picker/upload, **Katalog** modal, **Auswahl** bulk actions & **Vollansicht** |
| **Cooking Experience** | Side-by-side recipe browsing, **2-Gerichte-Kombi**, follow-up Q&A, and active step guide | Hands-free **Kochmodus** with **screen Wake-Lock (`Bildschirm wach`)**, countdown timer, **Frag den Koch** Q&A, **Reste-Retter** generator & **Nie wieder** exclusions |
| **Customization & Themes** | Full **Einstellungen** across 8 sub-tabs + **5-step Ersteinrichtung** wizard | Thumb-friendly **Mehr → Einstellungen** (Theme picker, PLZ, **Bilder, Katalog & Datenschutz**, **Alle Fotos neu laden**, stores) + **Einrichtung** wizard & **Vollansicht** |
| **Cross-Device Handoff** | Click **Geräte** in top header to pair phone via QR/code or push current tab to phone | Header link button (`Geräte`) + **Mehr → Verknüpfte Geräte & Live-Sync** to receive or pull desktop tabs |
