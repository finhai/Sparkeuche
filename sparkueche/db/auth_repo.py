"""Lokale Benutzerverwaltung, scrypt-Passwort-Hashing und gehashte Sitzungs-Tokens."""

from __future__ import annotations

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from db.connection import get_connection, seed_user_defaults

_USERNAME_RE = re.compile(r"^[a-z0-9._-]{2,32}$")
_VALID_ROLES = frozenset({"admin", "member"})
_MIN_PASSWORD_LEN = 10
_MAX_PASSWORD_LEN = 256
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


def _public_user(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "id": int(row["id"]),
        "username": str(row["username"]),
        "display_name": str(row["display_name"] or row["username"]),
        "role": str(row["role"]),
        "is_active": bool(row["is_active"]),
        "created_at": str(row["created_at"] or ""),
    }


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
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        rows = conn.execute(
            "SELECT id, username, display_name, role, is_active, created_at FROM users ORDER BY id ASC"
        ).fetchall()
    return [_public_user(r) for r in rows]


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
        conn.execute(
            "UPDATE users SET is_active = ? WHERE id = ?",
            (1 if is_active else 0, int(target_user_id)),
        )
        if not is_active:
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (int(target_user_id),))


def reset_password(
    actor_user_id: int,
    target_user_id: int,
    new_password: str,
    *,
    db_path: str | Path | None = None,
) -> None:
    pw_hash = hash_password(new_password)
    with get_connection(db_path) as conn:
        _require_active_admin(conn, actor_user_id)
        conn.execute(
            "UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = '' WHERE id = ?",
            (pw_hash, int(target_user_id)),
        )
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (int(target_user_id),))


def change_own_password(
    user_id: int,
    current_password: str,
    new_password: str,
    *,
    keep_token: str | None = None,
    db_path: str | Path | None = None,
) -> None:
    pw_hash = hash_password(new_password)
    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT password_hash, is_active FROM users WHERE id = ?",
            (int(user_id),),
        ).fetchone()
        if not row or not row["is_active"] or not verify_password(current_password, str(row["password_hash"])):
            raise ValueError("Aktuelles Passwort stimmt nicht.")
        conn.execute(
            "UPDATE users SET password_hash = ?, failed_attempts = 0, locked_until = '' WHERE id = ?",
            (pw_hash, int(user_id)),
        )
        if keep_token:
            conn.execute(
                "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
                (int(user_id), hash_session_token(keep_token)),
            )
        else:
            conn.execute("DELETE FROM sessions WHERE user_id = ?", (int(user_id),))


def authenticate_user(
    username: str,
    password: str,
    *,
    now: datetime | None = None,
    db_path: str | Path | None = None,
) -> tuple[dict[str, Any] | None, str]:
    """Prüft Zugangsdaten mit Sperre nach 5 Fehlversuchen. Gibt (user, fehlermeldung) zurück."""
    ref = now or _utc_now()
    cleaned = (username or "").strip().lower()
    if not cleaned or not password:
        return None, "Bitte Benutzername und Passwort eingeben."

    with get_connection(db_path) as conn:
        row = conn.execute("SELECT * FROM users WHERE username = ?", (cleaned,)).fetchone()
        if not row:
            verify_password(password, _DUMMY_HASH)
            return None, "Benutzername oder Passwort ist falsch."

        if not row["is_active"]:
            verify_password(password, _DUMMY_HASH)
            return None, "Dieses Konto ist deaktiviert. Bitte wende dich an den Haushalts-Admin."

        locked_dt = _parse_iso_utc(str(row["locked_until"] or ""))
        if locked_dt and locked_dt > ref:
            wait_min = max(1, int((locked_dt - ref).total_seconds() + 59) // 60)
            return None, f"Zu viele Fehlversuche. Bitte in ca. {wait_min} Minute(n) erneut versuchen."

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
            return None, "Benutzername oder Passwort ist falsch."

        conn.execute(
            "UPDATE users SET failed_attempts = 0, locked_until = '' WHERE id = ?",
            (int(row["id"]),),
        )
        return _public_user(row), ""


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
            SELECT u.id, u.username, u.display_name, u.role, u.is_active, u.created_at, s.expires_at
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
