"""Lokale Benutzerverwaltung, scrypt-Passwort-Hashing und gehashte Sitzungs-Tokens."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import struct
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import quote

from db.connection import get_connection, seed_user_defaults

_USERNAME_RE = re.compile(r"^[a-z0-9._-]{2,32}$")
_EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,24}$")
_TEMP_PW_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_VALID_ROLES = frozenset({"admin", "member"})
_MIN_PASSWORD_LEN = 10
_MAX_PASSWORD_LEN = 256
_INVITE_SETTING_DEFAULTS: dict[str, Any] = {
    "invitesEnabled": True,
    "defaultRole": "member",
    "defaultExpiryHours": 168,
    "maxPendingInvites": 50,
    "defaultPersonalNote": "",
}
_MAX_FAILED_ATTEMPTS = 5
_LOCKOUT_SECONDS = 300
_SCRYPT_N = 1 << 14
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_DKLEN = 32
_DUMMY_HASH = (
    f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}$"
    + ("00" * 16)
    + "$"
    + ("00" * _SCRYPT_DKLEN)
)


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _iso_utc(dt: datetime) -> str:
    return dt.astimezone(UTC).replace(microsecond=0).isoformat()


def _parse_iso_utc(raw: str) -> datetime | None:
    if not raw:
        return None
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _session_ttl_days() -> int:
    raw = (os.getenv("SPARKUECHE_SESSION_DAYS") or "7").strip()
    try:
        days = int(raw)
    except ValueError:
        days = 7
    return max(1, min(30, days))


def normalize_username(username: str) -> str:
    cleaned = (username or "").strip().lower()
    if not _USERNAME_RE.match(cleaned):
        raise ValueError("Benutzername darf 2–32 Zeichen (a–z, 0–9, ., _, -) enthalten.")
    return cleaned


def normalize_email(email: str) -> str:
    cleaned = (email or "").strip().lower()
    if not cleaned or len(cleaned) > 160 or not _EMAIL_RE.match(cleaned):
        raise ValueError("Bitte eine gültige E-Mail-Adresse eingeben.")
    if any(ch in cleaned for ch in ("\r", "\n", "\0")):
        raise ValueError("Ungültige Zeichen in der E-Mail-Adresse.")
    return cleaned


def generate_temporary_password() -> str:
    groups = [
        "".join(secrets.choice(_TEMP_PW_ALPHABET) for _ in range(4))
        for _ in range(3)
    ]
    return "SK-" + "-".join(groups)


def hash_email(email: str) -> str:
    return hashlib.sha256(normalize_email(email).encode("utf-8")).hexdigest()


def mask_email_hint(email: str) -> str:
    cleaned = normalize_email(email)
    local, _, domain = cleaned.partition("@")
    dom_name, dot, tld = domain.partition(".")
    masked_local = f"{local[0]}***" if local else "***"
    masked_dom = f"{dom_name[0]}***" if dom_name else "***"
    suffix = f"{dot}{tld}" if dot and tld else ""
    return f"{masked_local}@{masked_dom}{suffix}"


def _generate_placeholder_username(conn: sqlite3.Connection) -> str:
    while True:
        candidate = f"gast-{secrets.token_hex(4)}"
        if not conn.execute("SELECT 1 FROM users WHERE username = ?", (candidate,)).fetchone():
            return candidate


def validate_password(password: str) -> str:
    if not isinstance(password, str):
        raise ValueError("Passwort fehlt.")
    if len(password) < _MIN_PASSWORD_LEN:
        raise ValueError(f"Passwort muss mindestens {_MIN_PASSWORD_LEN} Zeichen lang sein.")
    if len(password) > _MAX_PASSWORD_LEN:
        raise ValueError(f"Passwort darf höchstens {_MAX_PASSWORD_LEN} Zeichen lang sein.")
    return password


def hash_password(password: str) -> str:
    validate_password(password)
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_DKLEN,
    )
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${salt.hex()}${digest.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    if not isinstance(password, str) or len(password) > _MAX_PASSWORD_LEN:
        return False
    parts = (stored_hash or "").split("$")
    if len(parts) != 6 or parts[0] != "scrypt":
        return False
    try:
        n = int(parts[1])
        r = int(parts[2])
        p = int(parts[3])
        salt = bytes.fromhex(parts[4])
        expected = bytes.fromhex(parts[5])
    except ValueError:
        return False
    if n < 1024 or n > (1 << 20) or r < 1 or p < 1 or not salt or not expected:
        return False
    try:
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=n,
            r=r,
            p=p,
            dklen=len(expected),
            maxmem=max(64 * 1024 * 1024, 256 * n * r),
        )
    except ValueError:
        return False
    return hmac.compare_digest(actual, expected)


def hash_session_token(token: str) -> str:
    return hashlib.sha256((token or "").encode("utf-8")).hexdigest()


_VALID_AVATAR_COLORS = ("rose", "emerald", "sky", "amber", "violet", "slate")


def normalize_avatar_color(color: str | None) -> str:
    cleaned = (color or "").strip().lower()
    if cleaned in _VALID_AVATAR_COLORS:
        return cleaned
    return "rose"


def is_username_available(
    username: str,
    *,
    exclude_user_id: int | None = None,
    db_path: str | Path | None = None,
) -> tuple[bool, str]:
    """Prüft Format & Verfügbarkeit eines Benutzernamens (gibt Grund bei Ablehnung zurück)."""
    try:
        clean = normalize_username(username)
    except ValueError as exc:
        return False, str(exc)
    with get_connection(db_path) as conn:
        if exclude_user_id is not None:
            row = conn.execute(
                "SELECT 1 FROM users WHERE username = ? AND id != ?",
                (clean, int(exclude_user_id)),
            ).fetchone()
        else:
            row = conn.execute(
                "SELECT 1 FROM users WHERE username = ?",
                (clean,),
            ).fetchone()
    if row:
        return False, "Dieser Benutzername ist bereits vergeben."
    return True, ""


def _public_user(row: sqlite3.Row, *, active_session_count: int | None = None) -> dict[str, Any]:
    keys = set(row.keys())
    profile_completed = bool(row["profile_completed"]) if "profile_completed" in keys else True
    avatar_color = normalize_avatar_color(str(row["avatar_color"] or "rose")) if "avatar_color" in keys else "rose"
    result: dict[str, Any] = {
        "id": int(row["id"]),
        "username": str(row["username"]),
        "display_name": str(row["display_name"] or ("" if not profile_completed else row["username"])),
        "avatar_color": avatar_color,
        "email": str(row["email"] or "") if "email" in keys else "",
        "email_hint": str(row["email_hint"] or "") if "email_hint" in keys else "",
        "role": str(row["role"]),
        "is_active": bool(row["is_active"]),
        "must_change_password": bool(row["must_change_password"]) if "must_change_password" in keys else False,
        "profile_completed": profile_completed,
        "invite_expires_at": str(row["invite_expires_at"] or "") if "invite_expires_at" in keys else "",
        "invited_by": str(row["invited_by"] or "") if "invited_by" in keys else "",
        "last_login_at": str(row["last_login_at"] or "") if "last_login_at" in keys else "",
        "created_at": str(row["created_at"] or ""),
        "display_label": str(row["display_name"] or row["username"]),
        "is_self": True,
    }
    if active_session_count is not None:
        result["active_session_count"] = int(active_session_count)
    return result


def _admin_user_summary(
    row: sqlite3.Row,
    *,
    actor_user_id: int,
    active_session_count: int | None = None,
) -> dict[str, Any]:
    """Reduzierte Ansicht für Admins: private Daten anderer Konten (Benutzername, Name, E-Mail) bleiben verborgen."""
    uid = int(row["id"])
    if uid == int(actor_user_id):
        return _public_user(row, active_session_count=active_session_count)
    keys = set(row.keys())
    profile_completed = bool(row["profile_completed"]) if "profile_completed" in keys else True
    must_change = bool(row["must_change_password"]) if "must_change_password" in keys else False
    # Masked email hint is only shown while the initial invite has not yet been completed.
    safe_hint = str(row["email_hint"] or "") if ("email_hint" in keys and must_change and not profile_completed) else ""
    locked_until_raw = str(row["locked_until"] or "") if "locked_until" in keys else ""
    locked_dt = _parse_iso_utc(locked_until_raw) if locked_until_raw else None
    is_locked = bool(locked_dt and locked_dt > _utc_now())
    failed_attempts = int(row["failed_attempts"] or 0) if "failed_attempts" in keys else 0
    result: dict[str, Any] = {
        "id": uid,
        "username": "",
        "display_name": "",
        "email": "",
        "email_hint": safe_hint,
        "display_label": f"Konto #{uid}",
        "is_self": False,
        "role": str(row["role"]),
        "is_active": bool(row["is_active"]),
        "must_change_password": must_change,
        "profile_completed": profile_completed,
        "invite_expires_at": str(row["invite_expires_at"] or "") if "invite_expires_at" in keys else "",
        "invited_by": str(row["invited_by"] or "") if "invited_by" in keys else "",
        "last_login_at": str(row["last_login_at"] or "") if "last_login_at" in keys else "",
        "is_locked": is_locked,
        "locked_until": locked_until_raw if is_locked else "",
        "failed_attempts": failed_attempts,
        "created_at": str(row["created_at"] or ""),
    }
    if active_session_count is not None:
        result["active_session_count"] = int(active_session_count)
    return result


def _require_active_admin(conn: sqlite3.Connection, actor_user_id: int) -> None:
    actor = conn.execute(
        "SELECT role, is_active FROM users WHERE id = ?",
        (int(actor_user_id),),
    ).fetchone()
    if not actor or not actor["is_active"] or actor["role"] != "admin":
        raise PermissionError("Nur aktive Administrator-Konten dürfen Haushaltskonten verwalten.")


def has_any_users(*, db_path: str | Path | None = None) -> bool:
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()
    return bool(row and int(row["cnt"]) > 0)


def create_initial_admin(
    username: str,
    password: str,
    display_name: str = "",
    *,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Legt das allererste Admin-Konto atomar an (deaktiviert sich sofort danach)."""
    clean_user = normalize_username(username)
    pw_hash = hash_password(password)
    clean_name = (display_name or clean_user).strip()[:60] or clean_user
    with get_connection(db_path) as conn:
        conn.execute("BEGIN IMMEDIATE")
        existing = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()
        if existing and int(existing["cnt"]) > 0:
            raise ValueError("Die Ersteinrichtung ist bereits abgeschlossen. Bitte melde dich an.")
        cur = conn.execute(
            """
            INSERT INTO users (id, username, display_name, password_hash, role, is_active, created_at)
            VALUES (1, ?, ?, ?, 'admin', 1, ?)
            """,
            (clean_user, clean_name, pw_hash, _iso_utc(_utc_now())),
        )
        user_id = int(cur.lastrowid)
        seed_user_defaults(user_id, conn)
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return _public_user(row)


