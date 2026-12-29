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
from services.product_images import is_wikipedia_person_or_disambiguation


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


def test_hit_scraper_brochure_image_quality_and_dmtech_lookup(monkeypatch, tmp_path) -> None:
    import html
    import json

    from services import product_images
    from services.offers import engine
    from services.offers.refiner import refine_offers
    from services.offers.sources import hit, marktguru

    # 1. Lazy offer image URL serialization for uncached http(s) offer images
    remote_offer = serialize_offer_row(
        {
            "id": 99,
            "store": "Hit",
            "product": "Landliebe Butter",
            "price": 1.89,
            "unit": "250 g",
            "image_url": "https://img.hit.de/test_720px.webp",
        },
        icon_key="butter",
        confined_image=False,
    )
    assert remote_offer["imageUrl"] == "/api/offers/99/image"

    # 2. HIT direct scraper HTML card parsing and nearest store selection
    leaflet_payload = json.dumps(
        {
            "id": 123456,
            "headline": "Mövenpick Eis",
            "text": "versch. Sorten\n850 ml\n(1 l = 2.34)\nIm Tiefkühlregal",
            "price": "1.99",
            "stringBeforePriceIsStrikethrough": True,
            "stringBeforePrice": "3.99",
            "validFrom": "2026-12-07T00:00:00",
            "validTo": "2026-12-12T23:59:00",
            "category": {"name": "Tiefkühlkost"},
        }
    )
    hit_html = (
        '<a href="https://www.hit.de/angebot/123456-moevenpick" '
        f'data-leaflet="{html.escape(leaflet_payload, quote=True)}">'
        '<img src="https://img.hit.de/moevenpick_720px.webp" alt="Mövenpick" />'
        "</a>"
    )
    # Also support data-leaflet nested inside child element inside <a>
    nested_html = (
        '<a href="https://www.hit.de/angebot/123456-moevenpick">'
        f'<div data-leaflet="{html.escape(leaflet_payload, quote=True)}"></div>'
        '<img src="https://img.hit.de/moevenpick_720px.webp" alt="Mövenpick" />'
        "</a>"
    )
    assert hit.parse_hit_angebote_html(hit_html) == []
    parsed_hit = hit.parse_hit_angebote_html(nested_html, store="Hit")
    assert len(parsed_hit) == 1
    assert parsed_hit[0]["product"] == "Mövenpick Eis"
    assert parsed_hit[0]["price"] == 1.99
    assert parsed_hit[0]["original_price"] == 3.99
    assert parsed_hit[0]["unit"] == "850 ml"
    assert parsed_hit[0]["base_price"] == "2,34 €/l"
    assert parsed_hit[0]["sale_label"] == "-50%"
    assert parsed_hit[0]["image_url"] == "https://img.hit.de/moevenpick_720px.webp"

    nearest = hit._select_nearest_hit_store(
        [
            {"url": "https://www.hit.de/maerkte/berlin", "zip": "10115", "lat": 52.52, "lng": 13.40},
            {"url": "https://www.hit.de/maerkte/parsdorf", "zip": "85599", "lat": 48.14, "lng": 11.79},
        ],
        "85635",
    )
    assert nearest is not None and nearest["zip"] == "85599"

    # 3. Marktguru high-res large.webp URL and empty count=0 suppression
    assert (
        marktguru._extract_image_url({"id": 85001, "images": {"count": 1}})
        == "https://mg2de.b-cdn.net/api/v1/offers/85001/images/default/0/large.webp"
    )
    assert marktguru._extract_image_url({"id": 85002, "images": {"count": 0}}) == ""

    # 4. Refiner upgrades shared KaufDA main.jpg to crisp Marktguru/HIT product image
    refined = refine_offers(
        [
            {
                "store": "Edeka",
                "product": "Kerrygold Original Irische Butter",
                "price": 1.99,
                "unit": "250 g",
                "image_url": "https://content-media.bonial.biz/edeka/main.jpg",
            },
            {
                "store": "Edeka",
                "product": "Kerrygold Original Irische Butter",
                "price": 1.99,
                "unit": "",
                "image_url": "https://mg2de.b-cdn.net/images/99881/large.webp",
            },
        ],
        include_snacks=True,
        include_non_food=True,
        use_llm=False,
    )
    assert len(refined) == 2
    assert all(it["image_url"] == "https://mg2de.b-cdn.net/images/99881/large.webp" for it in refined)

    # 5. Flyer promo noise stripping & dmtech candidate extraction
    clean_q, variants, _ = product_images._build_food_search_fallbacks(
        "Balea Duschgel versch. Sorten 300 ml Aktion*"
    )
    assert clean_q == "Balea Duschgel"
    assert variants[0] == "Balea Duschgel"

    dm_hits = product_images._extract_dmtech_hits(
        {
            "products": [
                {
                    "gtin": "4066447965452",
                    "brandName": "Balea",
                    "title": "Duschgel Family Frische Energie, 500 ml",
                    "tileData": {
                        "images": [
                            {
                                "tileSrc": "https://products.dm-static.com/images/f_auto,q_auto,c_fit,h_320,w_320/v1/balea.jpg",
                                "isAiGenerated": False,
                            }
                        ]
                    },
                }
            ]
        },
        scoring_query="Balea Duschgel",
        seen_urls=set(),
    )
    assert len(dm_hits) == 1
    assert dm_hits[0]["source"] == "dmtech"
    assert "h_480,w_480" in dm_hits[0]["image_url"]

    # 6. cache_offer_image falls back to medium.webp when Marktguru large.webp returns 404
    seen_img_urls: list[str] = []
    monkeypatch.setattr(product_images.config, "BASE_DIR", tmp_path)
    monkeypatch.setattr(product_images.config, "DATA_DIR", tmp_path / "data")
    monkeypatch.setattr(product_images.config, "OFFER_IMAGE_DIR", tmp_path / "data" / "offer_images")
    import services.net_safety as net_safety

    monkeypatch.setattr(net_safety, "_RESOLVED_DEFAULT_DATA_DIR", None)

    def fake_get_bytes(url: str, **_kw):
        seen_img_urls.append(url)
        if "/large.webp" in url:
            return None
        return b"RIFF\x10\x00\x00\x00WEBP" + b"\x00" * 16, url

    monkeypatch.setattr(product_images, "safe_http_get_bytes", fake_get_bytes)
    monkeypatch.setattr(product_images, "_has_raster_image_magic", lambda _b: False)
    assert (
        product_images.cache_offer_image("Penny Milk", "https://mg2de.b-cdn.net/images/123/large.webp")
        is None
    )
    assert seen_img_urls == [
        "https://mg2de.b-cdn.net/images/123/large.webp",
        "https://mg2de.b-cdn.net/images/123/medium.webp",
    ]

    # 7. Engine routes HIT Markt through hit.fetch_with_meta
    monkeypatch.setattr(engine, "http_client_session", lambda **_kw: _noop_cm())
    monkeypatch.setattr(engine, "prune_old_offer_weeks", lambda **_kw: 0)
    monkeypatch.setattr(engine, "save_offers", lambda offers, **_kw: len(offers))
    monkeypatch.setattr(
        engine.marktguru,
        "fetch_with_meta",
        lambda *_a, **_kw: ([], {"pages_fetched": 0, "truncated": False, "error": ""}),
    )
    monkeypatch.setattr(
        engine.hit,
        "fetch_with_meta",
        lambda *_a, **_kw: (parsed_hit, {"pages_fetched": 1, "truncated": False, "error": ""}),
    )
    monkeypatch.setattr(
        engine.kaufda,
        "fetch_with_meta",
        lambda *_a, **_kw: ([], {"pages_fetched": 0, "truncated": False, "error": ""}),
    )
    hit_report = engine.fetch_weekly_offers(
        stores=["Hit"],
        use_llm_refiner=False,
        cache_images=False,
    )
    assert hit_report["counts"]["Hit"] == 1
    assert "HIT direkt" in hit_report["storeReports"][0]["sourcesUsed"]


