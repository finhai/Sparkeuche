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
    "followup": 8.0,
    "default": 16.0,
}

_CONDITION = threading.Condition()
_LANES: dict[str, dict[str, Any]] = {
    "vram": {
        "queue": deque(),
        "active": None,
        "last_finished_at": 0.0,
        "previous_model": "",
        "serve_seq": 0,
        "last_served_seq": {},
    },
    "ram": {
        "queue": deque(),
        "active": None,
        "last_finished_at": 0.0,
        "previous_model": "",
        "serve_seq": 0,
        "last_served_seq": {},
    },
}
_DURATIONS: dict[str, deque[float]] = {k: deque(maxlen=12) for k in _COLD_START_DEFAULTS}
_NEXT_ID = 1


class LLMOverloadError(RuntimeError):
    """Strukturierter Backpressure-Fehler für volle Warteschlange, Kontolimits oder RAM-Druck."""

    def __init__(self, message: str, *, status_code: int = 429, retry_after: int = 15) -> None:
        self.status_code = int(status_code)
        self.retry_after = max(1, int(retry_after))
        super().__init__(message)


@dataclass
class _QueueTicket:
    ticket_id: int
    task_label: str
    task_kind: str
    model_name: str
    user_label: str
    lane: str = "vram"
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
    lane: str = "vram"


def classify_task_kind(task_label: str) -> str:
    low = (task_label or "").lower()
    if any(tok in low for tok in ("scan", "bon", "foto", "prospekt", "bild", "vision")):
        return "vision"
    if any(tok in low for tok in ("rückfrage", "rueckfrage", "followup", "frage")):
        return "followup"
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


