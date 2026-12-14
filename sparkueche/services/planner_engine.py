"""Kontext-Budget, Speicher-/Dosen-Sanitizer, Vorrats-Angebotsfilter und kompakter Rolling-Horizon-Planer."""

from __future__ import annotations

import json
import re
from datetime import date, timedelta
from typing import Any

from config import (
    MIN_SAFE_RAM_FREE_MB,
    get_default_dual_llm_enabled,
    get_default_ram_min_free_mb,
    get_default_ram_model,
    get_server_llm_profile,
)
from db import preferences_repo

DEFAULT_CONTAINERS: list[dict[str, Any]] = [
    {
        "id": "tupper-500",
        "label": "Tupperware 500 ml",
        "volumeMl": 500,
        "count": 8,
        "freezerSafe": True,
        "microwaveSafe": True,
        "leakProof": True,
        "ovenSafe": False,
    }
]

DEFAULT_STORAGE_PROFILE: dict[str, Any] = {
    "dry": "large",
    "fridge": "medium",
    "freezer": "tiny",
    "fridgeMaxBoxes": 8,
    "freezerMaxBoxes": 3,
}

DEFAULT_STOCK_UP_STRATEGY: dict[str, Any] = {
    "mode": "aggressive_dry",
    "monthlyReservePercent": 30,
    "minDryDiscountPercent": 20,
    "minFreshDiscountPercent": 35,
}

DEFAULT_LLM_POWER_PROFILE: dict[str, Any] = {
    "mode": "full",
    "maxThreads": 0,
    "cooldownSeconds": 1.5,
    "maxPromptTokens": 4800,
    "batchSameModel": True,
    "dualLlmEnabled": False,
    "ramModel": "ollama/qwen3:4b",
    "ramMinFreeMb": 6144,
}

VALID_COOKING_RHYTHMS = ("batch", "fresh", "mixed", "quick")
_VALID_DRY_FRIDGE = ("small", "medium", "large")
_VALID_FREEZER = ("tiny", "small", "medium", "large")
_VALID_STOCK_MODES = ("aggressive_dry", "balanced", "minimal", "off")
_VALID_POWER_MODES = ("eco", "balanced", "full")

_DRY_RE = re.compile(
    r"(reis|pasta|spaghetti|nudel|ramen|udon|soba|linse|bohne|kichererbse|dose|passata|"
    r"tomatenmark|kokosmilch|mehl|haferflocken|öl|sojasauce|sojasoße|sriracha|teriyaki|"
    r"essig|gewürz|currypaste|miso|gochujang|erdnussbutter|brühe|thunfisch|pesto|glas|konserve)",
    re.IGNORECASE,
)
_FROZEN_RE = re.compile(r"(tiefkühl|\btk\b|gyoza|dumpling|edamame|gefroren)", re.IGNORECASE)


def estimate_german_tokens(text: str) -> int:
    """Konservative Token-Schätzung für deutsche Prompts (ca. 3,1 Zeichen pro Token)."""
    if not text:
        return 0
    return max(1, int(len(text) / 3.1) + 1)


