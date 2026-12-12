"""SparKüche v2.0 — Einprozess-FastAPI-Server für das React/Tailwind-PWA-Frontend und lokale SQLite/Ollama-APIs.

Start (zwingend mit --workers 1, damit die In-Process-FIFO-Queue GPU-Aufträge seriell steuert):
    uvicorn server_app:app --host 127.0.0.1 --port 8502 --workers 1 --proxy-headers --forwarded-allow-ips=127.0.0.1
"""

from __future__ import annotations

import json
import logging
import os
import shutil
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote, urlparse

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from pydantic import BaseModel, Field

import config
from db import auth_repo, budget_repo, inbox_repo, inventory_repo, offers_repo, preferences_repo
from db.connection import init_db
from schemas import UserPreferences
from server_helpers import (
    MAX_UPLOAD_BYTES,
    MAX_UPLOAD_FILES,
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
    sanitize_queue_status,
    serialize_cooked_recipe_row,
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
from services.ingredient_icons import (
    detect_known_brands,
    load_photo_meta,
    resolve_ingredient_icon_key,
    save_photo_meta,
)
from services.llm_queue import get_available_ram_mb, get_llm_queue_status
from services.local_llm import LocalKitchenClient, fetch_ollama_health
from services.location import (
    detect_aldi_region,
    format_location_hint,
    is_valid_postal_code,
    lookup_postal_code,
    sanitize_rewe_market_id,
)
from services.net_safety import is_confined_data_image_path
from services.offers.engine import fetch_weekly_offers
from services.product_images import (
    download_and_cache_product_image,
    enrich_missing_images,
    save_uploaded_product_icon,
    search_product_photo_candidates,
    user_image_dir,
)
from services.prompts import build_meal_plan_prompt, build_rescue_prompt
from services.recipe_verifier import search_grounded_recipes
from services.shopping_replan import apply_queued_shopping_actions

logger = logging.getLogger("sparkueche.server")

SESSION_COOKIE_NAME = "sk_session"
FRONTEND_DIST = (config.BASE_DIR / "frontend_dist").resolve()
PWA_FALLBACK_DIR = (config.BASE_DIR / "deploy_configs" / "pwa").resolve()
_AUTH_LIMITER = SlidingWindowRateLimiter(max_requests=20, window_seconds=300.0)


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    init_db()
    inventory_repo.refresh_freshness_statuses()
    yield


app = FastAPI(title="SparKüche", docs_url=None, redoc_url=None, openapi_url=None, lifespan=_lifespan)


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

    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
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


def _enforce_auth_rate_limit(request: Request) -> None:
    peer = request.client.host if request.client else ""
    ip = resolve_client_ip(peer, request.headers.get("x-forwarded-for", ""))
    allowed, retry_after = _AUTH_LIMITER.allow(ip)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Zu viele Anmeldeversuche. Bitte in ca. {retry_after} Sekunden erneut versuchen.",
            headers={"Retry-After": str(retry_after)},
        )


def _public_user_dto(user: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": int(user["id"]),
        "username": str(user["username"]),
        "displayName": str(user.get("display_name") or user["username"]),
        "role": str(user["role"]),
        "isActive": bool(user.get("is_active", True)),
        "createdAt": str(user.get("created_at") or ""),
    }


def require_user(request: Request) -> dict[str, Any]:
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    user = auth_repo.get_user_by_session_token(token)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Bitte melde dich an.")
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
    return loaded


