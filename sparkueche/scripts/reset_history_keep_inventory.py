"""Setzt Kochhistorie, Pläne, Einkaufsliste, Inbox, Bons & Ausgaben zurück — behält aber alle Vorräte, Katalog & Konten."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path


def _ensure_root_on_path() -> None:
    root = Path(__file__).resolve().parent.parent
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))


def _collect_preview() -> dict[str, int]:
    _ensure_root_on_path()
    from db.connection import get_connection

    tables = (
        "inventory",
        "product_catalog",
        "cooked_recipes",
        "planned_recipes",
        "meal_plans",
        "calendar_days",
        "cooked_components",
        "shopping_list",
        "scan_inbox",
        "receipts",
        "expenses",
        "preference_signals",
        "preference_suggestions",
        "offers",
    )
    summary: dict[str, int] = {}
    with get_connection() as conn:
        for table in tables:
            row = conn.execute(f"SELECT COUNT(*) AS cnt FROM {table}").fetchone()
            summary[table] = int(row["cnt"]) if row else 0
    return summary


def main(argv: list[str] | None = None) -> int:
    _ensure_root_on_path()
    from db import budget_repo
    from db.connection import init_db, load_dotenv_file
    from scripts.backup_db import run_backup

    parser = argparse.ArgumentParser(
        description="Setzt alle Verläufe/Listen/Pläne zurück, behält aber Vorräte, Produktkatalog & Benutzereinstellungen."
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Ohne --apply läuft nur eine sichere Vorschau (Dry-Run) ohne Datenbankänderung.",
    )
    parser.add_argument(
        "--clear-offers",
        action="store_true",
        help="Löscht zusätzlich auch alle geladenen Wochenangebote.",
    )
    args = parser.parse_args(argv)

    load_dotenv_file()
    db_path = init_db()
    preview = _collect_preview()
    print(f"Datenbank: {db_path}")
    print(
        f"Bleibt erhalten -> Vorrat: {preview.get('inventory', 0)} Artikel · Produktkatalog: {preview.get('product_catalog', 0)} Einträge"
    )
    wipe_keys = (
        "cooked_recipes",
        "planned_recipes",
        "meal_plans",
        "calendar_days",
        "cooked_components",
        "shopping_list",
        "scan_inbox",
        "receipts",
        "expenses",
        "preference_signals",
        "preference_suggestions",
    )
    wipe_desc = ", ".join(f"{k}: {preview.get(k, 0)}" for k in wipe_keys)
    print(f"Wird geleert    -> {wipe_desc}")
    if args.clear_offers:
        print(f"Angebote        -> offers: {preview.get('offers', 0)} (wird ebenfalls geleert)")

    if not args.apply:
        print("\nDry-Run aktiv — nichts geändert. Zum Ausführen bitte mit --apply aufrufen.")
        return 0

    backup_file = run_backup(db_path=db_path)
    print(f"Sicherheits-Backup erstellt: {backup_file}")
    result = budget_repo.reset_all_users_history_keep_inventory(clear_offers=args.clear_offers, clear_taste=True)
    print(f"Zurückgesetzt für {result['usersReset']} Benutzerkonto/-en: {result['counts']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
