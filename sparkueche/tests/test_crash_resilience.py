"""Tests für Crash-Handling, DB-Retry/Health, Job-Pruning und PDF-Schutz."""

from __future__ import annotations

import sqlite3
import time
import zlib
from pathlib import Path

import pytest

from db.connection import check_db_health, get_connection, init_db, reset_schema_cache, run_with_db_retry
from services.bg_jobs import get_job_status, submit_background_job
from services.job_progress import _MAX_FINISHED_JOBS, JobProgressRegistry
from services.receipt_ocr import extract_text_from_pdf_bytes


def test_run_with_db_retry_recovers_from_transient_locked_error() -> None:
    attempts = {"n": 0}

    def _flaky() -> str:
        attempts["n"] += 1
        if attempts["n"] < 3:
            raise sqlite3.OperationalError("database is locked")
        return "ok"

    assert run_with_db_retry(_flaky, retries=4, base_delay_s=0.005) == "ok"
    assert attempts["n"] == 3

    with pytest.raises(sqlite3.OperationalError):
        run_with_db_retry(lambda: (_ for _ in ()).throw(sqlite3.OperationalError("no such table: foo")), retries=3)


def test_check_db_health_and_safe_rollback(tmp_path: Path) -> None:
    reset_schema_cache()
    db_file = tmp_path / "crash_health.db"
    init_db(db_file, force=True)
    assert check_db_health(db_file) is True

    with pytest.raises(RuntimeError, match="boom"):
        with get_connection(db_file) as conn:
            conn.close()
            raise RuntimeError("boom")

    assert check_db_health(tmp_path / "missing_dir" / "bad\x00path.db") is False


def test_job_progress_registry_prunes_finished_jobs() -> None:
    reg = JobProgressRegistry()
    for i in range(_MAX_FINISHED_JOBS + 15):
        jid = f"job-{i}"
        reg.start(jid, f"Task {i}")
        reg.finish(jid)

    remaining = [jid for jid in (f"job-{i}" for i in range(_MAX_FINISHED_JOBS + 15)) if reg.get(jid) is not None]
    assert len(remaining) == _MAX_FINISHED_JOBS


def test_submit_background_job_marks_error_on_crash() -> None:
    def _crashing_job(progress_cb, cancel_check) -> None:
        progress_cb("Starte")
        assert cancel_check() is False
        raise RuntimeError("unerwarteter Absturz")

    job_id = submit_background_job("CrashTest", _crashing_job)
    deadline = time.monotonic() + 2.0
    status = None
    while time.monotonic() < deadline:
        status = get_job_status(job_id)
        if status and status.get("done"):
            break
        time.sleep(0.02)

    assert status is not None
    assert status["done"] is True
    assert status["phase"] == "error"
    assert "unerwarteter Absturz" in status["error"]


def test_extract_text_from_pdf_bytes_handles_zlib_streams_safely() -> None:
    content = zlib.compress(b"BT (REWE Markt) Tj (Milch 1,29) Tj ET")
    fake_pdf = b"%PDF-1.4\n1 0 obj\n<< /Length " + str(len(content)).encode() + b" >>\nstream\n" + content + b"\nendstream\n%%EOF"
    extracted = extract_text_from_pdf_bytes(fake_pdf)
    assert "REWE" in extracted or "Milch" in extracted


def test_has_receipt_text_cues_distinguishes_receipts_from_product_labels() -> None:
    from services.receipt_ocr import has_receipt_text_cues

    assert has_receipt_text_cues("EDEKA Markt\nVollmilch\nSUMME EUR\nMwSt 7%") is True
    assert has_receipt_text_cues("Tomatenmark 0,89 A\nButter 1,99 A") is True
    assert has_receipt_text_cues("ZEWA Wisch & Weg\nSaugstarke Küchentücher") is False
    assert has_receipt_text_cues("Barilla Spaghetti Nr. 5\n500 g") is False


