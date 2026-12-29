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
    "custom_recipes",
    "receipts",
    "shopping_list",
    "excluded_items",
)

_SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    email_hash TEXT NOT NULL DEFAULT '',
    email_hint TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
    is_active INTEGER NOT NULL DEFAULT 1,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    profile_completed INTEGER NOT NULL DEFAULT 1,
    avatar_color TEXT NOT NULL DEFAULT 'rose',
    invite_expires_at TEXT NOT NULL DEFAULT '',
    invited_by TEXT NOT NULL DEFAULT '',
    last_login_at TEXT NOT NULL DEFAULT '',
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc'))
);

CREATE TABLE IF NOT EXISTS admin_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT '',
    updated_by TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS invitations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    code_hint TEXT NOT NULL DEFAULT '',
    invited_label TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    max_uses INTEGER NOT NULL DEFAULT 1,
    uses_count INTEGER NOT NULL DEFAULT 0,
    revoked INTEGER NOT NULL DEFAULT 0,
    used_by_user_id INTEGER,
    used_at TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS user_totp (
    user_id INTEGER PRIMARY KEY,
    secret TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 0,
    recovery_hashes_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    verified_at TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS mfa_challenges (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    code_hint TEXT NOT NULL DEFAULT '',
    user_id INTEGER NOT NULL,
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS security_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_user_id INTEGER,
    target_user_id INTEGER,
    event_type TEXT NOT NULL,
    actor_label TEXT NOT NULL DEFAULT '',
    client_ip TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_quotas (
    user_id INTEGER NOT NULL,
    day_iso TEXT NOT NULL,
    action_kind TEXT NOT NULL,
    used_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, day_iso, action_kind),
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
    stock_json TEXT NOT NULL DEFAULT '',
    storage_location TEXT NOT NULL DEFAULT '',
    store TEXT NOT NULL DEFAULT '',
    price_eur REAL,
    tags_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    barcode TEXT NOT NULL DEFAULT '',
    added_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS offers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    store TEXT NOT NULL,
    product TEXT NOT NULL,
    price REAL NOT NULL DEFAULT 0.0,
    original_price REAL,
    unit TEXT NOT NULL DEFAULT '',
    base_price TEXT NOT NULL DEFAULT '',
    valid_from TEXT NOT NULL DEFAULT '',
    valid_until TEXT NOT NULL DEFAULT '',
    sale_label TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    offer_category TEXT NOT NULL DEFAULT 'Kochen',
    image_url TEXT NOT NULL DEFAULT '',
    week_key TEXT NOT NULL DEFAULT '',
    requires_app INTEGER NOT NULL DEFAULT 0,
    app_program TEXT NOT NULL DEFAULT '',
    non_app_price REAL,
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

CREATE TABLE IF NOT EXISTS custom_recipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    title TEXT NOT NULL,
    prep_time TEXT NOT NULL DEFAULT '25 Min.',
    prep_minutes INTEGER NOT NULL DEFAULT 25,
    servings INTEGER NOT NULL DEFAULT 2,
    cuisine TEXT NOT NULL DEFAULT 'Alltagsküche',
    difficulty TEXT NOT NULL DEFAULT 'einfach',
    spice_level TEXT NOT NULL DEFAULT 'mild',
    diet_tags_json TEXT NOT NULL DEFAULT '[]',
    tags_json TEXT NOT NULL DEFAULT '[]',
    meal_types_json TEXT NOT NULL DEFAULT '[]',
    required_equipment_json TEXT NOT NULL DEFAULT '[]',
    summary TEXT NOT NULL DEFAULT '',
    ingredients_json TEXT NOT NULL DEFAULT '[]',
    steps_json TEXT NOT NULL DEFAULT '[]',
    equipment_notes TEXT NOT NULL DEFAULT '',
    source_title TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL DEFAULT '',
    is_direct_source INTEGER NOT NULL DEFAULT 0,
    image_url TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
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
    priority TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    planned_buy_date TEXT NOT NULL DEFAULT '',
    planned_buy_label TEXT NOT NULL DEFAULT '',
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

CREATE TABLE IF NOT EXISTS product_catalog (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ean TEXT NOT NULL DEFAULT '',
    match_key TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    quantity_label TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Trocken & Konserven',
    packaging TEXT NOT NULL DEFAULT '',
    store TEXT NOT NULL DEFAULT '',
    default_shelf_life_days INTEGER NOT NULL DEFAULT 14,
    image_url TEXT NOT NULL DEFAULT '',
    image_source TEXT NOT NULL DEFAULT 'manual',
    verified INTEGER NOT NULL DEFAULT 1,
    use_count INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS calendar_days (
    user_id INTEGER NOT NULL DEFAULT 1,
    date_iso TEXT NOT NULL,
    day_mode TEXT NOT NULL DEFAULT 'normal',
    servings INTEGER NOT NULL DEFAULT 1,
    servings_mode TEXT NOT NULL DEFAULT 'cook_fresh_for_n',
    skip_storage_consumption INTEGER NOT NULL DEFAULT 0,
    planned_title TEXT NOT NULL DEFAULT '',
    component_id TEXT NOT NULL DEFAULT '',
    fresh_base TEXT NOT NULL DEFAULT '',
    cook_time TEXT NOT NULL DEFAULT '',
    has_shopping INTEGER NOT NULL DEFAULT 0,
    shopping_store TEXT NOT NULL DEFAULT '',
    shopping_time TEXT NOT NULL DEFAULT '',
    needs_thaw_reminder INTEGER NOT NULL DEFAULT 1,
    note TEXT NOT NULL DEFAULT '',
    day_schedule_type TEXT NOT NULL DEFAULT '',
    disabled_slots_json TEXT NOT NULL DEFAULT '',
    meal_slots_json TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (user_id, date_iso),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cooked_components (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'sauce',
    portions_total INTEGER NOT NULL DEFAULT 1,
    portions_remaining INTEGER NOT NULL DEFAULT 1,
    volume_per_portion_ml INTEGER NOT NULL DEFAULT 200,
    container_id TEXT NOT NULL DEFAULT '',
    container_volume_ml INTEGER NOT NULL DEFAULT 500,
    container_count INTEGER NOT NULL DEFAULT 1,
    storage TEXT NOT NULL DEFAULT 'fridge',
    cooked_at TEXT NOT NULL DEFAULT '',
    expires_at TEXT NOT NULL DEFAULT '',
    suggested_bases_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS appliances (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Küchengerät',
    brand TEXT NOT NULL DEFAULT '',
    equipment_key TEXT NOT NULL DEFAULT '',
    confirmed INTEGER NOT NULL DEFAULT 1,
    confidence REAL NOT NULL DEFAULT 1.0,
    specs_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    added_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS calendar_feed_tokens (
    user_id INTEGER PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    feed_token TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS custom_stores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    flyer_url TEXT NOT NULL DEFAULT '',
    search_query TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS preference_signals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    signal_type TEXT NOT NULL,
    target_key TEXT NOT NULL,
    target_label TEXT NOT NULL,
    numeric_value REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS preference_suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL DEFAULT 1,
    suggestion_key TEXT NOT NULL,
    kind TEXT NOT NULL,
    target_value TEXT NOT NULL,
    title TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending',
    snooze_until TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'utc')),
    UNIQUE (user_id, suggestion_key),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
"""

_INDEX_SQL = """
CREATE INDEX IF NOT EXISTS idx_sessions_user_expires ON sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_inventory_user_status_expires ON inventory(user_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_inventory_user_barcode ON inventory(user_id, barcode);
CREATE INDEX IF NOT EXISTS idx_expenses_user_spent_at ON expenses(user_id, spent_at);
CREATE INDEX IF NOT EXISTS idx_offers_store_week ON offers(store, week_key);
CREATE INDEX IF NOT EXISTS idx_planned_recipes_user_cook_date ON planned_recipes(user_id, cook_date);
CREATE INDEX IF NOT EXISTS idx_custom_recipes_user_updated ON custom_recipes(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_shopping_list_user_checked ON shopping_list(user_id, checked);
CREATE INDEX IF NOT EXISTS idx_scan_inbox_user_created ON scan_inbox(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_receipts_user_scanned ON receipts(user_id, scanned_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_catalog_ean ON product_catalog(ean) WHERE ean != '';
CREATE INDEX IF NOT EXISTS idx_product_catalog_name ON product_catalog(name);
CREATE INDEX IF NOT EXISTS idx_calendar_days_user_date ON calendar_days(user_id, date_iso);
CREATE INDEX IF NOT EXISTS idx_cooked_components_user_expires ON cooked_components(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_appliances_user ON appliances(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_feed_tokens_hash ON calendar_feed_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_pref_signals_user_type_key ON preference_signals(user_id, signal_type, target_key);
CREATE INDEX IF NOT EXISTS idx_pref_suggestions_user_status ON preference_suggestions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_mfa_challenges_expires ON mfa_challenges(expires_at);
CREATE INDEX IF NOT EXISTS idx_pw_reset_user ON password_reset_tokens(user_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON security_audit_logs(id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_event ON security_audit_logs(event_type, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_nonempty ON users(LOWER(email)) WHERE email != '';
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_hash_nonempty ON users(email_hash) WHERE email_hash != '';
"""


def _table_columns(conn: sqlite3.Connection, table_name: str) -> set[str]:
    rows = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
    return {str(r["name"]) for r in rows}


def _table_column_info(conn: sqlite3.Connection, table_name: str) -> dict[str, sqlite3.Row]:
    rows = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
    return {str(r["name"]): r for r in rows}


def _migrate_legacy_offers_table(conn: sqlite3.Connection) -> None:
    """Baut die offers-Tabelle neu auf, falls Alt-Datenbanken NOT NULL-Spalten ohne DEFAULT haben."""
    info = _table_column_info(conn, "offers")
    if not info:
        return
    expected_defaults: tuple[tuple[str, str], ...] = (
        ("price", "0.0"),
        ("unit", "''"),
        ("base_price", "''"),
        ("valid_from", "''"),
        ("valid_until", "''"),
        ("sale_label", "''"),
        ("note", "''"),
        ("tags_json", "'[]'"),
        ("offer_category", "'Kochen'"),
        ("image_url", "''"),
        ("week_key", "''"),
        ("requires_app", "0"),
        ("app_program", "''"),
        ("created_at", "datetime('now', 'localtime')"),
    )
    needs_rebuild = "created_at" not in info
    if not needs_rebuild:
        for col, _default_expr in expected_defaults:
            col_row = info.get(col)
            if col_row is None or (int(col_row["notnull"] or 0) == 1 and col_row["dflt_value"] is None):
                needs_rebuild = True
                break
    if not needs_rebuild:
        return

    existing_cols = set(info.keys())
    col_mapping: list[tuple[str, str]] = [
        ("id", "id" if "id" in existing_cols else "NULL AS id"),
        ("store", "COALESCE(store, 'Unbekannt')" if "store" in existing_cols else "'Unbekannt'"),
        ("product", "COALESCE(product, '')" if "product" in existing_cols else "''"),
        ("price", "COALESCE(price, 0.0)" if "price" in existing_cols else "0.0"),
        ("original_price", "original_price" if "original_price" in existing_cols else "NULL"),
        ("unit", "COALESCE(unit, '')" if "unit" in existing_cols else "''"),
        ("base_price", "COALESCE(base_price, '')" if "base_price" in existing_cols else "''"),
        ("valid_from", "COALESCE(valid_from, '')" if "valid_from" in existing_cols else "''"),
        ("valid_until", "COALESCE(valid_until, '')" if "valid_until" in existing_cols else "''"),
        ("sale_label", "COALESCE(sale_label, '')" if "sale_label" in existing_cols else "''"),
        ("note", "COALESCE(note, '')" if "note" in existing_cols else "''"),
        ("tags_json", "COALESCE(tags_json, '[]')" if "tags_json" in existing_cols else "'[]'"),
        ("offer_category", "COALESCE(offer_category, 'Kochen')" if "offer_category" in existing_cols else "'Kochen'"),
        ("image_url", "COALESCE(image_url, '')" if "image_url" in existing_cols else "''"),
        ("week_key", "COALESCE(week_key, '')" if "week_key" in existing_cols else "''"),
        ("requires_app", "COALESCE(requires_app, 0)" if "requires_app" in existing_cols else "0"),
        ("app_program", "COALESCE(app_program, '')" if "app_program" in existing_cols else "''"),
        ("non_app_price", "non_app_price" if "non_app_price" in existing_cols else "NULL"),
        (
            "created_at",
            "COALESCE(NULLIF(created_at, ''), datetime('now', 'localtime'))"
            if "created_at" in existing_cols
            else "datetime('now', 'localtime')",
        ),
    ]
    target_cols = ", ".join(name for name, _expr in col_mapping)
    select_exprs = ", ".join(expr for _name, expr in col_mapping)

    conn.execute("DROP TABLE IF EXISTS offers_v2")
    conn.execute(
        """
        CREATE TABLE offers_v2 (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            store TEXT NOT NULL,
            product TEXT NOT NULL,
            price REAL NOT NULL DEFAULT 0.0,
            original_price REAL,
            unit TEXT NOT NULL DEFAULT '',
            base_price TEXT NOT NULL DEFAULT '',
            valid_from TEXT NOT NULL DEFAULT '',
            valid_until TEXT NOT NULL DEFAULT '',
            sale_label TEXT NOT NULL DEFAULT '',
            note TEXT NOT NULL DEFAULT '',
            tags_json TEXT NOT NULL DEFAULT '[]',
            offer_category TEXT NOT NULL DEFAULT 'Kochen',
            image_url TEXT NOT NULL DEFAULT '',
            week_key TEXT NOT NULL DEFAULT '',
            requires_app INTEGER NOT NULL DEFAULT 0,
            app_program TEXT NOT NULL DEFAULT '',
            non_app_price REAL,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        )
        """
    )
    conn.execute(
        f"""
        INSERT INTO offers_v2 ({target_cols})
        SELECT {select_exprs}
        FROM offers
        """
    )
    conn.execute("DROP TABLE offers")
    conn.execute("ALTER TABLE offers_v2 RENAME TO offers")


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

    v23_columns: tuple[tuple[str, str, str], ...] = (
        ("inventory", "stock_json", "TEXT NOT NULL DEFAULT ''"),
        ("inventory", "storage_location", "TEXT NOT NULL DEFAULT ''"),
        ("inventory", "store", "TEXT NOT NULL DEFAULT ''"),
        ("inventory", "price_eur", "REAL"),
        ("inventory", "tags_json", "TEXT NOT NULL DEFAULT '[]'"),
        ("inventory", "notes", "TEXT NOT NULL DEFAULT ''"),
        ("offers", "original_price", "REAL"),
        ("offers", "unit", "TEXT NOT NULL DEFAULT ''"),
        ("offers", "base_price", "TEXT NOT NULL DEFAULT ''"),
        ("offers", "valid_from", "TEXT NOT NULL DEFAULT ''"),
        ("offers", "valid_until", "TEXT NOT NULL DEFAULT ''"),
        ("offers", "sale_label", "TEXT NOT NULL DEFAULT ''"),
        ("offers", "note", "TEXT NOT NULL DEFAULT ''"),
        ("offers", "tags_json", "TEXT NOT NULL DEFAULT '[]'"),
        ("offers", "offer_category", "TEXT NOT NULL DEFAULT 'Kochen'"),
        ("offers", "image_url", "TEXT NOT NULL DEFAULT ''"),
        ("offers", "week_key", "TEXT NOT NULL DEFAULT ''"),
        ("offers", "requires_app", "INTEGER NOT NULL DEFAULT 0"),
        ("offers", "app_program", "TEXT NOT NULL DEFAULT ''"),
        ("offers", "non_app_price", "REAL"),
        ("shopping_list", "priority", "TEXT NOT NULL DEFAULT ''"),
        ("shopping_list", "note", "TEXT NOT NULL DEFAULT ''"),
        ("shopping_list", "planned_buy_date", "TEXT NOT NULL DEFAULT ''"),
        ("shopping_list", "planned_buy_label", "TEXT NOT NULL DEFAULT ''"),
        ("inventory", "barcode", "TEXT NOT NULL DEFAULT ''"),
        ("calendar_days", "day_schedule_type", "TEXT NOT NULL DEFAULT ''"),
        ("calendar_days", "disabled_slots_json", "TEXT NOT NULL DEFAULT ''"),
        ("calendar_days", "meal_slots_json", "TEXT NOT NULL DEFAULT ''"),
        ("users", "email", "TEXT NOT NULL DEFAULT ''"),
        ("users", "email_hash", "TEXT NOT NULL DEFAULT ''"),
        ("users", "email_hint", "TEXT NOT NULL DEFAULT ''"),
        ("users", "must_change_password", "INTEGER NOT NULL DEFAULT 0"),
        ("users", "profile_completed", "INTEGER NOT NULL DEFAULT 1"),
        ("users", "avatar_color", "TEXT NOT NULL DEFAULT 'rose'"),
        ("users", "invite_expires_at", "TEXT NOT NULL DEFAULT ''"),
        ("users", "invited_by", "TEXT NOT NULL DEFAULT ''"),
        ("users", "last_login_at", "TEXT NOT NULL DEFAULT ''"),
    )
    cached_cols: dict[str, set[str]] = {}
    for table, col_name, col_def in v23_columns:
        cols = cached_cols.setdefault(table, _table_columns(conn, table))
        if cols and col_name not in cols:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_def}")
            cols.add(col_name)

    _migrate_legacy_offers_table(conn)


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


def run_with_db_retry(fn, *, retries: int = 3, base_delay_s: float = 0.08):
    """Wiederholt kurze SQLite-Sperrfehler ('database is locked') mit Backoff."""
    last_exc: sqlite3.OperationalError | None = None
    attempts = max(1, int(retries))
    for attempt in range(attempts):
        try:
            return fn()
        except sqlite3.OperationalError as exc:
            msg = str(exc).lower()
            if ("locked" in msg or "busy" in msg) and attempt + 1 < attempts:
                last_exc = exc
                time.sleep(base_delay_s * (2**attempt))
                continue
            raise
    if last_exc is not None:
        raise last_exc


@contextmanager
def get_connection(db_path: str | Path | None = None) -> Iterator[sqlite3.Connection]:
    path = resolve_db_path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA busy_timeout = 15000;")
        conn.execute("PRAGMA synchronous = NORMAL;")
        conn.execute("PRAGMA temp_store = MEMORY;")
        conn.execute("PRAGMA foreign_keys = ON;")
        yield conn
        conn.commit()
    except Exception:
        try:
            conn.rollback()
        except sqlite3.Error:
            pass
        raise
    finally:
        try:
            conn.close()
        except sqlite3.Error:
            pass


def check_db_health(db_path: str | Path | None = None) -> bool:
    """Prüft mit minimaler Abfrage, ob SQLite lesbar und ansprechbar ist."""
    try:
        with get_connection(db_path) as conn:
            row = conn.execute("SELECT 1").fetchone()
            return bool(row and row[0] == 1)
    except Exception:
        return False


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
            config.CATALOG_IMAGE_DIR.mkdir(parents=True, exist_ok=True)
            _best_effort_chmod(config.DATA_DIR, 0o700)

            def _apply_schema() -> None:
                with get_connection(path) as conn:
                    conn.execute("PRAGMA journal_mode = WAL;")
                    conn.executescript(_SCHEMA_SQL)
                    _migrate_legacy_tables(conn)
                    conn.executescript(_INDEX_SQL)
                    seed_user_defaults(1, conn)

            run_with_db_retry(_apply_schema, retries=3)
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
    if len(_LAST_FRESHNESS_REFRESH) >= 64 and key not in _LAST_FRESHNESS_REFRESH:
        oldest_key = min(_LAST_FRESHNESS_REFRESH, key=_LAST_FRESHNESS_REFRESH.__getitem__)
        _LAST_FRESHNESS_REFRESH.pop(oldest_key, None)
    _LAST_FRESHNESS_REFRESH[key] = now
    from db.inventory_repo import refresh_freshness_statuses

    return refresh_freshness_statuses(db_path=db_path)


def reset_schema_cache() -> None:
    with _SCHEMA_LOCK:
        _SCHEMA_INIT_PATHS.clear()
        _LAST_FRESHNESS_REFRESH.clear()
