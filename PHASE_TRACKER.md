# SparKüche — Verification & Phase Tracker (Agent & User Handoff)

> **STOP / GATE RULE FOR ALL AGENTS:**
> **Do NOT advance to the next phase/area** until the user explicitly confirms in chat that **every manual test in the current phase** has passed on the live local server (`https://sparkueche.local`). Update the status table and checkboxes below only after confirmation.
>
> **NO-DUPLICATION RULE (MANDATORY FOR ALL PHASES 0–6):**
> Before any phase can be marked `CONFIRMED`, audit **both Desktop and Mobile** views in scope to remove duplicate buttons, duplicate action triggers, duplicate status/toast banners, and duplicate undo/redo controls (keep **one single authoritative control** per action, e.g. `InventoryHistoryControls` at the top of `Vorrat`, with no duplicate `Rückgängig` buttons in feedback banners or floating toasts on the same screen).

## Current Position

- **Active Phase:** **Area 5 (`Einstellungen & Admin` + Username Lock) & Area 6 (`Heute` Redesign) — Waiting for User Server Verification**
- **Status:** `WAITING_FOR_USER_SERVER_VERIFICATION`
- **Next Blocked Phase:** **Sync, PWA `share_target` & Modularization** (see `ROADMAP.md`)
- **Last Updated:** 2026-12-28
- **Test User (`create_test_account.py`):** `testkonto` — expanded to **57 realistic everyday German household items** (and **44** in the in-browser preview `budgetTestAccount.ts`) across dairy, fresh produce, head salad, herbs, garlic, bread, dry goods, oils, condiments, drinks, freezer, and household/drugstore (plus 2 deliberate flagged receipt rows on the staged `Lidl Test-Bon` to test `Menge prüfen`).

---

## Phase Overview (Desktop + Phone App / PWA Coupled)

> **Rule:** No phase is complete on Desktop alone. Every area below must pass on **both PC and the installed Smartphone PWA** (`https://sparkueche.local`).

| Order | Phase / Area | App / Mobile Scope | Status | Gate / Blocker |
| :--- | :--- | :--- | :--- | :--- |
| 0 | Dead-code cleanup, 5-pillar nav, Undo/Redo | 5-tab bottom bar, mobile Undo/Redo | `DONE` | Verified locally |
| 1 | `Vorrat` (units, garlic, freshness, images, phone-only scan) | Tap-to-view storage tips (lightbox + editor), mobile strict-unit fix chips, garlic hint, `Bild ändern`, safe-area nav, `Vorrat` PWA shortcut | `CONFIRMED` | Confirmed complete by user (2026-12-26) |
| 2 | `Einkauf & Wochenplan` (diversity-first planner, grouped offers, unit toggle & aisles) | Grouped cross-market offer accordion, metric/imperial cook toggle, one-handed `Abteilung` aisle checklist, thumb-zone store/trip filter bar, swipe-right checkoff / swipe-left delete, Planner Undo/Redo & History | `CONFIRMED` | Confirmed complete by user (2026-12-27) |
| 3 | `Kochen & Rezepte` (3-tab Desktop recipe view, 4-tab Mobile PiP cook mode, multi-timer, `Für Plan merken` bridge) | Wake Lock + status line, PiP-safe `Mitte`/`Oben` toggle, mise-en-place hint, step-only ingredients, default-muted multi-timer + `+ Eigener Timer`, `Für Plan merken` → `Vorgemerkt (N)` in `Wochenplan`, quick cooking undo | `CONFIRMED` | Confirmed complete by user (2026-12-28) |
| 4 | `Budget & Verlauf` (100% KPI accuracy audit, semantic charts, receipt reconciliation, archived receipt inspector) | Compact charts, honest empty states, discreet mode in SVG charts, `ArchivedReceiptModal` on Desktop & Mobile, `App aktualisieren` autoUpdate fix | `CONFIRMED` | Confirmed complete by user (2026-12-28) |
| **5** | **`Einstellungen & Admin` (permanent `@username` lock after onboarding, editable avatar color, unified settings, consolidated Admin)** | **Compact `ProfileEditorCard` in Mobile `Mehr` hub & Settings, password show/hide toggle, live username check at setup only, clean Admin separation** | **`WAITING_FOR_USER_SERVER_VERIFICATION`** | **Awaiting user checklist pass on `sparkueche.local`** |
| **6** | **`Heute` daily briefing redesign** *(Sync/PWA/Modularization follow next)* | **Action-first 5-step order (Header → conditional alerts → single meal timeline w/ `Gekocht` & `+ Liste` → Urgent Pantry + Shopping & Tomorrow preview → quiet Budget & Offers strip), zero duplicates, truncated names on narrow screens** | **`WAITING_FOR_USER_SERVER_VERIFICATION`** | **Awaiting user checklist pass on `sparkueche.local`** |