class _noop_cm:
    def __enter__(self):
        return None

    def __exit__(self, *_args):
        return False


def test_receipt_sanitization_and_enhance_helpers() -> None:
    from schemas import ReceiptScanResult
    from services.receipt_enhance import sanitize_excluded_note, sanitize_receipt_store

    assert sanitize_receipt_store("Kasse 764, Kassiererin*in 3573", items=[{"name": "GUT&GÜNSTIG Milch"}]) == "Edeka"
    assert sanitize_receipt_store("KUNDE-BILLEG", items=[]) == ""
    assert (
        sanitize_excluded_note(
            "Pfand, Leergut, Tragetaschen, Rabattzeilen und reines Non-Food ausgeschlossen. · Auto-Erkennung: Kassenbon mit Artikeln und Summe"
        )
        == ""
    )

    slip = ReceiptScanResult.model_validate({"store": "KUNDE-BILLEG", "source_label": "KUNDEN-BELEG", "items": []})
    assert slip.is_payment_slip_only is True
    assert slip.store == ""
    assert slip.items == []

    edeka_bon = ReceiptScanResult.model_validate(
        {
            "store": "Kasse 764, Kassiererin*in 3573",
            "source_label": "Kasse 764",
            "excluded_note": "Pfand, Leergut, Tragetaschen, Rabattzeilen und reines Non-Food ausgeschlossen.",
            "items": [
                {"name": "GUT&GÜNSTIG Passata", "price_eur": 1.29, "budget_category": "Kochen"},
                {"name": "Chips Paprika", "price_eur": 1.99, "budget_category": "Snacks"},
            ],
        }
    )
    assert edeka_bon.store == "Edeka"
    assert edeka_bon.source_label == "Edeka"
    assert edeka_bon.excluded_note == ""
    assert edeka_bon.cooking_total_eur == 1.29
    assert edeka_bon.snacks_total_eur == 1.99