def _make_llm_client(user: dict[str, Any]) -> LocalKitchenClient:
    uid = int(user["id"])
    recipe_model = preferences_repo.get_pref("recipe_model", config.get_default_recipe_model(), user_id=uid)
    vision_model = preferences_repo.get_pref("vision_model", config.get_default_vision_model(), user_id=uid)
    return LocalKitchenClient(
        recipe_model=recipe_model,
        vision_model=vision_model,
        user_label=str(user["username"]),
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
    recipe_model = preferences_repo.get_pref("recipe_model", config.get_default_recipe_model(), user_id=uid)
    vision_model = preferences_repo.get_pref("vision_model", config.get_default_vision_model(), user_id=uid)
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

    offers = []
    for row in offers_repo.list_offers():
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

    wk = offers_repo.current_week_key()
    planned = [serialize_planned_recipe_row(r) for r in budget_repo.list_planned_recipes(user_id=uid)]
    cooked = [serialize_cooked_recipe_row(r) for r in budget_repo.list_cooked_recipes(user_id=uid)]

    return {
        "inventory": inventory,
        "inventoryView": inv_view,
        "inbox": [serialize_inbox_row(r) for r in inbox_repo.list_inbox(user_id=uid)],
        "offers": offers,
        "plannedRecipes": planned,
        "cookedRecipes": cooked,
        "activeCookRecipeId": planned[0]["id"] if planned else None,
        "checkedCookSteps": {},
        "mealPlan": serialize_meal_plan_row(offers_repo.get_latest_meal_plan(user_id=uid), week_key=wk),
        "shoppingList": shopping_list,
        "budgetLimits": budget_limits,
        "expenses": _list_recent_expenses(uid),
        "receipts": [serialize_receipt_row(r) for r in budget_repo.list_receipts_for_month(None, user_id=uid, limit=60)],
        "excludedRules": [serialize_excluded_row(r) for r in budget_repo.list_excluded_items(user_id=uid)],
        "equipment": preferences_repo.get_equipment_map(user_id=uid),
        "preferences": {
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
            "recipeModel": config.ensure_ollama_prefix(recipe_model),
            "visionModel": config.ensure_ollama_prefix(vision_model),
        },
        "replanNotice": None,
    }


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
    currentPassword: str
    newPassword: str


class CreateUserBody(BaseModel):
    username: str
    password: str
    displayName: str = ""
    role: str = "member"


class ToggleActiveBody(BaseModel):
    isActive: bool


class ResetPasswordBody(BaseModel):
    newPassword: str


class InventoryCreateBody(BaseModel):
    name: str
    quantity: float = 1.0
    amount: str = ""
    category: str = "Trocken & Konserven"
    status: str | None = None
    shelfLifeDays: int = 14
    expiresAt: str = ""


class InventoryPatchBody(BaseModel):
    name: str | None = None
    quantity: float | None = None
    amount: str | None = None
    category: str | None = None
    status: str | None = None
    shelfLifeDays: int | None = None
    expiresAt: str | None = None


class PhotoPickBody(BaseModel):
    imageUrl: str


class InboxCommitBody(BaseModel):
    items: list[dict[str, Any]] | None = None
    offers: list[dict[str, Any]] | None = None
    sourceLabel: str | None = None
    cookingTotalEur: float | None = None
    snacksTotalEur: float | None = None
    otherFoodTotalEur: float | None = None
    excludedNote: str | None = None


class RescueBody(BaseModel):
    wish: str = ""


class FollowupBody(BaseModel):
    recipeContext: str
    question: str


class PlanRecipeBody(BaseModel):
    cookDate: str = ""
    priority: str = "normal"
    recipe: dict[str, Any]


class OfferFetchBody(BaseModel):
    stores: list[str] | None = None
    includeSnacks: bool | None = None
    includeNonFood: bool | None = None


class ImageEnrichBody(BaseModel):
    scope: str = "all"
    limit: int = 24


class OfferCreateBody(BaseModel):
    store: str
    product: str
    price: float
    unit: str = ""
    basePrice: str = ""
    validUntil: str = ""
    offerCategory: str = "Kochen"
    weekKey: str = ""


class MealPlanGenerateBody(BaseModel):
    dayToReplace: str = ""


class ShoppingCreateBody(BaseModel):
    item: str
    store: str = "Beliebig"
    category: str = "Trocken & Konserven"
    offerStore: str = ""
    offerProduct: str = ""
    offerPrice: float = 0.0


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
    dislikes: str | None = None
    servings: int | None = None
    maxPrepMinutes: int | None = None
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
    inventoryView: str | None = None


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
def api_health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/auth/me")
def api_auth_me(request: Request) -> dict[str, Any]:
    needs_setup = not auth_repo.has_any_users()
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    user = auth_repo.get_user_by_session_token(token) if (token and not needs_setup) else None
    return {"needsSetup": needs_setup, "user": _public_user_dto(user) if user else None}


@app.post("/api/auth/setup")
def api_auth_setup(body: SetupBody, request: Request, response: Response) -> dict[str, Any]:
    _enforce_auth_rate_limit(request)
    try:
        user = auth_repo.create_initial_admin(body.username, body.password, display_name=body.displayName)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    token = auth_repo.create_session(int(user["id"]))
    _set_session_cookie(response, request, token)
    return {"user": _public_user_dto(user)}


@app.post("/api/auth/login")
def api_auth_login(body: LoginBody, request: Request, response: Response) -> dict[str, Any]:
    _enforce_auth_rate_limit(request)
    user, err = auth_repo.authenticate_user(body.username, body.password)
    if not user:
        code = status.HTTP_429_TOO_MANY_REQUESTS if "gesperrt" in err or "Minute" in err else status.HTTP_401_UNAUTHORIZED
        raise HTTPException(status_code=code, detail=err)
    token = auth_repo.create_session(int(user["id"]))
    _set_session_cookie(response, request, token)
    return {"user": _public_user_dto(user)}


@app.post("/api/auth/logout")
def api_auth_logout(request: Request, response: Response) -> dict[str, bool]:
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    if token:
        auth_repo.revoke_session(token)
    _clear_session_cookie(response, request)
    return {"ok": True}


@app.post("/api/auth/change-password")
def api_change_password(
    body: ChangePasswordBody,
    request: Request,
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, bool]:
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    try:
        auth_repo.change_own_password(int(user["id"]), body.currentPassword, body.newPassword, keep_token=token)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"ok": True}


