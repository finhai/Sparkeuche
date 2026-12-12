"""Lokaler Haushalts-Produktkatalog (EAN/Barcode + normalisierter Name) für dauerhafte Produktfotos."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from config import INVENTORY_CATEGORIES
from db.connection import get_connection
from services.ingredient_icons import (
    is_non_food_drugstore_or_pet,
    is_non_food_lighting_or_hardware,
    sanitize_product_name,
)

_WS_RE = re.compile(r"\s+")
_KEY_CLEAN_RE = re.compile(r"[^a-z0-9äöüß]+")
_NON_DIGIT_RE = re.compile(r"[^0-9]")
_ALLOWED_SOURCES: frozenset[str] = frozenset(
    {"manual", "barcode", "offer", "catalog", "openfoodfacts", "openbeautyfacts", "openproductsfacts"}
)


def normalize_ean(raw: str | None) -> str:
    """Normalisiert EAN-8 / UPC-A / EAN-13 / GTIN-14 auf reine Ziffern (sonst leer)."""
    digits = _NON_DIGIT_RE.sub("", str(raw or "").strip())
    if 8 <= len(digits) <= 14:
        return digits
    return ""


def _slug_part(text: str | None) -> str:
    low = _WS_RE.sub(" ", str(text or "").strip().lower())
    return _KEY_CLEAN_RE.sub(" ", low).strip()


def build_match_key(name: str, *, brand: str = "", packaging: str = "") -> str:
    """Erzeugt einen stabilen Schlüssel aus Produktname, optionaler Marke und Verpackung."""
    base_name = _slug_part(name)
    base_brand = _slug_part(brand)
    base_pkg = _slug_part(packaging)
    if base_brand and base_brand in base_name:
        base_brand = ""
    parts = [p for p in (base_brand, base_name) if p]
    core = " ".join(parts)
    return f"{core}::{base_pkg}" if (core and base_pkg) else core


def _safe_category(raw: str | None) -> str:
    cleaned = str(raw or "").strip()
    return cleaned if cleaned in INVENTORY_CATEGORIES else "Trocken & Konserven"


def _safe_source(raw: str | None) -> str:
    cleaned = str(raw or "").strip().lower()
    return cleaned if cleaned in _ALLOWED_SOURCES else "manual"


def get_by_id(entry_id: int, *, db_path: str | Path | None = None) -> dict[str, Any] | None:
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT * FROM product_catalog WHERE id = ?", (int(entry_id),)).fetchone()
    return dict(row) if row else None


def get_by_ean(raw_ean: str, *, db_path: str | Path | None = None) -> dict[str, Any] | None:
    ean = normalize_ean(raw_ean)
    if not ean:
        return None
    with get_connection(db_path) as conn:
        row = conn.execute("SELECT * FROM product_catalog WHERE ean = ? LIMIT 1", (ean,)).fetchone()
    return dict(row) if row else None


def find_best_match(
    name: str,
    *,
    ean: str = "",
    brand: str = "",
    packaging: str = "",
    db_path: str | Path | None = None,
) -> dict[str, Any] | None:
    """Liefert nur exakte Treffer (EAN zuerst, sonst exakter Name/Marke+Verpackungs-Schlüssel)."""
    clean_ean = normalize_ean(ean)
    if clean_ean:
        by_ean = get_by_ean(clean_ean, db_path=db_path)
        if by_ean:
            return by_ean

    clean_name = sanitize_product_name(name) or name
    q_is_hardware = is_non_food_lighting_or_hardware(clean_name)
    q_is_drugstore = is_non_food_drugstore_or_pet(clean_name)

    def _is_compatible(row: Any) -> bool:
        if not row:
            return False
        cand_text = f"{row['name'] or ''} {row['brand'] or ''}".strip()
        if not q_is_hardware and is_non_food_lighting_or_hardware(cand_text):
            return False
        if not q_is_hardware and not q_is_drugstore and is_non_food_drugstore_or_pet(cand_text):
            return False
        return True

    keys: list[str] = []
    for candidate_key in (
        build_match_key(clean_name, brand=brand, packaging=packaging),
        build_match_key(clean_name, packaging=packaging),
        build_match_key(clean_name, brand=brand),
        build_match_key(clean_name),
        build_match_key(name, brand=brand, packaging=packaging),
        build_match_key(name),
    ):
        if candidate_key and candidate_key not in keys:
            keys.append(candidate_key)

    if not keys:
        return None

    with get_connection(db_path) as conn:
        for key in keys:
            row = conn.execute(
                "SELECT * FROM product_catalog WHERE match_key = ? ORDER BY verified DESC, use_count DESC, id DESC LIMIT 1",
                (key,),
            ).fetchone()
            if row and _is_compatible(row):
                return dict(row)
        # Fallback: exact bare name match regardless of stored packaging if user did not specify one
        bare = _slug_part(clean_name)
        if bare and not packaging:
            row = conn.execute(
                "SELECT * FROM product_catalog WHERE lower(trim(name)) = ? ORDER BY verified DESC, use_count DESC, id DESC LIMIT 1",
                (_WS_RE.sub(" ", clean_name.strip().lower()),),
            ).fetchone()
            if row and _is_compatible(row):
                return dict(row)
    return None


def search_catalog(
    query: str = "",
    *,
    limit: int = 80,
    db_path: str | Path | None = None,
) -> list[dict[str, Any]]:
    capped = max(1, min(300, int(limit)))
    cleaned = _WS_RE.sub(" ", (query or "").strip())
    with get_connection(db_path) as conn:
        if not cleaned:
            rows = conn.execute(
                "SELECT * FROM product_catalog ORDER BY updated_at DESC, use_count DESC, id DESC LIMIT ?",
                (capped,),
            ).fetchall()
        else:
            digits = normalize_ean(cleaned)
            like = f"%{cleaned.lower()}%"
            if digits:
                rows = conn.execute(
                    """
                    SELECT * FROM product_catalog
                    WHERE ean = ? OR lower(name) LIKE ? OR lower(brand) LIKE ? OR lower(store) LIKE ?
                    ORDER BY CASE WHEN ean = ? THEN 0 ELSE 1 END, verified DESC, use_count DESC, id DESC
                    LIMIT ?
                    """,
                    (digits, like, like, like, digits, capped),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT * FROM product_catalog
                    WHERE ean LIKE ? OR lower(name) LIKE ? OR lower(brand) LIKE ? OR lower(store) LIKE ?
                    ORDER BY verified DESC, use_count DESC, id DESC
                    LIMIT ?
                    """,
                    (like, like, like, like, capped),
                ).fetchall()
    return [dict(r) for r in rows]


