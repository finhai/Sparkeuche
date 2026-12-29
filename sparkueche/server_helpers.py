"""Pure Hilfsfunktionen für den FastAPI-Server (Serialisierung, CSRF, Rate-Limit, Upload-Prüfung)."""

from __future__ import annotations

import json
import re
import threading
import time
from collections import OrderedDict, deque
from datetime import date, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlparse

from config import BUDGET_CATEGORIES, INVENTORY_CATEGORIES, OFFER_CATEGORIES, URGENCY_STATUSES

URGENCY_DB_TO_UI: dict[str, str] = {
    URGENCY_STATUSES[0]: "Kritisch (1-2 Tage)",
    URGENCY_STATUSES[1]: "Bald (diese Woche)",
    URGENCY_STATUSES[2]: "Vorrat (haltbar)",
}
URGENCY_UI_TO_DB: dict[str, str] = {v: k for k, v in URGENCY_DB_TO_UI.items()}

BUDGET_DB_TO_UI: dict[str, str] = {
    BUDGET_CATEGORIES[0]: "Kochen & Grundnahrungsmittel",
    BUDGET_CATEGORIES[1]: "Snacks, Süßes & Getränke",
    BUDGET_CATEGORIES[2]: "Auswärts / Bäcker / Sonstiges",
    BUDGET_CATEGORIES[3]: "Haushalt, Drogerie & Non-Food",
}
BUDGET_UI_TO_DB: dict[str, str] = {v: k for k, v in BUDGET_DB_TO_UI.items()}

VIEW_DB_TO_UI: dict[str, str] = {
    "🖼️ Mini-Fotos": "photos",
    "📋 Ohne Fotos": "compact",
    "📊 Tabelle": "table",
    "photos": "photos",
    "compact": "compact",
    "table": "table",
}
VIEW_UI_TO_DB: dict[str, str] = {
    "photos": "🖼️ Mini-Fotos",
    "compact": "📋 Ohne Fotos",
    "table": "📊 Tabelle",
}

UPLOAD_IMAGE_EXTENSIONS: frozenset[str] = frozenset({".png", ".jpg", ".jpeg", ".webp", ".gif", ".heic", ".heif"})
MAX_UPLOAD_BYTES = 15 * 1024 * 1024
MAX_UPLOAD_FILES = 8
_SAFE_METHODS: frozenset[str] = frozenset({"GET", "HEAD", "OPTIONS"})
_LOOPBACK_PEERS: frozenset[str] = frozenset({"127.0.0.1", "::1"})
_HEIF_BRANDS: frozenset[bytes] = frozenset({b"heic", b"heix", b"hevc", b"hevx", b"mif1", b"msf1", b"heim", b"heis"})
_DAY_NAMES: tuple[str, ...] = ("Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag")
_SERVER_META_TAG = '<meta name="sparkueche-mode" content="server" />'
_PWA_HEAD_TAGS = (
    '<link rel="manifest" href="/manifest.webmanifest" />'
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />'
    '<meta name="theme-color" content="#120F14" />'
)


def urgency_to_ui(raw: str) -> str:
    cleaned = (raw or "").strip()
    if cleaned in URGENCY_DB_TO_UI:
        return URGENCY_DB_TO_UI[cleaned]
    if cleaned in URGENCY_UI_TO_DB:
        return cleaned
    for db_val, ui_val in URGENCY_DB_TO_UI.items():
        if ui_val.lower() in cleaned.lower() or db_val.lower() == cleaned.lower():
            return ui_val
    return "Vorrat (haltbar)"


def urgency_to_db(raw: str) -> str:
    cleaned = (raw or "").strip()
    if cleaned in URGENCY_DB_TO_UI:
        return cleaned
    if cleaned in URGENCY_UI_TO_DB:
        return URGENCY_UI_TO_DB[cleaned]
    return URGENCY_UI_TO_DB[urgency_to_ui(cleaned)]


def budget_category_to_ui(raw: str) -> str:
    cleaned = (raw or "").strip()
    if cleaned in BUDGET_DB_TO_UI:
        return BUDGET_DB_TO_UI[cleaned]
    if cleaned in BUDGET_UI_TO_DB:
        return cleaned
    low = cleaned.lower()
    if "haushalt" in low or "drogerie" in low or "non-food" in low or "nonfood" in low:
        return "Haushalt, Drogerie & Non-Food"
    if "snack" in low or "getränk" in low:
        return "Snacks, Süßes & Getränke"
    if "auswärts" in low or "bäcker" in low or "sonstig" in low:
        return "Auswärts / Bäcker / Sonstiges"
    return "Kochen & Grundnahrungsmittel"


def budget_category_to_db(raw: str) -> str:
    cleaned = (raw or "").strip()
    if cleaned in BUDGET_DB_TO_UI:
        return cleaned
    return BUDGET_UI_TO_DB[budget_category_to_ui(cleaned)]


def inventory_category_safe(raw: str) -> str:
    cleaned = (raw or "").strip()
    if cleaned in INVENTORY_CATEGORIES:
        return cleaned
    return "Trocken & Konserven"


def inventory_view_to_ui(raw: str) -> str:
    return VIEW_DB_TO_UI.get((raw or "").strip(), "photos")


def inventory_view_to_db(raw: str) -> str:
    return VIEW_UI_TO_DB.get((raw or "").strip(), "🖼️ Mini-Fotos")


def parse_positive_int_id(raw_id: str) -> int:
    text = str(raw_id or "").strip()
    if not text.isdigit():
        raise ValueError("Ungültige numerische ID.")
    val = int(text)
    if val <= 0:
        raise ValueError("Ungültige numerische ID.")
    return val


def is_allowed_image_bytes(data: bytes, filename: str = "") -> bool:
    """Prüft Dateiendung (falls angegeben) und Magic-Bytes gegen gängige Bildformate."""
    if not data or len(data) < 12 or len(data) > MAX_UPLOAD_BYTES:
        return False
    if filename:
        ext = Path(filename).suffix.lower()
        if ext and ext not in UPLOAD_IMAGE_EXTENSIONS:
            return False
    if data.startswith(b"\xff\xd8\xff"):
        return True
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return True
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return True
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return True
    if data[4:8] == b"ftyp" and data[8:12].lower() in _HEIF_BRANDS:
        return True
    return False


def verify_csrf_headers(
    method: str,
    path: str,
    *,
    requested_with: str,
    origin: str,
    host: str,
    forwarded_host: str = "",
) -> tuple[bool, str]:
    """Prüft Custom-Header und optionalen Origin-Host bei schreibenden /api/-Anfragen."""
    if method.upper() in _SAFE_METHODS or not path.startswith("/api/"):
        return True, ""
    if (requested_with or "").strip() != "SparKueche":
        return False, "Fehlender Sicherheits-Header für diese Anfrage."
    raw_origin = (origin or "").strip()
    if raw_origin:
        parsed = urlparse(raw_origin)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            return False, "Ungültige Herkunftsangabe."
        expected_hosts = {
            h.split(",", 1)[0].strip().lower()
            for h in (forwarded_host, host)
            if (h or "").strip()
        }
        if not expected_hosts or parsed.netloc.lower() not in expected_hosts:
            return False, "Anfrage von fremder Herkunft abgelehnt."
    return True, ""