# ---------------------------------------------------------------------------
# Admin User Management
# ---------------------------------------------------------------------------


@app.get("/api/admin/users")
def api_admin_list_users(admin: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
    users = auth_repo.list_users(int(admin["id"]))
    return {"users": [_public_user_dto(u) for u in users]}


@app.post("/api/admin/users")
def api_admin_create_user(body: CreateUserBody, admin: dict[str, Any] = Depends(require_admin)) -> dict[str, Any]:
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
    return {"user": _public_user_dto(created)}


@app.patch("/api/admin/users/{target_id}/active")
def api_admin_toggle_active(
    target_id: str,
    body: ToggleActiveBody,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, bool]:
    uid = _parse_id_or_400(target_id)
    try:
        auth_repo.set_user_active(int(admin["id"]), uid, body.isActive)
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"ok": True}


@app.post("/api/admin/users/{target_id}/reset-password")
def api_admin_reset_password(
    target_id: str,
    body: ResetPasswordBody,
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, bool]:
    uid = _parse_id_or_400(target_id)
    try:
        auth_repo.reset_password(int(admin["id"]), uid, body.newPassword)
    except (ValueError, PermissionError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"ok": True}


# ---------------------------------------------------------------------------
# Bootstrap State, Queue & Authenticated Media
# ---------------------------------------------------------------------------


