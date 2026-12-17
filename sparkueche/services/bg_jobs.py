"""Schlanker Daemon-Thread-Tracker für lokale Hintergrund-Aufgaben."""

from __future__ import annotations

import logging
import threading
import uuid
from collections.abc import Callable
from typing import Any

from services.job_progress import JobCancelledError, progress_registry

logger = logging.getLogger("sparkueche.bg_jobs")

_LOCK = threading.Lock()
_RESULTS: dict[str, Any] = {}
_MAX_CACHED_RESULTS = 20


def submit_background_job(label: str, fn: Callable[..., Any]) -> str:
    job_id = uuid.uuid4().hex[:10]
    progress_registry.start(job_id, label)

    def _progress(message: str = "", **kwargs: Any) -> None:
        try:
            progress_registry.update(job_id, message, **kwargs)
        except Exception:
            logger.debug("Fortschritts-Update fehlgeschlagen für Job %s", job_id, exc_info=True)

    def _is_cancelled() -> bool:
        return progress_registry.is_cancelled(job_id)

    def _runner() -> None:
        finished = False
        try:
            result = fn(progress_cb=_progress, cancel_check=_is_cancelled)
            with _LOCK:
                _RESULTS[job_id] = result
                while len(_RESULTS) > _MAX_CACHED_RESULTS:
                    oldest = next(iter(_RESULTS))
                    _RESULTS.pop(oldest, None)
            progress_registry.finish(job_id)
            finished = True
        except JobCancelledError:
            progress_registry.finish(job_id, error="Abgebrochen")
            finished = True
        except Exception as exc:
            logger.exception("Hintergrund-Job %s (%s) fehlgeschlagen", job_id, label)
            progress_registry.finish(job_id, error=str(exc) or "Unbekannter Hintergrundfehler")
            finished = True
        except BaseException as exc:
            logger.exception("Kritischer Abbruch in Hintergrund-Job %s (%s)", job_id, label)
            progress_registry.finish(job_id, error=str(exc) or type(exc).__name__)
            finished = True
            raise
        finally:
            if not finished:
                progress_registry.finish(job_id, error="Unerwarteter Abbruch im Hintergrund-Job")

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
