# SparKüche — Verification & Phase Tracker (Agent & User Handoff)

> **STOP / GATE RULE FOR ALL AGENTS:**
> **Do NOT advance to the next phase/area** until the user explicitly confirms in chat that **every manual test in the current phase** has passed on the live local server (`https://sparkueche.local`). Update the status table and checkboxes below only after confirmation.

## Current Position

- **Active Phase:** **Area 1 — `Vorrat` (Units, Uncertain Amounts, Images & Phone-Only Camera)**
- **Status:** `WAITING_FOR_USER_SERVER_VERIFICATION`
- **Next Blocked Phase:** **Area 2 — `Einkauf & Wochenplan`** (do not start until Area 1 is marked `CONFIRMED`)
- **Last Updated:** 2026-12-24
- **Test User (`create_test_account.py`):** `testkonto` — expanded to **57 realistic everyday German household items** (and **44** in the in-browser preview `budgetTestAccount.ts`) across dairy, fresh produce, head salad, herbs, garlic, bread, dry goods, oils, condiments, drinks, freezer, and household/drugstore (plus 2 deliberate flagged receipt rows on the staged `Lidl Test-Bon` to test `Menge prüfen`).

---

## Phase Overview

| Order | Phase / Area | Status | Gate / Blocker |
| :--- | :--- | :--- | :--- |
| 0 | Dead-code cleanup, 5-pillar navigation, Undo/Redo history | `DONE` | Verified locally |
| **1** | **`Vorrat` (strict units, garlic `Knolle`/`Zehe`, images/cropping, phone-only camera)** | **`WAITING_FOR_USER_SERVER_VERIFICATION`** | **User must migrate to server & confirm checklist below** |
| 2 | `Einkauf & Wochenplan` (recipe-first shopping list & perishable reuse) | `BLOCKED` | Waiting for Area 1 sign-off |
| 3 | `Kochen & Rezepte` (scaling, timers, cooking deductions, undo) | `BLOCKED` | Waiting for Area 2 sign-off |
| 4 | `Budget & Verlauf` (month isolation, savings log, receipts, undo) | `BLOCKED` | Waiting for Area 3 sign-off |
| 5 | `Einstellungen & Admin` (invites, 2FA, backups, German store settings) | `BLOCKED` | Waiting for Area 4 sign-off |
| 6 | Cross-device Sync & Offline Queue (SSE, phone PWA, conflict safety) | `BLOCKED` | Waiting for Area 5 sign-off |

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

### A. Strict Unit & Consumption Standards (Desktop + Mobile)
- [ ] **Garlic (`Knoblauch`):** Displays `2 × 1 Knolle` with hint `(≈ 20 Zehen)` — never `Stk.`.
- [ ] **Garlic deduction presets:** Opening `Knoblauch` (`Öffnen`) shows `−1 Zehe`, `−2 Zehen`, `−1 Knolle`.
- [ ] **Head produce & herbs:** `Eisbergsalat` displays `1 Kopf`, `Frischer Schnittlauch` displays `1 Bund`.
- [ ] **Household units:** `Küchenrolle` (`4 × 1 Rolle`), `Toilettenpapier` (`8 × 1 Rolle`), `Spülmaschinentabs` (`40 × 1 Tab`), `Spülmittel Classic` (`500 ml`), `Vollwaschmittel flüssig` (`1,1 l`).
- [ ] **Invalid unit blocked in Add form:** Try adding `Hafermilch` with `500 g` → blocked with error message and 1-click fix chips (`Korrigieren: 1 l`, `400 ml`, `500 ml`, `1,5 l`).
- [ ] **Garlic invalid unit blocked:** Try adding `Knoblauch` with `1 Stk.` → blocked with `Korrigieren: 1 Knolle`.
- [ ] **Single-egg consumption:** `Freilandeier (Gr. M)` (`6 Stk.` opened from 10er pack) deducts `1` egg per `−1` click (5 → 4 → 3), never deleting the whole pack accidentally.
- [ ] **Editor dropdown filtering:** Editing `Vollmilch 3,5 %` only allows liquid units (`ml` / `l`), editing `Rote Linsen` only allows weight units (`g` / `kg`).

### B. Uncertain / Flagged Receipt Amounts (`Inbox` → `ReceiptReviewModal`)
- [ ] Open the staged **`Lidl Test-Bon`** in **Scannen / Inbox**.
- [ ] **`Knoblauch` (`1 Stk.`)** is highlighted with an inline **`Menge prüfen`** warning and 1-click fix options (`1 Knolle`, etc.).
- [ ] **`Salatgurke` (empty amount)** is highlighted with an inline **`Menge prüfen`** warning instead of silently importing as `1 Stk.`.
- [ ] Clean rows (`Hafermilch Bio 1 l`, `Kidneybohnen 400 g`) show no warning.

