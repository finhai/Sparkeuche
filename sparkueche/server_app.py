"""SparKüche v2.0 — Einprozess-FastAPI-Server für das React/Tailwind-PWA-Frontend und lokale SQLite/Ollama-APIs.

Start (zwingend mit --workers 1, damit die In-Process-FIFO-Queue GPU-Aufträge seriell steuert):
    uvicorn server_app:app --host 127.0.0.1 --port 8502 --workers 1 --proxy-headers --forwarded-allow-ips=127.0.0.1
"""

from __future__ import annotations

import asyncio
import gc
import hashlib
import json
import logging
import os
import re
import shutil
import sqlite3
import threading
import time
from contextlib import asynccontextmanager
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Literal
from urllib.parse import parse_qs, quote, urljoin, urlparse

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

import config
from db import (
    auth_repo,
    budget_repo,
    calendar_repo,
    catalog_repo,
    governance_repo,
    inbox_repo,
    inventory_repo,
    offers_repo,
    preferences_repo,
    recipe_catalog_repo,
    stores_repo,
    taste_repo,
)
from db.connection import check_db_health, init_db
from db.governance_repo import QuotaExceededError, StorageLimitError
from schemas import UserPreferences
from server_helpers import (
    MAX_UPLOAD_BYTES,
    MAX_UPLOAD_FILES,
    SKILL_LEVELS,
    SPICE_LEVELS,
    SlidingWindowRateLimiter,
    budget_category_to_db,
    budget_category_to_ui,
    inject_server_mode_meta,
    inventory_category_safe,
    inventory_view_to_db,
    inventory_view_to_ui,
    is_allowed_image_bytes,
    parse_positive_int_id,
    resolve_client_ip,
    sanitize_display_preferences,
    sanitize_favorite_dishes,
    sanitize_item_stock,
    sanitize_queue_status,
    sanitize_shopping_schedule,
    sanitize_storage_location,
    sanitize_string_list,
    serialize_catalog_row,
    serialize_cooked_recipe_row,
    serialize_custom_recipe_row,
    serialize_excluded_row,
    serialize_expense_row,
    serialize_inbox_row,
    serialize_inventory_row,
    serialize_meal_plan_row,
    serialize_offer_row,
    serialize_planned_recipe_row,
    serialize_receipt_row,
    serialize_recipe_card,
    serialize_shopping_row,
    urgency_to_db,
    verify_csrf_headers,
)
from services.bg_jobs import (
    cancel_background_job,
    get_job_result,
    get_job_status,
    submit_background_job,
)
from services.ical_export import render_ics_feed
from services.ingredient_icons import (
    detect_container_kind,
    detect_known_brands,
    is_non_food_drugstore_or_pet,
    is_non_food_lighting_or_hardware,
    load_photo_meta,
    resolve_ingredient_icon_key,
    sanitize_product_name,
    save_photo_meta,
)
from services.invite_mailer import (
    build_invite_email,
    is_smtp_configured,
    resolve_public_app_url,
    send_invite_email_smtp,
)
from services.llm_queue import LLMOverloadError, get_available_ram_mb, get_llm_queue_status, get_total_ram_mb
from services.local_llm import (
    LocalKitchenClient,
    fetch_ollama_health,
    normalize_quarter_turn,
    rotate_image_bytes,
)
from services.location import (
    detect_aldi_region,
    format_location_hint,
    is_valid_postal_code,
    lookup_postal_code,
    sanitize_rewe_market_id,
)
from services.net_safety import (
    DEFAULT_USER_AGENT,
    is_confined_data_image_path,
    safe_get,
    validate_public_http_url,
)
from services.offers.base import classify_offer_category, repair_inventory_category
from services.offers.engine import fetch_weekly_offers
from services.planner_engine import (
    VALID_COOKING_RHYTHMS,
    generate_deterministic_meal_plan,
    load_planning_profiles,
    sanitize_containers,
    sanitize_stock_up_strategy,
    sanitize_storage_profile,
)
from services.product_images import (
    cache_offer_image,
    download_and_cache_catalog_image,
    download_and_cache_product_image,
    enrich_missing_images,
    get_probed_candidate_preview,
    has_raster_image_magic,
    lookup_product_by_barcode,
    promote_user_image_to_catalog,
    save_catalog_image,
    save_uploaded_product_icon,
    search_product_photo_candidates,
    trim_process_heap,
    user_image_dir,
)
from services.prompts import build_rescue_prompt
from services.recipe_verifier import find_direct_recipe_match, search_grounded_recipes
from services.scan_diagnostics import list_scan_diagnostics, record_scan_diagnostic
from services.shopping_replan import apply_queued_shopping_actions

logger = logging.getLogger("sparkueche.server")
_SERVICES_LOGGER = logging.getLogger("services")
if not _SERVICES_LOGGER.handlers and not logging.getLogger().handlers:
    _srv_handler = logging.StreamHandler()
    _srv_handler.setFormatter(logging.Formatter("%(levelname)s:     %(message)s"))
    _SERVICES_LOGGER.addHandler(_srv_handler)
_SERVICES_LOGGER.setLevel(logging.INFO)

SESSION_COOKIE_NAME = "sk_session"
FRONTEND_DIST = (config.BASE_DIR / "frontend_dist").resolve()
PWA_FALLBACK_DIR = (config.BASE_DIR / "deploy_configs" / "pwa").resolve()
_AUTH_LIMITER = SlidingWindowRateLimiter(max_requests=20, window_seconds=300.0)
_ICAL_LIMITER = SlidingWindowRateLimiter(max_requests=60, window_seconds=300.0)
_WRITE_LIMITER = SlidingWindowRateLimiter(max_requests=240, window_seconds=60.0)
_LLM_USER_LIMITER = SlidingWindowRateLimiter(max_requests=30, window_seconds=300.0)
_CSP_HEADER = (
    "default-src 'self'; "
    "script-src 'self' 'wasm-unsafe-eval' https://apis.google.com; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; "
    "media-src 'self' blob:; "
    "worker-src 'self' blob:; "
    "font-src 'self' data:; "
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com; "
    "connect-src 'self' https://world.openfoodfacts.org https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com; "
    "object-src 'none'; "
    "frame-ancestors 'self'; "
    "base-uri 'self'; "
    "form-action 'self'"
)

_SSE_LOCK = threading.Lock()
_OFFER_FETCH_LOCK = threading.Lock()
_ACTIVE_OFFER_JOB_LOCK = threading.Lock()
_ACTIVE_OFFER_JOB_ID: str | None = None
_SSE_SUBSCRIBERS: dict[int, set[tuple[asyncio.AbstractEventLoop, asyncio.Queue[str]]]] = {}
_MAX_SSE_PER_USER = 16
_MAX_SSE_TOTAL = 128
_SSE_CLOSE_SENTINEL = "__close__"


def _notify_user_state_changed(user_id: int, topic: str = "state") -> None:
    with _SSE_LOCK:
        subs = list(_SSE_SUBSCRIBERS.get(int(user_id), ()))
    for loop, queue in subs:
        if loop.is_closed():
            continue
        try:
            loop.call_soon_threadsafe(_enqueue_sse_topic, queue, topic)
        except RuntimeError:
            pass


def _notify_all_offers_changed(topic: str = "offers") -> None:
    with _SSE_LOCK:
        all_subs = [sub for bucket in _SSE_SUBSCRIBERS.values() for sub in bucket]
    for loop, queue in all_subs:
        if loop.is_closed():
            continue
        try:
            loop.call_soon_threadsafe(_enqueue_sse_topic, queue, topic)
        except RuntimeError:
            pass


def _enqueue_sse_topic(queue: asyncio.Queue[str], topic: str) -> None:
    if queue.full():
        try:
            queue.get_nowait()
        except asyncio.QueueEmpty:
            pass
    try:
        queue.put_nowait(topic)
    except asyncio.QueueFull:
        pass


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    init_db()
    inventory_repo.refresh_freshness_statuses()
    yield


app = FastAPI(title="SparKüche", docs_url=None, redoc_url=None, openapi_url=None, lifespan=_lifespan)


@app.exception_handler(sqlite3.Error)
async def handle_sqlite_error(request: Request, exc: sqlite3.Error) -> JSONResponse:
    msg = str(exc).lower()
    if "locked" in msg or "busy" in msg:
        logger.warning("SQLite kurzzeitig belegt bei %s %s: %s", request.method, request.url.path, exc)
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={"detail": "Datenbank ist kurzzeitig ausgelastet. Bitte kurz erneut versuchen."},
            headers={"Retry-After": "2"},
        )
    logger.exception("SQLite-Fehler bei %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "Datenbankfehler beim Verarbeiten der Anfrage."},
    )


@app.exception_handler(MemoryError)
async def handle_memory_error(request: Request, _exc: MemoryError) -> JSONResponse:
    logger.error("MemoryError bei %s %s — erzwinge Speicherbereinigung", request.method, request.url.path)
    gc.collect()
    trim_process_heap()
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={"detail": "Arbeitsspeicher vorübergehend ausgelastet. Bitte gleich erneut versuchen."},
        headers={"Retry-After": "5"},
    )


@app.exception_handler(TimeoutError)
async def handle_timeout_error(request: Request, exc: TimeoutError) -> JSONResponse:
    logger.warning("Timeout bei %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=status.HTTP_504_GATEWAY_TIMEOUT,
        content={"detail": str(exc) or "Zeitüberschreitung bei der Verarbeitung."},
    )


@app.exception_handler(Exception)
async def handle_unexpected_error(request: Request, _exc: Exception) -> JSONResponse:
    logger.exception("Unerwarteter Serverfehler bei %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "Interner Serverfehler. Bitte kurz erneut versuchen."},
    )


@app.middleware("http")
async def security_and_csrf_middleware(request: Request, call_next):
    ok, reason = verify_csrf_headers(
        request.method,
        request.url.path,
        requested_with=request.headers.get("x-requested-with", ""),
        origin=request.headers.get("origin", ""),
        host=request.headers.get("host", ""),
        forwarded_host=request.headers.get("x-forwarded-host", ""),
    )
    if not ok:
        return JSONResponse(status_code=status.HTTP_403_FORBIDDEN, content={"detail": reason})

    if request.method.upper() not in ("GET", "HEAD", "OPTIONS") and request.url.path.startswith("/api/"):
        ip = _client_ip(request)
        allowed, retry_after = _WRITE_LIMITER.allow(ip)
        if not allowed:
            return JSONResponse(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                content={"detail": f"Zu viele Schreibanfragen. Bitte in {retry_after} Sekunden erneut versuchen."},
                headers={"Retry-After": str(retry_after)},
            )

    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    if request.headers.get("x-forwarded-proto", "").lower() == "https":
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    else:
        response.headers.setdefault("Content-Security-Policy", _CSP_HEADER)
    return response


def _cookie_is_secure(request: Request) -> bool:
    if (os.getenv("SPARKUECHE_INSECURE_HTTP") or "").strip() == "1":
        return request.headers.get("x-forwarded-proto", "").lower() == "https"
    return True


def _set_session_cookie(response: Response, request: Request, token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=auth_repo._session_ttl_days() * 86400,
        httponly=True,
        secure=_cookie_is_secure(request),
        samesite="lax",
        path="/",
    )


def _clear_session_cookie(response: Response, request: Request) -> None:
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=_cookie_is_secure(request),
        samesite="lax",
    )


def _client_ip(request: Request) -> str:
    peer = request.client.host if request.client else ""
    return resolve_client_ip(peer, request.headers.get("x-forwarded-for", ""))


def _enforce_auth_rate_limit(request: Request) -> None:
    ip = _client_ip(request)
    allowed, retry_after = _AUTH_LIMITER.allow(ip)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Zu viele Anmeldeversuche. Bitte in ca. {retry_after} Sekunden erneut versuchen.",
            headers={"Retry-After": str(retry_after)},
        )


def _enforce_llm_quota(user: dict[str, Any], action_kind: str, request: Request | None = None) -> None:
    uid = int(user["id"])
    allowed, retry_after = _LLM_USER_LIMITER.allow(f"llm-user:{uid}")
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Zu viele KI-Anfragen in kurzer Zeit. Bitte in ca. {retry_after} Sekunden erneut versuchen.",
            headers={"Retry-After": str(retry_after)},
        )
    try:
        governance_repo.check_and_consume_quota(uid, action_kind)
    except QuotaExceededError as exc:
        governance_repo.record_audit_event(
            "quota_exceeded",
            actor_user_id=uid,
            actor_label=str(user.get("username") or ""),
            client_ip=_client_ip(request) if request else "",
            detail=f"{action_kind}:{exc.used}/{exc.limit}",
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(exc),
            headers={"Retry-After": str(exc.retry_after)},
        ) from exc


def _raise_for_llm_or_overload(exc: Exception, default_detail: str) -> None:
    if isinstance(exc, LLMOverloadError):
        raise HTTPException(
            status_code=exc.status_code,
            detail=str(exc),
            headers={"Retry-After": str(exc.retry_after)},
        ) from exc
    if isinstance(exc, TimeoutError):
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=str(exc),
        ) from exc
    err_text = str(exc).strip()
    if default_detail and err_text and err_text != default_detail:
        detail = f"{default_detail} ({err_text})"[:280]
    else:
        detail = default_detail or err_text or "Lokaler KI-Dienst nicht verfügbar."
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=detail,
    ) from exc


def _public_user_dto(user: dict[str, Any]) -> dict[str, Any]:
    uid = int(user["id"])
    is_self = bool(user.get("is_self", True))
    dto: dict[str, Any] = {
        "id": uid,
        "username": str(user["username"]) if is_self else "",
        "displayName": str(user.get("display_name") or "") if is_self else "",
        "displayLabel": str(user.get("display_label") or (user.get("display_name") or user["username"] if is_self else f"Konto #{uid}")),
        "avatarColor": str(user.get("avatar_color") or "rose") if is_self else "slate",
        "email": str(user.get("email") or "") if is_self else "",
        "emailHint": str(user.get("email_hint") or ""),
        "isSelf": is_self,
        "role": str(user["role"]),
        "isActive": bool(user.get("is_active", True)),
        "mustChangePassword": bool(user.get("must_change_password", False)),
        "profileCompleted": bool(user.get("profile_completed", True)),
        "inviteExpiresAt": str(user.get("invite_expires_at") or ""),
        "invitedBy": str(user.get("invited_by") or ""),
        "lastLoginAt": str(user.get("last_login_at") or ""),
        "totpEnabled": auth_repo.is_totp_enabled(uid) if is_self else False,
        "createdAt": str(user.get("created_at") or ""),
    }
    if "active_session_count" in user:
        dto["activeSessionCount"] = int(user["active_session_count"])
    if "is_locked" in user:
        dto["isLocked"] = bool(user["is_locked"])
        dto["lockedUntil"] = str(user.get("locked_until") or "")
        dto["failedAttempts"] = int(user.get("failed_attempts") or 0)
    return dto


def _request_origin_url(request: Request) -> str:
    origin = (request.headers.get("origin") or "").strip()
    if origin.startswith(("http://", "https://")):
        return resolve_public_app_url(origin)
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "https").split(",")[0].strip()
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",")[0].strip()
    if proto in ("http", "https") and host:
        return resolve_public_app_url(f"{proto}://{host}")
    return resolve_public_app_url("")


def require_session_user(request: Request) -> dict[str, Any]:
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    user = auth_repo.get_user_by_session_token(token)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Bitte melde dich an.")
    return user


def require_user(user: dict[str, Any] = Depends(require_session_user)) -> dict[str, Any]:
    if user.get("must_change_password"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Bitte ändere zuerst dein einmaliges Startpasswort.",
        )
    return user


def require_admin(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    if user.get("role") != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Nur für Administrator-Konten erlaubt.")
    return user


def _parse_id_or_400(raw_id: str) -> int:
    try:
        return parse_positive_int_id(raw_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


async def _read_validated_images(files: list[UploadFile]) -> list[tuple[str, bytes]]:
    if not files:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Bitte mindestens ein Bild auswählen.")
    if len(files) > MAX_UPLOAD_FILES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Maximal {MAX_UPLOAD_FILES} Bilder pro Upload erlaubt.",
        )
    loaded: list[tuple[str, bytes]] = []
    for upload in files:
        try:
            chunks: list[bytes] = []
            total = 0
            while True:
                chunk = await upload.read(65536)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail="Ein Bild überschreitet das Limit von 15 MB.",
                    )
                chunks.append(chunk)
            raw = b"".join(chunks)
            safe_name = Path(upload.filename or "upload.jpg").name
            if not is_allowed_image_bytes(raw, safe_name):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Nicht unterstütztes Bildformat ({safe_name}). Erlaubt sind JPG, PNG, WEBP, GIF und HEIC.",
                )
            loaded.append((safe_name, raw))
        finally:
            try:
                await upload.close()
            except Exception:
                pass
    return loaded


def _make_llm_client(user: dict[str, Any]) -> LocalKitchenClient:
    llm_cfg = config.get_server_llm_profile()
    return LocalKitchenClient(
        recipe_model=str(llm_cfg["recipeModel"]),
        vision_model=str(llm_cfg["visionModel"]),
        dual_enabled=bool(llm_cfg["dualLlmEnabled"]),
        ram_model=str(llm_cfg["ramModel"]),
        ram_min_free_mb=int(llm_cfg["ramMinFreeMb"]),
        user_label=str(user["username"]),
        num_thread=0,
        cooldown_s=1.5,
        batch_same_model=True,
    )


def _list_recent_expenses(uid: int) -> list[dict[str, Any]]:
    today = date.today()
    months: list[str] = []
    y, m = today.year, today.month
    for _ in range(6):
        months.append(f"{y:04d}-{m:02d}")
        m -= 1
        if m == 0:
            m = 12
            y -= 1
    rows: list[dict[str, Any]] = []
    for ym in months:
        rows.extend(budget_repo.list_expenses_for_month(ym, user_id=uid))
    return [serialize_expense_row(r) for r in rows]


