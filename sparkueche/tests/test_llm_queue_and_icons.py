"""Tests für FIFO-LLM-Queue, Abbruch, emit_progress, Icon-Komposita, Foto-Scoring, Refiner und Budget-Pacing."""

from __future__ import annotations

import threading
import time
from datetime import date
from pathlib import Path

import pytest

from db.budget_repo import calculate_budget_pacing
from db.connection import init_db
from db.inventory_repo import add_inventory_item, list_inventory, repair_corrupted_inventory_items
from services.ingredient_icons import (
    detect_known_brands,
    resolve_ingredient_icon_key,
    sanitize_product_name,
    score_product_photo_candidate,
)
from services.job_progress import JobCancelledError
from services.llm_queue import (
    acquire_llm_slot,
    classify_task_kind,
    emit_progress,
    get_llm_queue_status,
    reset_queue_state_for_tests,
    resolve_dual_llm_route,
)
from services.offers.refiner import _derive_offer_category
from services.receipt_ocr import parse_german_receipt_text


def test_fifo_serialization_and_status(monkeypatch: pytest.MonkeyPatch) -> None:
    reset_queue_state_for_tests()
    monkeypatch.setenv("SPARKUECHE_LLM_COOLDOWN_S", "0.0")
    order: list[str] = []
    first_entered = threading.Event()
    release_first = threading.Event()

    def worker(name: str, hold: bool = False) -> None:
        with acquire_llm_slot(f"Rezept {name}", "ollama/sparkueche-koch", min_ram_mb=0):
            order.append(name)
            if hold:
                first_entered.set()
                release_first.wait(timeout=3.0)

    t1 = threading.Thread(target=worker, args=("A", True))
    t2 = threading.Thread(target=worker, args=("B", False))
    t3 = threading.Thread(target=worker, args=("C", False))
    t1.start()
    assert first_entered.wait(timeout=2.0)
    t2.start()
    time.sleep(0.08)
    t3.start()
    time.sleep(0.08)

    status = get_llm_queue_status()
    assert status["busy"] is True
    assert status["waiting_count"] == 2
    assert status["total_estimated_wait_s"] > 0

    release_first.set()
    t1.join(timeout=3.0)
    t2.join(timeout=3.0)
    t3.join(timeout=3.0)
    assert order == ["A", "B", "C"]


def test_queue_overflow_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    reset_queue_state_for_tests()
    monkeypatch.setenv("SPARKUECHE_MAX_LLM_QUEUE", "1")
    monkeypatch.setenv("SPARKUECHE_LLM_COOLDOWN_S", "0.0")
    entered = threading.Event()
    release = threading.Event()

    def holder() -> None:
        with acquire_llm_slot("Kassenbon-Scan", "ollama/sparkueche-scanner", min_ram_mb=0):
            entered.set()
            release.wait(timeout=3.0)

    def waiter() -> None:
        with acquire_llm_slot("Kassenbon-Scan", "ollama/sparkueche-scanner", min_ram_mb=0):
            pass

    t1 = threading.Thread(target=holder)
    t2 = threading.Thread(target=waiter)
    t1.start()
    assert entered.wait(timeout=2.0)
    t2.start()
    time.sleep(0.08)

    with pytest.raises(RuntimeError, match="Warteschlange ist voll"):
        with acquire_llm_slot("Kassenbon-Scan", "ollama/sparkueche-scanner", min_ram_mb=0):
            pass

    release.set()
    t1.join(timeout=3.0)
    t2.join(timeout=3.0)


def test_queue_cancel_raises_job_cancelled(monkeypatch: pytest.MonkeyPatch) -> None:
    reset_queue_state_for_tests()
    monkeypatch.setenv("SPARKUECHE_LLM_COOLDOWN_S", "0.0")
    entered = threading.Event()
    release = threading.Event()
    cancelled = threading.Event()
    caught: list[str] = []

    def holder() -> None:
        with acquire_llm_slot("Reste-Retter", "ollama/sparkueche-koch", min_ram_mb=0):
            entered.set()
            release.wait(timeout=3.0)

    def victim() -> None:
        try:
            with acquire_llm_slot("Reste-Retter", "ollama/sparkueche-koch", min_ram_mb=0, cancel_check=cancelled.is_set):
                pass
        except JobCancelledError:
            caught.append("cancelled")

    t1 = threading.Thread(target=holder)
    t2 = threading.Thread(target=victim)
    t1.start()
    assert entered.wait(timeout=2.0)
    t2.start()
    time.sleep(0.1)
    cancelled.set()
    t2.join(timeout=2.0)
    release.set()
    t1.join(timeout=2.0)
    assert caught == ["cancelled"]


