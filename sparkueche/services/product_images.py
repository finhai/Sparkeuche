"""Upload-Zuschnitt (0-1000 bbox), Barcode-Lookup (Open*Facts DE), Produktkatalog-Cache & strenge Bildsuche."""

from __future__ import annotations

import contextvars
import gc
import hashlib
import io
import os
import re
import shutil
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlencode

import config
from db import catalog_repo
from db.offers_repo import list_offers
from services.ingredient_icons import (
    CONTAINER_LABELS_DE,
    PROTECTED_ICON_KEYS,
    container_search_hint,
    detect_container_kind,
    detect_known_brands,
    is_likely_stock_or_abstract_image_url,
    is_non_food_drugstore_or_pet,
    is_non_food_lighting_or_hardware,
    resolve_ingredient_icon_key,
    sanitize_product_name,
    score_product_photo_candidate,
    strip_store_line_prefix,
    strip_white_outer_background,
)
from services.net_safety import (
    BROWSER_USER_AGENT,
    http_client_session,
    is_confined_data_image_path,
    safe_get,
    safe_http_get_bytes,
    safe_http_get_json,
)

_MALLOC_TRIM_INITIALIZED = False
_MALLOC_TRIM_FN: Any = None


def trim_process_heap() -> None:
    """Gibt unter Linux/glibc freigegebene C-Heap-Arenen (Pillow/libwebp/OpenSSL) ans OS zurück."""
    global _MALLOC_TRIM_INITIALIZED, _MALLOC_TRIM_FN
    try:
        if not _MALLOC_TRIM_INITIALIZED:
            import ctypes

            libc = ctypes.CDLL("libc.so.6")
            fn = getattr(libc, "malloc_trim", None)
            if fn is not None:
                fn.argtypes = [ctypes.c_size_t]
                fn.restype = ctypes.c_int
                _MALLOC_TRIM_FN = fn
            _MALLOC_TRIM_INITIALIZED = True
        if _MALLOC_TRIM_FN is not None:
            _MALLOC_TRIM_FN(0)
    except Exception:
        _MALLOC_TRIM_INITIALIZED = True


