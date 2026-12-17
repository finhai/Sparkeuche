"""HTTP-Integrationstests für Phase-5-Endpunkte, CSP-/HSTS-Header, TOTP, Reset-Links, DSGVO & Retry-After."""

from __future__ import annotations

from pathlib import Path

import pytest

fastapi_testclient = pytest.importorskip("fastapi.testclient")
TestClient = fastapi_testclient.TestClient


@pytest.fixture()
def phase5_client(monkeypatch: pytest.MonkeyPatch, tmp_path: Path):
    import config
    import server_app
    from db import auth_repo
    from db.connection import init_db, reset_schema_cache
    from services.llm_queue import reset_queue_state_for_tests

    db_file = tmp_path / "phase5_test.db"
    data_dir = tmp_path / "data"
    backup_dir = tmp_path / "backups"
    frontend_dir = tmp_path / "frontend_dist"
    frontend_dir.mkdir(parents=True, exist_ok=True)
    (frontend_dir / "index.html").write_text(
        "<!doctype html><html><head><title>SparKüche</title></head><body>OK</body></html>",
        encoding="utf-8",
    )

    reset_schema_cache()
    reset_queue_state_for_tests()
    monkeypatch.setattr(config, "DB_PATH", db_file)
    monkeypatch.setattr(config, "DATA_DIR", data_dir)
    monkeypatch.setattr(server_app, "FRONTEND_DIST", frontend_dir)
    monkeypatch.setenv("SPARKUECHE_BACKUP_DIR", str(backup_dir))
    monkeypatch.setenv("SPARKUECHE_INSECURE_HTTP", "1")
    monkeypatch.setattr(server_app._AUTH_LIMITER, "_buckets", {})
    monkeypatch.setattr(server_app._WRITE_LIMITER, "_buckets", {})
    monkeypatch.setattr(server_app._LLM_USER_LIMITER, "_buckets", {})
    init_db(db_file, force=True)

    with TestClient(server_app.app, base_url="https://sparkueche.local") as client:
        yield client, auth_repo, db_file, data_dir, backup_dir

    reset_queue_state_for_tests()


def test_security_headers_csp_hsts_and_csrf(phase5_client) -> None:
    client, _, _, _, _ = phase5_client

    html_res = client.get("/", headers={"x-forwarded-proto": "https"})
    assert html_res.status_code == 200
    assert "Content-Security-Policy" in html_res.headers
    assert "script-src 'self'" in html_res.headers["Content-Security-Policy"]
    assert "'wasm-unsafe-eval'" in html_res.headers["Content-Security-Policy"]
    assert html_res.headers["X-Content-Type-Options"] == "nosniff"
    assert html_res.headers["Referrer-Policy"] == "no-referrer"
    assert html_res.headers["X-Frame-Options"] == "SAMEORIGIN"
    assert "Strict-Transport-Security" in html_res.headers

    # Local OCR/PDF worker assets must support GET & HEAD with valid JS/binary MIME types
    import server_app

    ocr_dir = server_app.FRONTEND_DIST / "ocr"
    ocr_dir.mkdir(parents=True, exist_ok=True)
    (ocr_dir / "worker.min.js").write_text("self.onmessage = () => {};", encoding="utf-8")
    (ocr_dir / "pdf.worker.min.mjs").write_text("export default {};", encoding="utf-8")
    (ocr_dir / "deu.traineddata.gz").write_bytes(b"\x1f\x8b\x08\x00test")

    for ocr_path, expected_ct in [
        ("/ocr/worker.min.js", "application/javascript"),
        ("/ocr/pdf.worker.min.mjs", "application/javascript"),
        ("/ocr/deu.traineddata.gz", "application/octet-stream"),
    ]:
        get_res = client.get(ocr_path)
        assert get_res.status_code == 200
        assert expected_ct in get_res.headers["content-type"]
        head_res = client.head(ocr_path)
        assert head_res.status_code == 200
        assert expected_ct in head_res.headers["content-type"]

    api_health = client.get("/api/health")
    assert api_health.status_code == 200
    assert api_health.headers.get("Cache-Control") == "no-store"

    # Unauthenticated private route rejected
    assert client.get("/api/state").status_code == 401

    # Missing CSRF header rejected on mutating request
    csrf_fail = client.post(
        "/api/auth/setup",
        json={"username": "alice", "password": "AlicePasswort123!", "displayName": "Alice"},
    )
    assert csrf_fail.status_code == 403


