"""Tests für lokale Benutzerkonten, scrypt-Hashing, Sperre, Mandantentrennung & Queue-Limit."""

from __future__ import annotations

import os
import sqlite3
import tempfile
import threading
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import config
from db import (
    auth_repo,
    budget_repo,
    governance_repo,
    inbox_repo,
    inventory_repo,
    offers_repo,
    preferences_repo,
)
from db.connection import get_connection, init_db, reset_schema_cache
from scripts.backup_db import run_backup, verify_backup_restore
from services.llm_queue import acquire_llm_slot, reset_queue_state_for_tests
from services.net_safety import is_confined_data_image_path


def _fresh_db(tmp: Path) -> Path:
    reset_schema_cache()
    db_path = tmp / "test_sparkueche.db"
    init_db(db_path, force=True)
    return db_path


def test_admin_setup_lock_hashing_and_sessions() -> None:
    with tempfile.TemporaryDirectory() as td:
        db = _fresh_db(Path(td))
        assert not auth_repo.has_any_users(db_path=db)

        admin = auth_repo.create_initial_admin("Faule", "StarkesPasswort123!", display_name="Max", db_path=db)
        assert admin["id"] == 1
        assert admin["username"] == "faule"
        assert admin["role"] == "admin"
        assert auth_repo.has_any_users(db_path=db)

        try:
            auth_repo.create_initial_admin("angreifer", "NochEinPasswort123!", db_path=db)
            raise AssertionError("Zweite Ersteinrichtung hätte fehlschlagen müssen.")
        except ValueError:
            pass

        with get_connection(db) as conn:
            stored_pw = conn.execute("SELECT password_hash FROM users WHERE id = 1").fetchone()["password_hash"]
        assert stored_pw.startswith("scrypt$")
        assert "StarkesPasswort123!" not in stored_pw

        token = auth_repo.create_session(admin["id"], db_path=db)
        with get_connection(db) as conn:
            row = conn.execute("SELECT token_hash FROM sessions WHERE user_id = 1").fetchone()
        assert row["token_hash"] != token
        assert row["token_hash"] == auth_repo.hash_session_token(token)

        resolved = auth_repo.get_user_by_session_token(token, db_path=db)
        assert resolved is not None and resolved["username"] == "faule"

        future = datetime.now(UTC) + timedelta(days=31)
        assert auth_repo.get_user_by_session_token(token, now=future, db_path=db) is None


def test_lockout_and_role_enforcement() -> None:
    with tempfile.TemporaryDirectory() as td:
        db = _fresh_db(Path(td))
        admin = auth_repo.create_initial_admin("admin", "AdminPasswort99!", db_path=db)
        member = auth_repo.create_user(admin["id"], "anna", "AnnaPasswort99!", role="member", db_path=db)

        try:
            auth_repo.create_user(member["id"], "bob", "BobPasswort99!", db_path=db)
            raise AssertionError("Nicht-Admin darf keine Konten anlegen.")
        except PermissionError:
            pass

        base = datetime(2026, 12, 12, 10, 0, tzinfo=UTC)
        for _ in range(5):
            user, err = auth_repo.authenticate_user("anna", "Falsch123456", now=base, db_path=db)
            assert user is None and err

        user_locked, err_locked = auth_repo.authenticate_user("anna", "AnnaPasswort99!", now=base + timedelta(minutes=1), db_path=db)
        assert user_locked is None and "Minute" in err_locked

        user_ok, _ = auth_repo.authenticate_user("anna", "AnnaPasswort99!", now=base + timedelta(minutes=6), db_path=db)
        assert user_ok is not None and user_ok["username"] == "anna"

        tok = auth_repo.create_session(member["id"], db_path=db)
        auth_repo.change_own_password(member["id"], "AnnaPasswort99!", "NeuesAnnaPasswort!", db_path=db)
        assert auth_repo.get_user_by_session_token(tok, db_path=db) is None