*(For the broader architectural release roadmap `v1.0–v3.0`, see [`ROADMAP.md`](./ROADMAP.md).)*

---

## Server Migration Commands (`sparkueche.local` / `192.168.2.38`)

Run these from the **clean Git checkout** (`~/Sparkueche-src`), never directly inside `~/Sparkueche`:

```bash
# 1) Pull latest code, build frontend, WAL-backup DB, sync, run ruff+pytest, restart service
cd ~/Sparkueche-src
bash ./scripts/migrate_to_local_server.sh --pull

# 2) Verify service & health endpoint
curl -fsS http://127.0.0.1:8502/api/health && echo ""
systemctl status sparkueche caddy ollama --no-pager

# 3) Reset/seed the isolated German household test user (never touches real/admin accounts)
cd ~/Sparkueche
.venv/bin/python3 scripts/create_test_account.py --username testkonto --reset --prompt --seed-offers
```

*(Optionally preview first without writing anything: `.venv/bin/python3 scripts/create_test_account.py --username testkonto --dry-run`.)*

---

## Area 1 (`Vorrat`) — Manual Test & Confirmation Checklist

Sign in as **`testkonto`** (or your test household account) and verify every box below. Reply with which items passed or failed.

### A. Strict Unit & Consumption Standards (Desktop + Mobile) — ✅ PASSED
- [x] **Garlic (`Knoblauch`):** Displays `2 × 1 Knolle` with hint `(≈ 20 Zehen)` — never `Stk.`.
- [x] **Garlic deduction presets:** Opening `Knoblauch` (`Öffnen`) shows `−1 Zehe`, `−2 Zehen`, `−1 Knolle`.
- [x] **Head produce & herbs:** `Eisbergsalat` displays `1 Kopf`, `Frischer Schnittlauch` displays `1 Bund`.
- [x] **Household units:** `Küchenrolle` (`4 × 1 Rolle`), `Toilettenpapier` (`8 × 1 Rolle`), `Spülmaschinentabs` (`40 × 1 Tab`), `Spülmittel Classic` (`500 ml`), `Vollwaschmittel flüssig` (`1,1 l`).
- [x] **Invalid unit blocked in Add form:** Try adding `Hafermilch` with `500 g` → blocked with error message and 1-click fix chips (`Korrigieren: 1 l`, `400 ml`, `500 ml`, `1,5 l`).
- [x] **Garlic invalid unit blocked:** Try adding `Knoblauch` with `1 Stk.` → blocked with `Korrigieren: 1 Knolle`.
- [x] **Single-egg consumption:** `Freilandeier (Gr. M)` (`6 Stk.` opened from 10er pack) deducts `1` egg per `−1` click (5 → 4 → 3), never deleting the whole pack accidentally.
- [x] **Editor dropdown filtering:** Editing `Vollmilch 3,5 %` only allows liquid units (`ml` / `l`), editing `Rote Linsen` only allows weight units (`g` / `kg`).

### B. Uncertain / Flagged Receipt Amounts (`Inbox` → `ReceiptReviewModal`) — ✅ PASSED
- [x] Open the staged **`Lidl Test-Bon`** in **Scannen / Inbox**.
- [x] **`Knoblauch` (`1 Stk.`)** is highlighted with an inline **`Menge prüfen`** warning and 1-click fix options (`1 Knolle`, etc.).
- [x] **`Salatgurke` (empty amount)** is highlighted with an inline **`Menge prüfen`** warning instead of silently importing as `1 Stk.`.
- [x] Clean rows (`Hafermilch Bio 1 l`, `Kidneybohnen 400 g`) show no warning.

### C. Product Images, Matching & Cropping (Real Server Pipeline) — ✅ PASSED
- [x] Run **`Bilder nachladen`** on `testkonto` (Open Food Facts DE / Open Products Facts / Wikimedia lookup).
- [x] Branded items fetch **sharp real front packshots** where available (`Exquisa Frischkäse Natur`, `Kikkoman Sojasauce`, `Bautz'ner Senf mittelscharf`, `Hela Gewürzketchup`, `Spülmaschinentabs` / `Spülmittel Classic`).
- [x] Theme-aware radial studio stage (`.sk-product-stage`) adapts across `bordeaux`, `midnight`, `forest`, and `light` themes without harsh white boxes.
- [x] Clicking any thumbnail opens the lightbox; bundled fallbacks honestly say **`Studio-Platzhalterfoto`** (never claiming to be a branded packshot).
- [x] Clicking **`Bild ändern`** inside the lightbox opens the photo picker so you can search/pick/upload a better photo.

