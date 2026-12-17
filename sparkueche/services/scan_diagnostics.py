"""In-Memory-Diagnoseprotokoll (datensparsam, ohne Bilder oder PII) für Scan-Versuche."""

from __future__ import annotations

import threading
import time
from collections import deque
from typing import Any

_LOCK = threading.Lock()
_MAX_ENTRIES = 30
_ENTRIES: deque[dict[str, Any]] = deque(maxlen=_MAX_ENTRIES)


def record_scan_diagnostic(
    *,
    scan_type: str,
    stage: str,
    engine: str = "",
    status: str = "ok",
    duration_ms: int = 0,
    frames: int = 0,
    tiles: int = 0,
    ocr_chars: int = 0,
    ocr_items: int = 0,
    final_items: int = 0,
    store: str = "",
    model: str = "",
    error: str = "",
    sample: str = "",
) -> None:
    entry = {
        "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "scanType": str(scan_type or "")[:24],
        "stage": str(stage or "")[:40],
        "engine": str(engine or "")[:48],
        "status": str(status or "ok")[:24],
        "durationMs": max(0, int(duration_ms)),
        "frames": max(0, int(frames)),
        "tiles": max(0, int(tiles)),
        "ocrChars": max(0, int(ocr_chars)),
        "ocrItems": max(0, int(ocr_items)),
        "finalItems": max(0, int(final_items)),
        "store": str(store or "")[:48],
        "model": str(model or "")[:64],
        "error": str(error or "")[:260],
        "sample": str(sample or "")[:200],
    }
    with _LOCK:
        _ENTRIES.appendleft(entry)


def list_scan_diagnostics(limit: int = 20) -> list[dict[str, Any]]:
    bounded = max(1, min(_MAX_ENTRIES, int(limit)))
    with _LOCK:
        return list(_ENTRIES)[:bounded]


def clear_scan_diagnostics_for_tests() -> None:
    with _LOCK:
        _ENTRIES.clear()