def test_cross_user_data_isolation_and_shared_offers() -> None:
    with tempfile.TemporaryDirectory() as td:
        db = _fresh_db(Path(td))
        u1 = auth_repo.create_initial_admin("alice", "AlicePasswort123!", db_path=db)["id"]
        u2 = auth_repo.create_user(u1, "bob", "BobPasswort123!", db_path=db)["id"]

        item1 = inventory_repo.add_inventory_item("Hafermilch", user_id=u1, quantity=2, amount="1 l", db_path=db)
        item2 = inventory_repo.add_inventory_item("Tofu", user_id=u2, quantity=1, amount="200 g", db_path=db)
        assert [i["name"] for i in inventory_repo.list_inventory(user_id=u1, db_path=db)] == ["Hafermilch"]
        assert [i["name"] for i in inventory_repo.list_inventory(user_id=u2, db_path=db)] == ["Tofu"]

        # Fremde IDs dürfen weder verändert noch gelöscht werden
        inventory_repo.delete_inventory_item(item1, user_id=u2, db_path=db)
        assert not inventory_repo.consume_one_unit(item1, user_id=u2, db_path=db)
        inventory_repo.update_inventory_item(item1, {"name": "Manipuliert"}, user_id=u2, db_path=db)
        assert inventory_repo.list_inventory(user_id=u1, db_path=db)[0]["name"] == "Hafermilch"
        assert item2 != item1

        exp1 = budget_repo.add_expense(42.5, "🍳 Kochen & Grundnahrungsmittel", user_id=u1, spent_at="2026-12-10", db_path=db)
        budget_repo.delete_expense(exp1, user_id=u2, db_path=db)
        assert len(budget_repo.list_expenses_for_month("2026-12", user_id=u1, db_path=db)) == 1
        assert len(budget_repo.list_expenses_for_month("2026-12", user_id=u2, db_path=db)) == 0
        budget_repo.set_budget_limit("🍳 Kochen & Grundnahrungsmittel", 300.0, user_id=u1, db_path=db)
        budget_repo.set_budget_limit("🍳 Kochen & Grundnahrungsmittel", 180.0, user_id=u2, db_path=db)
        assert budget_repo.get_budget_limits(user_id=u1, db_path=db)["🍳 Kochen & Grundnahrungsmittel"] == 300.0
        assert budget_repo.get_budget_limits(user_id=u2, db_path=db)["🍳 Kochen & Grundnahrungsmittel"] == 180.0

        scan1 = inbox_repo.enqueue_scan("receipt", "Penny", {"items": []}, user_id=u1, db_path=db)
        inbox_repo.delete_inbox_entry(scan1, user_id=u2, db_path=db)
        assert inbox_repo.count_inbox(user_id=u1, db_path=db) == 1
        assert inbox_repo.count_inbox(user_id=u2, db_path=db) == 0

        shop1 = offers_repo.add_shopping_item("Zwiebeln", user_id=u1, db_path=db)
        assert shop1 is not None
        offers_repo.delete_shopping_item(shop1, user_id=u2, db_path=db)
        assert len(offers_repo.list_shopping_list(user_id=u1, db_path=db)) == 1
        assert len(offers_repo.list_shopping_list(user_id=u2, db_path=db)) == 0

        preferences_repo.set_pref("diet", "Vegan", user_id=u2, db_path=db)
        assert preferences_repo.get_pref("diet", "Alles", user_id=u1, db_path=db) == "Alles"
        assert preferences_repo.get_pref("diet", "Alles", user_id=u2, db_path=db) == "Vegan"

        # Wochenangebote bleiben haushaltsweit sichtbar
        offers_repo.save_offers([{"store": "Penny", "product": "Karotten 1 kg", "price": 0.99}], week_key="2026-W50", db_path=db)
        assert len(offers_repo.list_offers(week_key="2026-W50", db_path=db)) == 1

        gz = run_backup(db_path=db, backup_dir=Path(td) / "backups", keep_days=14)
        assert gz.exists() and gz.stat().st_size > 0