### D. Strict Phone-Only Camera & No PC↔Handy Switcher — ✅ PASSED
- [x] **PC Desktop header:** **NO** `PC | Handy` toggle in the top header and **NO** `Handy-Ansicht` switch in the settings menu.
- [x] **PC `?view=mobile` lock:** Even opening `/?tab=inbox&view=mobile` on PC stays in desktop layout — never opens camera or `MobileView` shutter.
- [x] **PC `Scannen / Inbox`:** Shows phone-only scanning instruction banner with **`Handy-Link kopieren`** and **`QR / Handy koppeln`**; **NO** `Handy-Kamera öffnen` button.
- [x] **PC `Barcode`, `Gerät`, `Produktfoto` modals:** Live camera stays disabled with phone-only guidance; only file upload / manual EAN entry appear.
- [x] **Real Smartphone (HTTPS `https://sparkueche.local` PWA):** Opening `Kamera` tab opens rear camera with portrait alignment overlay; `Barcode` scanner reads a real German EAN-13 item cleanly.

### E. Error Recovery & Safety Nets — ✅ PASSED
- [x] **Undo / Redo:** Consume `−1` egg, delete `Bananen`, then click **`Rückgängig`** twice → both restore accurately; **`Wiederholen`** reapplies them.
- [x] **No duplicate Undo/Redo or feedback bars:** Single `<InventoryHistoryControls>` at top of `Vorrat` (desktop & mobile); removed duplicate `Rückgängig` buttons in `quickFeedback`/`invFeedback`, suppressed bottom toast while inside `Vorrat` or after undo/redo clicks, and auto-clear feedback after `3.5 s`.
- [x] **Bulk delete confirmation:** Toggle **`Mehrfachauswahl`**, select 2 items, click delete → requires a 2nd confirmation click (`Wirklich löschen?`) and cancels cleanly when exiting bulk selection.
- [x] **Admin/data isolation:** Confirm `testkonto` changes do **not** affect your real household account or admin settings.

### F. Freshness Standards, Receipt Purchase Date & Hover Storage Toast — ✅ PASSED
- [x] **Realistic shelf lives:** `Knoblauch` (`45 T.` / `14 T.` offen), `Zwiebeln` (`35 T.`), `Speisekartoffeln` (`30 T.`), `Äpfel` (`28 T.`), `Zitronen` (`21 T.`), `Tomatenmark` Tube (`240 T.` / `45 T.` offen), `Senf`/`Ketchup` (`270 T.` / `150–180 T.` offen), `Sojasauce` (`365 T.` / `240 T.` offen).
- [x] **Packaging/MHD reminders:** Expiry tooltip and stock editor clearly remind the user to always check packaging, MHD, and smell.
- [x] **Receipt purchase date anchors freshness:** Scanning/importing a bon dated 2 days ago anchors `addedAt`, `expiresAt`, `openedAt`, archived receipt date, and expense date to the receipt date (not today).
- [x] **Hover-only storage toast on every product picture (Desktop):** Hovering (or keyboard-focusing) any item image/glyph in `Vorrat` displays a storage guidance toast (location, storage tip, shelf life summary, packaging reminder); moving away hides it cleanly.

### G. Phone App / PWA Parity & Usability — ✅ PASSED
- [x] **Tap-to-view storage guidance (no hover needed):** Tapping any product photo opens the lightbox **with the storage guidance card** (`locationLabel`, `tip`, `shelfSummary`, packaging reminder) AND tapping **any** item row (including monogram-only items without photos) shows the storage tip inside `InventoryStockEditor`.
- [x] **`Bild ändern` in mobile lightbox:** Tapping a photo in mobile `Vorrat` offers **`Bild ändern`** right in the lightbox.
- [x] **Mobile strict unit validation:** In mobile **`Artikel erfassen`**, entering `Hafermilch` + `500 g` or `Knoblauch` + `1 Stk.` blocks save and shows 1-tap **`Korrigieren:`** chips.
- [x] **Garlic equivalent on mobile row:** `Knoblauch` shows **`(≈ 20 Zehen)`** right on the mobile list row.
- [x] **Safe-area insets (iPhone/Android):** Bottom 5-tab bar sits cleanly above the Home Indicator / Android gesture bar (`viewport-fit=cover` + `env(safe-area-inset-bottom)`), with zero clipped icons or last list row overlap.
- [x] **Home-screen `Vorrat` shortcut:** Long-pressing the installed SparKüche PWA icon includes **`Vorrat`** alongside `Einkauf`, `Scannen`, `Kochen`, and `Kalender`.
- [x] **Mobile receipt review:** Opening a bon in the phone app fits cleanly on 390 px width, highlights `Menge prüfen` rows, and lets you adjust `Einkaufsdatum (Frische-Start)` *(verified on live server with multi-photo `go asia` receipt — exact 14 items / 48,84 € match, `1 · 2 · 3` photo switcher, `single_pack_meal` countable packages)*.

---

## Area 2 (`Einkauf & Wochenplan`) — Manual Test & Confirmation Checklist

