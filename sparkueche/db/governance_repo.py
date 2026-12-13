"""Phase-5-Governance: Sicherheits-Audit-Logs, Tages-Kontingente, Speicher-Limits und Backup-Status."""

from __future__ import annotations

import os
import shutil
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import config
from db.connection import get_connection

_AUDIT_RETENTION_MAX = 2000

_DEFAULT_QUOTAS: dict[str, tuple[str, int]] = {
    "scan": ("SPARKUECHE_QUOTA_SCANS_DAILY", 0),
    "recipe": ("SPARKUECHE_QUOTA_RECIPES_DAILY", 0),
    "plan": ("SPARKUECHE_QUOTA_PLANS_DAILY", 0),
    "followup": ("SPARKUECHE_QUOTA_FOLLOWUPS_DAILY", 0),
    "appliance": ("SPARKUECHE_QUOTA_APPLIANCES_DAILY", 0),
}


class QuotaExceededError(RuntimeError):
    """Tages-Kontingent für ein Benutzerkonto erreicht."""

    def __init__(self, action_kind: str, limit: int, used: int) -> None:
        self.action_kind = action_kind
        self.limit = limit
        self.used = used
        self.retry_after = 3600
        super().__init__(
            f"Tageslimit für '{action_kind}' erreicht ({used}/{limit} heute). "
            "Morgen steht das Kontingent automatisch wieder bereit."
        )


class StorageLimitError(RuntimeError):
    """Medien-Speicherlimit pro Benutzerkonto überschritten."""

    def __init__(self, used_mb: float, limit_mb: int) -> None:
        self.used_mb = used_mb
        self.limit_mb = limit_mb
        super().__init__(
            f"Speicherlimit für hochgeladene Bilder erreicht ({used_mb:.1f} MB / {limit_mb} MB). "
            "Bitte nicht mehr benötigte Bilder oder alte Einträge entfernen."
        )


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _iso_utc(dt: datetime | None = None) -> str:
    return (dt or _utc_now()).astimezone(UTC).replace(microsecond=0).isoformat()


def _today_utc() -> str:
    return _utc_now().date().isoformat()


def mask_ip_for_audit(ip: str) -> str:
    raw = (ip or "").strip()
    if not raw or raw == "unknown":
        return "local"
    if ":" in raw:
        parts = raw.split(":")
        return ":".join(parts[:3]) + "::*"
    parts = raw.split(".")
    if len(parts) == 4:
        return f"{parts[0]}.{parts[1]}.{parts[2]}.*"
    return raw[:24]


def record_audit_event(
    event_type: str,
    *,
    actor_user_id: int | None = None,
    target_user_id: int | None = None,
    actor_label: str = "",
    client_ip: str = "",
    detail: str = "",
    db_path: str | Path | None = None,
) -> None:
    """Protokolliert Sicherheitsereignisse ohne Klartext-Passwörter, Tokens oder Bon-Inhalte."""
    clean_event = (event_type or "event").strip()[:64]
    clean_actor = (actor_label or "").strip()[:64]
    clean_detail = (detail or "").strip()[:200]
    masked_ip = mask_ip_for_audit(client_ip)
    now_iso = _iso_utc()
    try:
        with get_connection(db_path) as conn:
            conn.execute(
                """
                INSERT INTO security_audit_logs (
                    actor_user_id, target_user_id, event_type, actor_label, client_ip, detail, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    int(actor_user_id) if actor_user_id is not None else None,
                    int(target_user_id) if target_user_id is not None else None,
                    clean_event,
                    clean_actor,
                    masked_ip,
                    clean_detail,
                    now_iso,
                ),
            )
            conn.execute(
                """
                DELETE FROM security_audit_logs
                WHERE id NOT IN (
                    SELECT id FROM security_audit_logs ORDER BY id DESC LIMIT ?
                )
                """,
                (_AUDIT_RETENTION_MAX,),
            )
    except Exception:
        # Audit-Protokollierung darf reguläre Auth-Antworten nicht zum Absturz bringen
        return


def list_audit_logs(
    *,
    limit: int = 50,
    db_path: str | Path | None = None,
) -> list[dict[str, Any]]:
    capped = max(1, min(200, int(limit)))
    with get_connection(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, actor_user_id, target_user_id, event_type, actor_label, client_ip, detail, created_at
            FROM security_audit_logs
            ORDER BY id DESC
            LIMIT ?
            """,
            (capped,),
        ).fetchall()
    return [
        {
            "id": int(r["id"]),
            "actorUserId": int(r["actor_user_id"]) if r["actor_user_id"] is not None else None,
            "targetUserId": int(r["target_user_id"]) if r["target_user_id"] is not None else None,
            "eventType": str(r["event_type"] or ""),
            "actorLabel": str(r["actor_label"] or ""),
            "clientIp": str(r["client_ip"] or ""),
            "detail": str(r["detail"] or ""),
            "createdAt": str(r["created_at"] or ""),
        }
        for r in rows
    ]