def test_per_day_meal_slots_serialization_migration_and_ics(tmp_path) -> None:
    import sqlite3

    from db import calendar_repo, connection
    from services.ical_export import render_ics_feed

    # 1. Legacy DB without day_schedule_type, disabled_slots_json, meal_slots_json migrates cleanly
    db_file = tmp_path / "legacy_cal.db"
    conn = sqlite3.connect(str(db_file))
    conn.row_factory = sqlite3.Row
    conn.execute(
        """
        CREATE TABLE calendar_days (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL DEFAULT 1,
            date_iso TEXT NOT NULL,
            day_mode TEXT NOT NULL DEFAULT 'normal',
            servings INTEGER NOT NULL DEFAULT 1,
            servings_mode TEXT NOT NULL DEFAULT 'cook_fresh_for_n',
            skip_storage_consumption INTEGER NOT NULL DEFAULT 0,
            planned_title TEXT NOT NULL DEFAULT '',
            component_id TEXT NOT NULL DEFAULT '',
            fresh_base TEXT NOT NULL DEFAULT '',
            cook_time TEXT NOT NULL DEFAULT '',
            has_shopping INTEGER NOT NULL DEFAULT 0,
            shopping_store TEXT NOT NULL DEFAULT '',
            shopping_time TEXT NOT NULL DEFAULT '',
            needs_thaw_reminder INTEGER NOT NULL DEFAULT 1,
            note TEXT NOT NULL DEFAULT '',
            updated_at TEXT NOT NULL DEFAULT '',
            UNIQUE(user_id, date_iso)
        )
        """
    )
    conn.execute(
        "INSERT INTO calendar_days (user_id, date_iso, planned_title) VALUES (1, '2026-12-13', 'Altes Gericht')"
    )
    conn.commit()
    connection._migrate_legacy_tables(conn)
    cols = {r[1] for r in conn.execute("PRAGMA table_info(calendar_days)").fetchall()}
    assert {"day_schedule_type", "disabled_slots_json", "meal_slots_json"}.issubset(cols)
    conn.close()

    # 2. Upsert & distinguish omitted disabledSlotIds vs [] vs ["dinner"]
    calendar_repo.upsert_calendar_day(
        "2026-12-14",
        {"dayMode": "normal", "dayScheduleType": "workday", "disabledSlotIds": ["dinner"]},
        db_path=db_file,
    )
    calendar_repo.upsert_calendar_day(
        "2026-12-15",
        {
            "dayMode": "normal",
            "disabledSlotIds": [],
            "mealSlots": [
                {
                    "id": "pslot-1",
                    "slotId": "lunch",
                    "slotType": "lunch",
                    "label": "Mittagessen",
                    "time": "12:30",
                    "title": "Linsensuppe",
                    "prepMinutes": 20,
                },
                {
                    "id": "pslot-2",
                    "slotId": "dinner",
                    "slotType": "dinner",
                    "label": "Abendessen",
                    "time": "18:30",
                    "title": "Pasta Pesto",
                    "prepMinutes": 15,
                },
            ],
        },
        db_path=db_file,
    )
    days = {d["dateIso"]: d for d in calendar_repo.list_calendar_days(db_path=db_file)}
    assert days["2026-12-13"].get("disabledSlotIds") is None
    assert days["2026-12-13"]["plannedTitle"] == "Altes Gericht"
    assert days["2026-12-14"]["dayScheduleType"] == "workday"
    assert days["2026-12-14"]["disabledSlotIds"] == ["dinner"]
    assert days["2026-12-15"]["disabledSlotIds"] == []
    assert len(days["2026-12-15"]["mealSlots"]) == 2

    # 3. serialize_meal_plan_row preserves 0-slot skipped day & plan-level metadata
    serialized = serialize_meal_plan_row(
        {
            "plan_text": "Testwoche",
            "structured": {
                "weekKey": "2026-12-14",
                "weekSummary": "7-Tage-Plan",
                "estimatedTotalEur": 14.5,
                "planDaysCount": 2,
                "planBudgetEur": 30,
                "plannedShoppingList": [
                    {
                        "key": "linsen",
                        "name": "Linsen",
                        "store": "Aldi Süd",
                        "priceEur": 1.49,
                        "quantity": 1,
                        "isOffer": True,
                        "usedInMeals": ["Mo · Abendessen"],
                    }
                ],
                "days": [
                    {
                        "day": "Montag",
                        "dateIso": "2026-12-14",
                        "scheduleType": "workday",
                        "mealTitle": "Pasta",
                        "prepTime": "20 Min.",
                        "estimatedCostEur": 2.5,
                        "disabledSlotIds": ["dinner"],
                        "slots": [
                            {
                                "id": "s1",
                                "slotId": "lunch",
                                "slotType": "lunch",
                                "label": "Mittagessen",
                                "time": "12:30",
                                "title": "Bratreis",
                                "prepMinutes": 15,
                            },
                            {
                                "id": "s2",
                                "slotId": "dinner",
                                "slotType": "dinner",
                                "label": "Abendessen",
                                "time": "18:30",
                                "title": "Pasta",
                                "prepMinutes": 20,
                            },
                        ],
                    },
                    {
                        "day": "Dienstag",
                        "dateIso": "2026-12-15",
                        "mealTitle": "",
                        "prepTime": "",
                        "storeHint": "",
                        "estimatedCostEur": 0.0,
                        "disabledSlotIds": ["breakfast", "lunch", "dinner"],
                        "slots": [],
                    },
                ],
            },
        },
        week_key="2026-12-14",
        today=date(2026, 12, 14),
    )
    assert serialized["planBudgetEur"] == 30
    assert serialized["plannedShoppingList"][0]["key"] == "linsen"
    assert serialized["days"][0]["disabledSlotIds"] == ["dinner"]
    assert serialized["days"][1]["mealTitle"] == ""
    assert serialized["days"][1]["slots"] == []

    # 4. render_ics_feed omits disabledSlotIds (Montag dinner skipped, Dienstag 0 slots skipped)
    ics = render_ics_feed(
        [{"dateIso": "2026-12-14", "disabledSlotIds": ["dinner"], "servings": 1}],
        [],
        meal_plan_days=serialized["days"],
    )
    assert "Mittagessen: Bratreis" in ics
    assert "Abendessen: Pasta" not in ics
    assert "Noch offen" not in ics