def test_legacy_single_user_migration() -> None:
    with tempfile.TemporaryDirectory() as td:
        db = Path(td) / "legacy.db"
        with sqlite3.connect(str(db)) as conn:
            conn.executescript(
                """
                CREATE TABLE inventory (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, quantity REAL NOT NULL DEFAULT 1.0, amount TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', shelf_life_days INTEGER NOT NULL DEFAULT 14, expires_at TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', added_at TEXT NOT NULL DEFAULT '');
                CREATE TABLE equipment (name TEXT PRIMARY KEY, available INTEGER NOT NULL DEFAULT 0);
                CREATE TABLE budget_limits (category TEXT PRIMARY KEY, monthly_limit REAL NOT NULL DEFAULT 0.0);
                CREATE TABLE user_preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
                INSERT INTO inventory (name, quantity, amount) VALUES ('Altbestand Pasta', 2, '500 g');
                INSERT INTO equipment (name, available) VALUES ('Wok', 1);
                INSERT INTO user_preferences (key, value) VALUES ('diet', 'Vegetarisch');
                """
            )
        reset_schema_cache()
        init_db(db, force=True)
        assert inventory_repo.list_inventory(user_id=1, db_path=db)[0]["name"] == "Altbestand Pasta"
        assert inventory_repo.list_inventory(user_id=2, db_path=db) == []
        assert preferences_repo.get_equipment_map(user_id=1, db_path=db)["Wok"] is True
        preferences_repo.set_equipment_item("Wok", False, user_id=2, db_path=db)
        assert preferences_repo.get_equipment_map(user_id=1, db_path=db)["Wok"] is True
        assert preferences_repo.get_equipment_map(user_id=2, db_path=db)["Wok"] is False


def test_legacy_offers_created_at_migration() -> None:
    with tempfile.TemporaryDirectory() as td:
        db = Path(td) / "legacy_offers.db"
        with sqlite3.connect(str(db)) as conn:
            conn.executescript(
                """
                CREATE TABLE offers (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    store TEXT NOT NULL,
                    product TEXT NOT NULL,
                    price REAL NOT NULL,
                    original_price REAL,
                    unit TEXT DEFAULT '',
                    base_price TEXT DEFAULT '',
                    valid_from TEXT DEFAULT '',
                    valid_until TEXT DEFAULT '',
                    sale_label TEXT DEFAULT '',
                    offer_category TEXT DEFAULT '',
                    week_key TEXT DEFAULT '',
                    image_url TEXT DEFAULT '',
                    created_at TEXT NOT NULL
                );
                INSERT INTO offers (store, product, price, week_key, created_at)
                VALUES ('Penny', 'Alt-Nudeln', 0.89, '2026-W49', '2026-12-01 10:00:00');
                """
            )
        reset_schema_cache()
        init_db(db, force=True)

        with get_connection(db) as conn:
            cols = {r[1]: (r[3], r[4]) for r in conn.execute("PRAGMA table_info(offers)").fetchall()}
            assert cols["created_at"][1] is not None
            old_rows = conn.execute("SELECT product, created_at FROM offers").fetchall()
            assert len(old_rows) == 1 and old_rows[0]["product"] == "Alt-Nudeln"

        saved = offers_repo.save_offers(
            [{"store": "Penny", "product": "Bio Hafermilch", "price": 1.19, "unit": "1 l"}],
            week_key="2026-W50",
            replace_store="Penny",
            db_path=db,
        )
        assert saved == 1
        rows = offers_repo.list_offers(store="Penny", week_key="2026-W50", db_path=db)
        assert len(rows) == 1 and rows[0]["created_at"]


def test_user_image_path_confinement() -> None:
    with tempfile.TemporaryDirectory() as td:
        root = Path(td) / "data"
        root.mkdir()
        assert is_confined_data_image_path("data/user_2/images/a.png", data_root=root, user_id=2)
        assert is_confined_data_image_path("data/ingredient_icons/tomato.png", data_root=root, user_id=2)
        assert not is_confined_data_image_path("data/user_1/images/secret.png", data_root=root, user_id=2)
        assert not is_confined_data_image_path("data/product_images/legacy.png", data_root=root, user_id=2)
        assert is_confined_data_image_path("data/product_images/legacy.png", data_root=root, user_id=1)
        assert not is_confined_data_image_path("data/user_2/../../etc/passwd.png", data_root=root, user_id=2)