def test_scan_auto_routes_cued_receipt_without_classify_or_product_fallback(monkeypatch) -> None:
    from schemas import ReceiptScanResult, ScannedFoodItem
    from services import local_llm, receipt_enhance, receipt_ocr

    client = local_llm.LocalKitchenClient()
    called = {"classify": 0, "products": 0, "receipt": 0}

    monkeypatch.setattr(receipt_enhance, "prepare_receipt_images", lambda imgs, **kw: list(imgs))
    monkeypatch.setattr(
        receipt_ocr,
        "run_ocr_receipt_with_cues",
        lambda imgs, **kw: (None, None, "EDEKA\nVollmilch\nSUMME", True),
    )
    monkeypatch.setattr(client, "_ensure_vision_ram_guard", lambda *a, **kw: None)

    def _boom_classify(*a, **kw):
        called["classify"] += 1
        raise AssertionError("classify_scan should not be called when receipt cues exist")

    def _boom_products(*a, **kw):
        called["products"] += 1
        raise AssertionError("scan_products should not be called for a receipt")

    def _ok_receipt(*a, **kw):
        called["receipt"] += 1
        return ReceiptScanResult(
            store="Edeka",
            source_label="Edeka",
            items=[ScannedFoodItem(name="Vollmilch", quantity=1.0, amount="1 l", price_eur=1.19)],
            cooking_total_eur=1.19,
        )

    monkeypatch.setattr(client, "classify_scan", _boom_classify)
    monkeypatch.setattr(client, "scan_products", _boom_products)
    monkeypatch.setattr(client, "scan_receipt", _ok_receipt)

    detected_type, res, _, store = client.scan_auto([b"fake-img"], hint_store="", allow_vision=True)
    assert detected_type == "receipt"
    assert store == "Edeka"
    assert len(res.items) == 1
    assert called == {"classify": 0, "products": 0, "receipt": 1}


def test_classify_scan_does_not_silently_default_to_product_on_error(monkeypatch) -> None:
    from services import local_llm

    client = local_llm.LocalKitchenClient()
    monkeypatch.setattr(client, "_ensure_vision_ram_guard", lambda *a, **kw: None)
    monkeypatch.setattr(local_llm, "prepare_image_base64", lambda *a, **kw: "AAAA")
    monkeypatch.setattr(
        client,
        "_run_schema",
        lambda *a, **kw: (_ for _ in ()).throw(RuntimeError("Ollama JSON Timeout")),
    )

    with pytest.raises(RuntimeError, match="Ollama JSON Timeout"):
        client.classify_scan([b"img"])


def test_unload_other_ollama_models_evicts_competing_models(monkeypatch) -> None:
    import httpx

    from services import local_llm

    unloaded: list[str] = []

    class _FakeResp:
        status_code = 200

        def json(self) -> dict[str, object]:
            return {"models": [{"name": "qwen3:8b"}, {"name": "sparkueche-scanner:latest"}]}

    monkeypatch.setattr(httpx, "get", lambda *a, **kw: _FakeResp())
    monkeypatch.setattr(local_llm, "_unload_model_best_effort", lambda _url, name: unloaded.append(name))

    local_llm._unload_other_ollama_models("http://127.0.0.1:11434", "sparkueche-scanner:latest")
    assert unloaded == ["qwen3:8b"]


def test_parse_german_receipt_text_handles_unspaced_tax_flags_euro_and_spaced_decimals() -> None:
    from services.receipt_ocr import parse_german_receipt_text

    raw = "\n".join(
        [
            "REWE Markt GmbH",
            "JA! Vollmilch 3,5% 1,19A",
            "Bio Bananen 2,49 € *",
            "Kerrygold Butter 1, 29 B",
            "SUMME EUR 4,97",
        ]
    )
    parsed = parse_german_receipt_text(raw, engine="tesseract_deu")
    assert parsed["store"] == "Rewe"
    assert len(parsed["items"]) == 3
    assert [it["price_eur"] for it in parsed["items"]] == [1.19, 2.49, 1.29]


def test_scan_auto_and_scan_receipt_retry_unenhanced_images_when_vision_disabled(monkeypatch) -> None:
    from services import local_llm, receipt_enhance, receipt_ocr
    from services.local_llm import LLMOverloadError

    client = local_llm.LocalKitchenClient()
    monkeypatch.setattr(
        client,
        "_ensure_vision_ram_guard",
        lambda *_a, **_kw: (_ for _ in ()).throw(LLMOverloadError("Vision deaktiviert", status_code=503)),
    )
    monkeypatch.setattr(receipt_enhance, "prepare_receipt_images", lambda _imgs, **_kw: [b"enhanced-blank"])

    def _mock_ocr(imgs, **_kw):
        if imgs == [b"raw-readable"]:
            hit = {
                "store": "Edeka",
                "source_label": "Edeka",
                "is_payment_slip_only": False,
                "items": [{"name": "Haferdrink", "quantity": 1.0, "amount": "1 l", "price_eur": 1.49}],
                "cooking_total_eur": 1.49,
                "snacks_total_eur": 0.0,
                "other_food_total_eur": 0.0,
                "excluded_note": "",
                "engine": "tesseract_deu",
            }
            return None, hit, "EDEKA\nHaferdrink 1,49A", True
        return None, None, "EDEKA", True

    monkeypatch.setattr(receipt_ocr, "run_ocr_receipt_with_cues", _mock_ocr)
    monkeypatch.setattr(
        receipt_ocr,
        "run_ocr_receipt_with_fallback",
        lambda imgs, **kw: _mock_ocr(imgs, **kw)[:2],
    )

    detected_type, auto_res, _, store = client.scan_auto([b"raw-readable"], hint_store="", allow_vision=True)
    assert detected_type == "receipt"
    assert store == "Edeka"
    assert len(auto_res.items) == 1

    receipt_res = client.scan_receipt([b"raw-readable"], hint_store="", allow_vision=False)
    assert len(receipt_res.items) == 1
    assert receipt_res.items[0].price_eur == 1.49