def test_wikipedia_person_filter_and_studio_photo_serialization() -> None:
    assert is_wikipedia_person_or_disambiguation(
        "Reginald Bacon",
        "Sir Reginald Bacon (1863–1947) was a British admiral.",
        {},
    )
    assert is_wikipedia_person_or_disambiguation(
        "Roger Bacon",
        "Roger Bacon (* 1219; † um 1292) war ein englischer Philosoph.",
        {},
    )
    assert is_wikipedia_person_or_disambiguation(
        "Bacon",
        "Bacon steht für:",
        {"disambiguation": ""},
    )
    assert not is_wikipedia_person_or_disambiguation(
        "Frühstücksspeck",
        "Frühstücksspeck (Bacon) ist gepökelter und geräucherter Schweinebauch.",
        {},
    )

    row = serialize_inventory_row(
        {
            "id": 7,
            "name": "Müller Bacon",
            "quantity": 1,
            "amount": "150 g",
            "category": "Kühlung",
            "status": "🟡 Bald (diese Woche)",
            "shelf_life_days": 14,
            "expires_at": "2026-12-20",
            "image_url": "/product-photos/meat_pack.jpg",
            "added_at": "2026-12-14",
        },
        icon_key="meat",
        confined_image=False,
        photo_verified=True,
    )
    assert row["customImageDataUrl"] == "/product-photos/meat_pack.jpg"

    traversal_row = serialize_inventory_row(
        {
            "id": 8,
            "name": "Bad",
            "image_url": "/product-photos/../etc/passwd",
        },
        icon_key="generic",
        confined_image=False,
        photo_verified=False,
    )
    assert "customImageDataUrl" not in traversal_row