def test_llm_queue_per_user_cap() -> None:
    reset_queue_state_for_tests()
    old_cap = os.environ.get("SPARKUECHE_MAX_LLM_PER_USER")
    old_cd = os.environ.get("SPARKUECHE_LLM_COOLDOWN_S")
    os.environ["SPARKUECHE_MAX_LLM_PER_USER"] = "1"
    os.environ["SPARKUECHE_LLM_COOLDOWN_S"] = "0"
    entered = threading.Event()
    release = threading.Event()

    def hold_slot() -> None:
        with acquire_llm_slot("Rezept", "ollama/sparkueche-koch", user_label="alice", min_ram_mb=0):
            entered.set()
            release.wait(timeout=3.0)

    t = threading.Thread(target=hold_slot, daemon=True)
    t.start()
    assert entered.wait(timeout=2.0)
    try:
        try:
            with acquire_llm_slot("Rezept 2", "ollama/sparkueche-koch", user_label="alice", min_ram_mb=0):
                raise AssertionError("Zweiter gleichzeitiger Auftrag für alice hätte blockiert werden müssen.")
        except RuntimeError as exc:
            assert "maximal 1" in str(exc)

        # Anderer Benutzer darf sich weiterhin regulär einreihen
        bob_done = threading.Event()

        def bob_wait() -> None:
            with acquire_llm_slot("Rezept Bob", "ollama/sparkueche-koch", user_label="bob", min_ram_mb=0):
                bob_done.set()

        t_bob = threading.Thread(target=bob_wait, daemon=True)
        t_bob.start()
        time.sleep(0.1)
        release.set()
        assert bob_done.wait(timeout=2.0)
        t_bob.join(timeout=2.0)
    finally:
        release.set()
        t.join(timeout=2.0)
        if old_cap is None:
            os.environ.pop("SPARKUECHE_MAX_LLM_PER_USER", None)
        else:
            os.environ["SPARKUECHE_MAX_LLM_PER_USER"] = old_cap
        if old_cd is None:
            os.environ.pop("SPARKUECHE_LLM_COOLDOWN_S", None)
        else:
            os.environ["SPARKUECHE_LLM_COOLDOWN_S"] = old_cd
        reset_queue_state_for_tests()


def test_server_first_purge_cooked_clear_and_chat_reset() -> None:
    with tempfile.TemporaryDirectory() as td:
        db = _fresh_db(Path(td))
        u1 = auth_repo.create_initial_admin("alice", "AlicePasswort123!", db_path=db)["id"]
        u2 = auth_repo.create_user(u1, "bob", "BobPasswort123!", db_path=db)["id"]

        budget_repo.archive_receipt("Penny", [{"name": "Hafer", "price": 0.99}], user_id=u1, scanned_at="2026-01-10", db_path=db)
        budget_repo.archive_receipt("Rewe", [{"name": "Tofu", "price": 1.49}], user_id=u1, scanned_at="2026-12-01", db_path=db)
        budget_repo.archive_receipt("Aldi", [{"name": "Reis", "price": 1.99}], user_id=u2, scanned_at="2026-01-10", db_path=db)

        removed = budget_repo.purge_old_receipts("2026-06-01", user_id=u1, db_path=db)
        assert removed == 1
        u1_receipts = budget_repo.list_receipts_for_month(None, user_id=u1, db_path=db)
        assert [r["source_label"] for r in u1_receipts] == ["Rewe"]
        assert len(budget_repo.list_receipts_for_month(None, user_id=u2, db_path=db)) == 1

        budget_repo.log_cooked_recipe({"title": "Nudelsuppe"}, user_id=u1, db_path=db)
        budget_repo.log_cooked_recipe({"title": "Linsencurry"}, user_id=u2, db_path=db)
        assert budget_repo.clear_cooked_recipes(user_id=u1, db_path=db) == 1
        assert budget_repo.list_cooked_recipes(user_id=u1, db_path=db) == []
        assert len(budget_repo.list_cooked_recipes(user_id=u2, db_path=db)) == 1

        inventory_repo.add_inventory_item("Basmatireis", user_id=u1, quantity=2, amount="500 g", db_path=db)
        preferences_repo.set_pref("meal_plan_chat_json", '[{"id":"1","role":"user","text":"Hi"}]', user_id=u1, db_path=db)
        preferences_repo.set_pref("staple_rules_json", '[{"id":"st-1","name":"Reis"}]', user_id=u1, db_path=db)
        res = budget_repo.reset_user_history_keep_inventory(u1, db_path=db)
        assert res["inventory_preserved"] == 1
        assert preferences_repo.get_pref("meal_plan_chat_json", "", user_id=u1, db_path=db) == ""
        assert preferences_repo.get_pref("staple_rules_json", "", user_id=u1, db_path=db) != ""