def test_emit_progress_dual_signature() -> None:
    seen_pos: list[str] = []
    seen_kw: list[dict] = []
    emit_progress(lambda msg: seen_pos.append(msg), "Hallo", phase="queued", queue_position=2)
    emit_progress(lambda **kw: seen_kw.append(kw), "Hallo", phase="queued", queue_position=2)
    assert seen_pos == ["Hallo"]
    assert seen_kw[0]["message"] == "Hallo"
    assert seen_kw[0]["queue_position"] == 2


def test_german_compound_icon_rules() -> None:
    assert resolve_ingredient_icon_key("San Fabio Tomatenmark") == "tomato_paste"
    assert resolve_ingredient_icon_key("Tomatenmark (Dose)") == "tomato_can"
    assert resolve_ingredient_icon_key("Frischkäse") == "cream_dairy"
    assert resolve_ingredient_icon_key("Erdnussbutter") == "nuts"
    assert resolve_ingredient_icon_key("Paprikapulver") == "salt"
    assert resolve_ingredient_icon_key("Tomatensauce") == "sauce_pot"
    assert resolve_ingredient_icon_key("Chiliöl") == "oil"


def test_brand_and_container_candidate_scoring() -> None:
    good = score_product_photo_candidate(
        "San Fabio Tomatenmark",
        "Tomatenmark 3-fach konzentriert Tube",
        candidate_brands="San Fabio",
        candidate_packaging="tube",
        candidate_quantity="200 g",
    )
    bad = score_product_photo_candidate(
        "San Fabio Tomatenmark",
        "Heinz Tomato Puree Passata Dose",
        candidate_brands="Heinz",
        candidate_packaging="can",
        candidate_quantity="400 g",
    )
    assert good["auto_verify"] is True
    assert good["score"] >= 0.78
    assert bad["auto_verify"] is False
    assert bad["brand_conflict"] is True
    assert bad["container_conflict"] is True
    assert bad["score"] < 0.3


def test_derive_offer_category_and_budget_pacing() -> None:
    assert _derive_offer_category("Bio Haferflocken", "") == "Kochen"
    assert _derive_offer_category("Kartoffelchips Paprika", "") == "Snacks & Getränke"
    assert _derive_offer_category("Cola Zero", "", "1,5 l") == "Snacks & Getränke"

    pacing = calculate_budget_pacing(220.0, 80.0, today=date(2026, 12, 11), year_month="2026-12")
    assert pacing["month_limit"] == 220.0
    assert pacing["monthly_limit"] == 220.0
    assert pacing["month_spent"] == 80.0
    assert pacing["month_remaining"] == 140.0
    assert pacing["days_in_month"] == 31
    assert pacing["days_remaining"] == 21
    assert pacing["weeks_remaining"] == 3.0
    assert pacing["weekly_target"] == round(140.0 / 3.0, 2)


