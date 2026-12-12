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


def test_offer_sources_keys_fallbacks_and_error_preservation(monkeypatch, tmp_path) -> None:
    import json

    from db.connection import init_db
    from db.offers_repo import current_week_key, list_offers, save_offers
    from services.offers import engine
    from services.offers.sources import custom_web, kaufda, marktguru, penny, rewe_prospekt

    # 1. Marktguru sends default web keys and refreshes on 401
    seen_calls: list[tuple[str, dict[str, str]]] = []
    marktguru._CACHED_WEB_KEYS = None
    marktguru._ADVERTISERS_CACHE.clear()
    monkeypatch.delenv("MARKTGURU_CLIENT_KEY", raising=False)
    monkeypatch.delenv("MARKTGURU_API_KEY", raising=False)

    def fake_mg_status(url: str, *, headers=None, **_kw):
        hdrs = dict(headers or {})
        seen_calls.append((url, hdrs))
        if hdrs.get("x-clientkey") == marktguru._DEFAULT_CLIENT_KEY:
            return None, 401, "HTTP 401"
        return {
            "results": [
                {
                    "id": 9001,
                    "product": {"name": "Bio Hafermilch"},
                    "price": 1.19,
                    "unit": "1 l",
                    "advertisers": [{"name": "Penny"}],
                }
            ],
            "totalResults": 1,
        }, 200, ""

    def fake_mg_get(url: str, **_kw):
        if "marktguru.de" in url:
            html = '<script>window.__CFG={clientKey:"FRESH_CLIENT_KEY_123456",apiKey:"FRESH_API_KEY_123456"};</script>'
            return 200, {}, html.encode("utf-8"), url
        return 404, {}, b"", url

    monkeypatch.setattr(marktguru, "safe_http_get_json_status", fake_mg_status)
    monkeypatch.setattr(marktguru, "safe_get", fake_mg_get)

    mg_items, mg_meta = marktguru.fetch_with_meta("Penny", zip_code="85635")
    assert len(seen_calls) >= 2
    assert seen_calls[0][1]["x-clientkey"] == marktguru._DEFAULT_CLIENT_KEY
    assert seen_calls[1][1]["x-clientkey"] == "FRESH_CLIENT_KEY_123456"
    assert len(mg_items) == 1
    assert mg_items[0]["product"] == "Bio Hafermilch"
    assert mg_meta["error"] == ""

    # 1b. Marktguru advertiser-ID lookup excludes non-grocery chains
    assert marktguru._advertiser_matches("Edeka", "EDEKA Foodservice") is False
    assert marktguru._advertiser_matches("Rewe", "REWE Reisen") is False
    assert marktguru._advertiser_matches("Rewe", "REWE Center") is True
    marktguru._ADVERTISERS_CACHE.clear()

    def fake_mg_adv_status(url: str, **_kw):
        if "/api/v1/advertisers" in url:
            return {
                "results": [
                    {"id": 999, "type": "retailer", "data": {"name": "EDEKA Foodservice"}},
                    {"id": 42, "type": "retailer", "data": {"name": "EDEKA"}},
                ]
            }, 200, ""
        if "advertiserId=42" in url:
            return {
                "results": [
                    {
                        "id": 9002,
                        "product": {"name": "San Fabio Olivenöl"},
                        "price": 4.49,
                        "unit": "500 ml",
                    }
                ],
                "totalResults": 1,
            }, 200, ""
        return {"results": [], "totalResults": 0}, 200, ""

    monkeypatch.setattr(marktguru, "safe_http_get_json_status", fake_mg_adv_status)
    edeka_items, edeka_meta = marktguru.fetch_with_meta("Edeka", zip_code="85635")
    assert len(edeka_items) == 1
    assert edeka_items[0]["product"] == "San Fabio Olivenöl"
    assert edeka_meta["error"] == ""

    # 2. Penny embedded __NEXT_DATA__ JSON extraction fallback
    next_html = (
        '<html><script id="__NEXT_DATA__" type="application/json">'
        + json.dumps(
            {
                "props": {
                    "pageProps": {
                        "offers": [
                            {
                                "title": "San Fabio Olivenöl",
                                "subtitle": "500 ml",
                                "priceData": {"price": 499, "regularPriceCents": 699},
                            }
                        ]
                    }
                }
            },
            ensure_ascii=False,
        )
        + "</script></html>"
    )
    penny_parsed = penny.extract_embedded_json_offers(next_html, "Penny", base_url="https://www.penny.de/angebote")
    assert len(penny_parsed) == 1
    assert penny_parsed[0]["product"] == "San Fabio Olivenöl"
    assert penny_parsed[0]["price"] == 4.99
    assert penny_parsed[0]["original_price"] == 6.99
    assert penny_parsed[0]["image_url"] == ""

    # 3. REWE web fallback when mobile API returns 403
    monkeypatch.setattr(rewe_prospekt, "safe_http_get_json_status", lambda *_a, **_kw: (None, 403, "HTTP 403"))
    monkeypatch.setattr(
        rewe_prospekt,
        "safe_get",
        lambda url, **_kw: (
            200,
            {},
            next_html.replace("San Fabio Olivenöl", "Ja! Basmati Reis").encode("utf-8"),
            url,
        ),
    )
    rewe_items, rewe_err = rewe_prospekt.fetch_with_meta(market_id="840153")
    assert len(rewe_items) == 1
    assert rewe_items[0]["product"] == "Ja! Basmati Reis"
    assert rewe_items[0]["image_url"] == ""
    assert rewe_err == ""

    # 3b. Mix Markt HTML card extraction & KaufDA publisher matching
    mix_html = (
        '<div class="item"><img src="/img/pelmeni.jpg" /><div class="text_holder">'
        '<div class="head">Dovgan Pelmeni</div><div class="note">500 g (1 kg = 5,98 €)</div>'
        '<div class="price-old">3,99 €</div><div class="price">2,99 €</div></div></div>'
    )
    mix_offers = custom_web.extract_html_card_offers(
        mix_html,
        "Mix Markt",
        base_url="https://www.mixmarkt.eu/de/germany/angebote/",
    )
    assert len(mix_offers) == 1
    assert mix_offers[0]["price"] == 2.99
    assert mix_offers[0]["original_price"] == 3.99
    assert mix_offers[0]["image_url"] == "https://www.mixmarkt.eu/img/pelmeni.jpg"
    assert kaufda.kaufda_publisher_matches_store("Rewe", "REWE") is True
    assert kaufda.kaufda_publisher_matches_store("dm", "dm-drogerie markt") is True
    assert kaufda.kaufda_publisher_matches_store("Netto Marken-Discount", "Netto mit dem Scottie") is False

    # 3c. KaufDA live {"contents": [{"offers": [...]}]} parsing & null-safe __NEXT_DATA__
    kaufda._BROCHURES_CACHE.clear()
    kaufda._RING_OFFSET_CACHE.clear()
    kaufda._GEO_CACHE["85635"] = (9999999999.0, (48.0202, 11.7385))

    def fake_kd_json(url: str, **_kw):
        if "byLocation" in url:
            return {"contents": []}, 200, ""
        if "/brochures/kd-rewe-1/pages" in url:
            return {
                "contents": [
                    {
                        "offers": [
                            {
                                "content": {
                                    "image": "https://content-media.bonial.biz/rewe/main.jpg",
                                    "products": [
                                        {
                                            "name": "Hackfleisch gemischt",
                                            "brandName": "Wilhelm Brandenburg",
                                            "description": [{"paragraph": "250-g-Pckg."}],
                                            "images": [{"url": "https://content-media.bonial.biz/rewe/hack.jpg"}],
                                            "categoryPaths": [{"name": "Lebensmittel"}],
                                        }
                                    ],
                                    "deals": [
                                        {
                                            "type": "SALES_PRICE",
                                            "min": 2.49,
                                            "priceByBaseUnit": "(1 kg = 9.96)",
                                        },
                                        {"type": "REGULAR_PRICE", "min": 3.49},
                                    ],
                                    "publicationProfiles": [
                                        {"validity": {"startDate": "2026-12-07T00:00:00", "endDate": "2026-12-12T23:59:00"}}
                                    ],
                                }
                            }
                        ]
                    }
                ]
            }, 200, ""
        return {}, 404, "HTTP 404"

    def fake_kd_get(url: str, **_kw):
        if "Geschaefte/REWE" in url:
            kd_html = (
                '<script id="__NEXT_DATA__" type="application/json">'
                + json.dumps(
                    {
                        "props": {
                            "pageProps": {
                                "pageInformation": {
                                    "publisher": {"name": "REWE"},
                                    "brochures": {"viewer": [{"contentId": "kd-rewe-1", "title": "REWE Angebote"}]},
                                }
                            }
                        }
                    }
                )
                + "</script>"
            )
            return 200, {}, kd_html.encode("utf-8"), url
        return 200, {}, b'<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":null}}</script>', url

    monkeypatch.setattr(kaufda, "safe_http_get_json_status", fake_kd_json)
    monkeypatch.setattr(kaufda, "safe_get", fake_kd_get)
    kd_items, kd_meta = kaufda.fetch_with_meta("Rewe", zip_code="85635")
    assert len(kd_items) == 1
    assert kd_items[0]["product"] == "Wilhelm Brandenburg Hackfleisch gemischt"
    assert kd_items[0]["price"] == 2.49
    assert kd_items[0]["original_price"] == 3.49
    assert kd_items[0]["unit"] == "250-g-Pckg."
    assert kd_items[0]["base_price"] == "1 kg = 9.96"
    assert kd_items[0]["sale_label"] == "-29%"
    assert kd_meta["pages_fetched"] == 1
    assert kaufda._get_fallback_brochures_from_store_page("NullStore") == []

    # 3d. KaufDA nearby-ring lookup resolves REWE when PLZ center omits it
    kaufda._BROCHURES_CACHE.clear()
    kaufda._RING_OFFSET_CACHE.clear()

    def fake_kd_ring_json(url: str, **_kw):
        if "byLocation" in url and "lng=11.7085" in url:
            return {
                "contents": [
                    {
                        "content": {
                            "id": "kd-rewe-ring",
                            "title": "REWE Region",
                            "pageCount": 28,
                            "publisher": {"name": "REWE"},
                        }
                    }
                ]
            }, 200, ""
        if "byLocation" in url:
            return {"contents": []}, 200, ""
        if "/brochures/kd-rewe-ring/pages" in url and "lng=11.7085" in url:
            return {
                "contents": [
                    {
                        "offers": [
                            {
                                "content": {
                                    "products": [{"name": "Ja! Haferdrink", "description": [{"paragraph": "1 l"}]}],
                                    "deals": [{"type": "SALES_PRICE", "min": 0.99}],
                                }
                            }
                        ]
                    }
                ]
            }, 200, ""
        return {}, 404, "HTTP 404"

    monkeypatch.setattr(kaufda, "safe_http_get_json_status", fake_kd_ring_json)
    ring_items, ring_meta = kaufda.fetch_with_meta("Rewe", zip_code="85635")
    assert len(ring_items) == 1
    assert ring_items[0]["product"] == "Ja! Haferdrink"
    assert ring_meta["pages_fetched"] == 1

    # 4. Engine preserves existing offers if all sources return errors
    db_file = tmp_path / "offers_preserve.db"
    init_db(db_file)
    wk = current_week_key()
    save_offers(
        [{"store": "Penny", "product": "Bestands-Nudeln", "price": 0.99, "unit": "500 g"}],
        week_key=wk,
        replace_store="Penny",
        db_path=db_file,
    )

    monkeypatch.setattr(
        engine,
        "save_offers",
        lambda offers, **kw: save_offers(offers, db_path=db_file, **kw),
    )
    monkeypatch.setattr(engine, "prune_old_offer_weeks", lambda **_kw: 0)
    monkeypatch.setattr(engine, "http_client_session", lambda **_kw: _noop_cm())
    monkeypatch.setattr(
        engine.marktguru,
        "fetch_with_meta",
        lambda *_a, **_kw: ([], {"pages_fetched": 0, "truncated": False, "error": "Marktguru: HTTP 401"}),
    )
    monkeypatch.setattr(engine.penny, "fetch_with_meta", lambda: ([], "Penny direkt: HTTP 403"))
    monkeypatch.setattr(
        engine.kaufda,
        "fetch_with_meta",
        lambda *_a, **_kw: ([], {"pages_fetched": 0, "truncated": False, "error": "KaufDA: HTTP 503"}),
    )

    report = engine.fetch_weekly_offers(
        stores=["Penny"],
        use_llm_refiner=False,
        cache_images=False,
    )
    assert report["total"] == 0
    assert report["errors"]
    assert "vorherige Angebote bleiben erhalten" in report["storeReports"][0]["error"]
    remaining = list_offers(store="Penny", week_key=wk, db_path=db_file)
    assert len(remaining) == 1
    assert remaining[0]["product"] == "Bestands-Nudeln"

    # 5. Fault in secondary adapter or image cache never discards valid Marktguru offers
    monkeypatch.setattr(
        engine.marktguru,
        "fetch_with_meta",
        lambda *_a, **_kw: (
            [{"store": "Lidl", "product": "Bio Passata", "price": 1.19, "unit": "500 g", "image_url": "https://cdn.example/a.jpg"}],
            {"pages_fetched": 1, "truncated": False, "error": ""},
        ),
    )
    monkeypatch.setattr(
        engine.kaufda,
        "fetch_with_meta",
        lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("boom")),
    )
    monkeypatch.setattr(engine, "cache_offer_image", lambda *_a, **_kw: (_ for _ in ()).throw(OSError("disk")))
    iso_report = engine.fetch_weekly_offers(
        stores=["Lidl"],
        use_llm_refiner=False,
        cache_images=True,
    )
    assert iso_report["counts"]["Lidl"] == 1
    assert iso_report["storeReports"][0]["status"] == "ok"
    assert len(list_offers(store="Lidl", week_key=wk, db_path=db_file)) == 1

    # 6. Benign secondary error (e.g. REWE direkt 403) does not pollute note when KaufDA succeeds
    monkeypatch.setattr(
        engine.marktguru,
        "fetch_with_meta",
        lambda *_a, **_kw: ([], {"pages_fetched": 0, "truncated": False, "error": ""}),
    )
    monkeypatch.setattr(engine.rewe_prospekt, "fetch_with_meta", lambda **_kw: ([], "REWE direkt: HTTP 403"))
    monkeypatch.setattr(
        engine.kaufda,
        "fetch_with_meta",
        lambda *_a, **_kw: (
            [{"store": "Rewe", "product": "REWE Bio Karotten", "price": 1.29, "unit": "1 kg"}],
            {"pages_fetched": 1, "truncated": False, "error": ""},
        ),
    )
    rewe_report = engine.fetch_weekly_offers(
        stores=["Rewe"],
        use_llm_refiner=False,
        cache_images=False,
    )
    assert rewe_report["counts"]["Rewe"] == 1
    assert rewe_report["storeReports"][0]["status"] == "ok"
    assert rewe_report["storeReports"][0]["note"] == ""


class _noop_cm:
    def __enter__(self):
        return None

    def __exit__(self, *_args):
        return False