def test_invite_only_lifecycle_and_constraints() -> None:
    with tempfile.TemporaryDirectory() as td:
        db = _fresh_db(Path(td))
        admin = auth_repo.create_initial_admin("alice", "AlicePasswort123!", db_path=db)
        created = auth_repo.create_invitation(
            admin["id"],
            invited_label="Lisa",
            role="member",
            expires_hours=24,
            max_uses=1,
            db_path=db,
        )
        token = created["token"]
        info = auth_repo.validate_invitation(token, db_path=db)
        assert info is not None and info["valid"] is True and info["invitedLabel"] == "Lisa"

        member = auth_repo.accept_invitation(
            token,
            "lisa",
            "LisaPasswort123!",
            display_name="Lisa",
            db_path=db,
        )
        assert member["username"] == "lisa" and member["role"] == "member"

        # Zweite Einlösung desselben Einmal-Codes muss fehlschlagen
        assert auth_repo.validate_invitation(token, db_path=db) is None
        try:
            auth_repo.accept_invitation(token, "bob", "BobPasswort123!", db_path=db)
            raise AssertionError("Erschöpfte Einladung hätte abgelehnt werden müssen.")
        except ValueError:
            pass

        # Mitglied darf keine neuen Einladungen anlegen
        try:
            auth_repo.create_invitation(member["id"], invited_label="Fremd", db_path=db)
            raise AssertionError("Mitglied darf keine Einladungen erstellen.")
        except PermissionError:
            pass

        # Abgelaufene und widerrufene Einladungen werden abgelehnt
        now_base = datetime(2026, 12, 12, 12, 0, tzinfo=UTC)
        exp_inv = auth_repo.create_invitation(
            admin["id"],
            invited_label="Kurz",
            expires_hours=1,
            now=now_base,
            db_path=db,
        )
        assert auth_repo.validate_invitation(exp_inv["token"], now=now_base + timedelta(hours=2), db_path=db) is None

        rev_inv = auth_repo.create_invitation(admin["id"], invited_label="Widerruf", db_path=db)
        auth_repo.revoke_invitation(admin["id"], rev_inv["invitation"]["id"], db_path=db)
        assert auth_repo.validate_invitation(rev_inv["token"], db_path=db) is None