def create_user(
    actor_user_id: int,
    username: str,
    password: str,
    *,
    display_name: str = "",
    role: str = "member",
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    clean_user = normalize_username(username)
    clean_role = (role or "member").strip().lower()
    if clean_role not in _VALID_ROLES:
        raise ValueError("Ungültige Rolle. Erlaubt sind 'admin' oder 'member'.")
    pw_hash = hash_password(password)
    clean_name = (display_name or clean_user).strip()[:60] or clean_user
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        try:
            cur = conn.execute(
                """
                INSERT INTO users (username, display_name, password_hash, role, is_active, created_at)
                VALUES (?, ?, ?, ?, 1, ?)
                """,
                (clean_user, clean_name, pw_hash, clean_role, _iso_utc(_utc_now())),
            )
        except sqlite3.IntegrityError as exc:
            raise ValueError(f"Benutzername '{clean_user}' ist bereits vergeben.") from exc
        user_id = int(cur.lastrowid)
        seed_user_defaults(user_id, conn)
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return _public_user(row)


def list_users(actor_user_id: int, *, db_path: str | Path | None = None) -> list[dict[str, Any]]:
    now_iso = _iso_utc(_utc_now())
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        session_rows = conn.execute(
            "SELECT user_id, COUNT(*) AS cnt FROM sessions WHERE expires_at > ? GROUP BY user_id",
            (now_iso,),
        ).fetchall()
        session_counts = {int(sr["user_id"]): int(sr["cnt"]) for sr in session_rows}
        rows = conn.execute("SELECT * FROM users ORDER BY id ASC").fetchall()
    return [
        _admin_user_summary(r, actor_user_id=actor_user_id, active_session_count=session_counts.get(int(r["id"]), 0))
        for r in rows
    ]


def _ensure_not_last_active_admin(conn: sqlite3.Connection, target_user_id: int) -> None:
    target = conn.execute(
        "SELECT role, is_active FROM users WHERE id = ?",
        (int(target_user_id),),
    ).fetchone()
    if not target:
        raise ValueError("Zielkonto wurde nicht gefunden.")
    if str(target["role"]) == "admin" and bool(target["is_active"]):
        other = conn.execute(
            "SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1 AND id != ?",
            (int(target_user_id),),
        ).fetchone()
        if not other or int(other["cnt"]) == 0:
            raise ValueError("Das letzte aktive Administrator-Konto darf nicht herabgestuft oder deaktiviert werden.")


def set_user_active(
    actor_user_id: int,
    target_user_id: int,
    is_active: bool,
    *,
    db_path: str | Path | None = None,
) -> None:
    if int(actor_user_id) == int(target_user_id) and not is_active:
        raise ValueError("Du kannst dein eigenes aktives Admin-Konto nicht deaktivieren.")
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        if not is_active:
            _ensure_not_last_active_admin(conn, target_user_id)
        cur = conn.execute(
            "UPDATE users SET is_active = ? WHERE id = ?",
            (1 if is_active else 0, int(target_user_id)),
        )
        if cur.rowcount == 0:
            raise ValueError("Zielkonto wurde nicht gefunden.")
        if not is_active:
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (int(target_user_id),))


