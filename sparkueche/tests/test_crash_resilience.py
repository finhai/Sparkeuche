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
