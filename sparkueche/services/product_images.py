"""Upload-Zuschnitt (0-1000 bbox), sichere Bild-Speicherung und Produktfoto-Kandidatensuche."""

from __future__ import annotations

import hashlib
import io
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlencode

import config
from db.offers_repo import list_offers
from services.ingredient_icons import (
    CONTAINER_LABELS_DE,
    PROTECTED_ICON_KEYS,
    container_search_hint,
    detect_container_kind,
    resolve_ingredient_icon_key,
    score_product_photo_candidate,
    strip_white_outer_background,
)
from services.net_safety import is_confined_data_image_path, safe_http_get_bytes, safe_http_get_json


def crop_normalized_bbox(image_bytes: bytes, bbox: list[int], *, padding_px: int = 8) -> bytes:
    """Schneidet eine normalisierte [ymin, xmin, ymax, xmax] (0-1000) Box aus."""
    from PIL import Image, ImageOps

    with Image.open(io.BytesIO(image_bytes)) as raw:
        img = ImageOps.exif_transpose(raw).convert("RGB")
        w, h = img.size
        ymin, xmin, ymax, xmax = bbox
        left = max(0, int(xmin / 1000.0 * w) - padding_px)
        top = max(0, int(ymin / 1000.0 * h) - padding_px)
        right = min(w, int(xmax / 1000.0 * w) + padding_px)
        bottom = min(h, int(ymax / 1000.0 * h) + padding_px)
        cropped = img.crop((left, top, max(left + 1, right), max(top + 1, bottom)))
        cropped.thumbnail((512, 512), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        cropped.save(buf, format="WEBP", quality=86)
        return buf.getvalue()


def user_image_dir(user_id: int) -> Path:
    import os

    user_root = config.DATA_DIR / f"user_{int(user_id)}"
    img_dir = user_root / "images"
    img_dir.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(user_root, 0o700)
        os.chmod(img_dir, 0o700)
    except OSError:
        pass
    return img_dir


def save_uploaded_product_icon(
    label: str,
    image_bytes: bytes,
    *,
    user_id: int | None = None,
    target_dir: Path | None = None,
) -> str:
    icon_key = resolve_ingredient_icon_key(label)
    if icon_key in PROTECTED_ICON_KEYS and label.strip().lower() in ("tomatenmark", "tomato paste"):
        digest = hashlib.sha256(image_bytes).hexdigest()[:8]
        filename = f"custom_{icon_key}_{digest}_v5.png"
    else:
        digest = hashlib.sha256(label.strip().lower().encode("utf-8")).hexdigest()[:10]
        filename = f"item_{digest}_v5.png"
    if target_dir is not None:
        dest_dir = target_dir
    elif user_id is not None:
        dest_dir = user_image_dir(user_id)
    else:
        dest_dir = config.ICON_DIR
    dest_dir.mkdir(parents=True, exist_ok=True)
    cleaned = strip_white_outer_background(image_bytes)
    out_path = dest_dir / filename
    out_path.write_bytes(cleaned)
    return str(out_path.relative_to(config.BASE_DIR))


def download_and_cache_product_image(label: str, url: str, *, user_id: int | None = None) -> str | None:
    fetched = safe_http_get_bytes(url, timeout=8.0, max_bytes=4 * 1024 * 1024)
    if not fetched:
        return None
    raw_bytes, _ = fetched
    try:
        rel_path = save_uploaded_product_icon(label, raw_bytes, user_id=user_id)
    except Exception:
        return None
    return rel_path if is_confined_data_image_path(rel_path, user_id=user_id) else None


def _to_preview_image_url(raw_url: str) -> str:
    cleaned = (raw_url or "").strip()
    if cleaned.startswith("data/"):
        return f"/api/media?path={quote(cleaned, safe='/')}"
    return cleaned


def search_product_photo_candidates(query: str, *, limit: int = 8, packaging: str = "") -> list[dict[str, Any]]:
    """Sucht marken- & verpackungsbewertete HD-Kandidaten aus Angeboten, OpenFoodFacts DE und SearXNG."""
    candidates: list[dict[str, Any]] = []
    q_clean = (query or "").strip()
    if not q_clean:
        return candidates

    explicit_pkg = (packaging or "").strip().lower()
    if explicit_pkg == "auto" or explicit_pkg not in CONTAINER_LABELS_DE:
        explicit_pkg = ""
    expected_container = explicit_pkg or detect_container_kind(q_clean, apply_defaults=True)
    hint = container_search_hint(expected_container)
    scoring_query = f"{q_clean} {hint}".strip() if (explicit_pkg and hint and hint.lower() not in q_clean.lower()) else q_clean
    search_query = f"{q_clean} {hint}".strip() if (hint and hint.lower() not in q_clean.lower()) else q_clean

    # 1. Lokale Angebots-DB
    q_low = q_clean.lower()
    for offer in list_offers():
        img = (offer.get("image_url") or "").strip()
        if not img or not any(tok in offer["product"].lower() for tok in q_low.split() if len(tok) > 2):
            continue
        actual = detect_container_kind(f"{offer['product']} {offer.get('unit', '')}")
        if expected_container and actual and actual != expected_container:
            continue
        scored = score_product_photo_candidate(scoring_query, offer["product"], candidate_quantity=offer.get("unit", ""), source="offer_db")
        pkg_kind = scored.get("actual_container") or expected_container
        candidates.append(
            {
                "title": offer["product"],
                "brand": offer["store"],
                "quantity": offer.get("unit", ""),
                "packaging_kind": pkg_kind,
                "packaging_label": CONTAINER_LABELS_DE.get(pkg_kind, ""),
                "image_url": _to_preview_image_url(img),
                "raw_path": img if img.startswith("data/") else "",
                "source": "offer_db",
                **scored,
            }
        )

    # 2. OpenFoodFacts Deutschland (HD-Frontfoto zuerst)
    off_params = urlencode(
        {
            "search_terms": search_query,
            "search_simple": 1,
            "action": "process",
            "json": 1,
            "page_size": 12,
            "countries_tags_en": "germany",
            "lc": "de",
            "fields": "product_name,brands,packaging_tags,quantity,image_front_url,image_front_display_url,image_front_small_url",
        }
    )
    off_data = safe_http_get_json(f"https://de.openfoodfacts.org/cgi/search.pl?{off_params}", timeout=7.0, allow_private=False)
    if isinstance(off_data, dict):
        for prod in off_data.get("products") or []:
            img = str(
                prod.get("image_front_url")
                or prod.get("image_front_display_url")
                or prod.get("image_front_small_url")
                or ""
            ).strip()
            title = str(prod.get("product_name") or "").strip()
            if not img or not title:
                continue
            brands = str(prod.get("brands") or "")
            pkg = " ".join(str(t) for t in (prod.get("packaging_tags") or []))
            qty = str(prod.get("quantity") or "")
            scored = score_product_photo_candidate(
                scoring_query,
                title,
                candidate_brands=brands,
                candidate_packaging=pkg,
                candidate_quantity=qty,
                source="openfoodfacts",
            )
            pkg_kind = scored.get("actual_container") or ""
            candidates.append(
                {
                    "title": title,
                    "brand": brands,
                    "quantity": qty,
                    "packaging_kind": pkg_kind,
                    "packaging_label": CONTAINER_LABELS_DE.get(pkg_kind, ""),
                    "image_url": img,
                    "source": "openfoodfacts",
                    **scored,
                }
            )

    # 3. Lokaler SearXNG-Fallback (niemals auto-verified)
    if len(candidates) < 4:
        sx_query = f"{search_query} produkt"
        sx_url = f"{config.get_searxng_url()}/search?{urlencode({'q': sx_query, 'categories': 'images', 'format': 'json', 'language': 'de-DE'})}"
        sx_data = safe_http_get_json(sx_url, timeout=5.0, allow_private=True)
        if isinstance(sx_data, dict):
            for res in (sx_data.get("results") or [])[:6]:
                img = str(res.get("img_src") or "").strip()
                title = str(res.get("title") or q_clean).strip()
                if not img.startswith(("http://", "https://")):
                    continue
                scored = score_product_photo_candidate(scoring_query, title, source="searxng")
                pkg_kind = scored.get("actual_container") or ""
                candidates.append(
                    {
                        "title": title,
                        "brand": "SearXNG",
                        "quantity": "",
                        "packaging_kind": pkg_kind,
                        "packaging_label": CONTAINER_LABELS_DE.get(pkg_kind, ""),
                        "image_url": img,
                        "source": "searxng",
                        **scored,
                    }
                )

    candidates.sort(key=lambda c: float(c.get("score", 0.0)), reverse=True)
    return candidates[:limit]


def cache_offer_image(label: str, url: str) -> str | None:
    """Lädt ein öffentliches Angebotsbild sicher herunter und speichert ein scharfes 384x384 WEBP unter data/offer_images/."""
    cleaned_url = (url or "").strip()
    if not cleaned_url.startswith(("http://", "https://")):
        return None
    digest = hashlib.sha256(f"{label.strip().lower()}|{cleaned_url}".encode()).hexdigest()[:12]
    dest_dir = config.OFFER_IMAGE_DIR
    dest_dir.mkdir(parents=True, exist_ok=True)
    out_path = dest_dir / f"offer_hd_{digest}.webp"
    rel_path = str(out_path.relative_to(config.BASE_DIR))
    if out_path.is_file():
        return rel_path if is_confined_data_image_path(rel_path) else None
    fetched = safe_http_get_bytes(cleaned_url, timeout=7.0, max_bytes=4 * 1024 * 1024)
    if not fetched:
        return None
    raw_bytes, _ = fetched
    try:
        from PIL import Image, ImageOps

        with Image.open(io.BytesIO(raw_bytes)) as raw_img:
            img = ImageOps.exif_transpose(raw_img)
            img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
            img.thumbnail((384, 384), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            img.save(buf, format="WEBP", quality=90)
            out_path.write_bytes(buf.getvalue())
    except Exception:
        return None
    return rel_path if is_confined_data_image_path(rel_path) else None


def enrich_missing_images(scope: str = "all", *, user_id: int = 1, limit: int = 24) -> dict[str, int]:
    """Lädt fehlende Vorschaubilder für Angebote und/oder den eigenen Vorrat sicher nach."""
    from db import inventory_repo, offers_repo

    capped = max(1, min(40, int(limit)))
    normalized_scope = scope if scope in ("offers", "inventory", "all") else "all"
    offers_updated = 0
    inventory_updated = 0
    attempted = 0

    if normalized_scope in ("offers", "all"):
        for offer in offers_repo.list_offers():
            if attempted >= capped:
                break
            raw_img = str(offer.get("image_url") or "").strip()
            if raw_img and is_confined_data_image_path(raw_img, user_id=user_id):
                continue
            attempted += 1
            local_path: str | None = None
            label = f"{offer.get('store', '')} {offer.get('product', '')}".strip()
            if raw_img.startswith(("http://", "https://")):
                local_path = cache_offer_image(label, raw_img)
            if not local_path:
                hits = search_product_photo_candidates(str(offer.get("product") or ""), limit=3)
                for hit in hits:
                    if hit.get("container_conflict"):
                        continue
                    raw_hit_path = str(hit.get("raw_path") or "").strip()
                    cand_url = str(hit.get("image_url") or "").strip()
                    if raw_hit_path and is_confined_data_image_path(raw_hit_path, user_id=user_id):
                        local_path = raw_hit_path
                        break
                    if cand_url and is_confined_data_image_path(cand_url, user_id=user_id):
                        local_path = cand_url
                        break
                    if cand_url.startswith(("http://", "https://")) and float(hit.get("score") or 0.0) >= 0.35:
                        local_path = cache_offer_image(label, cand_url)
                        if local_path:
                            break
            if local_path:
                offers_repo.update_offer_image(int(offer["id"]), local_path)
                offers_updated += 1

    if normalized_scope in ("inventory", "all") and attempted < capped:
        for item in inventory_repo.list_inventory(user_id=user_id):
            if attempted >= capped:
                break
            raw_img = str(item.get("image_url") or "").strip()
            if raw_img and is_confined_data_image_path(raw_img, user_id=user_id):
                continue
            attempted += 1
            name = str(item.get("name") or "").strip()
            if not name:
                continue
            hits = search_product_photo_candidates(name, limit=4)
            for hit in hits:
                if hit.get("container_conflict") or hit.get("brand_conflict"):
                    continue
                raw_hit_path = str(hit.get("raw_path") or "").strip()
                cand_url = str(hit.get("image_url") or "").strip()
                if raw_hit_path and is_confined_data_image_path(raw_hit_path, user_id=user_id):
                    inventory_repo.update_inventory_item(int(item["id"]), {"image_url": raw_hit_path}, user_id=user_id)
                    inventory_updated += 1
                    break
                if cand_url and is_confined_data_image_path(cand_url, user_id=user_id):
                    inventory_repo.update_inventory_item(int(item["id"]), {"image_url": cand_url}, user_id=user_id)
                    inventory_updated += 1
                    break
                if cand_url.startswith(("http://", "https://")) and float(hit.get("score") or 0.0) >= 0.45:
                    saved = download_and_cache_product_image(name, cand_url, user_id=user_id)
                    if saved:
                        inventory_repo.update_inventory_item(int(item["id"]), {"image_url": saved}, user_id=user_id)
                        inventory_updated += 1
                        break

    return {
        "offersUpdated": offers_updated,
        "inventoryUpdated": inventory_updated,
        "attempted": attempted,
    }