def get_total_ram_mb() -> float | None:
    """Liest MemTotal (in MB) aus /proc/meminfo unter Linux."""
    try:
        with open("/proc/meminfo", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("MemTotal:"):
                    parts = line.split()
                    if len(parts) >= 2:
                        return round(int(parts[1]) / 1024.0, 1)
    except OSError:
        return None
    return None


def get_cgroup_available_ram_mb() -> float | None:
    """Liest verbleibendes RAM-Limit im systemd/Container-cgroup (v2/v1), falls begrenzt."""
    candidates = (
        ("/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory.current"),
        ("/sys/fs/cgroup/memory/memory.limit_in_bytes", "/sys/fs/cgroup/memory/memory.usage_in_bytes"),
    )
    for max_path, cur_path in candidates:
        try:
            with open(max_path, encoding="utf-8") as fh:
                raw_max = fh.read().strip()
            if not raw_max or raw_max == "max":
                continue
            limit_bytes = int(raw_max)
            # Ignoriere unrealistische Sentinel-Werte bei cgroup v1 (z. B. PAGE_COUNTER_MAX)
            if limit_bytes <= 0 or limit_bytes > (1 << 50):
                continue
            with open(cur_path, encoding="utf-8") as fh:
                cur_bytes = int(fh.read().strip())
            return round(max(0.0, (limit_bytes - cur_bytes) / (1024.0 * 1024.0)), 1)
        except (OSError, ValueError):
            continue
    return None


def get_effective_free_ram_mb() -> float | None:
    """Gibt das Minimum aus System-MemAvailable und cgroup-Restlimit (in MB) zurück."""
    sys_avail = get_available_ram_mb()
    cg_avail = get_cgroup_available_ram_mb()
    if sys_avail is not None and cg_avail is not None:
        return round(min(sys_avail, cg_avail), 1)
    return cg_avail if cg_avail is not None else sys_avail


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


def _norm_lane(lane: str | None) -> str:
    return "ram" if str(lane or "").strip().lower() == "ram" else "vram"


def _estimate_active_remaining_unlocked(now: float, lane: str = "vram") -> float:
    active = _LANES[lane]["active"]
    if active is None or active.started_at is None:
        return 0.0
    elapsed = max(0.0, now - active.started_at)
    return round(max(1.5, active.estimated_s - elapsed), 1)


def _estimate_wait_for_index_unlocked(idx: int, now: float, lane: str = "vram") -> float:
    wait = _estimate_active_remaining_unlocked(now, lane=lane)
    for pos, ticket in enumerate(_LANES[lane]["queue"]):
        if pos >= idx:
            break
        wait += ticket.estimated_s
    return round(wait, 1)


def resolve_dual_llm_route(
    task_kind: str,
    *,
    dual_enabled: bool,
    ram_model: str,
    ram_min_free_mb: float,
    vram_model: str,
) -> dict[str, Any]:
    """Entscheidet anhand von Task-Typ und freiem System-RAM, ob ein Modell im RAM parallel zur GPU läuft."""
    avail_mb = get_available_ram_mb()
    min_mb = max(1024.0, float(ram_min_free_mb or 4096))
    ram_ok = avail_mb is None or avail_mb >= min_mb
    if dual_enabled and task_kind in ("refine", "default", "followup") and ram_ok and (ram_model or "").strip():
        return {
            "lane": "ram",
            "model": ram_model.strip(),
            "num_gpu": 0,
            "min_ram_mb": min_mb,
            "ram_available_mb": avail_mb,
        }
    return {
        "lane": "vram",
        "model": vram_model,
        "num_gpu": None,
        "min_ram_mb": None,
        "ram_available_mb": avail_mb,
    }


def get_llm_queue_status() -> dict[str, Any]:
    max_queue = int(os.getenv("SPARKUECHE_MAX_LLM_QUEUE") or "8")
    now = time.monotonic()
    with _CONDITION:
        vram_lane = _LANES["vram"]
        ram_lane = _LANES["ram"]
        vram_active = vram_lane["active"]
        ram_active = ram_lane["active"]
        active_info = None
        if vram_active is not None:
            elapsed = round(max(0.0, now - (vram_active.started_at or now)), 1)
            remaining = _estimate_active_remaining_unlocked(now, lane="vram")
            active_info = {
                "ticket_id": vram_active.ticket_id,
                "task_label": vram_active.task_label,
                "task_kind": vram_active.task_kind,
                "model_name": vram_active.model_name,
                "user_label": vram_active.user_label,
                "lane": "vram",
                "elapsed_s": elapsed,
                "estimated_s": vram_active.estimated_s,
                "remaining_s": remaining,
            }
        waiting = [
            {
                "position": idx + 1,
                "ticket_id": t.ticket_id,
                "task_label": t.task_label,
                "model_name": t.model_name,
                "user_label": t.user_label,
                "lane": t.lane,
                "estimated_wait_s": _estimate_wait_for_index_unlocked(idx, now, lane="vram"),
            }
            for idx, t in enumerate(vram_lane["queue"])
        ]
        ram_active_info = None
        if ram_active is not None:
            ram_elapsed = round(max(0.0, now - (ram_active.started_at or now)), 1)
            ram_active_info = {
                "ticket_id": ram_active.ticket_id,
                "task_label": ram_active.task_label,
                "task_kind": ram_active.task_kind,
                "model_name": ram_active.model_name,
                "user_label": ram_active.user_label,
                "lane": "ram",
                "elapsed_s": ram_elapsed,
                "remaining_s": _estimate_active_remaining_unlocked(now, lane="ram"),
            }
        total_wait = _estimate_wait_for_index_unlocked(len(vram_lane["queue"]), now, lane="vram") if (vram_active or vram_lane["queue"]) else 0.0
        return {
            "busy": vram_active is not None,
            "fair_queuing": True,
            "active": active_info,
            "waiting_count": len(vram_lane["queue"]),
            "max_queue": max_queue,
            "max_per_user": max(1, int(os.getenv("SPARKUECHE_MAX_LLM_PER_USER") or "3")),
            "waiting": waiting,
            "total_estimated_wait_s": total_wait,
            "avg_durations_s": {k: _avg_duration(k) for k in _COLD_START_DEFAULTS},
            "ram_lane": {
                "busy": ram_active is not None,
                "waiting_count": len(ram_lane["queue"]),
                "active": ram_active_info,
            },
        }


def _check_ram_guard(min_ram_mb: float, cancel_check: Callable[[], bool] | None, progress_cb: Callable[..., Any] | None) -> None:
    if min_ram_mb <= 0:
        return
    deadline = time.monotonic() + 4.0
    while True:
        avail = get_effective_free_ram_mb()
        if avail is None or avail >= min_ram_mb:
            return
        if cancel_check and cancel_check():
            raise JobCancelledError("Anfrage während der RAM-Prüfung abgebrochen.")
        if time.monotonic() >= deadline:
            raise LLMOverloadError(
                f"Serverschutz aktiv: Nur {avail:.0f} MB freier RAM verfügbar (benötigt: mindestens {min_ram_mb:.0f} MB). "
                "Bitte kurz warten, bis laufende Modelle entladen sind.",
                status_code=503,
                retry_after=20,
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
    lane: str = "vram",
    progress_cb: Callable[..., Any] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> Iterator[LLMSlot]:
    """Serialisiert Ollama-Aufrufe pro Lane ('vram' GPU-FIFO bzw. parallele 'ram'-Lane)."""
    global _NEXT_ID

    resolved_lane = _norm_lane(lane)
    max_queue = int(os.getenv("SPARKUECHE_MAX_LLM_QUEUE") or "8")
    max_per_user = max(1, int(os.getenv("SPARKUECHE_MAX_LLM_PER_USER") or "3"))
    wait_limit = float(max_wait_s if max_wait_s is not None else (os.getenv("SPARKUECHE_LLM_QUEUE_WAIT_S") or "240"))
    raw_cooldown = cooldown_s if cooldown_s is not None else float(os.getenv("SPARKUECHE_LLM_COOLDOWN_S") or "2.0")
    effective_cooldown = max(0.0, min(30.0, float(raw_cooldown)))
    default_ram_floor = "2048" if resolved_lane == "ram" else (os.getenv("SPARKUECHE_MIN_LLM_RAM_MB") or "900")
    ram_floor = float(min_ram_mb if min_ram_mb is not None else default_ram_floor)
    kind = classify_task_kind(task_label)
    norm_user = (user_label or "Lokal").strip() or "Lokal"
    starvation_cap_s = 90.0

    def _pick_next_ticket_unlocked(now_ts: float, lane_state: dict[str, Any]) -> _QueueTicket | None:
        q: deque[_QueueTicket] = lane_state["queue"]
        prev_model = lane_state["previous_model"]
        if not q:
            return None

        # Starvation-Schutz: lang wartende Tickets sofort vorziehen
        for candidate in q:
            if (now_ts - candidate.enqueued_at) >= starvation_cap_s:
                return candidate

        # Faire Round-Robin-Auswahl pro Benutzerkonto (niedrigster last_served_seq zuerst)
        last_served: dict[str, int] = lane_state.setdefault("last_served_seq", {})
        first_per_user: dict[str, _QueueTicket] = {}
        for ticket_entry in q:
            if ticket_entry.user_label not in first_per_user:
                first_per_user[ticket_entry.user_label] = ticket_entry

        if len(first_per_user) > 1:
            min_seq = min(last_served.get(u, 0) for u in first_per_user)
            fair_candidates = [t for u, t in first_per_user.items() if last_served.get(u, 0) == min_seq]
            if batch_same_model and prev_model:
                for candidate in fair_candidates:
                    if candidate.model_name == prev_model:
                        return candidate
            return min(fair_candidates, key=lambda t: (t.enqueued_at, t.ticket_id))

        head = q[0]
        if batch_same_model and prev_model and head.model_name != prev_model:
            for candidate in q:
                if candidate.model_name == prev_model:
                    return candidate
        return head

    with _CONDITION:
        lane_state = _LANES[resolved_lane]
        lane_queue: deque[_QueueTicket] = lane_state["queue"]
        if cancel_check and cancel_check():
            raise JobCancelledError("Anfrage wurde vor dem Einreihen abgebrochen.")
        user_in_flight = sum(1 for t in lane_queue if t.user_label == norm_user)
        if lane_state["active"] is not None and lane_state["active"].user_label == norm_user:
            user_in_flight += 1
        if user_in_flight >= max_per_user:
            raise LLMOverloadError(
                f"Für dein Konto laufen bereits {user_in_flight} von maximal {max_per_user} gleichzeitigen KI-Aufträgen. "
                "Bitte warte kurz, bis eine Anfrage abgeschlossen ist.",
                status_code=429,
                retry_after=15,
            )
        if lane_state["active"] is not None and len(lane_queue) >= max_queue:
            est = _estimate_wait_for_index_unlocked(len(lane_queue), time.monotonic(), lane=resolved_lane)
            raise LLMOverloadError(
                f"Die lokale KI-Warteschlange ist voll ({len(lane_queue)}/{max_queue}, ca. {est:.0f} s Wartezeit). "
                "Bitte in einem Moment erneut versuchen.",
                status_code=429,
                retry_after=max(10, min(60, int(round(est or 15)))),
            )
        ticket = _QueueTicket(
            ticket_id=_NEXT_ID,
            task_label=task_label,
            task_kind=kind,
            model_name=model_name,
            user_label=norm_user,
            lane=resolved_lane,
            estimated_s=_avg_duration(kind),
        )
        _NEXT_ID += 1
        lane_queue.append(ticket)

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

                next_ticket = _pick_next_ticket_unlocked(now, lane_state)
                is_next = bool(next_ticket is not None and next_ticket.ticket_id == ticket.ticket_id)
                last_finished = float(lane_state["last_finished_at"])
                cooldown_rem = max(0.0, effective_cooldown - (now - last_finished)) if last_finished > 0 else 0.0
                if lane_state["active"] is None and is_next and cooldown_rem <= 0.0:
                    lane_queue.remove(ticket)
                    ticket.started_at = now
                    lane_state["active"] = ticket
                    lane_state["serve_seq"] = int(lane_state.get("serve_seq") or 0) + 1
                    lane_state.setdefault("last_served_seq", {})[ticket.user_label] = lane_state["serve_seq"]
                    previous_model = str(lane_state["previous_model"] or "")
                    break

                pos = next((i + 1 for i, t in enumerate(lane_queue) if t.ticket_id == ticket.ticket_id), len(lane_queue))
                est_wait = _estimate_wait_for_index_unlocked(pos - 1, now, lane=resolved_lane)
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

                step = min(0.4, max(0.05, cooldown_rem)) if (lane_state["active"] is None and is_next and cooldown_rem > 0) else 0.4
                _CONDITION.wait(timeout=step)
        except BaseException:
            if ticket in lane_queue:
                lane_queue.remove(ticket)
            _CONDITION.notify_all()
            raise

    slot = LLMSlot(
        ticket_id=ticket.ticket_id,
        task_label=task_label,
        model_name=model_name,
        previous_model=previous_model,
        waited_s=round(time.monotonic() - ticket.enqueued_at, 2),
        lane=resolved_lane,
    )
    started = time.monotonic()
    try:
        _check_ram_guard(ram_floor, cancel_check, progress_cb)
        lane_tag = "RAM-Offload" if resolved_lane == "ram" else "lokal"
        emit_progress(
            progress_cb,
            f"Starte {lane_tag}: {task_label} ({model_name})",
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
            lane_state["previous_model"] = model_name
            lane_state["last_finished_at"] = time.monotonic()
            if lane_state["active"] is not None and lane_state["active"].ticket_id == ticket.ticket_id:
                lane_state["active"] = None
            _CONDITION.notify_all()


def reset_queue_state_for_tests() -> None:
    """Hilfsfunktion ausschließlich für isolierte Unit-Tests."""
    global _NEXT_ID
    with _CONDITION:
        for lane_state in _LANES.values():
            lane_state["queue"].clear()
            lane_state["active"] = None
            lane_state["last_finished_at"] = 0.0
            lane_state["previous_model"] = ""
            lane_state["serve_seq"] = 0
            lane_state["last_served_seq"].clear()
        _NEXT_ID = 1
        for dq in _DURATIONS.values():
            dq.clear()
        _CONDITION.notify_all()
