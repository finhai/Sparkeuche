"""Tests für datenschutzfreundliche E-Mail-Einladungen, eigene Benutzernamen & anonyme Admin-Ansicht."""

from __future__ import annotations

import hashlib
import sqlite3
from pathlib import Path

import pytest

from db import auth_repo
from db.connection import init_db, reset_schema_cache
from services.invite_mailer import build_invite_email


def _setup_temp_db(tmp_path: Path) -> Path:
    db_path = tmp_path / "test_privacy.db"
    reset_schema_cache()
    init_db(db_path=db_path, force=True)
    return db_path


def test_email_only_invite_stores_hash_and_hides_private_profile_from_admin(tmp_path: Path) -> None:
    db_path = _setup_temp_db(tmp_path)
    admin = auth_repo.create_initial_admin(
        "chef",
        "AdminPasswort123!",
        display_name="Chef",
        db_path=db_path,
    )
    admin_id = int(admin["id"])

    invite = auth_repo.create_email_invite_user(
        admin_id,
        email="anna.mueller@example.de",
        role="member",
        expires_hours=48,
        db_path=db_path,
    )
    temp_pw = str(invite["temporaryPassword"])
    assert temp_pw.startswith("SK-")
    invited_user_id = int(invite["user"]["id"])

    # Admin only sees pseudonymous account ID and masked hint while pending
    assert invite["user"]["username"] == ""
    assert invite["user"]["display_name"] == ""
    assert invite["user"]["email"] == ""
    assert invite["user"]["email_hint"] == "a***@e***.de"
    assert invite["user"]["display_label"] == f"Konto #{invited_user_id}"

    # Verify DB stores SHA-256 hash and NEVER plaintext email
    expected_hash = hashlib.sha256(b"anna.mueller@example.de").hexdigest()
    with sqlite3.connect(str(db_path)) as conn:
        row = conn.execute(
            "SELECT email, email_hash, email_hint, profile_completed, must_change_password FROM users WHERE id = ?",
            (invited_user_id,),
        ).fetchone()
    assert row is not None
    assert row[0] == ""
    assert row[1] == expected_hash
    assert row[2] == "a***@e***.de"
    assert row[3] == 0
    assert row[4] == 1

    # Invited person signs in with their email address and temporary password
    logged_in, err = auth_repo.authenticate_user("anna.mueller@example.de", temp_pw, db_path=db_path)
    assert err == ""
    assert logged_in is not None
    assert logged_in["must_change_password"] is True
    assert logged_in["profile_completed"] is False

    # First login requires choosing own username
    with pytest.raises(ValueError, match="Benutzernamen"):
        auth_repo.change_own_password(
            invited_user_id,
            temp_pw,
            "MeinEigenesPasswort99!",
            db_path=db_path,
        )

    # Completing setup with chosen username + optional display name clears email hint
    completed = auth_repo.change_own_password(
        invited_user_id,
        temp_pw,
        "MeinEigenesPasswort99!",
        new_username="kochtiger",
        display_name="Anna Privat",
        db_path=db_path,
    )
    assert completed["username"] == "kochtiger"
    assert completed["display_name"] == "Anna Privat"
    assert completed["must_change_password"] is False
    assert completed["profile_completed"] is True

    # Admin list STILL hides the user's chosen username, display name, email, and clears even the hint
    users_for_admin = auth_repo.list_users(admin_id, db_path=db_path)
    other = next(u for u in users_for_admin if u["id"] == invited_user_id)
    assert other["username"] == ""
    assert other["display_name"] == ""
    assert other["email"] == ""
    assert other["email_hint"] == ""
    assert other["display_label"] == f"Konto #{invited_user_id}"
    assert other["is_self"] is False

    # User can log in with either their chosen username OR their email hash
    by_user, err1 = auth_repo.authenticate_user("kochtiger", "MeinEigenesPasswort99!", db_path=db_path)
    by_email, err2 = auth_repo.authenticate_user("anna.mueller@example.de", "MeinEigenesPasswort99!", db_path=db_path)
    assert err1 == "" and by_user is not None and by_user["id"] == invited_user_id
    assert err2 == "" and by_email is not None and by_email["id"] == invited_user_id

    # Admin cannot demote/deactivate themselves or expose target username via reset token
    with pytest.raises(ValueError):
        auth_repo.update_user_role(admin_id, admin_id, "member", db_path=db_path)
    reset_info = auth_repo.create_password_reset_token(admin_id, invited_user_id, db_path=db_path)
    assert reset_info["username"] == f"Konto #{invited_user_id}"