def test_totp_reset_link_gdpr_and_system_status_http(
    phase5_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import server_app
    from scripts.backup_db import run_backup

    client, auth_repo, db_file, data_dir, backup_dir = phase5_client
    hdr = {"X-Requested-With": "SparKueche"}

    # 1. Setup admin account & enable TOTP 2FA
    setup_res = client.post(
        "/api/auth/setup",
        json={"username": "alice", "password": "AlicePasswort123!", "displayName": "Alice Admin"},
        headers=hdr,
    )
    assert setup_res.status_code == 200
    assert "sk_session" in client.cookies

    totp_setup = client.post("/api/auth/totp/setup", headers=hdr)
    assert totp_setup.status_code == 200
    secret = totp_setup.json()["secret"]
    enable_res = client.post(
        "/api/auth/totp/enable",
        json={"code": auth_repo.compute_totp_code(secret)},
        headers=hdr,
    )
    assert enable_res.status_code == 200
    assert len(enable_res.json()["recoveryCodes"]) == 6

    # Logout and verify 2-step TOTP challenge on login
    assert client.post("/api/auth/logout", headers=hdr).status_code == 200
    login_step1 = client.post(
        "/api/auth/login",
        json={"username": "alice", "password": "AlicePasswort123!"},
        headers=hdr,
    )
    assert login_step1.status_code == 200
    step1_data = login_step1.json()
    assert step1_data["requiresTotp"] is True
    assert "sk_session" not in client.cookies

    login_step2 = client.post(
        "/api/auth/login/verify-totp",
        json={
            "mfaToken": step1_data["mfaToken"],
            "code": auth_repo.compute_totp_code(secret),
        },
        headers=hdr,
    )
    assert login_step2.status_code == 200
    assert "sk_session" in client.cookies

    # 2. Invite member Bob, issue one-time reset link, redeem it, export & delete GDPR account
    inv_res = client.post(
        "/api/admin/invitations",
        json={"invitedLabel": "Bob", "role": "member", "expiresHours": 24, "maxUses": 1},
        headers=hdr,
    )
    assert inv_res.status_code == 200
    invite_token = inv_res.json()["token"]

    with TestClient(server_app.app, base_url="https://sparkueche.local") as bob_client:
        accept_res = bob_client.post(
            "/api/auth/accept-invite",
            json={
                "inviteToken": invite_token,
                "username": "bob",
                "password": "BobPasswort123!",
                "displayName": "Bob Koch",
            },
            headers=hdr,
        )
        assert accept_res.status_code == 200
        bob_id = accept_res.json()["user"]["id"]

        # Admin generates single-use reset link for Bob
        reset_link_res = client.post(f"/api/admin/users/{bob_id}/reset-link", headers=hdr)
        assert reset_link_res.status_code == 200
        reset_token = reset_link_res.json()["token"]

        check_reset = bob_client.get(f"/api/auth/reset/{reset_token}")
        assert check_reset.status_code == 200
        assert check_reset.json()["username"] == "bob"
        assert check_reset.json()["displayName"] == "Bob Koch"

        redeem_res = bob_client.post(
            "/api/auth/reset-password",
            json={"resetToken": reset_token, "newPassword": "BobNeuPasswort456!"},
            headers=hdr,
        )
        assert redeem_res.status_code == 200
        # Old Bob session revoked; token cannot be reused
        assert bob_client.get("/api/state").status_code == 401
        assert bob_client.get(f"/api/auth/reset/{reset_token}").status_code == 404

        assert bob_client.get("/api/account/summary").status_code == 401
        bob_login = bob_client.post(
            "/api/auth/login",
            json={"username": "bob", "password": "BobNeuPasswort456!"},
            headers=hdr,
        )
        assert bob_login.status_code == 200

        summary_res = bob_client.get("/api/account/summary")
        assert summary_res.status_code == 200
        summary_data = summary_res.json()
        assert summary_data["fairQueuing"] is True
        assert "scan" in summary_data["quotas"]
        assert summary_data["storage"]["limitMb"] >= 10
        assert summary_data["totp"]["enabled"] is False

        # GDPR export returns SHA-256 digest & attachment header without password_hash
        export_res = bob_client.get("/api/account/export")
        assert export_res.status_code == 200
        assert "attachment;" in export_res.headers.get("Content-Disposition", "")
        export_json = export_res.json()
        assert len(export_json["sha256"]) == 64
        assert "password_hash" not in export_json["account"]

        # GDPR account delete clears user media directory and session cookie
        bob_media = data_dir / f"user_{bob_id}" / "images"
        bob_media.mkdir(parents=True, exist_ok=True)
        (bob_media / "test.webp").write_bytes(b"RIFFWEBP")
        del_res = bob_client.request(
            "DELETE",
            "/api/account",
            json={"password": "BobNeuPasswort456!"},
            headers=hdr,
        )
        assert del_res.status_code == 200
        assert not (data_dir / f"user_{bob_id}").exists()
        assert bob_client.get("/api/state").status_code == 401

    # 3. Admin system status & audit logs report backup, fairQueuing, quotas & auditRecent
    run_backup(db_path=db_file, backup_dir=backup_dir, verify=True)
    monkeypatch.setattr(
        server_app,
        "fetch_ollama_health",
        lambda: {"reachable": True, "models": ["sparkueche-koch"], "running": []},
    )
    sys_res = client.get("/api/system/status")
    assert sys_res.status_code == 200
    sys_data = sys_res.json()
    assert sys_data["fairQueuing"] is True
    assert sys_data["backup"]["archiveCount"] == 1
    assert sys_data["backup"]["latestSizeBytes"] > 0
    assert "scan" in sys_data["quotas"]
    assert len(sys_data["auditRecent"]) >= 1

    logs_res = client.get("/api/admin/audit-logs?limit=20")
    assert logs_res.status_code == 200
    event_types = {entry["eventType"] for entry in logs_res.json()["logs"]}
    assert "account_exported" in event_types
    assert "account_deleted" in event_types


def test_quota_overload_and_rate_limit_retry_after_headers(
    phase5_client,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import server_app
    from services.llm_queue import LLMOverloadError
    from services.local_llm import LocalKitchenClient

    client, _, _, _, _ = phase5_client
    hdr = {"X-Requested-With": "SparKueche"}
    client.post(
        "/api/auth/setup",
        json={"username": "alice", "password": "AlicePasswort123!", "displayName": "Alice"},
        headers=hdr,
    )

    # 1. QuotaExceededError -> HTTP 429 + Retry-After
    monkeypatch.setenv("SPARKUECHE_QUOTA_FOLLOWUPS_DAILY", "1")
    monkeypatch.setattr(LocalKitchenClient, "ask_cooking_followup", lambda *_a, **_kw: "Antwort OK")
    ok_res = client.post(
        "/api/recipes/followup",
        json={"recipeContext": "Pasta", "question": "Wie lange?"},
        headers=hdr,
    )
    assert ok_res.status_code == 200

    quota_res = client.post(
        "/api/recipes/followup",
        json={"recipeContext": "Pasta", "question": "Noch einmal?"},
        headers=hdr,
    )
    assert quota_res.status_code == 429
    assert int(quota_res.headers.get("Retry-After", "0")) >= 1

    # 2. LLMOverloadError -> HTTP 503 + Retry-After
    monkeypatch.setenv("SPARKUECHE_QUOTA_FOLLOWUPS_DAILY", "20")

    def _raise_overload(*_a, **_kw):
        raise LLMOverloadError("GPU-Warteschlange voll.", status_code=503, retry_after=19)

    monkeypatch.setattr(LocalKitchenClient, "ask_cooking_followup", _raise_overload)
    overload_res = client.post(
        "/api/recipes/followup",
        json={"recipeContext": "Pasta", "question": "Noch eine Frage?"},
        headers=hdr,
    )
    assert overload_res.status_code == 503
    assert overload_res.headers.get("Retry-After") == "19"

    # 3. Auth rate limiter -> HTTP 429 + Retry-After
    monkeypatch.setattr(server_app._AUTH_LIMITER, "max_requests", 1)
    monkeypatch.setattr(server_app._AUTH_LIMITER, "_buckets", {})
    r1 = client.post("/api/auth/login", json={"username": "nope", "password": "wrong"}, headers=hdr)
    assert r1.status_code == 401
    r2 = client.post("/api/auth/login", json={"username": "nope", "password": "wrong"}, headers=hdr)
    assert r2.status_code == 429
    assert int(r2.headers.get("Retry-After", "0")) >= 1


def test_photo_proxy_allowlist_and_meal_plan_auto_add_default() -> None:
    import server_app

    assert (
        server_app._validate_photo_proxy_url("https://upload.wikimedia.org/wikipedia/commons/bacon.jpg")
        == "https://upload.wikimedia.org/wikipedia/commons/bacon.jpg"
    )
    assert (
        server_app._validate_photo_proxy_url("https://images.openfoodfacts.org/images/products/123.jpg")
        == "https://images.openfoodfacts.org/images/products/123.jpg"
    )
    assert server_app._validate_photo_proxy_url("http://upload.wikimedia.org/bacon.jpg") is None
    assert server_app._validate_photo_proxy_url("https://127.0.0.1/secret.jpg") is None
    assert server_app._validate_photo_proxy_url("https://evil.example/bacon.jpg") is None
    assert server_app._validate_photo_proxy_url("https://user:pass@upload.wikimedia.org/a.jpg") is None
    assert server_app._validate_photo_proxy_url("https://upload.wikimedia.org:8443/a.jpg") is None

    body = server_app.MealPlanGenerateBody(startDateIso="2026-12-14")
    assert body.autoAddShopping is False


def test_calendar_ics_feed_and_rate_limit(phase5_client, monkeypatch: pytest.MonkeyPatch) -> None:
    import server_app

    client, _, _, _, _ = phase5_client
    hdr = {"X-Requested-With": "SparKueche"}
    client.post(
        "/api/auth/setup",
        json={"username": "alice", "password": "AlicePasswort123!", "displayName": "Alice"},
        headers=hdr,
    )
    tok_res = client.get("/api/calendar/token")
    assert tok_res.status_code == 200
    feed_path = tok_res.json()["path"]

    monkeypatch.setattr(server_app._ICAL_LIMITER, "max_requests", 1)
    monkeypatch.setattr(server_app._ICAL_LIMITER, "_buckets", {})

    ok_feed = client.get(feed_path)
    assert ok_feed.status_code == 200
    assert "BEGIN:VCALENDAR" in ok_feed.text

    limited_feed = client.get(feed_path)
    assert limited_feed.status_code == 429
    assert int(limited_feed.headers.get("Retry-After", "0")) >= 1


def test_migration_roundtrip_preferences_shopping_and_meal_plan(phase5_client) -> None:
    client, _, _, _, _ = phase5_client
    hdr = {"X-Requested-With": "SparKueche"}
    setup = client.post(
        "/api/auth/setup",
        json={"username": "alice", "password": "AlicePasswort123!", "displayName": "Alice"},
        headers=hdr,
    )
    assert setup.status_code in (200, 201)

    pref_res = client.patch(
        "/api/preferences",
        json={
            "morningHabit": "savory_protein",
            "convenienceMode": "busy_only",
            "shoppingSchedule": {"mode": "twice_weekly", "preferredWeekdays": ["1", "4"]},
            "favoriteDishes": [
                {
                    "id": "fav-tk-1",
                    "title": "TK-Gemüsepfanne",
                    "isQuickOrFrozen": True,
                    "prepMinutes": 12,
                    "preferredSlotType": "dinner",
                }
            ],
            "occasionRules": [
                {
                    "id": "occ-1",
                    "product": "Espresso",
                    "occasion": "morgens",
                    "category": "Kaffee & Frühstück",
                    "enabled": True,
                }
            ],
        },
        headers=hdr,
    )
    assert pref_res.status_code == 200

    shop_res = client.post(
        "/api/shopping",
        json={
            "item": "Frischer Spinat",
            "store": "Aldi Süd",
            "category": "Obst & Gemüse",
            "offerStore": "Aldi Süd",
            "offerProduct": "Bio Babyspinat 125g",
            "offerPrice": 1.29,
            "plannedBuyDate": "2026-12-17",
            "plannedBuyLabel": "Einkauf 2 · Do 17.12.",
        },
        headers=hdr,
    )
    assert shop_res.status_code == 200

    plan_res = client.put(
        "/api/meal-plan",
        json={
            "weekKey": "2026-W51",
            "weekSummary": "14-Tage-Plan",
            "shoppingSchedule": {"mode": "twice_weekly", "preferredWeekdays": ["1", "4"]},
            "shoppingTrips": [{"id": "trip-1", "tripIndex": 1, "dateIso": "2026-12-14", "label": "Einkauf 1"}],
            "days": [{"day": "Montag", "dateIso": "2026-12-14", "mealTitle": "Spinat-Pasta", "slots": []}],
        },
        headers=hdr,
    )
    assert plan_res.status_code == 200

    state_res = client.get("/api/state")
    assert state_res.status_code == 200
    state = state_res.json()
    prefs = state["preferences"]
    assert prefs["morningHabit"] == "savory_protein"
    assert prefs["convenienceMode"] == "busy_only"
    assert prefs["shoppingSchedule"] == {"mode": "twice_weekly", "preferredWeekdays": ["1", "4"]}
    assert prefs["favoriteDishes"][0]["title"] == "TK-Gemüsepfanne"
    assert prefs["occasionRules"][0]["category"] == "Kaffee & Frühstück"

    spinat = next(it for it in state["shoppingList"] if it["item"] == "Frischer Spinat")
    assert spinat["offerProduct"] == "Bio Babyspinat 125g"
    assert spinat["plannedBuyDate"] == "2026-12-17"
    assert spinat["plannedBuyLabel"] == "Einkauf 2 · Do 17.12."

    assert state["mealPlan"]["shoppingTrips"][0]["id"] == "trip-1"
    assert state["mealPlan"]["shoppingSchedule"] == {"mode": "twice_weekly", "preferredWeekdays": ["1", "4"]}