def has_raster_image_magic(data: bytes) -> bool:
    if len(data) < 12:
        return False
    if data.startswith((b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n", b"GIF87a", b"GIF89a")):
        return True
    return data[:4] == b"RIFF" and data[8:12] == b"WEBP"


_has_raster_image_magic = has_raster_image_magic

_CANDIDATE_PREVIEW_LOCK = threading.Lock()
_CANDIDATE_PREVIEW_CACHE: dict[str, tuple[str, bytes, str, float]] = {}
_CANDIDATE_URL_TO_TOKEN: dict[str, str] = {}
_MAX_CANDIDATE_PREVIEWS = 80
_MAX_CANDIDATE_PREVIEW_BYTES = 2 * 1024 * 1024
_CANDIDATE_PREVIEW_TTL_S = 1800.0


def _prune_candidate_preview_cache() -> None:
    now = time.time()
    expired = [k for k, v in _CANDIDATE_PREVIEW_CACHE.items() if now - v[3] > _CANDIDATE_PREVIEW_TTL_S]
    for k in expired:
        entry = _CANDIDATE_PREVIEW_CACHE.pop(k, None)
        if entry:
            _CANDIDATE_URL_TO_TOKEN.pop(entry[2], None)
    while len(_CANDIDATE_PREVIEW_CACHE) > _MAX_CANDIDATE_PREVIEWS:
        oldest = next(iter(_CANDIDATE_PREVIEW_CACHE), None)
        if not oldest:
            break
        entry = _CANDIDATE_PREVIEW_CACHE.pop(oldest, None)
        if entry:
            _CANDIDATE_URL_TO_TOKEN.pop(entry[2], None)


def get_probed_candidate_preview(token: str) -> tuple[str, bytes] | None:
    clean = (token or "").strip()
    if not clean:
        return None
    with _CANDIDATE_PREVIEW_LOCK:
        entry = _CANDIDATE_PREVIEW_CACHE.get(clean)
        if not entry:
            return None
        ctype, raw_bytes, orig_url, cached_at = entry
        if time.time() - cached_at > _CANDIDATE_PREVIEW_TTL_S:
            _CANDIDATE_PREVIEW_CACHE.pop(clean, None)
            _CANDIDATE_URL_TO_TOKEN.pop(orig_url, None)
            return None
        return ctype, raw_bytes


def get_cached_candidate_bytes(url: str) -> bytes | None:
    cleaned = (url or "").strip()
    if not cleaned:
        return None
    with _CANDIDATE_PREVIEW_LOCK:
        token = _CANDIDATE_URL_TO_TOKEN.get(cleaned)
        if not token:
            return None
        entry = _CANDIDATE_PREVIEW_CACHE.get(token)
        if not entry:
            return None
        if time.time() - entry[3] > _CANDIDATE_PREVIEW_TTL_S:
            _CANDIDATE_PREVIEW_CACHE.pop(token, None)
            _CANDIDATE_URL_TO_TOKEN.pop(cleaned, None)
            return None
        return entry[1]


def _probe_and_cache_candidate_image(url: str, *, timeout: float = 3.0) -> str | None:
    cleaned = (url or "").strip()
    if not cleaned.startswith(("http://", "https://")):
        return None
    with _CANDIDATE_PREVIEW_LOCK:
        existing_tok = _CANDIDATE_URL_TO_TOKEN.get(cleaned)
        if existing_tok and existing_tok in _CANDIDATE_PREVIEW_CACHE:
            entry = _CANDIDATE_PREVIEW_CACHE[existing_tok]
            if time.time() - entry[3] <= _CANDIDATE_PREVIEW_TTL_S:
                return f"/api/photo-preview/{existing_tok}"
    try:
        status, headers, raw_bytes, _ = safe_get(
            cleaned,
            headers={
                "User-Agent": BROWSER_USER_AGENT,
                "Accept": "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8",
            },
            timeout=timeout,
            allow_private=False,
            max_bytes=_MAX_CANDIDATE_PREVIEW_BYTES,
            max_redirects=2,
        )
    except Exception:
        return None
    if not (200 <= status < 300) or not raw_bytes:
        return None
    ctype = ""
    for k, v in headers.items():
        if k.lower() == "content-type":
            ctype = str(v).split(";", 1)[0].strip().lower()
            break
    if not ctype.startswith("image/") or "svg" in ctype:
        return None
    if not has_raster_image_magic(raw_bytes):
        return None
    token = hashlib.sha256(cleaned.encode("utf-8")).hexdigest()[:24]
    with _CANDIDATE_PREVIEW_LOCK:
        _CANDIDATE_PREVIEW_CACHE[token] = (ctype, raw_bytes, cleaned, time.time())
        _CANDIDATE_URL_TO_TOKEN[cleaned] = token
        _prune_candidate_preview_cache()
    return f"/api/photo-preview/{token}"

_OPEN_FACTS_BASES: tuple[tuple[str, str], ...] = (
    ("openfoodfacts", "https://world.openfoodfacts.org"),
    ("openbeautyfacts", "https://world.openbeautyfacts.org"),
    ("openproductsfacts", "https://world.openproductsfacts.org"),
)
_OPEN_FACTS_FIELDS = (
    "code,product_name_de,product_name,brands,quantity,packaging_tags,"
    "categories_tags_en,image_front_url,image_front_display_url,image_front_small_url"
)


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


def save_catalog_image(key_label: str, image_bytes: bytes) -> str:
    """Speichert ein verifiziertes Produktfoto dauerhaft als 384x384 RGBA PNG unter data/catalog_images/."""
    seed = f"{(key_label or 'product').strip().lower()}|{hashlib.sha256(image_bytes).hexdigest()[:8]}"
    digest = hashlib.sha256(seed.encode("utf-8")).hexdigest()[:12]
    dest_dir = config.CATALOG_IMAGE_DIR
    dest_dir.mkdir(parents=True, exist_ok=True)
    cleaned = strip_white_outer_background(image_bytes)
    out_path = dest_dir / f"cat_{digest}_v1.png"
    out_path.write_bytes(cleaned)
    return str(out_path.relative_to(config.BASE_DIR))


def promote_user_image_to_catalog(rel_path: str, *, key_label: str, user_id: int) -> str:
    """Kopiert ein sicheres Benutzer- oder Angebotsbild in den gemeinsamen Katalog-Cache."""
    if not rel_path or not is_confined_data_image_path(rel_path, user_id=user_id):
        return ""
    if rel_path.startswith("data/catalog_images/"):
        return rel_path
    src = (config.BASE_DIR / rel_path).resolve()
    try:
        src.relative_to(config.DATA_DIR.resolve())
    except ValueError:
        return ""
    if not src.is_file():
        return ""
    dest_dir = config.CATALOG_IMAGE_DIR
    dest_dir.mkdir(parents=True, exist_ok=True)
    ext = src.suffix.lower() if src.suffix.lower() in (".png", ".webp", ".jpg", ".jpeg") else ".png"
    digest = hashlib.sha256(f"{key_label.strip().lower()}|{src.name}".encode()).hexdigest()[:12]
    dest = dest_dir / f"cat_{digest}{ext}"
    if not dest.is_file():
        shutil.copyfile(src, dest)
    rel = str(dest.relative_to(config.BASE_DIR))
    return rel if is_confined_data_image_path(rel) else ""


def download_and_cache_product_image(label: str, url: str, *, user_id: int | None = None) -> str | None:
    raw_bytes = get_cached_candidate_bytes(url)
    if raw_bytes is None:
        fetched = safe_http_get_bytes(url, timeout=8.0, max_bytes=4 * 1024 * 1024)
        if not fetched:
            fetched = safe_http_get_bytes(
                url,
                headers={"User-Agent": BROWSER_USER_AGENT},
                timeout=8.0,
                max_bytes=4 * 1024 * 1024,
            )
        if not fetched:
            return None
        raw_bytes, _ = fetched
    try:
        rel_path = save_uploaded_product_icon(label, raw_bytes, user_id=user_id)
    except Exception:
        return None
    return rel_path if is_confined_data_image_path(rel_path, user_id=user_id) else None


def download_and_cache_catalog_image(key_label: str, url: str) -> str | None:
    fetched = safe_http_get_bytes(url, timeout=8.0, max_bytes=4 * 1024 * 1024)
    if not fetched:
        return None
    raw_bytes, _ = fetched
    try:
        rel_path = save_catalog_image(key_label, raw_bytes)
    except Exception:
        return None
    return rel_path if is_confined_data_image_path(rel_path) else None


def _to_preview_image_url(raw_url: str) -> str:
    cleaned = (raw_url or "").strip()
    if cleaned.startswith("data/"):
        return f"/api/media?path={quote(cleaned, safe='/')}"
    return cleaned


def _infer_category_from_open_facts(
    source_name: str,
    title: str,
    categories_tags: list[str],
) -> tuple[str, int]:
    """Ordnet Open*Facts-Tags einer SparKüche-Kategorie und sinnvollen Standard-Haltbarkeitstagen zu."""
    if source_name == "openbeautyfacts":
        return "Haushalt & Drogerie", 365
    joined = f"{title} {' '.join(categories_tags)}".lower()
    if any(tok in joined for tok in ("cleaning", "detergent", "household", "laundry", "dishwasher", "toilet-paper", "cosmetic", "shampoo", "toothpaste", "soap")):
        return "Haushalt & Drogerie", 365
    if source_name == "openproductsfacts":
        return "Küche & Non-Food", 365
    if any(
        tok in joined
        for tok in (
            "frozen",
            "ice-cream",
            "gyoza",
            "dumpling",
            "tiefkühl",
            "pizza",
            "joghurt eis",
            "joghurteis",
            "fruchteis",
            "milcheis",
            "speiseeis",
            "eiscreme",
        )
    ):
        return "Tiefkühl", 90
    if any(tok in joined for tok in ("asian", "soy-sauce", "sriracha", "ramen", "udon", "miso", "kimchi", "gochujang", "curry-paste", "nori", "panko", "rice-noodles", "fish-sauce", "coconut-milk", "teriyaki", "sesame-oil", "wasabi")):
        return "Asia / Spezial", 180
    if any(tok in joined for tok in ("beverages", "drinks", "waters", "sodas", "juices", "beers", "wines", "teas", "soft-drinks")):
        return "Getränke", 120
    if any(tok in joined for tok in ("snacks", "chocolates", "biscuits", "cookies", "candies", "chips", "crisps", "sweet-snacks")):
        return "Snacks & Süßes", 90
    if any(tok in joined for tok in ("dairies", "cheeses", "yogurts", "milks", "butters", "meats", "poultry", "fishes", "seafood", "tofu", "eggs", "fresh-foods")):
        return "Kühlung (Milch/Fleisch/Tofu)", 10
    if any(tok in joined for tok in ("fresh-vegetables", "fresh-fruits", "salads", "mushrooms", "herbs")):
        return "Frisch & Gemüse", 6
    if any(tok in joined for tok in ("breads", "pastries", "buns", "tortillas", "wraps", "bakery")):
        return "Backwaren & Sonstiges", 6
    return "Trocken & Konserven", 180


def lookup_product_by_barcode(
    raw_ean: str,
    *,
    cache_image: bool = False,
    db_path: str | Path | None = None,
) -> dict[str, Any]:
    """Sucht zuerst im lokalen Produktkatalog, dann exakt per EAN in Open Food / Beauty / Products Facts."""
    ean = catalog_repo.normalize_ean(raw_ean)
    if not ean:
        raise ValueError("Bitte einen gültigen Barcode mit 8 bis 14 Ziffern eingeben oder scannen.")

    local = catalog_repo.get_by_ean(ean, db_path=db_path)
    if local:
        raw_img = str(local.get("image_url") or "").strip()
        confined = bool(raw_img and is_confined_data_image_path(raw_img))
        local_name = sanitize_product_name(str(local.get("name") or "")) or str(local.get("name") or "")
        return {
            "found": True,
            "ean": ean,
            "source": "catalog",
            "catalogId": str(local["id"]),
            "name": local_name,
            "brand": str(local.get("brand") or ""),
            "quantity": str(local.get("quantity_label") or ""),
            "category": str(local.get("category") or "Trocken & Konserven"),
            "packaging": str(local.get("packaging") or ""),
            "store": str(local.get("store") or ""),
            "shelfLifeDays": int(local.get("default_shelf_life_days") or 14),
            "imageUrl": _to_preview_image_url(raw_img) if confined else "",
            "rawImagePath": raw_img if confined else "",
            "verified": bool(local.get("verified", 1)),
            "iconKey": resolve_ingredient_icon_key(local_name),
        }

    for source_name, base_url in _OPEN_FACTS_BASES:
        url = f"{base_url}/api/v2/product/{ean}.json?{urlencode({'lc': 'de', 'fields': _OPEN_FACTS_FIELDS})}"
        data = safe_http_get_json(url, timeout=6.5, allow_private=False)
        if not isinstance(data, dict) or int(data.get("status") or 0) != 1:
            continue
        prod = data.get("product")
        if not isinstance(prod, dict):
            continue
        raw_name = str(prod.get("product_name_de") or prod.get("product_name") or "").strip()
        brand = str(prod.get("brands") or "").split(",", 1)[0].strip()[:80]
        if not raw_name and not brand:
            continue
        display_name = raw_name
        if brand and brand.lower() not in raw_name.lower():
            display_name = f"{brand} {raw_name}".strip()
        display_name = sanitize_product_name(display_name) or display_name
        qty = str(prod.get("quantity") or "").strip()[:60]
        pkg_tags = " ".join(str(t) for t in (prod.get("packaging_tags") or []))
        cat_tags = [str(t) for t in (prod.get("categories_tags_en") or [])]
        category, shelf_days = _infer_category_from_open_facts(source_name, display_name, cat_tags)
        packaging = detect_container_kind(f"{display_name} {pkg_tags} {qty}", apply_defaults=True)
        remote_img = str(
            prod.get("image_front_url")
            or prod.get("image_front_display_url")
            or prod.get("image_front_small_url")
            or ""
        ).strip()
        local_rel = ""
        if cache_image and remote_img.startswith(("http://", "https://")):
            local_rel = download_and_cache_catalog_image(f"{ean}_{display_name}", remote_img) or ""
        return {
            "found": True,
            "ean": ean,
            "source": source_name,
            "catalogId": None,
            "name": display_name[:140],
            "brand": brand,
            "quantity": qty,
            "category": category,
            "packaging": packaging,
            "store": "",
            "shelfLifeDays": shelf_days,
            "imageUrl": _to_preview_image_url(local_rel) if local_rel else remote_img,
            "externalImageUrl": remote_img,
            "rawImagePath": local_rel,
            "verified": False,
            "iconKey": resolve_ingredient_icon_key(display_name),
        }

    return {
        "found": False,
        "ean": ean,
        "source": "none",
        "catalogId": None,
        "name": "",
        "brand": "",
        "quantity": "",
        "category": "Trocken & Konserven",
        "packaging": "",
        "store": "",
        "shelfLifeDays": 14,
        "imageUrl": "",
        "externalImageUrl": "",
        "rawImagePath": "",
        "verified": False,
        "iconKey": "pantry_generic",
    }


_FLYER_NOISE_RE = re.compile(
    r"\b(?:versch(?:iedene|\.)?\s*sorten|verschiedene\s*sorten|div(?:erse|\.)?\s*sorten|"
    r"sortiert|aktion|knüller|preishit|angebot|top-?preis|super-?preis|"
    r"wochenend-?kracher|xxl|mega-?pack(?:ung)?|vorratspack(?:ung)?|familienpackung|"
    r"sonderpreis|tiefpreis|zum\s+probiere?n|ab\s+sofort|nur\s+kurze\s+zeit|"
    r"solange\s+vorrat\s+reicht|ohne\s+deko)\b|[*†‡]",
    re.IGNORECASE,
)

_QUERY_QUALIFIER_RE = re.compile(
    r"\b(?:fix|fettreduziert(?:e|er|es)?|light|fein(?:e|es|er)?|kernig(?:e|es|er)?|zart(?:e|es|er)?|extra|bio|classic|klassik|original|flüssig(?:e|es|er|en)?)\b",
    re.IGNORECASE,
)


def _build_food_search_fallbacks(raw_query: str) -> tuple[str, list[str], list[str]]:
    sanitized_query = sanitize_product_name(raw_query) or (raw_query or "")
    clean_term = re.sub(
        r"\b\d+(?:[.,]\d+)?\s*(?:x\s*\d+(?:[.,]\d+)?\s*)?(?:g|kg|mg|ml|cl|l|wl|tabs|stk\.?|stück)\b",
        "",
        re.sub(r"\([^)]*\)", "", sanitized_query),
        flags=re.IGNORECASE,
    )
    clean_term = _FLYER_NOISE_RE.sub(" ", clean_term)
    clean_term = re.sub(r"(?:^|\s)(?:je|ca\.?)(?=\s|$)", " ", clean_term, flags=re.IGNORECASE)
    clean_term = re.sub(r"[,;/|+]+", " ", clean_term)
    clean_term = re.sub(r"\s+", " ", clean_term).strip(" -–·:")
    normalized = re.sub(r"kokosnuss[-\s]?milch", "Kokosmilch", clean_term, flags=re.IGNORECASE)
    normalized = re.sub(r"\s*&\s*", " & ", normalized)
    normalized = re.sub(r"\s+", " ", normalized).strip()
    stripped_store = strip_store_line_prefix(normalized)

    def _strip_qualifiers(txt: str) -> str:
        return re.sub(r"\s+", " ", _QUERY_QUALIFIER_RE.sub(" ", txt)).strip(" -–·:")

    branded_variants: list[str] = []
    for cand in (clean_term, normalized, _strip_qualifiers(normalized), stripped_store, _strip_qualifiers(stripped_store)):
        if len(cand) >= 2 and cand not in branded_variants:
            branded_variants.append(cand)

    q_brands = detect_known_brands(normalized)

    def _strip_brands(txt: str) -> str:
        out = re.sub(r"\bdr\.?\s*oetker\b", " ", txt, flags=re.IGNORECASE)
        for br in q_brands:
            out = re.sub(rf"(?<![a-zäöüß0-9]){re.escape(br)}(?![a-zäöüß0-9])", " ", out, flags=re.IGNORECASE)
        return _strip_qualifiers(out).strip(" -–·:")

    core_terms: list[str] = []
    for cand in (_strip_qualifiers(stripped_store), _strip_brands(normalized), _strip_brands(stripped_store)):
        if len(cand) >= 3 and cand not in core_terms:
            core_terms.append(cand)

    return clean_term, branded_variants, core_terms


def _query_open_facts_text(
    host: str,
    source_name: str,
    query_text: str,
    *,
    scoring_query: str,
    seen_urls: set[str],
    page_size: int = 10,
    country_filter: str | None = "germany",
    original_query_brands: set[str] | None = None,
    max_score_cap: float | None = None,
) -> list[dict[str, Any]]:
    query_params: dict[str, Any] = {
        "search_terms": query_text,
        "search_simple": 1,
        "action": "process",
        "json": 1,
        "page_size": page_size,
        "lc": "de",
        "fields": _OPEN_FACTS_FIELDS,
    }
    if country_filter:
        query_params["countries_tags_en"] = country_filter
    params = urlencode(query_params)
    data = safe_http_get_json(f"https://{host}/cgi/search.pl?{params}", timeout=6.5, allow_private=False)
    if not isinstance(data, dict):
        return []
    hits: list[dict[str, Any]] = []
    for prod in data.get("products") or []:
        img = str(
            prod.get("image_front_url")
            or prod.get("image_front_display_url")
            or prod.get("image_front_small_url")
            or ""
        ).strip()
        title = str(prod.get("product_name_de") or prod.get("product_name") or "").strip()
        if not img or not title or img in seen_urls or is_likely_stock_or_abstract_image_url(img, title):
            continue
        seen_urls.add(img)
        brands = str(prod.get("brands") or "")
        pkg = " ".join(str(t) for t in (prod.get("packaging_tags") or []))
        qty = str(prod.get("quantity") or "")
        code = catalog_repo.normalize_ean(prod.get("code"))
        scored = score_product_photo_candidate(
            scoring_query,
            title,
            candidate_brands=brands,
            candidate_packaging=pkg,
            candidate_quantity=qty,
            source=source_name,
            candidate_url=img,
        )
        if scored.get("non_food_mismatch") or float(scored.get("score") or 0.0) <= 0.15:
            continue
        if original_query_brands:
            cand_brands = detect_known_brands(f"{brands} {title}")
            if cand_brands and not (original_query_brands & cand_brands):
                scored = {
                    **scored,
                    "brand_conflict": True,
                    "auto_verify": False,
                    "score": min(0.25, float(scored.get("score") or 0.0)),
                    "reasons": [*list(scored.get("reasons") or []), "Markenkonflikt"],
                }
        if max_score_cap is not None:
            scored = {**scored, "score": min(max_score_cap, float(scored.get("score") or 0.0))}
        pkg_kind = scored.get("actual_container") or ""
        hits.append(
            {
                "title": title,
                "brand": brands,
                "quantity": qty,
                "ean": code,
                "packaging_kind": pkg_kind,
                "packaging_label": CONTAINER_LABELS_DE.get(pkg_kind, ""),
                "image_url": img,
                "source": source_name,
                **scored,
            }
        )
    return hits


_WIKI_NONFOOD_BIO_RE = re.compile(
    r"\(\s*(?:\*|\+|geb\.?|gest\.?|†|um\s+\d{3,4}|\d{3,4}\s*[-–]\s*\d{3,4})|"
    r"\b(?:geboren|gestorben|philosoph|politiker|schriftsteller|dichter|admiral|general|"
    r"offizier|ritter|knight|baronet|earl|duke|bishop|bischof|priester|theologe|"
    r"wissenschaftler|naturwissenschaftler|physiker|mathematiker|schauspieler|regisseur|"
    r"musiker|sänger|fußballer|sportler|maler|bildhauer|architekt|jurist|anwalt|unternehmer|"
    r"was\s+an?\s+(?:english|british|german|american|french|italian)|"
    r"born\s+\d{3,4}|died\s+\d{3,4}|begriffsklärung|disambiguation|"
    r"gemeinde\s+in|stadtteil\s+von|ortschaft\s+in|ein\s+deutscher\s+|ein\s+britischer\s+|"
    r"ein\s+englischer\s+|ein\s+amerikanischer\s+|war\s+ein\s+)\b",
    re.IGNORECASE,
)


def is_wikipedia_person_or_disambiguation(
    title: str,
    extract: str = "",
    pageprops: dict[str, Any] | None = None,
) -> bool:
    if isinstance(pageprops, dict) and "disambiguation" in pageprops:
        return True
    combined = f"{title} {extract}".strip()
    return bool(_WIKI_NONFOOD_BIO_RE.search(combined))


def _query_wikipedia_food_photos(
    query_text: str,
    seen_urls: set[str],
) -> list[dict[str, Any]]:
    _, branded_variants, core_terms = _build_food_search_fallbacks(query_text)
    variants: list[str] = []
    for term in (*core_terms, *branded_variants):
        if len(term) < 3:
            continue
        if " " not in term:
            culinary_term = f"{term} Lebensmittel"
            if culinary_term not in variants:
                variants.append(culinary_term)
        if term not in variants:
            variants.append(term)
    if not variants:
        return []

    hits: list[dict[str, Any]] = []
    scoring_base = core_terms[0] if core_terms else variants[0]
    for term in variants:
        params = urlencode(
            {
                "action": "query",
                "generator": "search",
                "gsrsearch": term,
                "gsrlimit": 5,
                "prop": "pageimages|extracts|pageprops",
                "piprop": "thumbnail",
                "pithumbsize": 320,
                "exintro": 1,
                "explaintext": 1,
                "exsentences": 2,
                "format": "json",
            }
        )
        data = safe_http_get_json(f"https://de.wikipedia.org/w/api.php?{params}", timeout=4.0, allow_private=False)
        pages = (data.get("query") or {}).get("pages") if isinstance(data, dict) else None
        if not isinstance(pages, dict):
            continue
        clean_term = re.sub(r"\s+Lebensmittel$", "", term)
        term_tokens = [tok for tok in re.split(r"[^a-zäöüß0-9]+", clean_term.lower()) if len(tok) >= 3]
        for page in pages.values():
            if not isinstance(page, dict):
                continue
            thumb = page.get("thumbnail") or {}
            img = str(thumb.get("source") or "").strip()
            title = str(page.get("title") or "").strip()
            extract = str(page.get("extract") or "").strip()
            pageprops = page.get("pageprops") if isinstance(page.get("pageprops"), dict) else None
            if not img or not title or img in seen_urls or is_likely_stock_or_abstract_image_url(img, title):
                continue
            if is_wikipedia_person_or_disambiguation(title, extract, pageprops):
                continue
            if int(thumb.get("width") or 0) < 80 or int(thumb.get("height") or 0) < 80:
                continue
            seen_urls.add(img)
            overlap = (sum(1 for t in term_tokens if t in title.lower()) / max(1, len(term_tokens))) if term_tokens else 0.0
            scored = score_product_photo_candidate(scoring_base, title, source="wikipedia", candidate_url=img)
            if scored.get("non_food_mismatch") or float(scored.get("score") or 0.0) <= 0.15:
                continue
            if overlap >= 0.5 or float(scored.get("score") or 0.0) >= 0.62:
                pkg_kind = scored.get("actual_container") or ""
                hits.append(
                    {
                        **scored,
                        "title": title,
                        "brand": "Wikimedia Foto",
                        "quantity": "",
                        "packaging_kind": pkg_kind,
                        "packaging_label": CONTAINER_LABELS_DE.get(pkg_kind, ""),
                        "image_url": img,
                        "source": "wikipedia",
                        "brand_conflict": False,
                        "score": min(0.76, max(float(scored.get("score") or 0.0), 0.72 if overlap >= 0.9 else 0.65)),
                        "auto_verify": overlap >= 0.8 and not scored.get("container_conflict"),
                    }
                )
        if hits:
            break
    return hits


_DMTECH_LOCK = threading.Lock()
_DMTECH_COOLDOWN_UNTIL = 0.0
_DM_IMG_SIZE_RE = re.compile(r"/([^/]*\b)h_\d+,w_\d+([^/]*)/")


def _extract_dmtech_hits(
    data: Any,
    *,
    scoring_query: str,
    seen_urls: set[str],
    original_query_brands: set[str] | None = None,
) -> list[dict[str, Any]]:
    if not isinstance(data, dict):
        return []
    hits: list[dict[str, Any]] = []
    for prod in data.get("products") or []:
        if not isinstance(prod, dict):
            continue
        tile_data = prod.get("tileData") if isinstance(prod.get("tileData"), dict) else {}
        images = tile_data.get("images") if isinstance(tile_data.get("images"), list) else []
        raw_img = ""
        for im in images:
            if not isinstance(im, dict) or im.get("isAiGenerated"):
                continue
            cand = str(im.get("tileSrc") or "").strip()
            if cand.startswith(("http://", "https://")):
                raw_img = _DM_IMG_SIZE_RE.sub(r"/\1h_480,w_480\2/", cand, count=1)
                break
        if not raw_img or raw_img in seen_urls or is_likely_stock_or_abstract_image_url(raw_img, ""):
            continue
        brand = str(prod.get("brandName") or (tile_data.get("brand") or {}).get("name") or "").strip()
        raw_title = str(prod.get("title") or (tile_data.get("title") or {}).get("tileHeadline") or "").strip()
        if not raw_title:
            continue
        display_title = raw_title if (not brand or brand.lower() in raw_title.lower()) else f"{brand} {raw_title}"
        seen_urls.add(raw_img)
        code = catalog_repo.normalize_ean(prod.get("gtin") or tile_data.get("gtin"))
        scored = score_product_photo_candidate(
            scoring_query,
            display_title,
            candidate_brands=brand,
            source="dmtech",
            candidate_url=raw_img,
        )
        if scored.get("non_food_mismatch") or float(scored.get("score") or 0.0) <= 0.15:
            continue
        if original_query_brands:
            cand_brands = detect_known_brands(f"{brand} {display_title}")
            if cand_brands and not (original_query_brands & cand_brands):
                scored = {
                    **scored,
                    "brand_conflict": True,
                    "auto_verify": False,
                    "score": min(0.25, float(scored.get("score") or 0.0)),
                    "reasons": [*list(scored.get("reasons") or []), "Markenkonflikt"],
                }
        pkg_kind = scored.get("actual_container") or ""
        hits.append(
            {
                "title": display_title,
                "brand": brand,
                "quantity": "",
                "ean": code,
                "packaging_kind": pkg_kind,
                "packaging_label": CONTAINER_LABELS_DE.get(pkg_kind, ""),
                "image_url": raw_img,
                "source": "dmtech",
                **scored,
            }
        )
    return hits


def _query_dmtech_photos(
    query_text: str,
    *,
    scoring_query: str,
    seen_urls: set[str],
    original_query_brands: set[str] | None = None,
) -> list[dict[str, Any]]:
    global _DMTECH_COOLDOWN_UNTIL
    clean_q = (query_text or "").strip()
    if len(clean_q) < 2:
        return []
    now = time.monotonic()
    with _DMTECH_LOCK:
        if _DMTECH_COOLDOWN_UNTIL > now:
            return []
    params = urlencode({"query": clean_q, "pageSize": 6})
    from services.net_safety import safe_http_get_json_status

    data, status, _ = safe_http_get_json_status(
        f"https://product-search.services.dmtech.com/de/search/crawl?{params}",
        headers={
            "Accept": "application/json",
            "Accept-Language": "de-DE,de;q=0.9",
        },
        timeout=5.5,
        allow_private=False,
    )
    if status == 429:
        with _DMTECH_LOCK:
            _DMTECH_COOLDOWN_UNTIL = time.monotonic() + 120.0
        return []
    if not isinstance(data, dict):
        return []
    return _extract_dmtech_hits(
        data,
        scoring_query=scoring_query,
        seen_urls=seen_urls,
        original_query_brands=original_query_brands,
    )


def search_product_photo_candidates(
    query: str,
    *,
    limit: int = 10,
    packaging: str = "",
    ean: str = "",
    category: str = "",
) -> list[dict[str, Any]]:
    """Sucht Produktfoto-Kandidaten: zuerst lokaler Katalog (EAN/Name), dann Angebote, dann Open*Facts DE, dann SearXNG."""
    candidates: list[dict[str, Any]] = []
    seen_urls: set[str] = set()
    q_clean = sanitize_product_name(query) or (query or "").strip()
    clean_ean = catalog_repo.normalize_ean(ean)
    if not q_clean and not clean_ean:
        return candidates

    q_is_hardware = is_non_food_lighting_or_hardware(q_clean)
    q_is_drugstore = is_non_food_drugstore_or_pet(q_clean)
    explicit_pkg = (packaging or "").strip().lower()
    if explicit_pkg == "auto" or explicit_pkg not in CONTAINER_LABELS_DE:
        explicit_pkg = ""
    expected_container = explicit_pkg or detect_container_kind(q_clean, apply_defaults=True)
    hint = container_search_hint(expected_container)
    scoring_query = f"{q_clean} {hint}".strip() if (explicit_pkg and hint and hint.lower() not in q_clean.lower()) else q_clean
    search_query = f"{q_clean} {hint}".strip() if (hint and hint.lower() not in q_clean.lower()) else q_clean

    # 1. Eigener dauerhafter Produktkatalog (immer höchste Priorität)
    catalog_rows: list[dict[str, Any]] = []
    if clean_ean:
        exact_row = catalog_repo.get_by_ean(clean_ean)
        if exact_row:
            catalog_rows.append(exact_row)
    if q_clean:
        for row in catalog_repo.search_catalog(q_clean, limit=6):
            if all(r["id"] != row["id"] for r in catalog_rows):
                catalog_rows.append(row)
    for row in catalog_rows:
        raw_img = str(row.get("image_url") or "").strip()
        if not raw_img or not is_confined_data_image_path(raw_img):
            continue
        row_text = f"{row.get('name') or ''} {row.get('brand') or ''} {raw_img}".strip()
        if not q_is_hardware and is_non_food_lighting_or_hardware(row_text):
            continue
        if not q_is_hardware and not q_is_drugstore and is_non_food_drugstore_or_pet(row_text):
            continue
        preview = _to_preview_image_url(raw_img)
        if preview in seen_urls:
            continue
        seen_urls.add(preview)
        is_exact_ean = bool(clean_ean and row.get("ean") == clean_ean)
        pkg_kind = str(row.get("packaging") or expected_container)
        candidates.append(
            {
                "title": str(row.get("name") or ""),
                "brand": str(row.get("brand") or "Eigener Katalog"),
                "quantity": str(row.get("quantity_label") or ""),
                "ean": str(row.get("ean") or ""),
                "packaging_kind": pkg_kind,
                "packaging_label": CONTAINER_LABELS_DE.get(pkg_kind, ""),
                "image_url": preview,
                "raw_path": raw_img,
                "source": "catalog",
                "score": 1.0 if is_exact_ean else 0.94,
                "brand_conflict": False,
                "container_conflict": False,
                "non_food_mismatch": False,
                "auto_verify": True,
                "reasons": ["Exakter Barcode aus deinem Katalog" if is_exact_ean else "Bereits verifiziert in deinem Katalog"],
            }
        )

    # 1b. Exakter Barcode-Treffer live aus Open Food / Beauty / Products Facts
    if clean_ean and not any(c["source"] == "catalog" and c.get("ean") == clean_ean for c in candidates):
        try:
            live = lookup_product_by_barcode(clean_ean, cache_image=False)
        except ValueError:
            live = {"found": False}
        live_img = str(live.get("imageUrl") or "").strip()
        if live.get("found") and live_img and live_img not in seen_urls:
            seen_urls.add(live_img)
            pkg_kind = str(live.get("packaging") or "")
            candidates.append(
                {
                    "title": str(live.get("name") or clean_ean),
                    "brand": str(live.get("brand") or ""),
                    "quantity": str(live.get("quantity") or ""),
                    "ean": clean_ean,
                    "packaging_kind": pkg_kind,
                    "packaging_label": CONTAINER_LABELS_DE.get(pkg_kind, ""),
                    "image_url": live_img,
                    "source": str(live.get("source") or "openfoodfacts"),
                    "score": 0.98,
                    "brand_conflict": False,
                    "container_conflict": False,
                    "non_food_mismatch": False,
                    "auto_verify": True,
                    "reasons": [f"Exakter EAN-Treffer ({clean_ean})"],
                }
            )

    # 2. Lokale Angebots-DB (mindestens halbe Wortüberdeckung für weniger Fehlgriffe)
    q_tokens = [tok for tok in q_clean.lower().split() if len(tok) > 2]
    if q_tokens:
        min_hits = 1 if len(q_tokens) == 1 else max(2, (len(q_tokens) + 1) // 2)
        for offer in list_offers(limit=400):
            img = (offer.get("image_url") or "").strip()
            prod_low = str(offer.get("product") or "").lower()
            if not img or sum(1 for tok in q_tokens if tok in prod_low) < min_hits:
                continue
            actual = detect_container_kind(f"{offer['product']} {offer.get('unit', '')}")
            if expected_container and actual and actual != expected_container:
                continue
            preview = _to_preview_image_url(img)
            if preview in seen_urls:
                continue
            scored = score_product_photo_candidate(
                scoring_query,
                offer["product"],
                candidate_quantity=offer.get("unit", ""),
                source="offer_db",
                candidate_url=img,
            )
            if scored.get("non_food_mismatch") or float(scored.get("score") or 0.0) <= 0.15:
                continue
            seen_urls.add(preview)
            pkg_kind = scored.get("actual_container") or expected_container
            candidates.append(
                {
                    "title": offer["product"],
                    "brand": offer["store"],
                    "quantity": offer.get("unit", ""),
                    "packaging_kind": pkg_kind,
                    "packaging_label": CONTAINER_LABELS_DE.get(pkg_kind, ""),
                    "image_url": preview,
                    "raw_path": img if img.startswith("data/") else "",
                    "source": "offer_db",
                    **scored,
                }
            )

    # 3. dm / Open Beauty / Open Products / Open Food Facts DE/World + Markenkern- & Wikipedia-Fallback
    if q_clean:
        _, branded_variants, core_terms = _build_food_search_fallbacks(q_clean)
        orig_brands = detect_known_brands(q_clean)
        primary_clean = branded_variants[0] if branded_variants else q_clean
        is_drugstore = (
            category in (
                "Haushalt & Drogerie",
                "Haushalt & Reinigung",
                "Drogerie & Pflege",
                "Küche & Non-Food",
                "Küche & Wohnen",
                "Technik, Freizeit & Sonstiges",
            )
            or resolve_ingredient_icon_key(q_clean) in ("drugstore", "household")
        )
        if is_drugstore:
            candidates.extend(
                _query_dmtech_photos(
                    primary_clean,
                    scoring_query=scoring_query,
                    seen_urls=seen_urls,
                    original_query_brands=orig_brands,
                )
            )
            candidates.extend(
                _query_open_facts_text(
                    "de.openbeautyfacts.org",
                    "openbeautyfacts",
                    primary_clean,
                    scoring_query=scoring_query,
                    seen_urls=seen_urls,
                    page_size=8,
                    original_query_brands=orig_brands,
                )
            )
            candidates.extend(
                _query_open_facts_text(
                    "world.openproductsfacts.org",
                    "openproductsfacts",
                    primary_clean,
                    scoring_query=scoring_query,
                    seen_urls=seen_urls,
                    page_size=6,
                    country_filter=None,
                    original_query_brands=orig_brands,
                )
            )
        off_hits = _query_open_facts_text(
            "de.openfoodfacts.org",
            "openfoodfacts",
            search_query,
            scoring_query=scoring_query,
            seen_urls=seen_urls,
            page_size=10,
            original_query_brands=orig_brands,
        )
        candidates.extend(off_hits)

        def _has_strong_off() -> bool:
            return any(
                not h.get("brand_conflict")
                and not h.get("container_conflict")
                and not h.get("non_food_mismatch")
                and float(h.get("score") or 0.0) >= 0.68
                for h in (*off_hits, *(c for c in candidates if c.get("source") in ("dmtech", "openbeautyfacts", "openproductsfacts")))
            )

        for variant in branded_variants:
            if _has_strong_off():
                break
            target_score = scoring_query if variant == q_clean else variant
            more_off = _query_open_facts_text(
                "de.openfoodfacts.org",
                "openfoodfacts",
                variant,
                scoring_query=target_score,
                seen_urls=seen_urls,
                page_size=10,
                original_query_brands=orig_brands,
            )
            candidates.extend(more_off)
            off_hits.extend(more_off)

        if not _has_strong_off():
            for variant in branded_variants[:2]:
                more_world = _query_open_facts_text(
                    "world.openfoodfacts.org",
                    "openfoodfacts",
                    variant,
                    scoring_query=scoring_query if variant == q_clean else variant,
                    seen_urls=seen_urls,
                    page_size=10,
                    country_filter=None,
                    original_query_brands=orig_brands,
                )
                candidates.extend(more_world)
                off_hits.extend(more_world)
                if _has_strong_off():
                    break

        if not _has_strong_off():
            for core in core_terms:
                more_core = _query_open_facts_text(
                    "world.openfoodfacts.org",
                    "openfoodfacts",
                    core,
                    scoring_query=core,
                    seen_urls=seen_urls,
                    page_size=8,
                    country_filter=None,
                    original_query_brands=orig_brands,
                    max_score_cap=0.75,
                )
                candidates.extend(more_core)
                off_hits.extend(more_core)
                if _has_strong_off():
                    break

        if not _has_strong_off():
            candidates.extend(_query_wikipedia_food_photos(q_clean, seen_urls))

    # 4. Lokaler SearXNG-Fallback (ohne Stock-Wasserzeichen / Vektor-Clipart + Live-Erreichbarkeitsprobe)
    if q_clean and len(candidates) < 4:
        sx_query = f"{search_query} produkt"
        sx_url = f"{config.get_searxng_url()}/search?{urlencode({'q': sx_query, 'categories': 'images', 'format': 'json', 'language': 'de-DE'})}"
        sx_data = safe_http_get_json(sx_url, timeout=5.0, allow_private=True)
        if isinstance(sx_data, dict):
            sx_pending: list[dict[str, Any]] = []
            for res in (sx_data.get("results") or [])[:10]:
                img = str(res.get("img_src") or "").strip()
                title = str(res.get("title") or q_clean).strip()
                if not img.startswith(("http://", "https://")) or img in seen_urls:
                    continue
                if is_likely_stock_or_abstract_image_url(img, title):
                    continue
                scored = score_product_photo_candidate(scoring_query, title, source="searxng", candidate_url=img)
                if scored.get("non_food_mismatch") or float(scored.get("score") or 0.0) <= 0.15:
                    continue
                seen_urls.add(img)
                pkg_kind = scored.get("actual_container") or ""
                sx_pending.append(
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
                if len(sx_pending) >= 6:
                    break
            if sx_pending:
                with ThreadPoolExecutor(max_workers=min(4, len(sx_pending))) as probe_pool:
                    future_map = {
                        probe_pool.submit(_probe_and_cache_candidate_image, cand["image_url"]): cand
                        for cand in sx_pending
                    }
                    for fut in as_completed(future_map):
                        cand = future_map[fut]
                        try:
                            preview_path = fut.result()
                        except Exception:
                            preview_path = None
                        if preview_path:
                            cand["preview_url"] = preview_path
                            candidates.append(cand)

    candidates.sort(key=lambda c: float(c.get("score", 0.0)), reverse=True)
    return candidates[:limit]


def cache_offer_image(label: str, url: str) -> str | None:
    """Lädt ein öffentliches Angebotsbild sicher herunter und speichert ein scharfes 480x480 WEBP unter data/offer_images/."""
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
    if not fetched and "mg2de.b-cdn.net" in cleaned_url and "/large." in cleaned_url:
        fetched = safe_http_get_bytes(
            cleaned_url.replace("/large.", "/medium.", 1),
            timeout=7.0,
            max_bytes=4 * 1024 * 1024,
        )
    if not fetched:
        return None
    raw_bytes, _ = fetched
    if not _has_raster_image_magic(raw_bytes):
        return None
    tmp_path = dest_dir / f".tmp_offer_hd_{digest}.webp"
    img_transposed = None
    img_converted = None
    try:
        from PIL import Image, ImageOps

        Image.MAX_IMAGE_PIXELS = 25_000_000
        with Image.open(io.BytesIO(raw_bytes)) as raw_img:
            if raw_img.width < 64 or raw_img.height < 64:
                return None
            if raw_img.width > 4096 or raw_img.height > 4096:
                if raw_img.format != "JPEG":
                    return None
                raw_img.draft("RGB", (768, 768))
            img_transposed = ImageOps.exif_transpose(raw_img)
            if img_transposed.width < 64 or img_transposed.height < 64:
                return None
            target_mode = "RGBA" if "A" in img_transposed.getbands() else "RGB"
            img_converted = img_transposed.convert(target_mode)
            img_converted.thumbnail((480, 480), Image.Resampling.LANCZOS)
            img_converted.save(tmp_path, format="WEBP", quality=88)
        os.replace(tmp_path, out_path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        return None
    finally:
        for im in (img_converted, img_transposed):
            if im is not None:
                try:
                    im.close()
                except Exception:
                    pass
    return rel_path if is_confined_data_image_path(rel_path) else None


def resolve_missing_offer_image(
    product: str,
    *,
    store: str = "",
    raw_url: str = "",
    user_id: int = 1,
    allow_searxng: bool = True,
) -> str | None:
    """Findet & cached ein echtes Produktbild für ein Angebot (URL -> Katalog -> OpenFoodFacts DE -> SearXNG)."""
    clean_url = (raw_url or "").strip()
    clean_prod = sanitize_product_name(str(product or "")) or (product or "").strip()
    label = f"{store} {clean_prod}".strip() or clean_prod
    if clean_url.startswith(("http://", "https://")):
        cached = cache_offer_image(label, clean_url)
        if cached:
            return cached
    if not clean_prod:
        return None

    pkg = detect_container_kind(clean_prod, apply_defaults=False)
    for lookup_name in (clean_prod, strip_store_line_prefix(clean_prod)):
        cat_match = catalog_repo.find_best_match(lookup_name, packaging=pkg)
        if cat_match and is_confined_data_image_path(str(cat_match.get("image_url") or ""), user_id=user_id):
            return str(cat_match["image_url"])

    hits = search_product_photo_candidates(clean_prod, limit=6)
    for hit in hits:
        if hit.get("container_conflict") or hit.get("brand_conflict") or hit.get("non_food_mismatch"):
            continue
        src = str(hit.get("source") or "")
        score = float(hit.get("score") or 0.0)
        raw_hit_path = str(hit.get("raw_path") or "").strip()
        cand_url = str(hit.get("image_url") or "").strip()
        if src == "catalog" and raw_hit_path and is_confined_data_image_path(raw_hit_path, user_id=user_id):
            return raw_hit_path
        if src in ("openfoodfacts", "openbeautyfacts", "openproductsfacts", "dmtech", "offer_db", "wikipedia") and score >= 0.56 and cand_url.startswith(("http://", "https://")):
            local_path = cache_offer_image(label, cand_url)
            if local_path:
                return local_path
        if allow_searxng and src == "searxng" and score >= 0.52 and cand_url.startswith(("http://", "https://")):
            if not is_likely_stock_or_abstract_image_url(cand_url, str(hit.get("title") or "")):
                local_path = cache_offer_image(label, cand_url)
                if local_path:
                    return local_path
    return None


def enrich_missing_images(scope: str = "all", *, user_id: int = 1, limit: int = 60) -> dict[str, int]:
    """Lädt echte Produktfotos für Angebote & Vorrat nach (direkt parallel -> Katalog -> dm/Open*Facts DE -> SearXNG)."""
    from db import inventory_repo, offers_repo

    capped = max(1, min(300, int(limit)))
    normalized_scope = scope if scope in ("offers", "inventory", "all") else "all"
    offers_updated = 0
    inventory_updated = 0
    attempted = 0

    with http_client_session(timeout=8.0, max_connections=16, max_keepalive_connections=8):
        if normalized_scope in ("offers", "all"):
            wk = offers_repo.current_week_key()
            offer_rows = offers_repo.list_offers(week_key=wk) or offers_repo.list_offers(limit=800)
            direct_offers: list[tuple[dict[str, Any], str]] = []
            missing_offers: list[dict[str, Any]] = []
            for offer in offer_rows:
                raw_img = str(offer.get("image_url") or "").strip()
                if raw_img and is_confined_data_image_path(raw_img, user_id=user_id):
                    continue
                if raw_img.startswith(("http://", "https://")):
                    if len(direct_offers) + len(missing_offers) < capped:
                        direct_offers.append((offer, raw_img))
                elif len(direct_offers) + len(missing_offers) < capped:
                    missing_offers.append(offer)

            if direct_offers:
                with ThreadPoolExecutor(max_workers=min(6, len(direct_offers))) as pool:
                    futures = {
                        pool.submit(
                            contextvars.copy_context().run,
                            cache_offer_image,
                            f"{offer.get('store') or ''} {offer.get('product') or ''}".strip(),
                            raw_img,
                        ): offer
                        for offer, raw_img in direct_offers
                    }
                    for fut in as_completed(futures):
                        offer = futures[fut]
                        attempted += 1
                        try:
                            local_path = fut.result()
                            if local_path:
                                offers_repo.update_offer_image(int(offer["id"]), local_path)
                                offers_updated += 1
                        except Exception:
                            pass
                gc.collect()
                trim_process_heap()

            for offer in missing_offers:
                if attempted >= capped:
                    break
                attempted += 1
                local_path = resolve_missing_offer_image(
                    str(offer.get("product") or ""),
                    store=str(offer.get("store") or ""),
                    raw_url="",
                    user_id=user_id,
                    allow_searxng=True,
                )
                if local_path:
                    offers_repo.update_offer_image(int(offer["id"]), local_path)
                    offers_updated += 1
                if attempted % 20 == 0:
                    gc.collect()
                    trim_process_heap()

        if normalized_scope in ("inventory", "all") and attempted < capped:
            for item in inventory_repo.list_inventory(user_id=user_id):
                if attempted >= capped:
                    break
                raw_img = str(item.get("image_url") or "").strip()
                raw_name = str(item.get("name") or "").strip()
                name = sanitize_product_name(raw_name) or raw_name
                if raw_img and is_confined_data_image_path(raw_img, user_id=user_id) and name == raw_name:
                    continue
                attempted += 1
                barcode = catalog_repo.normalize_ean(item.get("barcode"))
                if not name and not barcode:
                    continue

                # 1. Exakter Treffer im eigenen Produktkatalog (offline & 100 % verlässlich)
                cat_match = catalog_repo.find_best_match(name, ean=barcode, packaging=detect_container_kind(name, apply_defaults=False))
                if cat_match:
                    cat_img = str(cat_match.get("image_url") or "").strip()
                    if cat_img and is_confined_data_image_path(cat_img, user_id=user_id):
                        inventory_repo.update_inventory_item(int(item["id"]), {"name": name, "image_url": cat_img}, user_id=user_id)
                        inventory_updated += 1
                        continue

                # 2. Exakter Barcode-Treffer live laden & dauerhaft im Katalog sichern
                if barcode:
                    try:
                        live = lookup_product_by_barcode(barcode, cache_image=True)
                    except ValueError:
                        live = {"found": False}
                    raw_path = str(live.get("rawImagePath") or "").strip()
                    if live.get("found") and raw_path and is_confined_data_image_path(raw_path, user_id=user_id):
                        catalog_repo.upsert_catalog_entry(
                            name=str(live.get("name") or name),
                            ean=barcode,
                            brand=str(live.get("brand") or ""),
                            quantity_label=str(live.get("quantity") or ""),
                            category=str(live.get("category") or item.get("category") or "Trocken & Konserven"),
                            packaging=str(live.get("packaging") or ""),
                            store=str(item.get("store") or ""),
                            default_shelf_life_days=int(item.get("shelf_life_days") or live.get("shelfLifeDays") or 14),
                            image_url=raw_path,
                            image_source=str(live.get("source") or "barcode"),
                            verified=True,
                        )
                        inventory_repo.update_inventory_item(int(item["id"]), {"name": name, "image_url": raw_path}, user_id=user_id)
                        inventory_updated += 1
                        continue

                # 3. Open*Facts DE (inkl. entpräfixtem Suchbegriff) -> sauberer SearXNG-Fallback
                hits = search_product_photo_candidates(
                    name,
                    limit=6,
                    ean=barcode,
                    category=str(item.get("category") or ""),
                )
                for hit in hits:
                    src = str(hit.get("source") or "")
                    if hit.get("container_conflict") or hit.get("brand_conflict") or hit.get("non_food_mismatch"):
                        continue
                    score = float(hit.get("score") or 0.0)
                    raw_hit_path = str(hit.get("raw_path") or "").strip()
                    cand_url = str(hit.get("image_url") or "").strip()
                    if src == "catalog" and raw_hit_path and is_confined_data_image_path(raw_hit_path, user_id=user_id):
                        inventory_repo.update_inventory_item(int(item["id"]), {"image_url": raw_hit_path}, user_id=user_id)
                        inventory_updated += 1
                        break
                    if src == "offer_db" and score >= 0.64 and raw_hit_path and is_confined_data_image_path(raw_hit_path, user_id=user_id):
                        inventory_repo.update_inventory_item(int(item["id"]), {"image_url": raw_hit_path}, user_id=user_id)
                        inventory_updated += 1
                        break
                    if src in ("openfoodfacts", "openbeautyfacts", "openproductsfacts", "dmtech", "wikipedia") and score >= 0.58 and cand_url.startswith(("http://", "https://")):
                        saved = download_and_cache_catalog_image(name, cand_url)
                        if saved:
                            inventory_repo.update_inventory_item(int(item["id"]), {"image_url": saved}, user_id=user_id)
                            inventory_updated += 1
                            break
                    if src == "searxng" and score >= 0.55 and cand_url.startswith(("http://", "https://")):
                        if not is_likely_stock_or_abstract_image_url(cand_url, str(hit.get("title") or "")):
                            saved = download_and_cache_catalog_image(name, cand_url)
                            if saved:
                                inventory_repo.update_inventory_item(int(item["id"]), {"image_url": saved}, user_id=user_id)
                                inventory_updated += 1
                                break

    gc.collect()
    trim_process_heap()
    return {
        "offersUpdated": offers_updated,
        "inventoryUpdated": inventory_updated,
        "attempted": attempted,
    }