def _build_app_state(uid: int) -> dict[str, Any]:
    inventory_repo.repair_corrupted_inventory_items(user_id=uid)
    photo_meta = load_photo_meta(icon_dir=user_image_dir(uid))
    raw_inv = inventory_repo.list_inventory(user_id=uid)
    inventory = []
    for row in raw_inv:
        raw_img = str(row.get("image_url") or "").strip()
        confined = bool(raw_img and is_confined_data_image_path(raw_img, user_id=uid))
        meta_entry = photo_meta.get(str(row.get("name") or "").strip().lower()) or {}
        verified = bool(meta_entry.get("verified")) or (not detect_known_brands(str(row.get("name") or "")) and confined)
        inventory.append(
            serialize_inventory_row(
                row,
                icon_key=resolve_ingredient_icon_key(str(row.get("name") or "")),
                confined_image=confined,
                photo_verified=verified,
            )
        )

    prefs = preferences_repo.load_user_preferences(user_id=uid)
    inv_view = inventory_view_to_ui(preferences_repo.get_pref("inventory_view", "photos", user_id=uid))

    raw_limits = budget_repo.get_budget_limits(user_id=uid)
    budget_limits = {
        "Kochen & Grundnahrungsmittel": 220.0,
        "Snacks, Süßes & Getränke": 40.0,
        "Auswärts / Bäcker / Sonstiges": 40.0,
        "Haushalt, Drogerie & Non-Food": 50.0,
    }
    for db_cat, val in raw_limits.items():
        budget_limits[budget_category_to_ui(db_cat)] = round(float(val), 2)

    postal_code = preferences_repo.get_pref("postal_code", config.DEFAULT_POSTAL_CODE, user_id=uid)
    city = preferences_repo.get_pref("city", config.DEFAULT_CITY, user_id=uid)
    nearby_areas = preferences_repo.get_pref("nearby_areas", config.DEFAULT_NEARBY_AREAS, user_id=uid)
    try:
        radius_km = max(1, min(25, int(preferences_repo.get_pref("radius_km", str(config.DEFAULT_RADIUS_KM), user_id=uid) or config.DEFAULT_RADIUS_KM)))
    except ValueError:
        radius_km = config.DEFAULT_RADIUS_KM
    raw_aldi = preferences_repo.get_pref("aldi_region", "", user_id=uid).strip()
    aldi_region = raw_aldi if raw_aldi in ("Aldi Süd", "Aldi Nord") else detect_aldi_region(postal_code)
    rewe_market_id = sanitize_rewe_market_id(preferences_repo.get_pref("rewe_market_id", config.DEFAULT_REWE_MARKET_ID, user_id=uid))
    raw_stores = preferences_repo.get_pref("selected_stores", "", user_id=uid)
    selected_stores: list[str] = []
    if raw_stores:
        try:
            parsed_stores = json.loads(raw_stores)
            if isinstance(parsed_stores, list):
                selected_stores = [str(s).strip()[:48] for s in parsed_stores if str(s).strip()]
        except ValueError:
            selected_stores = []
    if not selected_stores:
        selected_stores = [
            aldi_region if s in ("Aldi", "Aldi Süd", "Aldi Nord") else s
            for s in config.get_configured_stores()
        ]
    include_non_food = preferences_repo.get_pref("include_non_food_in_offers", "1", user_id=uid) != "0"

    wk = offers_repo.current_week_key()
    offer_rows = offers_repo.list_offers(week_key=wk)
    if not offer_rows:
        latest_wk = offers_repo.latest_offer_week_key()
        offer_rows = offers_repo.list_offers(week_key=latest_wk) if latest_wk != wk else []
    offers = []
    for row in offer_rows:
        raw_img = str(row.get("image_url") or "").strip()
        confined = bool(raw_img and is_confined_data_image_path(raw_img, user_id=uid))
        offers.append(
            serialize_offer_row(
                row,
                icon_key=resolve_ingredient_icon_key(str(row.get("product") or "")),
                confined_image=confined,
            )
        )

    shopping_list = []
    for row in offers_repo.list_shopping_list(user_id=uid):
        raw_img = str(row.get("image_url") or "").strip()
        confined = bool(raw_img and is_confined_data_image_path(raw_img, user_id=uid))
        shopping_list.append(
            serialize_shopping_row(
                row,
                icon_key=resolve_ingredient_icon_key(str(row.get("item") or "")),
                confined_image=confined,
            )
        )

    planned = [serialize_planned_recipe_row(r) for r in budget_repo.list_planned_recipes(user_id=uid)]
    cooked = [serialize_cooked_recipe_row(r) for r in budget_repo.list_cooked_recipes(user_id=uid)]

    preferences_payload: dict[str, Any] = {
        "diet": prefs.diet,
        "cuisines": list(prefs.cuisines),
        "dislikes": prefs.dislikes,
        "servings": prefs.servings,
        "maxPrepMinutes": prefs.max_prep_minutes,
        "locationHint": prefs.location_hint or format_location_hint(postal_code, city, nearby_areas, aldi_region),
        "postalCode": postal_code,
        "city": city,
        "nearbyAreas": nearby_areas,
        "radiusKm": radius_km,
        "aldiRegion": aldi_region,
        "reweMarketId": rewe_market_id,
        "selectedStores": selected_stores,
        "includeSnacksInOffers": prefs.include_snacks_in_offers,
        "includeNonFoodInOffers": include_non_food,
    }
    for pref_key, ui_key, limit in (
        ("cooking_styles", "cookingStyles", 40),
        ("dietary_tags", "dietaryTags", 40),
        ("preferred_foods", "preferredFoods", 60),
        ("custom_tags", "customTags", 40),
    ):
        raw_val = preferences_repo.get_pref(pref_key, "", user_id=uid)
        if raw_val:
            try:
                preferences_payload[ui_key] = sanitize_string_list(json.loads(raw_val), max_items=limit, max_len=48)
            except ValueError:
                pass
    spice_val = preferences_repo.get_pref("spice_level", "", user_id=uid).strip()
    if spice_val in SPICE_LEVELS:
        preferences_payload["spiceLevel"] = spice_val
    skill_val = preferences_repo.get_pref("skill_level", "", user_id=uid).strip()
    if skill_val in SKILL_LEVELS:
        preferences_payload["skillLevel"] = skill_val
    for pref_key, ui_key, lo, hi in (
        ("weekend_max_prep_minutes", "weekendMaxPrepMinutes", 10, 360),
        ("default_open_shelf_life_days", "defaultOpenShelfLifeDays", 1, 365),
        ("expiry_warning_days", "expiryWarningDays", 1, 60),
    ):
        raw_int = preferences_repo.get_pref(pref_key, "", user_id=uid).strip()
        if raw_int:
            try:
                preferences_payload[ui_key] = max(lo, min(hi, int(raw_int)))
            except ValueError:
                pass
    for pref_key, ui_key in (
        ("plan_leftovers", "planLeftovers"),
        ("assume_basic_pantry", "assumeBasicPantry"),
    ):
        raw_bool = preferences_repo.get_pref(pref_key, "", user_id=uid).strip()
        if raw_bool in ("0", "1"):
            preferences_payload[ui_key] = raw_bool == "1"
    raw_display = preferences_repo.get_pref("display_preferences", "", user_id=uid)
    if raw_display:
        try:
            clean_display = sanitize_display_preferences(json.loads(raw_display))
            if clean_display:
                preferences_payload["display"] = clean_display
        except ValueError:
            pass

    photo_mode = preferences_repo.get_pref("photo_mode", "real_only", user_id=uid).strip()
    if photo_mode not in ("real_only", "all", "icons_only"):
        photo_mode = "real_only"
    preferences_payload["photoMode"] = photo_mode
    mobile_start_tab = preferences_repo.get_pref("mobile_start_tab", "shopping", user_id=uid).strip()
    if mobile_start_tab not in ("shopping", "inventory", "cook", "camera"):
        mobile_start_tab = "shopping"
    preferences_payload["mobileStartTab"] = mobile_start_tab
    default_shop_store = preferences_repo.get_pref("default_shopping_store", "", user_id=uid).strip()
    if default_shop_store:
        preferences_payload["defaultShoppingStore"] = default_shop_store
    preferences_payload["adaptivePromptsEnabled"] = (
        preferences_repo.get_pref("adaptive_prompts_enabled", "1", user_id=uid).strip() != "0"
    )

    for pref_key, ui_key, default_val, lo, hi in (
        ("monthly_savings_goal_eur", "monthlySavingsGoalEur", 65.0, 0.0, 5000.0),
        ("eating_out_baseline_eur", "eatingOutBaselineEur", 12.5, 1.0, 200.0),
    ):
        raw_float = preferences_repo.get_pref(pref_key, "", user_id=uid).strip()
        if raw_float:
            try:
                preferences_payload[ui_key] = round(max(lo, min(hi, float(raw_float))), 2)
            except ValueError:
                preferences_payload[ui_key] = default_val
        else:
            preferences_payload[ui_key] = default_val

    for pref_key, ui_key in (
        ("custom_inventory_categories", "customInventoryCategories"),
        ("custom_budget_categories", "customBudgetCategories"),
    ):
        raw_cats = preferences_repo.get_pref(pref_key, "", user_id=uid)
        if raw_cats:
            try:
                preferences_payload[ui_key] = sanitize_string_list(json.loads(raw_cats), max_items=30, max_len=48)
            except ValueError:
                pass

    raw_privacy = preferences_repo.get_pref("privacy_json", "", user_id=uid)
    if raw_privacy:
        try:
            parsed_priv = json.loads(raw_privacy)
            if isinstance(parsed_priv, dict):
                raw_scope = str(parsed_priv.get("defaultScope") or "household")
                preferences_payload["privacy"] = {
                    "localOnlyStrict": bool(parsed_priv.get("localOnlyStrict", True)),
                    "excludeExternalImageEnrichment": bool(parsed_priv.get("excludeExternalImageEnrichment", False)),
                    "maskAmountsInOverview": bool(parsed_priv.get("maskAmountsInOverview", False)),
                    "maskAmountsOnHome": bool(parsed_priv.get("maskAmountsOnHome", parsed_priv.get("maskAmountsInOverview", False))),
                    "hideNotesInBudget": bool(parsed_priv.get("hideNotesInBudget", False)),
                    "hideSensitiveNotes": bool(parsed_priv.get("hideSensitiveNotes", parsed_priv.get("hideNotesInBudget", False))),
                    "defaultScope": "private" if raw_scope == "private" else "household",
                    "autoPurgeReceiptsDays": max(0, min(365, int(parsed_priv.get("autoPurgeReceiptsDays") or 0))),
                    "lowDeviceStorage": bool(parsed_priv.get("lowDeviceStorage", True)),
                }
        except (ValueError, TypeError):
            pass

    raw_theme = preferences_repo.get_pref("ui_theme", "", user_id=uid).strip()
    if raw_theme in ("bordeaux", "midnight", "forest", "light"):
        preferences_payload["theme"] = raw_theme
    raw_onboarding = preferences_repo.get_pref("onboarding_completed", "", user_id=uid).strip()
    if raw_onboarding in ("0", "1"):
        preferences_payload["onboardingCompleted"] = raw_onboarding == "1"

    for pref_key, ui_key in (
        ("favorite_dairy_milk", "favoriteDairyMilk"),
        ("favorite_cheeses", "favoriteCheeses"),
    ):
        raw_favs = preferences_repo.get_pref(pref_key, "", user_id=uid)
        if raw_favs:
            try:
                preferences_payload[ui_key] = sanitize_string_list(json.loads(raw_favs), max_items=30, max_len=60)
            except ValueError:
                pass

    raw_occasions = preferences_repo.get_pref("occasion_rules_json", "", user_id=uid)
    if raw_occasions:
        try:
            parsed_occ = json.loads(raw_occasions)
            if isinstance(parsed_occ, list):
                preferences_payload["occasionRules"] = [r for r in parsed_occ if isinstance(r, dict)][:40]
        except ValueError:
            pass

    raw_dish = preferences_repo.get_pref("dishwashing_tolerance", "", user_id=uid).strip()
    if raw_dish in ("low_effort", "balanced", "any"):
        preferences_payload["dishwashingTolerance"] = raw_dish
    raw_nutr = preferences_repo.get_pref("nutrition_focus", "", user_id=uid).strip()
    if raw_nutr in ("balanced", "high_protein", "veggie_rich", "low_carb", "budget_comfort"):
        preferences_payload["nutritionFocus"] = raw_nutr
    raw_morn = preferences_repo.get_pref("morning_habit", "", user_id=uid).strip()
    if raw_morn in ("quick_sweet", "savory_protein", "porridge_oats", "savory_eggs", "coffee_only", "flexible"):
        preferences_payload["morningHabit"] = raw_morn
    raw_conv = preferences_repo.get_pref("convenience_mode", "", user_id=uid).strip()
    if raw_conv in ("busy_only", "always", "off"):
        preferences_payload["convenienceMode"] = raw_conv
    raw_strict_bud = preferences_repo.get_pref("strict_budget_enforcement", "", user_id=uid).strip()
    if raw_strict_bud in ("0", "1"):
        preferences_payload["strictBudgetEnforcement"] = raw_strict_bud == "1"
    raw_rep_lim = preferences_repo.get_pref("weekly_repeat_limit", "", user_id=uid).strip()
    if raw_rep_lim:
        try:
            preferences_payload["weeklyRepeatLimit"] = max(1, min(5, int(raw_rep_lim)))
        except ValueError:
            pass

    raw_offer_excl = preferences_repo.get_pref("offer_exclusions_json", "", user_id=uid)
    if raw_offer_excl:
        try:
            parsed_oe = json.loads(raw_offer_excl)
            if isinstance(parsed_oe, dict):
                preferences_payload["offerExclusions"] = {
                    "excludedGroups": sanitize_string_list(parsed_oe.get("excludedGroups") or [], max_items=25, max_len=40),
                    "excludedKeywords": sanitize_string_list(parsed_oe.get("excludedKeywords") or [], max_items=80, max_len=48),
                }
        except ValueError:
            pass

    raw_expiry_notif = preferences_repo.get_pref("expiry_notifications_json", "", user_id=uid)
    if raw_expiry_notif:
        try:
            parsed_notif = json.loads(raw_expiry_notif)
            if isinstance(parsed_notif, dict):
                preferences_payload["expiryNotifications"] = {
                    "enabled": bool(parsed_notif.get("enabled", False)),
                    "notifyCritical": bool(parsed_notif.get("notifyCritical", True)),
                    "notifySoon": bool(parsed_notif.get("notifySoon", True)),
                    "notifyThaw": bool(parsed_notif.get("notifyThaw", True)),
                }
        except ValueError:
            pass

    for pref_key, ui_key, lo, hi in (
        ("offers_stale_after_days", "offersStaleAfterDays", 1, 30),
        ("default_plan_days", "defaultPlanDays", 1, 14),
    ):
        raw_int_pref = preferences_repo.get_pref(pref_key, "", user_id=uid).strip()
        if raw_int_pref:
            try:
                preferences_payload[ui_key] = max(lo, min(hi, int(raw_int_pref)))
            except ValueError:
                pass

    raw_meal_slots = preferences_repo.get_pref("meal_slots_json", "", user_id=uid)
    if raw_meal_slots:
        try:
            parsed_slots = json.loads(raw_meal_slots)
            if isinstance(parsed_slots, list):
                preferences_payload["mealSlots"] = [s for s in parsed_slots if isinstance(s, dict)][:12]
        except ValueError:
            pass

    raw_work_schedule = preferences_repo.get_pref("work_schedule_json", "", user_id=uid)
    if raw_work_schedule:
        try:
            parsed_ws = json.loads(raw_work_schedule)
            if isinstance(parsed_ws, dict):
                preferences_payload["workSchedule"] = parsed_ws
        except ValueError:
            pass

    raw_shopping_sched = preferences_repo.get_pref("shopping_schedule_json", "", user_id=uid)
    if raw_shopping_sched:
        try:
            clean_ss = sanitize_shopping_schedule(json.loads(raw_shopping_sched))
            if clean_ss is not None:
                preferences_payload["shoppingSchedule"] = clean_ss
        except ValueError:
            pass

    raw_fav_dishes = preferences_repo.get_pref("favorite_dishes_json", "", user_id=uid)
    if raw_fav_dishes:
        try:
            parsed_favs = json.loads(raw_fav_dishes)
            if isinstance(parsed_favs, list):
                preferences_payload["favoriteDishes"] = sanitize_favorite_dishes(parsed_favs)
        except ValueError:
            pass

    raw_store_places = preferences_repo.get_pref("store_places_json", "", user_id=uid)
    if raw_store_places:
        try:
            parsed_sp = json.loads(raw_store_places)
            if isinstance(parsed_sp, dict):
                preferences_payload["storePlaces"] = parsed_sp
        except ValueError:
            pass

    savings_log: list[dict[str, Any]] = []
    raw_savings_log = preferences_repo.get_pref("savings_log_json", "", user_id=uid)
    if raw_savings_log:
        try:
            parsed_savings = json.loads(raw_savings_log)
            if isinstance(parsed_savings, list):
                savings_log = [_normalize_savings_entry(e) for e in parsed_savings[:500] if isinstance(e, dict)]
        except ValueError:
            pass

    staple_rules: list[dict[str, Any]] = []
    raw_staples = preferences_repo.get_pref("staple_rules_json", "", user_id=uid)
    if raw_staples:
        try:
            parsed_staples = json.loads(raw_staples)
            if isinstance(parsed_staples, list):
                staple_rules = [_normalize_staple_rule(s) for s in parsed_staples[:120] if isinstance(s, dict)]
        except ValueError:
            pass

    meal_plan_chat: list[dict[str, Any]] = []
    raw_chat = preferences_repo.get_pref("meal_plan_chat_json", "", user_id=uid)
    if raw_chat:
        try:
            parsed_chat = json.loads(raw_chat)
            if isinstance(parsed_chat, list):
                meal_plan_chat = [_normalize_chat_message(m) for m in parsed_chat[-40:] if isinstance(m, dict)]
        except ValueError:
            pass

    planning_profiles = load_planning_profiles(uid)
    preferences_payload.update(planning_profiles)

    payload: dict[str, Any] = {
        "inventory": inventory,
        "inventoryView": inv_view,
        "inbox": [serialize_inbox_row(r) for r in inbox_repo.list_inbox(user_id=uid)],
        "offers": offers,
        "customStores": stores_repo.list_custom_stores(),
        "lastOfferFetchReport": stores_repo.load_last_offer_fetch_report(user_id=uid),
        "plannedRecipes": planned,
        "cookedRecipes": cooked,
        "customRecipes": [serialize_custom_recipe_row(r) for r in budget_repo.list_custom_recipes(user_id=uid)],
        "activeCookRecipeId": planned[0]["id"] if planned else None,
        "checkedCookSteps": {},
        "mealPlan": serialize_meal_plan_row(offers_repo.get_latest_meal_plan(user_id=uid), week_key=wk),
        "mealPlanChat": meal_plan_chat,
        "shoppingList": shopping_list,
        "calendarDays": calendar_repo.list_calendar_days(user_id=uid),
        "cookedComponents": calendar_repo.list_cooked_components(user_id=uid),
        "appliances": calendar_repo.list_appliances(user_id=uid),
        "budgetLimits": budget_limits,
        "expenses": _list_recent_expenses(uid),
        "receipts": [serialize_receipt_row(r) for r in budget_repo.list_receipts_for_month(None, user_id=uid, limit=60)],
        "excludedRules": [serialize_excluded_row(r) for r in budget_repo.list_excluded_items(user_id=uid)],
        "preferenceSuggestions": taste_repo.list_pending_suggestions(user_id=uid),
        "equipment": preferences_repo.get_equipment_map(user_id=uid),
        "preferences": preferences_payload,
        "savingsLog": savings_log,
        "stapleRules": staple_rules,
        "replanNotice": None,
    }
    return payload


_VALID_SAVINGS_KINDS = ("offer_discount", "basket_swap", "rescued_food", "home_cooked", "manual_goal")


def _normalize_savings_entry(e: dict[str, Any]) -> dict[str, Any]:
    raw_kind = str(e.get("kind") or "").strip()
    if raw_kind not in _VALID_SAVINGS_KINDS:
        legacy_source = str(e.get("source") or "").strip().lower()
        if "korb" in legacy_source or "basket" in legacy_source:
            raw_kind = "basket_swap"
        elif "rett" in legacy_source or "rescu" in legacy_source:
            raw_kind = "rescued_food"
        elif "kocht" in legacy_source or "cook" in legacy_source:
            raw_kind = "home_cooked"
        elif "angebot" in legacy_source or "rabatt" in legacy_source or "offer" in legacy_source:
            raw_kind = "offer_discount"
        else:
            raw_kind = "manual_goal"
    out: dict[str, Any] = {
        "id": str(e.get("id") or "")[:64],
        "dateIso": str(e.get("dateIso") or "")[:10],
        "kind": raw_kind,
        "label": str(e.get("label") or "")[:140],
        "amountEur": round(max(0.0, min(5000.0, float(e.get("amountEur") or 0.0))), 2),
        "scope": "private" if e.get("scope") == "private" else "household",
    }
    if e.get("store"):
        out["store"] = str(e.get("store"))[:64]
    if e.get("note"):
        out["note"] = str(e.get("note"))[:200]
    return out


def _normalize_staple_rule(s: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": str(s.get("id") or "")[:64],
        "name": str(s.get("name") or "")[:100],
        "minQuantity": max(1, min(99, int(s.get("minQuantity") or 1))),
        "defaultAmount": str(s.get("defaultAmount") or "1 Stk.")[:32],
        "category": str(s.get("category") or "Trocken & Konserven")[:48],
        "enabled": bool(s.get("enabled", True)),
    }
    if s.get("preferredStore"):
        out["preferredStore"] = str(s.get("preferredStore"))[:64]
    if s.get("group"):
        out["group"] = str(s.get("group"))[:40]
    if "liked" in s and s.get("liked") is not None:
        out["liked"] = bool(s.get("liked"))
    if s.get("preferredVariant"):
        out["preferredVariant"] = str(s.get("preferredVariant"))[:80]
    if s.get("buyStrategy"):
        out["buyStrategy"] = str(s.get("buyStrategy"))[:40]
    if s.get("note"):
        out["note"] = str(s.get("note"))[:160]
    return out


def _normalize_chat_message(m: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": str(m.get("id") or "")[:64],
        "role": "user" if m.get("role") == "user" else "assistant",
        "text": str(m.get("text") or "")[:4000],
        "createdAt": str(m.get("createdAt") or "")[:40],
    }
    if isinstance(m.get("followUpChips"), list):
        out["followUpChips"] = sanitize_string_list(m.get("followUpChips"), max_items=8, max_len=80)
    if isinstance(m.get("proposedDays"), list):
        out["proposedDays"] = [d for d in m["proposedDays"][:14] if isinstance(d, dict)]
    if m.get("proposedSummary"):
        out["proposedSummary"] = str(m.get("proposedSummary"))[:400]
    if isinstance(m.get("shoppingSuggestions"), list):
        out["shoppingSuggestions"] = [
            {
                "item": str(it.get("item") or "")[:80],
                "store": str(it.get("store") or "")[:48],
                "note": str(it.get("note") or "")[:120],
            }
            for it in m["shoppingSuggestions"][:20]
            if isinstance(it, dict) and it.get("item")
        ]
    if m.get("appliedAt"):
        out["appliedAt"] = str(m.get("appliedAt"))[:40]
    return out


# ---------------------------------------------------------------------------
# Request Schemas
# ---------------------------------------------------------------------------


class SetupBody(BaseModel):
    username: str
    password: str
    displayName: str = ""


class LoginBody(BaseModel):
    username: str
    password: str


class ChangePasswordBody(BaseModel):
    currentPassword: str = ""
    newPassword: str
    newUsername: str | None = None
    displayName: str | None = None
    avatarColor: str | None = None


class OwnProfilePatchBody(BaseModel):
    username: str | None = None
    displayName: str | None = None
    avatarColor: str | None = None


class CreateUserBody(BaseModel):
    username: str
    password: str
    displayName: str = ""
    role: str = "member"


class ToggleActiveBody(BaseModel):
    isActive: bool


class UpdateUserRoleBody(BaseModel):
    role: Literal["admin", "member"]


class ResetPasswordBody(BaseModel):
    newPassword: str


class ResetTempPasswordBody(BaseModel):
    expiresHours: int | None = None
    recipientEmail: str = ""
    personalNote: str = ""
    sendEmail: bool = True


class EmailInviteCreateBody(BaseModel):
    email: str
    role: Literal["admin", "member"] = "member"
    expiresHours: int | None = None
    personalNote: str = ""
    sendEmail: bool = True


class InviteSettingsPatchBody(BaseModel):
    invitesEnabled: bool | None = None
    defaultRole: Literal["admin", "member"] | None = None
    defaultExpiryHours: int | None = None
    maxPendingInvites: int | None = None
    defaultPersonalNote: str | None = None


class InvitationCreateBody(BaseModel):
    invitedLabel: str = ""
    role: str = "member"
    expiresHours: int = 72
    maxUses: int = 1


class AcceptInviteBody(BaseModel):
    inviteToken: str
    username: str
    password: str
    displayName: str = ""


class VerifyTotpLoginBody(BaseModel):
    mfaToken: str
    code: str


class TotpCodeBody(BaseModel):
    code: str


class TotpDisableBody(BaseModel):
    password: str
    code: str


class RedeemResetBody(BaseModel):
    resetToken: str
    newPassword: str


class DeleteAccountBody(BaseModel):
    password: str


class InventoryCreateBody(BaseModel):
    name: str
    quantity: float = 1.0
    amount: str = ""
    category: str = "Trocken & Konserven"
    status: str | None = None
    shelfLifeDays: int = 14
    expiresAt: str = ""
    stock: dict[str, Any] | None = None
    storageLocation: str = ""
    store: str = ""
    priceEur: float | None = None
    tags: list[str] | None = None
    notes: str = ""
    barcode: str = ""


class InventoryPatchBody(BaseModel):
    name: str | None = None
    quantity: float | None = None
    amount: str | None = None
    category: str | None = None
    status: str | None = None
    shelfLifeDays: int | None = None
    expiresAt: str | None = None
    stock: dict[str, Any] | None = None
    storageLocation: str | None = None
    store: str | None = None
    priceEur: float | None = None
    tags: list[str] | None = None
    notes: str | None = None
    barcode: str | None = None


class PhotoPickBody(BaseModel):
    imageUrl: str


class CatalogUpsertBody(BaseModel):
    ean: str = ""
    name: str
    brand: str = ""
    quantityLabel: str = ""
    category: str = "Trocken & Konserven"
    packaging: str = ""
    store: str = ""
    defaultShelfLifeDays: int = 14
    imageUrl: str = ""
    imageSource: str = "manual"
    verified: bool = True


class InboxCommitBody(BaseModel):
    items: list[dict[str, Any]] | None = None
    offers: list[dict[str, Any]] | None = None
    sourceLabel: str | None = None
    receiptDate: str | None = None
    receipt_date: str | None = None
    cookingTotalEur: float | None = None
    snacksTotalEur: float | None = None
    otherFoodTotalEur: float | None = None
    excludedNote: str | None = None


class ReceiptTextScanBody(BaseModel):
    text: str
    store: str = ""


class StagedScanSubmitBody(BaseModel):
    scanType: Literal["receipt", "product"] = "receipt"
    sourceLabel: str = ""
    items: list[dict[str, Any]] = Field(default_factory=list)
    cookingTotalEur: float = 0.0
    snacksTotalEur: float = 0.0
    otherFoodTotalEur: float = 0.0
    excludedNote: str = ""
    engine: str = "edge_ocr"


class RescueBody(BaseModel):
    wish: str = ""


class FollowupBody(BaseModel):
    recipeContext: str
    question: str


class PlanRecipeBody(BaseModel):
    cookDate: str = ""
    priority: str = "normal"
    recipe: dict[str, Any]


class CookedRecipeBody(BaseModel):
    servingsScale: float = 1.0
    leftoverPortions: int = 0
    leftoverStorage: str = "fridge"


class CustomRecipeBody(BaseModel):
    recipe: dict[str, Any]


class ImportRecipeUrlBody(BaseModel):
    url: str
    useLlmFallback: bool = True


class OfferFetchBody(BaseModel):
    stores: list[str] | None = None
    includeSnacks: bool | None = None
    includeNonFood: bool | None = None
    fetchAllCatalog: bool = False
    appendReport: bool = False
    notifyOnComplete: bool = True


class CustomStoreCreateBody(BaseModel):
    name: str
    flyerUrl: str = ""
    searchQuery: str = ""
    enabled: bool = True


class TasteSignalBody(BaseModel):
    signalType: str
    targetLabel: str
    numericValue: float | None = None
    cuisine: str = ""
    prepMinutes: int | None = None


class SuggestionRespondBody(BaseModel):
    action: str


class ImageEnrichBody(BaseModel):
    scope: str = "all"
    limit: int = 24


class OfferCreateBody(BaseModel):
    store: str
    product: str
    price: float
    originalPrice: float | None = None
    unit: str = ""
    basePrice: str = ""
    validFrom: str = ""
    validUntil: str = ""
    saleLabel: str = ""
    note: str = ""
    tags: list[str] | None = None
    offerCategory: str = "Kochen"
    weekKey: str = ""


class MealPlanGenerateBody(BaseModel):
    dayToReplace: str = ""
    avoidTitles: list[str] = Field(default_factory=list)
    autoAddShopping: bool = False


class MealPlanSaveBody(BaseModel):
    weekKey: str = ""
    weekSummary: str = ""
    detourRecommendation: str = ""
    estimatedTotalEur: float = 0.0
    days: list[dict[str, Any]] = Field(default_factory=list)
    plannedShoppingList: list[dict[str, Any]] | None = None
    shoppingTrips: list[dict[str, Any]] | None = None
    shoppingSchedule: dict[str, Any] | None = None
    planDaysCount: int | None = None
    planBudgetEur: float | None = None
    slotConfigs: list[dict[str, Any]] | None = None
    usedOfferCount: int | None = None
    strictCheapOffersOnly: bool | None = None
    lifePreset: str | None = None
    focusBatchMode: bool | None = None
    tightBudgetMode: bool | None = None
    pantrySnapshotSignature: str | None = None
    appliedOccasionRules: list[str] | None = None
    scenario: str | None = None
    budgetCapEur: float | None = None
    constraintReport: dict[str, Any] | None = None
    recipeOverrides: dict[str, Any] | None = None
    stapleAdvisories: list[dict[str, Any]] | None = None
    generatedAt: str | None = None
    reviewStatus: str | None = None
    confirmedAt: str | None = None
    skippedBuyKeys: list[str] | None = None
    mustIncludePantryIds: list[str] | None = None
    unschedulablePantryIds: list[str] | None = None
    planningStrategy: str | None = None
    offerOverrides: dict[str, Any] | None = None
    defaultServings: int | None = None
    appliedStores: list[str] | None = None
    diversityFocus: str | None = None
    reservedRecipesSnapshot: list[dict[str, Any]] | None = None
    reservedWarnings: list[str] | None = None
    unassignedReservedIds: list[str] | None = None
    offersMatchedWindowCount: int | None = None