def admin_unlock_user(
    actor_user_id: int,
    target_user_id: int,
    *,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Hebt eine vorübergehende Login-Sperre (failed_attempts / locked_until) für ein Konto auf."""
    uid = int(target_user_id)
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        cur = conn.execute(
            "UPDATE users SET failed_attempts = 0, locked_until = '' WHERE id = ?",
            (uid,),
        )
        if cur.rowcount == 0:
            raise ValueError("Zielkonto wurde nicht gefunden.")
    return {"unlockedUserId": uid, "label": f"Konto #{uid}"}


def update_user_role(
    actor_user_id: int,
    target_user_id: int,
    role: str,
    *,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    clean_role = (role or "").strip().lower()
    if clean_role not in _VALID_ROLES:
        raise ValueError("Ungültige Rolle. Erlaubt sind 'admin' oder 'member'.")
    if int(actor_user_id) == int(target_user_id) and clean_role != "admin":
        raise ValueError("Du kannst deine eigene Administrator-Rolle nicht entfernen.")
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        if clean_role != "admin":
            _ensure_not_last_active_admin(conn, target_user_id)
        target = conn.execute("SELECT * FROM users WHERE id = ?", (int(target_user_id),)).fetchone()
        if not target:
            raise ValueError("Zielkonto wurde nicht gefunden.")
        previous_role = str(target["role"])
        conn.execute(
            "UPDATE users SET role = ? WHERE id = ?",
            (clean_role, int(target_user_id)),
        )
        if previous_role != clean_role:
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (int(target_user_id),))
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (int(target_user_id),)).fetchone()
    return _admin_user_summary(
        updated,
        actor_user_id=actor_user_id,
        active_session_count=0 if previous_role != clean_role else None,
    )


def update_own_profile(
    user_id: int,
    *,
    username: str | None = None,
    display_name: str | None = None,
    avatar_color: str | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (int(user_id),)).fetchone()
        if not row or not row["is_active"]:
            raise ValueError("Benutzerkonto wurde nicht gefunden.")
        keys = set(row.keys())
        profile_completed = bool(row["profile_completed"]) if "profile_completed" in keys else True
        current_username = str(row["username"])
        if username is not None and username.strip():
            requested_username = normalize_username(username)
            if profile_completed and requested_username != current_username.lower():
                raise ValueError("Dein Benutzername wurde dauerhaft festgelegt und kann nicht geändert werden.")
            next_username = requested_username
        else:
            next_username = current_username
        next_name = (
            (display_name or "").strip()[:60]
            if display_name is not None
            else str(row["display_name"] or "")
        )
        current_color = str(row["avatar_color"] or "rose") if "avatar_color" in keys else "rose"
        next_color = normalize_avatar_color(avatar_color) if avatar_color is not None else normalize_avatar_color(current_color)
        try:
            conn.execute(
                "UPDATE users SET username = ?, display_name = ?, avatar_color = ?, profile_completed = 1 WHERE id = ?",
                (next_username, next_name, next_color, int(user_id)),
            )
        except sqlite3.IntegrityError as exc:
            raise ValueError("Dieser Benutzername ist bereits vergeben. Bitte wähle einen anderen.") from exc
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (int(user_id),)).fetchone()
    return _public_user(updated)


def reset_password(
    actor_user_id: int,
    target_user_id: int,
    new_password: str,
    *,
    require_change: bool = False,
    db_path: str | Path | None = None,
) -> None:
    pw_hash = hash_password(new_password)
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        cur = conn.execute(
            """
            UPDATE users
            SET password_hash = ?, must_change_password = ?, failed_attempts = 0, locked_until = ''
            WHERE id = ?
            """,
            (pw_hash, 1 if require_change else 0, int(target_user_id)),
        )
        if cur.rowcount == 0:
            raise ValueError("Zielkonto wurde nicht gefunden.")
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (int(target_user_id),))


def reset_user_with_temp_password(
    actor_user_id: int,
    target_user_id: int,
    *,
    expires_hours: int = 168,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    ref = now or _utc_now()
    ttl = max(1, min(720, int(expires_hours)))
    expires_iso = _iso_utc(ref + timedelta(hours=ttl))
    temp_password = generate_temporary_password()
    pw_hash = hash_password(temp_password)
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        target = conn.execute("SELECT * FROM users WHERE id = ?", (int(target_user_id),)).fetchone()
        if not target:
            raise ValueError("Zielkonto wurde nicht gefunden.")
        conn.execute(
            """
            UPDATE users
            SET password_hash = ?,
                must_change_password = 1,
                invite_expires_at = ?,
                is_active = 1,
                failed_attempts = 0,
                locked_until = ''
            WHERE id = ?
            """,
            (pw_hash, expires_iso, int(target_user_id)),
        )
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (int(target_user_id),))
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (int(target_user_id),)).fetchone()
    return {
        "user": _admin_user_summary(updated, actor_user_id=actor_user_id, active_session_count=0),
        "temporaryPassword": temp_password,
        "expiresAt": expires_iso,
    }


def revoke_sessions_for_other_user(
    actor_user_id: int,
    target_user_id: int,
    *,
    keep_token: str | None = None,
    db_path: str | Path | None = None,
) -> int:
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        target = conn.execute("SELECT id FROM users WHERE id = ?", (int(target_user_id),)).fetchone()
        if not target:
            raise ValueError("Zielkonto wurde nicht gefunden.")
        if keep_token and int(actor_user_id) == int(target_user_id):
            cur = conn.execute(
                "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
                (int(target_user_id), hash_session_token(keep_token)),
            )
        else:
            cur = conn.execute("DELETE FROM sessions WHERE user_id = ?", (int(target_user_id),))
        return int(cur.rowcount or 0)


def _read_invite_settings(conn: sqlite3.Connection) -> dict[str, Any]:
    settings = dict(_INVITE_SETTING_DEFAULTS)
    updated_at = ""
    updated_by = ""
    rows = conn.execute(
        "SELECT key, value, updated_at, updated_by FROM admin_settings WHERE key LIKE 'invite.%'"
    ).fetchall()
    for row in rows:
        k = str(row["key"])
        v = str(row["value"] or "")
        if row["updated_at"] and str(row["updated_at"]) > updated_at:
            updated_at = str(row["updated_at"])
            updated_by = str(row["updated_by"] or "")
        if k == "invite.invitesEnabled":
            settings["invitesEnabled"] = v != "0"
        elif k == "invite.defaultRole" and v in _VALID_ROLES:
            settings["defaultRole"] = v
        elif k == "invite.defaultExpiryHours":
            try:
                settings["defaultExpiryHours"] = max(1, min(720, int(v)))
            except ValueError:
                pass
        elif k == "invite.maxPendingInvites":
            try:
                settings["maxPendingInvites"] = max(1, min(500, int(v)))
            except ValueError:
                pass
        elif k == "invite.defaultPersonalNote":
            settings["defaultPersonalNote"] = v[:400]
    settings["updatedAt"] = updated_at or None
    settings["updatedBy"] = updated_by or None
    return settings


def get_invite_settings(*, db_path: str | Path | None = None) -> dict[str, Any]:
    with get_connection(db_path) as conn:
        return _read_invite_settings(conn)


def update_invite_settings(
    actor_user_id: int,
    *,
    invites_enabled: bool | None = None,
    default_role: str | None = None,
    default_expiry_hours: int | None = None,
    max_pending_invites: int | None = None,
    default_personal_note: str | None = None,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    ref = now or _utc_now()
    now_iso = _iso_utc(ref)
    updates: dict[str, str] = {}
    if invites_enabled is not None:
        updates["invite.invitesEnabled"] = "1" if invites_enabled else "0"
    if default_role is not None:
        clean_role = default_role.strip().lower()
        if clean_role not in _VALID_ROLES:
            raise ValueError("Ungültige Standard-Rolle.")
        updates["invite.defaultRole"] = clean_role
    if default_expiry_hours is not None:
        updates["invite.defaultExpiryHours"] = str(max(1, min(720, int(default_expiry_hours))))
    if max_pending_invites is not None:
        updates["invite.maxPendingInvites"] = str(max(1, min(500, int(max_pending_invites))))
    if default_personal_note is not None:
        updates["invite.defaultPersonalNote"] = (default_personal_note or "").replace("\0", "").strip()[:400]

    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        actor_row = conn.execute("SELECT username FROM users WHERE id = ?", (int(actor_user_id),)).fetchone()
        actor_name = str(actor_row["username"]) if actor_row else str(actor_user_id)
        for key, value in updates.items():
            conn.execute(
                """
                INSERT INTO admin_settings (key, value, updated_at, updated_by)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET
                    value = excluded.value,
                    updated_at = excluded.updated_at,
                    updated_by = excluded.updated_by
                """,
                (key, value, now_iso, actor_name),
            )
        return _read_invite_settings(conn)


def create_email_invite_user(
    actor_user_id: int,
    *,
    email: str,
    role: str = "member",
    expires_hours: int = 168,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Erstellt oder erneuert eine datenschutzfreundliche E-Mail-Einladung (nur E-Mail-Hash + Hinweis)."""
    clean_email = normalize_email(email)
    email_digest = hashlib.sha256(clean_email.encode("utf-8")).hexdigest()
    email_hint = mask_email_hint(clean_email)
    clean_role = (role or "member").strip().lower()
    if clean_role not in _VALID_ROLES:
        raise ValueError("Ungültige Rolle. Erlaubt sind 'admin' oder 'member'.")
    ttl_hours = max(1, min(720, int(expires_hours)))
    ref = now or _utc_now()
    now_iso = _iso_utc(ref)
    expires_iso = _iso_utc(ref + timedelta(hours=ttl_hours))
    temp_password = generate_temporary_password()
    pw_hash = hash_password(temp_password)

    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        settings = _read_invite_settings(conn)
        if not settings["invitesEnabled"]:
            raise ValueError("Neue Einladungen sind aktuell pausiert. Aktiviere sie unter „Einladungs-Regeln“.")
        actor_row = conn.execute("SELECT id, username FROM users WHERE id = ?", (int(actor_user_id),)).fetchone()
        inviter_label = f"Admin #{actor_row['id']}" if actor_row else "Admin"

        existing = conn.execute(
            "SELECT * FROM users WHERE email_hash = ? OR (email != '' AND LOWER(email) = ?)",
            (email_digest, clean_email),
        ).fetchone()

        if existing:
            if not bool(existing["must_change_password"]) and bool(existing["is_active"]):
                raise ValueError(
                    "Für diese E-Mail-Adresse existiert bereits ein aktives Konto."
                )
            conn.execute(
                """
                UPDATE users
                SET password_hash = ?,
                    email = '',
                    email_hash = ?,
                    email_hint = ?,
                    role = ?,
                    is_active = 1,
                    must_change_password = 1,
                    invite_expires_at = ?,
                    invited_by = ?,
                    failed_attempts = 0,
                    locked_until = ''
                WHERE id = ?
                """,
                (pw_hash, email_digest, email_hint, clean_role, expires_iso, inviter_label, int(existing["id"])),
            )
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (int(existing["id"]),))
            user_id = int(existing["id"])
            resent = True
        else:
            pending_row = conn.execute(
                """
                SELECT COUNT(*) AS cnt FROM users
                WHERE must_change_password = 1 AND is_active = 1 AND (invite_expires_at = '' OR invite_expires_at > ?)
                """,
                (now_iso,),
            ).fetchone()
            pending_count = int(pending_row["cnt"]) if pending_row else 0
            if pending_count >= int(settings["maxPendingInvites"]):
                raise ValueError(
                    f"Das Limit von {settings['maxPendingInvites']} offenen Einladungen ist erreicht."
                )
            placeholder_username = _generate_placeholder_username(conn)
            cur = conn.execute(
                """
                INSERT INTO users (
                    username, display_name, email, email_hash, email_hint, password_hash, role,
                    is_active, must_change_password, profile_completed, invite_expires_at, invited_by, created_at
                )
                VALUES (?, '', '', ?, ?, ?, ?, 1, 1, 0, ?, ?, ?)
                """,
                (placeholder_username, email_digest, email_hint, pw_hash, clean_role, expires_iso, inviter_label, now_iso),
            )
            user_id = int(cur.lastrowid)
            seed_user_defaults(user_id, conn)
            resent = False

        user_row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return {
        "user": _admin_user_summary(user_row, actor_user_id=actor_user_id, active_session_count=0),
        "temporaryPassword": temp_password,
        "expiresAt": expires_iso,
        "inviterName": "dem SparKüche-Admin",
        "resent": resent,
        "emailHint": email_hint,
    }