def test_parse_german_receipt_text_handles_dropped_comma_with_tax_flag_and_glued_summeeur() -> None:
    from services.receipt_ocr import parse_german_receipt_text

    ocr_out = "REWEMarkt\n\nVollmilch 119 A\nBananen 1.9 A\nWasser 500\nSUMMEEUR2.68\n"
    parsed = parse_german_receipt_text(ocr_out, engine="tesseract_deu")
    assert parsed["store"] == "Rewe"
    assert parsed["printed_total_eur"] == 2.68
    assert len(parsed["items"]) == 2
    assert [it["price_eur"] for it in parsed["items"]] == [1.19, 1.9]


def test_vision_ram_guard_uses_host_ram_and_respects_relaxed_floor(monkeypatch) -> None:
    from services import local_llm

    monkeypatch.setenv("SPARKUECHE_VISION_SCAN_ENABLED", "1")
    monkeypatch.setenv("SPARKUECHE_VISION_MIN_RAM_MB", "512")
    monkeypatch.setattr(local_llm, "get_available_ram_mb", lambda: 2048.0)

    client = local_llm.LocalKitchenClient()
    client._ensure_vision_ram_guard("Kassenbon-Vision")

    monkeypatch.setenv("SPARKUECHE_VISION_MIN_RAM_MB", "0")
    monkeypatch.setattr(local_llm, "get_available_ram_mb", lambda: 128.0)
    client._ensure_vision_ram_guard("Kassenbon-Vision")


def test_long_receipt_with_girocard_footer_is_not_flagged_payment_slip_and_allows_vision_fallback(monkeypatch) -> None:
    from services import receipt_ocr

    long_receipt = "\n".join(
        [
            "REWE Markt GmbH",
            *[f"Unleserliche Bonzeile Nummer {idx + 1} mit langem Text" for idx in range(25)],
            "SUMME EUR 24,50",
            "MwSt A 7% 1,60",
            "GIROCARD KONTAKTLOS",
            "TERMINAL-ID 54120091",
        ]
    )
    assert len(long_receipt) > 850
    parsed = receipt_ocr.parse_german_receipt_text(long_receipt, engine="tesseract_deu")
    assert parsed["items"] == []
    assert parsed["is_payment_slip_only"] is False
    assert parsed["printed_total_eur"] == 24.5

    monkeypatch.setattr(
        receipt_ocr,
        "extract_text_via_local_ocr",
        lambda _imgs: (long_receipt, "tesseract_deu"),
    )
    confident, partial, _raw, cued = receipt_ocr.run_ocr_receipt_with_cues([b"fake"])
    assert confident is None
    assert partial is not None
    assert cued is True


def test_parse_german_receipt_text_pairs_split_price_lines_and_strips_ocr_tax_digit() -> None:
    from services.receipt_ocr import parse_german_receipt_text

    ocr_split = "\n".join(
        [
            "EDEKA Markt",
            "JA! Vollmilch 1L",
            "1,19 8",
            "Barilla Spaghetti 500g",
            "1,79 A",
            "SUMME EUR 2,98",
        ]
    )
    parsed = parse_german_receipt_text(ocr_split, engine="tesseract_deu")
    assert parsed["store"] == "Edeka"
    assert len(parsed["items"]) == 2
    assert parsed["items"][0]["price_eur"] == 1.19
    assert parsed["items"][1]["price_eur"] == 1.79


def test_split_tall_receipt_and_prepare_unenhanced_tiles() -> None:
    import io

    from PIL import Image

    from services.receipt_enhance import prepare_receipt_images, split_tall_receipt

    buf = io.BytesIO()
    img = Image.new("RGB", (1400, 4200), (240, 244, 248))
    img.save(buf, format="JPEG", quality=85)
    raw_bytes = buf.getvalue()

    strips = split_tall_receipt(img)
    assert 2 <= len(strips) <= 5
    for s in strips:
        if s is not img:
            s.close()
    img.close()

    natural_tiles = prepare_receipt_images([raw_bytes], max_side=1280, quality=86, max_total_frames=5, enhance=False)
    assert 2 <= len(natural_tiles) <= 5
    with Image.open(io.BytesIO(natural_tiles[0])) as tile0:
        assert tile0.width == 1280