class ShoppingCreateBody(BaseModel):
    item: str
    store: str = "Beliebig"
    category: str = "Trocken & Konserven"
    offerStore: str = ""
    offerProduct: str = ""
    offerPrice: float = 0.0
    priority: str = ""
    note: str = ""
    plannedBuyDate: str = ""
    plannedBuyLabel: str = ""


class ShoppingPatchBody(BaseModel):
    checked: bool | None = None
    store: str | None = None
    offerStore: str | None = None
    offerProduct: str | None = None
    offerPrice: float | None = None


class ShoppingApplyActionsBody(BaseModel):
    actions: dict[str, dict[str, Any]] = Field(default_factory=dict)


class BudgetLimitBody(BaseModel):
    category: str
    monthlyLimit: float


class ExpenseCreateBody(BaseModel):
    source: str = "Manuell"
    amountEur: float
    budgetCategory: str
    note: str = ""
    spentAt: str | None = None


class PreferencesPatchBody(BaseModel):
    diet: str | None = None
    cuisines: list[str] | None = None
    cookingStyles: list[str] | None = None
    dietaryTags: list[str] | None = None
    preferredFoods: list[str] | None = None
    spiceLevel: str | None = None
    skillLevel: str | None = None
    dislikes: str | None = None
    servings: int | None = None
    maxPrepMinutes: int | None = None
    weekendMaxPrepMinutes: int | None = None
    planLeftovers: bool | None = None
    defaultOpenShelfLifeDays: int | None = None
    expiryWarningDays: int | None = None
    assumeBasicPantry: bool | None = None
    customTags: list[str] | None = None
    locationHint: str | None = None
    postalCode: str | None = None
    city: str | None = None
    nearbyAreas: str | None = None
    radiusKm: int | None = None
    aldiRegion: str | None = None
    reweMarketId: str | None = None
    selectedStores: list[str] | None = None
    includeSnacksInOffers: bool | None = None
    includeNonFoodInOffers: bool | None = None
    recipeModel: str | None = None
    visionModel: str | None = None
    cookingRhythm: str | None = None
    containers: list[dict[str, Any]] | None = None
    storageProfile: dict[str, Any] | None = None
    stockUpStrategy: dict[str, Any] | None = None
    llmPowerProfile: dict[str, Any] | None = None
    photoMode: str | None = None
    mobileStartTab: str | None = None
    defaultShoppingStore: str | None = None
    adaptivePromptsEnabled: bool | None = None
    inventoryView: str | None = None
    display: dict[str, Any] | None = None
    privacy: dict[str, Any] | None = None
    expiryNotifications: dict[str, Any] | None = None
    monthlySavingsGoalEur: float | None = None
    eatingOutBaselineEur: float | None = None
    customInventoryCategories: list[str] | None = None
    customBudgetCategories: list[str] | None = None
    savingsLog: list[dict[str, Any]] | None = None
    stapleRules: list[dict[str, Any]] | None = None
    theme: str | None = None
    onboardingCompleted: bool | None = None
    favoriteDairyMilk: list[str] | None = None
    favoriteCheeses: list[str] | None = None
    occasionRules: list[dict[str, Any]] | None = None
    dishwashingTolerance: str | None = None
    nutritionFocus: str | None = None
    morningHabit: str | None = None
    convenienceMode: str | None = None
    strictBudgetEnforcement: bool | None = None
    weeklyRepeatLimit: int | None = None
    offerExclusions: dict[str, Any] | None = None
    mealPlanChat: list[dict[str, Any]] | None = None
    mealSlots: list[dict[str, Any]] | None = None
    workSchedule: dict[str, Any] | None = None
    shoppingSchedule: dict[str, Any] | None = None
    storePlaces: dict[str, Any] | None = None
    offersStaleAfterDays: int | None = None
    defaultPlanDays: int | None = None
    favoriteDishes: list[dict[str, Any]] | None = None


class CalendarDayPutBody(BaseModel):
    dayMode: str = "normal"
    servings: int = 1
    servingsMode: str = "cook_fresh_for_n"
    skipStorageConsumption: bool = False
    plannedTitle: str = ""
    componentId: str | None = None
    freshBase: str = ""
    cookTime: str = ""
    hasShopping: bool = False
    shoppingStore: str = ""
    shoppingTime: str = ""
    needsThawReminder: bool = True
    note: str = ""
    dayScheduleType: str | None = None
    disabledSlotIds: list[str] | None = None
    mealSlots: list[dict[str, Any]] | None = None


class CookedComponentCreateBody(BaseModel):
    name: str
    kind: str = "sauce"
    portionsTotal: int = 4
    portionsRemaining: int | None = None
    volumePerPortionMl: int = 200
    containerId: str | None = None
    containerVolumeMl: int = 500
    containerCount: int = 2
    storage: str = "fridge"
    cookedAt: str = ""
    expiresAt: str = ""
    suggestedBases: list[str] = Field(default_factory=list)
    notes: str = ""


class CookedComponentPatchBody(BaseModel):
    portionsRemaining: int | None = None
    containerCount: int | None = None
    storage: str | None = None
    expiresAt: str | None = None
    notes: str | None = None


class ApplianceCreateBody(BaseModel):
    name: str
    category: str = "Küchengerät"
    brand: str = ""
    equipmentKey: str = ""
    confirmed: bool = True
    confidence: float = 1.0
    specs: list[dict[str, Any]] = Field(default_factory=list)
    notes: str = ""


class EquipmentPutBody(BaseModel):
    name: str
    available: bool


class ExclusionCreateBody(BaseModel):
    itemName: str
    mode: str = "never"
    snoozeUntil: str = ""
    maxPerWeek: int = 0


# ---------------------------------------------------------------------------
# Health & Auth Routes
# ---------------------------------------------------------------------------


@app.get("/api/health")
def api_health(response: Response) -> dict[str, str]:
    if not check_db_health():
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "degraded"}
    return {"status": "ok"}


@app.get("/api/auth/me")
def api_auth_me(request: Request) -> dict[str, Any]:
    needs_setup = not auth_repo.has_any_users()
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    user = auth_repo.get_user_by_session_token(token) if (token and not needs_setup) else None
    return {"needsSetup": needs_setup, "inviteOnly": True, "user": _public_user_dto(user) if user else None}


@app.get("/api/auth/invite/{invite_token}")
def api_auth_check_invite(invite_token: str, request: Request) -> dict[str, Any]:
    _enforce_auth_rate_limit(request)
    info = auth_repo.validate_invitation(invite_token)
    if not info:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Einladung ungültig, abgelaufen oder bereits eingelöst.",
        )
    return info


@app.post("/api/auth/accept-invite")
def api_auth_accept_invite(body: AcceptInviteBody, request: Request, response: Response) -> dict[str, Any]:
    _enforce_auth_rate_limit(request)
    ip = _client_ip(request)
    try:
        user = auth_repo.accept_invitation(
            body.inviteToken,
            body.username,
            body.password,
            display_name=body.displayName,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    token = auth_repo.create_session(int(user["id"]))
    _set_session_cookie(response, request, token)
    governance_repo.record_audit_event(
        "invite_accepted",
        actor_user_id=int(user["id"]),
        actor_label=str(user["username"]),
        client_ip=ip,
        detail=f"role={user['role']}",
    )
    return {"user": _public_user_dto(user)}


@app.post("/api/auth/setup")
def api_auth_setup(body: SetupBody, request: Request, response: Response) -> dict[str, Any]:
    _enforce_auth_rate_limit(request)
    ip = _client_ip(request)
    try:
        user = auth_repo.create_initial_admin(body.username, body.password, display_name=body.displayName)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    token = auth_repo.create_session(int(user["id"]))
    _set_session_cookie(response, request, token)
    governance_repo.record_audit_event(
        "setup_admin",
        actor_user_id=int(user["id"]),
        actor_label=str(user["username"]),
        client_ip=ip,
    )
    return {"user": _public_user_dto(user)}


@app.post("/api/auth/login")
def api_auth_login(body: LoginBody, request: Request, response: Response) -> dict[str, Any]:
    _enforce_auth_rate_limit(request)
    ip = _client_ip(request)
    user, err = auth_repo.authenticate_user(body.username, body.password)
    if not user:
        is_locked = "gesperrt" in err or "Minute" in err
        governance_repo.record_audit_event(
            "login_locked" if is_locked else "login_failed",
            actor_label=body.username.strip().lower()[:64],
            client_ip=ip,
            detail="lockout" if is_locked else "invalid_credentials",
        )
        code = status.HTTP_429_TOO_MANY_REQUESTS if is_locked else status.HTTP_401_UNAUTHORIZED
        raise HTTPException(status_code=code, detail=err)
    uid = int(user["id"])
    if auth_repo.is_totp_enabled(uid):
        challenge = auth_repo.create_mfa_challenge(uid)
        governance_repo.record_audit_event(
            "login_totp_required",
            actor_user_id=uid,
            actor_label=str(user["username"]),
            client_ip=ip,
        )
        return {
            "requiresTotp": True,
            "mfaToken": challenge,
            "username": str(user["username"]),
        }
    token = auth_repo.create_session(uid)
    _set_session_cookie(response, request, token)
    governance_repo.record_audit_event(
        "login_success",
        actor_user_id=uid,
        actor_label=str(user["username"]),
        client_ip=ip,
    )
    return {"user": _public_user_dto(user)}


@app.post("/api/auth/login/verify-totp")
def api_auth_login_verify_totp(body: VerifyTotpLoginBody, request: Request, response: Response) -> dict[str, Any]:
    _enforce_auth_rate_limit(request)
    ip = _client_ip(request)
    user, err = auth_repo.verify_mfa_challenge(body.mfaToken, body.code)
    if not user:
        governance_repo.record_audit_event(
            "login_totp_failed",
            client_ip=ip,
            detail=err[:120],
        )
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=err)
    uid = int(user["id"])
    token = auth_repo.create_session(uid)
    _set_session_cookie(response, request, token)
    governance_repo.record_audit_event(
        "login_totp_verified",
        actor_user_id=uid,
        actor_label=str(user["username"]),
        client_ip=ip,
    )
    return {"user": _public_user_dto(user)}


@app.get("/api/auth/totp")
def api_auth_totp_status(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return auth_repo.get_totp_status(int(user["id"]))


@app.post("/api/auth/totp/setup")
def api_auth_totp_setup(user: dict[str, Any] = Depends(require_user)) -> dict[str, str]:
    try:
        return auth_repo.begin_totp_setup(int(user["id"]), str(user["username"]))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@app.post("/api/auth/totp/enable")
def api_auth_totp_enable(
    body: TotpCodeBody,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    uid = int(user["id"])
    try:
        recovery_codes = auth_repo.enable_totp(uid, body.code)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "totp_enabled",
        actor_user_id=uid,
        actor_label=str(user["username"]),
        client_ip=_client_ip(request),
    )
    return {"ok": True, "recoveryCodes": recovery_codes}


@app.post("/api/auth/totp/disable")
def api_auth_totp_disable(
    body: TotpDisableBody,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, bool]:
    uid = int(user["id"])
    try:
        auth_repo.disable_totp(uid, body.password, body.code)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "totp_disabled",
        actor_user_id=uid,
        actor_label=str(user["username"]),
        client_ip=_client_ip(request),
    )
    return {"ok": True}


@app.get("/api/auth/reset/{reset_token}")
def api_auth_check_reset(reset_token: str, request: Request) -> dict[str, Any]:
    _enforce_auth_rate_limit(request)
    info = auth_repo.validate_password_reset_token(reset_token)
    if not info:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Reset-Link ungültig, abgelaufen oder bereits eingelöst.",
        )
    return info


@app.post("/api/auth/reset-password")
def api_auth_redeem_reset(body: RedeemResetBody, request: Request) -> dict[str, Any]:
    _enforce_auth_rate_limit(request)
    try:
        user = auth_repo.redeem_password_reset_token(body.resetToken, body.newPassword)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "password_reset_used",
        actor_user_id=int(user["id"]),
        target_user_id=int(user["id"]),
        actor_label=str(user["username"]),
        client_ip=_client_ip(request),
    )
    return {"ok": True, "username": str(user["username"])}


@app.post("/api/auth/logout")
def api_auth_logout(request: Request, response: Response) -> dict[str, bool]:
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    user = auth_repo.get_user_by_session_token(token) if token else None
    if token:
        auth_repo.revoke_session(token)
    if user:
        governance_repo.record_audit_event(
            "logout",
            actor_user_id=int(user["id"]),
            actor_label=str(user["username"]),
            client_ip=_client_ip(request),
        )
    _clear_session_cookie(response, request)
    return {"ok": True}


@app.get("/api/auth/username-available")
def api_username_available(
    username: str,
    request: Request,
    user: dict[str, Any] = Depends(require_session_user),
) -> dict[str, Any]:
    _enforce_auth_rate_limit(request)
    available, reason = auth_repo.is_username_available(
        username,
        exclude_user_id=int(user["id"]),
    )
    return {"available": available, "reason": reason}


@app.post("/api/auth/change-password")
def api_change_password(
    body: ChangePasswordBody,
    request: Request,
    user: dict[str, Any] = Depends(require_session_user),
) -> dict[str, Any]:
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    uid = int(user["id"])
    try:
        updated = auth_repo.change_own_password(
            uid,
            body.currentPassword,
            body.newPassword,
            new_username=body.newUsername,
            display_name=body.displayName,
            avatar_color=body.avatarColor,
            keep_token=token,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "password_changed",
        actor_user_id=uid,
        actor_label=f"Konto #{uid}",
        client_ip=_client_ip(request),
        detail="first_login_completed" if user.get("must_change_password") else "",
    )
    return {"ok": True, "user": _public_user_dto(updated)}