@app.get("/api/state")
def api_get_state(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    return _build_app_state(int(user["id"]))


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
async def api_system_status(user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    ollama = await run_in_threadpool(fetch_ollama_health)
    usage = shutil.disk_usage(config.BASE_DIR)
    return {
        "ollamaReachable": bool(ollama.get("reachable")),
        "models": list(ollama.get("models") or []),
        "runningModels": list(ollama.get("running") or []),
        "ramAvailableMb": get_available_ram_mb(),
        "diskFreeGb": round(usage.free / (1024**3), 1),
        "queue": sanitize_queue_status(
            get_llm_queue_status(),
            viewer_username=str(user["username"]),
            is_admin=user.get("role") == "admin",
        ),
    }


# ---------------------------------------------------------------------------
# Inventory Routes
# ---------------------------------------------------------------------------


@app.post("/api/inventory")
def api_inventory_create(body: InventoryCreateBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    uid = int(user["id"])
    try:
        new_id = inventory_repo.add_inventory_item(
            body.name,
            user_id=uid,
            quantity=body.quantity,
            amount=body.amount,
            category=inventory_category_safe(body.category),
            status=urgency_to_db(body.status) if body.status else None,
            shelf_life_days=body.shelfLifeDays,
            expires_at=body.expiresAt,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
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
    inventory_repo.update_inventory_item(iid, fields, user_id=int(user["id"]))
    return {"ok": True}


@app.delete("/api/inventory/{item_id}")
def api_inventory_delete(item_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    inventory_repo.delete_inventory_item(_parse_id_or_400(item_id), user_id=int(user["id"]))
    return {"ok": True}


@app.post("/api/inventory/{item_id}/consume")
def api_inventory_consume(item_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    changed = inventory_repo.consume_one_unit(_parse_id_or_400(item_id), user_id=int(user["id"]))
    return {"ok": changed}


@app.post("/api/inventory/{item_id}/open")
def api_inventory_open(item_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    inventory_repo.mark_item_opened(_parse_id_or_400(item_id), user_id=int(user["id"]))
    return {"ok": True}


@app.post("/api/inventory/cleanup")
def api_inventory_cleanup(user: dict[str, Any] = Depends(require_user)) -> dict[str, int]:
    return inventory_repo.apply_inventory_cleanup(user_id=int(user["id"]))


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
    return {"ok": True}


@app.get("/api/inventory/{item_id}/photo-candidates")
async def api_inventory_photo_candidates(
    item_id: str,
    q: str = Query("", max_length=160),
    packaging: str = Query("", max_length=32),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    iid = _parse_id_or_400(item_id)
    uid = int(user["id"])
    target = next((it for it in inventory_repo.list_inventory(user_id=uid) if int(it["id"]) == iid), None)
    if not target:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Artikel nicht gefunden.")
    query = q.strip() or str(target["name"])
    candidates = await run_in_threadpool(lambda: search_product_photo_candidates(query, packaging=packaging))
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
    rel_path = await run_in_threadpool(save_uploaded_product_icon, str(target["name"]), raw_bytes, user_id=uid)
    inventory_repo.update_inventory_item(iid, {"image_url": rel_path}, user_id=uid)
    img_dir = user_image_dir(uid)
    meta = load_photo_meta(icon_dir=img_dir)
    meta[str(target["name"]).strip().lower()] = {"path": Path(rel_path).name, "verified": True}
    save_photo_meta(meta, icon_dir=img_dir)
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
    rel_path: str | None = None
    if chosen.startswith("/api/media?"):
        qs = parse_qs(urlparse(chosen).query)
        local_candidate = (qs.get("path") or [""])[0].strip()
        if local_candidate and is_confined_data_image_path(local_candidate, user_id=uid):
            rel_path = local_candidate
    elif chosen.startswith("data/") and is_confined_data_image_path(chosen, user_id=uid):
        rel_path = chosen
    else:
        rel_path = await run_in_threadpool(download_and_cache_product_image, str(target["name"]), chosen, user_id=uid)
    if not rel_path:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Bild konnte nicht sicher geladen werden.")
    inventory_repo.update_inventory_item(iid, {"image_url": rel_path}, user_id=uid)
    img_dir = user_image_dir(uid)
    meta = load_photo_meta(icon_dir=img_dir)
    meta[str(target["name"]).strip().lower()] = {"path": Path(rel_path).name, "verified": True}
    save_photo_meta(meta, icon_dir=img_dir)
    return {"customImageDataUrl": f"/api/media?path={quote(rel_path, safe='/')}"}


# ---------------------------------------------------------------------------
# Vision Scans & Staging Inbox
# ---------------------------------------------------------------------------


@app.post("/api/scans/{scan_type}")
async def api_run_scan(
    scan_type: str,
    files: list[UploadFile] = File(...),
    store: str = Form("Penny"),
    user: dict[str, Any] = Depends(require_user),
) -> dict[str, Any]:
    if scan_type not in ("receipt", "product", "flyer"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Ungültiger Scan-Typ.")
    loaded = await _read_validated_images(files)
    raw_images = [blob for _, blob in loaded]
    first_name = loaded[0][0]
    suffix = f" (+{len(loaded) - 1} weitere)" if len(loaded) > 1 else ""
    uid = int(user["id"])
    client = _make_llm_client(user)

    try:
        if scan_type == "receipt":
            result = await run_in_threadpool(client.scan_receipt, raw_images)
            label = (getattr(result, "source_label", "") or getattr(result, "store", "") or f"{first_name}{suffix}").strip()
            entry_id = inbox_repo.enqueue_scan(
                "receipt",
                label,
                result.model_dump(),
                user_id=uid,
                cooking_total_eur=float(getattr(result, "cooking_total_eur", 0.0) or 0.0),
                snacks_total_eur=float(getattr(result, "snacks_total_eur", 0.0) or 0.0),
                other_food_total_eur=float(getattr(result, "other_food_total_eur", 0.0) or 0.0),
                excluded_note=str(getattr(result, "excluded_note", "") or ""),
            )
        elif scan_type == "product":
            result = await run_in_threadpool(client.scan_products, raw_images)
            entry_id = inbox_repo.enqueue_scan(
                "product",
                f"Produktfoto · {first_name}{suffix}",
                result.model_dump(),
                user_id=uid,
                excluded_note=str(getattr(result, "notes", "") or ""),
            )
        else:
            clean_store = (store or "Penny").strip()[:40] or "Penny"
            result = await run_in_threadpool(client.scan_flyer, raw_images, clean_store)
            entry_id = inbox_repo.enqueue_scan(
                "flyer",
                f"Prospekt {clean_store} · {first_name}{suffix}",
                result.model_dump(),
                user_id=uid,
            )
    except Exception as exc:
        logger.warning("Scan %s fehlgeschlagen: %s", scan_type, exc)
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    return {"id": str(entry_id)}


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
                "offer_category": o.get("offerCategory") if "offerCategory" in o else o.get("offer_category") or "Kochen",
            }
            for o in raw_offers
            if isinstance(o, dict) and o.get("product")
        ]
        offers_repo.save_offers(normalized)
    else:
        raw_items = body.items if (body and body.items is not None) else (payload.get("items") or [])
        archived_items: list[dict[str, Any]] = []
        for it in raw_items:
            if not isinstance(it, dict) or not str(it.get("name") or "").strip():
                continue
            amt = str(it.get("amount") or "")
            if it.get("isOpened") or it.get("is_opened"):
                amt = inventory_repo.normalize_amount_with_fill_tag(amt, "¾ voll")
            days = int(it.get("shelfLifeDays") if "shelfLifeDays" in it else it.get("shelf_life_days") or 14)
            inventory_repo.add_inventory_item(
                str(it["name"]),
                user_id=uid,
                quantity=float(it.get("quantity") or 1.0),
                amount=amt,
                category=inventory_category_safe(str(it.get("category") or "")),
                shelf_life_days=days,
            )
            archived_items.append(
                {
                    "name": str(it["name"]),
                    "quantity": float(it.get("quantity") or 1.0),
                    "amount": amt,
                    "price_eur": float(it.get("priceEur") if "priceEur" in it else it.get("price_eur") or 0.0),
                }
            )
        if scan_type == "receipt":
            c_tot = float(body.cookingTotalEur if (body and body.cookingTotalEur is not None) else entry.get("cooking_total_eur") or 0.0)
            s_tot = float(body.snacksTotalEur if (body and body.snacksTotalEur is not None) else entry.get("snacks_total_eur") or 0.0)
            o_tot = float(body.otherFoodTotalEur if (body and body.otherFoodTotalEur is not None) else entry.get("other_food_total_eur") or 0.0)
            excl = str(body.excludedNote if (body and body.excludedNote is not None) else entry.get("excluded_note") or "")
            today_iso = date.today().isoformat()
            budget_repo.archive_receipt(
                source_label,
                archived_items,
                user_id=uid,
                cooking_total_eur=c_tot,
                snacks_total_eur=s_tot,
                other_food_total_eur=o_tot,
                excluded_note=excl,
                scanned_at=today_iso,
            )
            if c_tot > 0:
                budget_repo.add_expense(c_tot, budget_category_to_db("Kochen & Grundnahrungsmittel"), user_id=uid, source=source_label, note="Übernommen aus Bon-Scan", spent_at=today_iso)
            if s_tot > 0:
                budget_repo.add_expense(s_tot, budget_category_to_db("Snacks, Süßes & Getränke"), user_id=uid, source=source_label, note="Übernommen aus Bon-Scan", spent_at=today_iso)
            if o_tot > 0:
                budget_repo.add_expense(o_tot, budget_category_to_db("Auswärts / Bäcker / Sonstiges"), user_id=uid, source=source_label, note="Übernommen aus Bon-Scan", spent_at=today_iso)

    inbox_repo.delete_inbox_entry(eid, user_id=uid)
    return {"ok": True}


@app.delete("/api/inbox/{entry_id}")
def api_inbox_delete(entry_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    inbox_repo.delete_inbox_entry(_parse_id_or_400(entry_id), user_id=int(user["id"]))
    return {"ok": True}


# ---------------------------------------------------------------------------
# Recipes & Cooking
# ---------------------------------------------------------------------------


@app.post("/api/recipes/rescue")
async def api_recipes_rescue(body: RescueBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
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
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    dumped = result.model_dump()
    recipes = [
        serialize_recipe_card(r, fallback_id=f"llm-{idx}")
        for idx, r in enumerate(dumped.get("recipes") or [])
    ]
    return {
        "recipes": recipes,
        "twoMealCombo": list(dumped.get("two_meal_combo") or []),
        "comboExplanation": str(dumped.get("combo_explanation") or ""),
    }


@app.post("/api/recipes/followup")
async def api_recipes_followup(body: FollowupBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, str]:
    if not body.question.strip():
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Bitte eine Frage eingeben.")
    client = _make_llm_client(user)
    try:
        answer = await run_in_threadpool(client.ask_cooking_followup, body.recipeContext[:4000], body.question[:500])
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    return {"answer": answer}


@app.get("/api/recipes/verify")
async def api_recipes_verify(q: str = Query(..., min_length=2, max_length=160), _user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    hits = await run_in_threadpool(search_grounded_recipes, q)
    return {
        "results": [
            {"title": h.title, "url": h.url, "snippet": h.snippet, "engine": h.engine}
            for h in hits
        ]
    }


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
    new_id = budget_repo.save_planned_recipe(
        db_recipe,
        user_id=int(user["id"]),
        cook_date=body.cookDate[:10] if body.cookDate else date.today().isoformat(),
        priority="hoch" if body.priority == "hoch" else "normal",
    )
    return {"id": str(new_id)}


@app.delete("/api/planned-recipes/{recipe_id}")
def api_planned_delete(recipe_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    budget_repo.delete_planned_recipe(_parse_id_or_400(recipe_id), user_id=int(user["id"]))
    return {"ok": True}


@app.post("/api/planned-recipes/{recipe_id}/cooked")
def api_planned_cooked(recipe_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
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
    budget_repo.delete_planned_recipe(rid, user_id=uid)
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
    scope = body.scope if body.scope in ("offers", "inventory", "all") else "all"
    limit = max(1, min(40, int(body.limit)))
    return await run_in_threadpool(enrich_missing_images, scope, user_id=int(user["id"]), limit=limit)


@app.post("/api/offers/fetch")
async def api_offers_fetch(body: OfferFetchBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    uid = int(user["id"])
    prefs = preferences_repo.load_user_preferences(user_id=uid)
    include_snacks = prefs.include_snacks_in_offers if body.includeSnacks is None else bool(body.includeSnacks)
    saved_non_food = preferences_repo.get_pref("include_non_food_in_offers", "1", user_id=uid) != "0"
    include_non_food = saved_non_food if body.includeNonFood is None else bool(body.includeNonFood)
    postal_code = preferences_repo.get_pref("postal_code", config.DEFAULT_POSTAL_CODE, user_id=uid)
    city = preferences_repo.get_pref("city", config.DEFAULT_CITY, user_id=uid)
    rewe_market_id = sanitize_rewe_market_id(preferences_repo.get_pref("rewe_market_id", config.DEFAULT_REWE_MARKET_ID, user_id=uid))
    target_stores = body.stores
    if not target_stores:
        raw_stores = preferences_repo.get_pref("selected_stores", "", user_id=uid)
        if raw_stores:
            try:
                parsed = json.loads(raw_stores)
                if isinstance(parsed, list):
                    target_stores = [str(s).strip()[:48] for s in parsed if str(s).strip()]
            except ValueError:
                target_stores = None
    summary = await run_in_threadpool(
        fetch_weekly_offers,
        target_stores,
        include_snacks=include_snacks,
        include_non_food=include_non_food,
        location_hint=prefs.location_hint,
        postal_code=postal_code,
        city=city,
        rewe_market_id=rewe_market_id or config.DEFAULT_REWE_MARKET_ID,
    )
    return summary


@app.post("/api/offers")
def api_offers_create(body: OfferCreateBody, _user: dict[str, Any] = Depends(require_user)) -> dict[str, int]:
    saved = offers_repo.save_offers(
        [
            {
                "store": body.store,
                "product": body.product,
                "price": body.price,
                "unit": body.unit,
                "base_price": body.basePrice,
                "valid_until": body.validUntil,
                "offer_category": body.offerCategory,
            }
        ],
        week_key=body.weekKey or None,
    )
    return {"saved": saved}


@app.delete("/api/offers/{offer_id}")
def api_offers_delete(offer_id: str, _user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    offers_repo.delete_offer(_parse_id_or_400(offer_id))
    return {"ok": True}


@app.delete("/api/offers")
def api_offers_clear(store: str = Query("Alle"), _user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    offers_repo.clear_offers(store=None if store == "Alle" else store)
    return {"ok": True}


# ---------------------------------------------------------------------------
# Meal Plan & Shopping List
# ---------------------------------------------------------------------------


@app.post("/api/meal-plan/generate")
async def api_meal_plan_generate(body: MealPlanGenerateBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    uid = int(user["id"])
    today = date.today()
    ym = f"{today.year:04d}-{today.month:02d}"
    cooking_cat = budget_category_to_db("Kochen & Grundnahrungsmittel")
    limits = budget_repo.get_budget_limits(user_id=uid)
    spent = sum(float(e["amount_eur"]) for e in budget_repo.list_expenses_for_month(ym, user_id=uid) if e["budget_category"] == cooking_cat)
    pacing = budget_repo.calculate_budget_pacing(limits.get(cooking_cat, 220.0), spent, today=today, year_month=ym)
    prefs = preferences_repo.load_user_preferences(user_id=uid)
    prompt = build_meal_plan_prompt(
        inventory_repo.list_inventory(user_id=uid),
        offers_repo.list_offers(),
        pacing,
        prefs,
        preferences_repo.get_equipment_map(user_id=uid),
        budget_repo.list_excluded_items(user_id=uid),
        day_to_replace=body.dayToReplace.strip()[:30],
    )
    client = _make_llm_client(user)
    try:
        result = await run_in_threadpool(client.generate_meal_plan, prompt, single_day=bool(body.dayToReplace.strip()))
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    dumped = result.model_dump()
    dumped["week_key"] = offers_repo.current_week_key(today)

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

    offers_repo.save_meal_plan(str(dumped.get("week_summary") or ""), dumped, user_id=uid)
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
    return {"ok": True}


@app.post("/api/shopping")
def api_shopping_create(body: ShoppingCreateBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, Any]:
    new_id = offers_repo.add_shopping_item(
        body.item,
        user_id=int(user["id"]),
        store=body.store,
        category=inventory_category_safe(body.category),
        offer_store=body.offerStore,
        offer_product=body.offerProduct,
        offer_price=body.offerPrice,
    )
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
    return {"ok": True}


@app.post("/api/shopping/apply-actions")
def api_shopping_apply_actions(body: ShoppingApplyActionsBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, int]:
    parsed: dict[int, dict[str, Any]] = {}
    for raw_id, spec in body.actions.items():
        if str(raw_id).isdigit() and isinstance(spec, dict):
            parsed[int(raw_id)] = spec
    return apply_queued_shopping_actions(parsed, user_id=int(user["id"]))


@app.delete("/api/shopping")
def api_shopping_clear(checked_only: int = Query(1), user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    offers_repo.clear_shopping_list(user_id=int(user["id"]), checked_only=bool(checked_only))
    return {"ok": True}


# ---------------------------------------------------------------------------
# Budget & Expenses
# ---------------------------------------------------------------------------


@app.put("/api/budget/limits")
def api_budget_limit_put(body: BudgetLimitBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    budget_repo.set_budget_limit(budget_category_to_db(body.category), body.monthlyLimit, user_id=int(user["id"]))
    return {"ok": True}


@app.post("/api/expenses")
def api_expense_create(body: ExpenseCreateBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, str]:
    new_id = budget_repo.add_expense(
        body.amountEur,
        budget_category_to_db(body.budgetCategory),
        user_id=int(user["id"]),
        source=body.source,
        note=body.note,
        spent_at=body.spentAt,
    )
    return {"id": str(new_id)}


@app.delete("/api/expenses/{expense_id}")
def api_expense_delete(expense_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    budget_repo.delete_expense(_parse_id_or_400(expense_id), user_id=int(user["id"]))
    return {"ok": True}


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
        cleaned_stores: list[str] = []
        seen_low: set[str] = set()
        for entry in body.selectedStores[:24]:
            label = str(entry).strip()[:48]
            if label and label.lower() not in seen_low:
                seen_low.add(label.lower())
                cleaned_stores.append(label)
        if cleaned_stores:
            preferences_repo.set_pref("selected_stores", json.dumps(cleaned_stores, ensure_ascii=False), user_id=uid)
    if body.includeNonFoodInOffers is not None:
        preferences_repo.set_pref("include_non_food_in_offers", "1" if body.includeNonFoodInOffers else "0", user_id=uid)
    if any(x is not None for x in (body.postalCode, body.city, body.nearbyAreas, body.aldiRegion)) and body.locationHint is None:
        plz_now = preferences_repo.get_pref("postal_code", config.DEFAULT_POSTAL_CODE, user_id=uid)
        city_now = preferences_repo.get_pref("city", config.DEFAULT_CITY, user_id=uid)
        nearby_now = preferences_repo.get_pref("nearby_areas", config.DEFAULT_NEARBY_AREAS, user_id=uid)
        aldi_now = preferences_repo.get_pref("aldi_region", detect_aldi_region(plz_now), user_id=uid)
        preferences_repo.set_pref("location_hint", format_location_hint(plz_now, city_now, nearby_now, aldi_now), user_id=uid)
    if body.recipeModel is not None:
        preferences_repo.set_pref("recipe_model", config.ensure_ollama_prefix(body.recipeModel), user_id=uid)
    if body.visionModel is not None:
        preferences_repo.set_pref("vision_model", config.ensure_ollama_prefix(body.visionModel), user_id=uid)
    if body.inventoryView is not None:
        preferences_repo.set_pref("inventory_view", inventory_view_to_db(body.inventoryView), user_id=uid)
    return {"ok": True}


@app.put("/api/equipment")
def api_equipment_put(body: EquipmentPutBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    preferences_repo.set_equipment_item(body.name.strip()[:80], body.available, user_id=int(user["id"]))
    return {"ok": True}


@app.post("/api/exclusions")
def api_exclusion_create(body: ExclusionCreateBody, user: dict[str, Any] = Depends(require_user)) -> dict[str, str]:
    mode = body.mode if body.mode in ("never", "snooze", "max_per_week") else "never"
    try:
        new_id = budget_repo.add_excluded_item(
            body.itemName,
            user_id=int(user["id"]),
            mode=mode,
            snooze_until=body.snoozeUntil,
            max_per_week=body.maxPerWeek,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return {"id": str(new_id)}


@app.delete("/api/exclusions/{rule_id}")
def api_exclusion_delete(rule_id: str, user: dict[str, Any] = Depends(require_user)) -> dict[str, bool]:
    budget_repo.delete_excluded_item(_parse_id_or_400(rule_id), user_id=int(user["id"]))
    return {"ok": True}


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


@app.get("/{full_path:path}", include_in_schema=False)
def serve_spa(full_path: str):
    cleaned = full_path.lstrip("/")
    if cleaned:
        static_file = _serve_confined_file(FRONTEND_DIST, cleaned)
        if static_file is not None and static_file.name != "index.html":
            cache = "public, max-age=31536000, immutable" if cleaned.startswith("assets/") else "no-cache"
            return FileResponse(static_file, headers={"Cache-Control": cache})
        pwa_file = _serve_confined_file(PWA_FALLBACK_DIR, cleaned)
        if pwa_file is not None:
            return FileResponse(pwa_file, headers={"Cache-Control": "no-cache"})
    return _render_spa_index()
