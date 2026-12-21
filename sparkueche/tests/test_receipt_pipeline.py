"""Unit-Tests für die deterministische, LLM-freie Kassenbon-Pipeline."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from services.receipt_pipeline import (
    OcrBox,
    parse_receipt_text_deterministic,
    reconstruct_rows_from_boxes,
    score_receipt_candidate,
)


def test_reconstruct_rows_compensates_slight_tilt_and_keeps_prices_aligned() -> None:
    # Leicht gekippter Bon (~3° Gefälle nach rechts)
    boxes = [
        OcrBox(20, 100, 180, 122, "Vollmilch 1L", 0.96),
        OcrBox(420, 114, 490, 136, "1,29 B", 0.95),
        OcrBox(20, 140, 170, 162, "Haferflocken", 0.94),
        OcrBox(420, 154, 490, 176, "0,79 B", 0.95),
        OcrBox(20, 180, 145, 202, "Bananen", 0.92),
        OcrBox(420, 194, 490, 216, "1,49 B", 0.97),
    ]
    rows = reconstruct_rows_from_boxes(boxes)
    assert len(rows) == 3
    assert "Vollmilch 1L" in rows[0] and "1,29 B" in rows[0]
    assert "Haferflocken" in rows[1] and "0,79 B" in rows[1]
    assert "Bananen" in rows[2] and "1,49 B" in rows[2]


def test_parse_receipt_reconciles_pfand_bags_discounts_and_rejects_vat_noise() -> None:
    sample = """
    REWE Markt GmbH
    14.03.2026   18:22
    Bio Bananen 1,0 kg            2,49 B
    Vollmilch 3,5% 1L             1,29 B
    2 x 0,79
    Apfelschorle 1,5L             1,58 A
    Einwegpfand                   0,25 A
    Papiertragetasche             0,20 A
    App Rabatt                   -0,50
    7,0% MwSt                     0,25
    19,0% MwSt                    0,24
    Bra                           1,88
    SUMME EUR                     5,31
    GIROCARD                      5,31
    Rückgeld                      0,00
    """
    out = parse_receipt_text_deterministic(sample, engine="unit_test")
    assert out.store == "Rewe"
    assert out.receipt_date == "2026-03-14"
    names = [it["name"] for it in out.items]
    assert any("Bananen" in n for n in names)
    assert any("Vollmilch" in n for n in names)
    assert any("Apfelschorle" in n for n in names)
    # Kein Pfand, keine Tüte, kein Rabatt, keine MwSt als Vorratsartikel
    assert not any("pfand" in n.lower() for n in names)
    assert not any("tasche" in n.lower() for n in names)
    assert not any("rabatt" in n.lower() for n in names)
    assert not any("mwst" in n.lower() for n in names)
    assert not any(n.lower() == "bra" for n in names)
    assert out.pfand_total_eur == 0.25
    assert out.bag_total_eur == 0.20
    assert out.discount_total_eur == -0.50
    assert out.printed_total_eur == 5.31
    assert out.checksum_status == "matched"
    assert abs(out.checksum_diff_eur) <= 0.01


def test_parse_receipt_flags_mismatch_honestly() -> None:
    sample = """
    ALDI SÜD
    01.02.2026
    Nudeln 500g          1,19 B
    Tomatensauce         0,99 B
    ZU ZAHLEN            5,18
    """
    out = parse_receipt_text_deterministic(sample)
    assert out.store == "Aldi Süd"
    assert out.checksum_status == "mismatch"
    assert out.printed_total_eur == 5.18
    assert out.parsed_items_total_eur == 2.18
    assert round(out.checksum_diff_eur, 2) == -3.00


def test_parse_receipt_detects_payment_slip_only() -> None:
    slip = """
    KUNDENBELEG
    GIROCARD KONTAKTLOS
    TERMINAL-ID 61234567
    VU-NR 123456
    ZAHLUNG ERFOLGT
    APPROVED
    """
    out = parse_receipt_text_deterministic(slip)
    assert out.is_payment_slip_only is True
    assert len(out.items) == 0


def test_score_prefers_checksum_matched_candidate_over_noisy_longer_one() -> None:
    matched = parse_receipt_text_deterministic(
        "LIDL\n10.03.2026\nHafermilch 1L  1,49 B\nÄpfel  2,00 B\nSUMME EUR  3,49",
        engine="rapidocr:natural",
    )
    noisy = parse_receipt_text_deterministic(
        "LIDL\nXyz 1  1,00\nAbc 2  2,00\nDef 3  3,00\nSUMME EUR  9,99",
        engine="tesseract:pil_flat",
    )
    assert matched.checksum_status == "matched"
    assert noisy.checksum_status == "mismatch"
    assert score_receipt_candidate(matched, avg_conf=0.92) > score_receipt_candidate(noisy, avg_conf=0.80)


def test_multiplier_attaches_weight_or_qty_to_pending_name() -> None:
    sample = """
    EDEKA
    Bio Kartoffeln
    1,500 kg x 2,00 EUR/kg   3,00 B
    Joghurt Natur
    2 x 0,79                 1,58 B
    SUMME EUR                4,58
    """
    out = parse_receipt_text_deterministic(sample)
    assert out.store == "Edeka"
    assert len(out.items) == 2
    assert out.items[0]["amount"] == "1,5 kg"
    assert out.items[0]["price_eur"] == 3.00
    assert out.items[1]["quantity"] == 2.0
    assert out.items[1]["price_eur"] == 1.58
    assert out.checksum_status == "matched"


def test_parse_rapidocr_result_supports_modern_and_legacy_formats() -> None:
    from types import SimpleNamespace
    from services.receipt_pipeline import _parse_rapidocr_result

    modern = SimpleNamespace(
        boxes=[[[10, 20], [100, 20], [100, 40], [10, 40]]],
        txts=("Vollmilch 1L",),
        scores=(0.94,),
    )
    m_boxes = _parse_rapidocr_result(modern)
    assert len(m_boxes) == 1
    assert m_boxes[0].text == "Vollmilch 1L"
    assert abs(m_boxes[0].conf - 0.94) < 1e-6

    legacy = ([[[[10, 20], [100, 20], [100, 40], [10, 40]], "1,29 B", 0.91]], 0.12)
    l_boxes = _parse_rapidocr_result(legacy)
    assert len(l_boxes) == 1
    assert l_boxes[0].text == "1,29 B"
    assert abs(l_boxes[0].conf - 0.91) < 1e-6