def upsert_catalog_entry(
    *,
    name: str,
    ean: str = "",
    brand: str = "",
    quantity_label: str = "",
    category: str = "Trocken & Konserven",
    packaging: str = "",
    store: str = "",
    default_shelf_life_days: int = 14,
    image_url: str = "",
    image_source: str = "manual",
    verified: bool = True,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    raw_clean = sanitize_product_name(name) or (name or "").strip()
    clean_name = _WS_RE.sub(" ", raw_clean)[:140]
    if not clean_name:
        raise ValueError("Produktname darf nicht leer sein.")
    clean_ean = normalize_ean(ean)
    clean_brand = _WS_RE.sub(" ", (brand or "").strip())[:80]
    clean_qty = _WS_RE.sub(" ", (quantity_label or "").strip())[:60]
    clean_cat = _safe_category(category)
    clean_pkg = _slug_part(packaging)[:24]
    clean_store = _WS_RE.sub(" ", (store or "").strip())[:60]
    clean_days = max(1, min(1825, int(default_shelf_life_days or 14)))
    clean_img = (image_url or "").strip()[:300]
    clean_src = _safe_source(image_source)
    match_key = build_match_key(clean_name, brand=clean_brand, packaging=clean_pkg) or f"ean::{clean_ean}"

    with get_connection(db_path) as conn:
        existing = None
        if clean_ean:
            existing = conn.execute("SELECT * FROM product_catalog WHERE ean = ? LIMIT 1", (clean_ean,)).fetchone()
        if existing is None:
            existing = conn.execute("SELECT * FROM product_catalog WHERE match_key = ? LIMIT 1", (match_key,)).fetchone()

        if existing is not None:
            next_ean = clean_ean or str(existing["ean"] or "")
            # Protect unique partial index if another row already claimed next_ean
            if next_ean and next_ean != str(existing["ean"] or ""):
                conflict = conn.execute(
                    "SELECT id FROM product_catalog WHERE ean = ? AND id != ?",
                    (next_ean, int(existing["id"])),
                ).fetchone()
                if conflict:
                    next_ean = str(existing["ean"] or "")
            next_img = clean_img or str(existing["image_url"] or "")
            next_src = clean_src if clean_img else str(existing["image_source"] or clean_src)
            next_verified = 1 if (verified or int(existing["verified"] or 0) == 1) else 0
            conn.execute(
                """
                UPDATE product_catalog
                SET ean = ?,
                    name = ?,
                    brand = ?,
                    quantity_label = ?,
                    category = ?,
                    packaging = ?,
                    store = ?,
                    default_shelf_life_days = ?,
                    image_url = ?,
                    image_source = ?,
                    verified = ?,
                    use_count = use_count + 1,
                    updated_at = datetime('now', 'localtime')
                WHERE id = ?
                """,
                (
                    next_ean,
                    clean_name,
                    clean_brand or str(existing["brand"] or ""),
                    clean_qty or str(existing["quantity_label"] or ""),
                    clean_cat if category else str(existing["category"] or clean_cat),
                    clean_pkg or str(existing["packaging"] or ""),
                    clean_store or str(existing["store"] or ""),
                    clean_days,
                    next_img,
                    next_src,
                    next_verified,
                    int(existing["id"]),
                ),
            )
            row = conn.execute("SELECT * FROM product_catalog WHERE id = ?", (int(existing["id"]),)).fetchone()
            return dict(row)

        cur = conn.execute(
            """
            INSERT INTO product_catalog (
                ean, match_key, name, brand, quantity_label, category, packaging,
                store, default_shelf_life_days, image_url, image_source, verified, use_count, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now', 'localtime'), datetime('now', 'localtime'))
            """,
            (
                clean_ean,
                match_key,
                clean_name,
                clean_brand,
                clean_qty,
                clean_cat,
                clean_pkg,
                clean_store,
                clean_days,
                clean_img,
                clean_src,
                1 if verified else 0,
            ),
        )
        row = conn.execute("SELECT * FROM product_catalog WHERE id = ?", (int(cur.lastrowid),)).fetchone()
        return dict(row)


def delete_catalog_entry(entry_id: int, *, db_path: str | Path | None = None) -> bool:
    with get_connection(db_path) as conn:
        cur = conn.execute("DELETE FROM product_catalog WHERE id = ?", (int(entry_id),))
        return cur.rowcount > 0
