"""Laufzeitbezogener Fortschritts-Tracker mit Abbruchsignal (JobCancelledError)."""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field
from typing import Any


class JobCancelledError(RuntimeError):
    """Wird ausgelöst, wenn ein laufender oder wartender lokaler KI-Job abgebrochen wird."""


@dataclass
class JobProgressState:
    job_id: str
    label: str
    message: str = "Initialisiere …"
    phase: str = "queued"
    queue_position: int = 0
    estimated_wait_s: float = 0.0
    active_model: str = ""
    live_chars: int = 0
    live_snippet: str = ""
    started_at: float = field(default_factory=time.monotonic)
    updated_at: float = field(default_factory=time.monotonic)
    cancelled: bool = False
    done: bool = False
    error: str = ""


_FINISHED_TTL_S = 3600.0
_MAX_FINISHED_JOBS = 64


class JobProgressRegistry:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._jobs: dict[str, JobProgressState] = {}

    def _prune_finished_locked(self, now: float | None = None) -> None:
        ts = time.monotonic() if now is None else now
        expired = [
            jid
            for jid, st in self._jobs.items()
            if st.done and (ts - st.updated_at) > _FINISHED_TTL_S
        ]
        for jid in expired:
            self._jobs.pop(jid, None)

        finished = [(jid, st.updated_at) for jid, st in self._jobs.items() if st.done]
        if len(finished) > _MAX_FINISHED_JOBS:
            finished.sort(key=lambda item: item[1])
            to_drop = len(finished) - _MAX_FINISHED_JOBS
            for jid, _ in finished[:to_drop]:
                self._jobs.pop(jid, None)

    def start(self, job_id: str, label: str) -> JobProgressState:
        state = JobProgressState(job_id=job_id, label=label)
        with self._lock:
            self._prune_finished_locked(state.started_at)
            self._jobs[job_id] = state
        return state

    def update(self, job_id: str, message: str = "", **kwargs: Any) -> None:
        with self._lock:
            state = self._jobs.get(job_id)
            if not state:
                return
            if message:
                state.message = message
            for key, value in kwargs.items():
                if hasattr(state, key):
                    setattr(state, key, value)
            state.updated_at = time.monotonic()

    def cancel(self, job_id: str) -> None:
        with self._lock:
            state = self._jobs.get(job_id)
            if state:
                state.cancelled = True
                state.message = "Abbruch angefordert …"
                state.updated_at = time.monotonic()

    def is_cancelled(self, job_id: str) -> bool:
        with self._lock:
            state = self._jobs.get(job_id)
            return bool(state and state.cancelled)

    def finish(self, job_id: str, *, error: str = "") -> None:
        with self._lock:
            state = self._jobs.get(job_id)
            if not state:
                return
            now = time.monotonic()
            state.done = True
            state.error = error
            state.phase = "error" if error else ("cancelled" if state.cancelled else "done")
            state.updated_at = now
            self._prune_finished_locked(now)

    def get(self, job_id: str) -> dict[str, Any] | None:
        with self._lock:
            state = self._jobs.get(job_id)
            if not state:
                return None
            return {
                "job_id": state.job_id,
                "label": state.label,
                "message": state.message,
                "phase": state.phase,
                "queue_position": state.queue_position,
                "estimated_wait_s": state.estimated_wait_s,
                "active_model": state.active_model,
                "live_chars": state.live_chars,
                "live_snippet": state.live_snippet,
                "elapsed_s": round(time.monotonic() - state.started_at, 1),
                "cancelled": state.cancelled,
                "done": state.done,
                "error": state.error,
            }

    def list_active(self) -> list[dict[str, Any]]:
        with self._lock:
            ids = [jid for jid, st in self._jobs.items() if not st.done]
        return [item for jid in ids if (item := self.get(jid)) is not None]


progress_registry = JobProgressRegistry()
