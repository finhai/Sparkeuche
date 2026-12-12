""".env-Loader, SQLite-WAL-Verbindung, gecachte Schema-Initialisierung und Migration."""

from __future__ import annotations

import os
import sqlite3
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import config

_SCHEMA_INIT_PATHS: set[str] = set()
_SCHEMA_LOCK = threading.Lock()
_LAST_FRESHNESS_REFRESH: dict[str, float] = {}
_FRESHNESS_INTERVAL_S = 600.0
_ENV_LOADED = False

_USER_SCOPED_ID_TABLES: tuple[str, ...] = (
    "inventory",
    "meal_plans",
    "expenses",
    "scan_inbox",
    "cooked_recipes",
    "planned_recipes",
    "receipts",
    "shopping_list",
    "excluded_items",
)

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
    is_active INTEGER NOT NULL DEFAULT 1,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    name TEXT NOT NULL,
    quantity REAL NOT NULL DEFAULT 1.0,
    amount TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Trocken & Konserven',
    status TEXT NOT NULL DEFAULT '🟢 Vorrat (haltbar)',
    shelf_life_days INTEGER NOT NULL DEFAULT 14,
    expires_at TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    added_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS offers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    store TEXT NOT NULL,
    product TEXT NOT NULL,
    price REAL NOT NULL DEFAULT 0.0,
    unit TEXT NOT NULL DEFAULT '',
    base_price TEXT NOT NULL DEFAULT '',
    valid_until TEXT NOT NULL DEFAULT '',
    offer_category TEXT NOT NULL DEFAULT 'Kochen',
    image_url TEXT NOT NULL DEFAULT '',
    week_key TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS meal_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    plan_text TEXT NOT NULL DEFAULT '',
    structured_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS equipment (
    user_id INTEGER NOT NULL DEFAULT 1,
    name TEXT NOT NULL,
    available INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, name)
);

CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL DEFAULT '',
    amount_eur REAL NOT NULL DEFAULT 0.0,
    budget_category TEXT NOT NULL DEFAULT '🍳 Kochen & Grundnahrungsmittel',
    note TEXT NOT NULL DEFAULT '',
    spent_at TEXT NOT NULL DEFAULT (date('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS budget_limits (
    user_id INTEGER NOT NULL DEFAULT 1,
    category TEXT NOT NULL,
    monthly_limit REAL NOT NULL DEFAULT 0.0,
    PRIMARY KEY (user_id, category)
);

CREATE TABLE IF NOT EXISTS user_preferences (
    user_id INTEGER NOT NULL DEFAULT 1,
    key TEXT NOT NULL,
    value TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (user_id, key)
);

CREATE TABLE IF NOT EXISTS scan_inbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    scan_type TEXT NOT NULL,
    source_label TEXT NOT NULL DEFAULT '',
    payload_json TEXT NOT NULL DEFAULT '{}',
    cooking_total_eur REAL NOT NULL DEFAULT 0.0,
    snacks_total_eur REAL NOT NULL DEFAULT 0.0,
    other_food_total_eur REAL NOT NULL DEFAULT 0.0,
    excluded_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS cooked_recipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    title TEXT NOT NULL,
    source_url TEXT NOT NULL DEFAULT '',
    used_ingredients_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    prep_time TEXT NOT NULL DEFAULT '',
    servings INTEGER NOT NULL DEFAULT 2,
    ingredients_json TEXT NOT NULL DEFAULT '[]',
    steps_json TEXT NOT NULL DEFAULT '[]',
    equipment_notes TEXT NOT NULL DEFAULT '',
    original_recipe_json TEXT NOT NULL DEFAULT '{}',
    cooked_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS planned_recipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    title TEXT NOT NULL,
    source_url TEXT NOT NULL DEFAULT '',
    cook_date TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'normal',
    prep_time TEXT NOT NULL DEFAULT '',
    servings INTEGER NOT NULL DEFAULT 2,
    used_ingredients TEXT NOT NULL DEFAULT '',
    missing_ingredients TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    ingredients_json TEXT NOT NULL DEFAULT '[]',
    steps_json TEXT NOT NULL DEFAULT '[]',
    equipment_notes TEXT NOT NULL DEFAULT '',
    original_recipe_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS receipts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    source_label TEXT NOT NULL DEFAULT '',
    items_json TEXT NOT NULL DEFAULT '[]',
    cooking_total_eur REAL NOT NULL DEFAULT 0.0,
    snacks_total_eur REAL NOT NULL DEFAULT 0.0,
    other_food_total_eur REAL NOT NULL DEFAULT 0.0,
    excluded_note TEXT NOT NULL DEFAULT '',
    scanned_at TEXT NOT NULL DEFAULT (date('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS shopping_list (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    item TEXT NOT NULL,
    base_item TEXT NOT NULL DEFAULT '',
    store TEXT NOT NULL DEFAULT 'Beliebig',
    category TEXT NOT NULL DEFAULT 'Trocken & Konserven',
    offer_store TEXT NOT NULL DEFAULT '',
    offer_product TEXT NOT NULL DEFAULT '',
    offer_price REAL NOT NULL DEFAULT 0.0,
    image_url TEXT NOT NULL DEFAULT '',
    checked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS excluded_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    item_name TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'never',
    snooze_until TEXT NOT NULL DEFAULT '',
    max_per_week INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
"""

_INDEX_SQL = """
CREATE INDEX IF NOT EXISTS idx_sessions_user_expires ON sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_inventory_user_status_expires ON inventory(user_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_expenses_user_spent_at ON expenses(user_id, spent_at);
CREATE INDEX IF NOT EXISTS idx_offers_store_week ON offers(store, week_key);
CREATE INDEX IF NOT EXISTS idx_planned_recipes_user_cook_date ON planned_recipes(user_id, cook_date);
CREATE INDEX IF NOT EXISTS idx_shopping_list_user_checked ON shopping_list(user_id, checked);
CREATE INDEX IF NOT EXISTS idx_scan_inbox_user_created ON scan_inbox(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_receipts_user_scanned ON receipts(user_id, scanned_at);
"""


def _table_columns(conn: sqlite3.Connection, table_name: str) -> set[str]:
    rows = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
    return {str(r["name"]) for r in rows}


def _migrate_legacy_tables(conn: sqlite3.Connection) -> None:
    """Ergänzt user_id zerstörungsfrei in älteren Einzelbenutzer-Datenbanken (alle Altdaten -> Konto 1)."""
    for table in _USER_SCOPED_ID_TABLES:
        cols = _table_columns(conn, table)
        if cols and "user_id" not in cols:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN user_id INTEGER NOT NULL DEFAULT 1")

    eq_cols = _table_columns(conn, "equipment")
    if eq_cols and "user_id" not in eq_cols:
        conn.executescript(
            """
            CREATE TABLE equipment_v2 (
                user_id INTEGER NOT NULL DEFAULT 1,
                name TEXT NOT NULL,
                available INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (user_id, name)
            );
            INSERT OR IGNORE INTO equipment_v2 (user_id, name, available)
            SELECT 1, name, available FROM equipment;
            DROP TABLE equipment;
            ALTER TABLE equipment_v2 RENAME TO equipment;
            """
        )

    bl_cols = _table_columns(conn, "budget_limits")
    if bl_cols and "user_id" not in bl_cols:
        conn.executescript(
            """
            CREATE TABLE budget_limits_v2 (
                user_id INTEGER NOT NULL DEFAULT 1,
                category TEXT NOT NULL,
                monthly_limit REAL NOT NULL DEFAULT 0.0,
                PRIMARY KEY (user_id, category)
            );
            INSERT OR IGNORE INTO budget_limits_v2 (user_id, category, monthly_limit)
            SELECT 1, category, monthly_limit FROM budget_limits;
            DROP TABLE budget_limits;
            ALTER TABLE budget_limits_v2 RENAME TO budget_limits;
            """
        )

    up_cols = _table_columns(conn, "user_preferences")
    if up_cols and "user_id" not in up_cols:
        conn.executescript(
            """
            CREATE TABLE user_preferences_v2 (
                user_id INTEGER NOT NULL DEFAULT 1,
                key TEXT NOT NULL,
                value TEXT NOT NULL DEFAULT '',
                PRIMARY KEY (user_id, key)
            );
            INSERT OR IGNORE INTO user_preferences_v2 (user_id, key, value)
            SELECT 1, key, value FROM user_preferences;
            DROP TABLE user_preferences;
            ALTER TABLE user_preferences_v2 RENAME TO user_preferences;
            """
        )


def seed_user_defaults(user_id: int, conn: sqlite3.Connection) -> None:
    """Legt Standard-Ausstattung und Monatslimits für ein Konto an (idempotent)."""
    uid = int(user_id)
    for eq_name, available in config.DEFAULT_EQUIPMENT.items():
        conn.execute(
            "INSERT OR IGNORE INTO equipment (user_id, name, available) VALUES (?, ?, ?)",
            (uid, eq_name, 1 if available else 0),
        )
    for cat, limit_eur in config.DEFAULT_BUDGET_LIMITS.items():
        conn.execute(
            "INSERT OR IGNORE INTO budget_limits (user_id, category, monthly_limit) VALUES (?, ?, ?)",
            (uid, cat, float(limit_eur)),
        )


def _best_effort_chmod(path: Path, mode: int) -> None:
    try:
        if path.exists():
            os.chmod(path, mode)
    except OSError:
        pass


def load_dotenv_file(env_path: Path | None = None) -> None:
    """Lädt einfache KEY=VALUE-Paare aus .env ohne bestehende Umgebungsvariablen zu überschreiben."""
    global _ENV_LOADED
    if _ENV_LOADED and env_path is None:
        return
    path = env_path or (config.BASE_DIR / ".env")
    if path.exists():
        for raw_line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, val = line.partition("=")
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in os.environ and val != "":
                os.environ[key] = val
    if env_path is None:
        _ENV_LOADED = True


def resolve_db_path(db_path: str | Path | None = None) -> Path:
    return Path(db_path if db_path is not None else config.DB_PATH).expanduser().resolve()


@contextmanager
def get_connection(db_path: str | Path | None = None) -> Iterator[sqlite3.Connection]:
    path = resolve_db_path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode = WAL;")
        conn.execute("PRAGMA busy_timeout = 10000;")
        conn.execute("PRAGMA synchronous = NORMAL;")
        conn.execute("PRAGMA foreign_keys = ON;")
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: str | Path | None = None, *, force: bool = False) -> Path:
    """Initialisiert das SQLite-Schema pro aufgelöstem Pfad genau einmal (idempotent)."""
    load_dotenv_file()
    path = resolve_db_path(db_path)
    key = str(path)
    with _SCHEMA_LOCK:
        if force or key not in _SCHEMA_INIT_PATHS or not path.exists():
            config.DATA_DIR.mkdir(parents=True, exist_ok=True)
            config.ICON_DIR.mkdir(parents=True, exist_ok=True)
            config.PRODUCT_IMAGE_DIR.mkdir(parents=True, exist_ok=True)
            _best_effort_chmod(config.DATA_DIR, 0o700)
            with get_connection(path) as conn:
                conn.executescript(_SCHEMA_SQL)
                _migrate_legacy_tables(conn)
                conn.executescript(_INDEX_SQL)
                seed_user_defaults(1, conn)
            _best_effort_chmod(path, 0o600)
            _SCHEMA_INIT_PATHS.add(key)
    maybe_refresh_freshness(path)
    return path


def maybe_refresh_freshness(db_path: Path, *, force: bool = False) -> int:
    """Aktualisiert Frische-Stati höchstens einmal alle 600 Sekunden pro Datenbank."""
    key = str(db_path)
    now = time.monotonic()
    last = _LAST_FRESHNESS_REFRESH.get(key, 0.0)
    if not force and (now - last) < _FRESHNESS_INTERVAL_S:
        return 0
    _LAST_FRESHNESS_REFRESH[key] = now
    from db.inventory_repo import refresh_freshness_statuses

    return refresh_freshness_statuses(db_path=db_path)


def reset_schema_cache() -> None:
    with _SCHEMA_LOCK:
        _SCHEMA_INIT_PATHS.clear()
        _LAST_FRESHNESS_REFRESH.clear()