def change_own_password(
    user_id: int,
    current_password: str,
    new_password: str,
    *,
    new_username: str | None = None,
    display_name: str | None = None,
    avatar_color: str | None = None,
    keep_token: str | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    if current_password and current_password == new_password:
        raise ValueError("Das neue Passwort muss sich vom bisherigen Passwort unterscheiden.")
    pw_hash = hash_password(new_password)
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (int(user_id),)).fetchone()
        if not row or not row["is_active"]:
            raise ValueError("Benutzerkonto wurde nicht gefunden.")
        keys = set(row.keys())
        must_change = bool(row["must_change_password"]) if "must_change_password" in keys else False
        # Require current password verification for normal changes; allow skipping re-entry during
        # first-login onboarding because the user just authenticated with the one-time start password.
        if not must_change or current_password:
            if not verify_password(current_password, str(row["password_hash"])):
                raise ValueError("Aktuelles Passwort stimmt nicht.")
        if verify_password(new_password, str(row["password_hash"])):
            raise ValueError("Das neue Passwort muss sich vom Startpasswort unterscheiden.")
        profile_completed = bool(row["profile_completed"]) if "profile_completed" in keys else True
        next_username = str(row["username"])
        next_display_name = str(row["display_name"] or "")
        current_color = str(row["avatar_color"] or "rose") if "avatar_color" in keys else "rose"
        next_color = normalize_avatar_color(avatar_color) if avatar_color is not None else normalize_avatar_color(current_color)
        if new_username is not None and new_username.strip():
            next_username = normalize_username(new_username)
        elif not profile_completed:
            raise ValueError("Bitte wähle deinen eigenen Benutzernamen (2–32 Zeichen: a–z, 0–9, ., _, -).")
        if display_name is not None:
            next_display_name = display_name.strip()[:60]
        try:
            conn.execute(
                """
                UPDATE users
                SET username = ?,
                    display_name = ?,
                    avatar_color = ?,
                    email_hint = '',
                    password_hash = ?,
                    must_change_password = 0,
                    profile_completed = 1,
                    invite_expires_at = '',
                    failed_attempts = 0,
                    locked_until = ''
                WHERE id = ?
                """,
                (next_username, next_display_name, next_color, pw_hash, int(user_id)),
            )
        except sqlite3.IntegrityError as exc:
            raise ValueError("Dieser Benutzername ist bereits vergeben. Bitte wähle einen anderen.") from exc
        if keep_token:
            conn.execute(
                "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
                (int(user_id), hash_session_token(keep_token)),
            )
        else:
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (int(user_id),))
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (int(user_id),)).fetchone()
    return _public_user(updated)