**Status:** `CONFIRMED` — Confirmed complete by user (2026-12-27).

### A. Two-Tier Schedule Editor & Real-World Lifestyles (Desktop + Mobile) — ✅ PASSED
- [x] **Zero duplicate 7-row lists (`Plan anpassen` Step 2):** Base template (`Essens-Rhythmus`, `Lebenssituation`, compact `Mo–So` chips) + collapsed optional weekday/all-dates drawers + Tier 2 `Ausnahmen für bestimmte Tage`.
- [x] **`Ohne Job / Flexibel` + `Kein Frühstück (2 Mahlzeiten)`:** Generates 2 varied meals/day without forcing frugal pantry-reuse mode when budget is sufficient.
- [x] **`Frühstück mittags (Brunch / 16:8)` & `1 Hauptmahlzeit (OMAD)`:** Brunch sets midday to `12:00` with breakfast-friendly dishes; OMAD schedules exactly 1 meal/day (`Hauptmahlzeit`) and restores labels cleanly when switched back.
- [x] **Date exceptions (`+ Ausnahme`):** `Auswärts essen` clears meals on that date; `Besuch (+2 Portionen)` scales servings on that date only.

### B. Diversity-First Recipe Planner (Desktop + Mobile) — ✅ PASSED
- [x] **Generous budget → diverse week:** Create a 7-day plan with normal/generous budget → header shows **`Abwechslung zuerst`** and meals span varied cuisines/bases across the week instead of repeating pantry dishes.
- [x] **Tight budget → automatic pantry reuse:** Lower the budget sharply (e.g., 12 € for 7 days) and replan → switches automatically to **`Vorrat zuerst (Budget)`** and reuses stocked items to stay closer to budget.

### C. Cross-Market Grouped Offers (Desktop + Mobile) — ✅ PASSED
- [x] **Grouped by default:** Open **`Angebote`** → shows **`Nach Produkt (N) | Alle einzeln (M)`** toggle (`Nach Produkt` active by default).
- [x] **Cheapest-first & accordion:** Same product offered in multiple stores appears once with the cheapest store(s) (including ties like `Aldi Süd & Lidl`), and expanding **`+N weitere Märkte`** lists competing stores sorted by price delta with per-market **`+ Liste`**.

### D. Cooking Units Toggle (Metric ↔ Imperial, Desktop + Mobile) — ✅ PASSED
- [x] **Toggle in cook mode:** Open **`Kochen` → `Aktiver Koch-Modus`** (and Mobile **`Kochen`**) → **`g / ml / °C | oz / cup / °F`** toggle converts both ingredient amounts and embedded recipe step units (e.g., `1 EL` → `1 tbsp`, `°C` → `°F`).
- [x] **Preference persists:** Switching to imperial and reloading keeps `oz / cup / °F` selected via saved preferences.

### E. German Aisle Walking Order & Mobile Shopping UX — ✅ PASSED
- [x] **`Abteilung` walking order:** In **`Einkaufsliste`**, switch to **`Abteilung`** → produce (`Bio Äpfel`), dairy/chilled (`Vollmilch`), meat/fish (`Hähnchenbrustfilet`), and pantry (`Spaghetti`) sort accurately into German supermarket walking aisles.
- [x] **Per-store custom reorder (Desktop):** Use the compact up/down arrows on aisle headers to reorder aisles; order persists across reloads.
- [x] **Mobile thumb-zone & swipe actions:** On the smartphone PWA, verify **`Abteilung ✓`**, the bottom thumb-zone store/trip filter bar (appears whenever 2+ stores or trips are active), swipe-right checkoff, and swipe-left delete.
- [x] **No duplicate controls:** In `PlannerTab` preview, only **one** `Änderungen übernehmen` button appears (in the header), and trip filtering uses the trip cards directly with a compact reset link when filtered.
- [x] **Clear `Abwechslung gilt für:` control & no `Planer-Chat`:** In `Plan anpassen`, verify `Abwechslung gilt für:` explains dynamically which meals must vary vs. may repeat across `Abends`, `Hauptgerichte`, `Alle Mahlzeiten`, `Entspannt`. Verify **no** `Planer-Chat` button/panel appears on Desktop or Mobile.
- [x] **No fake search-page `Originalrezept` links:** Planned slots must **never** open `chefkoch.de/rs/s0/...` search results labeled `Originalrezept` / `Original-Rezept`. External links appear only for verified single-recipe URLs (`isDirectRecipeUrl`). In-app `Zubereitung` steps open directly inside Desktop & Mobile slot cards (starting with technique-rich core dishes such as `Bratkartoffeln mit Spiegelei`).
- [x] **Planner Undo / Redo / History:** Fixed top Undo/Redo & `Wochenplan-Verlauf` bar (`Ctrl+Z` / `Ctrl+Y`) with selective toast suppression inside Wochenplan.

