# Master Build Specification — SparKüche (100% Local Self-Hosted Kitchen & Budget System)

You are a senior full-stack Python & Linux systems engineer building **SparKüche** from the ground up directly on my self-hosted Linux server. Treat the web application, SQLite database, reverse proxy, mDNS publisher, local Ollama server + custom helper LLMs, and local SearXNG instance as **one cohesive local system** — they are interdependent parts of each other, not optional add-ons.

---

## 1. Environment & Non-Negotiable Constraints

- **Target Host:** Exclusively my local Linux server at **`192.168.2.38`** (hostname **`sparkueche.local`**, project directory **`/home/faule/Sparkueche`**, Linux user/group **`faule:faule`**).
- **Audience & Access:** Serve devices strictly on my **local network (`192.168.2.0/24`)** — desktop PCs, laptops, tablets, and phones (iOS/Android installed as a standalone PWA over LAN HTTPS).
- **100% Local-Only AI (Hard Requirement):**
  - Every LLM, vision, JSON refinement, and embedding task **MUST** run locally via **Ollama** (`http://127.0.0.1:11434`) or local loopback helper services configured in `.env`.
  - **NEVER** introduce cloud LLM SDKs or services (`@google/genai`, `google-generativeai`, OpenAI, Anthropic, Groq, OpenRouter, Gemini API keys, or paid/free online fallback endpoints).
  - Enforce this automatically with a pytest rule (`tests/test_local_only.py`) that scans all runtime `.py` files and fails if forbidden cloud references appear.
- **No Cloud Hosting or External SaaS:** Do **not** propose or integrate Firebase, Supabase, Cloud SQL, hosted auth, Vercel, Docker cloud stacks, or public internet exposure.
- **Single-UI Lightweight Architecture:**
  - Host **only one UI process**: the **Streamlit** application (`app.py`) bound to `127.0.0.1:8502` under systemd (`sparkueche.service`).
  - Do **not** run a separate always-on Node/Express server, React dev server, or duplicate FastAPI backend alongside Streamlit — every megabyte of RAM/VRAM must be preserved for Ollama (`sparkueche.service` runs under `MemoryHigh=1400M`, `MemoryMax=2G`).
  - Phone access uses Streamlit's built-in **Handy-Modus (`/?view=mobile`)**, wrapped as an installable standalone PWA via Caddy + `deploy_configs/pwa/` + a lightweight pre-start HTML head patch script.
- **Future Multi-User Readiness:** Design the LLM concurrency queue, session handling, and repository structure so adding household user accounts & authentication later (`user_id` scoping on tables + local password hashing) is clean and straightforward without re-architecting the app. Concurrent users **must never** trigger parallel Ollama calls or OOM-crash the host.
- **Language & Localization:**
  - All UI copy, prompts, categories, badges, errors, and user-facing labels must be in clear, natural **German**.
  - Default supermarket region hint: **`85635 Höhenkirchen-Siegertsbrunn / Brunnthal (Bayern, Aldi Süd)`** (configurable in `config.py`).
  - Default store priority: `("Penny", "Aldi", "Rewe", "Edeka")` with optional override via `SPARKUECHE_STORES_JSON` (`data/custom_stores.json`).

---

## 2. Integrated Server Topology & Local Helper Services

Before coding, inspect the host (`python3 --version`, `free -h`, `df -h`, `nvidia-smi`, `ollama list`, `systemctl status ollama caddy avahi-daemon`, and whether SearXNG is already listening on `127.0.0.1:8080`). Provision or integrate the following services cleanly:

### 2.1 Local AI Runtime & Paired Helper LLMs (`ollama.service` on `127.0.0.1:11434`)
SparKüche relies on **dedicated local Ollama helper models** separated by role so vision scans and structured cooking/planning stay fast and accurate within host RAM/VRAM:

- **Primary Recipe / Planning / Refinement Helper:** `ollama/sparkueche-koch`
  - Custom Ollama `Modelfile` derived from `qwen3:8b` (or `qwen3:4b` if RAM/VRAM is tighter).
  - Responsibilities: pantry-first "Reste-Retter" recipe generation, cooking Q&A follow-ups, 7-day meal plans, single-day meal plans/replans, shopping list aggregation, and ambiguous weekly-offer cleanup/categorization.
  - Tuned for strict German output, accurate metric/household unit math, equipment awareness, and valid JSON output conforming to requested schemas.
- **Primary Vision / Scanner Helper:** `ollama/sparkueche-scanner`
  - Custom Ollama `Modelfile` derived from `qwen3-vl:4b-instruct` (or a stronger installed `qwen3-vl:*` variant on the host).
  - Responsibilities: German supermarket receipt OCR + expansion of cryptic receipt abbreviations + budget splitting (cooking vs. snacks vs. other food, excluding deposit/Pfand and non-food), multi-item pantry/fridge product photos with normalized bounding boxes `[ymin, xmin, ymax, xmax]` in `0–1000` range and `is_opened` detection, and supermarket flyer screenshot/page extraction.
