"""Tests für FIFO-LLM-Queue, Abbruch, emit_progress, Icon-Komposita, Foto-Scoring, Refiner und Budget-Pacing."""

from __future__ import annotations

import threading
import time
from datetime import date

import pytest

from db.budget_repo import calculate_budget_pacing
from services.ingredient_icons import resolve_ingredient_icon_key, score_product_photo_candidate
from services.job_progress import JobCancelledError
from services.llm_queue import (
    acquire_llm_slot,
    emit_progress,
    get_llm_queue_status,
    reset_queue_state_for_tests,
)
from services.offers.refiner import _derive_offer_category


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
