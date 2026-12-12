"""Tests für server_helpers (Serialisierung, CSRF-Prüfung, Rate-Limit, Magic-Bytes, Meta-Injektion)."""

from __future__ import annotations

from datetime import date

from server_helpers import (
    SlidingWindowRateLimiter,
    budget_category_to_db,
    budget_category_to_ui,
    compute_base_price_label,
    inject_server_mode_meta,
    inventory_view_to_db,
    inventory_view_to_ui,
    is_allowed_image_bytes,
    normalize_offer_category_ui,
    parse_positive_int_id,
    resolve_client_ip,
    sanitize_queue_status,
    serialize_inventory_row,
    serialize_meal_plan_row,
    serialize_offer_row,
    urgency_to_db,
    urgency_to_ui,
    verify_csrf_headers,
)
from services.location import detect_aldi_region, is_valid_postal_code, sanitize_rewe_market_id
from services.net_safety import is_confined_data_image_path
from services.offers.base import store_matches


def test_enum_prefix_round_trips() -> None:
    for db_val, ui_val in (
        ("🔴 Kritisch (1-2 Tage)", "Kritisch (1-2 Tage)"),
        ("🟡 Bald (diese Woche)", "Bald (diese Woche)"),
        ("🟢 Vorrat (haltbar)", "Vorrat (haltbar)"),
    ):
        assert urgency_to_ui(db_val) == ui_val
        assert urgency_to_db(ui_val) == db_val

    for db_cat, ui_cat in (
        ("🍳 Kochen & Grundnahrungsmittel", "Kochen & Grundnahrungsmittel"),
        ("🍿 Snacks, Süßes & Getränke", "Snacks, Süßes & Getränke"),
        ("🥡 Auswärts / Bäcker / Sonstiges", "Auswärts / Bäcker / Sonstiges"),
        ("🧴 Haushalt, Drogerie & Non-Food", "Haushalt, Drogerie & Non-Food"),
    ):
        assert budget_category_to_ui(db_cat) == ui_cat
        assert budget_category_to_db(ui_cat) == db_cat

    assert inventory_view_to_ui("🖼️ Mini-Fotos") == "photos"
    assert inventory_view_to_ui("📋 Ohne Fotos") == "compact"
    assert inventory_view_to_ui("📊 Tabelle") == "table"
    assert inventory_view_to_db("compact") == "📋 Ohne Fotos"


def test_csrf_header_and_origin_validation() -> None:
    ok, _ = verify_csrf_headers("GET", "/api/state", requested_with="", origin="", host="sparkueche.local")
    assert ok

    ok_missing, _ = verify_csrf_headers("POST", "/api/inventory", requested_with="", origin="", host="sparkueche.local")
    assert not ok_missing

    ok_same, _ = verify_csrf_headers(
        "POST",
        "/api/inventory",
        requested_with="SparKueche",
        origin="https://sparkueche.local",
        host="127.0.0.1:8502",
        forwarded_host="sparkueche.local",
    )
    assert ok_same

    ok_foreign, _ = verify_csrf_headers(
        "DELETE",
        "/api/inventory/1",
        requested_with="SparKueche",
        origin="https://evil.example",
        host="sparkueche.local",
    )
    assert not ok_foreign


def test_rate_limiter_and_loopback_ip_trust() -> None:
    assert resolve_client_ip("127.0.0.1", "192.168.2.44, 10.0.0.1") == "192.168.2.44"
    assert resolve_client_ip("::1", "192.168.2.50") == "192.168.2.50"
    assert resolve_client_ip("192.168.2.99", "1.2.3.4") == "192.168.2.99"

    limiter = SlidingWindowRateLimiter(max_requests=2, window_seconds=60.0)
    assert limiter.allow("192.168.2.44", now=100.0)[0] is True
    assert limiter.allow("192.168.2.44", now=110.0)[0] is True
    allowed, retry = limiter.allow("192.168.2.44", now=120.0)
    assert allowed is False and retry == 40
    assert limiter.allow("192.168.2.44", now=161.0)[0] is True


def test_image_magic_bytes_and_id_parsing() -> None:
    assert is_allowed_image_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 16, "bon.jpg")
    assert is_allowed_image_bytes(b"\x89PNG\r\n\x1a\n" + b"\x00" * 16, "foto.png")
    assert is_allowed_image_bytes(b"RIFF\x10\x00\x00\x00WEBP" + b"\x00" * 8, "foto.webp")
    assert is_allowed_image_bytes(b"\x00\x00\x00\x18ftypheic" + b"\x00" * 8, "iphone.heic")
    assert not is_allowed_image_bytes(b"<svg onload=alert(1)>", "xss.svg")
    assert not is_allowed_image_bytes(b"\xff\xd8\xff\xe0" + b"\x00" * 16, "spoof.html")

    assert parse_positive_int_id("42") == 42
    for bad in ("0", "-1", "abc", "1; DROP TABLE users"):
        try:
            parse_positive_int_id(bad)
            raise AssertionError(f"Hätte scheitern müssen: {bad}")
        except ValueError:
            pass


