"""Schlanker Daemon-Thread-Tracker für lokale Hintergrund-Aufgaben."""

from __future__ import annotations

import threading
import uuid
from collections.abc import Callable
from typing import Any

from services.job_progress import JobCancelledError, progress_registry

_LOCK = threading.Lock()
_RESULTS: dict[str, Any] = {}
_MAX_CACHED_RESULTS = 20


def submit_background_job(label: str, fn: Callable[..., Any]) -> str:
    job_id = uuid.uuid4().hex[:10]
    progress_registry.start(job_id, label)

    def _progress(message: str = "", **kwargs: Any) -> None:
        progress_registry.update(job_id, message, **kwargs)

    def _is_cancelled() -> bool:
        return progress_registry.is_cancelled(job_id)

    def _runner() -> None:
        try:
            result = fn(progress_cb=_progress, cancel_check=_is_cancelled)
            with _LOCK:
                _RESULTS[job_id] = result
                while len(_RESULTS) > _MAX_CACHED_RESULTS:
                    oldest = next(iter(_RESULTS))
                    _RESULTS.pop(oldest, None)
            progress_registry.finish(job_id)
        except JobCancelledError:
            progress_registry.finish(job_id, error="Abgebrochen")
        except Exception as exc:
            progress_registry.finish(job_id, error=str(exc))

    thread = threading.Thread(target=_runner, name=f"sparkueche-job-{job_id}", daemon=True)
    thread.start()
    return job_id


def cancel_background_job(job_id: str) -> None:
    progress_registry.cancel(job_id)


def get_job_status(job_id: str) -> dict[str, Any] | None:
    return progress_registry.get(job_id)


def get_job_result(job_id: str) -> Any | None:
    with _LOCK:
        return _RESULTS.get(job_id)


def pop_job_result(job_id: str) -> Any | None:
    with _LOCK:
        return _RESULTS.pop(job_id, None)


def list_active_jobs() -> list[dict[str, Any]]:
    return progress_registry.list_active()