def test_sanitize_amount_label_rejects_receipt_price_with_tax_letter() -> None:
    from db.inventory_repo import sanitize_amount_label

    assert sanitize_amount_label("2.59 A", "Nasi Reis 1kg") == "1 kg"
    assert sanitize_amount_label("1 x 6.99 B", "Dashi Kombu 113g") == "113 g"
    assert sanitize_amount_label("1.78", "Mozzarella 200g") == "200 g"


def test_sparse_closeup_ocr_forces_low_confidence_and_vision_fallback(monkeypatch) -> None:
    from services import receipt_ocr

    sparse_text = "\n".join(
        [
            "EDEKA Center",
            "Vollmilch 1L 1,19 A",
            "Unleserlich 1 ohne Preis",
            "Unleserlich 2 ohne Preis",
            "Unleserlich 3 ohne Preis",
            "Unleserlich 4 ohne Preis",
            "Unleserlich 5 ohne Preis",
            "Unleserlich 6 ohne Preis",
            "Unleserlich 7 ohne Preis",
            "Unleserlich 8 ohne Preis",
            "Bio Bananen 1,99 A",
        ]
    )
    parsed = receipt_ocr.parse_german_receipt_text(sparse_text, engine="tesseract_deu")
    assert len(parsed["items"]) == 2
    assert parsed["confidence"] == "low"

    monkeypatch.setattr(receipt_ocr, "extract_text_via_local_ocr", lambda _imgs: (sparse_text, "tesseract_deu"))
    confident, partial, raw_out, cued = receipt_ocr.run_ocr_receipt_with_cues([b"fake-closeup"])
    assert confident is None
    assert partial is not None
    assert "Vollmilch" in raw_out
    assert cued is True


def test_extract_rapidocr_boxes_supports_v3_and_legacy_outputs() -> None:
    from types import SimpleNamespace

    from services.receipt_ocr import _extract_rapidocr_boxes

    v3_out = SimpleNamespace(
        boxes=[[[10, 20], [120, 20], [120, 42], [10, 42]], [[200, 22], [260, 22], [260, 44], [200, 44]]],
        txts=("JA! Vollmilch 1L", "1,19 A"),
    )
    parsed_v3 = _extract_rapidocr_boxes(v3_out)
    assert len(parsed_v3) == 2
    assert parsed_v3[0][1] == "JA! Vollmilch 1L"
    assert parsed_v3[1][1] == "1,19 A"

    legacy_out = [([[10, 20], [120, 20], [120, 42], [10, 42]], "Butter 250g", 0.96)]
    parsed_legacy = _extract_rapidocr_boxes(legacy_out)
    assert parsed_legacy[0][1] == "Butter 250g"


