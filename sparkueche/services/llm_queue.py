"""Zentrale faire FIFO-Warteschlange mit Wartezeitschätzung und RAM-Schutz für Ollama."""

from __future__ import annotations

import inspect
import os
import threading
import time
from collections import deque
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any

from services.job_progress import JobCancelledError

_COLD_START_DEFAULTS: dict[str, float] = {
    "vision": 24.0,
    "recipe": 22.0,
    "refine": 10.0,
    "default": 16.0,
}

_CONDITION = threading.Condition()
_QUEUE: deque[_QueueTicket] = deque()
_ACTIVE: _QueueTicket | None = None
_LAST_FINISHED_AT: float = 0.0
_PREVIOUS_MODEL: str = ""
_DURATIONS: dict[str, deque[float]] = {k: deque(maxlen=12) for k in _COLD_START_DEFAULTS}
_NEXT_ID = 1


@dataclass
class _QueueTicket:
    ticket_id: int
    task_label: str
    task_kind: str
    model_name: str
    user_label: str
    enqueued_at: float = field(default_factory=time.monotonic)
    started_at: float | None = None
    estimated_s: float = 16.0


@dataclass(frozen=True)
class LLMSlot:
    ticket_id: int
    task_label: str
    model_name: str
    previous_model: str
    waited_s: float


def classify_task_kind(task_label: str) -> str:
    low = (task_label or "").lower()
    if any(tok in low for tok in ("scan", "bon", "foto", "prospekt", "bild", "vision")):
        return "vision"
    if any(tok in low for tok in ("bereinig", "refine", "kategor", "angebot")):
        return "refine"
    if any(tok in low for tok in ("rezept", "reste", "wochenplan", "plan", "koch")):
        return "recipe"
    return "default"


def _avg_duration(kind: str) -> float:
    history = _DURATIONS.get(kind)
    if history:
        return round(sum(history) / len(history), 1)
    return _COLD_START_DEFAULTS.get(kind, _COLD_START_DEFAULTS["default"])


def get_available_ram_mb() -> float | None:
    """Liest MemAvailable (in MB) aus /proc/meminfo unter Linux."""
    try:
        with open("/proc/meminfo", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("MemAvailable:"):
                    parts = line.split()
                    if len(parts) >= 2:
                        return round(int(parts[1]) / 1024.0, 1)
    except OSError:
        return None
    return None


def emit_progress(progress_cb: Callable[..., Any] | None, message: str = "", **kwargs: Any) -> None:
    """Ruft sowohl Callable[[str], None] als auch Keyword-Callbacks sicher ohne TypeError auf."""
    if progress_cb is None:
        return
    try:
        sig = inspect.signature(progress_cb)
    except (TypeError, ValueError):
        progress_cb(message)
        return

    params = list(sig.parameters.values())
    has_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params)
    if has_var_kw:
        has_pos = any(p.kind in (inspect.Parameter.POSITIONAL_ONLY, inspect.Parameter.POSITIONAL_OR_KEYWORD) for p in params)
        if has_pos and "message" not in kwargs:
            progress_cb(message, **kwargs)
        else:
            progress_cb(message=message, **kwargs)
        return

    accepted_kw = {
        k: v
        for k, v in kwargs.items()
        if k in sig.parameters and sig.parameters[k].kind in (inspect.Parameter.POSITIONAL_OR_KEYWORD, inspect.Parameter.KEYWORD_ONLY)
    }
    pos_params = [
        p for p in params if p.kind in (inspect.Parameter.POSITIONAL_ONLY, inspect.Parameter.POSITIONAL_OR_KEYWORD)
    ]
    if "message" in sig.parameters and sig.parameters["message"].kind == inspect.Parameter.KEYWORD_ONLY:
        progress_cb(message=message, **accepted_kw)
    elif pos_params:
        if accepted_kw:
            progress_cb(message, **accepted_kw)
        else:
            progress_cb(message)
    else:
        progress_cb()


def _estimate_active_remaining_unlocked(now: float) -> float:
    if _ACTIVE is None or _ACTIVE.started_at is None:
        return 0.0
    elapsed = max(0.0, now - _ACTIVE.started_at)
    return round(max(1.5, _ACTIVE.estimated_s - elapsed), 1)


def _estimate_wait_for_index_unlocked(idx: int, now: float) -> float:
    wait = _estimate_active_remaining_unlocked(now)
    for pos, ticket in enumerate(_QUEUE):
        if pos >= idx:
            break
        wait += ticket.estimated_s
    return round(wait, 1)


