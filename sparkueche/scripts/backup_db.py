"""Sicheres Online-Backup der SQLite-WAL-Datenbank mit gzip und Aufbewahrungsfrist."""

from __future__ import annotations

import gzip
import os
import shutil
import sqlite3
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

import config


def run_backup(
    *,
    db_path: Path | None = None,
    backup_dir: Path | None = None,
    keep_days: int | None = None,
) -> Path:
    src = (db_path or config.DB_PATH).expanduser().resolve()
    if not src.exists():
        raise FileNotFoundError(f"Datenbank nicht gefunden: {src}")

    dest_root = (
        backup_dir
        or Path(os.getenv("SPARKUECHE_BACKUP_DIR") or "/home/faule/Sparkueche_backups")
    ).expanduser().resolve()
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

    load_dotenv_file()
    out = run_backup()
    print(f"Backup erstellt: {out} ({out.stat().st_size} Bytes)")