def test_scan_receipt_uses_highres_natural_tiles_ocr_grounding_and_overlap_dedup(monkeypatch) -> None:
    from schemas import ReceiptScanResult, ScannedFoodItem
    from services import local_llm, receipt_enhance, receipt_ocr

    client = local_llm.LocalKitchenClient()
    monkeypatch.setattr(client, "_ensure_vision_ram_guard", lambda *a, **kw: None)

    encode_calls: list[tuple[bytes, int, int]] = []
    prompt_messages: list[list[dict[str, object]]] = []
    ctx_seen: list[int] = []

    def _fake_prep(imgs, **kw):
        if kw.get("enhance") is False:
            return [b"raw-tile-1", b"raw-tile-2"]
        return [b"enh-tile-1", b"enh-tile-2"]

    monkeypatch.setattr(receipt_enhance, "prepare_receipt_images", _fake_prep)
    monkeypatch.setattr(
        receipt_ocr,
        "run_ocr_receipt_with_cues",
        lambda _imgs, **_kw: (
            None,
            None,
            "EDEKA Markt\nVollmilch 1L 1,19 A\nPassierte Tomaten 0,89 A\nZeilen mit unklarem Text",
            True,
        ),
    )

    def _fake_b64(blob, max_side=896, quality=78):
        encode_calls.append((blob, max_side, quality))
        return "B64"

    monkeypatch.setattr(local_llm, "prepare_image_base64", _fake_b64)

    def _fake_run_schema(_schema, messages, **kw):
        prompt_messages.append(list(messages))
        ctx_seen.append(int(kw.get("num_ctx") or 0))
        if len(prompt_messages) == 1:
            return ReceiptScanResult(
                store="Edeka",
                source_label="Edeka",
                items=[
                    ScannedFoodItem(name="Vollmilch", quantity=1.0, amount="1 l", price_eur=1.19),
                    ScannedFoodItem(name="Instant Nudeln", quantity=1.0, amount="100 g", price_eur=0.84),
                    ScannedFoodItem(name="Instant Nudeln", quantity=1.0, amount="100 g", price_eur=0.84),
                    ScannedFoodItem(name="Passierte Tomaten", quantity=1.0, amount="500 g", price_eur=0.89),
                ],
                cooking_total_eur=3.76,
            )
        return ReceiptScanResult(
            store="Edeka",
            source_label="Edeka",
            items=[
                ScannedFoodItem(name="Passierte Tomaten", quantity=1.0, amount="500 g", price_eur=0.89),
                ScannedFoodItem(name="Basmatireis", quantity=1.0, amount="1 kg", price_eur=2.29),
            ],
            cooking_total_eur=3.18,
        )

    monkeypatch.setattr(client, "_run_schema", _fake_run_schema)

    res = client.scan_receipt([b"input-photo"], allow_vision=True)
    assert encode_calls == [(b"raw-tile-1", 1280, 85), (b"raw-tile-2", 1280, 85)]
    assert ctx_seen == [4096, 4096]
    assert "OCR-Rohtext als Lesehilfe" in str(prompt_messages[0][1]["content"])
    # Overlap-Duplikat ("Passierte Tomaten") entfernt, aber doppelte Nudeln im selben Streifen behalten
    assert len(res.items) == 5
    assert round(res.cooking_total_eur, 2) == 6.05


def test_tesseract_tsv_stitching_and_rapidocr_low_score_fallback(monkeypatch) -> None:
    from services import receipt_ocr

    tsv = "\n".join(
        [
            "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
            "5\t1\t1\t1\t1\t1\t30\t40\t90\t22\t95\tEDEKA",
            "5\t1\t1\t1\t2\t1\t30\t90\t120\t24\t92\tVollmilch",
            "5\t1\t2\t1\t1\t1\t420\t96\t55\t24\t90\t1,19",
            "5\t1\t2\t1\t1\t2\t482\t96\t18\t24\t89\tA",
            "5\t1\t1\t1\t3\t1\t30\t140\t110\t24\t92\tButter",
            "5\t1\t2\t1\t2\t1\t420\t145\t55\t24\t90\t1,99",
            "5\t1\t2\t1\t2\t2\t482\t145\t18\t24\t89\tA",
        ]
    )
    stitched_text = receipt_ocr._parse_tesseract_tsv_lines(tsv)
    assert stitched_text == "EDEKA\nVollmilch 1,19 A\nButter 1,99 A"

    monkeypatch.setattr(receipt_ocr, "_run_rapidocr_inprocess", lambda _imgs: "BBB BB\nCrry-y-St 5986")
    monkeypatch.setattr(receipt_ocr, "_run_local_tesseract_cli", lambda _imgs: stitched_text)

    best_text, best_engine = receipt_ocr.extract_text_via_local_ocr([b"fake-img"])
    assert best_engine == "tesseract_deu"
    assert "Vollmilch 1,19 A" in best_text


def test_brutto_uid_bezahlung_receipt_not_short_circuited_as_payment_slip(monkeypatch) -> None:
    from services import receipt_ocr

    noisy_text = "\n".join(
        [
            "BBB BB",
            "Crry-y-St.35 5986",
            "5,50 Brutto 5.50 5,50",
            "UID Nr.: DE355994459",
            "Bezahlung",
        ]
    )
    monkeypatch.setattr(receipt_ocr, "extract_text_via_local_ocr", lambda _blob: (noisy_text, "rapidocr_onnx"))
    confident, partial, raw_text, has_cues = receipt_ocr.run_ocr_receipt_with_cues([b"fake-img"])
    assert confident is None
    assert has_cues is True
    assert "5,50 Brutto" in raw_text
    if partial is not None:
        assert partial["is_payment_slip_only"] is False