---

## Area 3 (`Kochen & Rezepte`) — Manual Test & Confirmation Checklist

**Status:** `CONFIRMED` — Confirmed complete by user (2026-12-28).

### A. Multi-Timer & Custom Timer (Desktop + Mobile)
- [x] **Simultaneous & custom timers:** Click **`+ Eigener Timer`** (in Desktop `Kochen` or Mobile `Kochen`) to start parallel named timers (e.g. `Pasta` + `Sauce`), use quick presets (`1/3/5/10/15/30 Min.`), `−1 / +1 Min.`, pause/resume, and remove. Timers persist via real end timestamps across tab switches and reloads.
- [x] **Post-task timer prompt & silent default:** Checking off a step containing a duration highlights a one-tap timer chip (`Aufgabe fertig → Timer starten`). Mobile timers default to **`Stumm`** (banner + optional vibration) so video/podcasts are never interrupted.

### B. Desktop 3-Tab Recipe View vs. Mobile 4-Tab PiP-Safe Cooking Mode
- [x] **Desktop (`Katalog`, `Eigene Rezepte`, `Kochhistorie`):** No fullscreen cook mode and no `Einkauf planen` tab. `Rezept ansehen` opens the in-app detail modal with baking parameters (only for real baking/oven recipes), mise-en-place hints, inline substitute tips, and persistent check-offs.
- [x] **Mobile (`Entdecken`, `Eigene`, `Kochen`, `Historie`):** Active cooking mode never forces fullscreen, shows a calm top status line (`Schritt X/Y · Timer · Bildschirm bleibt an`), `Mitte` / `Oben` layout toggle, mise-en-place prompt before Step 1, ONLY current step's scaled ingredients directly below the text, and centered `Zurück` / `Weiter` controls away from bottom PiP corners.
- [x] **Verified external links only:** **`Original-Rezept`** appears **only** for verified direct single-recipe URLs (`isDirectRecipeUrl`); otherwise **`Rezept ansehen`** opens in-app.

### C. Area 3 → Area 2 Bridge (`Für Plan merken` → `Vorgemerkt (N)`)
- [x] **Reserve with preferred day or flexible:** Clicking **`Für Plan merken`** lets you pick `Flexibel` or a concrete day and shows **`Vorgemerkt · <Tag>`** on the recipe plus a compact bridge bar linking to `Wochenplan`.
- [x] **Planner integration:** `Einkauf` → `Wochenplan` displays **`Vorgemerkt (N)`** right under Plan-Assistent; generating a plan pins reserved recipes first and fills open slots using their leftovers and pantry. Standalone one-off recipes keep **`Zutaten auf Liste`**.

### D. Cooking Undo & No-Duplication Audit
- [x] **Cooking Undo & clean labels:** Desktop `Kochen` uses distinct **`Speichern`** / **`In Eigene speichern`** (vs. **`Für Plan merken`**) and **`Suchen`** (vs. **`Filter`**); no duplicate `Einkauf planen`, `Vollansicht`, or `Neues Rezept` controls on Desktop or Mobile.
- [x] **Guided custom metadata & multi-day prep guard:** Custom recipe creation keeps optional metadata collapsible and single-session filters exclude multi-day resting dishes by default.

---

## Area 4 (`Budget & Verlauf`) — Manual Test & Confirmation Checklist

**Status:** `CONFIRMED` — Confirmed complete by user (2026-12-28), with clickable `ArchivedReceiptModal` inspector (Desktop & Mobile) and PWA `autoUpdate` fix added.

- [x] **Accurate KPIs & Store Deduplication:** Check `Monat & Pacing` hero strip, category `Heute`-pace markers, Day-1 projection stability (min. 5-day divisor), and deduplicated store names (`lidl` / `Lidl · Bon` → `Lidl`) with `Ø/Einkauf`.
- [x] **Visual Charts & Discreet Mode:** Verify `Ausgabenverlauf vs. Ideallinie`, `Monatsvergleich` grouped bars (red when over limit, dashed green when projected), `Woher kommt die Ersparnis?` donut, and `Diskret` masking inside charts.
- [x] **Transparent Inventory & Cooking Stats:** Verify `Statistiken & Vorratswert` splits priced vs. estimated value (`1,50 €/Art.`), skips empty items, shows `Noch keine Kochdaten` instead of `Ø 18 Min.` when 0 meals cooked, shows `—` / `Noch keine Daten` for empty Rescue Score, and renders `Top-Küchen`.
- [x] **Receipt Reconciliation, Inspector & Action Feedback:** Check `Ausgaben & Bons` reconciliation strip, interactive `ArchivedReceiptModal` (`Ansehen` on Desktop & Mobile with category bar, matching expense check, sortable items, clipboard copy, 2-step delete, discreet masking), and quiet PWA `autoUpdate` (no sticky `App aktualisieren` loop).

