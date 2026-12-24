# SparKüche — Repository & Server Context

> **Active QA / Migration Gate:** Always read [`PHASE_TRACKER.md`](./PHASE_TRACKER.md) before starting work. Do **not** move past the current phase until the user explicitly confirms its manual server checklist passed.

This repository (`finhai/Sparkeuche`) contains **both** the React/Vite PWA frontend at the repo root (`package.json`, `src/`, `public/`) and the self-hosted Python FastAPI + SQLite + Ollama backend under `sparkueche/`.

## Canonical Local Server Directory Layout (`sparkueche.local` / `192.168.2.38`)

Always keep the **Git source checkout** and the **live systemd runtime directory** strictly separated:

| Path on Server | Role | Safe to overwrite / delete? |
| :--- | :--- | :--- |
| **`/home/faule/Sparkueche-src`** (`~/Sparkueche-src`) | Clean Git clone of `finhai/Sparkeuche` (`main`), frontend build workspace (`node_modules/`, `npm run build:server`) | **Yes** (`git pull --ff-only`, build artifacts) |
| **`/home/faule/Sparkueche`** (`~/Sparkueche`) | **Live `systemd` runtime directory** (`server_app.py`, `.venv/`, `.env`, `spar_kueche.db`, `data/`, `frontend_dist/`) | **Never `git clone` here or delete blindly.** Synced exclusively via `migrate_to_local_server.sh` (`rsync --delete` with excludes for DB, `.env`, `.venv/`, `data/`) |
| **`/home/faule/Sparkueche_backups`** (`~/Sparkueche_backups`) | Automated daily (`03:15`) & pre-deploy gzipped SQLite WAL backups (`spar_kueche_*.db.gz`, 14-day retention) | **Never delete** (managed by `scripts/backup_db.py`) |
| **`/var/www/sparkueche-pwa`** | Static PWA assets served by Caddy (`manifest.webmanifest`, `sw.js`, icons) | Managed automatically by `sparkueche/scripts/deploy_server.sh` |

## Standard Server Update Workflow

Run updates from **`~/Sparkueche-src`**, never directly inside `~/Sparkueche`:

```bash
cd ~/Sparkueche-src
bash ./scripts/migrate_to_local_server.sh --pull
```

This builds `sparkueche/frontend_dist`, creates a pre-deploy WAL backup in `~/Sparkueche_backups`, syncs code to `/home/faule/Sparkueche` (preserving `.env`, `.venv/`, `spar_kueche.db*`, `data/`), runs `ruff` + `pytest`, updates Caddy/systemd, and restarts `sparkueche.service`.

## Changing Where the Project Lives (If Relocating)

If `/home/faule/Sparkueche` or `/home/faule/Sparkueche_backups` is ever moved to another path, update all hardcoded references together:
- `sparkueche/deploy_configs/sparkueche.service` (`WorkingDirectory`, `Environment=HOME`, `EnvironmentFile`, `ExecStart`, `BindPaths`)
- `sparkueche/deploy_configs/systemd/sparkueche-{backup,offers,expiry}.service` (`WorkingDirectory`, `PYTHONPATH`, `EnvironmentFile`, `ExecStart`)
- `scripts/migrate_to_local_server.sh` (`TARGET_DIR`)
- `sparkueche/scripts/update_server.sh` (`SPARKUECHE_SRC_DIR`)
- `sparkueche/.env.example` & `/home/faule/Sparkueche/.env` (`SPARKUECHE_BACKUP_DIR`)

## Core Architecture & Safety Rules

- See [`sparkueche/AGENTS.md`](./sparkueche/AGENTS.md) for backend security rules (local-only Ollama/SearXNG, Fair-Queuing, Invite-Only + TOTP 2FA, SQLite tenant isolation, systemd timers).
- See [`MIGRATION.md`](./MIGRATION.md) for full server setup, troubleshooting, and WAL rollback instructions.