def test_slot_source_url_sanitization_and_shelf_stable_open_items(tmp_path) -> None:
    from db import calendar_repo, inventory_repo
    from db.connection import get_connection, init_db
    from services.expiry_notifier import build_expiry_digest
    from services.ical_export import render_ics_feed

    db_file = tmp_path / "hardening.db"
    init_db(db_file, force=True)
    with get_connection(db_file) as conn:
        conn.execute(
            "INSERT INTO users (id, username, display_name, password_hash, role, is_active, created_at) "
            "VALUES (1, 'alice', 'Alice', 'x', 'admin', 1, '2026-12-14')"
        )

    # 1. Unsafe slot sourceUrl schemes are stripped from meal plans, calendar days, and iCal output
    plan = serialize_meal_plan_row(
        {
            "structured": {
                "days": [
                    {
                        "day": "Montag",
                        "dateIso": "2026-12-14",
                        "mealTitle": "Pasta",
                        "slots": [
                            {
                                "id": "s1",
                                "slotId": "dinner",
                                "slotType": "dinner",
                                "label": "Abendessen",
                                "time": "18:30",
                                "title": "Pasta",
                                "sourceUrl": "javascript:alert(1)",
                            },
                            {
                                "id": "s2",
                                "slotId": "lunch",
                                "slotType": "lunch",
                                "label": "Mittagessen",
                                "time": "12:30",
                                "title": "Suppe",
                                "sourceUrl": "https://example.com/suppe",
                            },
                        ],
                    }
                ]
            }
        },
        week_key="2026-W51",
    )
    assert "sourceUrl" not in plan["days"][0]["slots"][0]
    assert plan["days"][0]["slots"][1]["sourceUrl"] == "https://example.com/suppe"

    saved_day = calendar_repo.upsert_calendar_day(
        "2026-12-14",
        {
            "dayMode": "normal",
            "mealSlots": [
                {
                    "id": "c1",
                    "slotId": "dinner",
                    "slotType": "dinner",
                    "label": "Abendessen",
                    "time": "18:30",
                    "title": "Ramen",
                    "sourceUrl": "data:text/html,<script>alert(1)</script>",
                }
            ],
        },
        db_path=db_file,
    )
    assert "sourceUrl" not in saved_day["mealSlots"][0]

    ics_out = render_ics_feed(
        [],
        [],
        meal_plan_days=[
            {
                "dateIso": "2026-12-14",
                "servings": 2,
                "slots": [
                    {
                        "slotId": "dinner",
                        "label": "Abendessen",
                        "time": "18:30",
                        "title": "Test",
                        "sourceUrl": "javascript:alert(1)",
                    }
                ],
            }
        ],
    )
    assert "javascript:" not in ics_out

    # 2. Opened soy sauce & opened dry noodle box never become Kritisch or appear in expiry digest
    soy_id = inventory_repo.add_inventory_item(
        "Kikkoman Sojasauce",
        amount="250 ml",
        category="Asia / Spezial",
        shelf_life_days=365,
        db_path=db_file,
    )
    pasta_id = inventory_repo.add_inventory_item(
        "Barilla Spaghetti Nudelbox",
        amount="500 g",
        category="Trocken & Konserven",
        shelf_life_days=365,
        db_path=db_file,
    )
    spinach_id = inventory_repo.add_inventory_item(
        "Babyspinat",
        amount="125 g",
        category="Frisch & Gemüse",
        shelf_life_days=1,
        db_path=db_file,
    )
    inventory_repo.mark_item_opened(soy_id, db_path=db_file)
    inventory_repo.mark_item_opened(pasta_id, db_path=db_file)
    inventory_repo.refresh_freshness_statuses(db_path=db_file)

    rows = {int(r["id"]): r for r in inventory_repo.list_inventory(db_path=db_file)}
    assert "Vorrat" in rows[soy_id]["status"]
    assert "Vorrat" in rows[pasta_id]["status"]
    assert "Kritisch" in rows[spinach_id]["status"]

    soy_ui = serialize_inventory_row(
        {**rows[soy_id], "status": "🔴 Kritisch (1-2 Tage)"},
        icon_key="sauce_bottle",
        confined_image=False,
        photo_verified=False,
    )
    assert soy_ui["status"] == "Vorrat (haltbar)"

    digest = build_expiry_digest(db_path=db_file)
    joined_digest = digest["message"]
    assert "Babyspinat" in joined_digest
    assert "Sojasauce" not in joined_digest
    assert "Spaghetti" not in joined_digest