def test_invite_settings_pause_and_role_change_revokes_sessions(tmp_path: Path) -> None:
    db_path = _setup_temp_db(tmp_path)
    admin = auth_repo.create_initial_admin("chef", "AdminPasswort123!", db_path=db_path)
    admin_id = int(admin["id"])

    invite = auth_repo.create_email_invite_user(
        admin_id,
        email="gast@example.org",
        role="member",
        db_path=db_path,
    )
    uid = int(invite["user"]["id"])
    tok = auth_repo.create_session(uid, db_path=db_path)
    assert auth_repo.get_user_by_session_token(tok, db_path=db_path) is not None

    # Role change immediately revokes active sessions
    auth_repo.update_user_role(admin_id, uid, "admin", db_path=db_path)
    assert auth_repo.get_user_by_session_token(tok, db_path=db_path) is None

    # Pausing invites blocks new invites
    auth_repo.update_invite_settings(admin_id, invites_enabled=False, db_path=db_path)
    with pytest.raises(ValueError, match="pausiert"):
        auth_repo.create_email_invite_user(admin_id, email="zweiter@example.org", db_path=db_path)


def test_invite_email_escapes_html_and_mentions_private_username() -> None:
    built = build_invite_email(
        recipient_email="test@example.de",
        recipient_name="",
        inviter_name='<script>alert(1)</script>',
        temporary_password="SK-ABCD-EFGH-2345",
        app_url="https://sparkueche.local",
        expires_at_iso="2026-12-30T12:00:00+00:00",
        personal_note='<b>Hallo</b>\r\nBcc: evil@example.com',
    )
    assert "<script>" not in built["html"]
    assert "&lt;script&gt;" in built["html"]
    assert "eigenen Benutzernamen" in built["text"]
    assert "bleiben privat" in built["text"]
    assert "HAUSHALT EINRICHTEN" in built["text"]
    assert "Geräte & Sync" in built["text"]
    assert "2FA" in built["text"]
    assert "App-Preis" in built["text"]
    assert "Google Kalender" in built["text"]
    assert "Haushalt einrichten" in built["html"]
    assert built["mailtoUrl"].startswith("mailto:test@example.de?")
    assert len(built["mailtoUrl"]) < 2000
    assert "\r" not in built["subject"]
    assert "\n" not in built["subject"]