---

## Area 5 (`Einstellungen & Admin`) — Manual Test & Confirmation Checklist

**Status:** `WAITING_FOR_USER_SERVER_VERIFICATION` — Implemented across Backend, Desktop, and Mobile (2026-12-28). Verify on `https://sparkueche.local` before moving to **`Heute`**.

- [ ] **Invite → First Login Onboarding (Username-Only):** Send an email invite from **Verwaltung** → open the link → sign in with the one-time `SK-...` start password → verify **`ForcePasswordChangeModal`** does **not** ask you to re-type the start password, requires only **`@username`** (no `displayName`), shows live **`Frei` / `Vergeben`** availability check, lets you pick one of 6 avatar colors with live preview, and includes a password Show/Hide toggle.
- [ ] **Own Profile Card (Desktop & Mobile):** Verify **`ProfileEditorCard`** sits at the top of **`Einstellungen → Profil & Konto`** (Desktop) and Mobile **`Mehr`** hub + **`Mehr → Einstellungen`**, shows `@username` **read-only with lock icon** (cannot be changed after onboarding — enforced server-side too), lets you change **avatar color** only (`Farbe ändern`), and shows role/2FA badges.
- [ ] **Normal Password Change Still Protected:** Verify changing your password later inside **`Profil & Konto`** still requires your **current password** and includes a Show/Hide toggle.
- [ ] **Clean 6 Sub-Tabs & Single Admin Home:** Verify **`Einstellungen`** shows the 6 calm sub-tabs (`Profil & Konto`, `Darstellung & Diskret`, `Vorrat & Einheiten`, `Planer & Märkte`, `Kochen & Timer`, `Budget & Datenschutz`) with zero duplicate inline Admin blocks, and **`Verwaltung`** (`ServerAdminDashboard`) hosts all 5 admin tabs including **`Diagnose & Backups`** (Ollama, RAM, disk, WAL backups, `Scan-Diagnose`).
- [ ] **Dead Code Removed:** Confirm old `/api/invite-auth/*` client code and duplicate Admin sections are gone (no dead login modals or duplicate invite panels).
- [ ] **Server Migration Tests Pass:** Confirm `bash ./scripts/migrate_to_local_server.sh --pull` passes `ruff` and `pytest` (including `test_first_login_skip_start_password_and_profile_avatar_color`).

---

## Area 6 (`Heute`) — Manual Test & Confirmation Checklist

**Status:** `WAITING_FOR_USER_SERVER_VERIFICATION` — Implemented in `HomeTab.tsx` (used by Desktop & Mobile) with decoupled `src/lib/homeOverview.ts` helpers & unit tests (2026-12-28).

- [ ] **No Duplicate Meal Lists or Duplicate `Inbox prüfen` Button:** Confirm `Heute` shows only **one** meal section (`Heute kochen & essen`), no `Heute fällige Rezepte` box, no `Als Nächstes in der Kochliste` footer, and no permanent `Handy koppeln / Link` block.
- [ ] **Conditional Alerts Strip:** When scans wait, thawing is due today, shopping is scheduled today, or a draft plan is active, compact left-bordered alerts appear cleanly (readable without mid-word clipping on 390 px Mobile). When nothing is urgent, the strip disappears completely.
- [ ] **Direct Meal Actions:** Verify **`Alle Zutaten im Vorrat`** (green) vs. **`X/Y Zutaten da · Z fehlt`** (amber) with 1-tap **`+ <Zutat>`** chips directly below the status line, plus **`Zubereitung`** and **`Gekocht (N P.)`** marking slots eaten immediately.
- [ ] **Urgent Pantry + Shopping & Tomorrow Preview:** Check truncated product names on narrow screens, **`−1`** and **`+ Liste`** actions, single conditional **`Reste-Tipp`** footer, compact **`Einkaufsliste (N)`** preview, and **`Morgen (<Datum>)`** dish + thaw/shopping cue.
- [ ] **Quiet Bottom Budget & Offers Strip:** Check **`Restbudget Kochen`** with pacing bar, **`Monat gespart`** + quarterly note, **`Diskret`** masking, and top 3 matching offers with quick **`+ Liste`**.

---

## Agent Handoff Notes