def test_product_name_sanitization_lighting_rejection_and_no_dmtech_for_food(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    from services import product_images

    assert sanitize_product_name("Müller MÖZZARELLI 0,89 € x") == "Müller Mozzarella"
    assert sanitize_product_name("Müller Bacon 1,19 € x") == "Müller Bacon"
    assert (
        sanitize_product_name("Joghurt Eis mit Fruchtgeschmack -Milchpulver 470g COCON COCON")
        == "Joghurt Eis mit Fruchtgeschmack, Milchpulver 470 g Cocon"
    )
    assert resolve_ingredient_icon_key("Joghurt Eis mit Fruchtgeschmack 470 g") == "frozen"
    assert detect_known_brands("Müller-Licht LED Birne E27") == set()

    bulb = score_product_photo_candidate(
        "Müller Mozzarella",
        "Müller-Licht LED Leuchtmittel E27 warmweiß",
        candidate_brands="Müller-Licht",
        candidate_packaging="carton",
        candidate_url="https://products.dm-static.com/images/mueller-licht.jpg",
    )
    assert bulb["auto_verify"] is False
    assert bulb["brand_conflict"] is True
    assert bulb["non_food_mismatch"] is True
    assert bulb["score"] <= 0.08

    dm_called: list[str] = []

    def _forbidden_dmtech(*args, **kwargs):
        dm_called.append("called")
        return []

    monkeypatch.setattr(product_images, "_query_dmtech_photos", _forbidden_dmtech)
    monkeypatch.setattr(product_images, "_query_open_facts_text", lambda *args, **kwargs: [])
    monkeypatch.setattr(product_images, "_query_wikipedia_food_photos", lambda *args, **kwargs: [])
    monkeypatch.setattr(product_images, "safe_http_get_json", lambda *args, **kwargs: None)
    monkeypatch.setattr(product_images.catalog_repo, "search_catalog", lambda *args, **kwargs: [])
    monkeypatch.setattr(product_images, "list_offers", lambda *args, **kwargs: [])
    product_images.search_product_photo_candidates("Müller Mozzarella", category="Kühlung (Milch/Fleisch/Tofu)")
    assert dm_called == []

    parsed = parse_german_receipt_text(
        "Rewe\nMüller MÖZZARELLI 0,89 € x   1,78 A\nMüller Bacon 1,19 € x   2,38 A\nSUMME EUR   4,16"
    )
    names = [it["name"] for it in parsed["items"]]
    assert names == ["Müller Mozzarella", "Müller Bacon"]
    assert all(it["category"] == "Kühlung (Milch/Fleisch/Tofu)" for it in parsed["items"])

    db_file = tmp_path / "test_repair.db"
    init_db(db_file)
    add_inventory_item(
        "Müller MÖZZARELLI 0,89 € x",
        amount="1.78",
        category="Frisch & Gemüse",
        image_url="https://products.dm-static.com/images/mueller-licht.jpg",
        db_path=db_file,
    )
    repaired = repair_corrupted_inventory_items(db_path=db_file)
    assert repaired >= 0
    rows = list_inventory(db_path=db_file)
    assert rows[0]["name"] == "Müller Mozzarella"
    assert rows[0]["amount"] == "1 Stk."
    assert rows[0]["image_url"] == ""


def test_dual_llm_ram_offload_routing_and_parallel_lanes(monkeypatch: pytest.MonkeyPatch) -> None:
    from services import llm_queue
    from services.local_llm import LocalKitchenClient

    reset_queue_state_for_tests()
    monkeypatch.setenv("SPARKUECHE_LLM_COOLDOWN_S", "0.0")
    assert classify_task_kind("Koch-Rückfrage") == "followup"
    assert classify_task_kind("Angebots-Bereinigung") == "refine"
    assert classify_task_kind("Kassenbon-Scan") == "vision"

    # With ample RAM, followup/refine route to RAM lane (num_gpu=0); vision/recipe stay on VRAM
    monkeypatch.setattr(llm_queue, "get_available_ram_mb", lambda: 16384.0)
    followup_route = resolve_dual_llm_route(
        "followup",
        dual_enabled=True,
        ram_model="ollama/qwen2.5:3b",
        ram_min_free_mb=4096,
        vram_model="ollama/sparkueche-koch",
    )
    assert followup_route["lane"] == "ram"
    assert followup_route["num_gpu"] == 0
    assert followup_route["model"] == "ollama/qwen2.5:3b"

    vision_route = resolve_dual_llm_route(
        "vision",
        dual_enabled=True,
        ram_model="ollama/qwen2.5:3b",
        ram_min_free_mb=4096,
        vram_model="ollama/sparkueche-scanner",
    )
    assert vision_route["lane"] == "vram"
    assert vision_route["num_gpu"] is None
    assert vision_route["model"] == "ollama/sparkueche-scanner"

    # When available RAM drops below threshold, even refine falls back safely to VRAM
    monkeypatch.setattr(llm_queue, "get_available_ram_mb", lambda: 2048.0)
    low_ram_route = resolve_dual_llm_route(
        "refine",
        dual_enabled=True,
        ram_model="ollama/qwen2.5:3b",
        ram_min_free_mb=6144,
        vram_model="ollama/sparkueche-koch",
    )
    assert low_ram_route["lane"] == "vram"

    client = LocalKitchenClient(
        recipe_model="ollama/sparkueche-koch",
        dual_enabled=True,
        ram_model="qwen2.5:3b",
        ram_min_free_mb=4096,
    )
    monkeypatch.setattr(llm_queue, "get_available_ram_mb", lambda: 12288.0)
    assert client._resolve_route("followup", client.recipe_model)["lane"] == "ram"

    # RAM lane executes concurrently while VRAM lane is busy
    vram_entered = threading.Event()
    vram_release = threading.Event()
    ram_finished = threading.Event()
    ram_status_seen: dict[str, object] = {}

    def hold_vram() -> None:
        with acquire_llm_slot("Kassenbon-Scan", "ollama/sparkueche-scanner", min_ram_mb=0, lane="vram"):
            vram_entered.set()
            vram_release.wait(timeout=3.0)

    def run_ram() -> None:
        with acquire_llm_slot("Koch-Rückfrage", "ollama/qwen2.5:3b", min_ram_mb=0, lane="ram"):
            ram_status_seen.update(get_llm_queue_status())
            ram_finished.set()

    t_vram = threading.Thread(target=hold_vram, daemon=True)
    t_vram.start()
    assert vram_entered.wait(timeout=2.0)

    t_ram = threading.Thread(target=run_ram, daemon=True)
    t_ram.start()
    assert ram_finished.wait(timeout=2.0)
    assert ram_status_seen.get("busy") is True
    ram_lane = ram_status_seen.get("ram_lane")
    assert isinstance(ram_lane, dict)
    assert ram_lane.get("busy") is True
    assert ram_lane["active"]["lane"] == "ram"

    vram_release.set()
    t_vram.join(timeout=2.0)
    t_ram.join(timeout=2.0)
    reset_queue_state_for_tests()


def test_fair_round_robin_across_users_and_overload_error(monkeypatch: pytest.MonkeyPatch) -> None:
    from services.llm_queue import LLMOverloadError

    reset_queue_state_for_tests()
    monkeypatch.setenv("SPARKUECHE_LLM_COOLDOWN_S", "0.0")
    monkeypatch.setenv("SPARKUECHE_MAX_LLM_QUEUE", "4")
    monkeypatch.setenv("SPARKUECHE_MAX_LLM_PER_USER", "3")

    order: list[str] = []
    alice_running = threading.Event()
    release_alice1 = threading.Event()

    def run_job(label: str, user_label: str, hold: bool = False) -> None:
        with acquire_llm_slot(f"Plan {label}", "ollama/sparkueche-koch", user_label=user_label, min_ram_mb=0):
            order.append(label)
            if hold:
                alice_running.set()
                release_alice1.wait(timeout=3.0)

    t_a1 = threading.Thread(target=run_job, args=("A1", "alice", True), daemon=True)
    t_a1.start()
    assert alice_running.wait(timeout=2.0)

    # Queue A2 and A3 for alice, then B1 for bob -> B1 must run right after A1 (round-robin fairness)
    t_a2 = threading.Thread(target=run_job, args=("A2", "alice", False), daemon=True)
    t_a2.start()
    time.sleep(0.05)
    t_a3 = threading.Thread(target=run_job, args=("A3", "alice", False), daemon=True)
    t_a3.start()
    time.sleep(0.05)
    t_b1 = threading.Thread(target=run_job, args=("B1", "bob", False), daemon=True)
    t_b1.start()
    time.sleep(0.08)

    status = get_llm_queue_status()
    assert status["fair_queuing"] is True

    # Overload error exposes HTTP 429 & Retry-After when per-user cap is exceeded
    try:
        with acquire_llm_slot("Plan A4", "ollama/sparkueche-koch", user_label="alice", min_ram_mb=0):
            pass
        raise AssertionError("Limit für Alice hätte LLMOverloadError auslösen müssen.")
    except LLMOverloadError as exc:
        assert exc.status_code == 429
        assert exc.retry_after >= 1

    release_alice1.set()
    for t in (t_a1, t_a2, t_a3, t_b1):
        t.join(timeout=3.0)

    # A1 started first, then B1 ran before A2/A3 because Alice was most recently served
    assert order[0] == "A1"
    assert order.index("B1") < order.index("A2")
    assert order.index("B1") < order.index("A3")
    reset_queue_state_for_tests()


def test_category_separation_guards_and_boundary_matching() -> None:
    from schemas import normalize_inventory_category, normalize_offer_category
    from services.offers.base import (
        classify_offer_category,
        infer_inventory_category,
        repair_inventory_category,
    )

    # Substring-Bleed-Schutz in Schemas ("Reis" darf nicht auf "ei"/"eis" matchen)
    assert normalize_inventory_category("Basmatireis") == "Trocken & Konserven"
    assert normalize_inventory_category("Schweinefilet") == "Kühlung (Milch/Fleisch/Tofu)"
    assert normalize_offer_category("Für die Küche") == "Küche & Wohnen"
    assert normalize_offer_category("Kochen") == "Kochen"

    # Produkt-Klassifikation verhindert Cross-Category-Bleed
    assert classify_offer_category("Schweinefilet", "Snacks & Getränke") == "Kochen"
    assert classify_offer_category("Bierwurst", "Snacks & Getränke") == "Kochen"
    assert classify_offer_category("Weintrauben hell", "Snacks & Getränke") == "Kochen"
    assert classify_offer_category("Pflanzenöl 1 l", "Technik, Freizeit & Sonstiges") == "Kochen"
    assert classify_offer_category("Pfannengemüse", "Küche & Wohnen") == "Kochen"
    assert classify_offer_category("Bier-Shampoo", "Snacks & Getränke") == "Drogerie & Pflege"
    assert classify_offer_category("Viss Scheuermilch", "Kochen") == "Haushalt & Reinigung"
    assert classify_offer_category("Melitta Kaffeefilter", "Snacks & Getränke") == "Haushalt & Reinigung"
    assert classify_offer_category("Nuss-Nougat-Creme", "Drogerie & Pflege") == "Snacks & Getränke"

    # Inventar-Inferenz & Heilung
    assert infer_inventory_category("Geschälte Tomaten 400g")[0] == "Trocken & Konserven"
    assert infer_inventory_category("Backpapier Zuschnitte")[0] == "Küche & Non-Food"
    assert infer_inventory_category("Apfelsaft 1 l")[0] == "Getränke"
    assert repair_inventory_category("Basmatireis", "Kühlung (Milch/Fleisch/Tofu)") == "Trocken & Konserven"
    assert repair_inventory_category("Kokosmilch", "Kühlung (Milch/Fleisch/Tofu)") == "Asia / Spezial"
    assert repair_inventory_category("Passierte Tomaten", "Frisch & Gemüse") == "Trocken & Konserven"

    # Kurze Icon-Keywords mit Wortgrenze ("tee")
    assert resolve_ingredient_icon_key("Rote Beete") != "coffee"
    assert resolve_ingredient_icon_key("Teelichter 50er") == "kitchenware"
    assert resolve_ingredient_icon_key("Kamillentee") == "coffee"


def test_refined_catalog_disambiguation_and_icons() -> None:
    from services.offers.base import classify_offer_category, infer_inventory_category

    # Kontextuelle Geräte- vs. Lebensmittel-Klassifikation
    assert classify_offer_category("MC CAIN Airfryer Frites", "Tiefkühlkost", "600 g") == "Kochen"
    assert infer_inventory_category("MC CAIN Airfryer Frites")[0] == "Tiefkühl"
    assert resolve_ingredient_icon_key("MC CAIN Airfryer Frites") == "frozen"

    assert classify_offer_category("Philips Airfryer XL 2000 W", "Küche", "1 Stk.") == "Küche & Wohnen"
    assert resolve_ingredient_icon_key("Philips Airfryer XL 2000 W") == "kitchenware"

    assert classify_offer_category("Mikrowellen-Popcorn Salzig", "Snacks", "3 x 100 g") == "Snacks & Getränke"
    assert classify_offer_category("SodaStream Sirup Pepsi Max", "Getränke", "440 ml") == "Snacks & Getränke"
    assert classify_offer_category("SodaStream CO2-Zylinder", "Küche", "1 Stk.") == "Küche & Wohnen"

    # Pflanzencreme & Kochcreme vs. Zierpflanze
    assert classify_offer_category("Bellasan Pflanzen Creme", "Kühlung", "500 ml") == "Kochen"
    assert resolve_ingredient_icon_key("Bellasan Pflanzen Creme") == "oil"
    assert classify_offer_category("Rama Cremefine zum Kochen", "Milchprodukte", "250 ml") == "Kochen"
    assert infer_inventory_category("Rama Cremefine zum Kochen")[0] == "Kühlung (Milch/Fleisch/Tofu)"
    assert classify_offer_category("Gardenline Pflanze", "Garten", "1 Topf") == "Technik, Freizeit & Sonstiges"
    assert resolve_ingredient_icon_key("Gardenline Pflanze") == "garden"

    # Mehle, Stärken & Gemüsemixe
    assert classify_offer_category("KÜCHENMEISTER Kartoffelmehl", "Backzutaten", "250 g") == "Kochen"
    assert infer_inventory_category("KÜCHENMEISTER Kartoffelmehl")[0] == "Trocken & Konserven"
    assert resolve_ingredient_icon_key("KÜCHENMEISTER Kartoffelmehl") == "flour"
    assert classify_offer_category("Hornmehl Naturdünger", "Garten", "2,5 kg") == "Technik, Freizeit & Sonstiges"
    assert resolve_ingredient_icon_key("Hornmehl Naturdünger") == "garden"
    assert classify_offer_category("K-GOLD EDITION Röschen-Trio", "", "600 g") == "Kochen"

    # Quetschies, Proteinriegel, Mehrzweckmarken & Tierfutter
    assert classify_offer_category("erdbär Freche Freunde Bio Quetschie", "Drogerie", "100 g") == "Snacks & Getränke"
    assert classify_offer_category("HiPP Babysanft Pflegecreme", "Drogerie", "75 ml") == "Drogerie & Pflege"
    assert classify_offer_category("Maxi Nutrition Protein Waffle Bar", "Nahrungsergänzung", "45 g") == "Snacks & Getränke"
    assert infer_inventory_category("Maxi Nutrition Protein Waffle Bar")[0] == "Snacks & Süßes"

    assert classify_offer_category("FROSCH Reiniger Zitrone", "Drogerie", "750 ml") == "Haushalt & Reinigung"
    assert resolve_ingredient_icon_key("FROSCH Reiniger Zitrone") == "household"
    assert classify_offer_category("Frosch Creme-Seife Aloe Vera", "Drogerie", "300 ml") == "Drogerie & Pflege"
    assert resolve_ingredient_icon_key("Frosch Creme-Seife Aloe Vera") == "drugstore"
    assert classify_offer_category("PALMOLIVE Geschirrspülmittel", "Drogerie", "500 ml") == "Haushalt & Reinigung"
    assert classify_offer_category("Palmolive Duschcreme", "Drogerie", "250 ml") == "Drogerie & Pflege"

    for pet in (
        "MILA'S WORLD Herzhafte Häppchen",
        "Max's World Gourmet Festtags",
        "Winston Katzen-Leckerlis mit Hähnchen",
    ):
        assert classify_offer_category(pet, "Snacks") == "Technik, Freizeit & Sonstiges"
        assert infer_inventory_category(pet)[0] == "Küche & Non-Food"
        assert resolve_ingredient_icon_key(pet) == "pet"
    assert classify_offer_category("CLARKYS Knabbermix", "Snacks", "250 g") == "Snacks & Getränke"
