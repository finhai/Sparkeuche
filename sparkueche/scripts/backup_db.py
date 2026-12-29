"""Sicheres Online-Backup der SQLite-WAL-Datenbank mit gzip, Aufbewahrungsfrist & Restore-Verifikation."""

from __future__ import annotations

import argparse
import gzip
import os
import shutil
import sqlite3
import sys
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

# Stelle sicher, dass `sparkueche/` im Suchpfad liegt, egal von wo das Skript aufgerufen wird.
_ROOT = Path(__file__).resolve().parent.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import config  # noqa: E402

_CORE_TABLES: tuple[str, ...] = (
    "inventory",
    "offers",
    "expenses",
    "budget_limits",
    "user_preferences",
)
_AUTH_TABLES: tuple[str, ...] = (
    "users",
    "sessions",
    "invitations",
)
_REQUIRED_TABLES: tuple[str, ...] = _CORE_TABLES


def _resolve_backup_dir(backup_dir: Path | None = None) -> Path:
    return (
        backup_dir
        or Path(os.getenv("SPARKUECHE_BACKUP_DIR") or "/home/faule/Sparkueche_backups")
    ).expanduser().resolve()


def find_latest_backup(backup_dir: Path | None = None) -> Path:
    """Sucht das neueste .db.gz-Backup im Backup-Verzeichnis."""
    dest_root = _resolve_backup_dir(backup_dir)
    if not dest_root.is_dir():
        raise FileNotFoundError(f"Backup-Verzeichnis nicht gefunden: {dest_root}")
    candidates = sorted(
        dest_root.glob("spar_kueche_*.db.gz"),
        key=lambda p: (p.stat().st_mtime_ns, p.name),
        reverse=True,
    )
    if not candidates:
        raise FileNotFoundError(f"Kein Backup-Archiv in {dest_root} gefunden")
    return candidates[0]


def verify_backup_restore(
    backup_gz_path: Path,
    *,
    restore_target: Path | None = None,
    require_auth_tables: bool = False,
) -> dict[str, Any]:
    """Entpackt eine .db.gz-Sicherung testweise, prüft PRAGMA integrity_check und Kerntabellen."""
    src_gz = Path(backup_gz_path).expanduser().resolve()
    if not src_gz.is_file():
        raise FileNotFoundError(f"Backup-Archiv nicht gefunden: {src_gz}")

    with tempfile.TemporaryDirectory(prefix="sparkueche_verify_") as td:
        tmp_db = Path(td) / "restored.db"
        with gzip.open(src_gz, "rb") as f_in, tmp_db.open("wb") as f_out:
            shutil.copyfileobj(f_in, f_out)

        with sqlite3.connect(str(tmp_db), timeout=15.0) as conn:
            check_row = conn.execute("PRAGMA integrity_check").fetchone()
            integrity = str(check_row[0] if check_row else "").strip().lower()
            if integrity != "ok":
                raise RuntimeError(f"SQLite-Integritätsprüfung fehlgeschlagen: {integrity or 'unbekannt'}")

            tables = {
                str(r[0])
                for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
            }
            expected = _CORE_TABLES + (_AUTH_TABLES if require_auth_tables else ())
            missing = [t for t in expected if t not in tables]
            if missing:
                raise RuntimeError(f"Fehlende Kerntabellen im Backup: {', '.join(missing)}")

            users_count = int(conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]) if "users" in tables else 0
            inventory_count = int(conn.execute("SELECT COUNT(*) FROM inventory").fetchone()[0])

        if restore_target is not None:
            dest = Path(restore_target).expanduser().resolve()
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(tmp_db, dest)
            try:
                os.chmod(dest, 0o600)
            except OSError:
                pass

    return {
        "ok": True,
        "integrity": "ok",
        "tableCount": len(tables),
        "users": users_count,
        "inventory": inventory_count,
        "sizeBytes": src_gz.stat().st_size,
    }


def run_backup(
    *,
    db_path: Path | None = None,
    backup_dir: Path | None = None,
    keep_days: int | None = None,
    verify: bool = True,
) -> Path:
    src = (db_path or config.DB_PATH).expanduser().resolve()
    if not src.exists():
        raise FileNotFoundError(f"Datenbank nicht gefunden: {src}")

    dest_root = _resolve_backup_dir(backup_dir)
    dest_root.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(dest_root, 0o700)
    except OSError:
        pass

    days = keep_days if keep_days is not None else int(os.getenv("SPARKUECHE_BACKUP_DAYS") or "14")
    stamp = datetime.now(UTC).strftime("%Y%m%d_%H%M%S")
    final_gz = dest_root / f"spar_kueche_{stamp}.db.gz"

    with tempfile.NamedTemporaryFile(dir=dest_root, prefix=".tmp_backup_", suffix=".db", delete=False) as tmp:
        tmp_db = Path(tmp.name)
    tmp_gz = dest_root / f".tmp_backup_{stamp}.db.gz"
    try:
        with sqlite3.connect(str(src), timeout=20.0) as src_conn, sqlite3.connect(str(tmp_db)) as dst_conn:
            src_conn.backup(dst_conn)
        with tmp_db.open("rb") as f_in, gzip.open(tmp_gz, "wb", compresslevel=6) as f_out:
            shutil.copyfileobj(f_in, f_out)
        try:
            os.chmod(tmp_gz, 0o600)
        except OSError:
            pass
        tmp_gz.replace(final_gz)
    finally:
        tmp_db.unlink(missing_ok=True)
        tmp_gz.unlink(missing_ok=True)

    if verify:
        verify_backup_restore(final_gz)

    cutoff = datetime.now(UTC) - timedelta(days=max(1, days))
    for old_file in dest_root.glob("spar_kueche_*.db.gz"):
        try:
            mtime = datetime.fromtimestamp(old_file.stat().st_mtime, tz=UTC)
            if mtime < cutoff:
                old_file.unlink()
        except OSError:
            continue
    return final_gz


if __name__ == "__main__":
    from db.connection import load_dotenv_file

    parser = argparse.ArgumentParser(description="SparKüche SQLite-WAL-Backup & Restore-Verifikation")
    parser.add_argument("--db-path", type=Path, default=None, help="Pfad zur zu sichernden SQLite-Datenbank")
    parser.add_argument(
        "--verify",
        nargs="?",
        const="__LATEST__",
        type=str,
        default=None,
        help="Vorhandenes .db.gz-Backup entpacken und prüfen (ohne Pfad: neuestes Backup)",
    )
    parser.add_argument("--restore-to", type=Path, default=None, help="Zielpfad für Test-Wiederherstellung")
    args = parser.parse_args()

    if args.db_path is not None:
        target_env = args.db_path.expanduser().resolve().parent / ".env"
        if target_env.is_file():
            load_dotenv_file(target_env)
    load_dotenv_file()
    if args.verify is not None:
        verify_path = find_latest_backup() if args.verify == "__LATEST__" else Path(args.verify)
        res = verify_backup_restore(verify_path, restore_target=args.restore_to)
        print(
            f"Restore-Verifikation OK ({verify_path}): {res['tableCount']} Tabellen, "
            f"{res['users']} Konten, {res['inventory']} Vorratsartikel ({res['sizeBytes']} Bytes)"
        )
    else:
        out = run_backup(db_path=args.db_path, verify=True)
        res = verify_backup_restore(out)
        print(
            f"Backup erstellt & verifiziert: {out} "
            f"({res['sizeBytes']} Bytes, {res['tableCount']} Tabellen, {res['users']} Konten)"
        )