### C. Product Images, Matching & Cropping (Real Server Pipeline)
- [ ] Run **`Bilder nachladen`** on `testkonto` (Wait briefly for Open Food Facts DE / Open Products Facts / Wikimedia lookup).
- [ ] Branded items fetch **sharp real front packshots** where available (`Exquisa Frischkäse Natur`, `Kikkoman Sojasauce`, `Bautz'ner Senf mittelscharf`, `Hela Gewürzketchup`, `Spülmaschinentabs` / `Spülmittel Classic`).
- [ ] Real external packshots sit cleanly uncropped (`object-contain`) on a light-neutral matte frame (`#F6F3F6`) — tall bottles and cartons are not clipped.
- [ ] Clicking any thumbnail opens the lightbox; bundled fallbacks honestly say **`Studio-Platzhalterfoto`** (never claiming to be a branded packshot).
- [ ] Clicking **`Bild ändern`** inside the lightbox opens the photo picker so you can search/pick/upload a better photo.

### D. Strict Phone-Only Camera & Guided Scanning
- [ ] **PC Desktop:** Never opens camera or asks for camera permission anywhere.
- [ ] **PC inside `Handy` preview (`?view=mobile`) → `Kamera` tab:** Shows **`Kamera nur auf dem Handy`** + file/PDF-eBon upload button; **NO** video preview, **NO** shutter circle, **NO** `HD-Kamera` button, **NO** webcam prompt.
- [ ] **PC inside `Handy` preview → `Barcode`, `Gerät`, `Produktfoto` modals:** Live camera stays disabled; only file upload / manual EAN entry appear.
- [ ] **Real Smartphone (HTTPS `https://sparkueche.local` PWA):** Opening `Kamera` tab shows shutter & **`Live-Vorschau starten`**; tapping it opens rear camera with portrait alignment overlay; `Barcode` scanner reads a real German EAN-13 item cleanly.
- [ ] **Real Smartphone guided receipt scan:** Test photographing a real German supermarket receipt (e.g., long Edeka/Lidl/Rewe bon) and check uncertain-row flagging during review.

### E. Error Recovery & Safety Nets
- [ ] **Undo / Redo:** Consume `−1` egg, delete `Bananen`, then click **`Rückgängig`** twice → both restore accurately; **`Wiederholen`** reapplies them.
- [ ] **Bulk delete confirmation:** Toggle **`Mehrfachauswahl`**, select 2 items, click delete → requires a 2nd confirmation click (`Wirklich löschen?`) and cancels cleanly when exiting bulk selection.
- [ ] **Admin/data isolation:** Confirm `testkonto` changes do **not** affect your real household account or admin settings.

---

## Agent Handoff Notes

### What Was Completed in Area 1 (Ready for Server Deploy)
- **Strict unit rules:** `src/lib/unitStandards.ts` (+ `.test.ts`), `knolle`/`zehe`/`kopf` added to `src/lib/types.ts`, `src/lib/catalogs.ts`, `src/lib/stock.ts` (`1 Knolle = 10 Zehen`, garlic presets), `src/lib/seedData.ts` (all 14 recipe garlic lines fixed), `src/components/InventoryStockEditor.tsx`, `src/components/QuickOpenDeductBar.tsx`, `src/components/ReceiptReviewModal.tsx`, `src/views/InventoryTab.tsx`.
- **Product images & cropping:** `src/components/ProductGlyph.tsx` (`Bild ändern` in lightbox, uncropped `object-contain` matte frame `#F6F3F6`, honest `Studio-Platzhalterfoto` label) and `src/lib/productPhotoFinder.ts` (sharp `image_front_url`, Open Products Facts host for household items, stronger DACH bias).
  - *Legal note:* Free legal EAN-indexed sources are **Open Food Facts DE**, **Open Beauty Facts DE**, **Open Products Facts**, and **Wikimedia Commons**. Do **not** scrape REWE/Edeka/Lidl/Aldi/Rossmann CDN images (copyrighted, no official free public API).
- **Phone-only camera enforcement:** `src/lib/deviceCapabilities.ts` (+ `.test.ts`) wired into `src/views/MobileView.tsx`, `src/components/BarcodeScannerModal.tsx`, `src/components/ApplianceIdentifyModal.tsx`, and `src/components/ProductPhotoShoppingModal.tsx`.
- **German household test user:** `sparkueche/scripts/create_test_account.py` & `src/lib/budgetTestAccount.ts` expanded with realistic everyday German staples, liquids, head salad, herbs, condiments, drinks, freezer items, household/drugstore products, and 2 flagged `Lidl Test-Bon` rows (`Knoblauch 1 Stk.`, `Salatgurke ""`).
- **Automated checks before deploy:** `215/215` frontend unit tests passing (`npx --yes tsx --test src/lib/*.test.ts`), `npm run build` + `tsc --noEmit` passing, Playwright verified desktop `Vorrat` + lightbox + `?view=mobile` PC no-camera mode (0 console errors, 0 horizontal overflow).

### When the User Confirms Area 1 Passed
1. Mark all confirmed boxes `[x]` above.
2. Change Area 1 status to `CONFIRMED` and Area 2 (`Einkauf & Wochenplan`) to `IN_PROGRESS`.
3. Only then begin Area 2 work (including the friend's suggestion: recipe-first shopping list with perishable reuse/substitution reasoning).