### Recipe Architecture & Task Relation (`Vorrat` → `Einkauf & Wochenplan` → `Kochen & Rezepte`)
- **Offline Recipe Catalog (`sparkueche/data/recipes_catalog.db` — Separate SQLite WAL + `FTS5`):**
  - Kept strictly separate from `spar_kueche.db` so daily WAL backups stay tiny, `data/` stays preserved across `migrate_to_local_server.sh` deploys, and large datasets (12k+ recipes) can be imported/rebuilt safely without touching user accounts or pantry data.
  - **Implemented backend:** `sparkueche/db/recipe_catalog_repo.py` (with `category`: `cooking`/`baking`/`bread`/`dessert`/`breakfast`/`drink` + safe `ALTER TABLE` migration for existing DBs), multi-source file CLI `sparkueche/scripts/import_recipe_catalog.py` (`kaggle_de`, `recipenlg`, `foodcom`, `themealdb`, `schema_org`, `openrecipes`, `wikibooks_de`, `wikibooks_en`), polite multi-source fetcher `sparkueche/scripts/fetch_recipe_sources.py` (open dumps + German cooking portals + German baking/bread portals via `robots.txt` + XML sitemaps + Schema.org `JSON-LD`), and read-only endpoints `/api/recipes/catalog/{stats,search,{id}/variants}` (with `?category=` filter).
  - **Deduplication & variant policy:** Strips title filler words, computes core-ingredient Jaccard overlap (≥ 0.75), preserves meaningful variants (`vegan`, `vegetarisch`, `low-carb`, `glutenfrei`, `suppe`, `salat`, `ofen`), scores quality (0–100), picks **1 canonical winner** for planning, and keeps alternate versions accessible via **`Varianten (N)`** for scarce-pantry / tight-budget fallback.
  - **External links policy:** Store verified single-recipe `source_url` only (`_looks_like_direct_recipe_url`); never fabricate or display search-results pages as an original recipe.
- **Area 1 (`Vorrat` — Source of Truth for What You Have):** Tracks real stocked items, exact units, freshness/MHD anchored to receipt purchase date, and open packs.
- **Area 2 (`Einkauf & Wochenplan` — Real Recipes + Compact Instructions):** Needs **real recipes** with short description/instructions (`summary`, `shortInstructions`), live `Vorrat` overlap, offer pricing, and `Abwechslung gilt für:` rules. `Planer-Chat` removed from Desktop & Mobile.
- **Area 3 (`Kochen & Rezepte` — Guided Cooking Presentation — Blocked until Area 2 `CONFIRMED`):** Focuses on guiding the user smoothly through cooking (full technique-level steps, timers, scaling, Wake Lock, plus guided manual/link recipe import with rich metadata — designed once Area 2 passes).

### Mobile App Audit Findings (Integrated into Phases 1–6)
- **Fixed in Area 1:**
  - `ProductGlyph.tsx`: Added theme-aware **storage guidance card inside the lightbox** so touch devices without hover see tips & packaging reminders.
  - `InventoryStockEditor.tsx`: Added compact **storage guidance card** so even monogram/icon-only items show storage advice when tapped on phone or desktop.
  - `MobileView.tsx`: Wired `validateItemUnit` + 1-tap **`Korrigieren:`** chips into mobile `Artikel erfassen`, added garlic `(≈ N Zehen)` hint in mobile rows, passed `packaging` / `category` / `storageLocation` / `onEditPhoto` to `<ProductGlyph>`, and added `env(safe-area-inset-bottom)` to scroll wrapper & bottom nav.
  - `index.html`: Added `viewport-fit=cover`.
  - `vite.config.ts`: Added `Vorrat` to PWA `manifest.shortcuts`.
- **Tracked for later phases:**
  - **Area 2 (`Einkauf & Wochenplan`):** One-handed store aisle checklist, offline checkoffs, quick swipe-to-buy, touch-friendly substitution badges.
  - **Area 3 (`Kochen & Rezepte`):** Verify Wake Lock on iOS Safari / Android Chrome, kitchen timer notification reliability, one-tap portion scaling on 390 px.
  - **Area 3 — Multi-Day / Resting Recipes (Design Note — Implement Later):** Keep `maxCookingTime` and **`Reste-Retter`** strictly limited to normal/quick single-session recipes by default (never auto-suggest overnight doughs or marinating dishes there). Allow users to explicitly add multi-day recipes and pick a **target ready date (`targetReadyDate`)**, scheduling backward prep reminders across the preceding days (e.g., `dayOffset: -2` *Vorteig ansetzen*, `dayOffset: -1` *Kalt gehen lassen*, `dayOffset: 0` *Backen*). Planned optional schema fields on `RecipeCard` / `PlannedRecipe`: `requiresMultiDayPrep?: boolean`, `prepLeadDays?: number`, `targetReadyDate?: string`, `prepSteps?: Array<{ dayOffset: number; label: string; activeMinutes: number; restNote?: string }>`. Only the prep step due **today** should surface in **`Heute fällige Rezepte`** above `Dringender Vorrat`.
  - **Area 4 (`Budget & Verlauf`):** Quick share/upload receipt PDF from phone gallery/files, thumb-friendly month switcher.
  - **Area 6 (`Sync, PWA & Architecture`):** Add PWA `share_target` (share eBon PDFs/images straight from Lidl Plus/REWE/Files into SparKüche), verify cold-start offline UX, and modularize the ~12,400-line `MobileView.tsx` into maintainable tab components.