def test_backup_restore_verification_and_locked_llm_defaults() -> None:
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        db = _fresh_db(tmp)
        u1 = auth_repo.create_initial_admin("alice", "AlicePasswort123!", db_path=db)["id"]
        inventory_repo.add_inventory_item("Kichererbsen", user_id=u1, quantity=2, amount="400 g", db_path=db)

        gz = run_backup(db_path=db, backup_dir=tmp / "backups", keep_days=14, verify=True)
        restored_path = tmp / "restored" / "check.db"
        summary = verify_backup_restore(gz, restore_target=restored_path, require_auth_tables=True)
        assert summary["ok"] is True
        assert summary["inventory"] == 1
        assert summary["users"] == 1
        assert restored_path.exists()

        # Legacy-/Vor-Migrations-Datenbank ohne neuere Auth-Tabellen (z. B. invitations)
        legacy_db = tmp / "legacy.db"
        with sqlite3.connect(str(legacy_db)) as lconn:
            for tbl in ("inventory", "offers", "expenses", "budget_limits", "user_preferences"):
                lconn.execute(f"CREATE TABLE {tbl} (id INTEGER PRIMARY KEY)")
            lconn.execute("INSERT INTO inventory (id) VALUES (1)")
        legacy_gz = run_backup(db_path=legacy_db, backup_dir=tmp / "legacy_backups", keep_days=14, verify=True)
        legacy_summary = verify_backup_restore(legacy_gz)
        assert legacy_summary["ok"] is True
        assert legacy_summary["inventory"] == 1
        assert legacy_summary["users"] == 0

    profile = config.get_server_llm_profile()
    assert str(profile["recipeModel"]).startswith("ollama/")
    assert str(profile["visionModel"]).startswith("ollama/")
    assert int(profile["ramMinFreeMb"]) >= config.MIN_SAFE_RAM_FREE_MB
    assert config.is_loopback_url("http://127.0.0.1:11434") is True
    assert config.is_loopback_url("http://[::1]:11434") is True
    assert config.is_loopback_url("https://example.com:11434") is False


def test_totp_2fa_and_mfa_challenge_and_recovery_codes() -> None:
    with tempfile.TemporaryDirectory() as td:
        db = _fresh_db(Path(td))
        user = auth_repo.create_initial_admin("alice", "AlicePasswort123!", db_path=db)
        uid = int(user["id"])

        setup = auth_repo.begin_totp_setup(uid, "alice", db_path=db)
        assert setup["secret"] and setup["otpauthUri"].startswith("otpauth://totp/")
        assert auth_repo.is_totp_enabled(uid, db_path=db) is False

        # Wrong code cannot activate 2FA
        try:
            auth_repo.enable_totp(uid, "000000", db_path=db)
            raise AssertionError("Ungültiger TOTP-Code hätte abgelehnt werden müssen.")
        except ValueError:
            pass

        valid_code = auth_repo.compute_totp_code(setup["secret"])
        recovery_codes = auth_repo.enable_totp(uid, valid_code, db_path=db)
        assert len(recovery_codes) == 6
        assert auth_repo.is_totp_enabled(uid, db_path=db) is True

        # Challenge succeeds with TOTP code
        ch1 = auth_repo.create_mfa_challenge(uid, db_path=db)
        verified_user, err1 = auth_repo.verify_mfa_challenge(ch1, auth_repo.compute_totp_code(setup["secret"]), db_path=db)
        assert verified_user is not None and err1 == ""

        # Challenge succeeds with a recovery code once, then rejects reuse
        ch2 = auth_repo.create_mfa_challenge(uid, db_path=db)
        verified_rec, err2 = auth_repo.verify_mfa_challenge(ch2, recovery_codes[0], db_path=db)
        assert verified_rec is not None and err2 == ""
        assert auth_repo.get_totp_status(uid, db_path=db)["recoveryCodesRemaining"] == 5

        ch3 = auth_repo.create_mfa_challenge(uid, db_path=db)
        reused_user, _ = auth_repo.verify_mfa_challenge(ch3, recovery_codes[0], db_path=db)
        assert reused_user is None

        # Disable 2FA with current password + recovery code
        auth_repo.disable_totp(uid, "AlicePasswort123!", recovery_codes[1], db_path=db)
        assert auth_repo.is_totp_enabled(uid, db_path=db) is False