def resolve_client_ip(peer_host: str, forwarded_for: str = "") -> str:
    """Vertraut X-Forwarded-For ausschließlich, wenn die Verbindung direkt über Loopback eingeht."""
    peer = (peer_host or "").strip() or "unknown"
    if peer in _LOOPBACK_PEERS and forwarded_for:
        first = forwarded_for.split(",", 1)[0].strip()
        if first:
            return first
    return peer


class SlidingWindowRateLimiter:
    """Thread-sicheres, speicherbegrenztes Sliding-Window-Rate-Limit pro Schlüssel (z. B. Client-IP)."""

    def __init__(self, max_requests: int = 20, window_seconds: float = 300.0, max_buckets: int = 4096) -> None:
        self.max_requests = max(1, int(max_requests))
        self.window_seconds = max(1.0, float(window_seconds))
        self.max_buckets = max(64, int(max_buckets))
        self._lock = threading.Lock()
        self._buckets: OrderedDict[str, deque[float]] = OrderedDict()

    def allow(self, key: str, *, now: float | None = None) -> tuple[bool, int]:
        ts = time.monotonic() if now is None else float(now)
        cutoff = ts - self.window_seconds
        with self._lock:
            dq = self._buckets.get(key)
            if dq is None:
                while len(self._buckets) >= self.max_buckets:
                    oldest_key, oldest_vals = next(iter(self._buckets.items()))
                    if not oldest_vals or oldest_vals[-1] <= cutoff:
                        if hasattr(self._buckets, "popitem"):
                            self._buckets.popitem(last=False)
                        else:
                            self._buckets.pop(oldest_key, None)
                    else:
                        # Evict least-recently-used key when capacity is reached under flood load
                        self._buckets.pop(oldest_key, None)
                dq = deque()
                self._buckets[key] = dq
            elif hasattr(self._buckets, "move_to_end"):
                self._buckets.move_to_end(key)
            while dq and dq[0] <= cutoff:
                dq.popleft()
            if len(dq) >= self.max_requests:
                retry_after = max(1, int(self.window_seconds - (ts - dq[0]) + 0.999))
                return False, retry_after
            dq.append(ts)
            return True, 0


def inject_server_mode_meta(html: str) -> str:
    """Fügt das Server-Modus-Meta-Tag und PWA-Links genau einmal in <head> ein."""
    out = html or ""
    insert_parts: list[str] = []
    if 'name="sparkueche-mode"' not in out:
        insert_parts.append(_SERVER_META_TAG)
    if 'rel="manifest"' not in out:
        insert_parts.append(_PWA_HEAD_TAGS)
    if not insert_parts:
        return out
    snippet = "\n    ".join(insert_parts)
    head_idx = out.lower().find("<head>")
    if head_idx != -1:
        pos = head_idx + len("<head>")
        return f"{out[:pos]}\n    {snippet}{out[pos:]}"
    return f"{snippet}\n{out}"


def _safe_json_loads(raw: Any, default: Any) -> Any:
    if isinstance(raw, type(default)):
        return raw
    if not raw or not isinstance(raw, str):
        return default
    try:
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, type(default)) else default
    except ValueError:
        return default


def _split_csv(raw: Any) -> list[str]:
    if isinstance(raw, list):
        return [str(x).strip() for x in raw if str(x).strip()]
    return [part.strip() for part in str(raw or "").split(",") if part.strip()]


def _extract_minutes(prep_time: str, default: int = 25) -> int:
    digits = "".join(ch if ch.isdigit() else " " for ch in (prep_time or "")).split()
    if digits:
        try:
            return max(5, min(240, int(digits[0])))
        except ValueError:
            pass
    return default


def _safe_http_url(raw: str) -> str:
    cleaned = (raw or "").strip()
    parsed = urlparse(cleaned)
    if parsed.scheme in ("http", "https") and parsed.netloc:
        return cleaned
    return ""


def sanitize_meal_slots(raw_slots: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_slots, list):
        return []
    out: list[dict[str, Any]] = []
    for slot in raw_slots[:12]:
        if not isinstance(slot, dict):
            continue
        cleaned = dict(slot)
        if "sourceUrl" in cleaned:
            safe_url = _safe_http_url(str(cleaned.get("sourceUrl") or ""))
            if safe_url:
                cleaned["sourceUrl"] = safe_url
            else:
                cleaned.pop("sourceUrl", None)
        out.append(cleaned)
    return out


STORAGE_LOCATIONS: frozenset[str] = frozenset(
    {
        "Kühlschrank",
        "Gefrierfach",
        "Vorratsschrank",
        "Obst & Gemüse",
        "Gewürzregal",
        "Keller / Abstellraum",
        "Haushalt / Bad",
        "Sonstiges",
    }
)
STOCK_UNITS: frozenset[str] = frozenset(
    {
        "g",
        "kg",
        "ml",
        "l",
        "stk",
        "pack",
        "dose",
        "glas",
        "flasche",
        "tube",
        "becher",
        "bund",
        "portion",
        "scheibe",
        "el",
        "tl",
        "wl",
        "tab",
        "rolle",
    }
)
SPICE_LEVELS: frozenset[str] = frozenset({"mild", "mittel", "scharf", "sehr scharf"})
SKILL_LEVELS: frozenset[str] = frozenset({"einsteiger", "alltag", "fortgeschritten", "experimentell"})
DISPLAY_DENSITIES: frozenset[str] = frozenset({"minimal", "standard", "detailed"})
DISPLAY_SECTIONS: frozenset[str] = frozenset({"inventory", "offers", "cooking", "planner", "budget", "inbox"})


def sanitize_storage_location(raw: str | None) -> str:
    cleaned = str(raw or "").strip()
    return cleaned if cleaned in STORAGE_LOCATIONS else ""


def sanitize_string_list(raw: Any, *, max_items: int = 40, max_len: int = 48) -> list[str]:
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for entry in raw[:max_items]:
        label = str(entry or "").strip()[:max_len]
        if label and label.lower() not in seen:
            seen.add(label.lower())
            out.append(label)
    return out


_SHOPPING_CADENCE_MODES: frozenset[str] = frozenset({"auto_fresh", "twice_weekly", "weekly_once", "custom_days"})
_DATE_ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_WEEKDAY_NUMS: frozenset[str] = frozenset({"1", "2", "3", "4", "5", "6", "7"})
_FAV_SLOT_TYPES: frozenset[str] = frozenset({"breakfast", "lunch", "dinner", "snack", "custom"})