def test_planner_engine_ingredient_matching_and_plan_metadata_serialization() -> None:
    from services.planner_engine import _food_text_matches, _match_offer_ingredient, _match_pantry_ingredient

    assert not _food_text_matches("Kartoffeln", "Pfanni Kartoffelpüree Das Komplette")
    assert not _food_text_matches("Rote Linsen", "Sun Snacks Linsenchips")
    assert not _food_text_matches("Spinat", "All Seasons Rahmspinat")
    assert not _food_text_matches("Spaghetti", "Reispapier")
    assert not _food_text_matches("Spaghetti", "Instant-Nudeln NISSIN")
    assert not _food_text_matches("Reis", "Reispapier")
    assert not _food_text_matches("Lauch", "Knoblauch")
    assert _food_text_matches("Pasta", "De Cecco Conchiglioni")
    assert _food_text_matches("Spinat", "Frischer Babyspinat")

    inv = [
        {"id": 1, "name": "Reispapier", "quantity": 1, "status": "🟢 Vorrat (haltbar)"},
        {"id": 2, "name": "Instant-Nudeln NISSIN", "quantity": 1, "status": "🟢 Vorrat (haltbar)"},
        {"id": 3, "name": "Pfanni Kartoffelpüree", "quantity": 1, "status": "🟢 Vorrat (haltbar)"},
    ]
    assert _match_pantry_ingredient("Reis", inv) is None
    assert _match_pantry_ingredient("Spaghetti", inv) is None
    assert _match_pantry_ingredient("Kartoffeln", inv) is None
    assert _match_offer_ingredient("Rote Linsen", [{"product": "Sun Snacks Linsenchips", "price": 0.99}]) is None

    meta_plan = serialize_meal_plan_row(
        {
            "structured": {
                "weekKey": "2026-W50",
                "reviewStatus": "confirmed",
                "confirmedAt": "2026-12-14T10:00:00Z",
                "skippedBuyKeys": ["hafermilch"],
                "mustIncludePantryIds": ["p-spinach"],
                "unschedulablePantryIds": ["p-iceberg", "p-iceberg", ""],
                "planningStrategy": "budget_pantry",
                "offerOverrides": {"linsen": {"store": "Penny", "priceEur": 0.99}},
                "days": [
                    {
                        "day": "Montag",
                        "dateIso": "2026-12-14",
                        "mealTitle": "Pasta",
                        "slots": [],
                    }
                ],
            }
        },
        week_key="2026-W50",
        today=date(2026, 12, 14),
    )
    assert meta_plan["reviewStatus"] == "confirmed"
    assert meta_plan["confirmedAt"] == "2026-12-14T10:00:00Z"
    assert meta_plan["skippedBuyKeys"] == ["hafermilch"]
    assert meta_plan["mustIncludePantryIds"] == ["p-spinach"]
    assert meta_plan["unschedulablePantryIds"] == ["p-iceberg"]
    assert meta_plan["planningStrategy"] == "budget_pantry"
    assert meta_plan["offerOverrides"]["linsen"]["store"] == "Penny"