- **Selectable Fallback / Utility Models in `config.py`:**
  - `ollama/sparkueche-koch` (default recipe model)
  - `ollama/sparkueche-scanner` (default vision model)
  - `ollama/qwen3:8b`
  - `ollama/qwen3-vl:4b-instruct`
  - `ollama/qwen3:4b`
  - Support optional `nomic-embed-text` if semantic lookup is later enabled.
- Store reproducible `Modelfile` templates (e.g. under `deploy_configs/ollama/`) plus a small helper script to create/update `sparkueche-koch` and `sparkueche-scanner` cleanly from the installed base models without overwriting user customizations unexpectedly.
- Expose live local resource telemetry inside the Settings tab (`/api/tags`, `/api/ps`, `/proc/meminfo`, disk usage, and optional `nvidia-smi`).

### 2.2 Local Metasearch Helper (`SearXNG` on `http://127.0.0.1:8080`)
- Used strictly over loopback (`SEARXNG_URL=http://127.0.0.1:8080`, `format=json` enabled):
  1. Verifying and grounding recipe suggestions against real online recipes (`services/recipe_verifier.py`).
  2. Fallback weekly offer discovery (`services/offers/sources/searxng_llm.py`).
  3. Fallback product packaging image candidate search (`services/product_images.py`).
- If SearXNG is temporarily down or not yet started, degrade gracefully with clear logging — never crash core pantry, scanning, or recipe workflows.