def sanitize_shopping_schedule(raw: Any) -> dict[str, Any] | None:
    if not isinstance(raw, dict):
        return None
    mode = str(raw.get("mode") or "auto_fresh").strip()
    if mode not in _SHOPPING_CADENCE_MODES:
        mode = "auto_fresh"
    out: dict[str, Any] = {"mode": mode}
    raw_weekdays = raw.get("preferredWeekdays")
    if isinstance(raw_weekdays, list):
        weekdays: list[str] = []
        seen_wd: set[str] = set()
        for entry in raw_weekdays[:7]:
            val = str(entry or "").strip()
            if val in _WEEKDAY_NUMS and val not in seen_wd:
                seen_wd.add(val)
                weekdays.append(val)
        if weekdays:
            out["preferredWeekdays"] = weekdays
    raw_dates = raw.get("customTripDates")
    if isinstance(raw_dates, list):
        dates: list[str] = []
        seen_dt: set[str] = set()
        for entry in raw_dates[:14]:
            val = str(entry or "").strip()[:10]
            if _DATE_ISO_RE.match(val) and val not in seen_dt:
                seen_dt.add(val)
                dates.append(val)
        if dates:
            out["customTripDates"] = sorted(dates)
    return out


def sanitize_favorite_dishes(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    out: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for idx, entry in enumerate(raw[:60]):
        if not isinstance(entry, dict):
            continue
        title = str(entry.get("title") or "").strip()[:120]
        if not title:
            continue
        dish_id = str(entry.get("id") or f"fav-{idx + 1}").strip()[:64] or f"fav-{idx + 1}"
        if dish_id in seen_ids:
            dish_id = f"{dish_id[:56]}-{idx + 1}"
        seen_ids.add(dish_id)
        item: dict[str, Any] = {"id": dish_id, "title": title}
        if "isQuickOrFrozen" in entry and entry.get("isQuickOrFrozen") is not None:
            item["isQuickOrFrozen"] = bool(entry.get("isQuickOrFrozen"))
        if entry.get("prepMinutes") is not None:
            try:
                mins = max(1, min(360, int(entry["prepMinutes"])))
                item["prepMinutes"] = mins
            except (TypeError, ValueError):
                pass
        slot_type = str(entry.get("preferredSlotType") or "").strip()
        if slot_type in _FAV_SLOT_TYPES:
            item["preferredSlotType"] = slot_type
        raw_ings = entry.get("ingredients")
        if isinstance(raw_ings, list):
            ings: list[dict[str, str]] = []
            for ing in raw_ings[:30]:
                if not isinstance(ing, dict):
                    continue
                name = str(ing.get("name") or "").strip()[:80]
                if not name:
                    continue
                ing_obj: dict[str, str] = {"name": name}
                amt = str(ing.get("amount") or "").strip()[:48]
                if amt:
                    ing_obj["amount"] = amt
                ings.append(ing_obj)
            if ings:
                item["ingredients"] = ings
        out.append(item)
    return out


def sanitize_item_stock(raw: Any) -> dict[str, Any] | None:
    """Validiert und begrenzt das strukturierte Mehrfachpackungs-/Anbruch-Objekt."""
    if not isinstance(raw, dict):
        return None
    out: dict[str, Any] = {}
    if raw.get("packSize") is not None:
        try:
            ps = round(float(raw["packSize"]), 2)
            if 0 < ps <= 100000:
                out["packSize"] = ps
        except (TypeError, ValueError):
            pass
    pack_unit = str(raw.get("packUnit") or "").strip().lower()
    if pack_unit in STOCK_UNITS:
        out["packUnit"] = pack_unit
    try:
        sealed = int(raw.get("sealedCount") or 0)
    except (TypeError, ValueError):
        sealed = 0
    out["sealedCount"] = max(0, min(999, sealed))

    open_units: list[dict[str, Any]] = []
    raw_open = raw.get("openUnits")
    if isinstance(raw_open, list):
        for idx, unit_entry in enumerate(raw_open[:64]):
            if not isinstance(unit_entry, dict):
                continue
            uid = str(unit_entry.get("id") or f"open-{idx + 1}").strip()[:48] or f"open-{idx + 1}"
            try:
                fill = int(round(float(unit_entry.get("fillPercent") or 50)))
            except (TypeError, ValueError):
                fill = 50
            cleaned_unit: dict[str, Any] = {"id": uid, "fillPercent": max(1, min(100, fill))}
            if unit_entry.get("remainingAmount") is not None:
                try:
                    rem = round(float(unit_entry["remainingAmount"]), 2)
                    if 0 <= rem <= 100000:
                        cleaned_unit["remainingAmount"] = rem
                except (TypeError, ValueError):
                    pass
            u_code = str(unit_entry.get("unit") or "").strip().lower()
            if u_code in STOCK_UNITS:
                cleaned_unit["unit"] = u_code
            opened_at = str(unit_entry.get("openedAt") or "").strip()[:10]
            if opened_at:
                cleaned_unit["openedAt"] = opened_at
            exp_at = str(unit_entry.get("expiresAt") or "").strip()[:10]
            if exp_at:
                cleaned_unit["expiresAt"] = exp_at
            note = str(unit_entry.get("note") or "").strip()[:120]
            if note:
                cleaned_unit["note"] = note
            open_units.append(cleaned_unit)
    out["openUnits"] = open_units

    if raw.get("looseAmount") is not None:
        try:
            loose = round(float(raw["looseAmount"]), 2)
            if 0 < loose <= 100000:
                out["looseAmount"] = loose
        except (TypeError, ValueError):
            pass
    loose_unit = str(raw.get("looseUnit") or "").strip().lower()
    if loose_unit in STOCK_UNITS:
        out["looseUnit"] = loose_unit
    if raw.get("isLeftover"):
        out["isLeftover"] = True
    if raw.get("portions") is not None:
        try:
            portions = round(float(raw["portions"]), 1)
            if 0 < portions <= 99:
                out["portions"] = portions
        except (TypeError, ValueError):
            pass
    if raw.get("shelfLifeAfterOpenDays") is not None:
        try:
            days = int(raw["shelfLifeAfterOpenDays"])
            if 1 <= days <= 365:
                out["shelfLifeAfterOpenDays"] = days
        except (TypeError, ValueError):
            pass
    encoded = json.dumps(out, ensure_ascii=False)
    return out if len(encoded.encode("utf-8")) <= 16384 else None


def sanitize_display_preferences(raw: Any) -> dict[str, Any] | None:
    """Validiert per-Bereich-Anzeigeeinstellungen (Preset + boolesche Feld-Toggles)."""
    if not isinstance(raw, dict):
        return None
    out: dict[str, Any] = {}
    density = str(raw.get("density") or "").strip()
    if density in DISPLAY_DENSITIES:
        out["density"] = density
    for section in DISPLAY_SECTIONS:
        sec_val = raw.get(section)
        if isinstance(sec_val, dict):
            cleaned_sec: dict[str, bool] = {}
            for k, v in list(sec_val.items())[:24]:
                key = str(k or "").strip()[:40]
                if key.isalnum():
                    cleaned_sec[key] = bool(v)
            if cleaned_sec:
                out[section] = cleaned_sec
    return out or None


def serialize_inventory_row(
    row: dict[str, Any],
    *,
    icon_key: str,
    confined_image: bool,
    photo_verified: bool,
) -> dict[str, Any]:
    from db.inventory_repo import is_shelf_stable_non_critical_item

    raw_img = str(row.get("image_url") or "").strip()
    stock = sanitize_item_stock(_safe_json_loads(row.get("stock_json"), {})) if row.get("stock_json") else None
    location = sanitize_storage_location(row.get("storage_location"))
    notes = str(row.get("notes") or "").strip()
    name = str(row.get("name") or "")
    amount = str(row.get("amount") or "")
    category = inventory_category_safe(str(row.get("category") or ""))
    status_ui = urgency_to_ui(str(row.get("status") or ""))
    if status_ui == "Kritisch (1-2 Tage)" and is_shelf_stable_non_critical_item(
        name,
        category=category,
        storage_location=location,
        amount=amount,
        stock=stock,
        notes=notes,
    ):
        status_ui = "Vorrat (haltbar)"
    payload: dict[str, Any] = {
        "id": str(row["id"]),
        "name": name,
        "quantity": round(float(row.get("quantity") or 1.0), 2),
        "amount": amount,
        "category": category,
        "status": status_ui,
        "shelfLifeDays": int(row.get("shelf_life_days") or 14),
        "expiresAt": str(row.get("expires_at") or "")[:10],
        "iconKey": icon_key,
        "photoVerified": bool(photo_verified),
        "addedAt": str(row.get("added_at") or "")[:10],
    }
    if confined_image and raw_img:
        payload["customImageDataUrl"] = f"/api/media?path={quote(raw_img, safe='/')}"
    elif raw_img.startswith("/product-photos/") and ".." not in raw_img and "?" not in raw_img:
        payload["customImageDataUrl"] = raw_img
    if stock is not None:
        payload["stock"] = stock
    if location:
        payload["storageLocation"] = location
    store = str(row.get("store") or "").strip()
    if store:
        payload["store"] = store
    if row.get("price_eur") is not None:
        try:
            payload["priceEur"] = round(max(0.0, float(row["price_eur"])), 2)
        except (TypeError, ValueError):
            pass
    tags = sanitize_string_list(_safe_json_loads(row.get("tags_json"), []), max_items=30, max_len=40)
    if tags:
        payload["tags"] = tags
    notes = str(row.get("notes") or "").strip()
    if notes:
        payload["notes"] = notes
    barcode = str(row.get("barcode") or "").strip()
    if barcode:
        payload["barcode"] = barcode
    return payload


def serialize_catalog_row(row: dict[str, Any], *, icon_key: str = "pantry_generic", confined_image: bool = False) -> dict[str, Any]:
    raw_img = str(row.get("image_url") or "").strip()
    payload: dict[str, Any] = {
        "id": str(row["id"]),
        "ean": str(row.get("ean") or ""),
        "name": str(row.get("name") or ""),
        "brand": str(row.get("brand") or ""),
        "quantityLabel": str(row.get("quantity_label") or ""),
        "category": inventory_category_safe(str(row.get("category") or "")),
        "packaging": str(row.get("packaging") or ""),
        "store": str(row.get("store") or ""),
        "defaultShelfLifeDays": int(row.get("default_shelf_life_days") or 14),
        "imageSource": str(row.get("image_source") or "manual"),
        "verified": bool(row.get("verified", 1)),
        "useCount": int(row.get("use_count") or 1),
        "iconKey": icon_key or "pantry_generic",
        "updatedAt": str(row.get("updated_at") or "")[:19],
    }
    if confined_image and raw_img:
        payload["imageUrl"] = f"/api/media?path={quote(raw_img, safe='/')}"
    return payload


_UNIT_QTY_RE = re.compile(
    r"(?:(\d+)\s*[x×]\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|liter|wl|waschladungen|tabs?|stück|stk\.?|rollen?)\b",
    re.IGNORECASE,
)


def normalize_offer_category_ui(raw: str) -> str:
    cleaned = (raw or "").strip()
    if cleaned in OFFER_CATEGORIES:
        return cleaned
    from schemas import normalize_offer_category

    return normalize_offer_category(cleaned)


def compute_base_price_label(price: float, unit: str = "", product: str = "") -> str:
    """Berechnet einen vergleichbaren Grundpreis (€/kg, €/l, €/WL, €/Stk.), falls eine Menge erkennbar ist."""
    if not price or price <= 0:
        return ""
    text = f"{unit or ''} {product or ''}".strip()
    match = _UNIT_QTY_RE.search(text)
    if not match:
        return ""
    mult = int(match.group(1)) if match.group(1) else 1
    try:
        qty = float(match.group(2).replace(",", ".")) * max(1, mult)
    except ValueError:
        return ""
    if qty <= 0:
        return ""
    raw_unit = match.group(3).lower().rstrip(".")
    if raw_unit == "g":
        return f"{price / (qty / 1000.0):.2f} €/kg".replace(".", ",")
    if raw_unit == "kg":
        return f"{price / qty:.2f} €/kg".replace(".", ",")
    if raw_unit == "ml":
        return f"{price / (qty / 1000.0):.2f} €/l".replace(".", ",")
    if raw_unit in ("l", "liter"):
        return f"{price / qty:.2f} €/l".replace(".", ",")
    if raw_unit in ("wl", "waschladungen"):
        return f"{price / qty:.2f} €/WL".replace(".", ",")
    if raw_unit in ("tab", "tabs") and qty >= 2:
        return f"{price / qty:.2f} €/Tab".replace(".", ",")
    if raw_unit in ("rolle", "rollen") and qty >= 2:
        return f"{price / qty:.2f} €/Rolle".replace(".", ",")
    if raw_unit in ("stück", "stk") and qty >= 2:
        return f"{price / qty:.2f} €/Stk.".replace(".", ",")
    return ""


def serialize_offer_row(
    row: dict[str, Any],
    *,
    icon_key: str = "pantry",
    confined_image: bool = False,
) -> dict[str, Any]:
    price = round(float(row.get("price") or 0.0), 2)
    unit = str(row.get("unit") or "")
    product = str(row.get("product") or "")
    base_price = str(row.get("base_price") or "").strip() or compute_base_price_label(price, unit, product)
    raw_img = str(row.get("image_url") or "").strip()
    payload: dict[str, Any] = {
        "id": str(row["id"]),
        "store": str(row.get("store") or "Unbekannt"),
        "product": product,
        "price": price,
        "unit": unit,
        "basePrice": base_price,
        "validUntil": str(row.get("valid_until") or ""),
        "offerCategory": normalize_offer_category_ui(str(row.get("offer_category") or "")),
        "weekKey": str(row.get("week_key") or ""),
        "iconKey": icon_key or "pantry",
    }
    if confined_image and raw_img:
        payload["imageUrl"] = f"/api/media?path={quote(raw_img, safe='/')}"
    elif raw_img.startswith(("http://", "https://")) and row.get("id") is not None:
        try:
            oid = int(row["id"])
            if oid > 0:
                payload["imageUrl"] = f"/api/offers/{oid}/image"
        except (TypeError, ValueError):
            pass
    if row.get("original_price") is not None:
        try:
            orig = round(float(row["original_price"]), 2)
            if orig > 0:
                payload["originalPrice"] = orig
        except (TypeError, ValueError):
            pass
    valid_from = str(row.get("valid_from") or "").strip()
    if valid_from:
        payload["validFrom"] = valid_from
    sale_label = str(row.get("sale_label") or "").strip()
    if sale_label:
        payload["saleLabel"] = sale_label
    note = str(row.get("note") or "").strip()
    if note:
        payload["note"] = note
    tags = sanitize_string_list(_safe_json_loads(row.get("tags_json"), []), max_items=20, max_len=40)
    if tags:
        payload["tags"] = tags
    req_app = bool(row.get("requires_app"))
    app_program = str(row.get("app_program") or "").strip()
    non_app_price: float | None = None
    if row.get("non_app_price") not in (None, ""):
        try:
            cand_na = round(float(row["non_app_price"]), 2)
            if cand_na > price:
                non_app_price = cand_na
        except (TypeError, ValueError):
            non_app_price = None
    if not req_app:
        from services.offers.app_requirement import detect_offer_app_requirement

        detected = detect_offer_app_requirement(
            store=payload["store"],
            product=product,
            note=note,
            sale_label=sale_label,
            tags=tags,
        )
        if detected:
            req_app = True
            app_program = app_program or str(detected.get("app_program") or "")
            if non_app_price is None and detected.get("non_app_price"):
                cand_na = round(float(detected["non_app_price"]), 2)
                if cand_na > price:
                    non_app_price = cand_na
    if req_app:
        payload["requiresApp"] = True
        if app_program:
            payload["appProgram"] = app_program
        if non_app_price is not None:
            payload["nonAppPrice"] = non_app_price
    return payload


def serialize_shopping_row(
    row: dict[str, Any],
    *,
    icon_key: str = "pantry",
    confined_image: bool = False,
) -> dict[str, Any]:
    raw_img = str(row.get("image_url") or "").strip()
    item: dict[str, Any] = {
        "id": str(row["id"]),
        "item": str(row.get("item") or ""),
        "baseItem": str(row.get("base_item") or ""),
        "store": str(row.get("store") or "Beliebig"),
        "category": inventory_category_safe(str(row.get("category") or "")),
        "checked": bool(row.get("checked")),
        "iconKey": icon_key or "pantry",
    }
    if confined_image and raw_img:
        item["imageUrl"] = f"/api/media?path={quote(raw_img, safe='/')}"
    offer_store = str(row.get("offer_store") or "").strip()
    if offer_store:
        item["offerStore"] = offer_store
    offer_product = str(row.get("offer_product") or "").strip()
    if offer_product:
        item["offerProduct"] = offer_product
    offer_price = float(row.get("offer_price") or 0.0)
    if offer_price > 0:
        item["offerPrice"] = round(offer_price, 2)
    priority = str(row.get("priority") or "").strip()
    if priority in ("hoch", "normal", "niedrig"):
        item["priority"] = priority
    note = str(row.get("note") or "").strip()
    if note:
        item["note"] = note
    planned_buy_date = str(row.get("planned_buy_date") or "").strip()[:10]
    if _DATE_ISO_RE.match(planned_buy_date):
        item["plannedBuyDate"] = planned_buy_date
    planned_buy_label = str(row.get("planned_buy_label") or "").strip()[:48]
    if planned_buy_label:
        item["plannedBuyLabel"] = planned_buy_label
    return item


def serialize_expense_row(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(row["id"]),
        "source": str(row.get("source") or "Manuell"),
        "amountEur": round(float(row.get("amount_eur") or 0.0), 2),
        "budgetCategory": budget_category_to_ui(str(row.get("budget_category") or "")),
        "note": str(row.get("note") or ""),
        "spentAt": str(row.get("spent_at") or "")[:10],
    }


def serialize_receipt_row(row: dict[str, Any]) -> dict[str, Any]:
    from services.receipt_enhance import sanitize_excluded_note, sanitize_receipt_store

    raw_items = row.get("items") if isinstance(row.get("items"), list) else _safe_json_loads(row.get("items_json"), [])
    items = [
        {
            "name": str(it.get("name") or ""),
            "quantity": round(float(it.get("quantity") or 1.0), 2),
            "amount": str(it.get("amount") or ""),
            "priceEur": round(float(it.get("price_eur") if "price_eur" in it else it.get("priceEur") or 0.0), 2),
        }
        for it in raw_items
        if isinstance(it, dict) and it.get("name")
    ]
    raw_label = str(row.get("source_label") or "")
    clean_label = sanitize_receipt_store(raw_label, items=items) or "Unbekannter Markt"
    return {
        "id": str(row["id"]),
        "sourceLabel": clean_label,
        "scannedAt": str(row.get("scanned_at") or "")[:10],
        "cookingTotalEur": round(float(row.get("cooking_total_eur") or 0.0), 2),
        "snacksTotalEur": round(float(row.get("snacks_total_eur") or 0.0), 2),
        "otherFoodTotalEur": round(float(row.get("other_food_total_eur") or 0.0), 2),
        "excludedNote": sanitize_excluded_note(str(row.get("excluded_note") or "")),
        "items": items,
    }


def serialize_inbox_row(row: dict[str, Any]) -> dict[str, Any]:
    from services.receipt_enhance import sanitize_excluded_note, sanitize_receipt_store

    payload = row.get("payload") if isinstance(row.get("payload"), dict) else _safe_json_loads(row.get("payload_json"), {})
    scan_type = str(row.get("scan_type") or "receipt")
    if scan_type not in ("receipt", "product", "flyer"):
        scan_type = "receipt"
    raw_items = payload.get("items") if isinstance(payload.get("items"), list) else []
    items = []
    for it in raw_items:
        if not isinstance(it, dict) or not it.get("name"):
            continue
        entry: dict[str, Any] = {
            "name": str(it.get("name") or ""),
            "quantity": round(float(it.get("quantity") or 1.0), 2),
            "amount": str(it.get("amount") or ""),
            "category": inventory_category_safe(str(it.get("category") or "")),
            "shelfLifeDays": int(it.get("shelf_life_days") if "shelf_life_days" in it else it.get("shelfLifeDays") or 14),
            "priceEur": round(float(it.get("price_eur") if "price_eur" in it else it.get("priceEur") or 0.0), 2),
        }
        if it.get("is_opened") or it.get("isOpened"):
            entry["isOpened"] = True
        bbox = it.get("bbox")
        if isinstance(bbox, list) and len(bbox) == 4:
            entry["bbox"] = [int(v) for v in bbox]
        items.append(entry)

    raw_offers = payload.get("offers") if isinstance(payload.get("offers"), list) else []
    offers = []
    for off in raw_offers:
        if not isinstance(off, dict) or not off.get("product"):
            continue
        offers.append(
            {
                "store": str(off.get("store") or "Unbekannt"),
                "product": str(off.get("product") or ""),
                "price": round(float(off.get("price") or 0.0), 2),
                "unit": str(off.get("unit") or ""),
                "basePrice": str(off.get("base_price") or off.get("basePrice") or ""),
                "validUntil": str(off.get("valid_until") or off.get("validUntil") or ""),
                "offerCategory": normalize_offer_category_ui(str(off.get("offer_category") or off.get("offerCategory") or "")),
                "weekKey": str(off.get("week_key") or off.get("weekKey") or ""),
            }
        )
    raw_source_label = str(row.get("source_label") or "")
    source_label = (
        sanitize_receipt_store(raw_source_label, str(payload.get("store") or ""), items=items) or "Unbekannter Markt"
        if scan_type == "receipt"
        else raw_source_label
    )
    raw_note = str(row.get("excluded_note") or "")
    excluded_note = sanitize_excluded_note(raw_note) if scan_type == "receipt" else raw_note
    out: dict[str, Any] = {
        "id": str(row["id"]),
        "scanType": scan_type,
        "sourceLabel": source_label,
        "createdAt": str(row.get("created_at") or "")[:19],
        "items": items,
        "offers": offers,
        "cookingTotalEur": round(float(row.get("cooking_total_eur") or 0.0), 2),
        "snacksTotalEur": round(float(row.get("snacks_total_eur") or 0.0), 2),
        "otherFoodTotalEur": round(float(row.get("other_food_total_eur") or 0.0), 2),
        "excludedNote": excluded_note,
    }
    if scan_type == "receipt":
        r_date = str(payload.get("receipt_date") or payload.get("receiptDate") or "").strip()[:10]
        if r_date:
            out["receiptDate"] = r_date
        raw_ocr = str(payload.get("raw_ocr_text") or payload.get("rawOcrText") or "")
        if raw_ocr:
            out["rawOcrText"] = raw_ocr[:16000]
        printed_tot = float(payload.get("printed_total_eur") if "printed_total_eur" in payload else payload.get("printedTotalEur") or 0.0)
        parsed_tot = float(payload.get("parsed_items_total_eur") if "parsed_items_total_eur" in payload else payload.get("parsedItemsTotalEur") or 0.0)
        reconciled_tot = float(payload.get("reconciled_total_eur") if "reconciled_total_eur" in payload else payload.get("reconciledTotalEur") or 0.0)
        diff_tot = float(payload.get("checksum_diff_eur") if "checksum_diff_eur" in payload else payload.get("checksumDiffEur") or 0.0)
        if printed_tot > 0:
            out["printedTotalEur"] = round(printed_tot, 2)
        if parsed_tot > 0:
            out["parsedItemsTotalEur"] = round(parsed_tot, 2)
        if reconciled_tot > 0:
            out["reconciledTotalEur"] = round(reconciled_tot, 2)
        cs_status = str(payload.get("checksum_status") or payload.get("checksumStatus") or "").strip()
        if cs_status in ("matched", "mismatch", "unknown"):
            out["checksumStatus"] = cs_status
        if cs_status in ("matched", "mismatch"):
            out["checksumDiffEur"] = round(diff_tot, 2)
        ocr_eng = str(payload.get("ocr_engine") or payload.get("ocrEngine") or "").strip()[:80]
        if ocr_eng:
            out["ocrEngine"] = ocr_eng
    return out


def serialize_recipe_card(raw: dict[str, Any], *, fallback_id: str) -> dict[str, Any]:
    raw_ings = raw.get("ingredients") if isinstance(raw.get("ingredients"), list) else []
    ingredients = []
    for ing in raw_ings:
        if isinstance(ing, dict):
            status = str(ing.get("status") or "vorrat")
            if status not in ("vorrat", "ersetzt", "fehlt", "optional_weggelassen"):
                status = "vorrat"
            ingredients.append(
                {
                    "name": str(ing.get("name") or ""),
                    "amount": str(ing.get("amount") or ""),
                    "amountNoScale": str(ing.get("amount_no_scale") or ing.get("amountNoScale") or ing.get("amount") or ""),
                    "status": status,
                }
            )
        elif isinstance(ing, str) and ing.strip():
            ingredients.append({"name": ing.strip(), "amount": "", "amountNoScale": "", "status": "vorrat"})
    prep_time = str(raw.get("prep_time") or raw.get("prepTime") or "25 Min.")
    return {
        "id": str(raw.get("id") or fallback_id),
        "title": str(raw.get("title") or "Unbenanntes Rezept"),
        "prepTime": prep_time,
        "prepMinutes": int(raw.get("prep_minutes") or raw.get("prepMinutes") or _extract_minutes(prep_time)),
        "servings": max(1, int(raw.get("servings") or 2)),
        "dietTags": [str(t) for t in (raw.get("diet_tags") or raw.get("dietTags") or [])],
        "cuisine": str(raw.get("cuisine") or "Alltagsküche"),
        "requiredEquipment": [str(e) for e in (raw.get("required_equipment") or raw.get("requiredEquipment") or [])],
        "estimatedExtraCostEur": round(float(raw.get("estimated_extra_cost_eur") or raw.get("estimatedExtraCostEur") or 0.0), 2),
        "summary": str(raw.get("summary") or raw.get("notes") or ""),
        "ingredients": ingredients,
        "steps": [str(s) for s in (raw.get("steps") or []) if str(s).strip()],
        "usedIngredients": _split_csv(raw.get("used_ingredients") or raw.get("usedIngredients")),
        "missingIngredients": _split_csv(raw.get("missing_ingredients") or raw.get("missingIngredients")),
        "equipmentNotes": str(raw.get("equipment_notes") or raw.get("equipmentNotes") or ""),
        "sourceTitle": str(raw.get("source_title") or raw.get("sourceTitle") or ""),
        "sourceUrl": _safe_http_url(str(raw.get("source_url") or raw.get("sourceUrl") or "")),
    }


def serialize_custom_recipe_row(row: dict[str, Any]) -> dict[str, Any]:
    ingredients = _safe_json_loads(row.get("ingredients_json"), [])
    steps = _safe_json_loads(row.get("steps_json"), [])
    diet_tags = _safe_json_loads(row.get("diet_tags_json"), [])
    tags = _safe_json_loads(row.get("tags_json"), [])
    meal_types = _safe_json_loads(row.get("meal_types_json"), [])
    req_eq = _safe_json_loads(row.get("required_equipment_json"), [])
    card = serialize_recipe_card(
        {
            "id": f"custom-{row['id']}",
            "title": row.get("title") or "Eigenes Rezept",
            "prep_time": row.get("prep_time") or f"{int(row.get('prep_minutes') or 25)} Min.",
            "prep_minutes": int(row.get("prep_minutes") or 25),
            "servings": max(1, int(row.get("servings") or 2)),
            "diet_tags": diet_tags if isinstance(diet_tags, list) else [],
            "cuisine": row.get("cuisine") or "Eigene Küche",
            "required_equipment": req_eq if isinstance(req_eq, list) else [],
            "estimated_extra_cost_eur": 0.0,
            "summary": row.get("summary") or row.get("notes") or "",
            "ingredients": ingredients if isinstance(ingredients, list) else [],
            "steps": steps if isinstance(steps, list) else [],
            "used_ingredients": [],
            "missing_ingredients": [],
            "equipment_notes": row.get("equipment_notes") or "",
            "source_title": row.get("source_title") or "",
            "source_url": row.get("source_url") or "",
        },
        fallback_id=f"custom-{row['id']}",
    )
    diff = str(row.get("difficulty") or "einfach").strip().lower()
    if diff not in ("einfach", "mittel", "anspruchsvoll"):
        diff = "einfach"
    spice = str(row.get("spice_level") or "mild").strip().lower()
    if spice not in ("mild", "mittel", "scharf", "sehr scharf"):
        spice = "mild"
    card["isCustom"] = True
    card["difficulty"] = diff
    card["spiceLevel"] = spice
    card["tags"] = [str(t) for t in tags if str(t).strip()] if isinstance(tags, list) else []
    card["mealTypes"] = [str(m) for m in meal_types if str(m).strip()] if isinstance(meal_types, list) else []
    card["isDirectSource"] = bool(row.get("is_direct_source")) and bool(card["sourceUrl"])
    safe_img = _safe_http_url(str(row.get("image_url") or ""))
    if safe_img:
        card["imageUrl"] = safe_img
    card["updatedAt"] = str(row.get("updated_at") or row.get("created_at") or "")
    return card


def serialize_planned_recipe_row(row: dict[str, Any]) -> dict[str, Any]:
    orig = _safe_json_loads(row.get("original_recipe_json"), {})
    if not orig:
        orig = {
            "title": row.get("title"),
            "prep_time": row.get("prep_time"),
            "servings": row.get("servings"),
            "used_ingredients": _split_csv(row.get("used_ingredients")),
            "missing_ingredients": _split_csv(row.get("missing_ingredients")),
            "notes": row.get("notes"),
            "ingredients": _safe_json_loads(row.get("ingredients_json"), []),
            "steps": _safe_json_loads(row.get("steps_json"), []),
            "equipment_notes": row.get("equipment_notes"),
            "source_url": row.get("source_url"),
        }
    priority = "hoch" if str(row.get("priority") or "").lower() == "hoch" else "normal"
    return {
        "id": str(row["id"]),
        "cookDate": str(row.get("cook_date") or "")[:10],
        "priority": priority,
        "recipe": serialize_recipe_card(orig, fallback_id=f"plan-{row['id']}"),
    }


def serialize_cooked_recipe_row(row: dict[str, Any]) -> dict[str, Any]:
    orig = _safe_json_loads(row.get("original_recipe_json"), {})
    used = _safe_json_loads(row.get("used_ingredients_json"), [])
    if not orig:
        orig = {
            "title": row.get("title"),
            "prep_time": row.get("prep_time"),
            "servings": row.get("servings"),
            "used_ingredients": used,
            "notes": row.get("notes"),
            "ingredients": _safe_json_loads(row.get("ingredients_json"), []),
            "steps": _safe_json_loads(row.get("steps_json"), []),
            "equipment_notes": row.get("equipment_notes"),
            "source_url": row.get("source_url"),
        }
    return {
        "id": str(row["id"]),
        "cookedAt": str(row.get("cooked_at") or "")[:10],
        "recipe": serialize_recipe_card(orig, fallback_id=f"cook-{row['id']}"),
        "deductedItems": [str(x) for x in used if str(x).strip()],
    }


def empty_meal_plan(*, week_key: str, today: date | None = None) -> dict[str, Any]:
    ref = today or date.today()
    monday = ref - timedelta(days=ref.weekday())
    return {
        "weekKey": week_key,
        "weekSummary": "Noch kein Wochenplan gespeichert. Starte oben die lokale Wochenplanung.",
        "detourRecommendation": "",
        "estimatedTotalEur": 0.0,
        "days": [
            {
                "day": _DAY_NAMES[i],
                "dateIso": (monday + timedelta(days=i)).isoformat(),
                "mealTitle": "Noch offen",
                "prepTime": "—",
                "servings": 2,
                "estimatedCostEur": 0.0,
                "storeHint": "Vorrat",
                "usedFromPantry": [],
                "buyItems": [],
            }
            for i in range(7)
        ],
    }


def serialize_meal_plan_row(row: dict[str, Any] | None, *, week_key: str, today: date | None = None) -> dict[str, Any]:
    if not row:
        return empty_meal_plan(week_key=week_key, today=today)
    structured = row.get("structured") if isinstance(row.get("structured"), dict) else _safe_json_loads(row.get("structured_json"), {})
    raw_days = structured.get("days") if isinstance(structured.get("days"), list) else []
    if not raw_days:
        plan = empty_meal_plan(week_key=week_key, today=today)
        if row.get("plan_text"):
            plan["weekSummary"] = str(row["plan_text"])[:320]
        return plan
    ref = today or date.today()
    monday = ref - timedelta(days=ref.weekday())
    days = []
    for idx, raw_day in enumerate(raw_days[:14]):
        if not isinstance(raw_day, dict):
            continue
        raw_slots = raw_day.get("slots") if isinstance(raw_day.get("slots"), list) else None
        has_explicit_empty_slots = raw_slots is not None and len(raw_slots) == 0
        raw_title = raw_day.get("meal_title") if "meal_title" in raw_day else raw_day.get("mealTitle")
        raw_prep = raw_day.get("prep_time") if "prep_time" in raw_day else raw_day.get("prepTime")
        raw_store = raw_day.get("store_hint") if "store_hint" in raw_day else raw_day.get("storeHint")
        fallback_date = (monday + timedelta(days=idx)).isoformat()
        day_obj: dict[str, Any] = {
            "day": str(raw_day.get("day") or _DAY_NAMES[idx % 7]),
            "dateIso": str(raw_day.get("date_iso") or raw_day.get("dateIso") or fallback_date)[:10],
            "mealTitle": (
                str(raw_title or "")
                if (raw_title is not None and (has_explicit_empty_slots or str(raw_title).strip()))
                else "Noch offen"
            ),
            "prepTime": (
                str(raw_prep or "")
                if (raw_prep is not None and (has_explicit_empty_slots or str(raw_prep).strip()))
                else "25 Min."
            ),
            "servings": max(1, int(raw_day.get("servings") or 2)),
            "estimatedCostEur": round(float(raw_day.get("estimated_cost_eur") or raw_day.get("estimatedCostEur") or 0.0), 2),
            "storeHint": (
                str(raw_store or "")
                if (raw_store is not None and (has_explicit_empty_slots or str(raw_store).strip()))
                else "Vorrat"
            ),
            "usedFromPantry": _split_csv(raw_day.get("used_from_pantry") or raw_day.get("usedFromPantry")),
            "buyItems": _split_csv(raw_day.get("buy_items") or raw_day.get("buyItems")),
        }
        if raw_slots is not None:
            day_obj["slots"] = sanitize_meal_slots(raw_slots)
        if raw_day.get("totalCostEur") is not None:
            day_obj["totalCostEur"] = round(float(raw_day.get("totalCostEur") or 0.0), 2)
        if raw_day.get("locked"):
            day_obj["locked"] = True
        if raw_day.get("lockNote"):
            day_obj["lockNote"] = str(raw_day.get("lockNote"))
        if raw_day.get("dayMode"):
            day_obj["dayMode"] = str(raw_day.get("dayMode"))
        if raw_day.get("scheduleType"):
            day_obj["scheduleType"] = str(raw_day.get("scheduleType"))
        if isinstance(raw_day.get("dailyNutrientSummary"), dict):
            day_obj["dailyNutrientSummary"] = raw_day["dailyNutrientSummary"]
        if isinstance(raw_day.get("disabledSlotIds"), list):
            day_obj["disabledSlotIds"] = [
                str(s).strip() for s in raw_day["disabledSlotIds"] if str(s or "").strip()
            ]
        if raw_day.get("note"):
            day_obj["note"] = str(raw_day.get("note"))
        days.append(day_obj)
    out: dict[str, Any] = {
        "weekKey": str(structured.get("week_key") or structured.get("weekKey") or week_key),
        "weekSummary": str(structured.get("week_summary") or structured.get("weekSummary") or row.get("plan_text") or ""),
        "detourRecommendation": str(structured.get("detour_recommendation") or structured.get("detourRecommendation") or ""),
        "estimatedTotalEur": round(float(structured.get("estimated_total_eur") or structured.get("estimatedTotalEur") or 0.0), 2),
        "days": days,
    }
    for opt_key in (
        "plannedShoppingList",
        "shoppingTrips",
        "shoppingSchedule",
        "planDaysCount",
        "planBudgetEur",
        "slotConfigs",
        "usedOfferCount",
        "strictCheapOffersOnly",
        "lifePreset",
        "focusBatchMode",
        "tightBudgetMode",
        "pantrySnapshotSignature",
        "appliedOccasionRules",
        "scenario",
        "budgetCapEur",
        "constraintReport",
        "recipeOverrides",
        "stapleAdvisories",
        "generatedAt",
        "reviewStatus",
        "confirmedAt",
        "skippedBuyKeys",
        "mustIncludePantryIds",
        "unschedulablePantryIds",
        "planningStrategy",
        "offerOverrides",
    ):
        if opt_key in structured and structured[opt_key] is not None:
            if opt_key == "shoppingSchedule":
                clean_sched = sanitize_shopping_schedule(structured[opt_key])
                if clean_sched is not None:
                    out["shoppingSchedule"] = clean_sched
            elif opt_key in ("mustIncludePantryIds", "unschedulablePantryIds"):
                raw_ids = structured[opt_key]
                if isinstance(raw_ids, list):
                    clean_ids: list[str] = []
                    seen_ids: set[str] = set()
                    for entry in raw_ids[:64]:
                        val = str(entry or "").strip()[:128]
                        if val and val not in seen_ids:
                            seen_ids.add(val)
                            clean_ids.append(val)
                    if clean_ids:
                        out[opt_key] = clean_ids
            else:
                out[opt_key] = structured[opt_key]
    return out


def serialize_excluded_row(row: dict[str, Any]) -> dict[str, Any]:
    mode = str(row.get("mode") or "never")
    if mode not in ("never", "snooze", "max_per_week"):
        mode = "never"
    entry: dict[str, Any] = {
        "id": str(row["id"]),
        "itemName": str(row.get("item_name") or ""),
        "mode": mode,
    }
    if mode == "snooze" and row.get("snooze_until"):
        entry["snoozeUntil"] = str(row["snooze_until"])[:10]
    if mode == "max_per_week":
        entry["maxPerWeek"] = max(1, int(row.get("max_per_week") or 1))
    return entry


def sanitize_queue_status(status: dict[str, Any], *, viewer_username: str, is_admin: bool) -> dict[str, Any]:
    """Wandelt den FIFO-Warteschlangen-Status in kompakte UI-Einträge um (ohne fremde Benutzernamen)."""
    jobs: list[dict[str, Any]] = []
    active = status.get("active")
    if isinstance(active, dict):
        owner = str(active.get("user_label") or "")
        label = str(active.get("task_label") or "Lokale Anfrage")
        if is_admin or owner == viewer_username:
            jobs.append(
                {
                    "id": f"active-{active.get('ticket_id', 0)}",
                    "label": label,
                    "model": str(active.get("model_name") or ""),
                    "position": 0,
                    "remainingS": max(1, int(round(float(active.get("remaining_s") or 1.0)))),
                }
            )
        else:
            jobs.append(
                {
                    "id": f"active-{active.get('ticket_id', 0)}",
                    "label": "Aktiver Haushalts-Auftrag",
                    "model": str(active.get("model_name") or ""),
                    "position": 0,
                    "remainingS": max(1, int(round(float(active.get("remaining_s") or 1.0)))),
                }
            )
    for item in status.get("waiting") or []:
        if not isinstance(item, dict):
            continue
        owner = str(item.get("user_label") or "")
        label = str(item.get("task_label") or "Wartender Auftrag") if (is_admin or owner == viewer_username) else "Wartender Auftrag"
        jobs.append(
            {
                "id": f"wait-{item.get('ticket_id', 0)}",
                "label": label,
                "model": str(item.get("model_name") or ""),
                "position": int(item.get("position") or 1),
                "remainingS": max(1, int(round(float(item.get("estimated_wait_s") or 1.0)))),
            }
        )
    ram_lane_raw = status.get("ram_lane")
    ram_lane_dto: dict[str, Any] | None = None
    if isinstance(ram_lane_raw, dict):
        ram_active = ram_lane_raw.get("active")
        ram_lane_dto = {
            "busy": bool(ram_lane_raw.get("busy")),
            "waitingCount": int(ram_lane_raw.get("waiting_count") or 0),
        }
        if isinstance(ram_active, dict):
            ram_owner = str(ram_active.get("user_label") or "")
            ram_lane_dto["activeLabel"] = (
                str(ram_active.get("task_label") or "RAM-Offload")
                if (is_admin or ram_owner == viewer_username)
                else "RAM-Offload aktiv"
            )
            ram_lane_dto["activeModel"] = str(ram_active.get("model_name") or "")

    out_dto: dict[str, Any] = {
        "busy": bool(status.get("busy")),
        "maxQueue": int(status.get("max_queue") or 8),
        "maxPerUser": int(status.get("max_per_user") or 3),
        "fairQueuing": bool(status.get("fair_queuing", True)),
        "jobs": jobs,
    }
    if ram_lane_dto is not None:
        out_dto["ramLane"] = ram_lane_dto
    return out_dto