def test_scan_receipt_preserves_partial_ocr_and_repairs_empty_vision_via_text_llm(monkeypatch) -> None:
    from schemas import ReceiptScanResult, ScannedFoodItem
    from services import local_llm, receipt_enhance, receipt_ocr
    from services.scan_diagnostics import clear_scan_diagnostics_for_tests, list_scan_diagnostics

    clear_scan_diagnostics_for_tests()
    monkeypatch.setattr(receipt_enhance, "prepare_receipt_images", lambda imgs, **_kw: [b"tile-1"])
    monkeypatch.setattr(local_llm, "prepare_image_base64", lambda _blob, **_kw: "B64")

    # 1. Vision returns empty items -> partial_ocr (2 items) MUST be preserved instead of 422!
    client = local_llm.LocalKitchenClient()
    monkeypatch.setattr(client, "_ensure_vision_ram_guard", lambda *a, **kw: None)
    partial_dict = {
        "store": "Edeka",
        "source_label": "Edeka",
        "is_payment_slip_only": False,
        "items": [
            {"name": "Vollmilch 1 l", "quantity": 1.0, "amount": "1 l", "price_eur": 1.19},
            {"name": "Butter 250 g", "quantity": 1.0, "amount": "250 g", "price_eur": 1.99},
        ],
        "cooking_total_eur": 3.18,
        "snacks_total_eur": 0.0,
        "other_food_total_eur": 0.0,
        "excluded_note": "",
        "engine": "tesseract_cli",
    }
    monkeypatch.setattr(
        receipt_ocr,
        "run_ocr_receipt_with_cues",
        lambda _imgs, **_kw: (None, partial_dict, "EDEKA\nVollmilch 1,19 A", True),
    )
    monkeypatch.setattr(client, "_run_schema", lambda *_a, **_kw: ReceiptScanResult(store="", items=[]))
    res1 = client.scan_receipt([b"raw"], allow_vision=True)
    assert len(res1.items) == 2
    assert res1.store == "Edeka"

    # 2. Vision returns empty items and partial_ocr has 0 items, but noisy OCR has prices -> qwen3:8b text repair runs!
    monkeypatch.setattr(
        receipt_ocr,
        "run_ocr_receipt_with_cues",
        lambda _imgs, **_kw: (None, None, "Imbiss Test\nCrry-y-St.35 5,50 Brutto\nUID Nr DE355994459", True),
    )
    seen_labels: list[str] = []

    def _fake_run_schema_repair(_schema, _messages, **kw):
        seen_labels.append(str(kw.get("task_label") or ""))
        if kw.get("task_label") == "Kassenbon-OCR-Reparatur":
            return ReceiptScanResult(
                store="Imbiss",
                source_label="Imbiss",
                items=[ScannedFoodItem(name="Currywurst", quantity=1.0, amount="1 Portion", price_eur=5.50)],
                other_food_total_eur=5.50,
            )
        return ReceiptScanResult(store="", items=[])

    monkeypatch.setattr(client, "_run_schema", _fake_run_schema_repair)
    res2 = client.scan_receipt([b"raw"], allow_vision=True)
    assert "Kassenbon-OCR-Reparatur" in seen_labels
    assert len(res2.items) == 1
    assert res2.items[0].name == "Currywurst"
    assert len(list_scan_diagnostics(limit=10)) >= 2


def test_raise_for_llm_or_overload_preserves_diagnostic_detail() -> None:
    import pytest
    from fastapi import HTTPException

    import server_app

    with pytest.raises(HTTPException) as exc_info:
        server_app._raise_for_llm_or_overload(RuntimeError("Ollama HTTP 500: out of memory"), "Scan fehlgeschlagen.")
    assert exc_info.value.status_code == 503
    assert "Ollama HTTP 500: out of memory" in str(exc_info.value.detail)


def test_garbled_ocr_and_suspicious_price_downgraded_and_totals_reconciled() -> None:
    from schemas import ReceiptScanResult, ScannedFoodItem
    from services import receipt_ocr

    assert receipt_ocr.is_likely_garbled_ocr_name("FCYANASALAT BIO") is True
    assert receipt_ocr.is_likely_garbled_ocr_name("K-FEEORINK Caplic") is True
    assert receipt_ocr.is_likely_garbled_ocr_name("JEHNLERMCHEN") is True
    assert receipt_ocr.is_likely_garbled_ocr_name("Rindfleisch") is False
    assert receipt_ocr.is_likely_garbled_ocr_name("GUT&GÜNSTIG Passierte Tomaten") is False
    assert receipt_ocr.is_suspicious_receipt_price(50.0, [5.5, 0.49, 50.0]) is True

    garbled_txt = "\n".join(
        [
            "EDEKA",
            "FCYANASALAT BIO 5,50 A",
            "K-FEEORINK Caplic 0,49 A",
            "JEHNLERMCHEN 50,00 A",
        ]
    )
    parsed = receipt_ocr.parse_german_receipt_text(garbled_txt, engine="tesseract_deu")
    assert parsed["confidence"] == "low"

    res = ReceiptScanResult(
        store="Edeka",
        source_label="Edeka",
        items=[
            ScannedFoodItem(name="Feldsalat Bio", quantity=1.0, amount="150 g", category="Obst & Gemüse", price_eur=5.50, budget_category="Kochen"),
            ScannedFoodItem(name="Kaffee-Drink", quantity=1.0, amount="250 ml", category="Getränke", price_eur=0.49, budget_category="Snacks"),
        ],
        cooking_total_eur=0.0,
        snacks_total_eur=50.0,
        other_food_total_eur=5.0,
    )
    assert round(res.cooking_total_eur, 2) == 5.50
    assert round(res.snacks_total_eur, 2) == 0.49
    assert round(res.other_food_total_eur, 2) == 0.0