### What Was Completed in Area 1 (Ready for Server Deploy)
- **Strict unit rules:** `src/lib/unitStandards.ts` (+ `.test.ts`), `knolle`/`zehe`/`kopf` added to `src/lib/types.ts`, `src/lib/catalogs.ts`, `src/lib/stock.ts` (`1 Knolle = 10 Zehen`, garlic presets), `src/lib/seedData.ts` (all 14 recipe garlic lines fixed), `src/components/InventoryStockEditor.tsx`, `src/components/QuickOpenDeductBar.tsx`, `src/components/ReceiptReviewModal.tsx`, `src/views/InventoryTab.tsx`, `src/views/MobileView.tsx`.
- **Product images & cropping:** `src/components/ProductGlyph.tsx` (`Bild ändern` in lightbox, uncropped `object-contain` theme-aware `.sk-product-stage`, honest `Studio-Platzhalterfoto` label, storage tip inside lightbox) and `src/lib/productPhotoFinder.ts` (sharp `image_front_url`, Open Products Facts host for household items, stronger DACH bias).
  - *Legal note:* Free legal EAN-indexed sources are **Open Food Facts DE**, **Open Beauty Facts DE**, **Open Products Facts**, and **Wikimedia Commons**. Do **not** scrape REWE/Edeka/Lidl/Aldi/Rossmann CDN images (copyrighted, no official free public API).
- **Phone-only camera enforcement (strict):** `src/lib/deviceCapabilities.ts` (+ `.test.ts`) wired into `src/App.tsx` (locks PC to desktop mode, hides `PC | Handy` switcher, opens `LinkedDevicesModal` instead of switching), `src/views/InboxTab.tsx` (replaces `Handy-Kamera öffnen` with phone-only banner + QR/link actions), `src/views/HomeTab.tsx`, `src/views/SettingsTab.tsx`, `src/components/BarcodeScannerModal.tsx`, `src/components/ApplianceIdentifyModal.tsx`, and `src/components/ProductPhotoShoppingModal.tsx`.
- **Realistic freshness & packaging reminders:** `src/lib/stock.ts`, `sparkueche/db/inventory_repo.py`, `sparkueche/services/receipt_pipeline.py`, `sparkueche/scripts/create_test_account.py`, `src/lib/budgetTestAccount.ts`, `src/components/InventoryStockEditor.tsx`.
- **Receipt purchase-date anchoring:** `src/lib/receiptReviewHelpers.ts` (`resolveReceiptPurchaseIso`, `formatReceiptAgeHint`), `src/components/ReceiptReviewModal.tsx`, `src/lib/api.ts`, `src/App.tsx`, `sparkueche/server_app.py`, `sparkueche/db/inventory_repo.py` (`added_at` param).
- **Storage guidance (hover on PC + tap on Phone):** `src/lib/storageGuidance.ts` (+ `.test.ts`), `src/components/ProductGlyph.tsx` (hover/focus portal tooltip + lightbox card), `src/components/InventoryStockEditor.tsx` (inline tip card).
- **Multi-photo receipt scanner & countable package units (VERIFIED ON SERVER):** `sparkueche/services/receipt_pipeline.py` (+ `test_receipt_pipeline.py`, SKU/CJK handling, torn-edge anchor seam dedup, `Betrag` total filter, 8-photo cap, fast rotation learning), `src/components/ReceiptReviewModal.tsx` (multi-photo switcher, compact mobile viewer, safe-area footer), `src/views/MobileView.tsx` (removed redundant pre-scan `Prüfen` button, persistent multi-photo previews), `src/lib/unitStandards.ts` (+ `.test.ts`, `single_pack_meal` family + per-product countable unit memory).
- **Delete/Undo toast auto-dismiss fix:** `src/App.tsx` (auto-dismisses after `3.5 s` / `1.5 s` post-hover, resets stuck hover pause on touch devices so the bottom of the screen stays clear).
- **German household test user:** `sparkueche/scripts/create_test_account.py` & `src/lib/budgetTestAccount.ts` expanded with realistic everyday German staples, liquids, head salad, herbs, condiments, drinks, freezer items, household/drugstore products, and 2 flagged `Lidl Test-Bon` rows (`Knoblauch 1 Stk.`, `Salatgurke ""`).

### When the User Confirms Area 1 Passed
1. Mark all confirmed boxes `[x]` above.
2. Change Area 1 status to `CONFIRMED` and Area 2 (`Einkauf & Wochenplan`) to `IN_PROGRESS`.
3. Only then begin Area 2 work (including the friend's suggestion: recipe-first shopping list with perishable reuse/substitution reasoning, designed for both Desktop and Phone App).