def get_quota_limit(action_kind: str) -> int:
    env_key, default_val = _DEFAULT_QUOTAS.get(action_kind, ("SPARKUECHE_QUOTA_DEFAULT_DAILY", 0))
    raw = (os.getenv(env_key) or "").strip()
    if raw:
        if raw.lower() in ("0", "off", "none", "unlimited"):
            return 0
        try:
            parsed = int(raw)
            if parsed <= 0:
                return 0
            return min(5000, parsed)
        except ValueError:
            pass
    return default_val


def check_and_consume_quota(
    user_id: int,
    action_kind: str,
    *,
    units: int = 1,
    day_iso: str | None = None,
    db_path: str | Path | None = None,
) -> dict[str, int]:
    uid = int(user_id)
    kind = (action_kind or "default").strip()[:32]
    step = max(1, int(units))
    limit = get_quota_limit(kind)
    day = day_iso or _today_utc()
    now_iso = _iso_utc()
    with get_connection(db_path) as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute(
            "SELECT used_count FROM usage_quotas WHERE user_id = ? AND day_iso = ? AND action_kind = ?",
            (uid, day, kind),
        ).fetchone()
        current = int(row["used_count"] or 0) if row else 0
        if limit > 0 and current + step > limit:
            raise QuotaExceededError(kind, limit, current)
        new_val = current + step
        conn.execute(
            """
            INSERT INTO usage_quotas (user_id, day_iso, action_kind, used_count, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(user_id, day_iso, action_kind) DO UPDATE SET
                used_count = excluded.used_count,
                updated_at = excluded.updated_at
            """,
            (uid, day, kind, new_val, now_iso),
        )
    return {
        "used": new_val,
        "limit": limit,
        "remaining": max(0, limit - new_val) if limit > 0 else 0,
    }


def get_user_quota_summary(
    user_id: int,
    *,
    day_iso: str | None = None,
    db_path: str | Path | None = None,
) -> dict[str, dict[str, int]]:
    uid = int(user_id)
    day = day_iso or _today_utc()
    with get_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT action_kind, used_count FROM usage_quotas WHERE user_id = ? AND day_iso = ?",
            (uid, day),
        ).fetchall()
    used_map = {str(r["action_kind"]): int(r["used_count"] or 0) for r in rows}
    out: dict[str, dict[str, int]] = {}
    for kind in _DEFAULT_QUOTAS:
        limit = get_quota_limit(kind)
        used = used_map.get(kind, 0)
        out[kind] = {
            "used": used,
            "limit": limit,
            "remaining": max(0, limit - used) if limit > 0 else 0,
        }
    return out


def get_max_user_storage_mb() -> int:
    raw = (os.getenv("SPARKUECHE_MAX_USER_STORAGE_MB") or "250").strip()
    try:
        return max(10, min(20480, int(raw)))
    except ValueError:
        return 250


def measure_user_media_bytes(user_id: int) -> int:
    root = (config.DATA_DIR / f"user_{int(user_id)}").resolve()
    if not root.exists():
        return 0
    total = 0
    for path in root.rglob("*"):
        if path.is_file():
            try:
                total += path.stat().st_size
            except OSError:
                continue
    return total


def assert_user_storage_budget(user_id: int, incoming_bytes: int = 0) -> None:
    limit_mb = get_max_user_storage_mb()
    used_bytes = measure_user_media_bytes(user_id)
    if (used_bytes + max(0, int(incoming_bytes))) > limit_mb * 1024 * 1024:
        raise StorageLimitError(used_bytes / (1024 * 1024), limit_mb)


def purge_user_media_dir(user_id: int) -> None:
    root = (config.DATA_DIR / f"user_{int(user_id)}").resolve()
    data_root = config.DATA_DIR.resolve()
    try:
        root.relative_to(data_root)
    except ValueError:
        return
    if root.exists() and root.is_dir():
        shutil.rmtree(root, ignore_errors=True)


def get_latest_backup_summary(*, backup_dir: Path | None = None) -> dict[str, Any]:
    dest_root = (
        backup_dir
        or Path(os.getenv("SPARKUECHE_BACKUP_DIR") or "/home/faule/Sparkueche_backups")
    ).expanduser()
    if not dest_root.exists() or not dest_root.is_dir():
        return {
            "available": False,
            "archiveCount": 0,
            "latestFile": "",
            "latestAt": "",
            "latestMtime": "",
            "latestSizeKb": 0.0,
            "latestSizeBytes": 0,
        }
    archives = sorted(dest_root.glob("spar_kueche_*.db.gz"), key=lambda p: p.stat().st_mtime, reverse=True)
    if not archives:
        return {
            "available": False,
            "archiveCount": 0,
            "latestFile": "",
            "latestAt": "",
            "latestMtime": "",
            "latestSizeKb": 0.0,
            "latestSizeBytes": 0,
        }
    latest = archives[0]
    st = latest.stat()
    mtime_iso = datetime.fromtimestamp(st.st_mtime, tz=UTC).replace(microsecond=0).isoformat()
    return {
        "available": True,
        "archiveCount": len(archives),
        "latestFile": latest.name,
        "latestAt": mtime_iso,
        "latestMtime": mtime_iso,
        "latestSizeKb": round(st.st_size / 1024.0, 1),
        "latestSizeBytes": int(st.st_size),
    }