def test_auto_crop_receipt_image_removes_dark_table_margins_and_keeps_flat_images() -> None:
    from PIL import Image, ImageDraw

    from services.receipt_enhance import auto_crop_receipt_image

    img = Image.new("RGB", (600, 900), (28, 28, 30))
    draw = ImageDraw.Draw(img)
    draw.rectangle([165, 90, 435, 810], fill=(240, 240, 236))
    for y in range(140, 760, 40):
        draw.line([190, y, 410, y], fill=(45, 45, 45), width=3)
    cropped = auto_crop_receipt_image(img)
    assert cropped.size[0] < 420

    flat = Image.new("RGB", (600, 900), (242, 242, 240))
    unchanged = auto_crop_receipt_image(flat)
    assert unchanged.size == (600, 900)


def test_scan_receipt_triggers_text_repair_when_vision_returns_garbled_names_or_50_eur(monkeypatch) -> None:
    from schemas import ReceiptScanResult, ScannedFoodItem
    from services import local_llm, receipt_enhance, receipt_ocr
    from services.scan_diagnostics import clear_scan_diagnostics_for_tests

    clear_scan_diagnostics_for_tests()
    client = local_llm.LocalKitchenClient()
    monkeypatch.setattr(client, "_ensure_vision_ram_guard", lambda *a, **kw: None)
    monkeypatch.setattr(receipt_enhance, "prepare_receipt_images", lambda imgs, **_kw: [b"tile-1"])
    monkeypatch.setattr(local_llm, "prepare_image_base64", lambda _blob, **_kw: "B64")
    monkeypatch.setattr(
        receipt_ocr,
        "run_ocr_receipt_with_cues",
        lambda _imgs, **_kw: (None, None, "EDEKA\nFeldsalat Bio 1,49 A\nKaffee-Drink 0,99 A\nHähnchenbrust 5,50 A", True),
    )

    seen_labels: list[str] = []

    def _fake_run_schema(_schema, _messages, **kw):
        seen_labels.append(str(kw.get("task_label") or ""))
        if kw.get("task_label") == "Kassenbon-OCR-Reparatur":
            return ReceiptScanResult(
                store="Edeka",
                source_label="Edeka",
                items=[
                    ScannedFoodItem(name="Feldsalat Bio", quantity=1.0, amount="150 g", category="Obst & Gemüse", price_eur=1.49, budget_category="Kochen"),
                    ScannedFoodItem(name="Kaffee-Drink", quantity=1.0, amount="250 ml", category="Getränke", price_eur=0.99, budget_category="Snacks"),
                    ScannedFoodItem(name="Hähnchenbrust", quantity=1.0, amount="400 g", category="Fleisch & Fisch", price_eur=5.50, budget_category="Kochen"),
                ],
                cooking_total_eur=6.99,
                snacks_total_eur=0.99,
            )
        return ReceiptScanResult(
            store="",
            source_label="Unbekannter Markt",
            items=[
                ScannedFoodItem(name="FCYANASALAT BIO", quantity=1.0, amount="1 Stk.", price_eur=5.5, budget_category="Kochen"),
                ScannedFoodItem(name="K-FEEORINK Caplic", quantity=1.0, amount="1 Stk.", price_eur=0.49, budget_category="Snacks"),
                ScannedFoodItem(name="JEHNLERMCHEN", quantity=1.0, amount="1 Stk.", price_eur=50.0, budget_category="Snacks"),
            ],
            cooking_total_eur=0.0,
            snacks_total_eur=50.0,
            other_food_total_eur=5.0,
        )

    monkeypatch.setattr(client, "_run_schema", _fake_run_schema)
    res = client.scan_receipt([b"raw"], allow_vision=True)
    assert "Kassenbon-OCR-Reparatur" in seen_labels
    assert res.store == "Edeka"
    assert [it.name for it in res.items] == ["Feldsalat Bio", "Kaffee-Drink", "Hähnchenbrust"]
    assert round(res.cooking_total_eur, 2) == 6.99