@app.patch("/api/account/profile")
def api_update_own_profile(
    body: OwnProfilePatchBody,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    uid = int(user["id"])
    try:
        updated = auth_repo.update_own_profile(
            uid,
            username=body.username,
            display_name=body.displayName,
            avatar_color=body.avatarColor,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "profile_updated",
        actor_user_id=uid,
        actor_label=f"Konto #{uid}",
        client_ip=_client_ip(request),
    )
    return {"ok": True, "user": _public_user_dto(updated)}


@app.get("/api/account/summary")
def api_account_summary(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    uid = int(user["id"])
    used_mb = round(governance_repo.measure_user_media_bytes(uid) / (1024 * 1024), 2)
    return {
        "quotas": governance_repo.get_user_quota_summary(uid),
        "storage": {
            "usedMb": used_mb,
            "limitMb": governance_repo.get_max_user_storage_mb(),
        },
        "totp": auth_repo.get_totp_status(uid),
        "fairQueuing": True,
    }


@app.get("/api/account/export")
def api_account_export(request: Request, user: dict[str, Any] = Depends(require_user)) -> JSONResponse:
    uid = int(user["id"])
    payload = auth_repo.export_user_account_data(uid)
    canonical = json.dumps(payload, ensure_ascii=False, sort_keys=True)
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    envelope = {**payload, "sha256": digest}
    governance_repo.record_audit_event(
        "account_exported",
        actor_user_id=uid,
        actor_label=str(user["username"]),
        client_ip=_client_ip(request),
    )
    filename = f"sparkueche-konto-{user['username']}-{date.today().isoformat()}.json"
    return JSONResponse(
        content=envelope,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@app.delete("/api/account")
def api_account_delete(
    body: DeleteAccountBody,
    request: Request,
    response: Response,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, bool]:
    uid = int(user["id"])
    try:
        res = auth_repo.delete_user_account(uid, body.password)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.purge_user_media_dir(uid)
    _clear_session_cookie(response, request)
    governance_repo.record_audit_event(
        "account_deleted",
        target_user_id=uid,
        actor_label=str(res.get("username") or ""),
        client_ip=_client_ip(request),
    )
    return {"ok": True}


# ---------------------------------------------------------------------------
# Admin User Management
# ---------------------------------------------------------------------------


@app.get("/api/admin/users")
def api_admin_list_users(admin: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    users = auth_repo.list_users(int(admin["id"]))
    return {"users": [_public_user_dto(u) for u in users]}


@app.post("/api/admin/users")
def api_admin_create_user(
    body: CreateUserBody,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    try:
        created = auth_repo.create_user(
            int(admin["id"]),
            body.username,
            body.password,
            display_name=body.displayName,
            role=body.role,
        )
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "user_created",
        actor_user_id=int(admin["id"]),
        target_user_id=int(created["id"]),
        actor_label=str(admin["username"]),
        client_ip=_client_ip(request),
        detail=f"target={created['username']},role={created['role']}",
    )
    return {"user": _public_user_dto(created)}


@app.patch("/api/admin/users/{target_id}/active")
def api_admin_toggle_active(
    target_id: str,
    body: ToggleActiveBody,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, bool]:
    uid = _parse_id_or_400(target_id)
    try:
        auth_repo.set_user_active(int(admin["id"]), uid, body.isActive)
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "user_status_changed",
        actor_user_id=int(admin["id"]),
        target_user_id=uid,
        actor_label=str(admin["username"]),
        client_ip=_client_ip(request),
        detail=f"active={bool(body.isActive)}",
    )
    return {"ok": True}


@app.post("/api/admin/users/{target_id}/reset-password")
def api_admin_reset_password(
    target_id: str,
    body: ResetPasswordBody,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, bool]:
    uid = _parse_id_or_400(target_id)
    try:
        auth_repo.reset_password(int(admin["id"]), uid, body.newPassword)
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "admin_password_reset",
        actor_user_id=int(admin["id"]),
        target_user_id=uid,
        actor_label=str(admin["username"]),
        client_ip=_client_ip(request),
    )
    return {"ok": True}


@app.patch("/api/admin/users/{target_id}/role")
def api_admin_update_role(
    target_id: str,
    body: UpdateUserRoleBody,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    uid = _parse_id_or_400(target_id)
    try:
        updated = auth_repo.update_user_role(int(admin["id"]), uid, body.role)
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "user_role_changed",
        actor_user_id=int(admin["id"]),
        target_user_id=uid,
        actor_label=f"Admin #{admin['id']}",
        client_ip=_client_ip(request),
        detail=f"target=Konto #{uid},role={updated['role']}",
    )
    return {"ok": True, "user": _public_user_dto(updated)}


@app.post("/api/admin/users/{target_id}/revoke-sessions")
def api_admin_revoke_sessions(
    target_id: str,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    uid = _parse_id_or_400(target_id)
    current_token = request.cookies.get(SESSION_COOKIE_NAME, "")
    try:
        revoked = auth_repo.revoke_sessions_for_other_user(
            int(admin["id"]),
            uid,
            keep_token=current_token,
        )
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "sessions_revoked",
        actor_user_id=int(admin["id"]),
        target_user_id=uid,
        actor_label=f"Admin #{admin['id']}",
        client_ip=_client_ip(request),
        detail=f"target=Konto #{uid},revoked={revoked}",
    )
    return {"ok": True, "revokedSessions": revoked}


@app.post("/api/admin/users/{target_id}/unlock")
def api_admin_unlock_user(
    target_id: str,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    uid = _parse_id_or_400(target_id)
    try:
        res = auth_repo.admin_unlock_user(int(admin["id"]), uid)
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "user_unlocked",
        actor_user_id=int(admin["id"]),
        target_user_id=uid,
        actor_label=f"Admin #{admin['id']}",
        client_ip=_client_ip(request),
        detail=f"target=Konto #{uid}",
    )
    return {"ok": True, "unlockedUserId": res["unlockedUserId"]}


@app.delete("/api/admin/users/{target_id}")
def api_admin_delete_user(
    target_id: str,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    uid = _parse_id_or_400(target_id)
    try:
        res = auth_repo.admin_delete_user_account(int(admin["id"]), uid)
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.purge_user_media_dir(uid)
    governance_repo.record_audit_event(
        "admin_user_deleted",
        actor_user_id=int(admin["id"]),
        target_user_id=uid,
        actor_label=f"Admin #{admin['id']}",
        client_ip=_client_ip(request),
        detail=f"target=Konto #{uid},role={res['role']}",
    )
    return {"ok": True, "deletedUserId": res["deletedUserId"], "label": res["label"]}


@app.post("/api/admin/users/{target_id}/reset-temp-password")
def api_admin_reset_temp_password(
    target_id: str,
    body: ResetTempPasswordBody,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    uid = _parse_id_or_400(target_id)
    settings = auth_repo.get_invite_settings()
    ttl = body.expiresHours if body.expiresHours is not None else int(settings["defaultExpiryHours"])
    try:
        res = auth_repo.reset_user_with_temp_password(int(admin["id"]), uid, expires_hours=ttl)
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    target = res["user"]
    recipient = ""
    if body.recipientEmail.strip():
        try:
            recipient = auth_repo.normalize_email(body.recipientEmail)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    app_url = _request_origin_url(request)
    note = (body.personalNote or "").strip() or str(settings.get("defaultPersonalNote") or "")
    email_preview = build_invite_email(
        recipient_email=recipient,
        recipient_name="",
        inviter_name="dem SparKüche-Admin",
        temporary_password=str(res["temporaryPassword"]),
        app_url=app_url,
        expires_at_iso=str(res["expiresAt"]),
        role=str(target.get("role") or "member"),
        personal_note=note,
    )
    delivery: dict[str, Any] = {
        "mode": "preview",
        "message": "Einmal-Startpasswort erstellt – teile es sicher oder sende die Vorschau manuell.",
    }
    if body.sendEmail and recipient:
        delivery = send_invite_email_smtp(
            to_email=recipient,
            subject=email_preview["subject"],
            text_body=email_preview["text"],
            html_body=email_preview["html"],
        )
    governance_repo.record_audit_event(
        "temp_password_issued",
        actor_user_id=int(admin["id"]),
        target_user_id=uid,
        actor_label=f"Admin #{admin['id']}",
        client_ip=_client_ip(request),
        detail=f"target=Konto #{uid},delivery={delivery['mode']}",
    )
    return {
        "user": _public_user_dto(target),
        "temporaryPassword": res["temporaryPassword"],
        "expiresAt": res["expiresAt"],
        "delivery": delivery,
        "emailPreview": email_preview,
        "smtpConfigured": is_smtp_configured(),
    }


@app.post("/api/admin/email-invites")
def api_admin_create_email_invite(
    body: EmailInviteCreateBody,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    settings = auth_repo.get_invite_settings()
    ttl = body.expiresHours if body.expiresHours is not None else int(settings["defaultExpiryHours"])
    try:
        clean_email = auth_repo.normalize_email(body.email)
        res = auth_repo.create_email_invite_user(
            int(admin["id"]),
            email=clean_email,
            role=body.role,
            expires_hours=ttl,
        )
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    target = res["user"]
    app_url = _request_origin_url(request)
    note = (body.personalNote or "").strip() or str(settings.get("defaultPersonalNote") or "")
    email_preview = build_invite_email(
        recipient_email=clean_email,
        recipient_name="",
        inviter_name=str(res["inviterName"]),
        temporary_password=str(res["temporaryPassword"]),
        app_url=app_url,
        expires_at_iso=str(res["expiresAt"]),
        role=str(target.get("role") or "member"),
        personal_note=note,
    )
    delivery: dict[str, Any] = {
        "mode": "preview",
        "message": "Einladung erstellt – bereit zum Kopieren oder Öffnen im E-Mail-Programm. Es wurden nur E-Mail-Hash und maskierter Hinweis gespeichert.",
    }
    if body.sendEmail:
        delivery = send_invite_email_smtp(
            to_email=clean_email,
            subject=email_preview["subject"],
            text_body=email_preview["text"],
            html_body=email_preview["html"],
        )
    governance_repo.record_audit_event(
        "email_invite_resent" if res.get("resent") else "email_invite_created",
        actor_user_id=int(admin["id"]),
        target_user_id=int(target["id"]),
        actor_label=f"Admin #{admin['id']}",
        client_ip=_client_ip(request),
        detail=f"target=Konto #{target['id']},role={target['role']},delivery={delivery['mode']}",
    )
    return {
        "user": _public_user_dto(target),
        "temporaryPassword": res["temporaryPassword"],
        "expiresAt": res["expiresAt"],
        "resent": bool(res.get("resent")),
        "delivery": delivery,
        "emailPreview": email_preview,
        "smtpConfigured": is_smtp_configured(),
    }


@app.get("/api/admin/invite-settings")
def api_admin_get_invite_settings(_admin: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    return {
        "settings": auth_repo.get_invite_settings(),
        "smtpConfigured": is_smtp_configured(),
        "publicAppUrl": resolve_public_app_url(""),
    }


@app.patch("/api/admin/invite-settings")
def api_admin_update_invite_settings(
    body: InviteSettingsPatchBody,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    try:
        updated = auth_repo.update_invite_settings(
            int(admin["id"]),
            invites_enabled=body.invitesEnabled,
            default_role=body.defaultRole,
            default_expiry_hours=body.defaultExpiryHours,
            max_pending_invites=body.maxPendingInvites,
            default_personal_note=body.defaultPersonalNote,
        )
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "invite_settings_updated",
        actor_user_id=int(admin["id"]),
        actor_label=f"Admin #{admin['id']}",
        client_ip=_client_ip(request),
        detail=f"enabled={updated['invitesEnabled']},max={updated['maxPendingInvites']},role={updated['defaultRole']}",
    )
    return {
        "settings": updated,
        "smtpConfigured": is_smtp_configured(),
        "publicAppUrl": resolve_public_app_url(""),
    }


@app.post("/api/admin/users/{target_id}/reset-link")
def api_admin_create_reset_link(
    target_id: str,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    uid = _parse_id_or_400(target_id)
    try:
        res = auth_repo.create_password_reset_token(int(admin["id"]), uid, expires_hours=24)
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    token = str(res["token"])
    governance_repo.record_audit_event(
        "reset_link_created",
        actor_user_id=int(admin["id"]),
        target_user_id=uid,
        actor_label=str(admin["username"]),
        client_ip=_client_ip(request),
        detail=f"target={res['username']}",
    )
    return {
        "token": token,
        "resetPath": f"/?reset={quote(token, safe='')}",
        "codeHint": res["codeHint"],
        "expiresAt": res["expiresAt"],
        "username": res["username"],
    }


@app.get("/api/admin/invitations")
def api_admin_list_invitations(admin: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    return {"invitations": auth_repo.list_invitations(int(admin["id"]))}


@app.post("/api/admin/invitations")
def api_admin_create_invitation(
    body: InvitationCreateBody,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    try:
        res = auth_repo.create_invitation(
            int(admin["id"]),
            invited_label=body.invitedLabel,
            role=body.role,
            expires_hours=body.expiresHours,
            max_uses=body.maxUses,
        )
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    token = str(res["token"])
    governance_repo.record_audit_event(
        "invite_created",
        actor_user_id=int(admin["id"]),
        actor_label=str(admin["username"]),
        client_ip=_client_ip(request),
        detail=f"role={body.role},uses={body.maxUses}",
    )
    return {
        "invitation": res["invitation"],
        "token": token,
        "invitePath": f"/?invite={quote(token, safe='')}",
    }


@app.delete("/api/admin/invitations/{invite_id}")
def api_admin_revoke_invitation(
    invite_id: str,
    request: Request,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, bool]:
    iid = _parse_id_or_400(invite_id)
    try:
        auth_repo.revoke_invitation(int(admin["id"]), iid)
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    governance_repo.record_audit_event(
        "invite_revoked",
        actor_user_id=int(admin["id"]),
        actor_label=str(admin["username"]),
        client_ip=_client_ip(request),
        detail=f"invite_id={iid}",
    )
    return {"ok": True}


@app.get("/api/admin/audit-logs")
def api_admin_audit_logs(
    limit: int = Query(50, ge=1, le=200),
    _admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    return {"logs": governance_repo.list_audit_logs(limit=limit)}


# ---------------------------------------------------------------------------
# Bootstrap State, Queue & Authenticated Media
# ---------------------------------------------------------------------------


@app.get("/api/state")
def api_get_state(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return _build_app_state(int(user["id"]))


@app.get("/api/events")
async def api_events(request: Request, user: dict[str, Any] = Depends(require_user)) -> StreamingResponse:
    uid = int(user["id"])
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[str] = asyncio.Queue(maxsize=32)
    entry = (loop, queue)
    evicted: list[tuple[asyncio.AbstractEventLoop, asyncio.Queue[str]]] = []
    with _SSE_LOCK:
        total_subs = sum(len(b) for b in _SSE_SUBSCRIBERS.values())
        if total_subs >= _MAX_SSE_TOTAL:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Zu viele aktive Live-Verbindungen. Bitte kurz erneut verbinden.",
                headers={"Retry-After": "3"},
            )
        bucket = _SSE_SUBSCRIBERS.setdefault(uid, set())
        while len(bucket) >= _MAX_SSE_PER_USER:
            evicted.append(bucket.pop())
        bucket.add(entry)

    for ev_loop, ev_queue in evicted:
        if not ev_loop.is_closed():
            try:
                ev_loop.call_soon_threadsafe(_enqueue_sse_topic, ev_queue, _SSE_CLOSE_SENTINEL)
            except RuntimeError:
                pass

    async def event_stream():
        try:
            yield 'event: ready\ndata: {"ok":true}\n\n'
            while True:
                if await request.is_disconnected():
                    break
                try:
                    topic = await asyncio.wait_for(queue.get(), timeout=25.0)
                    if topic == _SSE_CLOSE_SENTINEL:
                        break
                    yield f"event: state_changed\ndata: {json.dumps({'topic': topic})}\n\n"
                except TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            with _SSE_LOCK:
                bucket_now = _SSE_SUBSCRIBERS.get(uid)
                if bucket_now is not None:
                    bucket_now.discard(entry)
                    if not bucket_now:
                        _SSE_SUBSCRIBERS.pop(uid, None)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.get("/api/queue")
def api_get_queue(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return sanitize_queue_status(
        get_llm_queue_status(),
        viewer_username=str(user["username"]),
        is_admin=user.get("role") == "admin",
    )


@app.get("/api/media")
def api_get_media(path: str = Query(..., min_length=1, max_length=300), user: dict[str, Any] = Depends(require_user)):
    uid = int(user["id"])
    if not is_confined_data_image_path(path, user_id=uid):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bild nicht gefunden.")
    data_root = config.DATA_DIR.resolve()
    candidate = Path(path.strip())
    resolved = candidate.resolve() if candidate.is_absolute() else (data_root.parent / candidate).resolve()
    try:
        resolved.relative_to(data_root)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bild nicht gefunden.") from exc
    if not resolved.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bild nicht gefunden.")
    return FileResponse(
        resolved,
        headers={
            "Cache-Control": "private, max-age=86400",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.get("/api/system/status")
async def api_system_status(admin: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    ollama = await run_in_threadpool(fetch_ollama_health)
    usage = shutil.disk_usage(config.BASE_DIR)
    ram_avail = get_available_ram_mb()
    ram_total = get_total_ram_mb()
    llm_cfg = config.get_server_llm_profile()
    dual_enabled = bool(llm_cfg["dualLlmEnabled"])
    ram_min_mb = int(llm_cfg["ramMinFreeMb"])
    ram_model = str(llm_cfg["ramModel"])
    uid = int(admin["id"])
    used_mb = round(governance_repo.measure_user_media_bytes(uid) / (1024 * 1024), 2)
    return {
        "ollamaReachable": bool(ollama.get("reachable")),
        "models": list(ollama.get("models") or []),
        "runningModels": list(ollama.get("running") or []),
        "ramAvailableMb": ram_avail,
        "ramTotalMb": ram_total,
        "diskFreeGb": round(usage.free / (1024**3), 1),
        "fairQueuing": True,
        "dualLlm": {
            "enabled": dual_enabled,
            "ramModel": ram_model,
            "ramMinFreeMb": ram_min_mb,
            "canOffloadNow": bool(dual_enabled and (ram_avail is None or ram_avail >= ram_min_mb)),
            "ramAvailableMb": ram_avail,
        },
        "quotas": governance_repo.get_user_quota_summary(uid),
        "storage": {
            "usedMb": used_mb,
            "limitMb": governance_repo.get_max_user_storage_mb(),
        },
        "backup": governance_repo.get_latest_backup_summary(),
        "auditRecent": governance_repo.list_audit_logs(limit=12),
        "scanDiagnostics": list_scan_diagnostics(limit=20),
        "queue": sanitize_queue_status(
            get_llm_queue_status(),
            viewer_username=str(admin["username"]),
            is_admin=True,
        ),
    }


# ---------------------------------------------------------------------------
# Inventory Routes
# ---------------------------------------------------------------------------


def _resolve_catalog_image_for_item(name: str, *, ean: str = "", user_id: int) -> tuple[str, bool]:
    """Sucht im dauerhaften Produktkatalog nach einem sicheren, bereits gespeicherten Produktfoto."""
    clean_name = sanitize_product_name(name) or name.strip()
    try:
        pkg = detect_container_kind(clean_name, apply_defaults=False)
        match = catalog_repo.find_best_match(clean_name, ean=ean, packaging=pkg)
    except Exception:
        return "", False
    if not match:
        return "", False
    match_text = f"{match.get('name') or ''} {match.get('brand') or ''}"
    if not is_non_food_lighting_or_hardware(clean_name) and is_non_food_lighting_or_hardware(match_text):
        return "", False
    if not is_non_food_drugstore_or_pet(clean_name) and is_non_food_drugstore_or_pet(match_text):
        return "", False
    raw_img = str(match.get("image_url") or "").strip()
    if raw_img and is_confined_data_image_path(raw_img, user_id=user_id):
        if "dm-static.com" in raw_img.lower() and not is_non_food_drugstore_or_pet(clean_name) and not is_non_food_lighting_or_hardware(clean_name):
            return "", False
        return raw_img, bool(match.get("verified", 1))
    return "", False


def _extract_local_media_path(raw: str, *, user_id: int) -> str:
    chosen = (raw or "").strip()
    if chosen.startswith("/api/media?"):
        qs = parse_qs(urlparse(chosen).query)
        local_candidate = (qs.get("path") or [""])[0].strip()
        if local_candidate and is_confined_data_image_path(local_candidate, user_id=user_id):
            return local_candidate
        return ""
    if chosen.startswith("data/") and is_confined_data_image_path(chosen, user_id=user_id):
        return chosen
    return ""


def _remember_inventory_photo_in_catalog(
    target: dict[str, Any],
    rel_path: str,
    *,
    user_id: int,
    image_source: str = "manual",
) -> None:
    if not rel_path or not is_confined_data_image_path(rel_path, user_id=user_id):
        return
    name = str(target.get("name") or "").strip()
    if not name:
        return
    try:
        ean = catalog_repo.normalize_ean(str(target.get("barcode") or ""))
        cat_rel = promote_user_image_to_catalog(rel_path, key_label=ean or name, user_id=user_id)
        if not cat_rel:
            return
        brands = sorted(detect_known_brands(name))
        brand = brands[0].title() if len(brands) == 1 else ""
        catalog_repo.upsert_catalog_entry(
            ean=ean,
            name=name,
            brand=brand,
            quantity_label=str(target.get("amount") or ""),
            category=inventory_category_safe(str(target.get("category") or "")),
            packaging=detect_container_kind(f"{name} {target.get('amount') or ''}", apply_defaults=False),
            store=str(target.get("store") or ""),
            default_shelf_life_days=int(target.get("shelf_life_days") or 14),
            image_url=cat_rel,
            image_source=image_source,
            verified=True,
        )
    except Exception as exc:
        logger.warning("Produktfoto konnte nicht in Katalog übernommen werden: %s", exc)


@app.post("/api/inventory")
def api_inventory_create(body: InventoryCreateBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    uid = int(user["id"])
    clean_name = sanitize_product_name(body.name) or body.name.strip()
    clean_stock = sanitize_item_stock(body.stock) if body.stock is not None else None
    clean_amount = (
        body.amount
        if clean_stock is not None
        else inventory_repo.sanitize_amount_label(body.amount, fallback_name=clean_name)
    )
    clean_tags = sanitize_string_list(body.tags, max_items=30, max_len=40) if body.tags is not None else []
    clean_price = round(max(0.0, min(99999.99, float(body.priceEur))), 2) if body.priceEur is not None else None
    clean_barcode = catalog_repo.normalize_ean(body.barcode)
    matched_img, matched_verified = _resolve_catalog_image_for_item(clean_name, ean=clean_barcode, user_id=uid)
    try:
        new_id = inventory_repo.add_inventory_item(
            clean_name,
            user_id=uid,
            quantity=body.quantity,
            amount=clean_amount,
            category=inventory_category_safe(body.category),
            status=urgency_to_db(body.status) if body.status else None,
            shelf_life_days=body.shelfLifeDays,
            expires_at=body.expiresAt,
            image_url=matched_img,
            stock_json=json.dumps(clean_stock, ensure_ascii=False) if clean_stock is not None else "",
            storage_location=sanitize_storage_location(body.storageLocation),
            store=body.store.strip()[:60],
            price_eur=clean_price,
            tags_json=json.dumps(clean_tags, ensure_ascii=False),
            notes=body.notes.strip()[:500],
            barcode=clean_barcode,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    if matched_img and matched_verified:
        img_dir = user_image_dir(uid)
        meta = load_photo_meta(icon_dir=img_dir)
        meta[clean_name.lower()] = {"path": Path(matched_img).name, "verified": True}
        save_photo_meta(meta, icon_dir=img_dir)
    _notify_user_state_changed(uid, "inventory")
    return {"id": str(new_id)}


@app.patch("/api/inventory/{item_id}")
def api_inventory_patch(item_id: str, body: InventoryPatchBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    iid = _parse_id_or_400(item_id)
    fields: dict[str, Any] = {}
    if body.name is not None:
        fields["name"] = body.name
    if body.quantity is not None:
        fields["quantity"] = body.quantity
    if body.amount is not None:
        fields["amount"] = body.amount
    if body.category is not None:
        fields["category"] = inventory_category_safe(body.category)
    if body.status is not None:
        fields["status"] = urgency_to_db(body.status)
    if body.shelfLifeDays is not None:
        fields["shelf_life_days"] = int(body.shelfLifeDays)
    if body.expiresAt is not None:
        fields["expires_at"] = body.expiresAt.strip()[:10]
    if "stock" in body.model_fields_set:
        clean_stock = sanitize_item_stock(body.stock) if body.stock is not None else None
        fields["stock_json"] = json.dumps(clean_stock, ensure_ascii=False) if clean_stock is not None else ""
    if body.storageLocation is not None:
        fields["storage_location"] = sanitize_storage_location(body.storageLocation)
    if body.store is not None:
        fields["store"] = body.store.strip()[:60]
    if "priceEur" in body.model_fields_set:
        fields["price_eur"] = (
            round(max(0.0, min(99999.99, float(body.priceEur))), 2) if body.priceEur is not None else None
        )
    if body.tags is not None:
        fields["tags_json"] = json.dumps(sanitize_string_list(body.tags, max_items=30, max_len=40), ensure_ascii=False)
    if body.notes is not None:
        fields["notes"] = body.notes.strip()[:500]
    if body.barcode is not None:
        fields["barcode"] = catalog_repo.normalize_ean(body.barcode)
    inventory_repo.update_inventory_item(iid, fields, user_id=int(user["id"]))
    _notify_user_state_changed(int(user["id"]), "inventory")
    return {"ok": True}


@app.delete("/api/inventory/{item_id}")
def api_inventory_delete(item_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    inventory_repo.delete_inventory_item(_parse_id_or_400(item_id), user_id=uid)
    _notify_user_state_changed(uid, "inventory")
    return {"ok": True}


@app.post("/api/inventory/{item_id}/consume")
def api_inventory_consume(item_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    changed = inventory_repo.consume_one_unit(_parse_id_or_400(item_id), user_id=uid)
    if changed:
        _notify_user_state_changed(uid, "inventory")
    return {"ok": changed}


@app.post("/api/inventory/{item_id}/open")
def api_inventory_open(item_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    inventory_repo.mark_item_opened(_parse_id_or_400(item_id), user_id=uid)
    _notify_user_state_changed(uid, "inventory")
    return {"ok": True}


@app.post("/api/inventory/cleanup")
def api_inventory_cleanup(user: dict[str, Any] = Depends(require_user)) -> dict[str, int]:
    uid = int(user["id"])
    summary = inventory_repo.apply_inventory_cleanup(user_id=uid)
    _notify_user_state_changed(uid, "inventory")
    return summary


@app.post("/api/inventory/{item_id}/verify-photo")
def api_inventory_verify_photo(item_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    iid = _parse_id_or_400(item_id)
    uid = int(user["id"])
    target = next((it for it in inventory_repo.list_inventory(user_id=uid) if int(it["id"]) == iid), None)
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Artikel nicht gefunden.")
    img_dir = user_image_dir(uid)
    meta = load_photo_meta(icon_dir=img_dir)
    key = str(target["name"]).strip().lower()
    entry = dict(meta.get(key) or {})
    entry["verified"] = True
    if target.get("image_url"):
        entry["path"] = Path(str(target["image_url"])).name
    meta[key] = entry
    save_photo_meta(meta, icon_dir=img_dir)
    if target.get("image_url"):
        _remember_inventory_photo_in_catalog(target, str(target["image_url"]), user_id=uid, image_source="manual")
    return {"ok": True}


@app.post("/api/inventory/{item_id}/photo-clear")
def api_inventory_photo_clear(item_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    iid = _parse_id_or_400(item_id)
    uid = int(user["id"])
    target = next((it for it in inventory_repo.list_inventory(user_id=uid) if int(it["id"]) == iid), None)
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Artikel nicht gefunden.")
    inventory_repo.update_inventory_item(iid, {"image_url": ""}, user_id=uid)
    img_dir = user_image_dir(uid)
    meta = load_photo_meta(icon_dir=img_dir)
    key = str(target["name"]).strip().lower()
    if key in meta:
        meta.pop(key, None)
        save_photo_meta(meta, icon_dir=img_dir)
    return {"ok": True}


@app.get("/api/inventory/{item_id}/photo-candidates")
async def api_inventory_photo_candidates(
    item_id: str,
    q: str = Query("", max_length=160),
    packaging: str = Query("", max_length=32),
    ean: str = Query("", max_length=24),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    iid = _parse_id_or_400(item_id)
    uid = int(user["id"])
    target = next((it for it in inventory_repo.list_inventory(user_id=uid) if int(it["id"]) == iid), None)
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Artikel nicht gefunden.")
    query = q.strip() or str(target["name"])
    effective_ean = catalog_repo.normalize_ean(ean or str(target.get("barcode") or ""))
    item_category = str(target.get("category") or "")
    candidates = await run_in_threadpool(
        lambda: search_product_photo_candidates(
            query,
            packaging=packaging,
            ean=effective_ean,
            category=item_category,
        )
    )
    return {"candidates": candidates}


@app.post("/api/inventory/{item_id}/photo-upload")
async def api_inventory_photo_upload(
    item_id: str,
    file: UploadFile = File(...),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    iid = _parse_id_or_400(item_id)
    uid = int(user["id"])
    target = next((it for it in inventory_repo.list_inventory(user_id=uid) if int(it["id"]) == iid), None)
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Artikel nicht gefunden.")
    loaded = await _read_validated_images([file])
    _, raw_bytes = loaded[0]
    try:
        governance_repo.assert_user_storage_budget(uid, len(raw_bytes))
    except StorageLimitError as exc:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=str(exc)) from exc
    rel_path = await run_in_threadpool(save_uploaded_product_icon, str(target["name"]), raw_bytes, user_id=uid)
    inventory_repo.update_inventory_item(iid, {"image_url": rel_path}, user_id=uid)
    img_dir = user_image_dir(uid)
    meta = load_photo_meta(icon_dir=img_dir)
    meta[str(target["name"]).strip().lower()] = {"path": Path(rel_path).name, "verified": True}
    save_photo_meta(meta, icon_dir=img_dir)
    await run_in_threadpool(_remember_inventory_photo_in_catalog, target, rel_path, user_id=uid, image_source="manual")
    return {"customImageDataUrl": f"/api/media?path={quote(rel_path, safe='/')}"}


@app.post("/api/inventory/{item_id}/photo-pick")
async def api_inventory_photo_pick(
    item_id: str,
    body: PhotoPickBody,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    iid = _parse_id_or_400(item_id)
    uid = int(user["id"])
    target = next((it for it in inventory_repo.list_inventory(user_id=uid) if int(it["id"]) == iid), None)
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Artikel nicht gefunden.")
    chosen = body.imageUrl.strip()
    if re.fullmatch(r"/product-photos/[a-z0-9_]+\.jpg", chosen):
        inventory_repo.update_inventory_item(iid, {"image_url": chosen}, user_id=uid)
        return {"customImageDataUrl": chosen}
    local_rel = _extract_local_media_path(chosen, user_id=uid)
    if local_rel:
        rel_path: str | None = local_rel
    else:
        try:
            governance_repo.assert_user_storage_budget(uid, 512 * 1024)
        except StorageLimitError as exc:
            raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=str(exc)) from exc
        rel_path = await run_in_threadpool(download_and_cache_product_image, str(target["name"]), chosen, user_id=uid)
    if not rel_path:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Bild konnte nicht sicher geladen werden.")
    inventory_repo.update_inventory_item(iid, {"image_url": rel_path}, user_id=uid)
    img_dir = user_image_dir(uid)
    meta = load_photo_meta(icon_dir=img_dir)
    meta[str(target["name"]).strip().lower()] = {"path": Path(rel_path).name, "verified": True}
    save_photo_meta(meta, icon_dir=img_dir)
    await run_in_threadpool(_remember_inventory_photo_in_catalog, target, rel_path, user_id=uid, image_source="catalog")
    return {"customImageDataUrl": f"/api/media?path={quote(rel_path, safe='/')}"}


# ---------------------------------------------------------------------------
# Shared Local Product Catalog & Barcode Routes
# ---------------------------------------------------------------------------


@app.get("/api/catalog")
def api_catalog_list(
    q: str = Query("", max_length=120),
    limit: int = Query(100, ge=1, le=300),
    _user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    rows = catalog_repo.search_catalog(q, limit=limit)
    return {"entries": [serialize_catalog_row(row) for row in rows]}


@app.get("/api/catalog/barcode/{ean}")
async def api_catalog_barcode_lookup(
    ean: str,
    _user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    try:
        return await run_in_threadpool(lambda: lookup_product_by_barcode(ean, cache_image=False))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@app.post("/api/catalog")
async def api_catalog_upsert(
    body: CatalogUpsertBody,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    uid = int(user["id"])
    clean_name = sanitize_product_name(body.name) or body.name.strip()
    if not clean_name:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Produktname darf nicht leer sein.")
    clean_qty_label = inventory_repo.sanitize_amount_label(body.quantityLabel, fallback_name=clean_name)
    clean_ean = catalog_repo.normalize_ean(body.ean)
    if body.ean.strip() and not clean_ean:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bitte einen gültigen Barcode mit 8 bis 14 Ziffern angeben.",
        )
    cat_image_rel = ""
    raw_img = body.imageUrl.strip()
    img_is_suspicious = bool(raw_img) and (
        (not is_non_food_lighting_or_hardware(clean_name) and is_non_food_lighting_or_hardware(raw_img))
        or ("dm-static.com" in raw_img.lower() and not is_non_food_drugstore_or_pet(clean_name) and not is_non_food_lighting_or_hardware(clean_name))
    )
    if raw_img and not img_is_suspicious:
        local_rel = _extract_local_media_path(raw_img, user_id=uid)
        if local_rel:
            cat_image_rel = await run_in_threadpool(
                promote_user_image_to_catalog,
                local_rel,
                key_label=clean_ean or clean_name,
                user_id=uid,
            )
        elif raw_img.startswith(("http://", "https://")):
            cat_image_rel = (
                await run_in_threadpool(download_and_cache_catalog_image, clean_ean or clean_name, raw_img)
            ) or ""
    try:
        row = catalog_repo.upsert_catalog_entry(
            ean=clean_ean,
            name=clean_name,
            brand=body.brand,
            quantity_label=clean_qty_label,
            category=inventory_category_safe(body.category),
            packaging=body.packaging or detect_container_kind(f"{clean_name} {clean_qty_label}", apply_defaults=False),
            store=body.store,
            default_shelf_life_days=body.defaultShelfLifeDays,
            image_url=cat_image_rel,
            image_source=body.imageSource,
            verified=body.verified if cat_image_rel else False,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"entry": serialize_catalog_row(row)}


@app.post("/api/catalog/{entry_id}/photo-upload")
async def api_catalog_photo_upload(
    entry_id: str,
    file: UploadFile = File(...),
    _user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    cid = _parse_id_or_400(entry_id)
    existing = catalog_repo.get_by_id(cid)
    if not existing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Katalogeintrag nicht gefunden.")
    loaded = await _read_validated_images([file])
    _, raw_bytes = loaded[0]
    key_label = str(existing.get("ean") or existing.get("name") or f"entry_{cid}")
    cat_rel = await run_in_threadpool(save_catalog_image, key_label, raw_bytes)
    updated = catalog_repo.upsert_catalog_entry(
        ean=str(existing.get("ean") or ""),
        name=str(existing.get("name") or ""),
        brand=str(existing.get("brand") or ""),
        quantity_label=str(existing.get("quantity_label") or ""),
        category=str(existing.get("category") or "Trocken & Konserven"),
        packaging=str(existing.get("packaging") or ""),
        store=str(existing.get("store") or ""),
        default_shelf_life_days=int(existing.get("default_shelf_life_days") or 14),
        image_url=cat_rel,
        image_source="manual",
        verified=True,
    )
    return {"entry": serialize_catalog_row(updated)}


@app.delete("/api/catalog/{entry_id}")
def api_catalog_delete(
    entry_id: str,
    _user: dict[str, Any] = Depends(require_user),
) -> dict[str, bool]:
    deleted = catalog_repo.delete_catalog_entry(_parse_id_or_400(entry_id))
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Katalogeintrag nicht gefunden.")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Vision Scans & Staging Inbox
# ---------------------------------------------------------------------------


def _stage_receipt_text_result(
    raw_text: str,
    *,
    hint_store: str,
    uid: int,
    engine: str = "deterministic_text",
) -> dict[str, Any]:
    from schemas import ReceiptScanResult
    from services.receipt_enhance import sanitize_excluded_note, sanitize_receipt_store
    from services.receipt_pipeline import parse_receipt_text_deterministic

    pipeline_out = parse_receipt_text_deterministic(raw_text, hint_store=hint_store, engine=engine)
    result = ReceiptScanResult.model_validate(pipeline_out.to_receipt_payload())
    c_tot = float(result.cooking_total_eur or 0.0)
    s_tot = float(result.snacks_total_eur or 0.0)
    o_tot = float(result.other_food_total_eur or 0.0)
    if not result.items and (c_tot + s_tot + o_tot) <= 0.0:
        if result.is_payment_slip_only:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Die Datei enthält nur einen EC-/Kartenbeleg ohne Artikelzeilen.",
            )
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Im hochgeladenen eBon konnten leider keine Artikel mit Preisen erkannt werden.",
        )

    clean_store = sanitize_receipt_store(
        result.store,
        result.source_label or result.store,
        hint_store=hint_store,
        items=result.items,
    )
    label = clean_store or "Unbekannter Markt"
    combined_note = sanitize_excluded_note(result.excluded_note or "")
    payload_dump = result.model_dump()
    if pipeline_out.raw_ocr_text:
        payload_dump["raw_ocr_text"] = pipeline_out.raw_ocr_text[:16000]
    payload_dump["printed_total_eur"] = round(pipeline_out.printed_total_eur, 2)
    payload_dump["parsed_items_total_eur"] = round(pipeline_out.parsed_items_total_eur, 2)
    payload_dump["reconciled_total_eur"] = round(pipeline_out.reconciled_total_eur, 2)
    payload_dump["checksum_diff_eur"] = round(pipeline_out.checksum_diff_eur, 2)
    payload_dump["checksum_status"] = pipeline_out.checksum_status
    payload_dump["ocr_engine"] = pipeline_out.ocr_engine
    if pipeline_out.receipt_date:
        payload_dump["receipt_date"] = pipeline_out.receipt_date

    entry_id = inbox_repo.enqueue_scan(
        "receipt",
        label,
        payload_dump,
        user_id=uid,
        cooking_total_eur=c_tot,
        snacks_total_eur=s_tot,
        other_food_total_eur=o_tot,
        excluded_note=combined_note,
    )
    _notify_user_state_changed(uid, "inbox")
    created_row = next((r for r in inbox_repo.list_inbox(user_id=uid) if int(r["id"]) == int(entry_id)), None)
    serialized_entry = serialize_inbox_row(created_row) if created_row else None
    return {
        "id": str(entry_id),
        "detectedType": "receipt",
        "detectedStore": clean_store,
        "label": label,
        "autoDetected": False,
        "itemCount": len(result.items),
        "engine": pipeline_out.ocr_engine or engine,
        **({"entry": serialized_entry} if serialized_entry is not None else {}),
    }


@app.post("/api/scans/receipt-text")
def api_scan_receipt_text(
    body: ReceiptTextScanBody,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    raw_text = (body.text or "").strip()
    if len(raw_text) < 4:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bitte gib mindestens ein paar Zeilen aus deinem eBon oder Kassenbon ein.",
        )
    hint_store = (body.store or "").strip()[:40]
    return _stage_receipt_text_result(
        raw_text,
        hint_store=hint_store,
        uid=int(user["id"]),
        engine="deterministic_text",
    )


async def _read_single_pdf_upload(upload: UploadFile) -> bytes:
    try:
        chunks: list[bytes] = []
        total = 0
        while True:
            chunk = await upload.read(65536)
            if not chunk:
                break
            total += len(chunk)
            if total > MAX_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail="Die PDF-Datei überschreitet das Limit von 15 MB.",
                )
            chunks.append(chunk)
        raw = b"".join(chunks)
        if len(raw) < 32 or b"%PDF-" not in raw[:128]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Bitte eine gültige PDF-eBon-Datei (.pdf) hochladen.",
            )
        return raw
    finally:
        try:
            await upload.close()
        except Exception:
            pass


@app.post("/api/scans/receipt-pdf")
async def api_scan_receipt_pdf(
    file: UploadFile = File(...),
    store: str = Form(""),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    from services.receipt_ocr import extract_text_from_pdf_bytes

    pdf_bytes = await _read_single_pdf_upload(file)
    try:
        extracted_text = await run_in_threadpool(lambda: extract_text_from_pdf_bytes(pdf_bytes))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    if len(extracted_text.strip()) < 4:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Diese PDF enthält keinen direkt lesbaren Text (evtl. ein gescanntes Bild-PDF).",
        )
    hint_store = (store or "").strip()[:40]
    return _stage_receipt_text_result(
        extracted_text,
        hint_store=hint_store,
        uid=int(user["id"]),
        engine="pdf_ebon",
    )


def _map_frontend_item_to_backend(raw: dict[str, Any]) -> dict[str, Any]:
    return {
        "name": str(raw.get("name") or "").strip(),
        "quantity": raw.get("quantity", 1.0),
        "amount": str(raw.get("amount") or ""),
        "category": str(raw.get("category") or "Trocken & Konserven"),
        "shelf_life_days": raw.get("shelfLifeDays", raw.get("shelf_life_days", 14)),
        "price_eur": raw.get("priceEur", raw.get("price_eur", 0.0)),
        "budget_category": str(raw.get("budgetCategory") or raw.get("budget_category") or ""),
        "is_opened": bool(raw.get("isOpened", raw.get("is_opened", False))),
        "barcode": str(raw.get("barcode") or raw.get("ean") or ""),
    }


def _stage_structured_scan_impl(body: StagedScanSubmitBody, uid: int) -> dict[str, Any]:
    from schemas import ProductScanResult, ReceiptScanResult
    from services.receipt_enhance import sanitize_excluded_note, sanitize_receipt_store

    mapped_items = [
        _map_frontend_item_to_backend(it)
        for it in (body.items or [])[:120]
        if isinstance(it, dict) and str(it.get("name") or "").strip()
    ]
    hint_store = (body.sourceLabel or "").strip()[:48]

    if body.scanType == "product":
        if not mapped_items:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Bitte mindestens einen Artikel übergeben.",
            )
        product_res = ProductScanResult.model_validate({"items": mapped_items, "notes": body.excludedNote or ""})
        label = hint_store or (
            f"Vorrat · {product_res.items[0].name}"
            + (f" (+{len(product_res.items) - 1} weitere)" if len(product_res.items) > 1 else "")
        )
        entry_id = inbox_repo.enqueue_scan(
            "product",
            label[:64],
            product_res.model_dump(),
            user_id=uid,
            excluded_note=(body.excludedNote or "")[:200],
        )
        _notify_user_state_changed(uid, "inbox")
        created_row = next((r for r in inbox_repo.list_inbox(user_id=uid) if int(r["id"]) == int(entry_id)), None)
        serialized_entry = serialize_inbox_row(created_row) if created_row else None
        return {
            "id": str(entry_id),
            "detectedType": "product",
            "detectedStore": "",
            "label": label[:64],
            "autoDetected": False,
            "itemCount": len(product_res.items),
            "engine": body.engine or "edge_ocr",
            **({"entry": serialized_entry} if serialized_entry is not None else {}),
        }

    receipt_res = ReceiptScanResult.model_validate(
        {
            "store": hint_store,
            "source_label": hint_store,
            "items": mapped_items,
            "cooking_total_eur": body.cookingTotalEur,
            "snacks_total_eur": body.snacksTotalEur,
            "other_food_total_eur": body.otherFoodTotalEur,
            "excluded_note": body.excludedNote or "",
        }
    )
    c_tot = float(receipt_res.cooking_total_eur or 0.0)
    s_tot = float(receipt_res.snacks_total_eur or 0.0)
    o_tot = float(receipt_res.other_food_total_eur or 0.0)
    if not receipt_res.items and (c_tot + s_tot + o_tot) <= 0.0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bitte mindestens einen Artikel oder einen gültigen Gesamtbetrag übergeben.",
        )

    clean_store = sanitize_receipt_store(
        receipt_res.store,
        receipt_res.source_label or hint_store,
        hint_store=hint_store,
        items=receipt_res.items,
    )
    label = clean_store or "Unbekannter Markt"
    combined_note = sanitize_excluded_note(receipt_res.excluded_note or "")
    entry_id = inbox_repo.enqueue_scan(
        "receipt",
        label,
        receipt_res.model_dump(),
        user_id=uid,
        cooking_total_eur=c_tot,
        snacks_total_eur=s_tot,
        other_food_total_eur=o_tot,
        excluded_note=combined_note,
    )
    _notify_user_state_changed(uid, "inbox")
    created_row = next((r for r in inbox_repo.list_inbox(user_id=uid) if int(r["id"]) == int(entry_id)), None)
    serialized_entry = serialize_inbox_row(created_row) if created_row else None
    return {
        "id": str(entry_id),
        "detectedType": "receipt",
        "detectedStore": clean_store,
        "label": label,
        "autoDetected": False,
        "itemCount": len(receipt_res.items),
        "engine": body.engine or "edge_ocr",
        **({"entry": serialized_entry} if serialized_entry is not None else {}),
    }


@app.post("/api/scans/staged")
@app.post("/api/scans/receipt-staged")
def api_scan_staged(
    body: StagedScanSubmitBody,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    return _stage_structured_scan_impl(body, int(user["id"]))


@app.post("/api/scans/{scan_type}")
async def api_run_scan(
    scan_type: str,
    request: Request,
    files: list[UploadFile] = File(...),
    store: str = Form(""),
    rotation: int = Form(0),
    allowVision: bool = Form(True),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    if scan_type not in ("auto", "receipt", "product", "flyer"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Ungültiger Scan-Typ.")
    if rotation < -360 or rotation > 360:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Ungültiger Drehwinkel.")
    if scan_type in ("auto", "receipt") and len(files) == 1:
        first_name = (files[0].filename or "").lower()
        first_ct = (files[0].content_type or "").lower()
        if first_name.endswith(".pdf") or "pdf" in first_ct:
            return await api_scan_receipt_pdf(file=files[0], store=store, user=user)
    if scan_type != "receipt":
        _enforce_llm_quota(user, "scan", request)
    rotate_deg = normalize_quarter_turn(rotation)
    max_upload_files = MAX_UPLOAD_FILES if scan_type in ("auto", "receipt") else 1
    loaded = await _read_validated_images(files[:max_upload_files])
    raw_images = [blob for _, blob in loaded]
    first_name = loaded[0][0]
    suffix = f" (+{len(loaded) - 1} weitere)" if len(loaded) > 1 else ""
    del loaded
    if rotate_deg:
        try:
            raw_images = await run_in_threadpool(lambda: [rotate_image_bytes(blob, rotate_deg) for blob in raw_images])
        except Exception as exc:
            logger.warning("Bilddrehung (%s°) fehlgeschlagen: %s", rotate_deg, exc)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Hochgeladenes Bild konnte nicht gedreht oder gelesen werden.",
            ) from exc
    hint_store = (store or "").strip()[:40]
    uid = int(user["id"])

    # Rein deterministischer, LLM-freier Kassenbon-Scanner (kein Vision-LLM, kein Text-Repair!)
    if scan_type == "receipt":
        from schemas import ReceiptScanResult
        from services.receipt_enhance import sanitize_excluded_note, sanitize_receipt_store
        from services.receipt_pipeline import scan_receipt_images_deterministic

        scan_t0 = time.monotonic()
        try:
            pipeline_out = await run_in_threadpool(
                lambda: scan_receipt_images_deterministic(raw_images, hint_store=hint_store, base_rotation=0)
            )
            result = ReceiptScanResult.model_validate(pipeline_out.to_receipt_payload())
            c_tot = float(result.cooking_total_eur or 0.0)
            s_tot = float(result.snacks_total_eur or 0.0)
            o_tot = float(result.other_food_total_eur or 0.0)
            result_items = list(result.items or [])
            if not result_items and (c_tot + s_tot + o_tot) <= 0.0:
                if pipeline_out.is_payment_slip_only:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail=(
                            "Das Foto zeigt nur einen EC-/Kartenbeleg ohne Artikelzeilen. "
                            "Bitte fotografiere den eigentlichen Kassenbon oder lade den PDF-eBon hoch."
                        ),
                    )
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=(
                        f"Auf dem Kassenbon waren keine eindeutigen Artikel oder Beträge lesbar "
                        f"(Engine: {pipeline_out.ocr_engine}). Bitte den Bon flach und hochkant bei hellem "
                        "indirektem Licht fotografieren, ggf. um 90° drehen oder direkt den PDF-eBon nutzen."
                    ),
                )
            clean_store = sanitize_receipt_store(
                result.store,
                result.source_label or hint_store,
                hint_store=hint_store,
                items=result_items,
            )
            label = clean_store or "Unbekannter Markt"
            combined_note = sanitize_excluded_note(result.excluded_note or "")
            payload_dump = result.model_dump()
            if pipeline_out.raw_ocr_text:
                payload_dump["raw_ocr_text"] = pipeline_out.raw_ocr_text[:16000]
            payload_dump["printed_total_eur"] = round(pipeline_out.printed_total_eur, 2)
            payload_dump["parsed_items_total_eur"] = round(pipeline_out.parsed_items_total_eur, 2)
            payload_dump["reconciled_total_eur"] = round(pipeline_out.reconciled_total_eur, 2)
            payload_dump["checksum_diff_eur"] = round(pipeline_out.checksum_diff_eur, 2)
            payload_dump["checksum_status"] = pipeline_out.checksum_status
            payload_dump["ocr_engine"] = pipeline_out.ocr_engine
            if pipeline_out.receipt_date:
                payload_dump["receipt_date"] = pipeline_out.receipt_date
            entry_id = inbox_repo.enqueue_scan(
                "receipt",
                label,
                payload_dump,
                user_id=uid,
                cooking_total_eur=c_tot,
                snacks_total_eur=s_tot,
                other_food_total_eur=o_tot,
                excluded_note=combined_note,
            )
            record_scan_diagnostic(
                scan_type="receipt",
                stage="ok",
                engine=pipeline_out.ocr_engine,
                status=pipeline_out.checksum_status,
                duration_ms=int((time.monotonic() - scan_t0) * 1000),
                frames=len(raw_images),
                store=clean_store,
                model="deterministic_ocr",
                error="",
            )
        except HTTPException:
            raise
        except RuntimeError as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
        except Exception as exc:
            logger.warning("Deterministischer Bon-Scan fehlgeschlagen: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Der Kassenbon konnte deterministisch nicht gelesen werden. Bitte Foto prüfen oder PDF-eBon nutzen.",
            ) from exc
        finally:
            raw_images.clear()
            gc.collect()
            trim_process_heap()

        _notify_user_state_changed(uid, "inbox")
        created_row = next((r for r in inbox_repo.list_inbox(user_id=uid) if int(r["id"]) == int(entry_id)), None)
        serialized_entry = serialize_inbox_row(created_row) if created_row else None
        return {
            "id": str(entry_id),
            "detectedType": "receipt",
            "detectedStore": clean_store,
            "label": label,
            "autoDetected": False,
            "itemCount": len(result_items),
            "engine": pipeline_out.ocr_engine,
            **({"entry": serialized_entry} if serialized_entry is not None else {}),
        }

    client = _make_llm_client(user)

    scan_t0 = time.monotonic()
    auto_detected = scan_type == "auto"
    resolved_type = scan_type
    resolved_store = hint_store
    auto_note = ""
    item_count = 0

    try:
        if scan_type == "auto":
            resolved_type, result, classification, detected_store = await run_in_threadpool(
                lambda: client.scan_auto(raw_images, hint_store=hint_store, allow_vision=allowVision)
            )
            resolved_store = detected_store or hint_store
            if classification.reason:
                auto_note = f"Auto-Erkennung: {classification.reason}"
        elif scan_type == "product":
            if not allowVision:
                raise LLMOverloadError(
                    "Produkt-Vision ist deaktiviert. Bitte Barcode-Scan oder Schnellerfassung nutzen.",
                    status_code=503,
                    retry_after=15,
                )
            result = await run_in_threadpool(client.scan_products, raw_images[:1])
        else:
            if not allowVision:
                raise LLMOverloadError(
                    "Prospekt-Vision ist deaktiviert. Bitte Live-Angebotsabruf nutzen.",
                    status_code=503,
                    retry_after=15,
                )
            flyer_store = hint_store or "Unbekannt"
            resolved_store = flyer_store
            result = await run_in_threadpool(client.scan_flyer, raw_images[:1], flyer_store)

        if resolved_type == "receipt":
            from services.receipt_enhance import sanitize_excluded_note, sanitize_receipt_store

            c_tot = float(getattr(result, "cooking_total_eur", 0.0) or 0.0)
            s_tot = float(getattr(result, "snacks_total_eur", 0.0) or 0.0)
            o_tot = float(getattr(result, "other_food_total_eur", 0.0) or 0.0)
            result_items = list(getattr(result, "items", []) or [])
            item_count = len(result_items)
            if not result_items and (c_tot + s_tot + o_tot) <= 0.0:
                is_slip = bool(getattr(result, "is_payment_slip_only", False))
                record_scan_diagnostic(
                    scan_type=resolved_type,
                    stage="http_422",
                    engine=client.last_used_model or ("ocr" if not allowVision else "vision"),
                    status="slip_only" if is_slip else "empty_422",
                    duration_ms=int((time.monotonic() - scan_t0) * 1000),
                    frames=len(raw_images),
                    store=resolved_store,
                    model=client.last_used_model,
                    error="payment_slip_only" if is_slip else "no_items_or_totals",
                )
                if is_slip:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail=(
                            "Das Foto zeigt nur einen EC-/Kartenbeleg ohne Artikelzeilen. "
                            "Bitte fotografiere den eigentlichen Kassenbon mit Artikeln und Preisen."
                        ),
                    )
                engine_note = (
                    f" (Stufe: {client.last_used_model})"
                    if client.last_used_model
                    else (" (nur Texterkennung, Server-KI aus)" if not allowVision else "")
                )
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail=(
                        f"Auf dem Kassenbon waren leider keine Artikel oder Beträge lesbar{engine_note}. "
                        "Bitte den Bon hochkant und flach bei hellem indirektem Licht fotografieren, "
                        "bei blauen/blassen Edeka- oder Netto-Bons 'Kontrast' aktivieren, "
                        "lange Bons in 2–3 Abschnitten aufnehmen oder den digitalen PDF-eBon laden."
                    ),
                )

            clean_store = sanitize_receipt_store(
                resolved_store,
                getattr(result, "source_label", "") or getattr(result, "store", ""),
                hint_store=hint_store,
                items=result_items,
            )
            resolved_store = clean_store
            label = clean_store or "Unbekannter Markt"
            combined_note = sanitize_excluded_note(str(getattr(result, "excluded_note", "") or ""))
            entry_id = inbox_repo.enqueue_scan(
                "receipt",
                label,
                result.model_dump(),
                user_id=uid,
                cooking_total_eur=c_tot,
                snacks_total_eur=s_tot,
                other_food_total_eur=o_tot,
                excluded_note=combined_note,
            )
        elif resolved_type == "product":
            item_count = len(list(getattr(result, "items", []) or []))
            label = f"Vorrat · {first_name}{suffix}"
            base_note = str(getattr(result, "notes", "") or "").strip()
            combined_note = " · ".join(part for part in (base_note, auto_note) if part)
            entry_id = inbox_repo.enqueue_scan(
                "product",
                label,
                result.model_dump(),
                user_id=uid,
                excluded_note=combined_note,
            )
        else:
            item_count = len(list(getattr(result, "offers", []) or []))
            flyer_store = resolved_store or "Unbekannt"
            label = f"Prospekt {flyer_store} · {first_name}{suffix}"
            entry_id = inbox_repo.enqueue_scan(
                "flyer",
                label,
                result.model_dump(),
                user_id=uid,
                excluded_note=auto_note,
            )
    except HTTPException:
        raise
    except Exception as exc:
        logger.warning("Scan %s fehlgeschlagen: %s", scan_type, exc)
        record_scan_diagnostic(
            scan_type=resolved_type,
            stage="http_exception",
            engine=client.last_used_model or ("ocr" if not allowVision else "vision"),
            status="error",
            duration_ms=int((time.monotonic() - scan_t0) * 1000),
            frames=len(raw_images),
            store=resolved_store,
            model=client.last_used_model,
            error=str(exc),
        )
        _raise_for_llm_or_overload(exc, "Scan konnte vom lokalen Vision-Modell nicht ausgewertet werden.")
    finally:
        raw_images.clear()
        gc.collect()
        trim_process_heap()

    _notify_user_state_changed(uid, "inbox")
    created_row = next((r for r in inbox_repo.list_inbox(user_id=uid) if int(r["id"]) == int(entry_id)), None)
    serialized_entry = serialize_inbox_row(created_row) if created_row else None
    return {
        "id": str(entry_id),
        "detectedType": resolved_type,
        "detectedStore": resolved_store,
        "label": label,
        "autoDetected": auto_detected,
        "itemCount": item_count,
        "engine": client.last_used_model or ("ocr" if not allowVision else "vision"),
        **({"entry": serialized_entry} if serialized_entry is not None else {}),
    }


@app.post("/api/inbox/{entry_id}/commit")
def api_inbox_commit(
    entry_id: str,
    body: InboxCommitBody | None = None,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, bool]:
    eid = _parse_id_or_400(entry_id)
    uid = int(user["id"])
    entry = next((e for e in inbox_repo.list_inbox(user_id=uid) if int(e["id"]) == eid), None)
    if not entry:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Inbox-Eintrag nicht gefunden.")
    payload = entry.get("payload") or {}
    scan_type = str(entry.get("scan_type") or "receipt")
    source_label = (body.sourceLabel if (body and body.sourceLabel is not None) else entry.get("source_label")) or "Scan"

    if scan_type == "flyer":
        raw_offers = body.offers if (body and body.offers is not None) else (payload.get("offers") or [])
        normalized = [
            {
                "store": o.get("store") or "Unbekannt",
                "product": o.get("product") or "",
                "price": o.get("price") or 0.0,
                "unit": o.get("unit") or "",
                "base_price": o.get("basePrice") if "basePrice" in o else o.get("base_price") or "",
                "valid_until": o.get("validUntil") if "validUntil" in o else o.get("valid_until") or "",
                "offer_category": classify_offer_category(
                    str(o["product"]),
                    str(o.get("offerCategory") if "offerCategory" in o else o.get("offer_category") or ""),
                    str(o.get("unit") or ""),
                ),
            }
            for o in raw_offers
            if isinstance(o, dict) and o.get("product")
        ]
        offers_repo.save_offers(normalized)
    else:
        raw_items = body.items if (body and body.items is not None) else (payload.get("items") or [])
        today_dt = date.today()
        purchase_dt = today_dt
        raw_receipt_dt = (
            (body.receiptDate if body else None)
            or (body.receipt_date if body else None)
            or payload.get("receipt_date")
            or payload.get("receiptDate")
            or ""
        )
        if scan_type == "receipt" and isinstance(raw_receipt_dt, str) and raw_receipt_dt.strip():
            cand_raw = raw_receipt_dt.strip()
            parsed_dt: date | None = None
            try:
                if len(cand_raw) >= 10 and cand_raw[4] == "-" and cand_raw[7] == "-":
                    parsed_dt = date.fromisoformat(cand_raw[:10])
                elif "." in cand_raw:
                    parts = cand_raw.split(".")
                    if len(parts) == 3:
                        yr = int(parts[2])
                        if yr < 100:
                            yr += 2000
                        parsed_dt = date(yr, int(parts[1]), int(parts[0]))
            except ValueError:
                parsed_dt = None
            if parsed_dt and 0 <= (today_dt - parsed_dt).days <= 365:
                purchase_dt = parsed_dt
        purchase_iso = purchase_dt.isoformat()

        archived_items: list[dict[str, Any]] = []
        for it in raw_items:
            if not isinstance(it, dict) or not str(it.get("name") or "").strip():
                continue
            item_name = sanitize_product_name(str(it["name"])) or str(it["name"]).strip()
            amt = inventory_repo.sanitize_amount_label(str(it.get("amount") or ""), fallback_name=item_name) or "1 Stk."
            if it.get("isOpened") or it.get("is_opened"):
                amt = inventory_repo.normalize_amount_with_fill_tag(amt, "¾ voll", fallback_name=item_name)
            days = int(it.get("shelfLifeDays") if "shelfLifeDays" in it else it.get("shelf_life_days") or 14)
            exp_iso = inventory_repo.compute_expires_at(days, today=purchase_dt)
            item_ean = catalog_repo.normalize_ean(str(it.get("barcode") or it.get("ean") or ""))
            cat_safe = repair_inventory_category(
                item_name,
                inventory_category_safe(str(it.get("category") or "")),
            )
            matched_img, _ = _resolve_catalog_image_for_item(item_name, ean=item_ean, user_id=uid)
            inventory_repo.add_inventory_item(
                item_name,
                user_id=uid,
                quantity=float(it.get("quantity") or 1.0),
                amount=amt,
                category=cat_safe,
                shelf_life_days=days,
                expires_at=exp_iso,
                image_url=matched_img,
                barcode=item_ean,
                added_at=purchase_iso,
            )
            archived_items.append(
                {
                    "name": item_name,
                    "quantity": float(it.get("quantity") or 1.0),
                    "amount": amt,
                    "price_eur": float(it.get("priceEur") if "priceEur" in it else it.get("price_eur") or 0.0),
                }
            )
        if scan_type == "receipt":
            from services.receipt_enhance import sanitize_excluded_note, sanitize_receipt_store

            c_tot = float(body.cookingTotalEur if (body and body.cookingTotalEur is not None) else entry.get("cooking_total_eur") or 0.0)
            s_tot = float(body.snacksTotalEur if (body and body.snacksTotalEur is not None) else entry.get("snacks_total_eur") or 0.0)
            o_tot = float(body.otherFoodTotalEur if (body and body.otherFoodTotalEur is not None) else entry.get("other_food_total_eur") or 0.0)
            excl = sanitize_excluded_note(str(body.excludedNote if (body and body.excludedNote is not None) else entry.get("excluded_note") or ""))
            clean_label = sanitize_receipt_store(source_label, items=archived_items) or "Unbekannter Markt"
            if archived_items or (c_tot + s_tot + o_tot) > 0:
                budget_repo.archive_receipt(
                    clean_label,
                    archived_items,
                    user_id=uid,
                    cooking_total_eur=c_tot,
                    snacks_total_eur=s_tot,
                    other_food_total_eur=o_tot,
                    excluded_note=excl,
                    scanned_at=purchase_iso,
                )
                if c_tot > 0:
                    budget_repo.add_expense(c_tot, budget_category_to_db("Kochen & Grundnahrungsmittel"), user_id=uid, source=clean_label, note="Übernommen aus Bon-Scan", spent_at=purchase_iso)
                if s_tot > 0:
                    budget_repo.add_expense(s_tot, budget_category_to_db("Snacks, Süßes & Getränke"), user_id=uid, source=clean_label, note="Übernommen aus Bon-Scan", spent_at=purchase_iso)
                if o_tot > 0:
                    budget_repo.add_expense(o_tot, budget_category_to_db("Auswärts / Bäcker / Sonstiges"), user_id=uid, source=clean_label, note="Übernommen aus Bon-Scan", spent_at=purchase_iso)

    inbox_repo.delete_inbox_entry(eid, user_id=uid)
    if scan_type == "flyer":
        _notify_all_offers_changed("offers")
    else:
        _notify_user_state_changed(uid, "inbox")
    return {"ok": True}


@app.delete("/api/inbox/{entry_id}")
def api_inbox_delete(entry_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    inbox_repo.delete_inbox_entry(_parse_id_or_400(entry_id), user_id=uid)
    _notify_user_state_changed(uid, "inbox")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Recipes & Cooking
# ---------------------------------------------------------------------------


@app.post("/api/recipes/rescue")
async def api_recipes_rescue(body: RescueBody, request: Request, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    _enforce_llm_quota(user, "recipe", request)
    uid = int(user["id"])
    prompt = build_rescue_prompt(
        inventory_repo.list_inventory(user_id=uid),
        preferences_repo.load_user_preferences(user_id=uid),
        preferences_repo.get_equipment_map(user_id=uid),
        budget_repo.list_excluded_items(user_id=uid),
        wish=body.wish[:300],
    )
    client = _make_llm_client(user)
    try:
        result = await run_in_threadpool(client.generate_rescue_recipes, prompt)
    except Exception as exc:
        _raise_for_llm_or_overload(exc, str(exc))
    dumped = result.model_dump()
    recipes = [
        serialize_recipe_card(r, fallback_id=f"llm-{idx}")
        for idx, r in enumerate(dumped.get("recipes") or [])
    ]
    # Best-effort direct single-recipe match via local SearXNG (never assigns search-result pages)
    for card in recipes[:3]:
        title_txt = str(card.get("title") or "").strip()
        if not title_txt:
            continue
        try:
            direct_hit = await run_in_threadpool(find_direct_recipe_match, title_txt, probe_schema=False)
        except Exception:
            direct_hit = None
        if direct_hit is not None:
            card["sourceUrl"] = direct_hit.url
            card["sourceTitle"] = direct_hit.title[:100]
            card["isDirectSource"] = True
        else:
            card["isDirectSource"] = False
    return {
        "recipes": recipes,
        "twoMealCombo": list(dumped.get("two_meal_combo") or []),
        "comboExplanation": str(dumped.get("combo_explanation") or ""),
    }


@app.post("/api/recipes/followup")
async def api_recipes_followup(body: FollowupBody, request: Request, user: dict[str, Any] = Depends(require_user)) -> dict[str, str]:
    if not body.question.strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Bitte eine Frage eingeben.")
    _enforce_llm_quota(user, "followup", request)
    client = _make_llm_client(user)
    try:
        answer = await run_in_threadpool(client.ask_cooking_followup, body.recipeContext[:4000], body.question[:500])
    except Exception as exc:
        _raise_for_llm_or_overload(exc, str(exc))
    return {"answer": answer}


@app.get("/api/recipes/verify")
async def api_recipes_verify(q: str = Query(..., min_length=2, max_length=160), _user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    hits = await run_in_threadpool(search_grounded_recipes, q, limit=4, probe_schema=True)
    return {
        "results": [
            {
                "title": h.title,
                "url": h.url,
                "snippet": h.snippet,
                "engine": h.engine,
                "isDirect": h.is_direct,
                "domain": h.domain,
                "verifiedSchema": h.verified_schema,
            }
            for h in hits
        ]
    }


@app.get("/api/recipes/custom")
def api_custom_recipes_list(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    uid = int(user["id"])
    rows = budget_repo.list_custom_recipes(user_id=uid)
    return {"recipes": [serialize_custom_recipe_row(r) for r in rows]}


@app.post("/api/recipes/custom")
def api_custom_recipes_create(body: CustomRecipeBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    uid = int(user["id"])
    try:
        row = budget_repo.create_custom_recipe(body.recipe, user_id=uid)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"recipe": serialize_custom_recipe_row(row)}


@app.put("/api/recipes/custom/{recipe_id}")
def api_custom_recipes_update(
    recipe_id: int,
    body: CustomRecipeBody,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    uid = int(user["id"])
    try:
        row = budget_repo.update_custom_recipe(recipe_id, body.recipe, user_id=uid)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rezept nicht gefunden.")
    return {"recipe": serialize_custom_recipe_row(row)}


@app.delete("/api/recipes/custom/{recipe_id}")
def api_custom_recipes_delete(recipe_id: int, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    uid = int(user["id"])
    ok = budget_repo.delete_custom_recipe(recipe_id, user_id=uid)
    if not ok:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rezept nicht gefunden.")
    return {"ok": True}


@app.post("/api/recipes/import-url")
async def api_recipes_import_url(
    body: ImportRecipeUrlBody,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    from services.recipe_importer import import_recipe_from_url

    raw_url = (body.url or "").strip()
    if not raw_url:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Bitte eine Rezept-URL eingeben.")
    if len(raw_url) > 500:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="URL ist zu lang.")
    client = _make_llm_client(user) if body.useLlmFallback else None
    if client is not None:
        # Nur ein leichtes Quota prüfen, falls der LLM-Fallback genutzt werden darf
        try:
            _enforce_llm_quota(user, "followup", request)
        except HTTPException:
            client = None
    try:
        result = await run_in_threadpool(import_recipe_from_url, raw_url, llm_client=client)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except Exception as exc:
        logger.warning("Rezept-URL-Import fehlgeschlagen: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Die Rezeptseite konnte nicht abgerufen werden. Bitte Link prüfen oder später erneut versuchen.",
        ) from exc
    return result


@app.get("/api/recipes/catalog/stats")
def api_recipe_catalog_stats(_user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return recipe_catalog_repo.get_catalog_stats()


@app.get("/api/recipes/catalog/search")
def api_recipe_catalog_search(
    q: str = Query("", max_length=160),
    ingredient: str = Query("", max_length=120),
    pantry: str = Query("", max_length=800),
    max_minutes: int | None = Query(None, ge=1, le=1440),
    diet: str = Query("", max_length=64),
    category: str = Query("", max_length=64),
    only_canonical: bool = Query(True),
    sort: str = Query("relevance", max_length=24),
    sort_dir: str = Query("desc", max_length=8),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0, le=10000),
    _user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    pantry_items = [p.strip() for p in pantry.split(",") if p.strip()][:60]
    safe_sort = sort.strip().lower()
    if safe_sort not in {"relevance", "title", "time", "ingredients", "quality"}:
        safe_sort = "relevance"
    safe_sort_dir = "asc" if sort_dir.strip().lower() == "asc" else "desc"
    return recipe_catalog_repo.search_catalog(
        query=q,
        ingredient=ingredient,
        pantry_items=pantry_items,
        max_minutes=max_minutes,
        diet=diet,
        category=category,
        only_canonical=only_canonical,
        sort=safe_sort,
        sort_dir=safe_sort_dir,
        limit=limit,
        offset=offset,
    )


@app.get("/api/recipes/catalog/{recipe_id}/variants")
def api_recipe_catalog_variants(
    recipe_id: int,
    _user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    found = recipe_catalog_repo.get_recipe_with_variants(recipe_id)
    if not found:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Rezept im lokalen Katalog nicht gefunden.")
    return found


@app.post("/api/planned-recipes")
def api_planned_create(body: PlanRecipeBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, str]:
    r = body.recipe
    db_recipe = {
        "title": r.get("title") or "Rezept",
        "prep_time": r.get("prepTime") or r.get("prep_time") or "",
        "servings": r.get("servings") or 2,
        "used_ingredients": r.get("usedIngredients") or r.get("used_ingredients") or [],
        "missing_ingredients": r.get("missingIngredients") or r.get("missing_ingredients") or [],
        "summary": r.get("summary") or "",
        "ingredients": r.get("ingredients") or [],
        "steps": r.get("steps") or [],
        "equipment_notes": r.get("equipmentNotes") or r.get("equipment_notes") or "",
        "source_title": r.get("sourceTitle") or r.get("source_title") or "",
        "source_url": r.get("sourceUrl") or r.get("source_url") or "",
        "diet_tags": r.get("dietTags") or [],
        "cuisine": r.get("cuisine") or "",
        "required_equipment": r.get("requiredEquipment") or [],
        "estimated_extra_cost_eur": r.get("estimatedExtraCostEur") or 0.0,
    }
    uid = int(user["id"])
    new_id = budget_repo.save_planned_recipe(
        db_recipe,
        user_id=uid,
        cook_date=body.cookDate[:10] if body.cookDate else date.today().isoformat(),
        priority="hoch" if body.priority == "hoch" else "normal",
    )
    taste_repo.record_signal(
        "dish_planned",
        str(db_recipe["title"]),
        user_id=uid,
        cuisine=str(db_recipe.get("cuisine") or ""),
        prep_minutes=taste_repo.parse_prep_minutes(db_recipe.get("prep_time")),
    )
    _notify_user_state_changed(uid, "recipes")
    return {"id": str(new_id)}


@app.delete("/api/planned-recipes/{recipe_id}")
def api_planned_delete(recipe_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    budget_repo.delete_planned_recipe(_parse_id_or_400(recipe_id), user_id=uid)
    _notify_user_state_changed(uid, "recipes")
    return {"ok": True}


@app.post("/api/planned-recipes/{recipe_id}/cooked")
def api_planned_cooked(
    recipe_id: str,
    body: CookedRecipeBody | None = None,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    rid = _parse_id_or_400(recipe_id)
    uid = int(user["id"])
    row = next((p for p in budget_repo.list_planned_recipes(user_id=uid) if int(p["id"]) == rid), None)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Geplantes Rezept nicht gefunden.")
    serialized = serialize_planned_recipe_row(row)["recipe"]
    deducted = inventory_repo.apply_recipe_pantry_updates(serialized.get("usedIngredients") or [], user_id=uid)
    budget_repo.log_cooked_recipe(
        {
            "title": serialized["title"],
            "prep_time": serialized["prepTime"],
            "servings": serialized["servings"],
            "used_ingredients": deducted or serialized.get("usedIngredients") or [],
            "notes": serialized.get("summary") or "",
            "ingredients": serialized.get("ingredients") or [],
            "steps": serialized.get("steps") or [],
            "equipment_notes": serialized.get("equipmentNotes") or "",
            "source_url": serialized.get("sourceUrl") or "",
        },
        user_id=uid,
    )
    if body and int(body.leftoverPortions or 0) > 0:
        leftover_count = max(1, min(16, int(body.leftoverPortions)))
        storage = "freezer" if str(body.leftoverStorage).lower() == "freezer" else "fridge"
        today_d = date.today()
        exp_d = today_d + timedelta(days=60 if storage == "freezer" else 3)
        try:
            calendar_repo.create_cooked_component(
                {
                    "name": f"{serialized['title']} (Rest)",
                    "kind": "meal",
                    "portionsTotal": leftover_count,
                    "portionsRemaining": leftover_count,
                    "volumePerPortionMl": 350,
                    "containerVolumeMl": 700,
                    "containerCount": max(1, (leftover_count + 1) // 2),
                    "storage": storage,
                    "cookedAt": today_d.isoformat(),
                    "expiresAt": exp_d.isoformat(),
                    "notes": f"Batch-Rest aus {serialized['title']}",
                },
                user_id=uid,
            )
        except ValueError:
            pass
    budget_repo.delete_planned_recipe(rid, user_id=uid)
    taste_repo.record_signal(
        "dish_cooked",
        str(serialized["title"]),
        user_id=uid,
        cuisine=str(serialized.get("cuisine") or ""),
        prep_minutes=taste_repo.parse_prep_minutes(serialized.get("prepTime")),
    )
    _notify_user_state_changed(uid, "recipes")
    return {"ok": True, "deducted": deducted}


# ---------------------------------------------------------------------------
# Shared Weekly Offers
# ---------------------------------------------------------------------------


@app.get("/api/location/lookup")
async def api_location_lookup(
    plz: str = Query(..., min_length=5, max_length=5),
    _user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    if not is_valid_postal_code(plz):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Bitte eine gültige 5-stellige deutsche Postleitzahl eingeben.",
        )
    try:
        return await run_in_threadpool(lookup_postal_code, plz)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@app.post("/api/images/enrich")
async def api_images_enrich(
    body: ImageEnrichBody,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, int]:
    uid = int(user["id"])
    scope = body.scope if body.scope in ("offers", "inventory", "all") else "all"
    limit = max(1, min(300, int(body.limit)))
    result = await run_in_threadpool(enrich_missing_images, scope, user_id=uid, limit=limit)
    if (result.get("offersUpdated") or 0) > 0 or (result.get("inventoryUpdated") or 0) > 0:
        _notify_user_state_changed(uid)
    return result


def _resolve_offer_fetch_params(body: OfferFetchBody, uid: int) -> dict[str, Any]:
    prefs = preferences_repo.load_user_preferences(user_id=uid)
    include_snacks = prefs.include_snacks_in_offers if body.includeSnacks is None else bool(body.includeSnacks)
    saved_non_food = preferences_repo.get_pref("include_non_food_in_offers", "1", user_id=uid) != "0"
    include_non_food = saved_non_food if body.includeNonFood is None else bool(body.includeNonFood)
    postal_code = preferences_repo.get_pref("postal_code", config.DEFAULT_POSTAL_CODE, user_id=uid)
    city = preferences_repo.get_pref("city", config.DEFAULT_CITY, user_id=uid)
    rewe_market_id = sanitize_rewe_market_id(
        preferences_repo.get_pref("rewe_market_id", config.DEFAULT_REWE_MARKET_ID, user_id=uid)
    )
    custom_map = stores_repo.get_custom_store_config_map()
    target_stores: list[str] = []
    if body.stores:
        target_stores.extend(str(s).strip()[:60] for s in body.stores[:50] if str(s).strip())
    elif body.fetchAllCatalog:
        target_stores.extend(config.get_configured_stores())
        for cfg in custom_map.values():
            target_stores.append(cfg["name"])
    else:
        raw_stores = preferences_repo.get_pref("selected_stores", "", user_id=uid)
        if raw_stores:
            try:
                parsed = json.loads(raw_stores)
                if isinstance(parsed, list):
                    target_stores = [str(s).strip()[:60] for s in parsed[:50] if str(s).strip()]
            except ValueError:
                target_stores = []
    is_bulk = bool(body.fetchAllCatalog)
    return {
        "stores": target_stores or None,
        "include_snacks": include_snacks,
        "include_non_food": include_non_food,
        "store_all_categories": True,
        "location_hint": prefs.location_hint,
        "postal_code": postal_code,
        "city": city,
        "rewe_market_id": rewe_market_id or config.DEFAULT_REWE_MARKET_ID,
        "custom_store_configs": custom_map,
        "use_llm_refiner": False,
        "bulk_mode": is_bulk,
        "user_id": uid,
    }


def _finalize_offer_fetch_report(
    summary: dict[str, Any],
    *,
    uid: int,
    append_report: bool,
    notify_on_complete: bool,
) -> dict[str, Any]:
    final_report = summary
    if append_report:
        prev = stores_repo.load_last_offer_fetch_report(user_id=uid)
        final_report = stores_repo.merge_offer_fetch_reports(prev, summary)
    stores_repo.save_last_offer_fetch_report(final_report, user_id=uid)
    if notify_on_complete:
        _notify_all_offers_changed("offers")
    return final_report


@app.post("/api/offers/fetch")
async def api_offers_fetch(body: OfferFetchBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    uid = int(user["id"])
    params = _resolve_offer_fetch_params(body, uid)
    if not _OFFER_FETCH_LOCK.acquire(blocking=False):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Der Angebotsabruf läuft bereits — bitte kurz warten, bis er abgeschlossen ist.",
        )
    try:
        summary = await run_in_threadpool(fetch_weekly_offers, **params)
    finally:
        trim_process_heap()
        _OFFER_FETCH_LOCK.release()
    return _finalize_offer_fetch_report(
        summary,
        uid=uid,
        append_report=bool(body.appendReport),
        notify_on_complete=bool(body.notifyOnComplete),
    )


@app.post("/api/offers/fetch/start")
def api_offers_fetch_start(body: OfferFetchBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    global _ACTIVE_OFFER_JOB_ID
    uid = int(user["id"])
    params = _resolve_offer_fetch_params(body, uid)
    append_report = bool(body.appendReport)
    notify_on_complete = bool(body.notifyOnComplete)
    if not _OFFER_FETCH_LOCK.acquire(blocking=False):
        with _ACTIVE_OFFER_JOB_LOCK:
            existing_id = _ACTIVE_OFFER_JOB_ID
        if existing_id and get_job_status(existing_id):
            return {"jobId": existing_id, "alreadyRunning": True}
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Der Angebotsabruf läuft bereits — bitte kurz warten, bis er abgeschlossen ist.",
        )

    def _run_offer_job(*, progress_cb=None, cancel_check=None) -> dict[str, Any]:
        global _ACTIVE_OFFER_JOB_ID
        try:
            summary = fetch_weekly_offers(
                **params,
                progress_cb=progress_cb,
                cancel_check=cancel_check,
            )
            return _finalize_offer_fetch_report(
                summary,
                uid=uid,
                append_report=append_report,
                notify_on_complete=notify_on_complete,
            )
        finally:
            trim_process_heap()
            with _ACTIVE_OFFER_JOB_LOCK:
                _ACTIVE_OFFER_JOB_ID = None
            _OFFER_FETCH_LOCK.release()

    try:
        job_id = submit_background_job("Angebote abrufen", _run_offer_job)
        with _ACTIVE_OFFER_JOB_LOCK:
            _ACTIVE_OFFER_JOB_ID = job_id
    except Exception:
        with _ACTIVE_OFFER_JOB_LOCK:
            _ACTIVE_OFFER_JOB_ID = None
        _OFFER_FETCH_LOCK.release()
        raise
    return {"jobId": job_id, "alreadyRunning": False}


@app.get("/api/offers/fetch/status/{job_id}")
def api_offers_fetch_status(job_id: str, _user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    status_obj = get_job_status(job_id)
    if not status_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Abruf-Auftrag nicht gefunden.")
    payload = dict(status_obj)
    if status_obj.get("done") and not status_obj.get("error"):
        report = get_job_result(job_id)
        if report is not None:
            payload["report"] = report
    return payload


@app.post("/api/offers/fetch/cancel/{job_id}")
def api_offers_fetch_cancel(job_id: str, _user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    status_obj = get_job_status(job_id)
    if not status_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Abruf-Auftrag nicht gefunden.")
    cancel_background_job(job_id)
    return {"ok": True}


@app.get("/api/stores/custom")
def api_custom_stores_list(_user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return {"stores": stores_repo.list_custom_stores()}


@app.post("/api/stores/custom")
async def api_custom_stores_create(
    body: CustomStoreCreateBody,
    _user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    try:
        created = await run_in_threadpool(
            stores_repo.upsert_custom_store,
            body.name,
            flyer_url=body.flyerUrl,
            search_query=body.searchQuery,
            enabled=body.enabled,
            resolve_dns=True,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"store": created}


@app.delete("/api/stores/custom/{store_id}")
def api_custom_stores_delete(store_id: str, _user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    removed = stores_repo.delete_custom_store(_parse_id_or_400(store_id))
    if removed is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Markt nicht gefunden.")
    return {"ok": True}


@app.post("/api/offers")
def api_offers_create(body: OfferCreateBody, _user: dict[str, Any] = Depends(require_user)) -> dict[str, int]:
    clean_orig = (
        round(max(0.0, min(99999.99, float(body.originalPrice))), 2) if body.originalPrice is not None else None
    )
    clean_tags = sanitize_string_list(body.tags, max_items=20, max_len=40) if body.tags is not None else []
    saved = offers_repo.save_offers(
        [
            {
                "store": body.store,
                "product": body.product,
                "price": body.price,
                "original_price": clean_orig,
                "unit": body.unit,
                "base_price": body.basePrice,
                "valid_from": body.validFrom,
                "valid_until": body.validUntil,
                "sale_label": body.saleLabel,
                "note": body.note,
                "tags": clean_tags,
                "offer_category": body.offerCategory,
            }
        ],
        week_key=body.weekKey or None,
    )
    _notify_all_offers_changed("offers")
    return {"saved": saved}


def _resolve_and_cache_offer_image_path(offer_id: int, user_id: int) -> Path | None:
    row = offers_repo.get_offer_by_id(offer_id)
    if not row:
        return None
    raw_img = str(row.get("image_url") or "").strip()
    if not raw_img:
        return None
    if raw_img.startswith(("http://", "https://")):
        label = f"{row.get('store') or ''} {row.get('product') or ''}".strip()
        cached_rel = cache_offer_image(label, raw_img)
        if not cached_rel:
            return None
        offers_repo.update_offer_image(offer_id, cached_rel)
        raw_img = cached_rel
    if not is_confined_data_image_path(raw_img, user_id=user_id):
        return None
    data_root = config.DATA_DIR.resolve()
    candidate = Path(raw_img)
    resolved = candidate.resolve() if candidate.is_absolute() else (data_root.parent / candidate).resolve()
    try:
        resolved.relative_to(data_root)
    except ValueError:
        return None
    return resolved if resolved.is_file() else None


@app.get("/api/offers/{offer_id}/image")
async def api_offers_image(offer_id: str, user: dict[str, Any] = Depends(require_user)):
    oid = _parse_id_or_400(offer_id)
    uid = int(user["id"])
    resolved = await run_in_threadpool(_resolve_and_cache_offer_image_path, oid, uid)
    if resolved is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Angebotsbild nicht gefunden.")
    return FileResponse(
        resolved,
        headers={
            "Cache-Control": "private, max-age=86400",
            "X-Content-Type-Options": "nosniff",
        },
    )


_ALLOWED_PHOTO_PROXY_HOSTS: frozenset[str] = frozenset(
    {
        "images.openfoodfacts.org",
        "static.openfoodfacts.org",
        "images.openbeautyfacts.org",
        "static.openbeautyfacts.org",
        "images.openproductsfacts.org",
        "static.openproductsfacts.org",
        "upload.wikimedia.org",
        "de.wikipedia.org",
        "en.wikipedia.org",
        "products.dm-static.com",
        "www.themealdb.com",
    }
)


@app.get("/api/photos/search")
async def api_photos_search(
    q: str = Query("", max_length=160),
    packaging: str = Query("", max_length=32),
    ean: str = Query("", max_length=24),
    category: str = Query("", max_length=80),
    limit: int = Query(8, ge=1, le=20),
    _user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    clean_q = q.strip()
    clean_ean = catalog_repo.normalize_ean(ean)
    if not clean_q and not clean_ean:
        return {"ok": True, "candidates": []}
    raw_candidates = await run_in_threadpool(
        lambda: search_product_photo_candidates(
            clean_q,
            limit=limit,
            packaging=packaging,
            ean=clean_ean,
            category=category.strip(),
        )
    )
    mapped: list[dict[str, Any]] = []
    for idx, c in enumerate(raw_candidates):
        raw_src = str(c.get("source") or "openfoodfacts")
        norm_src = (
            raw_src
            if raw_src in ("catalog", "offer_db", "openfoodfacts", "openbeautyfacts", "searxng", "studio")
            else "openfoodfacts"
        )
        img_url = str(c.get("preview_url") or c.get("image_url") or "").strip()
        if not img_url:
            continue
        mapped.append(
            {
                "id": f"srv-{norm_src}-{idx}-{c.get('ean') or ''}",
                "title": str(c.get("title") or clean_q),
                "brand": str(c.get("brand") or ""),
                "packaging": str(c.get("packaging_kind") or ""),
                "packagingLabel": str(c.get("packaging_label") or ""),
                "quantity": str(c.get("quantity") or ""),
                "iconKey": resolve_ingredient_icon_key(str(c.get("title") or clean_q)),
                "imageUrl": str(c.get("image_url") or img_url),
                "previewUrl": str(c.get("preview_url") or ""),
                "source": norm_src,
                "ean": str(c.get("ean") or "") or None,
                "score": float(c.get("score") or 0.0),
                "brandConflict": bool(c.get("brand_conflict")),
                "containerConflict": bool(c.get("container_conflict")),
                "nonFoodMismatch": bool(c.get("non_food_mismatch")),
                "autoVerify": bool(c.get("auto_verify")),
                "reasons": list(c.get("reasons") or []),
            }
        )
    return {"ok": True, "candidates": mapped}


_PHOTO_PROXY_LOCK = threading.Lock()
_PHOTO_PROXY_CACHE: dict[str, tuple[str, bytes, float]] = {}
_PHOTO_PROXY_TTL_S = 1800.0
_PHOTO_PROXY_MAX_CACHE_ENTRIES = 120
_PHOTO_PROXY_MAX_CACHE_ENTRY_BYTES = 512 * 1024


def _validate_photo_proxy_url(raw_url: str) -> str | None:
    cleaned = (raw_url or "").strip()
    if not cleaned or len(cleaned) > 2048:
        return None
    parsed = urlparse(cleaned)
    if parsed.scheme != "https" or parsed.username or parsed.password:
        return None
    if parsed.port not in (None, 443):
        return None
    host = (parsed.hostname or "").lower()
    if host not in _ALLOWED_PHOTO_PROXY_HOSTS:
        return None
    return cleaned


def _fetch_allowlisted_photo_sync(raw_url: str) -> tuple[int, str, bytes]:
    initial_url = _validate_photo_proxy_url(raw_url)
    if not initial_url:
        return 400, "", b""
    now = time.time()
    with _PHOTO_PROXY_LOCK:
        cached = _PHOTO_PROXY_CACHE.get(initial_url)
        if cached and now - cached[2] < _PHOTO_PROXY_TTL_S:
            return 200, cached[0], cached[1]
        if cached:
            _PHOTO_PROXY_CACHE.pop(initial_url, None)

    current_url = initial_url
    try:
        for _ in range(3):
            validated = validate_public_http_url(current_url, allow_private=False)
            status_code, hdrs, body, _ = safe_get(
                validated,
                headers={
                    "User-Agent": DEFAULT_USER_AGENT,
                    "Accept": "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8",
                },
                timeout=6.0,
                allow_private=False,
                max_bytes=5 * 1024 * 1024,
                max_redirects=0,
            )
            if status_code in (301, 302, 303, 307, 308):
                loc = ""
                for k, v in hdrs.items():
                    if k.lower() == "location":
                        loc = str(v).strip()
                        break
                resolved = urljoin(current_url, loc) if loc else ""
                next_url = _validate_photo_proxy_url(resolved)
                if not next_url:
                    return 403, "", b""
                current_url = next_url
                continue
            if not (200 <= status_code < 300) or not body:
                return (404 if status_code == 404 else 502), "", b""
            ctype = ""
            for k, v in hdrs.items():
                if k.lower() == "content-type":
                    ctype = str(v).split(";", 1)[0].strip().lower()
                    break
            if not ctype.startswith("image/") or "svg" in ctype or not has_raster_image_magic(body):
                return 415, "", b""
            if len(body) <= _PHOTO_PROXY_MAX_CACHE_ENTRY_BYTES:
                with _PHOTO_PROXY_LOCK:
                    _PHOTO_PROXY_CACHE[initial_url] = (ctype, body, time.time())
                    while len(_PHOTO_PROXY_CACHE) > _PHOTO_PROXY_MAX_CACHE_ENTRIES:
                        oldest = next(iter(_PHOTO_PROXY_CACHE), None)
                        if not oldest:
                            break
                        _PHOTO_PROXY_CACHE.pop(oldest, None)
            return 200, ctype, body
    except Exception:
        return 502, "", b""
    return 502, "", b""


@app.get("/api/photo-proxy")
async def api_photo_proxy(url: str = Query(..., max_length=2048)):
    status_code, ctype, raw_bytes = await run_in_threadpool(_fetch_allowlisted_photo_sync, url)
    if status_code != 200:
        raise HTTPException(status_code=status_code, detail="Bild-Proxy konnte URL nicht laden.")
    return Response(
        content=raw_bytes,
        media_type=ctype,
        headers={
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.get("/api/photo-preview/{token}")
def api_photo_preview(token: str):
    hit = get_probed_candidate_preview(token)
    if not hit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vorschaubild abgelaufen.")
    ctype, raw_bytes = hit
    return Response(
        content=raw_bytes,
        media_type=ctype,
        headers={
            "Cache-Control": "private, max-age=1800",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.post("/api/offers/{offer_id}/photo-clear")
def api_offers_photo_clear(offer_id: str, _user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    offers_repo.update_offer_image(_parse_id_or_400(offer_id), "")
    _notify_all_offers_changed("offers")
    return {"ok": True}


@app.delete("/api/offers/{offer_id}")
def api_offers_delete(offer_id: str, _user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    offers_repo.delete_offer(_parse_id_or_400(offer_id))
    _notify_all_offers_changed("offers")
    return {"ok": True}


@app.delete("/api/offers")
def api_offers_clear(store: str = Query("Alle"), _user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    offers_repo.clear_offers(store=None if store == "Alle" else store)
    _notify_all_offers_changed("offers")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Meal Plan & Shopping List
# ---------------------------------------------------------------------------


@app.post("/api/meal-plan/generate")
async def api_meal_plan_generate(
    body: MealPlanGenerateBody,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    uid = int(user["id"])
    today = date.today()
    ym = f"{today.year:04d}-{today.month:02d}"
    cooking_cat = budget_category_to_db("Kochen & Grundnahrungsmittel")
    limits = budget_repo.get_budget_limits(user_id=uid)
    spent = sum(float(e["amount_eur"]) for e in budget_repo.list_expenses_for_month(ym, user_id=uid) if e["budget_category"] == cooking_cat)
    pacing = budget_repo.calculate_budget_pacing(limits.get(cooking_cat, 220.0), spent, today=today, year_month=ym)
    prefs = preferences_repo.load_user_preferences(user_id=uid)
    week_key = offers_repo.current_week_key(today)

    dumped = generate_deterministic_meal_plan(
        inventory=inventory_repo.list_inventory(user_id=uid),
        offers=offers_repo.list_offers(),
        pacing=pacing,
        prefs=prefs,
        equipment=preferences_repo.get_equipment_map(user_id=uid),
        excluded_rules=budget_repo.list_excluded_items(user_id=uid),
        calendar_days=calendar_repo.list_calendar_days(user_id=uid),
        week_key=week_key,
        today=today,
        day_to_replace=body.dayToReplace.strip()[:30],
        avoid_titles=sanitize_string_list(body.avoidTitles, max_items=8, max_len=80),
    )

    if body.dayToReplace.strip() and dumped.get("days"):
        existing = offers_repo.get_latest_meal_plan(user_id=uid)
        if existing and isinstance((existing.get("structured") or {}).get("days"), list):
            merged = dict(existing["structured"])
            days = list(merged["days"])
            replacement = dumped["days"][0]
            replaced = False
            for idx, d in enumerate(days):
                if str(d.get("day") or "").lower() == body.dayToReplace.strip().lower():
                    days[idx] = replacement
                    replaced = True
                    break
            if replaced:
                merged["days"] = days
                dumped = merged

    dumped["reviewStatus"] = "draft"
    offers_repo.save_meal_plan(str(dumped.get("week_summary") or ""), dumped, user_id=uid)
    if body.autoAddShopping:
        pantry_names = {inventory_repo.normalize_name_key(i["name"]) for i in inventory_repo.list_inventory(user_id=uid)}
        for shop_item in dumped.get("shopping_items") or []:
            if isinstance(shop_item, dict) and shop_item.get("item"):
                offers_repo.add_shopping_item(
                    str(shop_item["item"]),
                    user_id=uid,
                    store=str(shop_item.get("store") or "Beliebig"),
                    category=inventory_category_safe(str(shop_item.get("category") or "")),
                    pantry_names=pantry_names,
                )
    _notify_user_state_changed(uid, "planner")
    return {"ok": True}


@app.put("/api/meal-plan")
def api_meal_plan_save(body: MealPlanSaveBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    from server_helpers import sanitize_meal_slots

    uid = int(user["id"])
    structured = body.model_dump(exclude_none=True)
    if isinstance(structured.get("days"), list):
        for day_entry in structured["days"]:
            if isinstance(day_entry, dict) and isinstance(day_entry.get("slots"), list):
                day_entry["slots"] = sanitize_meal_slots(day_entry["slots"])
    if "shoppingSchedule" in structured:
        clean_sched = sanitize_shopping_schedule(structured.get("shoppingSchedule"))
        if clean_sched is not None:
            structured["shoppingSchedule"] = clean_sched
        else:
            structured.pop("shoppingSchedule", None)
    encoded = json.dumps(structured, ensure_ascii=False)
    if len(encoded.encode("utf-8")) > 1048576:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Wochenplan ist zu groß zum Speichern.")
    offers_repo.save_meal_plan(str(body.weekSummary or "")[:400], structured, user_id=uid)
    _notify_user_state_changed(uid, "planner")
    return {"ok": True}


@app.post("/api/shopping")
def api_shopping_create(body: ShoppingCreateBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    uid = int(user["id"])
    new_id = offers_repo.add_shopping_item(
        body.item,
        user_id=uid,
        store=body.store,
        category=inventory_category_safe(body.category),
        offer_store=body.offerStore,
        offer_product=body.offerProduct,
        offer_price=body.offerPrice,
        priority=body.priority.strip()[:16],
        note=body.note.strip()[:240],
        planned_buy_date=body.plannedBuyDate.strip()[:10],
        planned_buy_label=body.plannedBuyLabel.strip()[:48],
    )
    _notify_user_state_changed(uid, "shopping")
    return {"id": str(new_id) if new_id is not None else None}


@app.patch("/api/shopping/{item_id}")
def api_shopping_patch(item_id: str, body: ShoppingPatchBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    sid = _parse_id_or_400(item_id)
    uid = int(user["id"])
    if body.checked is not None:
        offers_repo.set_shopping_item_checked(sid, body.checked, user_id=uid)
    if body.store is not None or body.offerStore is not None or body.offerPrice is not None:
        offers_repo.update_shopping_item_offer(
            sid,
            user_id=uid,
            store=(body.store or body.offerStore or "Beliebig")[:48],
            offer_store=(body.offerStore or body.store or "")[:48],
            offer_product=(body.offerProduct or "")[:120],
            offer_price=float(body.offerPrice or 0.0),
        )
    _notify_user_state_changed(uid, "shopping")
    return {"ok": True}


@app.post("/api/shopping/apply-actions")
def api_shopping_apply_actions(body: ShoppingApplyActionsBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, int]:
    uid = int(user["id"])
    parsed: dict[int, dict[str, Any]] = {}
    for raw_id, spec in body.actions.items():
        if str(raw_id).isdigit() and isinstance(spec, dict):
            parsed[int(raw_id)] = spec
    res = apply_queued_shopping_actions(parsed, user_id=uid)
    _notify_user_state_changed(uid, "shopping")
    return res


@app.delete("/api/shopping")
def api_shopping_clear(checked_only: int = Query(1), user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    offers_repo.clear_shopping_list(user_id=uid, checked_only=bool(checked_only))
    _notify_user_state_changed(uid, "shopping")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Budget & Expenses
# ---------------------------------------------------------------------------


@app.put("/api/budget/limits")
def api_budget_limit_put(body: BudgetLimitBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    budget_repo.set_budget_limit(budget_category_to_db(body.category), body.monthlyLimit, user_id=uid)
    _notify_user_state_changed(uid, "budget")
    return {"ok": True}


@app.post("/api/expenses")
def api_expense_create(body: ExpenseCreateBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, str]:
    uid = int(user["id"])
    new_id = budget_repo.add_expense(
        body.amountEur,
        budget_category_to_db(body.budgetCategory),
        user_id=uid,
        source=body.source,
        note=body.note,
        spent_at=body.spentAt,
    )
    _notify_user_state_changed(uid, "budget")
    return {"id": str(new_id)}


@app.delete("/api/expenses/{expense_id}")
def api_expense_delete(expense_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    budget_repo.delete_expense(_parse_id_or_400(expense_id), user_id=uid)
    _notify_user_state_changed(uid, "budget")
    return {"ok": True}


@app.delete("/api/receipts/purge")
def api_receipts_purge(
    older_than_days: int = Query(90, ge=1, le=3650),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    uid = int(user["id"])
    cutoff = (date.today() - timedelta(days=int(older_than_days))).isoformat()
    removed = budget_repo.purge_old_receipts(cutoff, user_id=uid)
    if removed:
        _notify_user_state_changed(uid, "budget")
    return {"ok": True, "removed": removed}


@app.delete("/api/receipts/{receipt_id}")
def api_receipt_delete(receipt_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    budget_repo.delete_receipt(_parse_id_or_400(receipt_id), user_id=uid)
    _notify_user_state_changed(uid, "budget")
    return {"ok": True}


@app.delete("/api/cooked-recipes")
def api_cooked_recipes_clear(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    uid = int(user["id"])
    removed = budget_repo.clear_cooked_recipes(user_id=uid)
    if removed:
        _notify_user_state_changed(uid, "cooking")
    return {"ok": True, "removed": removed}


# ---------------------------------------------------------------------------
# Preferences, Equipment & Exclusions
# ---------------------------------------------------------------------------


@app.patch("/api/preferences")
def api_preferences_patch(body: PreferencesPatchBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    cur = preferences_repo.load_user_preferences(user_id=uid)
    updated = UserPreferences(
        diet=body.diet if body.diet is not None else cur.diet,
        cuisines=tuple(body.cuisines) if body.cuisines is not None else cur.cuisines,
        dislikes=body.dislikes if body.dislikes is not None else cur.dislikes,
        servings=max(1, min(12, int(body.servings))) if body.servings is not None else cur.servings,
        location_hint=body.locationHint if body.locationHint is not None else cur.location_hint,
        include_snacks_in_offers=body.includeSnacksInOffers if body.includeSnacksInOffers is not None else cur.include_snacks_in_offers,
        max_prep_minutes=max(10, min(240, int(body.maxPrepMinutes))) if body.maxPrepMinutes is not None else cur.max_prep_minutes,
        extra_notes=cur.extra_notes,
    )
    preferences_repo.save_user_preferences(updated, user_id=uid)
    if body.postalCode is not None:
        cleaned_plz = body.postalCode.strip()[:10]
        if cleaned_plz and not is_valid_postal_code(cleaned_plz):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Bitte eine gültige 5-stellige deutsche Postleitzahl eingeben.",
            )
        preferences_repo.set_pref("postal_code", cleaned_plz or config.DEFAULT_POSTAL_CODE, user_id=uid)
    if body.city is not None:
        preferences_repo.set_pref("city", body.city.strip()[:80], user_id=uid)
    if body.nearbyAreas is not None:
        preferences_repo.set_pref("nearby_areas", body.nearbyAreas.strip()[:160], user_id=uid)
    if body.radiusKm is not None:
        preferences_repo.set_pref("radius_km", str(max(1, min(25, int(body.radiusKm)))), user_id=uid)
    if body.aldiRegion is not None and body.aldiRegion.strip() in ("Aldi Süd", "Aldi Nord"):
        preferences_repo.set_pref("aldi_region", body.aldiRegion.strip(), user_id=uid)
    if body.reweMarketId is not None:
        raw_mid = body.reweMarketId.strip()
        if raw_mid and not sanitize_rewe_market_id(raw_mid):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Die REWE-Markt-ID darf nur aus 4 bis 10 Ziffern bestehen.",
            )
        preferences_repo.set_pref("rewe_market_id", sanitize_rewe_market_id(raw_mid), user_id=uid)
    if body.selectedStores is not None:
        cleaned_stores = sanitize_string_list(body.selectedStores, max_items=60, max_len=48)
        if cleaned_stores:
            preferences_repo.set_pref("selected_stores", json.dumps(cleaned_stores, ensure_ascii=False), user_id=uid)
    for raw_list, pref_key, limit in (
        (body.cookingStyles, "cooking_styles", 40),
        (body.dietaryTags, "dietary_tags", 40),
        (body.preferredFoods, "preferred_foods", 60),
        (body.customTags, "custom_tags", 40),
    ):
        if raw_list is not None:
            cleaned = sanitize_string_list(raw_list, max_items=limit, max_len=48)
            preferences_repo.set_pref(pref_key, json.dumps(cleaned, ensure_ascii=False), user_id=uid)
    if body.spiceLevel is not None and body.spiceLevel.strip() in SPICE_LEVELS:
        preferences_repo.set_pref("spice_level", body.spiceLevel.strip(), user_id=uid)
    if body.skillLevel is not None and body.skillLevel.strip() in SKILL_LEVELS:
        preferences_repo.set_pref("skill_level", body.skillLevel.strip(), user_id=uid)
    if body.weekendMaxPrepMinutes is not None:
        preferences_repo.set_pref(
            "weekend_max_prep_minutes",
            str(max(10, min(360, int(body.weekendMaxPrepMinutes)))),
            user_id=uid,
        )
    if body.planLeftovers is not None:
        preferences_repo.set_pref("plan_leftovers", "1" if body.planLeftovers else "0", user_id=uid)
    if body.defaultOpenShelfLifeDays is not None:
        preferences_repo.set_pref(
            "default_open_shelf_life_days",
            str(max(1, min(365, int(body.defaultOpenShelfLifeDays)))),
            user_id=uid,
        )
    if body.expiryWarningDays is not None:
        preferences_repo.set_pref(
            "expiry_warning_days",
            str(max(1, min(60, int(body.expiryWarningDays)))),
            user_id=uid,
        )
    if body.assumeBasicPantry is not None:
        preferences_repo.set_pref("assume_basic_pantry", "1" if body.assumeBasicPantry else "0", user_id=uid)
    if body.display is not None:
        clean_display = sanitize_display_preferences(body.display)
        if clean_display:
            encoded_display = json.dumps(clean_display, ensure_ascii=False)
            if len(encoded_display.encode("utf-8")) <= 8192:
                preferences_repo.set_pref("display_preferences", encoded_display, user_id=uid)
    if body.includeNonFoodInOffers is not None:
        preferences_repo.set_pref("include_non_food_in_offers", "1" if body.includeNonFoodInOffers else "0", user_id=uid)
    if body.photoMode is not None and body.photoMode.strip() in ("real_only", "all", "icons_only"):
        preferences_repo.set_pref("photo_mode", body.photoMode.strip(), user_id=uid)
    if body.mobileStartTab is not None and body.mobileStartTab.strip() in ("shopping", "inventory", "cook", "camera"):
        preferences_repo.set_pref("mobile_start_tab", body.mobileStartTab.strip(), user_id=uid)
    if body.defaultShoppingStore is not None:
        preferences_repo.set_pref("default_shopping_store", body.defaultShoppingStore.strip()[:48], user_id=uid)
    if body.adaptivePromptsEnabled is not None:
        preferences_repo.set_pref("adaptive_prompts_enabled", "1" if body.adaptivePromptsEnabled else "0", user_id=uid)
    if any(x is not None for x in (body.postalCode, body.city, body.nearbyAreas, body.aldiRegion)) and body.locationHint is None:
        plz_now = preferences_repo.get_pref("postal_code", config.DEFAULT_POSTAL_CODE, user_id=uid)
        city_now = preferences_repo.get_pref("city", config.DEFAULT_CITY, user_id=uid)
        nearby_now = preferences_repo.get_pref("nearby_areas", config.DEFAULT_NEARBY_AREAS, user_id=uid)
        aldi_now = preferences_repo.get_pref("aldi_region", detect_aldi_region(plz_now), user_id=uid)
        preferences_repo.set_pref("location_hint", format_location_hint(plz_now, city_now, nearby_now, aldi_now), user_id=uid)
    if body.recipeModel is not None or body.visionModel is not None or body.llmPowerProfile is not None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Lokale KI-Modelle und Systemparameter werden zentral mit sicheren Standardwerten verwaltet.",
        )
    if body.cookingRhythm is not None and body.cookingRhythm.strip() in VALID_COOKING_RHYTHMS:
        preferences_repo.set_pref("cooking_rhythm", body.cookingRhythm.strip(), user_id=uid)
    if body.containers is not None:
        clean_boxes = sanitize_containers(body.containers)
        encoded_boxes = json.dumps(clean_boxes, ensure_ascii=False)
        if len(encoded_boxes.encode("utf-8")) <= 8192:
            preferences_repo.set_pref("containers_json", encoded_boxes, user_id=uid)
    if body.storageProfile is not None:
        clean_storage = sanitize_storage_profile(body.storageProfile)
        preferences_repo.set_pref("storage_profile_json", json.dumps(clean_storage, ensure_ascii=False), user_id=uid)
    if body.stockUpStrategy is not None:
        clean_stock = sanitize_stock_up_strategy(body.stockUpStrategy)
        preferences_repo.set_pref("stock_up_strategy_json", json.dumps(clean_stock, ensure_ascii=False), user_id=uid)
    if body.monthlySavingsGoalEur is not None:
        preferences_repo.set_pref(
            "monthly_savings_goal_eur",
            str(round(max(0.0, min(5000.0, float(body.monthlySavingsGoalEur))), 2)),
            user_id=uid,
        )
    if body.eatingOutBaselineEur is not None:
        preferences_repo.set_pref(
            "eating_out_baseline_eur",
            str(round(max(1.0, min(200.0, float(body.eatingOutBaselineEur))), 2)),
            user_id=uid,
        )
    if body.customInventoryCategories is not None:
        cleaned_inv_cats = sanitize_string_list(body.customInventoryCategories, max_items=30, max_len=48)
        preferences_repo.set_pref("custom_inventory_categories", json.dumps(cleaned_inv_cats, ensure_ascii=False), user_id=uid)
    if body.customBudgetCategories is not None:
        cleaned_bud_cats = sanitize_string_list(body.customBudgetCategories, max_items=30, max_len=48)
        preferences_repo.set_pref("custom_budget_categories", json.dumps(cleaned_bud_cats, ensure_ascii=False), user_id=uid)
    if body.theme is not None and body.theme.strip() in ("bordeaux", "midnight", "forest", "light"):
        preferences_repo.set_pref("ui_theme", body.theme.strip(), user_id=uid)
    if body.onboardingCompleted is not None:
        preferences_repo.set_pref("onboarding_completed", "1" if body.onboardingCompleted else "0", user_id=uid)
    if body.favoriteDairyMilk is not None:
        cleaned_milk = sanitize_string_list(body.favoriteDairyMilk, max_items=30, max_len=60)
        preferences_repo.set_pref("favorite_dairy_milk", json.dumps(cleaned_milk, ensure_ascii=False), user_id=uid)
    if body.favoriteCheeses is not None:
        cleaned_cheese = sanitize_string_list(body.favoriteCheeses, max_items=30, max_len=60)
        preferences_repo.set_pref("favorite_cheeses", json.dumps(cleaned_cheese, ensure_ascii=False), user_id=uid)
    if body.occasionRules is not None:
        clean_occ: list[dict[str, Any]] = []
        for r in body.occasionRules[:40]:
            if not isinstance(r, dict) or not r.get("product") or not r.get("occasion"):
                continue
            occ_entry: dict[str, Any] = {
                "id": str(r.get("id") or "")[:64],
                "product": str(r.get("product") or "")[:64],
                "occasion": str(r.get("occasion") or "")[:80],
                "enabled": bool(r.get("enabled", True)),
            }
            cat = str(r.get("category") or "").strip()[:40]
            if cat:
                occ_entry["category"] = cat
            clean_occ.append(occ_entry)
        preferences_repo.set_pref("occasion_rules_json", json.dumps(clean_occ, ensure_ascii=False), user_id=uid)
    if body.dishwashingTolerance is not None and body.dishwashingTolerance.strip() in ("low_effort", "balanced", "any"):
        preferences_repo.set_pref("dishwashing_tolerance", body.dishwashingTolerance.strip(), user_id=uid)
    if body.nutritionFocus is not None and body.nutritionFocus.strip() in ("balanced", "high_protein", "veggie_rich", "low_carb", "budget_comfort"):
        preferences_repo.set_pref("nutrition_focus", body.nutritionFocus.strip(), user_id=uid)
    if body.morningHabit is not None and body.morningHabit.strip() in (
        "quick_sweet",
        "savory_protein",
        "porridge_oats",
        "savory_eggs",
        "coffee_only",
        "flexible",
    ):
        preferences_repo.set_pref("morning_habit", body.morningHabit.strip(), user_id=uid)
    if body.convenienceMode is not None and body.convenienceMode.strip() in ("busy_only", "always", "off"):
        preferences_repo.set_pref("convenience_mode", body.convenienceMode.strip(), user_id=uid)
    if body.strictBudgetEnforcement is not None:
        preferences_repo.set_pref("strict_budget_enforcement", "1" if body.strictBudgetEnforcement else "0", user_id=uid)
    if body.weeklyRepeatLimit is not None:
        preferences_repo.set_pref("weekly_repeat_limit", str(max(1, min(5, int(body.weeklyRepeatLimit)))), user_id=uid)
    if body.offerExclusions is not None:
        clean_oe = {
            "excludedGroups": sanitize_string_list(body.offerExclusions.get("excludedGroups") or [], max_items=25, max_len=40),
            "excludedKeywords": sanitize_string_list(body.offerExclusions.get("excludedKeywords") or [], max_items=80, max_len=48),
        }
        preferences_repo.set_pref("offer_exclusions_json", json.dumps(clean_oe, ensure_ascii=False), user_id=uid)
    if body.privacy is not None:
        raw_scope = str(body.privacy.get("defaultScope") or "household")
        clean_priv = {
            "localOnlyStrict": bool(body.privacy.get("localOnlyStrict", True)),
            "excludeExternalImageEnrichment": bool(body.privacy.get("excludeExternalImageEnrichment", False)),
            "maskAmountsInOverview": bool(body.privacy.get("maskAmountsInOverview", body.privacy.get("maskAmountsOnHome", False))),
            "maskAmountsOnHome": bool(body.privacy.get("maskAmountsOnHome", body.privacy.get("maskAmountsInOverview", False))),
            "hideNotesInBudget": bool(body.privacy.get("hideNotesInBudget", body.privacy.get("hideSensitiveNotes", False))),
            "hideSensitiveNotes": bool(body.privacy.get("hideSensitiveNotes", body.privacy.get("hideNotesInBudget", False))),
            "defaultScope": "private" if raw_scope == "private" else "household",
            "autoPurgeReceiptsDays": max(0, min(365, int(body.privacy.get("autoPurgeReceiptsDays") or 0))),
            "lowDeviceStorage": bool(body.privacy.get("lowDeviceStorage", True)),
        }
        preferences_repo.set_pref("privacy_json", json.dumps(clean_priv, ensure_ascii=False), user_id=uid)
    if body.expiryNotifications is not None:
        clean_notif = {
            "enabled": bool(body.expiryNotifications.get("enabled", False)),
            "notifyCritical": bool(body.expiryNotifications.get("notifyCritical", True)),
            "notifySoon": bool(body.expiryNotifications.get("notifySoon", True)),
            "notifyThaw": bool(body.expiryNotifications.get("notifyThaw", True)),
        }
        preferences_repo.set_pref("expiry_notifications_json", json.dumps(clean_notif, ensure_ascii=False), user_id=uid)
    if body.savingsLog is not None:
        clean_savings = [_normalize_savings_entry(e) for e in body.savingsLog[:500] if isinstance(e, dict)]
        encoded_savings = json.dumps(clean_savings, ensure_ascii=False)
        if len(encoded_savings.encode("utf-8")) <= 131072:
            preferences_repo.set_pref("savings_log_json", encoded_savings, user_id=uid)
    if body.stapleRules is not None:
        clean_staples = [_normalize_staple_rule(s) for s in body.stapleRules[:120] if isinstance(s, dict)]
        encoded_staples = json.dumps(clean_staples, ensure_ascii=False)
        if len(encoded_staples.encode("utf-8")) <= 65536:
            preferences_repo.set_pref("staple_rules_json", encoded_staples, user_id=uid)
    if body.mealPlanChat is not None:
        clean_chat = [_normalize_chat_message(m) for m in body.mealPlanChat[-40:] if isinstance(m, dict)]
        encoded_chat = json.dumps(clean_chat, ensure_ascii=False)
        if len(encoded_chat.encode("utf-8")) <= 131072:
            preferences_repo.set_pref("meal_plan_chat_json", encoded_chat, user_id=uid)
    if body.mealSlots is not None:
        clean_slots = [s for s in body.mealSlots[:12] if isinstance(s, dict)]
        encoded_slots = json.dumps(clean_slots, ensure_ascii=False)
        if len(encoded_slots.encode("utf-8")) <= 16384:
            preferences_repo.set_pref("meal_slots_json", encoded_slots, user_id=uid)
    if body.workSchedule is not None and isinstance(body.workSchedule, dict):
        encoded_ws = json.dumps(body.workSchedule, ensure_ascii=False)
        if len(encoded_ws.encode("utf-8")) <= 32768:
            preferences_repo.set_pref("work_schedule_json", encoded_ws, user_id=uid)
    if body.shoppingSchedule is not None:
        clean_ss = sanitize_shopping_schedule(body.shoppingSchedule)
        if clean_ss is not None:
            encoded_ss = json.dumps(clean_ss, ensure_ascii=False)
            if len(encoded_ss.encode("utf-8")) <= 8192:
                preferences_repo.set_pref("shopping_schedule_json", encoded_ss, user_id=uid)
    if body.favoriteDishes is not None:
        clean_favs = sanitize_favorite_dishes(body.favoriteDishes)
        encoded_favs = json.dumps(clean_favs, ensure_ascii=False)
        if len(encoded_favs.encode("utf-8")) <= 65536:
            preferences_repo.set_pref("favorite_dishes_json", encoded_favs, user_id=uid)
    if body.storePlaces is not None and isinstance(body.storePlaces, dict):
        encoded_sp = json.dumps(body.storePlaces, ensure_ascii=False)
        if len(encoded_sp.encode("utf-8")) <= 32768:
            preferences_repo.set_pref("store_places_json", encoded_sp, user_id=uid)
    if body.offersStaleAfterDays is not None:
        preferences_repo.set_pref(
            "offers_stale_after_days",
            str(max(1, min(30, int(body.offersStaleAfterDays)))),
            user_id=uid,
        )
    if body.defaultPlanDays is not None:
        preferences_repo.set_pref(
            "default_plan_days",
            str(max(1, min(14, int(body.defaultPlanDays)))),
            user_id=uid,
        )
    if body.inventoryView is not None:
        preferences_repo.set_pref("inventory_view", inventory_view_to_db(body.inventoryView), user_id=uid)
    _notify_user_state_changed(uid, "preferences")
    return {"ok": True}


# ---------------------------------------------------------------------------
# Kitchen Calendar, Batch Components, iCal Feed & Appliance Profiles
# ---------------------------------------------------------------------------


@app.put("/api/calendar/days/{date_iso}")
def api_calendar_day_put(
    date_iso: str,
    body: CalendarDayPutBody,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    uid = int(user["id"])
    try:
        saved = calendar_repo.upsert_calendar_day(date_iso, body.model_dump(), user_id=uid)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    _notify_user_state_changed(uid, "calendar")
    return saved


@app.delete("/api/calendar/days/{date_iso}")
def api_calendar_day_delete(date_iso: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    calendar_repo.delete_calendar_day(date_iso, user_id=uid)
    _notify_user_state_changed(uid, "calendar")
    return {"ok": True}


@app.post("/api/components")
def api_component_create(
    body: CookedComponentCreateBody,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    uid = int(user["id"])
    payload = body.model_dump(exclude_none=True)
    try:
        created = calendar_repo.create_cooked_component(payload, user_id=uid)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    _notify_user_state_changed(uid, "calendar")
    return created


@app.patch("/api/components/{component_id}")
def api_component_patch(
    component_id: str,
    body: CookedComponentPatchBody,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    uid = int(user["id"])
    updated = calendar_repo.update_cooked_component(
        _parse_id_or_400(component_id),
        body.model_dump(exclude_unset=True),
        user_id=uid,
    )
    _notify_user_state_changed(uid, "calendar")
    return {"ok": True, "component": updated}


@app.delete("/api/components/{component_id}")
def api_component_delete(component_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    calendar_repo.delete_cooked_component(_parse_id_or_400(component_id), user_id=uid)
    _notify_user_state_changed(uid, "calendar")
    return {"ok": True}


@app.get("/api/calendar/token")
def api_calendar_token_get(user: dict[str, Any] = Depends(require_user)) -> dict[str, str]:
    token = calendar_repo.get_or_create_feed_token(user_id=int(user["id"]))
    return {"token": token, "path": f"/api/calendar/feed/{token}.ics"}


@app.post("/api/calendar/token/rotate")
def api_calendar_token_rotate(user: dict[str, Any] = Depends(require_user)) -> dict[str, str]:
    token = calendar_repo.rotate_feed_token(user_id=int(user["id"]))
    return {"token": token, "path": f"/api/calendar/feed/{token}.ics"}


@app.get("/api/calendar/feed/{token}.ics")
def api_calendar_feed_ics(
    token: str,
    request: Request,
    scope: str = "all",
    alerts: int = 1,
    expiry: int = 1,
    cook_alerts: int = 0,
) -> Response:
    client_ip = _client_ip(request)
    allowed, retry_after = _ICAL_LIMITER.allow(client_ip)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Zu viele Kalender-Abrufe.",
            headers={"Retry-After": str(retry_after)},
        )
    uid = calendar_repo.resolve_user_id_by_feed_token(token)
    if uid is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Kalender-Link ungültig.")
    safe_scope = scope if scope in ("all", "shopping_thaw", "cooking_only") else "all"
    include_expiry = bool(expiry) and safe_scope != "cooking_only"
    wk = offers_repo.current_week_key(date.today())
    plan_row = serialize_meal_plan_row(offers_repo.get_latest_meal_plan(user_id=uid), week_key=wk)
    ics_body = render_ics_feed(
        calendar_days=calendar_repo.list_calendar_days(user_id=uid),
        components=calendar_repo.list_cooked_components(user_id=uid),
        meal_plan_days=plan_row.get("days") if isinstance(plan_row, dict) else [],
        scope=safe_scope,
        inventory_items=inventory_repo.list_inventory(user_id=uid) if include_expiry else None,
        include_alarms=bool(alerts),
        include_expiry=include_expiry,
        include_cook_alarms=bool(cook_alerts),
        today_iso=date.today().isoformat(),
    )
    return Response(
        content=ics_body,
        media_type="text/calendar; charset=utf-8",
        headers={
            "Cache-Control": "private, no-store",
            "Content-Disposition": 'inline; filename="sparkueche-kalender.ics"',
        },
    )


@app.post("/api/appliances/identify")
async def api_appliance_identify(
    request: Request,
    file: UploadFile = File(...),
    rotateDeg: int = Form(0),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    _enforce_llm_quota(user, "appliance", request)
    loaded = await _read_validated_images([file])
    raw_bytes = loaded[0][1]
    deg = normalize_quarter_turn(rotateDeg)
    if deg:
        try:
            raw_bytes = await run_in_threadpool(rotate_image_bytes, raw_bytes, deg)
        except Exception:
            pass
    uid = int(user["id"])
    eq_keys = list(preferences_repo.get_equipment_map(user_id=uid).keys())
    client = _make_llm_client(user)
    try:
        identified = await run_in_threadpool(client.identify_appliance, [raw_bytes], equipment_keys=eq_keys)
    except Exception as exc:
        logger.warning("Geräteerkennung lokal fehlgeschlagen für Benutzer %s", uid)
        _raise_for_llm_or_overload(
            exc,
            "Gerät konnte lokal nicht erkannt werden. Bitte Ollama prüfen oder kurz erneut versuchen.",
        )
    return {
        "name": identified.name or "Küchengerät",
        "category": identified.category or "Küchengerät",
        "brand": "",
        "equipmentKey": identified.equipment_key or "",
        "confidence": identified.confidence,
        "needsFollowup": identified.needs_followup,
        "summary": identified.summary or "",
        "specs": [
            {
                "key": s.key or f"spec_{idx}",
                "label": s.label,
                "value": f"{s.value} {s.unit}".strip() if s.unit and s.unit not in s.value else s.value,
                "estimated": s.estimated,
            }
            for idx, s in enumerate(identified.specs)
            if s.label and s.value
        ],
        "questions": [
            {
                "key": q.key or f"q_{idx}",
                "label": q.label,
                "unit": q.unit or "",
                "options": q.options,
                "estimatedValue": q.estimated_value,
                "helpText": q.help_text,
            }
            for idx, q in enumerate(identified.questions)
            if q.label
        ],
    }


@app.post("/api/appliances")
def api_appliance_create(body: ApplianceCreateBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    uid = int(user["id"])
    try:
        saved = calendar_repo.create_appliance(body.model_dump(), user_id=uid)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    if saved.get("equipmentKey"):
        preferences_repo.set_equipment_item(str(saved["equipmentKey"])[:80], True, user_id=uid)
    _notify_user_state_changed(uid, "equipment")
    return saved


@app.delete("/api/appliances/{appliance_id}")
def api_appliance_delete(appliance_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    calendar_repo.delete_appliance(_parse_id_or_400(appliance_id), user_id=uid)
    _notify_user_state_changed(uid, "equipment")
    return {"ok": True}


@app.put("/api/equipment")
def api_equipment_put(body: EquipmentPutBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    preferences_repo.set_equipment_item(body.name.strip()[:80], body.available, user_id=uid)
    _notify_user_state_changed(uid, "equipment")
    return {"ok": True}


@app.post("/api/exclusions")
def api_exclusion_create(body: ExclusionCreateBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, str]:
    mode = body.mode if body.mode in ("never", "snooze", "max_per_week") else "never"
    uid = int(user["id"])
    try:
        new_id = budget_repo.add_excluded_item(
            body.itemName,
            user_id=uid,
            mode=mode,
            snooze_until=body.snoozeUntil,
            max_per_week=body.maxPerWeek,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    if mode == "snooze":
        taste_repo.record_signal("ingredient_snoozed", body.itemName, user_id=uid)
    _notify_user_state_changed(uid, "preferences")
    return {"id": str(new_id)}


@app.post("/api/preferences/signals")
def api_preference_signal_create(
    body: TasteSignalBody,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    uid = int(user["id"])
    try:
        suggestions = taste_repo.record_signal(
            body.signalType,
            body.targetLabel,
            user_id=uid,
            numeric_value=body.numericValue,
            cuisine=body.cuisine,
            prep_minutes=body.prepMinutes,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"suggestions": suggestions}


@app.post("/api/preferences/suggestions/{suggestion_id}/respond")
def api_preference_suggestion_respond(
    suggestion_id: str,
    body: SuggestionRespondBody,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    uid = int(user["id"])
    sid = _parse_id_or_400(suggestion_id)
    try:
        res = taste_repo.respond_to_suggestion(sid, body.action, user_id=uid)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    _notify_user_state_changed(uid, "preferences")
    return res


@app.post("/api/preferences/signals/reset")
def api_preference_signals_reset(user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    taste_repo.reset_taste_memory(user_id=uid)
    _notify_user_state_changed(uid, "preferences")
    return {"ok": True}


@app.delete("/api/exclusions/{rule_id}")
def api_exclusion_delete(rule_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    uid = int(user["id"])
    budget_repo.delete_excluded_item(_parse_id_or_400(rule_id), user_id=uid)
    _notify_user_state_changed(uid, "preferences")
    return {"ok": True}


class ResetKeepInventoryBody(BaseModel):
    clearOffers: bool = False


@app.post("/api/state/reset-keep-inventory")
def api_state_reset_keep_inventory(
    body: ResetKeepInventoryBody | None = None,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    uid = int(user["id"])
    clear_offers = bool(body.clearOffers) if body is not None else False
    counts = budget_repo.reset_user_history_keep_inventory(uid, clear_offers=clear_offers, clear_taste=True)
    _notify_user_state_changed(uid, "state")
    return {"ok": True, "counts": counts}


@app.post("/api/admin/reset-keep-inventory")
def api_admin_reset_keep_inventory(
    body: ResetKeepInventoryBody | None = None,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    clear_offers = bool(body.clearOffers) if body is not None else False
    summary = budget_repo.reset_all_users_history_keep_inventory(clear_offers=clear_offers, clear_taste=True)
    for uid in summary.get("userIds") or [int(admin["id"])]:
        _notify_user_state_changed(int(uid), "state")
    return {"ok": True, **summary}


@app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
def api_not_found(rest: str):
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"API-Route nicht gefunden: /api/{rest}")


# ---------------------------------------------------------------------------
# Prebuilt React + Tailwind SPA Static Delivery
# ---------------------------------------------------------------------------


def _serve_confined_file(base_dir: Path, rel_path: str) -> Path | None:
    if not rel_path or rel_path.startswith("/") or "\x00" in rel_path:
        return None
    try:
        candidate = (base_dir / rel_path).resolve()
        candidate.relative_to(base_dir)
    except (OSError, ValueError):
        return None
    return candidate if candidate.is_file() else None


def _render_spa_index() -> HTMLResponse:
    index_file = FRONTEND_DIST / "index.html"
    if not index_file.is_file():
        return HTMLResponse(
            content="<h1>SparKüche Frontend fehlt</h1><p>frontend_dist/index.html wurde nicht gefunden.</p>",
            status_code=503,
        )
    html = inject_server_mode_meta(index_file.read_text(encoding="utf-8"))
    return HTMLResponse(content=html, headers={"Cache-Control": "no-cache"})


def _resolve_static_media_type(file_path: Path) -> str | None:
    suffix = file_path.suffix.lower()
    if suffix in {".js", ".mjs"}:
        return "application/javascript; charset=utf-8"
    if suffix == ".wasm":
        return "application/wasm"
    if suffix == ".gz":
        return "application/octet-stream"
    return None


@app.api_route("/{full_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
def serve_spa(full_path: str):
    cleaned = full_path.lstrip("/")
    if cleaned:
        static_file = _serve_confined_file(FRONTEND_DIST, cleaned)
        if static_file is not None and static_file.name != "index.html":
            cache = (
                "public, max-age=31536000, immutable"
                if cleaned.startswith("assets/")
                else ("public, max-age=86400" if cleaned.startswith("ocr/") else "no-cache")
            )
            return FileResponse(
                static_file,
                media_type=_resolve_static_media_type(static_file),
                headers={"Cache-Control": cache},
            )
        pwa_file = _serve_confined_file(PWA_FALLBACK_DIR, cleaned)
        if pwa_file is not None:
            return FileResponse(
                pwa_file,
                media_type=_resolve_static_media_type(pwa_file),
                headers={"Cache-Control": "no-cache"},
            )
    return _render_spa_index()