def test_migration_shopping_trips_and_sanitizers(tmp_path) -> None:
    import sqlite3
    from pathlib import Path

    from db import offers_repo
    from db.connection import init_db
    from server_helpers import (
        sanitize_favorite_dishes,
        sanitize_shopping_schedule,
        serialize_shopping_row,
    )

    sched = sanitize_shopping_schedule(
        {
            "mode": "twice_weekly",
            "preferredWeekdays": ["2", "5", "9", "2"],
            "customTripDates": ["2026-12-18", "invalid", "2026-12-15"],
        }
    )
    assert sched == {
        "mode": "twice_weekly",
        "preferredWeekdays": ["2", "5"],
        "customTripDates": ["2026-12-15", "2026-12-18"],
    }

    favs = sanitize_favorite_dishes(
        [
            {
                "id": "fav-1",
                "title": "TK-Pizza Margherita",
                "isQuickOrFrozen": True,
                "prepMinutes": 15,
                "preferredSlotType": "dinner",
                "ingredients": [{"name": "Rucola", "amount": "30 g"}],
            },
            {"title": ""},
        ]
    )
    assert len(favs) == 1
    assert favs[0]["isQuickOrFrozen"] is True
    assert favs[0]["preferredSlotType"] == "dinner"
    assert favs[0]["ingredients"] == [{"name": "Rucola", "amount": "30 g"}]

    plan_with_trips = serialize_meal_plan_row(
        {
            "structured": {
                "weekKey": "2026-W51",
                "shoppingSchedule": {"mode": "auto_fresh", "preferredWeekdays": ["1", "4"]},
                "shoppingTrips": [{"id": "trip-1", "tripIndex": 1, "dateIso": "2026-12-14", "label": "Einkauf 1"}],
                "days": [{"day": "Montag", "dateIso": "2026-12-14", "mealTitle": "Pasta", "slots": []}],
            }
        },
        week_key="2026-W51",
        today=date(2026, 12, 14),
    )
    assert plan_with_trips["shoppingSchedule"] == {"mode": "auto_fresh", "preferredWeekdays": ["1", "4"]}
    assert plan_with_trips["shoppingTrips"][0]["id"] == "trip-1"

    legacy_db = Path(tmp_path) / "legacy.db"
    conn = sqlite3.connect(legacy_db)
    conn.execute(
        """
        CREATE TABLE shopping_list (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL DEFAULT 1,
            item TEXT NOT NULL,
            base_item TEXT NOT NULL DEFAULT '',
            store TEXT NOT NULL DEFAULT 'Beliebig',
            category TEXT NOT NULL DEFAULT 'Trocken & Konserven',
            offer_store TEXT NOT NULL DEFAULT '',
            offer_product TEXT NOT NULL DEFAULT '',
            offer_price REAL NOT NULL DEFAULT 0.0,
            priority TEXT NOT NULL DEFAULT '',
            note TEXT NOT NULL DEFAULT '',
            image_url TEXT NOT NULL DEFAULT '',
            checked INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        )
        """
    )
    conn.execute(
        "INSERT INTO shopping_list (user_id, item, store, created_at) VALUES (1, 'Alte Hafermilch', 'Rewe', '2026-12-10')"
    )
    conn.commit()
    conn.close()

    init_db(db_path=legacy_db)
    offers_repo.add_shopping_item(
        "Frischer Babyspinat",
        db_path=legacy_db,
        user_id=1,
        store="Aldi Süd",
        category="Obst & Gemüse",
        offer_store="Aldi Süd",
        offer_product="Bio Babyspinat 125g",
        offer_price=1.29,
        planned_buy_date="2026-12-17",
        planned_buy_label="Einkauf 2 · Do 17.12.",
    )
    rows = offers_repo.list_shopping_list(db_path=legacy_db, user_id=1)
    serialized = [serialize_shopping_row(r) for r in rows]
    by_item = {row["item"]: row for row in serialized}
    assert "Alte Hafermilch" in by_item
    spinat = by_item["Frischer Babyspinat"]
    assert spinat["offerProduct"] == "Bio Babyspinat 125g"
    assert spinat["plannedBuyDate"] == "2026-12-17"
    assert spinat["plannedBuyLabel"] == "Einkauf 2 · Do 17.12."