def test_serializers_and_meta_injection() -> None:
    html = "<!doctype html><html><head><title>SparKüche</title></head><body></body></html>"
    once = inject_server_mode_meta(html)
    assert 'name="sparkueche-mode" content="server"' in once
    assert 'rel="manifest"' in once
    assert inject_server_mode_meta(once) == once

    inv = serialize_inventory_row(
        {
            "id": 7,
            "name": "San Fabio Tomatenmark",
            "quantity": 1,
            "amount": "200 g",
            "category": "Trocken & Konserven",
            "status": "🟡 Bald (diese Woche)",
            "shelf_life_days": 14,
            "expires_at": "2026-12-18",
            "image_url": "data/user_1/images/item_abc.png",
            "added_at": "2026-12-01",
        },
        icon_key="tomato_paste",
        confined_image=True,
        photo_verified=False,
    )
    assert inv["id"] == "7"
    assert inv["status"] == "Bald (diese Woche)"
    assert inv["customImageDataUrl"] == "/api/media?path=data/user_1/images/item_abc.png"

    inv_unconfined = serialize_inventory_row(
        {"id": 8, "name": "Test", "image_url": "/etc/passwd"},
        icon_key="generic",
        confined_image=False,
        photo_verified=True,
    )
    assert "customImageDataUrl" not in inv_unconfined

    empty_plan = serialize_meal_plan_row(None, week_key="2026-W50", today=date(2026, 12, 11))
    assert len(empty_plan["days"]) == 7

    q = sanitize_queue_status(
        {
            "busy": True,
            "max_queue": 8,
            "max_per_user": 3,
            "active": {"ticket_id": 1, "task_label": "Bon Penny", "model_name": "ollama/sparkueche-scanner", "user_label": "alice", "remaining_s": 12.2},
            "waiting": [{"ticket_id": 2, "position": 1, "task_label": "Reste-Retter", "model_name": "ollama/sparkueche-koch", "user_label": "bob", "estimated_wait_s": 25.0}],
        },
        viewer_username="bob",
        is_admin=False,
    )
    assert q["jobs"][0]["label"] == "Aktiver Haushalts-Auftrag"
    assert q["jobs"][1]["label"] == "Reste-Retter"


def test_v21_offers_images_and_location_helpers(tmp_path) -> None:
    assert normalize_offer_category_ui("Haushalt & Reinigung") == "Haushalt & Reinigung"
    assert normalize_offer_category_ui("Drogerie & Pflege") == "Drogerie & Pflege"
    assert normalize_offer_category_ui("Küche & Wohnen") == "Küche & Wohnen"
    assert normalize_offer_category_ui("Technik, Freizeit & Sonstiges") == "Technik, Freizeit & Sonstiges"
    assert compute_base_price_label(1.49, "500 g", "Spaghetti") == "2,98 €/kg"
    assert compute_base_price_label(9.75, "65 Tabs", "Geschirrspültabs") == "0,15 €/Tab"

    offer_ui = serialize_offer_row(
        {
            "id": 12,
            "store": "dm",
            "product": "Balea Duschgel",
            "price": 0.65,
            "unit": "300 ml",
            "base_price": "",
            "valid_until": "2026-12-19",
            "offer_category": "Drogerie & Pflege",
            "week_key": "2026-W50",
            "image_url": "data/offer_images/balea.webp",
        },
        icon_key="drugstore",
        confined_image=True,
    )
    assert offer_ui["iconKey"] == "drugstore"
    assert offer_ui["imageUrl"] == "/api/media?path=data/offer_images/balea.webp"
    assert offer_ui["basePrice"] == "2,17 €/l"

    data_root = tmp_path / "data"
    offer_img = data_root / "offer_images" / "foo.webp"
    offer_img.parent.mkdir(parents=True)
    offer_img.write_bytes(b"RIFF\x00\x00\x00\x00WEBP")
    assert is_confined_data_image_path(str(offer_img), data_root=data_root, user_id=2) is True

    assert is_valid_postal_code("85635") is True
    assert is_valid_postal_code("8563") is False
    assert sanitize_rewe_market_id("840153") == "840153"
    assert sanitize_rewe_market_id("840153/../x") == ""
    assert detect_aldi_region("85635") == "Aldi Süd"
    assert detect_aldi_region("20095") == "Aldi Nord"
    assert store_matches("Aldi", "Aldi Süd") is True
    assert store_matches("dm-drogerie markt", "dm") is True


def test_v22_packaging_detection_and_hints() -> None:
    from services.ingredient_icons import (
        CONTAINER_LABELS_DE,
        container_search_hint,
        detect_container_kind,
        resolve_ingredient_icon_key,
        score_product_photo_candidate,
    )

    assert detect_container_kind("San Fabio Tomatenmark", apply_defaults=True) == "tube"
    assert detect_container_kind("Tomatenmark (Dose)", apply_defaults=True) == "can"
    assert detect_container_kind("Kichererbsen Dose", apply_defaults=True) == "can"
    assert detect_container_kind("Rote Linsen", apply_defaults=True) == "bag"
    assert detect_container_kind("Kokosmilch", apply_defaults=True) == "can"
    assert detect_container_kind("Oatly Haferdrink", apply_defaults=True) == "carton"
    assert detect_container_kind("Exquisa Frischkäse", apply_defaults=True) == "cup"
    assert detect_container_kind("Passierte Tomaten", apply_defaults=True) == "bottle"
    assert detect_container_kind("Alnatura Erdnussbutter", apply_defaults=True) == "jar"
    assert detect_container_kind("Kerrygold Butter", apply_defaults=True) == "block"
    assert detect_container_kind("TK-Pizza Margherita", apply_defaults=True) == "frozen"
    assert detect_container_kind("Cherrytomaten", apply_defaults=True) == "fresh"

    assert resolve_ingredient_icon_key("San Fabio Passierte Tomaten") == "sauce_pot"
    assert CONTAINER_LABELS_DE["tube"] == "Tube"
    assert CONTAINER_LABELS_DE["can"] == "Dose"
    assert container_search_hint("carton") == "Tetra Pak"

    conflict = score_product_photo_candidate(
        "San Fabio Tomatenmark",
        "Mutti Tomatenmark Dose",
        candidate_brands="Mutti",
        candidate_packaging="dose",
        candidate_quantity="140 g",
    )
    assert conflict["container_conflict"] is True
    assert conflict["brand_conflict"] is True
    assert conflict["auto_verify"] is False