def test_llm_anti_hallucination_rejects_freier_reiter_and_sanitizes_corrupted_quantities(monkeypatch) -> None:
    from schemas import ReceiptScanResult, ScannedFoodItem
    from services import local_llm

    client = local_llm.LocalKitchenClient()
    hallucinated = ReceiptScanResult(
        store="Freier Reiter",
        source_label="Freier Reiter",
        items=[
            ScannedFoodItem(name="Brot (Weizen)", quantity=1, amount="1 Stk.", price_eur=1.49),
            ScannedFoodItem(name="Joghurt (Naturschaum, 125 g)", quantity=1, amount="125 g", price_eur=0.99),
            ScannedFoodItem(name="Kartoffelchips", quantity=1, amount="1 Stk.", price_eur=1.29),
            ScannedFoodItem(name="Kartoffeln", quantity=1, amount="1 Stk.", price_eur=1.29),
            ScannedFoodItem(name="Käse (Rahm)", quantity=1, amount="1 Stk.", price_eur=2.95),
            ScannedFoodItem(name="Möhren", quantity=1, amount="1 Stk.", price_eur=0.89),
            ScannedFoodItem(name="Schokolade (Milch)", quantity=1, amount="1 Stk.", price_eur=1.49),
            ScannedFoodItem(name="Tomaten", quantity=1, amount="1 Stk.", price_eur=1.39),
            ScannedFoodItem(name="Vollmilch (250 ml)", quantity=1, amount="250 ml", price_eur=0.85),
            ScannedFoodItem(name="Zwiebeln", quantity=1, amount="1 Stk.", price_eur=0.79),
        ],
    )
    noisy_source = "Lumi oHG Carl-Wery-Str. 35\nRONANASALAT BIO 1,49 B\nGRIESSP. M. Zimt 0,98 B\nWeizenmehl T550 1,20 B"
    assert client._is_llm_repair_grounded(hallucinated, noisy_source) is False

    monkeypatch.setattr(client, "_run_schema", lambda *_a, **_kw: hallucinated)
    assert client._repair_receipt_ocr_via_text_llm(noisy_source) is None

    # Field leakage sanitization matching the Lumi oHG screenshot
    dirty = ReceiptScanResult(
        store="Lumi oHG",
        source_label="Lumi oHG",
        items=[
            ScannedFoodItem(name="2 Stk x 0,49", quantity=1.0, amount="2 Stk.", price_eur=0.49),
            ScannedFoodItem(name="Glühmüsli-Mürenchen", quantity=1.1, amount="1 Stk.", price_eur=1.10),
            ScannedFoodItem(name="Grießpudding mit Zimt", quantity=8.0, amount="1 Stk.", price_eur=0.98),
            ScannedFoodItem(name="Kaffee-Drink Cappuccino", quantity=0.75, amount="35", price_eur=0.75),
            ScannedFoodItem(name="Romanasalat BIO", quantity=8.0, amount="1 Stk.", price_eur=1.49),
            ScannedFoodItem(name="Weizenmehl", quantity=1550.0, amount="1 Stk.", price_eur=1.20),
        ],
    )
    cleaned = client._sanitize_llm_receipt_result(dirty, raw_ocr_text=noisy_source)
    assert [it.name for it in cleaned.items] == [
        "Glühmüsli-Mürenchen",
        "Grießpudding mit Zimt",
        "Kaffee-Drink Cappuccino",
        "Romanasalat BIO",
        "Weizenmehl",
    ]
    assert [it.quantity for it in cleaned.items] == [1.0, 1.0, 1.0, 1.0, 1.0]
    assert cleaned.items[2].amount == "1 Stk."
    assert round(cleaned.cooking_total_eur + cleaned.snacks_total_eur + cleaned.other_food_total_eur, 2) == 5.52


def test_auto_crop_receipt_image_preserves_full_height_across_dark_fold() -> None:
    from PIL import Image, ImageDraw

    from services.receipt_enhance import auto_crop_receipt_image

    img = Image.new("RGB", (600, 1000), (28, 28, 30))
    draw = ImageDraw.Draw(img)
    draw.rectangle([150, 60, 450, 940], fill=(240, 240, 236))
    # Dark fold/crease across middle of long receipt
    draw.rectangle([150, 460, 450, 520], fill=(45, 45, 45))
    for y in list(range(100, 440, 36)) + list(range(545, 900, 36)):
        draw.line([180, y, 420, y], fill=(40, 40, 40), width=3)
    cropped = auto_crop_receipt_image(img)
    assert cropped.size[1] >= 860
    assert cropped.size[0] < 460