def test_single_use_password_reset_token_revokes_sessions() -> None:
    with tempfile.TemporaryDirectory() as td:
        db = _fresh_db(Path(td))
        admin = auth_repo.create_initial_admin("alice", "AlicePasswort123!", db_path=db)
        bob = auth_repo.create_user(admin["id"], "bob", "BobAltPasswort123!", role="member", db_path=db)
        bob_session = auth_repo.create_session(bob["id"], db_path=db)
        assert auth_repo.get_user_by_session_token(bob_session, db_path=db) is not None

        issued = auth_repo.create_password_reset_token(admin["id"], bob["id"], expires_hours=24, db_path=db)
        info = auth_repo.validate_password_reset_token(issued["token"], db_path=db)
        assert info is not None and info["username"] == "bob"

        updated = auth_repo.redeem_password_reset_token(issued["token"], "BobNeuPasswort456!", db_path=db)
        assert updated["username"] == "bob"
        # Existing sessions revoked and token cannot be reused
        assert auth_repo.get_user_by_session_token(bob_session, db_path=db) is None
        assert auth_repo.validate_password_reset_token(issued["token"], db_path=db) is None
        auth_ok, _ = auth_repo.authenticate_user("bob", "BobNeuPasswort456!", db_path=db)
        assert auth_ok is not None


def test_gdpr_export_delete_quotas_and_audit_logs(monkeypatch) -> None:
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        db = _fresh_db(tmp)
        monkeypatch.setattr(config, "DATA_DIR", tmp / "data")
        monkeypatch.setenv("SPARKUECHE_QUOTA_SCANS_DAILY", "2")
        monkeypatch.setenv("SPARKUECHE_MAX_USER_STORAGE_MB", "10")

        admin = auth_repo.create_initial_admin("alice", "AlicePasswort123!", db_path=db)
        bob = auth_repo.create_user(admin["id"], "bob", "BobPasswort123!", role="member", db_path=db)
        inventory_repo.add_inventory_item("Linsen", user_id=bob["id"], db_path=db)

        # Daily quota enforcement
        q1 = governance_repo.check_and_consume_quota(bob["id"], "scan", day_iso="2026-12-13", db_path=db)
        q2 = governance_repo.check_and_consume_quota(bob["id"], "scan", day_iso="2026-12-13", db_path=db)
        assert q1["remaining"] == 1 and q2["remaining"] == 0
        try:
            governance_repo.check_and_consume_quota(bob["id"], "scan", day_iso="2026-12-13", db_path=db)
            raise AssertionError("Überschrittenes Kontingent hätte abgelehnt werden müssen.")
        except governance_repo.QuotaExceededError as exc:
            assert exc.limit == 2

        # Export includes user's items without password hashes
        exported = auth_repo.export_user_account_data(bob["id"], db_path=db)
        assert exported["account"]["username"] == "bob"
        assert "password_hash" not in exported["account"]
        assert len(exported["tables"]["inventory"]) == 1

        # Audit logs mask client IPs
        governance_repo.record_audit_event(
            "login_success",
            actor_user_id=bob["id"],
            actor_label="bob",
            client_ip="192.168.2.99",
            db_path=db,
        )
        logs = governance_repo.list_audit_logs(limit=10, db_path=db)
        assert logs[0]["eventType"] == "login_success"
        assert logs[0]["clientIp"] == "192.168.2.*"

        # Last active admin cannot delete their own account
        try:
            auth_repo.delete_user_account(admin["id"], "AlicePasswort123!", db_path=db)
            raise AssertionError("Letzter aktiver Admin darf nicht gelöscht werden.")
        except ValueError:
            pass

        # Member deletion removes DB records and user media folder
        media_dir = config.DATA_DIR / f"user_{bob['id']}" / "images"
        media_dir.mkdir(parents=True, exist_ok=True)
        (media_dir / "photo.webp").write_bytes(b"imgdata")
        auth_repo.delete_user_account(bob["id"], "BobPasswort123!", db_path=db)
        governance_repo.purge_user_media_dir(bob["id"])
        assert not (config.DATA_DIR / f"user_{bob['id']}").exists()
        assert inventory_repo.list_inventory(user_id=bob["id"], db_path=db) == []

        bk_dir = tmp / "backups"
        run_backup(db_path=db, backup_dir=bk_dir, verify=True)
        bk_summary = governance_repo.get_latest_backup_summary(backup_dir=bk_dir)
        assert bk_summary["available"] is True
        assert bk_summary["archiveCount"] == 1
        assert bk_summary["latestFile"].startswith("spar_kueche_")
        assert bk_summary["latestSizeBytes"] > 0