def test_scanner_vision_json_and_gamma_hardening() -> None:
    import json
    from unittest.mock import patch

    import httpx

    from services import local_llm
    from services.receipt_enhance import _GAMMA_LUT

    # 1. _GAMMA_LUT preserves dark ink for mid-gray thermal pixels while whitening paper >= 230
    assert _GAMMA_LUT[230] == 255
    assert _GAMMA_LUT[95] == 25
    assert _GAMMA_LUT[150] <= 90
    assert _GAMMA_LUT[180] <= 135

    # 2. extract_json_payload strips <think> blocks and repairs trailing commas
    raw = '<think>internal reasoning</think>```json\n{"store": "Edeka", "items": [{"name": "Milch", "price_eur": 1.19,},],}\n```'
    parsed = local_llm.extract_json_payload(raw)
    assert parsed["store"] == "Edeka"
    assert parsed["items"][0]["name"] == "Milch"

    # 3. ollama_chat_text sends think=False when expect_json=True and retries without think on HTTP 400
    seen_payloads: list[dict[str, object]] = []

    class FakeStreamResponse:
        def __init__(self, status_code: int, lines: list[str]) -> None:
            self.status_code = status_code
            self._lines = lines

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def raise_for_status(self) -> None:
            if self.status_code >= 400:
                req = httpx.Request("POST", "http://127.0.0.1:11434/api/chat")
                resp = httpx.Response(self.status_code, request=req)
                raise httpx.HTTPStatusError("HTTP error", request=req, response=resp)

        def iter_lines(self):
            return iter(self._lines)

    class FakeClient:
        def __init__(self, **_kw) -> None:
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

        def stream(self, _method: str, _url: str, *, json: dict[str, object]):
            seen_payloads.append(dict(json))
            if len(seen_payloads) == 1:
                return FakeStreamResponse(400, [])
            return FakeStreamResponse(
                200,
                [
                    '{"message":{"content":"{\\"ok\\":true}"},"done":false}',
                    '{"message":{"content":""},"done":true}',
                ],
            )

    class DummySlot:
        lane = "vram"
        previous_model = ""

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

    with (
        patch.object(local_llm, "acquire_llm_slot", return_value=DummySlot()),
        patch.object(httpx, "Client", FakeClient),
    ):
        out = local_llm.ollama_chat_text(
            [{"role": "user", "content": "test"}],
            model="ollama/sparkueche-scanner",
            expect_json=True,
            num_ctx=4096,
        )

    assert len(seen_payloads) == 2
    assert seen_payloads[0].get("think") is False
    assert "think" not in seen_payloads[1]
    assert json.loads(out) == {"ok": True}


def test_render_ics_feed_valarm_and_scoped_expiry() -> None:
    from services.ical_export import render_ics_feed

    days = [
        {
            "dateIso": "2026-12-12",
            "dayMode": "batch",
            "servings": 2,
            "plannedTitle": "Chili sin Carne",
            "componentId": "comp-1",
            "hasShopping": True,
            "shoppingStore": "Aldi Süd",
            "shoppingTime": "17:00",
            "needsThawReminder": True,
        }
    ]
    comps = [
        {
            "id": "comp-1",
            "name": "Curry-Basis",
            "storage": "freezer",
            "containerVolumeMl": 500,
        }
    ]
    inv = [
        {"name": "Babyspinat", "category": "Obst & Gemüse", "expires_at": "2026-12-13"},
        {"name": "Frischkäse", "category": "Kühlung & Milchprodukte", "expires_at": "2026-12-13"},
        {"name": "Salz", "category": "Gewürze & Öl", "expires_at": "2026-12-13"},
    ]

    ics = render_ics_feed(
        days,
        comps,
        scope="shopping_thaw",
        inventory_items=inv,
        include_alarms=True,
        include_expiry=True,
        today_iso="2026-12-11",
    )
    assert "X-WR-CALNAME:SparKüche · Wichtiges" in ics
    assert "TRIGGER:-PT1H" in ics
    assert "TRIGGER:PT0M" in ics
    assert "Bald verbrauchen (2): Babyspinat\\, Frischkäse" in ics
    assert "Salz" not in ics
    assert "Chili sin Carne" not in ics

    cook_only = render_ics_feed(
        days,
        comps,
        scope="cooking_only",
        inventory_items=inv,
        include_alarms=True,
        include_expiry=True,
        include_cook_alarms=False,
        today_iso="2026-12-11",
    )
    assert "Chili sin Carne" in cook_only
    assert "Einkaufen:" not in cook_only
    assert "BEGIN:VALARM" not in cook_only