def get_llm_queue_status() -> dict[str, Any]:
    max_queue = int(os.getenv("SPARKUECHE_MAX_LLM_QUEUE") or "8")
    now = time.monotonic()
    with _CONDITION:
        active_info = None
        if _ACTIVE is not None:
            elapsed = round(max(0.0, now - (_ACTIVE.started_at or now)), 1)
            remaining = _estimate_active_remaining_unlocked(now)
            active_info = {
                "ticket_id": _ACTIVE.ticket_id,
                "task_label": _ACTIVE.task_label,
                "task_kind": _ACTIVE.task_kind,
                "model_name": _ACTIVE.model_name,
                "user_label": _ACTIVE.user_label,
                "elapsed_s": elapsed,
                "estimated_s": _ACTIVE.estimated_s,
                "remaining_s": remaining,
            }
        waiting = [
            {
                "position": idx + 1,
                "ticket_id": t.ticket_id,
                "task_label": t.task_label,
                "model_name": t.model_name,
                "user_label": t.user_label,
                "estimated_wait_s": _estimate_wait_for_index_unlocked(idx, now),
            }
            for idx, t in enumerate(_QUEUE)
        ]
        total_wait = _estimate_wait_for_index_unlocked(len(_QUEUE), now) if (_ACTIVE or _QUEUE) else 0.0
        return {
            "busy": _ACTIVE is not None,
            "active": active_info,
            "waiting_count": len(_QUEUE),
            "max_queue": max_queue,
            "max_per_user": max(1, int(os.getenv("SPARKUECHE_MAX_LLM_PER_USER") or "3")),
            "waiting": waiting,
            "total_estimated_wait_s": total_wait,
            "avg_durations_s": {k: _avg_duration(k) for k in _COLD_START_DEFAULTS},
        }


def _check_ram_guard(min_ram_mb: float, cancel_check: Callable[[], bool] | None, progress_cb: Callable[..., Any] | None) -> None:
    if min_ram_mb <= 0:
        return
    deadline = time.monotonic() + 4.0
    while True:
        avail = get_available_ram_mb()
        if avail is None or avail >= min_ram_mb:
            return
        if cancel_check and cancel_check():
            raise JobCancelledError("Anfrage während der RAM-Prüfung abgebrochen.")
        if time.monotonic() >= deadline:
            raise RuntimeError(
                f"Serverschutz aktiv: Nur {avail:.0f} MB freier RAM verfügbar (benötigt: mindestens {min_ram_mb:.0f} MB). "
                "Bitte kurz warten, bis laufende Modelle entladen sind."
            )
        emit_progress(progress_cb, f"Warte auf freien Arbeitsspeicher ({avail:.0f} / {min_ram_mb:.0f} MB) …", phase="ram_wait")
        time.sleep(0.35)


