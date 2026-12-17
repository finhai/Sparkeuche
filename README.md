# SparKüche

**SparKüche** is a local-first kitchen, pantry, grocery deals, meal planning, and monthly budget manager tailored for German supermarkets (**Aldi Süd / Aldi Nord**, **Lidl**, **Rewe**, **Edeka**, **Penny**, **Kaufland**, **dm**, **Go Asia**, and custom flyer URLs).

It runs as a responsive **React + TypeScript + Vite PWA** with dedicated **Desktop (`PC-Ansicht`)** and **Mobile (`Handy-Modus`)** layouts, 4 switchable themes (**Dark Bordeaux**, **Nachtblau**, **Tannengrün**, **Tageslicht**), an interactive 5-step onboarding wizard (**Ersteinrichtung**), optional local/cloud sync, and a companion self-hosted **FastAPI + Ollama** backend (`sparkueche/`).

---

## Key Features

- **5-Step Intro Setup (`Ersteinrichtung`)**: Configure theme, density, photo privacy mode, postal code (`Aldi Süd / Aldi Nord` auto-detection), supermarkets, dietary style, dislikes, kitchen appliances, storage capacity, and monthly budgets before adaptive taste learning begins.
- **Smart Pantry & Stock Tracking (`Vorrat`)**:
  - Tracks sealed packs and opened containers independently (FIFO expiry tracking).
  - Unpacks multipacks (`3×200 g`, `6×1,25 l`) into individual units and supports direct count-based deduction (`10 Stk.`, `8 Scheiben`, `65 Tabs`) when opening packages.
  - Respects condiments, sauces, oils, pastes, and spices with fine dosing (`−1 TL`, `−1 EL`, `−2 g / −5 g`, `−5 % / −10 %`, `1–100 %` sliders) instead of coarse quarter-pack drops.
  - Built-in **78 local studio product photos**, custom photo uploads, permanent local product catalog (`Katalog`), and barcode lookup (`@zxing/browser`).
- **Receipt, Product & Flyer Scan (`Kamera` & `Inbox`)**: Privacy-first camera studio (live preview only on tap), blue thermal-paper contrast mode (`Kontrast-Bon`), local **0% AI** digital **eBon** parser, and review inbox before committing items or expenses.
- **Weekly Deals & Unit-Price Comparison (`Angebote`)**: Normalized base prices (`€/kg`, `€/l`, `€/WL`, `€/Stk.`), `Bester Grundpreis` badges, custom stores, manual deals, category toggles, and permanent keyword/topic exclusions.
- **Meal Planning & Reste-Retter (`Kochen` & `Wochenplan`)**: Pantry-first rescue recipes (`Reste-Retter`), interactive step-by-step **Kochmodus** with countdown timer and screen **Wake-Lock**, follow-up Q&A, 7-day planner with basket comparison (`Korb- & Sparvergleich`), and batch-freezer calendar (`.ics` / WebCal sync).
- **Month-Isolated Budgeting & Savings (`Budget`)**: Per-category monthly pacing, Q1–Q4 quarterly breakdowns, savings ledger (`Spar-Bilanz`), discreet amount masking, and full JSON/CSV backup & restore.
- **Full Desktop & Mobile Parity**: Switch anytime between **PC-Ansicht** and **Handy-Modus**, or link devices via QR/pairing code (`Geräte & Sync`).

---

## Quick Start (Web & Development)

### Prerequisites

- **Node.js ≥ 20** and **npm**

### Install & Run Locally

```bash
npm install
npm run dev
```

The development server runs at `http://localhost:3000`.

### Build, Type-Check & Test

```bash
# TypeScript check
npm run lint

# Run domain, stock, receipt, analytics, offer-fetcher & stress unit tests
npx tsx --test src/lib/*.test.ts src/server/*.test.ts

# Production build (Vite + bundled Express server)
npm run build
npm start
```

For **home-server deployment** with FastAPI, SQLite WAL backups, Caddy TLS, and local Ollama models, see [`MIGRATION.md`](./MIGRATION.md) and [`sparkueche/`](./sparkueche/).

---

## Project Structure

```text
├── src/
│   ├── components/         # Modals, ProductGlyph, InventoryStockEditor, QuickOpenDeductBar, IntroSetupModal
│   ├── lib/                # Domain logic, FIFO stock & condiment dosing, receipt parser, analytics, tests
│   ├── views/              # Desktop tabs (Home, Inventory, Inbox, Cooking, Offers, WeekPlan, Calendar, Budget, Settings) & MobileView
│   ├── App.tsx             # Main app state, desktop/mobile shell & sync orchestration
│   └── index.css           # Tailwind CSS v4 & multi-theme variables
├── public/
│   └── product-photos/     # 78 local studio product images & PWA icons
├── docs/
│   ├── BENUTZERHANDBUCH_DESKTOP.md  # Ausführliches Desktop-Handbuch (Deutsch)
│   ├── BENUTZERHANDBUCH_MOBIL.md    # Ausführliches Handy-Modus-Handbuch (Deutsch)
│   └── screenshots/                 # Desktop, mobile, setup-wizard & theme screenshots
├── server.ts               # Express + Vite middleware / production server
├── sparkueche/             # Self-hosted FastAPI + SQLite + Ollama backend & systemd/Caddy configs
├── guide.md                # Full illustrated User & First-Setup Guide (English)
├── AGENTS.md               # Canonical home-server directory layout & agent context
├── ROADMAP.md              # Project roadmap & release milestones
└── MIGRATION.md            # Self-hosted Linux server update & migration guide
```

---

## Documentation

- **[Server Layout & Agent Context (`AGENTS.md`)](./AGENTS.md)** — Canonical server paths (`~/Sparkueche-src` vs. `/home/faule/Sparkueche` vs. `/home/faule/Sparkueche_backups`), update flow, and relocation checklist.
- **[Benutzerhandbuch Desktop (`docs/BENUTZERHANDBUCH_DESKTOP.md`)](./docs/BENUTZERHANDBUCH_DESKTOP.md)** — Vollständige deutsche Anleitung für die `PC-Ansicht` (Ersteinrichtung, alle 9 Tabs, Live-Wochenplan, Anlass-Regeln, Backups & Sync).
- **[Benutzerhandbuch Mobil (`docs/BENUTZERHANDBUCH_MOBIL.md`)](./docs/BENUTZERHANDBUCH_MOBIL.md)** — Vollständige deutsche Anleitung für den `Handy-Modus` (Kamera, Barcode, Wischgesten, Wake-Lock, Offline-Modus & Vollfunktions-Hub).
- **[User & First-Setup Guide (`guide.md`)](./guide.md)** — English walkthrough of the 5-step onboarding wizard, themes, device sync, Desktop tabs, and Mobile parity views.
- **[Roadmap (`ROADMAP.md`)](./ROADMAP.md)** — Completed phases (`v1.0` – `v3.0`) and remaining host deployment / optional scaling items.
- **[Server Migration Guide (`MIGRATION.md`)](./MIGRATION.md)** — Updating and operating the self-hosted `sparkueche` server instance.