def test_first_login_skip_start_password_and_profile_avatar_color(tmp_path: Path) -> None:
    db_path = _setup_temp_db(tmp_path)
    admin = auth_repo.create_initial_admin("chef", "AdminPasswort123!", db_path=db_path)
    admin_id = int(admin["id"])

    invite = auth_repo.create_email_invite_user(
        admin_id,
        email="max@example.de",
        role="member",
        db_path=db_path,
    )
    temp_pw = str(invite["temporaryPassword"])
    uid = int(invite["user"]["id"])

    # Live availability check reports existing admin taken and fresh username free
    avail_taken, reason_taken = auth_repo.is_username_available("chef", exclude_user_id=uid, db_path=db_path)
    assert avail_taken is False and "vergeben" in reason_taken
    avail_ok, _ = auth_repo.is_username_available("kochmax", exclude_user_id=uid, db_path=db_path)
    assert avail_ok is True

    # Reusing the start password is blocked even when current_password is omitted
    with pytest.raises(ValueError, match="Startpasswort"):
        auth_repo.change_own_password(
            uid,
            "",
            temp_pw,
            new_username="kochmax",
            db_path=db_path,
        )

    # First-login setup succeeds with empty current_password + chosen username + avatar_color
    completed = auth_repo.change_own_password(
        uid,
        "",
        "MeinNeuesStarkesPW42!",
        new_username="kochmax",
        avatar_color="emerald",
        db_path=db_path,
    )
    assert completed["username"] == "kochmax"
    assert completed["avatar_color"] == "emerald"
    assert completed["must_change_password"] is False
    assert completed["profile_completed"] is True

    # After onboarding, normal password change MUST still require current_password
    with pytest.raises(ValueError, match="Aktuelles Passwort"):
        auth_repo.change_own_password(uid, "", "NochEinPasswort99!", db_path=db_path)

    # After onboarding, username is permanently locked
    with pytest.raises(ValueError, match="dauerhaft festgelegt"):
        auth_repo.update_own_profile(uid, username="kuechenmax", db_path=db_path)

    # Updating avatar_color remains allowed; invalid color normalizes safely to rose
    updated = auth_repo.update_own_profile(
        uid,
        avatar_color="not-a-color",
        db_path=db_path,
    )
    assert updated["username"] == "kochmax"
    assert updated["avatar_color"] == "rose"


def test_admin_delete_and_unlock_user_controls(tmp_path: Path) -> None:
    db_path = _setup_temp_db(tmp_path)
    admin = auth_repo.create_initial_admin("chef", "AdminPasswort123!", db_path=db_path)
    admin_id = int(admin["id"])

    invite = auth_repo.create_email_invite_user(
        admin_id,
        email="weg@example.de",
        role="member",
        db_path=db_path,
    )
    uid = int(invite["user"]["id"])
    temp_pw = str(invite["temporaryPassword"])
    auth_repo.change_own_password(uid, temp_pw, "PrivatesPasswort99!", new_username="geheimername", db_path=db_path)
    tok = auth_repo.create_session(uid, db_path=db_path)

    # Simulate lockout & verify admin sees locked status and can unlock it
    with sqlite3.connect(str(db_path)) as conn:
        conn.execute(
            "UPDATE users SET failed_attempts = 5, locked_until = '2099-01-01T00:00:00+00:00' WHERE id = ?",
            (uid,),
        )
    listed = auth_repo.list_users(admin_id, db_path=db_path)
    target = next(u for u in listed if u["id"] == uid)
    assert target["is_locked"] is True
    assert target["failed_attempts"] == 5

    auth_repo.admin_unlock_user(admin_id, uid, db_path=db_path)
    listed_after = auth_repo.list_users(admin_id, db_path=db_path)
    target_after = next(u for u in listed_after if u["id"] == uid)
    assert target_after["is_locked"] is False
    assert target_after["failed_attempts"] == 0

    # Admin cannot delete self; member cannot delete admin
    with pytest.raises(ValueError, match="eigenes Admin-Konto"):
        auth_repo.admin_delete_user_account(admin_id, admin_id, db_path=db_path)
    with pytest.raises(PermissionError):
        auth_repo.admin_delete_user_account(uid, admin_id, db_path=db_path)

    # Seed user-scoped data and verify complete deletion + pseudonymous response
    with sqlite3.connect(str(db_path)) as conn:
        conn.execute("INSERT INTO inventory (user_id, name, amount) VALUES (?, 'Milch', '1 l')", (uid,))
    deleted = auth_repo.admin_delete_user_account(admin_id, uid, db_path=db_path)
    assert deleted == {"deletedUserId": uid, "label": f"Konto #{uid}", "role": "member"}
    assert "geheimername" not in str(deleted)
    assert auth_repo.get_user_by_session_token(tok, db_path=db_path) is None
    with sqlite3.connect(str(db_path)) as conn:
        assert conn.execute("SELECT COUNT(*) FROM users WHERE id = ?", (uid,)).fetchone()[0] == 0
        assert conn.execute("SELECT COUNT(*) FROM inventory WHERE user_id = ?", (uid,)).fetchone()[0] == 0