@contextmanager
def acquire_llm_slot(
    task_label: str,
    model_name: str,
    user_label: str = "Lokal",
    min_ram_mb: float | None = None,
    max_wait_s: float | None = None,
    cooldown_s: float | None = None,
    batch_same_model: bool = True,
    progress_cb: Callable[..., Any] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> Iterator[LLMSlot]:
    """Serialisiert lokale Ollama-Aufrufe mit optionaler Netzteil-Pause und Modell-Affinität."""
    global _ACTIVE, _LAST_FINISHED_AT, _NEXT_ID, _PREVIOUS_MODEL

    max_queue = int(os.getenv("SPARKUECHE_MAX_LLM_QUEUE") or "8")
    max_per_user = max(1, int(os.getenv("SPARKUECHE_MAX_LLM_PER_USER") or "3"))
    wait_limit = float(max_wait_s if max_wait_s is not None else (os.getenv("SPARKUECHE_LLM_QUEUE_WAIT_S") or "240"))
    raw_cooldown = cooldown_s if cooldown_s is not None else float(os.getenv("SPARKUECHE_LLM_COOLDOWN_S") or "2.0")
    effective_cooldown = max(0.0, min(30.0, float(raw_cooldown)))
    ram_floor = float(min_ram_mb if min_ram_mb is not None else (os.getenv("SPARKUECHE_MIN_LLM_RAM_MB") or "900"))
    kind = classify_task_kind(task_label)
    norm_user = (user_label or "Lokal").strip() or "Lokal"
    starvation_cap_s = 90.0

    def _pick_next_ticket_unlocked(now_ts: float) -> _QueueTicket | None:
        if not _QUEUE:
            return None
        head = _QUEUE[0]
        if batch_same_model and _PREVIOUS_MODEL and head.model_name != _PREVIOUS_MODEL:
            if (now_ts - head.enqueued_at) < starvation_cap_s:
                for candidate in _QUEUE:
                    if candidate.model_name == _PREVIOUS_MODEL:
                        return candidate
        return head

    with _CONDITION:
        if cancel_check and cancel_check():
            raise JobCancelledError("Anfrage wurde vor dem Einreihen abgebrochen.")
        user_in_flight = sum(1 for t in _QUEUE if t.user_label == norm_user)
        if _ACTIVE is not None and _ACTIVE.user_label == norm_user:
            user_in_flight += 1
        if user_in_flight >= max_per_user:
            raise RuntimeError(
                f"Für dein Konto laufen bereits {user_in_flight} von maximal {max_per_user} gleichzeitigen KI-Aufträgen. "
                "Bitte warte kurz, bis eine Anfrage abgeschlossen ist."
            )
        if _ACTIVE is not None and len(_QUEUE) >= max_queue:
            est = _estimate_wait_for_index_unlocked(len(_QUEUE), time.monotonic())
            raise RuntimeError(
                f"Die lokale KI-Warteschlange ist voll ({len(_QUEUE)}/{max_queue}, ca. {est:.0f} s Wartezeit). "
                "Bitte in einem Moment erneut versuchen."
            )
        ticket = _QueueTicket(
            ticket_id=_NEXT_ID,
            task_label=task_label,
            task_kind=kind,
            model_name=model_name,
            user_label=norm_user,
            estimated_s=_avg_duration(kind),
        )
        _NEXT_ID += 1
        _QUEUE.append(ticket)

        last_emit = 0.0
        try:
            while True:
                if cancel_check and cancel_check():
                    raise JobCancelledError(f"'{task_label}' in der Warteschlange abgebrochen.")

                now = time.monotonic()
                waited = now - ticket.enqueued_at
                if waited > wait_limit:
                    raise TimeoutError(
                        f"Zeitüberschreitung in der KI-Warteschlange nach {wait_limit:.0f} s für '{task_label}'."
                    )

                next_ticket = _pick_next_ticket_unlocked(now)
                is_next = bool(next_ticket is not None and next_ticket.ticket_id == ticket.ticket_id)
                cooldown_rem = max(0.0, effective_cooldown - (now - _LAST_FINISHED_AT)) if _LAST_FINISHED_AT > 0 else 0.0
                if _ACTIVE is None and is_next and cooldown_rem <= 0.0:
                    _QUEUE.remove(ticket)
                    ticket.started_at = now
                    _ACTIVE = ticket
                    previous_model = _PREVIOUS_MODEL
                    break

                pos = next((i + 1 for i, t in enumerate(_QUEUE) if t.ticket_id == ticket.ticket_id), len(_QUEUE))
                est_wait = _estimate_wait_for_index_unlocked(pos - 1, now)
                if last_emit == 0.0 or (now - last_emit) >= 1.2:
                    emit_progress(
                        progress_cb,
                        f"Warteschlange Position {pos} · geschätzte Wartezeit ca. {est_wait:.0f} s",
                        phase="queued",
                        queue_position=pos,
                        estimated_wait_s=est_wait,
                        active_model=model_name,
                    )
                    last_emit = now

                step = min(0.4, max(0.05, cooldown_rem)) if (_ACTIVE is None and is_next and cooldown_rem > 0) else 0.4
                _CONDITION.wait(timeout=step)
        except BaseException:
            if ticket in _QUEUE:
                _QUEUE.remove(ticket)
            _CONDITION.notify_all()
            raise

    slot = LLMSlot(
        ticket_id=ticket.ticket_id,
        task_label=task_label,
        model_name=model_name,
        previous_model=previous_model,
        waited_s=round(time.monotonic() - ticket.enqueued_at, 2),
    )
    started = time.monotonic()
    try:
        _check_ram_guard(ram_floor, cancel_check, progress_cb)
        emit_progress(
            progress_cb,
            f"Starte lokal: {task_label} ({model_name})",
            phase="running",
            queue_position=0,
            estimated_wait_s=0.0,
            active_model=model_name,
        )
        yield slot
    finally:
        duration = max(0.05, time.monotonic() - started)
        with _CONDITION:
            _DURATIONS[kind].append(duration)
            _PREVIOUS_MODEL = model_name
            _LAST_FINISHED_AT = time.monotonic()
            if _ACTIVE is not None and _ACTIVE.ticket_id == ticket.ticket_id:
                _ACTIVE = None
            _CONDITION.notify_all()


def reset_queue_state_for_tests() -> None:
    """Hilfsfunktion ausschließlich für isolierte Unit-Tests."""
    global _ACTIVE, _LAST_FINISHED_AT, _PREVIOUS_MODEL, _NEXT_ID
    with _CONDITION:
        _QUEUE.clear()
        _ACTIVE = None
        _LAST_FINISHED_AT = 0.0
        _PREVIOUS_MODEL = ""
        _NEXT_ID = 1
        for dq in _DURATIONS.values():
            dq.clear()
        _CONDITION.notify_all()
