"""Registry für konfigurierte Supermärkte (inkl. optionaler data/custom_stores.json)."""

from __future__ import annotations

from config import get_configured_stores


def get_store_priority() -> tuple[str, ...]:
    return get_configured_stores()