### 2.3 Hardened Application Service (`deploy_configs/sparkueche.service`)
- Runs `streamlit run app.py --server.address 127.0.0.1 --server.port 8502 --server.headless true --server.fileWatcherType none --server.enableXsrfProtection true`.
- `User=faule`, `Group=faule`, `WorkingDirectory=/home/faule/Sparkueche`, `EnvironmentFile=/home/faule/Sparkueche/.env`.
- `ExecStartPre=/home/faule/Sparkueche/.venv/bin/python3 /home/faule/Sparkueche/deploy_configs/patch_streamlit_pwa.py` (idempotently injects `<link rel="manifest">`, theme color, Apple touch icon, and service-worker registration guarded by `<!-- SPARKUECHE_PWA -->` into Streamlit's static `index.html`).
- `Restart=on-failure`, `RestartSec=4`.
- Hardening & resource bounds:
  - `NoNewPrivileges=true`
  - `PrivateTmp=true`
  - `ProtectSystem=full`
  - `ReadWritePaths=/home/faule/Sparkueche`
  - `MemoryHigh=1400M`
  - `MemoryMax=2G`

### 2.4 Reverse Proxy, Local TLS & Standalone PWA (`deploy_configs/Caddyfile`)
- Serve via **`caddy.service`** using **`tls internal`** (required so mobile browsers grant rear-camera access and allow PWA installation on LAN):
  - `http://sparkueche.local, http://192.168.2.38`: serve `/caddy-root.crt` directly over HTTP (rewritten to `/var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt`) so LAN devices can easily download and trust the local root CA; permanently redirect all other traffic to `https://{host}{uri}`.
  - `https://sparkueche.local, https://192.168.2.38` (and optional compatibility ports `https://192.168.2.38:8501`, `https://192.168.2.38:8541`):
    - `/caddy-root.crt` → Caddy local root CA cert.
    - `/manifest.webmanifest` → `/var/www/sparkueche-pwa` (`Content-Type: application/manifest+json`, `start_url: "/?view=mobile"`, `display: "standalone"`, `theme_color: "#6d214f"`, `background_color: "#160d1b"`).
    - `/sw.js` → `/var/www/sparkueche-pwa` (`Cache-Control: no-cache`).
    - `/pwa-192x192.png`, `/pwa-512x512.png`, `/pwa-maskable-512x512.png`, `/apple-touch-icon.png`, `/icon.svg` → `/var/www/sparkueche-pwa`.
    - Everything else → `reverse_proxy 127.0.0.1:8502` (supporting Streamlit WebSockets natively).

### 2.5 LAN Discovery & Firewall (`avahi-daemon` + `sparkueche-mdns.service` + `ufw`)
- Publish mDNS alias cleanly via `avahi-publish -a -R sparkueche.local 192.168.2.38` (cleaning stale `sparkueche.local` entries from `/etc/avahi/hosts`).
- If `ufw` is active, restrict ingress to `SPARKUECHE_LAN_SUBNET` (default `192.168.2.0/24`): TCP `80`, TCP `443`, and UDP `5353`. Never expose port `8502`, `11434`, or `8080` to the LAN.

### 2.6 Optional Expiry Notifications (`services/expiry_notifier.py`)
- Group expiring inventory items into urgent (≤ today/tomorrow) and soon (next `days_ahead` days, default 2) and post concise German digests to `SPARKUECHE_NTFY_URL` (self-hosted/configured ntfy endpoint) when set, suitable for a systemd timer or cron job.

---

## 3. Tech Stack & Repository Layout

- **Python:** 3.11+ / 3.12+ inside `/home/faule/Sparkueche/.venv` (avoid syntax that breaks Python 3.11 compatibility).
- **Dependencies (`requirements.txt`):** `streamlit>=1.40.0`, `pydantic>=2.0.0`, `pandas>=2.0.0`, `Pillow>=10.0.0`, `pillow-heif>=0.18.0`, `httpx>=0.27.0`. Dev tools in `.venv`: `ruff`, `pytest`.
- **Lint/Test Config (`pyproject.toml`):** `ruff` targeting `py312`, `line-length = 110`, `select = ["E", "F", "W", "I", "B", "UP"]`, `ignore = ["E501", "B008"]`, excluding `data`, `.venv`, `__pycache__`. `pytest` with `testpaths = ["tests"]`, `pythonpath = ["."]`, `addopts = "-q"`.

```text
/home/faule/Sparkueche/
├── AGENTS.md                        # Concise repo guide, rules, architecture, commands (keep updated!)
├── .env.example                     # Variable names only, zero secrets
├── .gitignore                       # Never commit .env, *.db, *.sqlite*, *.crt, *.key, *.pem, models, user data
├── .streamlit/config.toml           # Headless, XSRF, CORS, 25 MB upload limit, explicit dark Bordeaux theme
├── pyproject.toml
├── requirements.txt
├── config.py                        # DB_PATH, models, location hint, stores, categories, defaults
├── schemas.py                       # Pydantic v2 schemas + defensive validators + dataclasses
├── app.py                           # Entry point, global CSS, PC vs Handy-Modus switcher, live queue banner
├── db/
│   ├── connection.py                # .env loader, SQLite WAL context manager, cached init_db(), indexes
│   ├── inventory_repo.py            # Inventory CRUD, unit/fill-tag normalization, deductions, freshness refresh
│   ├── offers_repo.py               # Weekly offers, week keys, meal plans, shopping list CRUD & dedup
│   ├── budget_repo.py               # Month-isolated expenses, limits, receipts, pacing, cooked/planned recipes, food rules
│   ├── inbox_repo.py                # Scan staging inbox (inventory & offers)
│   └── preferences_repo.py          # UI prefs, kitchen equipment map, UserPreferences
├── services/
│   ├── llm_queue.py                 # Fair FIFO queue, wait-time estimation, RAM guard, emit_progress()
│   ├── local_llm.py                 # Ollama client (streaming, <think> cleanup, retries, model-switch unload)
│   ├── bg_jobs.py                   # Lightweight background daemon job tracker
│   ├── job_progress.py              # Run-scoped live progress, queue position, ETA, JobCancelledError
│   ├── net_safety.py                # SSRF-safe HTTP helpers + confined data/ image path validation
│   ├── prompts.py                   # Centralized German prompt builders (receipt, product, flyer, rescue, planner)
│   ├── recipe_verifier.py           # Local SearXNG recipe search & URL/title grounding
│   ├── shopping_replan.py           # Batched shopping actions, auto-replan on tab leave, inject_compact_ui_css()
│   ├── ingredient_icons.py          # 128x128 transparent icon catalog, brand+container photo scorer, photo_meta.json
│   ├── product_images.py            # Upload cropping (0-1000 bbox), safe download/caching, Marktguru/SearXNG lookup
│   ├── expiry_notifier.py           # Expiring-item digest & ntfy push helper
│   ├── offer_fetcher.py             # Facade / shared helpers (keep imports lazy from local_llm.py!)
│   └── offers/
│       ├── base.py                  # Shared types, snack keywords, non-food filter
│       ├── registry.py              # Built-in + optional custom_stores.json registry
│       ├── engine.py                # Orchestrates store/weekly fetching
│       ├── refiner.py               # Deterministic dedup + JSON-batched local LLM cleanup + offer_category fallback
│       └── sources/
│           ├── marktguru.py
│           ├── penny.py
│           ├── rewe_prospekt.py
│           └── searxng_llm.py
├── ui/
│   ├── sidebar.py                   # Quick model picker, preference shortcuts, server status snippet
│   ├── mobile_view.py               # Standalone Handy-Modus (?view=mobile)
│   ├── components/
│   │   ├── back_camera.py           # Rear-camera capture component for phones
│   │   ├── inventory_list.py        # List/no-photo/table views, quick rest presets, inline editor, photo audit/clarify queue
│   │   ├── quick_rescue.py          # Reste-Retter recipe generator & follow-up Q&A UI
│   │   └── scan_inbox.py            # Shared inbox review/commit helper
│   └── tabs/
│       ├── inventory_tab.py         # Tab 1: Quick manual add + render_inventory_list()
│       ├── inbox_tab.py             # Tab 2: Receipt/product/flyer upload + staged scan inbox review
│       ├── cooking_tab.py           # Tab 3: Quick Rescue, active cooker view, planned & cooked history
│       ├── offers_tab.py            # Tab 4: Weekly offer fetch, filter by store/category, manual delete/clear
│       ├── planner_tab.py           # Tab 5: 7-day & single-day planner, detour hint, shopping list + replan bar
│       ├── budget_tab.py            # Tab 6: Strictly month-isolated budget pacing, limits, expenses, receipt archive
│       └── settings_tab.py          # Tab 7: Preferences, equipment toggles, food rules/exclusions, models, Ollama/RAM health
├── deploy_configs/
│   ├── Caddyfile
│   ├── sparkueche.service
│   ├── sparkueche-mdns.service
│   ├── patch_streamlit_pwa.py
│   ├── ollama/
│   │   ├── Modelfile.koch
│   │   └── Modelfile.scanner
│   └── pwa/
│       ├── manifest.webmanifest
│       ├── sw.js
│       └── icons (pwa-192x192.png, pwa-512x512.png, pwa-maskable-512x512.png, apple-touch-icon.png, icon.svg)
├── scripts/
│   ├── check.sh                     # Runs .venv/bin/ruff check . and .venv/bin/pytest -q
│   └── deploy_server.sh             # Full idempotent verification + PWA sync + systemd + Caddy + firewall + health check
├── tests/
│   ├── test_local_only.py
│   ├── test_smoke.py
│   └── test_llm_queue_and_icons.py
└── data/                            # Runtime/icon cache (ingredient_icons/, product_images/)
```

---

## 4. Local LLM Concurrency Queue, Streaming & Overload Protection

This is critical both for single-user stability on constrained hardware and for future multi-user support:

1. **Central FIFO Queue (`services/llm_queue.py`):**
   - Protect all Ollama execution with a thread-safe `threading.Condition` FIFO queue via context manager `acquire_llm_slot(task_label, model_name, user_label="Lokal", min_ram_mb=None, max_wait_s=None, progress_cb=None, cancel_check=None)`.
   - Configurable env vars:
     - `SPARKUECHE_MAX_LLM_QUEUE` (default `8`) — reject overflow immediately with a friendly German message showing queue depth and estimated wait.
     - `SPARKUECHE_LLM_QUEUE_WAIT_S` (default `240`) — raise `TimeoutError` if exceeded.
     - `SPARKUECHE_LLM_COOLDOWN_S` (default `0.5`) — brief recovery gap between jobs.
     - `SPARKUECHE_MIN_LLM_RAM_MB` (default `900`) — check `/proc/meminfo` `MemAvailable` **after** acquiring the slot; if low, poll for up to 4 seconds (honoring `cancel_check`) in case Ollama is unloading the previous model, otherwise abort cleanly with a German server-protection error.
   - Maintain rolling per-task-kind duration histories (`vision`, `recipe`, `refine`, `default`, `maxlen=12`) with sensible cold-start defaults (`24s`, `22s`, `10s`, `16s`) to compute live **1-based queue position** and **`estimated_wait_s`**.
   - While queued, immediately emit an initial progress update and refresh periodically (~1.2s), polling `cancel_check()` (~0.4s step) and removing the ticket cleanly on `JobCancelledError` or exception.
   - Export `get_llm_queue_status()` returning `busy`, `active` (task label, model, user label, elapsed/estimated/remaining seconds), `waiting_count`, `max_queue`, `waiting` list, `total_estimated_wait_s`, and `avg_durations_s`.
   - Export `emit_progress(progress_cb, message="", **kwargs)` that inspects the callback signature so both `Callable[[str], None]` and `lambda **kw: ...` callbacks work without ever raising `TypeError`.

2. **Ollama Client (`services/local_llm.py`):**
   - Always route requests through `acquire_llm_slot(...)` with descriptive German `task_label` values (e.g. `"Kassenbon-Scan"`, `"Produktfoto-Scan"`, `"Prospekt-Scan"`, `"Reste-Retter Rezepte"`, `"Koch-Rückfrage"`, `"7-Tage-Wochenplan"`, `"Tag neu planen"`, `"Angebots-Bereinigung"`).
   - Default `num_ctx` from `SPARKUECHE_OLLAMA_CTX` (default `8192`) and `keep_alive` from `SPARKUECHE_OLLAMA_KEEP_ALIVE` (default `"5m"`).
   - When switching between distinct Ollama models (`slot.previous_model != current_model`) and `MemAvailable < 2600 MB`, issue a best-effort unload (`POST /api/generate` with `keep_alive: 0`).
   - Stream `/api/chat` chunks so cancellation interrupts mid-generation (`JobCancelledError`) and progress emits throttled `live_chars`, `live_snippet`, and `active_model`.
   - Resize/EXIF-transpose uploaded images (supporting PNG, JPG, WEBP, and HEIC/HEIF via `pillow-heif`) down to max side `1400 px` JPEG before base64 encoding.
   - Strip `<think>...</think>` reasoning blocks, extract JSON objects/arrays safely from fenced code blocks, validate with Pydantic v2, and track `self.last_used_model` cleanly in `LocalKitchenClient.__init__`.
   - Keep any import of `services.offer_fetcher` **lazy inside functions** to prevent circular imports.

3. **Live Background Banner (`app.py`):**
   - Render a lightweight `@st.fragment(run_every=3)` banner directly below the navigation bar showing active background jobs, active local Ollama task & model, elapsed/remaining time, queue depth (`waiting/max`), and estimated wait time for a newly submitted request.

---

## 5. Domain Defaults, SQLite Schema & Validation

### 5.1 Fixed Domain Constants (`config.py`)
- **Urgency Statuses:** `("🔴 Kritisch (1-2 Tage)", "🟡 Bald (diese Woche)", "🟢 Vorrat (haltbar)")`
- **Inventory Categories:** `"Frisch & Gemüse"`, `"Kühlung (Milch/Fleisch/Tofu)"`, `"Asia / Spezial"`, `"Trocken & Konserven"`, `"Snacks & Süßes"`, `"Getränke"`, `"Tiefkühl"`, `"Backwaren & Sonstiges"`
- **Budget Categories & Monthly Defaults:**
  - `"🍳 Kochen & Grundnahrungsmittel"`: `220.0` €
  - `"🍿 Snacks, Süßes & Getränke"`: `40.0` €
  - `"🥡 Auswärts / Bäcker / Sonstiges"`: `40.0` €
- **Kitchen Equipment Map:** Herd/Kochplatten, Großer Kochtopf, Bratpfanne, Scharfes Messer & Schneidebrett, Wasserkocher, Sieb/Nudelsieb (default `True`); Backofen, Mikrowelle, Küchenwaage *(if off: output amounts in EL/Tassen)*, Messbecher, Sparschäler/Reibe, Pürierstab/Standmixer, Wok, Reiskocher, Heißluftfritteuse (Airfryer), Auflaufform (default `False`).
- **Diets:** `"Alles (ausgewogen & günstig)"`, `"Vegetarisch"`, `"Vegan"`, `"High-Protein / Sport"`.
- **Cuisines:** `"Deutsch / Hausmannskost"`, `"Asiatisch"`, `"Mediterran / Italienisch"`, `"Schnelle Feierabendküche (< 25 Min)"`, `"One-Pot / Pfannengerichte"`, `"Meal-Prep geeignet"`.

### 5.2 SQLite Storage (`db/connection.py`)
- File: `spar_kueche.db` (WAL mode, `PRAGMA busy_timeout = 10000`, `PRAGMA synchronous = NORMAL`).
- Cache schema DDL initialization per resolved `DB_PATH` (`_SCHEMA_INIT_PATHS: set[str]`) so `CREATE TABLE`/`ALTER TABLE` do not re-run on every Streamlit rerun while still supporting isolated temporary DB paths in tests.
- Throttle `refresh_freshness_statuses()` to at most once every 600 seconds.
- Tables:
  1. `inventory` (`id`, `name`, `quantity`, `amount`, `category`, `status`, `shelf_life_days`, `expires_at`, `image_url`, `added_at`)
  2. `offers` (`id`, `store`, `product`, `price`, `unit`, `base_price`, `valid_until`, `offer_category`, `image_url`, `week_key`, `created_at`)
  3. `meal_plans` (`id`, `plan_text`, `structured_json`, `created_at`)
  4. `equipment` (`name` PK, `available`)
  5. `expenses` (`id`, `source`, `amount_eur`, `budget_category`, `note`, `spent_at`)
  6. `budget_limits` (`category` PK, `monthly_limit`)
  7. `user_preferences` (`key` PK, `value`)
  8. `scan_inbox` (`id`, `scan_type`, `source_label`, `payload_json`, `cooking_total_eur`, `snacks_total_eur`, `other_food_total_eur`, `excluded_note`, `created_at`)
  9. `cooked_recipes` (`id`, `title`, `source_url`, `used_ingredients_json`, `notes`, `prep_time`, `servings`, `ingredients_json`, `steps_json`, `equipment_notes`, `original_recipe_json`, `cooked_at`)
  10. `planned_recipes` (`id`, `title`, `source_url`, `cook_date`, `priority`, `prep_time`, `servings`, `used_ingredients`, `missing_ingredients`, `notes`, `ingredients_json`, `steps_json`, `equipment_notes`, `original_recipe_json`, `created_at`)
  11. `receipts` (`id`, `source_label`, `items_json`, `cooking_total_eur`, `snacks_total_eur`, `other_food_total_eur`, `excluded_note`, `scanned_at`)
  12. `shopping_list` (`id`, `item`, `base_item`, `store`, `category`, `offer_store`, `offer_product`, `offer_price`, `image_url`, `checked`, `created_at`)
  13. `excluded_items` (`id`, `item_name`, `mode`, `snooze_until`, `max_per_week`, `created_at`)
- Indexes on `inventory(status, expires_at)`, `expenses(spent_at)`, `offers(store, week_key)`, and `planned_recipes(cook_date)`.

### 5.3 Pydantic v2 Schemas (`schemas.py`)
Define `ExtractedOffer`, `OfferList`, `ScannedFoodItem`, `ReceiptScanResult`, `ProductScanResult`, `RecipeIngredientMatch` (`status`: `vorrat | ersetzt | fehlt | optional_weggelassen`), `StructuredRecipeCard`, `StructuredRecipeList` (including optional `two_meal_combo` + `combo_explanation`), `StructuredMealDay`, `StructuredMealPlan`, plus frozen dataclasses `AppSettings`, `UserPreferences`, and `GroundedRecipeResult`. Include defensive `before` field validators to handle `None`, German decimal commas (`"1,99 €"` → `1.99`), and synonym normalization for `status` and `offer_category`.

---

## 6. Core Functional Requirements

1. **Navigation & Modes (`app.py`):**
   - PC view with persistent query-param-backed `st.segmented_control` across 7 tabs:
     1. `🧊 1. Vorrat`
     2. `📥 2. Inbox & Scan` (display live badge count when items wait in inbox)
     3. `🍳 3. Kochen & Historie`
     4. `🏷️ 4. Angebote`
     5. `📅 5. Wochenplan`
     6. `💶 6. Budget & Bons`
     7. `⚙️ 7. Einstellungen`
   - Top header switcher between `🖥️ PC-Ansicht` and `📱 Handy-Modus` (auto-selected when `?view=mobile`) plus manual `🔄 Sync` button.
   - `ui/mobile_view.py`: streamlined phone UI for rear-camera multi-photo capture (receipts including overlapping shots for long receipts, 1–4 pantry products with automatic bbox crop, flyer screenshots), sending results to the shared scan inbox, checking off the store-grouped shopping list (with batched replan trigger), and viewing the active recipe while cooking.

2. **Inventory Precision (`db/inventory_repo.py`, `ui/components/inventory_list.py`):**
   - Three views saved via UI prefs: `🖼️ Mini-Fotos`, `📋 Ohne Fotos`, and `📊 Tabelle` (bulk `st.data_editor` saving only changed/deleted rows).
   - Filters for urgency, category, search text, and 8 sort options (urgency, expiry asc/desc, name A→Z/Z→A, category, newest, quantity).
   - Smart unit & amount normalization without duplicate fill-level tags (`voll`, `¾ voll`, `½ voll`, `¼ voll`, `kleiner Rest`).
   - Quick row actions: consume one (`➖`), mark opened (`🔓`), inline editor with unit-aware deduction presets (`−50 g`, `−100 g`, `−250 g`, `¾/½/¼ Rest`, or fill tags for jars/bottles), product photo picker (`🖼️`), and delete (`🗑️`).
   - Cleanup banner offering dry-run preview & one-click normalization + exact duplicate merging, plus an expander cross-checking duplicate product names against recent archived receipts.
   - Automatic expiry freshness calculation and clear badges (`🔥 heute`, `🔥 morgen`, `⏳ noch X Tage`, `📅 noch X Tage`, `📅 YYYY-MM-DD (X T.)`).

3. **Accurate Product Photos & Ingredient Icons (`services/ingredient_icons.py`, `services/product_images.py`):**
   - Cache icons locally as `128×128` RGBA transparent PNGs (`*_v5.png`), automatically flood-fill removing opaque near-white outer borders.
   - Track verification & metadata in `data/ingredient_icons/photo_meta.json`, resolving stale absolute paths safely via `_ICON_DIR / Path(raw_path).name`.
   - **Brand- & container-aware candidate scoring (critical accuracy rule):**
     - Do **not** strip distinctive brands or container nouns into generic stopwords.
     - Detect container kinds (`tube`, `can`/`dose`/`tin`/`konserve`, `jar`/`glas`, `bottle`/`flasche`/`tetrapak`, `cup`/`becher`, `bag`/`packung`/`beutel`/`netz`).
     - Default expected container to `"tube"` for products like `Tomatenmark` (unless `"Dose"` is explicitly specified) and `Wasabi`.
     - If the query contains a known brand (e.g. `San Fabio`, `Develey`, `Kania`, `Alnatura`, `Mutti`, `Heinz`, `Oro`, `Thomy`, `S&B`, etc.), penalize candidates missing that brand (and reject competing brands like `Heinz` when searching `San Fabio`).
     - Heavily penalize container conflicts and liquid tomato mismatches (`passata`, `passiert`, `dosentomaten`, `geschält`, `tomato puree`, `polpa`, or cans ≥ 350 g when expecting a tube).
     - Only auto-verify downloaded product photos when `score >= 0.78` **and** zero brand/container conflict exists.
   - Protect `tomato_paste` with a built-in squeeze-tube icon (never overwrite it with a canned `Tomato Puree` photo during icon regeneration).
   - Order compound-word rules in `resolve_ingredient_icon_key()` strictly before base ingredients (e.g. `Tomatenmark (Dose)` → `tomato_can`; `Tomatenmark` → `tomato_paste`; `Tomatensauce`/`Nudelsauce`/`Bolognese`/`Sugo` → `sauce_pot`; `Chiliöl`/`Knoblauchöl`/`Kräuteröl` → `oil`; `Paprikapulver`/`Knoblauchpulver`/`Chilipulver`/`Chiliflocken`/`Currypulver` → `salt`; `Frischkäse`/`Hüttenkäse`/`Ricotta`/`Mascarpone` → `cream_dairy`; `Erdnussbutter`/`Erdnussmus` → `nuts`).
   - Query OpenFoodFacts Germany with `countries_tags_en=germany`, `lc=de`, and `fields=product_name,brands,packaging_tags,quantity,image_front_small_url,image_front_url`, plus current offer DB, Marktguru (filtered for container compatibility), and local SearXNG fallback (never auto-verified).
   - **Surface** the photo-audit banner & interactive clarification queue (with custom query refinement, 4-column candidate chooser, "Aktuelles Foto passt" verification button, and custom photo upload with white-bg stripping) **directly above the inventory list** whenever missing, outdated, or unverified branded items exist — do not hide it inside a collapsed expander.

4. **Weekly Offers Pipeline (`services/offers/`):**
   - Modular fetcher supporting Marktguru, Penny, REWE flyer pages (`SPARKUECHE_MAX_FLYER_PAGES`, default `8`), and SearXNG+LLM fallback.
   - Filter obvious non-food items deterministically, track `week_key`, and respect snack inclusion toggles.
   - In `refiner.py`, deduplicate deterministically, send only ambiguous items (capped by `SPARKUECHE_MAX_REFINE_ITEMS`, default `24`) to `ollama_chat_json` as clean `json.dumps(..., ensure_ascii=False)` batches (size `10`, `task_label="Angebots-Bereinigung"`), preserve original `store`/`valid_until` metadata on merge, and always derive `offer_category` (`"Kochen"` vs `"Snacks & Getränke"`) if the model omits or corrupts it.

5. **Cooking, Quick Rescue & Weekly Planning:**
   - **Reste-Retter (`ui/components/quick_rescue.py`):** prioritize `🔴 Kritisch` and `🟡 Bald` pantry items, honor equipment flags, diet, cuisines, dislikes, and active `excluded_items` (snoozed or weekly-capped). Offer an optional 2-meal combo when urgent items do not belong in one dish, plus grounded source links via `recipe_verifier.py` and follow-up Q&A.
   - **Cooking & History (`ui/tabs/cooking_tab.py`):** save planned recipes with cook date/priority, open a clean step-by-step cooker mode, apply structured ingredient deductions back to `inventory` (`apply_recipe_pantry_updates`), log cooked history, and allow one-click requeueing.
   - **7-Day & Single-Day Planner (`ui/tabs/planner_tab.py`, `services/shopping_replan.py`):** combine inventory + fetched weekly offers + budget pacing + food rules; include a brief `detour_recommendation` (whether driving to Aldi/Rewe in Brunnthal pays off vs. buying locally); build a deduplicated, store-grouped shopping list excluding pantry items and non-buyables (e.g. tap water); support queued shopping-list changes (`keep`/remove/already-have/exclude) with batch save & automatic replan on tab leave.

6. **Strictly Month-Isolated Budgeting (`db/budget_repo.py`, `ui/tabs/budget_tab.py`):**
   - Never silently roll over receipts or expenses across month boundaries.
   - Track editable monthly limits per budget category, archived receipts (with itemized JSON & cooking/snacks/other totals), manual expenses, monthly pacing (`month_limit`, `monthly_limit`, `month_spent`, `month_remaining`, `days_in_month`, `days_remaining`, `weeks_remaining`, `weekly_target`), and cross-month week budget splitting for the planner.

---

## 7. UI/UX, Contrast & Readability Standards

- Define an explicit high-contrast dark Bordeaux-Plum `[theme]` in `.streamlit/config.toml` so browser/OS light-mode preferences never wash out text:
  ```toml
  [theme]
  base = "dark"
  primaryColor = "#C94B82"
  backgroundColor = "#120F14"
  secondaryBackgroundColor = "#1D1620"
  textColor = "#F5EFF3"
  ```
- In `inject_compact_ui_css()` (`services/shopping_replan.py`) and `inventory_list.py`, use `var(--text-color, ...)` and balanced tinted borders rather than fragile raw white-on-transparent styles.
- Keep desktop layout centered with `max-width: 1320px`, disable jarring stale-element fade/animation flicker on tab switch, add clean Unicode `▸`/`▾` expander indicators (hiding raw Material icon ligature text that breaks in Brave/strict browsers), render inventory thumbnails at **`38×38 px` with `object-fit: contain; padding: 2px;`** inside subtle rounded frames so tall items like tubes and bottles are never cropped, keep comfortable touch/click heights (`1.95rem–2.15rem`), crisp caption opacity (`0.90`), and responsive flex-wrap below `820px`.

---

## 8. Security & Hygiene

- Route **every** external HTTP request through `services/net_safety.py`:
  - `validate_public_http_url(url)` — allow only `http`/`https`, resolve DNS, and reject private, loopback, link-local, multicast, reserved, unspecified IPs, `localhost`, and `*.local`.
  - `safe_get(url, *, headers=None, timeout=10.0, allow_private=False, max_bytes=8*1024*1024)` — validate every redirect hop (max 4) and stream-enforce `max_bytes`. Pass `allow_private=True` **exclusively** for configured loopback helper URLs (e.g. local SearXNG).
  - `safe_http_get_bytes(url, ...)` — public-only image/asset downloader returning `(bytes, final_url) | None`.
  - `is_confined_data_image_path(raw_path)` — verify every rendered local image path resolves inside `data/` with an allowed image extension (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`).
- Escape all interpolated user text in any `st.html(...)` fragment using `html.escape(..., quote=True)`.
- Use parameterized SQL queries exclusively.
- Never commit `.env`, `*.db`, `*.sqlite*`, `*.crt`, `*.key`, `*.pem`, model weights, or personal receipt/inventory images.

---

## 9. Environment Variables (`.env.example`, values left blank)

- `OLLAMA_BASE_URL` (default `http://127.0.0.1:11434`)
- `OLLAMA_RECIPE_MODEL` / `SPARKUECHE_RECIPE_MODEL` (default `ollama/sparkueche-koch`)
- `OLLAMA_VISION_MODEL` / `SPARKUECHE_VISION_MODEL` (default `ollama/sparkueche-scanner`)
- `SPARKUECHE_OLLAMA_CTX` (default `8192`)
- `SPARKUECHE_OLLAMA_KEEP_ALIVE` (default `5m`)
- `SPARKUECHE_MAX_LLM_QUEUE` (default `8`)
- `SPARKUECHE_LLM_QUEUE_WAIT_S` (default `240`)
- `SPARKUECHE_LLM_COOLDOWN_S` (default `0.5`)
- `SPARKUECHE_MIN_LLM_RAM_MB` (default `900`)
- `SEARXNG_URL` (default `http://127.0.0.1:8080`)
- `SPARKUECHE_LOCAL_ONLY` (default `1`)
- `SPARKUECHE_MAX_FLYER_PAGES` (default `8`)
- `SPARKUECHE_MAX_REFINE_ITEMS` (default `24`)
- `SPARKUECHE_STORES_JSON` (default `data/custom_stores.json`)
- `SPARKUECHE_NTFY_URL` (optional)
- `SPARKUECHE_LAN_SUBNET` (default `192.168.2.0/24`)

---

## 10. Verification & Deployment Deliverables

1. Write tests covering:
   - `test_local_only.py`: all configured models start with `ollama/`, no `api_key` field on `AppSettings`, think-block/JSON stripping works, and zero forbidden cloud LLM references exist anywhere in runtime Python code.
   - `test_smoke.py`: core config, schema validators (comma prices, status/category coercion), and fresh temporary SQLite `init_db()` (including idempotent repeat call).
   - `test_llm_queue_and_icons.py`: FIFO serialization and live wait status, overflow rejection, cancellation while queued (`JobCancelledError`), dual-signature `emit_progress`, German compound icon rules (`San Fabio Tomatenmark` → `tomato_paste`, `Tomatenmark (Dose)` → `tomato_can`, `Frischkäse` → `cream_dairy`, `Erdnussbutter` → `nuts`, `Paprikapulver` → `salt`, `Tomatensauce` → `sauce_pot`, `Chiliöl` → `oil`), brand/container candidate scoring rejecting canned `Heinz Tomato Puree` / passata for `San Fabio Tomatenmark`, `refiner._derive_offer_category`, and `calculate_budget_pacing`.
2. Provide `scripts/check.sh` and an idempotent `scripts/deploy_server.sh` that:
   1. Runs `.venv/bin/ruff check .` (must pass with 0 errors) and `.venv/bin/pytest -q` (must pass).
   2. Copies PWA manifest, service worker, and icons into `/var/www/sparkueche-pwa` with proper permissions.
   3. Installs/reloads `sparkueche.service` and `sparkueche-mdns.service`, ensures `avahi-daemon`, `sparkueche-mdns`, and `sparkueche` are enabled/running, and keeps any unused API unit disabled.
   4. Validates and reloads `/etc/caddy/Caddyfile`.
   5. Applies LAN-only `ufw` rules if `ufw` is active.
   6. Restarts `sparkueche`, prints active status for `sparkueche`, `caddy`, `avahi-daemon`, `sparkueche-mdns`, and `ollama`, and verifies `http://127.0.0.1:8502/_stcore/health`.

---

## 11. Build & Collaboration Workflow

Work cleanly in phases and wait for nothing unless you hit a real blocker (e.g. missing sudo rights or absent base Ollama weights):
1. **Host Audit:** Inspect `/home/faule/Sparkueche`, Python version, RAM/GPU, Ollama models, and SearXNG status; report findings concisely.
2. **Core Foundation:** Create config, schemas, `net_safety.py`, SQLite layer + repositories, and Ollama helper `Modelfile`s (`sparkueche-koch`, `sparkueche-scanner`).
3. **Local AI & Services:** Build `llm_queue.py`, `job_progress.py`, `bg_jobs.py`, `local_llm.py`, `prompts.py`, `recipe_verifier.py`, `ingredient_icons.py`, `product_images.py`, `offers/*`, `shopping_replan.py`, and `expiry_notifier.py`.
4. **UI (Desktop + Mobile PWA):** Build `.streamlit/config.toml`, `app.py`, `ui/sidebar.py`, `ui/mobile_view.py`, `ui/components/*`, and all 7 desktop tabs with crisp high-contrast styling.
5. **Deploy Configs, Tests & Verification:** Add `deploy_configs/*`, `scripts/*`, `AGENTS.md`, and `tests/*`. Run `scripts/check.sh`, fix any issues, and run `./scripts/deploy_server.sh` (or output the exact short command if sudo approval is needed).

Keep responses concise, commands short, prefer reusable scripts in `scripts/` over long inline terminal patches, and update `AGENTS.md` whenever architecture or helper services change.
