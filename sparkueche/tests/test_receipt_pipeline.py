"""Unit-Tests für die deterministische, LLM-freie Kassenbon-Pipeline."""

from __future__ import annotations

import sys
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from services.receipt_pipeline import (  # noqa: E402
    OcrBox,
    _parse_rapidocr_result,
    merge_receipt_sections,
    parse_receipt_text_deterministic,
    reconstruct_rows_from_boxes,
    score_receipt_candidate,
    split_tall_image_into_tiles,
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


def test_total_line_and_gibberish_store_are_rejected() -> None:
    sample = """
    Shkolain Luni
    Gesamtbetrag us    5,50
    """
    out = parse_receipt_text_deterministic(sample)
    assert out.store == ""
    assert out.source_label == "Unbekannter Markt"
    assert out.items == []
    assert out.printed_total_eur == 5.50


def test_merge_receipt_sections_dedups_seam_overlap_but_keeps_real_duplicates() -> None:
    sec1 = parse_receipt_text_deterministic(
        "REWE\nBio Äpfel   2,49 B\nBio Äpfel   2,49 B\nVollmilch   1,29 B\n",
        engine="rapidocr:natural",
    )
    sec2 = parse_receipt_text_deterministic(
        "Vollmilch   1,29 B\nHaferflocken   0,79 B\nSUMME EUR   7,06\n",
        engine="rapidocr:natural",
    )
    merged = merge_receipt_sections([sec1, sec2])
    assert len(merged.items) == 4
    assert [it["name"] for it in merged.items] == ["Bio Äpfel", "Bio Äpfel", "Vollmilch", "Haferflocken"]
    assert merged.checksum_status == "matched"


def test_split_tall_image_into_tiles_creates_overlapping_bands() -> None:
    class _FakeImg:
        def __init__(self, size: tuple[int, int]) -> None:
            self.size = size

        def crop(self, box: tuple[int, int, int, int]) -> _FakeImg:
            return _FakeImg((box[2] - box[0], box[3] - box[1]))

        def resize(self, new_size: tuple[int, int], _resample: object = None) -> _FakeImg:
            return _FakeImg(new_size)

    tiles = split_tall_image_into_tiles(_FakeImg((800, 4000)))
    assert len(tiles) >= 3
    assert all(t.size[0] >= 900 for t in tiles)


def test_merge_receipt_sections_handles_fuzzy_overlap_across_five_sections() -> None:
    # Simuliert 5 überlappende Abschnitte eines langen go-asia-Bons inkl. echter Doppelposition (Takoyaki)
    s1 = parse_receipt_text_deterministic(
        "go asia Supermarkt\n12.12.2026 14:15\nNasi Reis CHEF 1kg   2,59 A\nTK Takoyaki 480g   6,99 A\nTK Takoyaki 480g   6,99 A\n",
        engine="rapidocr:natural",
    )
    # Leichter OCR-Typo an der Nahtstelle („Takoyak1“ statt „Takoyaki“)
    s2 = parse_receipt_text_deterministic(
        "TK Takoyak1 480g   6,99 A\nInstant Nudeln Huhn   0,84 A\n",
        engine="rapidocr:natural",
    )
    s3 = parse_receipt_text_deterministic(
        "Instant Nudein Huhn   0,84 A\nDashi Kombu 113g   6,99 B\n",
        engine="rapidocr:natural",
    )
    s4 = parse_receipt_text_deterministic(
        "Dashi Kombu 113,4g   6,99 B\nTempurateig Mix 500g   3,99 A\n",
        engine="rapidocr:natural",
    )
    s5 = parse_receipt_text_deterministic(
        "Tempurateig Mix 500g   3,99 A\nSchwammkuchen 120g   2,99 A\nSUMME EUR   31,38\n",
        engine="rapidocr:natural",
    )
    merged = merge_receipt_sections([s1, s2, s3, s4, s5])
    assert merged.store
    assert merged.receipt_date == "2026-12-12"
    assert len(merged.items) == 7
    assert merged.items[3]["name"] == "Instant Nudeln Huhn"
    assert merged.items[4]["name"] == "Dashi Kombu 113,4g"
    assert merged.printed_total_eur == 31.38
    assert merged.checksum_status == "matched"


def test_scan_receipt_images_learns_rotation_and_supports_eight_sections(monkeypatch) -> None:
    import services.receipt_pipeline as rp

    calls: list[tuple[int, int, bool]] = []

    def _fake_load(_blob: bytes, *, rotation: int = 0) -> object:
        class _Dummy:
            size = (1200, 900)

        return _Dummy()

    def _fake_eval(
        blob: bytes,
        *,
        hint_store: str = "",
        rotation: int = 0,
        paddle: object = None,
        rapid: object = None,
        has_tess: bool = False,
        deadline: float | None = None,
        fast_mode: bool = False,
    ) -> tuple[float, object]:
        idx = int(blob.decode("utf-8"))
        calls.append((idx, rotation, fast_mode))
        # Alle 8 Fotos liegen um 90° gedreht vor
        if rotation == 90:
            lines = [f"Artikel {idx}A   1,00 B", f"Artikel {idx}B   2,00 B"]
            if idx == 0:
                lines.insert(0, "EDEKA\n14.03.2026")
            if idx == 7:
                lines.append("SUMME EUR   24,00")
            parsed = parse_receipt_text_deterministic("\n".join(lines), engine="mock_rapid")
            return 90.0, parsed
        return -10.0, parse_receipt_text_deterministic("", engine="mock_rapid")

    monkeypatch.setattr(rp, "_get_paddleocr", lambda: None)
    monkeypatch.setattr(rp, "_get_rapidocr", lambda: object())
    monkeypatch.setattr(rp, "_has_tesseract", lambda: False)
    monkeypatch.setattr(rp, "_load_pil_rgb", _fake_load)
    monkeypatch.setattr(rp, "split_tall_image_into_tiles", lambda img: [img])
    monkeypatch.setattr(rp, "_evaluate_image_bytes", _fake_eval)

    blobs = [str(i).encode("utf-8") for i in range(8)]
    out = rp.scan_receipt_images_deterministic(blobs, base_rotation=0)
    assert len(out.items) == 16
    assert out.store == "Edeka"
    assert out.receipt_date == "2026-03-14"
    assert out.checksum_status == "matched"
    assert "8 Abschnitte zusammengeführt" in out.excluded_note
    # Foto 0 testet 0° und lernt 90°; Fotos 1..7 treffen sofort beim 1. Versuch (90°)
    assert calls[0] == (0, 0, False)
    assert calls[1] == (0, 90, True)
    for idx in range(1, 8):
        idx_calls = [c for c in calls if c[0] == idx]
        assert idx_calls == [(idx, 90, False)]


def test_go_asia_receipt_keeps_all_sku_and_cjk_items_across_three_sections() -> None:
    sec1 = parse_receipt_text_deterministic(
        """
        go asia Supermarkt
        Bahnhofplatz 1, 80335 München
        089/ 35 89 85 85
        Rechnung
        Beleg-Nr 100012125
        Datum: 12.12.2026 Zeit: 14:15:01
        Kasse 764 Kassierer*in: 3573
        Nr Artikel EUR
        39575 Nasi Reis CHEF KOK 1kg 厨师炒饭 2.59 A
        米 1kg
        58673 TK Takoyaki 480g NIKORI NIKO 6.99 A
        RI 章鱼小丸子
        58673 TK Takoyaki 480g NIKORI NIKO 6.99 A
        RI 章鱼小丸子
        21244 Instant Nudeln Huhn NISSIN 100 0.84 A
        g 出前一丁包装面 鸡蓉味
        79885 TK Onigiri Reisbällchen New Orl 1.99 A
        eans Hähnchen 100g YURU 裕如
        """,
        engine="rapidocr:natural",
    )
    sec2 = parse_receipt_text_deterministic(
        """
        79885 TK Onigiri Reisbällchen New Orl 1.99 A
        75464 TK Mochi Eis m Vanilla 6x26g B 4.99 A
        UONO BUONO糯米冰淇淋 香草味
        21244 Instant Nudeln Huhn NISSIN 100 0.84 A
        g 出前一丁包装面 鸡蓉味
        58531 Joghurt Eis mit Fruchtgeschmack 2.69 B
        -Milchpulver 470g COCON COC
        77289 Kyoto Ramen Miso&Tonkotsu 18 3.59 A
        2g ITSUKI 五木京都味噌豚骨拉面
        """,
        engine="rapidocr:natural",
    )
    sec3 = parse_receipt_text_deterministic(
        """
        77289 Kyoto Ramen Miso&Tonkotsu 18 3.59 A
        60010 Dashi Kombu 113,4g WELPAC 6.99 B
        WP日式高汤昆布片
        61973 Tempurateig Mix OBENTO 500g 3.99 A
        OBENTO天妇罗炸粉
        21253 Instant-Nudeln Fünf-Gewürze-Ri 1.68 A
        ndfleisch NISSIN 100g 出前一丁包装
        2 X 0,84 EUR
        20471 Instant-Nudeln pikant NISSIN 10 1.68 A
        0g 出前一丁包装面 香辣麻油味
        2 X 0,84 EUR
        59156 Schwammkuchen handgemacht 2.99 A
        120g RANLI 然利手工蛋糕(原味)
        SUMME EUR 48,84
        Kartenzahlung 48,84
        """,
        engine="rapidocr:natural",
    )

    merged = merge_receipt_sections([sec1, sec2, sec3])
    names = [it["name"] for it in merged.items]
    assert merged.store.lower() == "go asia"
    assert merged.receipt_date == "2026-12-12"
    assert len(merged.items) == 14, f"Expected 14 items, got {len(merged.items)}: {names}"
    assert not any(n.startswith(("39575", "58673", "21244", "60010")) for n in names)
    assert not any("München" in n or "Bahnhofplatz" in n for n in names)
    assert sum(1 for n in names if "Takoyaki" in n) == 2
    assert any("Nasi Reis" in n for n in names)
    assert any("Dashi Kombu" in n for n in names)
    assert any("Schwammkuchen" in n for n in names)
    assert any("Tempurateig" in n for n in names)
    assert merged.printed_total_eur == 48.84
    assert merged.parsed_items_total_eur == 48.84
    assert merged.checksum_status == "matched"


def test_go_asia_real_rapidocr_glitches_dedup_seam_and_reject_noise() -> None:
    """Reproduziert exakt die realen RapidOCR-Glitches aus den Handy-Screenshots (106,48 € -> 48,84 €)."""
    sec1 = parse_receipt_text_deterministic(
        """
        go asia Supermarkt
        Datum: 12.12.2026 Zeit: 14:15:01
        39575 5Nasi Reis CHEF KOK 1 kg 2.59 A
        58673 TK Takoyaki 480 g NIKORI Niko 6.99 A
        58673 3TK Takoyaki 480 g NIKO 6.99 A
        21244 Instant Nudeln Huhn NISSIN 100 0.84 A
        79885 TK Onigiri Reisbalichen New Orl 1.99 A
        75464 TK Mochi Eis m Vanilla 6x26g 4.99 A
        21244 Instant Nudein Huhn NISSIN 100 0.84 A
        58531 Joghurt Eis mit Fruchtgeschmac 2.69 B
        77289 Kyoto Ramen Miso& Tonkotsu 1 3.59 A
        """,
        engine="rapidocr:natural",
    )
    sec2 = parse_receipt_text_deterministic(
        """
        Ins n H 00 g 0.84 A
        Joghurt Eis mit Fruchtgeschmac 2.69 B
        Kyoto Ramen Miso& Tonkotsu 1 3.59 A
        60010 Dashi Kombu 113.4 g WELPAC 6.99 B
        61973 Tempurateig Mix OBENTO 500 g 3.99 A
        21253 Instant-Nudeln Fünf-Gewürze-Ri 1.68 A
        ndfleisch NISSIN 100g 出前一丁包装
        2 X 0,84 EUR
        """,
        engine="rapidocr:natural",
    )
    sec3 = parse_receipt_text_deterministic(
        """
        20471 Instant-Nudeln pikant NISSIN 10 1.68 A
        Og出前一丁包装面香辣麻油味
        2 X 0,84 EUR
        59156 Schwammkuchen handgemacht 2.99 A
        Betrag TUR 48.84
        SUMME EUR 48,84
        """,
        engine="rapidocr:natural",
    )

    merged = merge_receipt_sections([sec1, sec2, sec3])
    names = [it["name"] for it in merged.items]
    assert len(merged.items) == 14, f"Expected 14 items, got {len(merged.items)}: {names}"
    assert not any("39575" in n or "58673" in n or n.startswith(("5Nasi", "3TK")) for n in names)
    assert not any("Ins n H" in n for n in names)
    assert not any("Og" in n and "出前" in n for n in names)
    assert not any("Betrag" in n for n in names)
    assert sum(1 for n in names if "Takoyaki" in n) == 2
    assert all(it["category"] == "Tiefkühl" for it in merged.items if "Takoyaki" in it["name"])
    assert sum(1 for n in names if "Joghurt Eis" in n) == 1
    assert sum(1 for n in names if "Kyoto Ramen" in n) == 1
    pikant = next(it for it in merged.items if "pikant" in it["name"])
    assert pikant["quantity"] == 2.0
    assert pikant["amount"] == "2 Stk."
    assert merged.printed_total_eur == 48.84
    assert merged.parsed_items_total_eur == 48.84
    assert merged.checksum_status == "matched"