def sanitize_containers(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return list(DEFAULT_CONTAINERS)
    out: list[dict[str, Any]] = []
    for idx, item in enumerate(raw[:20]):
        if not isinstance(item, dict):
            continue
        vol = max(50, min(10000, int(item.get("volumeMl") or 500)))
        count = max(0, min(100, int(item.get("count") or 0)))
        label = str(item.get("label") or f"Dose {vol} ml").strip()[:60]
        cid = re.sub(r"[^a-zA-Z0-9_-]", "", str(item.get("id") or f"box-{vol}-{idx}"))[:40] or f"box-{idx}"
        out.append(
            {
                "id": cid,
                "label": label,
                "volumeMl": vol,
                "count": count,
                "freezerSafe": bool(item.get("freezerSafe", True)),
                "microwaveSafe": bool(item.get("microwaveSafe", True)),
                "leakProof": bool(item.get("leakProof", True)),
                "ovenSafe": bool(item.get("ovenSafe", False)),
            }
        )
    return out or list(DEFAULT_CONTAINERS)


def sanitize_storage_profile(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return dict(DEFAULT_STORAGE_PROFILE)
    dry = str(raw.get("dry") or "large")
    fridge = str(raw.get("fridge") or "medium")
    freezer = str(raw.get("freezer") or "tiny")
    return {
        "dry": dry if dry in _VALID_DRY_FRIDGE else "large",
        "fridge": fridge if fridge in _VALID_DRY_FRIDGE else "medium",
        "freezer": freezer if freezer in _VALID_FREEZER else "tiny",
        "fridgeMaxBoxes": max(0, min(60, int(raw.get("fridgeMaxBoxes", 8)))),
        "freezerMaxBoxes": max(0, min(60, int(raw.get("freezerMaxBoxes", 3)))),
    }


def sanitize_stock_up_strategy(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        return dict(DEFAULT_STOCK_UP_STRATEGY)
    mode = str(raw.get("mode") or "aggressive_dry")
    return {
        "mode": mode if mode in _VALID_STOCK_MODES else "aggressive_dry",
        "monthlyReservePercent": max(0, min(60, int(raw.get("monthlyReservePercent", 30)))),
        "minDryDiscountPercent": max(5, min(70, int(raw.get("minDryDiscountPercent", 20)))),
        "minFreshDiscountPercent": max(15, min(80, int(raw.get("minFreshDiscountPercent", 35)))),
    }


def sanitize_llm_power_profile(raw: Any) -> dict[str, Any]:
    """Systemweites LLM-Profil mit erzwungenen, RAM-geschützten Server-Standardwerten."""
    out = dict(DEFAULT_LLM_POWER_PROFILE)
    out["dualLlmEnabled"] = get_default_dual_llm_enabled()
    out["ramModel"] = get_default_ram_model()
    out["ramMinFreeMb"] = get_default_ram_min_free_mb()
    if not isinstance(raw, dict):
        return out
    if "dualLlmEnabled" in raw:
        out["dualLlmEnabled"] = bool(raw.get("dualLlmEnabled"))
    raw_model = str(raw.get("ramModel") or "").strip()[:80]
    if raw_model:
        out["ramModel"] = raw_model if raw_model.startswith("ollama/") else f"ollama/{raw_model}"
    if "ramMinFreeMb" in raw:
        try:
            out["ramMinFreeMb"] = max(MIN_SAFE_RAM_FREE_MB, min(65536, int(raw.get("ramMinFreeMb") or out["ramMinFreeMb"])))
        except (TypeError, ValueError):
            pass
    return out


def load_planning_profiles(user_id: int) -> dict[str, Any]:
    """Lädt Dosen-, Speicher- & Vorratskauf-Profile pro Konto sowie das gesperrte Server-KI-Profil."""
    def _load_json(key: str, default: Any) -> Any:
        raw = preferences_repo.get_pref(key, "", user_id=user_id)
        if not raw:
            return default
        try:
            return json.loads(raw)
        except ValueError:
            return default

    rhythm = preferences_repo.get_pref("cooking_rhythm", "batch", user_id=user_id).strip()
    raw_slots = _load_json("meal_slots_json", [])
    raw_schedule = _load_json("work_schedule_json", {})
    return {
        "cookingRhythm": rhythm if rhythm in VALID_COOKING_RHYTHMS else "batch",
        "containers": sanitize_containers(_load_json("containers_json", DEFAULT_CONTAINERS)),
        "storageProfile": sanitize_storage_profile(_load_json("storage_profile_json", DEFAULT_STORAGE_PROFILE)),
        "stockUpStrategy": sanitize_stock_up_strategy(_load_json("stock_up_strategy_json", DEFAULT_STOCK_UP_STRATEGY)),
        "llmPowerProfile": get_server_llm_profile(),
        "mealSlots": [s for s in raw_slots[:12] if isinstance(s, dict)] if isinstance(raw_slots, list) else [],
        "workSchedule": raw_schedule if isinstance(raw_schedule, dict) else {},
    }


def _discount_pct(offer: dict[str, Any]) -> int:
    price = float(offer.get("price") or 0.0)
    orig = offer.get("original_price")
    if orig is None:
        return 0
    orig_f = float(orig)
    if orig_f <= price or orig_f <= 0:
        return 0
    return int(round(((orig_f - price) / orig_f) * 100))


def build_compact_rolling_meal_prompt(
    *,
    inventory: list[dict[str, Any]],
    offers: list[dict[str, Any]],
    pacing: dict[str, Any],
    prefs: Any,
    equipment: dict[str, bool],
    excluded_rules: list[dict[str, Any]],
    calendar_days: list[dict[str, Any]],
    components: list[dict[str, Any]],
    appliances: list[dict[str, Any]],
    profiles: dict[str, Any],
    today: date,
    day_to_replace: str = "",
    avoid_titles: list[str] | tuple[str, ...] = (),
) -> str:
    """Erstellt einen kompakten, strikt token-begrenzten Rolling-Horizon-Prompt für lokale 8B-Modelle."""
    storage = profiles["storageProfile"]
    containers = profiles["containers"]
    stock_up = profiles["stockUpStrategy"]
    power = profiles["llmPowerProfile"]
    rhythm = profiles["cookingRhythm"]
    max_tokens = int(power.get("maxPromptTokens") or 2800)

    total_boxes = sum(int(c["count"]) for c in containers)
    fridge_used = sum(int(c.get("containerCount") or 0) for c in components if c.get("storage") == "fridge")
    freezer_used = sum(int(c.get("containerCount") or 0) for c in components if c.get("storage") == "freezer")
    box_desc = ", ".join(f"{c['count']}×{c['volumeMl']}ml" for c in containers[:4])

    slot_labels = {
        str(s.get("id")): str(s.get("label") or s.get("id"))
        for s in (profiles.get("mealSlots") or [])
        if isinstance(s, dict) and s.get("id")
    }
    work_schedule = profiles.get("workSchedule") if isinstance(profiles.get("workSchedule"), dict) else {}
    weekday_disabled = work_schedule.get("weekdayDisabledSlots") if isinstance(work_schedule.get("weekdayDisabledSlots"), dict) else {}

    day_map = {str(d["dateIso"]): d for d in calendar_days}
    week_lines: list[str] = []
    carry_lines: list[str] = []
    weekday_de = ("Mo", "Di", "Mi", "Do", "Fr", "Sa", "So")
    for offset in range(14):
        dt = today + timedelta(days=offset)
        iso = dt.isoformat()
        entry = day_map.get(iso)
        wd = weekday_de[dt.weekday()]
        wd_key = str(dt.weekday() + 1)
        if entry and entry.get("disabledSlotIds") is not None:
            day_disabled = [str(x).strip() for x in (entry.get("disabledSlotIds") or []) if str(x or "").strip()]
        else:
            raw_wd = weekday_disabled.get(wd_key)
            day_disabled = [str(x).strip() for x in raw_wd if str(x or "").strip()] if isinstance(raw_wd, list) else []
        if offset < 7:
            mode = entry["dayMode"] if entry else "normal"
            serv = entry["servings"] if entry else prefs.servings
            if entry and entry.get("skipStorageConsumption"):
                week_lines.append(f"- {wd} {iso} | KEIN KOCHEN ({mode}) | 0P | keinen Vorrat einplanen")
            else:
                extras: list[str] = []
                if day_disabled:
                    skipped_labels = ", ".join(slot_labels.get(sid, sid) for sid in day_disabled[:6])
                    extras.append(f"ausgesetzt:{skipped_labels}")
                if entry and entry.get("hasShopping"):
                    extras.append(f"Einkauf:{entry.get('shoppingStore') or 'frei'}")
                if entry and entry.get("servingsMode") == "use_prepped_for_n" and serv > 1:
                    extras.append("vorgekochte Portionen nutzen")
                if entry and entry.get("freshBase"):
                    extras.append(f"frisch:{entry['freshBase']}")
                if entry and entry.get("note"):
                    extras.append(str(entry["note"])[:40])
                tail = f" | {'; '.join(extras)}" if extras else ""
                week_lines.append(f"- {wd} {iso} | {mode} | {serv}P{tail}")
        elif entry and (entry.get("skipStorageConsumption") or entry.get("servings", 1) != prefs.servings or entry.get("dayMode") in ("batch", "guests")):
            carry_lines.append(f"- {wd} {iso}: {entry['dayMode']} ({entry['servings']}P)")

    comp_lines = [
        f"- {c['name']} ({c['kind']}) | {c['portionsRemaining']}P | {c['containerCount']}×{c['containerVolumeMl']}ml | {c['storage']} | bis {c.get('expiresAt') or '?'}"
        for c in components[:12]
    ]

    app_details = []
    for ap in appliances[:10]:
        spec_txt = ", ".join(f"{s['label']}={s['value']}" for s in (ap.get("specs") or [])[:3])
        app_details.append(f"{ap['name']}({spec_txt})" if spec_txt else ap["name"])
    avail_eq = [k for k, ok in equipment.items() if ok]
    scale_note = "Waage:ja (g/ml ok)" if equipment.get("Küchenwaage") else "Waage:nein (EL/TL/Stk)"

    reserve_pct = int(stock_up.get("monthlyReservePercent") or 0) if stock_up.get("mode") != "off" else 0
    month_rem = float(pacing.get("month_remaining") or 0.0)
    stock_reserve = round(month_rem * (reserve_pct / 100.0), 2)

    today_iso = today.isoformat()
    active_exclusions = [
        str(r.get("item_name") or "").strip()
        for r in excluded_rules
        if str(r.get("item_name") or "").strip()
        and (
            str(r.get("mode") or "never") != "snooze"
            or not str(r.get("snooze_until") or "").strip()
            or str(r.get("snooze_until") or "") >= today_iso
        )
    ]
    avoid_clean = [str(t).strip()[:80] for t in (avoid_titles or ()) if str(t).strip()][:8]
    avoid_line = f"Nicht erneut vorschlagen: {', '.join(avoid_clean)}" if avoid_clean else ""
    scope = f"Plane NUR den Tag '{day_to_replace}' neu." if day_to_replace else "Plane die nächsten 7 Tage (kompakter Rolling-Horizon-Plan)."
    header = "\n".join(
        line
        for line in (
            scope,
            f"Stil: {rhythm} | Ernährung: {prefs.diet} | Standard: {prefs.servings}P | Max.{prefs.max_prep_minutes}Min | Region: {prefs.location_hint}",
            f"Budget: Woche {float(pacing.get('weekly_target') or 45.0):.2f}€, Restmonat {month_rem:.2f}€ (davon Vorrats-Reserve ~{stock_reserve:.2f}€).",
            f"Speicher: Trocken={storage['dry']}, Kühlschrank={storage['fridge']} ({fridge_used}/{storage['fridgeMaxBoxes']} Boxen), Gefrierfach={storage['freezer']} ({freezer_used}/{storage['freezerMaxBoxes']} Boxen — strikt beachten!).",
            f"Dosen: {box_desc} (gesamt {total_boxes}; Gefrierfach max. 80% füllen, 500ml ≈ 2 Soßenportionen).",
            "Regel Batch-Prep: Trenne haltbare Soßen/Basen (in 500ml Dosen lagern) von frischen Beilagen (Nudeln/Reis kurz frisch kochen). Keine Fahrtkosten einrechnen, kein Leitungswasser kaufen.",
            f"Vorlieben: {', '.join(prefs.cuisines[:4])} | Ausschlüsse (strikt meiden!): {', '.join(active_exclusions[:18]) or 'keine'} | Mag nicht: {prefs.dislikes[:80] or '—'}",
            avoid_line,
            f"Geräte: {scale_note} | Details: {', '.join(app_details) or ', '.join(avail_eq[:10])}",
            "Grundvorrat (Salz, Pfeffer, Öl) als vorhanden annehmen.",
            "Kalender (7 Tage):\n" + "\n".join(week_lines),
            ("Ausblick Woche 2:\n" + "\n".join(carry_lines[:5])) if carry_lines else "",
            ("Bereits vorgekochte Komponenten:\n" + "\n".join(comp_lines)) if comp_lines else "",
        )
        if line
    )

    footer = (
        "\nAntworte strikt als kompaktes JSON nach StructuredMealPlan "
        "(week_summary, detour_recommendation, estimated_total_eur, days, shopping_items). "
        "Tage mit KEIN KOCHEN erhalten estimated_cost_eur=0, used_from_pantry=[], buy_items=[]."
    )

    # Sort inventory: urgent first, then soon, then earliest expiry
    def _inv_rank(it: dict[str, Any]) -> tuple[int, str]:
        st = str(it.get("status") or "")
        urg = 0 if "Kritisch" in st else (1 if "Bald" in st else 2)
        return (urg, str(it.get("expires_at") or "9999-12-31"))

    inv_sorted = sorted(inventory, key=_inv_rank)
    food_offers = [o for o in offers if str(o.get("offer_category") or "Kochen") == "Kochen"]
    min_dry = int(stock_up.get("minDryDiscountPercent") or 20)
    min_fresh = int(stock_up.get("minFreshDiscountPercent") or 35)

    def _offer_score(o: dict[str, Any]) -> tuple[int, int, float]:
        disc = _discount_pct(o)
        txt = f"{o.get('product', '')} {o.get('unit', '')}"
        is_frozen = bool(_FROZEN_RE.search(txt))
        is_dry = (not is_frozen) and bool(_DRY_RE.search(txt))
        bonus = 2 if (is_dry and storage["dry"] == "large" and disc >= min_dry) else (1 if disc >= min_fresh else 0)
        if is_frozen and storage["freezer"] == "tiny":
            bonus = -1
        return (-bonus, -disc, float(o.get("price") or 99.0))

    offers_sorted = sorted(food_offers, key=_offer_score)

    budget_left = max(400, max_tokens - estimate_german_tokens(header) - estimate_german_tokens(footer))
    inv_budget = int(budget_left * 0.55)
    offer_budget = budget_left - inv_budget

    inv_lines: list[str] = []
    used = 0
    for it in inv_sorted[:40]:
        line = f"- {it['name']} | {it.get('quantity', 1)}×{it.get('amount') or 'Stk'} | {it.get('expires_at') or '-'}"
        cost = estimate_german_tokens(line)
        if used + cost > inv_budget and len(inv_lines) >= 8:
            break
        inv_lines.append(line)
        used += cost

    offer_lines: list[str] = []
    used_o = 0
    for o in offers_sorted[:26]:
        disc = _discount_pct(o)
        tag = f" (-{disc}%)" if disc > 0 else ""
        line = f"- {o['store']}: {o['product']} {float(o.get('price') or 0.0):.2f}€{tag}"
        cost = estimate_german_tokens(line)
        if used_o + cost > offer_budget and len(offer_lines) >= 6:
            break
        offer_lines.append(line)
        used_o += cost

    return (
        header
        + "\nVorrat (priorisiert):\n"
        + ("\n".join(inv_lines) or "- leer")
        + "\nAngebote (vorgefiltert):\n"
        + ("\n".join(offer_lines) or "- keine")
        + footer
    )