def authenticate_user(
    username: str,
    password: str,
    *,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> tuple[dict[str, Any] | None, str]:
    """Prüft Zugangsdaten per Benutzername oder E-Mail mit Sperre nach 5 Fehlversuchen."""
    ref = now or _utc_now()
    cleaned = (username or "").strip().lower()
    if not cleaned or not password:
        return None, "Bitte Benutzername oder E-Mail und Passwort eingeben."

    with get_connection(db_path) as conn:
        email_digest = hashlib.sha256(cleaned.encode("utf-8")).hexdigest() if "@" in cleaned else ""
        row = conn.execute(
            """
            SELECT * FROM users
            WHERE username = ?
               OR (? != '' AND email_hash = ?)
               OR (email != '' AND LOWER(email) = ?)
            """,
            (cleaned, email_digest, email_digest, cleaned),
        ).fetchone()
        if not row:
            verify_password(password, _DUMMY_HASH)
            return None, "Benutzername/E-Mail oder Passwort ist falsch."

        if not row["is_active"]:
            verify_password(password, _DUMMY_HASH)
            return None, "Dieses Konto ist deaktiviert. Bitte wende dich an den Haushalts-Admin."

        locked_dt = _parse_iso_utc(str(row["locked_until"] or ""))
        if locked_dt and locked_dt > ref:
            wait_min = max(1, int((locked_dt - ref).total_seconds() + 59) // 60)
            return None, f"Zu viele Fehlversuche. Bitte in ca. {wait_min} Minute(n) erneut versuchen."

        if bool(row["must_change_password"]) and str(row["invite_expires_at"] or ""):
            exp_dt = _parse_iso_utc(str(row["invite_expires_at"]))
            if exp_dt and exp_dt <= ref:
                verify_password(password, _DUMMY_HASH)
                return None, "Diese Einladung ist abgelaufen. Bitte fordere eine neue E-Mail-Einladung beim Admin an."

        if not verify_password(password, str(row["password_hash"])):
            attempts = int(row["failed_attempts"] or 0) + 1
            if attempts >= _MAX_FAILED_ATTEMPTS:
                until = _iso_utc(ref + timedelta(seconds=_LOCKOUT_SECONDS))
                conn.execute(
                    "UPDATE users SET failed_attempts = 0, locked_until = ? WHERE id = ?",
                    (until, int(row["id"])),
                )
                return None, "Zu viele Fehlversuche. Das Konto ist für 5 Minuten gesperrt."
            conn.execute(
                "UPDATE users SET failed_attempts = ?, locked_until = '' WHERE id = ?",
                (attempts, int(row["id"])),
            )
            return None, "Benutzername/E-Mail oder Passwort ist falsch."

        now_iso = _iso_utc(ref)
        conn.execute(
            "UPDATE users SET failed_attempts = 0, locked_until = '', last_login_at = ? WHERE id = ?",
            (now_iso, int(row["id"])),
        )
        updated = conn.execute("SELECT * FROM users WHERE id = ?", (int(row["id"]),)).fetchone()
        return _public_user(updated), ""


def create_session(user_id: int, *, now: datetime | None = None, db_path: str | Path | None = None) -> str:
    ref = now or _utc_now()
    token = secrets.token_urlsafe(32)
    token_hash = hash_session_token(token)
    expires = ref + timedelta(days=_session_ttl_days())
    now_iso = _iso_utc(ref)
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now_iso,))
        conn.execute(
            """
            INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (token_hash, int(user_id), now_iso, _iso_utc(expires), now_iso),
        )
    return token


def get_user_by_session_token(
    token: str,
    *,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any] | None:
    if not token or len(token) < 16:
        return None
    ref = now or _utc_now()
    now_iso = _iso_utc(ref)
    token_hash = hash_session_token(token)
    with get_connection(db_path) as conn:
        row = conn.execute(
            """
            SELECT u.*, s.expires_at
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = ?
            """,
            (token_hash,),
        ).fetchone()
        if not row:
            return None
        exp_dt = _parse_iso_utc(str(row["expires_at"] or ""))
        if not exp_dt or exp_dt <= ref or not row["is_active"]:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
            return None
        conn.execute(
            "UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?",
            (now_iso, token_hash),
        )
        return _public_user(row)


def revoke_session(token: str, *, db_path: str | Path | None = None) -> None:
    if not token:
        return
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (hash_session_token(token),))


def revoke_all_user_sessions(user_id: int, *, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (int(user_id),))


def _serialize_invitation_row(row: sqlite3.Row, *, now: datetime | None = None) -> dict[str, Any]:
    ref = now or _utc_now()
    exp_dt = _parse_iso_utc(str(row["expires_at"] or ""))
    uses_count = int(row["uses_count"] or 0)
    max_uses = int(row["max_uses"] or 1)
    revoked = bool(row["revoked"])
    expired = not exp_dt or exp_dt <= ref
    exhausted = uses_count >= max_uses
    if revoked:
        inv_status = "revoked"
    elif exhausted:
        inv_status = "used"
    elif expired:
        inv_status = "expired"
    else:
        inv_status = "active"
    return {
        "id": int(row["id"]),
        "codeHint": str(row["code_hint"] or ""),
        "invitedLabel": str(row["invited_label"] or ""),
        "role": str(row["role"] or "member"),
        "createdBy": str(row["created_by_name"] or ""),
        "createdAt": str(row["created_at"] or ""),
        "expiresAt": str(row["expires_at"] or ""),
        "maxUses": max_uses,
        "usesCount": uses_count,
        "revoked": revoked,
        "status": inv_status,
        "usedBy": f"Konto #{row['used_by_user_id']}" if row["used_by_user_id"] else "",
        "usedAt": str(row["used_at"] or ""),
    }


def create_invitation(
    actor_user_id: int,
    *,
    invited_label: str = "",
    role: str = "member",
    expires_hours: int = 72,
    max_uses: int = 1,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Erstellt einen zeitlich begrenzten Einladungslink/-code (nur Admin)."""
    clean_role = (role or "member").strip().lower()
    if clean_role not in _VALID_ROLES:
        raise ValueError("Ungültige Rolle. Erlaubt sind 'admin' oder 'member'.")
    clean_label = (invited_label or "").strip()[:80]
    ttl_hours = max(1, min(720, int(expires_hours)))
    uses_limit = max(1, min(25, int(max_uses)))

    ref = now or _utc_now()
    raw_token = secrets.token_urlsafe(24)
    token_hash = hash_session_token(raw_token)
    code_hint = f"{raw_token[:4]}…{raw_token[-4:]}"
    created_iso = _iso_utc(ref)
    expires_iso = _iso_utc(ref + timedelta(hours=ttl_hours))

    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        cur = conn.execute(
            """
            INSERT INTO invitations (
                token_hash, code_hint, invited_label, role,
                created_by, created_at, expires_at, max_uses
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                token_hash,
                code_hint,
                clean_label,
                clean_role,
                int(actor_user_id),
                created_iso,
                expires_iso,
                uses_limit,
            ),
        )
        inv_id = int(cur.lastrowid)
        row = conn.execute(
            """
            SELECT i.*, cu.username AS created_by_name, uu.username AS used_by_name
            FROM invitations i
            LEFT JOIN users cu ON cu.id = i.created_by
            LEFT JOIN users uu ON uu.id = i.used_by_user_id
            WHERE i.id = ?
            """,
            (inv_id,),
        ).fetchone()
    return {
        "invitation": _serialize_invitation_row(row, now=ref),
        "token": raw_token,
    }


def list_invitations(
    actor_user_id: int,
    *,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> list[dict[str, Any]]:
    ref = now or _utc_now()
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        rows = conn.execute(
            """
            SELECT i.*, cu.username AS created_by_name, uu.username AS used_by_name
            FROM invitations i
            LEFT JOIN users cu ON cu.id = i.created_by
            LEFT JOIN users uu ON uu.id = i.used_by_user_id
            ORDER BY i.id DESC
            LIMIT 100
            """
        ).fetchall()
    return [_serialize_invitation_row(r, now=ref) for r in rows]


def revoke_invitation(
    actor_user_id: int,
    invitation_id: int,
    *,
    db_path: str | Path | None = None,
) -> None:
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        cur = conn.execute(
            "UPDATE invitations SET revoked = 1 WHERE id = ?",
            (int(invitation_id),),
        )
        if cur.rowcount == 0:
            raise ValueError("Einladung wurde nicht gefunden.")


def validate_invitation(
    token: str,
    *,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any] | None:
    cleaned = (token or "").strip()
    if len(cleaned) < 16 or len(cleaned) > 128:
        return None
    ref = now or _utc_now()
    token_hash = hash_session_token(cleaned)
    with get_connection(db_path) as conn:
        row = conn.execute(
            """
            SELECT id, invited_label, role, expires_at, max_uses, uses_count, revoked
            FROM invitations
            WHERE token_hash = ?
            """,
            (token_hash,),
        ).fetchone()
    if not row or int(row["revoked"] or 0) != 0:
        return None
    exp_dt = _parse_iso_utc(str(row["expires_at"] or ""))
    if not exp_dt or exp_dt <= ref:
        return None
    max_uses = int(row["max_uses"] or 1)
    uses_count = int(row["uses_count"] or 0)
    if uses_count >= max_uses:
        return None
    return {
        "valid": True,
        "invitedLabel": str(row["invited_label"] or ""),
        "role": str(row["role"] or "member"),
        "expiresAt": str(row["expires_at"] or ""),
        "remainingUses": max(0, max_uses - uses_count),
    }


def accept_invitation(
    token: str,
    username: str,
    password: str,
    *,
    display_name: str = "",
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Löst einen gültigen Einladungslink atomar ein und legt das neue Konto an."""
    cleaned = (token or "").strip()
    if len(cleaned) < 16 or len(cleaned) > 128:
        raise ValueError("Einladung ungültig, abgelaufen oder bereits eingelöst.")
    clean_user = normalize_username(username)
    pw_hash = hash_password(password)
    clean_name = (display_name or clean_user).strip()[:60] or clean_user
    ref = now or _utc_now()
    now_iso = _iso_utc(ref)
    token_hash = hash_session_token(cleaned)

    with get_connection(db_path) as conn:
        conn.execute("BEGIN IMMEDIATE")
        inv = conn.execute(
            """
            SELECT id, role, expires_at, max_uses, uses_count, revoked
            FROM invitations
            WHERE token_hash = ?
            """,
            (token_hash,),
        ).fetchone()
        if not inv or int(inv["revoked"] or 0) != 0:
            raise ValueError("Einladung ungültig, abgelaufen oder bereits eingelöst.")
        exp_dt = _parse_iso_utc(str(inv["expires_at"] or ""))
        if not exp_dt or exp_dt <= ref:
            raise ValueError("Diese Einladung ist abgelaufen.")
        max_uses = int(inv["max_uses"] or 1)
        uses_count = int(inv["uses_count"] or 0)
        if uses_count >= max_uses:
            raise ValueError("Diese Einladung wurde bereits vollständig eingelöst.")
        role = str(inv["role"] or "member")
        if role not in _VALID_ROLES:
            role = "member"

        try:
            cur = conn.execute(
                """
                INSERT INTO users (username, display_name, password_hash, role, is_active, created_at)
                VALUES (?, ?, ?, ?, 1, ?)
                """,
                (clean_user, clean_name, pw_hash, role, now_iso),
            )
        except sqlite3.IntegrityError as exc:
            raise ValueError(f"Benutzername '{clean_user}' ist bereits vergeben.") from exc

        user_id = int(cur.lastrowid)
        upd = conn.execute(
            """
            UPDATE invitations
            SET uses_count = uses_count + 1,
                used_by_user_id = ?,
                used_at = ?
            WHERE id = ? AND revoked = 0 AND uses_count < max_uses
            """,
            (user_id, now_iso, int(inv["id"])),
        )
        if upd.rowcount != 1:
            raise ValueError("Einladung konnte nicht eingelöst werden.")

        seed_user_defaults(user_id, conn)
        user_row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return _public_user(user_row)


# ---------------------------------------------------------------------------
# Phase 5: TOTP 2FA (RFC 6238), Password Reset Links & DSGVO Export/Delete
# ---------------------------------------------------------------------------


def generate_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def compute_totp_code(secret: str, *, for_time: int | float | None = None, period: int = 30, digits: int = 6) -> str:
    cleaned = (secret or "").strip().replace(" ", "").upper()
    pad_len = (-len(cleaned)) % 8
    raw_secret = base64.b32decode(cleaned + ("=" * pad_len), casefold=True)
    ts = int(for_time if for_time is not None else _utc_now().timestamp())
    counter = ts // max(1, int(period))
    msg = struct.pack(">Q", counter)
    digest = hmac.new(raw_secret, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    binary = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(binary % (10**digits)).zfill(digits)


def verify_totp_code(
    secret: str,
    code: str,
    *,
    window: int = 1,
    for_time: int | float | None = None,
    period: int = 30,
) -> bool:
    digits = "".join(ch for ch in str(code or "") if ch.isdigit())
    if len(digits) != 6 or not secret:
        return False
    ts = int(for_time if for_time is not None else _utc_now().timestamp())
    try:
        for delta in range(-window, window + 1):
            expected = compute_totp_code(secret, for_time=ts + (delta * period), period=period)
            if hmac.compare_digest(digits, expected):
                return True
    except (ValueError, TypeError):
        return False
    return False


def build_totp_uri(secret: str, username: str, issuer: str = "SparKueche") -> str:
    label = f"{issuer}:{username}"
    return (
        f"otpauth://totp/{quote(label, safe=':')}"
        f"?secret={quote(secret, safe='')}&issuer={quote(issuer, safe='')}&algorithm=SHA1&digits=6&period=30"
    )


def _normalize_recovery_code(raw: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", (raw or "").upper())


def get_totp_status(user_id: int, *, db_path: str | Path | None = None) -> dict[str, Any]:
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT enabled, recovery_hashes_json, verified_at FROM user_totp WHERE user_id = ?",
            (int(user_id),),
        ).fetchone()
    if not row:
        return {
            "enabled": False,
            "pendingSetup": False,
            "recoveryCodesRemaining": 0,
            "remainingRecoveryCodes": 0,
            "enabledAt": "",
            "verifiedAt": "",
        }
    try:
        hashes = json.loads(str(row["recovery_hashes_json"] or "[]"))
        remaining = len(hashes) if isinstance(hashes, list) else 0
    except ValueError:
        remaining = 0
    enabled = bool(row["enabled"])
    rem_count = remaining if enabled else 0
    verified_at = str(row["verified_at"] or "")
    return {
        "enabled": enabled,
        "pendingSetup": not enabled,
        "recoveryCodesRemaining": rem_count,
        "remainingRecoveryCodes": rem_count,
        "enabledAt": verified_at,
        "verifiedAt": verified_at,
    }


def is_totp_enabled(user_id: int, *, db_path: str | Path | None = None) -> bool:
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT enabled FROM user_totp WHERE user_id = ?", (int(user_id),)).fetchone()
    return bool(row and int(row["enabled"] or 0) == 1)


def begin_totp_setup(user_id: int, username: str, *, db_path: str | Path | None = None) -> dict[str, str]:
    secret = generate_totp_secret()
    now_iso = _iso_utc(_utc_now())
    with get_connection(db_path) as conn:
        existing = conn.execute("SELECT enabled FROM user_totp WHERE user_id = ?", (int(user_id),)).fetchone()
        if existing and int(existing["enabled"] or 0) == 1:
            raise ValueError("Zwei-Faktor-Schutz (2FA) ist bereits aktiviert.")
        conn.execute(
            """
            INSERT INTO user_totp (user_id, secret, enabled, recovery_hashes_json, created_at, verified_at)
            VALUES (?, ?, 0, '[]', ?, '')
            ON CONFLICT(user_id) DO UPDATE SET
                secret = excluded.secret,
                enabled = 0,
                recovery_hashes_json = '[]',
                created_at = excluded.created_at,
                verified_at = ''
            """,
            (int(user_id), secret, now_iso),
        )
    return {
        "secret": secret,
        "otpauthUri": build_totp_uri(secret, username),
    }


def enable_totp(user_id: int, code: str, *, db_path: str | Path | None = None) -> list[str]:
    now_iso = _iso_utc(_utc_now())
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT secret, enabled FROM user_totp WHERE user_id = ?",
            (int(user_id),),
        ).fetchone()
        if not row:
            raise ValueError("Bitte zuerst einen 2FA-Schlüssel erzeugen.")
        if int(row["enabled"] or 0) == 1:
            raise ValueError("2FA ist bereits aktiviert.")
        if not verify_totp_code(str(row["secret"]), code):
            raise ValueError("Der 6-stellige Authenticator-Code ist ungültig.")

        recovery_codes = [
            f"{secrets.token_hex(2).upper()}-{secrets.token_hex(2).upper()}"
            for _ in range(6)
        ]
        hashes = [hash_session_token(_normalize_recovery_code(rc)) for rc in recovery_codes]
        conn.execute(
            """
            UPDATE user_totp
            SET enabled = 1, recovery_hashes_json = ?, verified_at = ?
            WHERE user_id = ?
            """,
            (json.dumps(hashes), now_iso, int(user_id)),
        )
    return recovery_codes


def _consume_totp_or_recovery(conn: sqlite3.Connection, user_id: int, code: str) -> bool:
    row = conn.execute(
        "SELECT secret, enabled, recovery_hashes_json FROM user_totp WHERE user_id = ?",
        (int(user_id),),
    ).fetchone()
    if not row or int(row["enabled"] or 0) != 1:
        return False
    if verify_totp_code(str(row["secret"]), code):
        return True
    norm_rc = _normalize_recovery_code(code)
    if len(norm_rc) < 6:
        return False
    target_hash = hash_session_token(norm_rc)
    try:
        hashes = json.loads(str(row["recovery_hashes_json"] or "[]"))
    except ValueError:
        hashes = []
    if not isinstance(hashes, list):
        return False
    for idx, stored in enumerate(hashes):
        if isinstance(stored, str) and hmac.compare_digest(stored, target_hash):
            remaining = hashes[:idx] + hashes[idx + 1 :]
            conn.execute(
                "UPDATE user_totp SET recovery_hashes_json = ? WHERE user_id = ?",
                (json.dumps(remaining), int(user_id)),
            )
            return True
    return False


def disable_totp(user_id: int, password: str, code: str, *, db_path: str | Path | None = None) -> None:
    with get_connection(db_path) as conn:
        user_row = conn.execute(
            "SELECT password_hash, is_active FROM users WHERE id = ?",
            (int(user_id),),
        ).fetchone()
        if not user_row or not user_row["is_active"] or not verify_password(password, str(user_row["password_hash"])):
            raise ValueError("Aktuelles Passwort stimmt nicht.")
        if not _consume_totp_or_recovery(conn, int(user_id), code):
            raise ValueError("Ungültiger 2FA- oder Wiederherstellungscode.")
        conn.execute("DELETE FROM user_totp WHERE user_id = ?", (int(user_id),))


def create_mfa_challenge(
    user_id: int,
    *,
    ttl_seconds: int = 300,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> str:
    ref = now or _utc_now()
    raw_token = secrets.token_urlsafe(32)
    token_hash = hash_session_token(raw_token)
    now_iso = _iso_utc(ref)
    exp_iso = _iso_utc(ref + timedelta(seconds=max(60, ttl_seconds)))
    with get_connection(db_path) as conn:
        conn.execute("DELETE FROM mfa_challenges WHERE expires_at <= ?", (now_iso,))
        conn.execute(
            """
            INSERT INTO mfa_challenges (token_hash, user_id, created_at, expires_at, attempts)
            VALUES (?, ?, ?, ?, 0)
            """,
            (token_hash, int(user_id), now_iso, exp_iso),
        )
    return raw_token


def verify_mfa_challenge(
    mfa_token: str,
    code: str,
    *,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> tuple[dict[str, Any] | None, str]:
    cleaned = (mfa_token or "").strip()
    if len(cleaned) < 16:
        return None, "2FA-Sitzung abgelaufen. Bitte erneut anmelden."
    ref = now or _utc_now()
    token_hash = hash_session_token(cleaned)
    with get_connection(db_path) as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute(
            """
            SELECT c.user_id, c.expires_at, c.attempts, u.*
            FROM mfa_challenges c
            JOIN users u ON u.id = c.user_id
            WHERE c.token_hash = ?
            """,
            (token_hash,),
        ).fetchone()
        if not row:
            return None, "2FA-Sitzung ungültig oder abgelaufen. Bitte erneut anmelden."
        exp_dt = _parse_iso_utc(str(row["expires_at"] or ""))
        if not exp_dt or exp_dt <= ref or not row["is_active"]:
            conn.execute("DELETE FROM mfa_challenges WHERE token_hash = ?", (token_hash,))
            return None, "2FA-Sitzung abgelaufen. Bitte erneut anmelden."
        attempts = int(row["attempts"] or 0) + 1
        if attempts > 5:
            conn.execute("DELETE FROM mfa_challenges WHERE token_hash = ?", (token_hash,))
            return None, "Zu viele falsche 2FA-Codes. Bitte erneut anmelden."
        uid = int(row["user_id"])
        if not _consume_totp_or_recovery(conn, uid, code):
            if attempts >= 5:
                conn.execute("DELETE FROM mfa_challenges WHERE token_hash = ?", (token_hash,))
                return None, "Zu viele falsche 2FA-Codes. Bitte erneut anmelden."
            conn.execute(
                "UPDATE mfa_challenges SET attempts = ? WHERE token_hash = ?",
                (attempts, token_hash),
            )
            return None, "Ungültiger 2FA-Code."
        conn.execute("DELETE FROM mfa_challenges WHERE token_hash = ?", (token_hash,))
        return _public_user(row), ""


def create_password_reset_token(
    actor_user_id: int,
    target_user_id: int,
    *,
    expires_hours: int = 24,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    ref = now or _utc_now()
    raw_token = secrets.token_urlsafe(24)
    token_hash = hash_session_token(raw_token)
    code_hint = f"{raw_token[:4]}…{raw_token[-4:]}"
    ttl = max(1, min(168, int(expires_hours)))
    created_iso = _iso_utc(ref)
    expires_iso = _iso_utc(ref + timedelta(hours=ttl))
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        target = conn.execute(
            "SELECT id, username, is_active FROM users WHERE id = ?",
            (int(target_user_id),),
        ).fetchone()
        if not target or not target["is_active"]:
            raise ValueError("Zielkonto wurde nicht gefunden oder ist deaktiviert.")
        conn.execute("DELETE FROM password_reset_tokens WHERE user_id = ? AND used_at = ''", (int(target_user_id),))
        conn.execute(
            """
            INSERT INTO password_reset_tokens (token_hash, code_hint, user_id, created_by, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (token_hash, code_hint, int(target_user_id), int(actor_user_id), created_iso, expires_iso),
        )
    return {
        "token": raw_token,
        "codeHint": code_hint,
        "expiresAt": expires_iso,
        "username": f"Konto #{int(target['id'])}",
    }


def validate_password_reset_token(
    token: str,
    *,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any] | None:
    cleaned = (token or "").strip()
    if len(cleaned) < 16 or len(cleaned) > 128:
        return None
    ref = now or _utc_now()
    token_hash = hash_session_token(cleaned)
    with get_connection(db_path) as conn:
        row = conn.execute(
            """
            SELECT p.expires_at, p.used_at, u.username, u.display_name, u.is_active
            FROM password_reset_tokens p
            JOIN users u ON u.id = p.user_id
            WHERE p.token_hash = ?
            """,
            (token_hash,),
        ).fetchone()
    if not row or str(row["used_at"] or "") or not row["is_active"]:
        return None
    exp_dt = _parse_iso_utc(str(row["expires_at"] or ""))
    if not exp_dt or exp_dt <= ref:
        return None
    return {
        "valid": True,
        "username": str(row["username"]),
        "displayName": str(row["display_name"] or ""),
        "expiresAt": str(row["expires_at"]),
    }


def redeem_password_reset_token(
    token: str,
    new_password: str,
    *,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    cleaned = (token or "").strip()
    if len(cleaned) < 16 or len(cleaned) > 128:
        raise ValueError("Reset-Link ungültig oder abgelaufen.")
    pw_hash = hash_password(new_password)
    ref = now or _utc_now()
    now_iso = _iso_utc(ref)
    token_hash = hash_session_token(cleaned)
    with get_connection(db_path) as conn:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute(
            """
            SELECT p.id, p.user_id, p.expires_at, p.used_at, u.*
            FROM password_reset_tokens p
            JOIN users u ON u.id = p.user_id
            WHERE p.token_hash = ?
            """,
            (token_hash,),
        ).fetchone()
        if not row or str(row["used_at"] or "") or not row["is_active"]:
            raise ValueError("Reset-Link ungültig oder bereits verwendet.")
        exp_dt = _parse_iso_utc(str(row["expires_at"] or ""))
        if not exp_dt or exp_dt <= ref:
            raise ValueError("Dieser Passwort-Reset-Link ist abgelaufen.")
        uid = int(row["user_id"])
        conn.execute(
            "UPDATE users SET password_hash = ?, must_change_password = 0, invite_expires_at = '', failed_attempts = 0, locked_until = '' WHERE id = ?",
            (pw_hash, uid),
        )
        upd = conn.execute(
            "UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at = ''",
            (now_iso, int(row["id"])),
        )
        if upd.rowcount != 1:
            raise ValueError("Reset-Link konnte nicht eingelöst werden.")
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (uid,))
        conn.execute("DELETE FROM mfa_challenges WHERE user_id = ?", (uid,))
        user_row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    return _public_user(user_row)


def export_user_account_data(user_id: int, *, db_path: str | Path | None = None) -> dict[str, Any]:
    uid = int(user_id)
    tables = (
        "inventory",
        "meal_plans",
        "planned_recipes",
        "cooked_recipes",
        "custom_recipes",
        "receipts",
        "expenses",
        "budget_limits",
        "shopping_list",
        "excluded_items",
        "scan_inbox",
        "calendar_days",
        "cooked_components",
        "appliances",
        "equipment",
        "user_preferences",
        "preference_signals",
        "preference_suggestions",
        "usage_quotas",
    )
    with get_connection(db_path) as conn:
        user_row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        if not user_row:
            raise ValueError("Benutzerkonto nicht gefunden.")
        data: dict[str, Any] = {
            "exportedAt": _iso_utc(_utc_now()),
            "schemaVersion": "v3.0-dsgvo",
            "account": _public_user(user_row),
            "totp": get_totp_status(uid, db_path=db_path),
            "tables": {},
        }
        for table in tables:
            rows = conn.execute(f"SELECT * FROM {table} WHERE user_id = ?", (uid,)).fetchall()
            data["tables"][table] = [dict(r) for r in rows]
    return data


_USER_ACCOUNT_TABLES: tuple[str, ...] = (
    "inventory",
    "meal_plans",
    "planned_recipes",
    "cooked_recipes",
    "custom_recipes",
    "receipts",
    "expenses",
    "budget_limits",
    "shopping_list",
    "excluded_items",
    "scan_inbox",
    "calendar_days",
    "cooked_components",
    "appliances",
    "equipment",
    "user_preferences",
    "preference_signals",
    "preference_suggestions",
    "calendar_feed_tokens",
    "usage_quotas",
    "password_reset_tokens",
    "mfa_challenges",
    "user_totp",
    "sessions",
)


def _purge_user_rows(conn: sqlite3.Connection, uid: int) -> None:
    """Löscht alle benutzergebundenen Zeilen inklusive Einladungen & Reset-Tokens atomar."""
    for table in _USER_ACCOUNT_TABLES:
        conn.execute(f"DELETE FROM {table} WHERE user_id = ?", (uid,))
    conn.execute("DELETE FROM password_reset_tokens WHERE created_by = ?", (uid,))
    conn.execute("DELETE FROM invitations WHERE created_by = ? OR used_by_user_id = ?", (uid, uid))
    conn.execute("DELETE FROM users WHERE id = ?", (uid,))


def delete_user_account(
    user_id: int,
    password: str,
    *,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    uid = int(user_id)
    with get_connection(db_path) as conn:
        conn.execute("BEGIN IMMEDIATE")
        user_row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        if not user_row or not user_row["is_active"]:
            raise ValueError("Benutzerkonto nicht gefunden.")
        if not verify_password(password, str(user_row["password_hash"])):
            raise ValueError("Passwort stimmt nicht.")
        if str(user_row["role"]) == "admin":
            other_admins = conn.execute(
                "SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1 AND id != ?",
                (uid,),
            ).fetchone()
            if not other_admins or int(other_admins["cnt"]) == 0:
                raise ValueError(
                    "Das letzte aktive Administrator-Konto kann nicht gelöscht werden. "
                    "Bitte zuerst ein weiteres Admin-Konto benennen."
                )
        username = str(user_row["username"])
        _purge_user_rows(conn, uid)
    return {"deletedUserId": uid, "username": username}


def admin_delete_user_account(
    actor_user_id: int,
    target_user_id: int,
    *,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Löscht ein fremdes Benutzerkonto inklusive aller Daten unwiderruflich (pseudonyme Rückgabe)."""
    actor_id = int(actor_user_id)
    target_id = int(target_user_id)
    if actor_id == target_id:
        raise ValueError(
            "Dein eigenes Admin-Konto kannst du hier nicht löschen. "
            "Nutze dafür deinen eigenen Kontobereich in den Einstellungen."
        )
    with get_connection(db_path) as conn:
        conn.execute("BEGIN IMMEDIATE")
        _require_active_admin(conn, actor_id)
        target_row = conn.execute(
            "SELECT id, role, is_active FROM users WHERE id = ?",
            (target_id,),
        ).fetchone()
        if not target_row:
            raise ValueError("Zielkonto wurde nicht gefunden.")
        _ensure_not_last_active_admin(conn, target_id)
        role = str(target_row["role"])
        _purge_user_rows(conn, target_id)
    return {"deletedUserId": target_id, "label": f"Konto #{target_id}", "role": role}
