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
from db.inventory_repo import is_shelf_stable_non_critical_item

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

    # Sort inventory: urgent first (excluding non-critical condiments & dry pasta boxes), then soon, then earliest expiry
    def _inv_rank(it: dict[str, Any]) -> tuple[int, str]:
        non_crit = is_shelf_stable_non_critical_item(
            str(it.get("name") or ""),
            category=str(it.get("category") or ""),
            storage_location=str(it.get("storage_location") or ""),
            amount=str(it.get("amount") or ""),
            stock=it.get("stock_json"),
            notes=str(it.get("notes") or ""),
        )
        st = "" if non_crit else str(it.get("status") or "")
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


_DAY_NAMES_DE: tuple[str, ...] = (
    "Montag",
    "Dienstag",
    "Mittwoch",
    "Donnerstag",
    "Freitag",
    "Samstag",
    "Sonntag",
)

_BUILTIN_PLAN_RECIPES: tuple[dict[str, Any], ...] = (
    {
        "title": "Schnelle Knoblauch-Tomaten-Spaghetti",
        "prep_minutes": 18,
        "diet_tags": ("Vegan", "Vegetarisch", "Alles"),
        "ingredients": ("Spaghetti", "Tomaten passiert", "Knoblauch", "Olivenöl", "Basilikum"),
        "equipment": (),
        "note": "Schneller Vorrats-Klassiker mit wenig Aufwand.",
    },
    {
        "title": "Rotes Kokos-Linsen-Curry mit Reis",
        "prep_minutes": 25,
        "diet_tags": ("Vegan", "Vegetarisch", "Alles"),
        "ingredients": ("Rote Linsen", "Kokosmilch", "Reis", "Zwiebeln", "Currypaste"),
        "equipment": (),
        "note": "Eiweißreich aus Trockenvorrat & Konserven.",
    },
    {
        "title": "Asiatische Gemüsenudelpfanne mit Ei",
        "prep_minutes": 15,
        "diet_tags": ("Vegetarisch", "Alles"),
        "ingredients": ("Nudeln", "Eier", "Karotten", "Frühlingszwiebeln", "Sojasauce"),
        "equipment": (),
        "note": "Ideal zum Verwerten von frischem Gemüse.",
    },
    {
        "title": "Bratkartoffeln mit Spiegelei & Gurkensalat",
        "prep_minutes": 25,
        "diet_tags": ("Vegetarisch", "Alles"),
        "ingredients": ("Kartoffeln", "Eier", "Zwiebeln", "Gurke", "Öl"),
        "equipment": (),
        "note": "Sättigend und extrem budgetfreundlich.",
    },
    {
        "title": "Teriyaki-Tofu-Reisbowl mit Brokkoli",
        "prep_minutes": 20,
        "diet_tags": ("Vegan", "Vegetarisch", "Alles"),
        "ingredients": ("Tofu", "Reis", "Brokkoli", "Sojasauce", "Sesamöl"),
        "equipment": (),
        "note": "Ausgewogene Bowl mit hohem Protein-Anteil.",
    },
    {
        "title": "Tomaten-Mozzarella-Gnocchi aus der Pfanne",
        "prep_minutes": 15,
        "diet_tags": ("Vegetarisch", "Alles"),
        "ingredients": ("Gnocchi", "Kirschtomaten", "Mozzarella", "Knoblauch", "Spinat"),
        "equipment": (),
        "note": "In 15 Minuten fertig mit wenig Abwasch.",
    },
    {
        "title": "Kichererbsen-Spinat-Pfanne mit Fladenbrot",
        "prep_minutes": 20,
        "diet_tags": ("Vegan", "Vegetarisch", "Alles"),
        "ingredients": ("Kichererbsen", "Spinat", "Tomatenmark", "Knoblauch", "Brot"),
        "equipment": (),
        "note": "Pflanzliches Eiweiß & schnell aus der Konserve.",
    },
    {
        "title": "Ofengemüse-Blech mit Kräuterquark",
        "prep_minutes": 30,
        "diet_tags": ("Vegetarisch", "Alles"),
        "ingredients": ("Kartoffeln", "Paprika", "Karotten", "Quark", "Zwiebeln"),
        "equipment": ("Backofen",),
        "note": "Geringer Aufwand beim Vorkochen und ideal für Reste.",
    },
    {
        "title": "Shoyu-Ramen mit Ei & Frühlingszwiebeln",
        "prep_minutes": 12,
        "diet_tags": ("Vegetarisch", "Alles"),
        "ingredients": ("Ramen", "Eier", "Frühlingszwiebeln", "Sojasauce", "Spinat"),
        "equipment": (),
        "note": "Wärmende 12-Minuten-Mahlzeit.",
    },
    {
        "title": "Bunter Gemüse-Reis mit Hähnchen & Paprika",
        "prep_minutes": 25,
        "diet_tags": ("Alles",),
        "ingredients": ("Hähnchen", "Reis", "Paprika", "Zwiebeln", "Brühe"),
        "equipment": (),
        "note": "Klassische Alltags-Pfanne für 2+ Portionen.",
    },
    {
        "title": "Cremige Champignon-Pasta mit Petersilie",
        "prep_minutes": 20,
        "diet_tags": ("Vegetarisch", "Alles"),
        "ingredients": ("Pasta", "Champignons", "Sahne", "Knoblauch", "Zwiebeln"),
        "equipment": (),
        "note": "Sättigendes Abendessen aus wenigen Zutaten.",
    },
    {
        "title": "Thunfisch-Mais-Wraps mit frischem Salat",
        "prep_minutes": 10,
        "diet_tags": ("Alles",),
        "ingredients": ("Wraps", "Thunfisch", "Mais", "Salat", "Joghurt"),
        "equipment": (),
        "note": "Ohne langes Kochen direkt servierbereit.",
    },
)


_PREPARED_CONVENIENCE_FOOD_RE = re.compile(
    r"(?:^|[^a-z0-9äöüß])(?:terrine|5\s*minuten|minuten[-\s]?terrine|tütensuppe|fertiggericht|"
    r"fertigmenü|mikrowellengericht|tiefkühlpizza|tk-pizza|pizza|flammkuchen|lasagne|ravioli|"
    r"tortellini|tortelloni|brotaufstrich|aufstrich|kartoffelbrei|[a-zäöüß]*püree|maggi|knorr|"
    r"nissin|cup\s*noodles|nudelsnack|bechersnack|instant[-\s]?nudeln?|instantnudeln?|yum\s*yum|"
    r"buldak|ramyun|[a-zäöüß]*chips|cracker|keks|kekse|schokoriegel|pudding|dessert|milchreis|"
    r"reispapier|reiswaffeln?|rahmspinat|cremespinat)(?=$|[^a-z0-9äöüß])",
    re.IGNORECASE,
)

_INGREDIENT_VARIANTS_PY: dict[str, tuple[str, ...]] = {
    "spaghetti": ("spaghetti", "pasta"),
    "pasta": ("pasta", "spaghetti", "penne", "fusilli", "tagliatelle", "rigatoni", "conchiglioni", "farfalle"),
    "nudeln": ("nudeln", "spaghetti", "pasta", "penne", "fusilli", "udon", "reisnudeln"),
    "tomaten passiert": ("passierte tomaten", "passata"),
    "kirschtomaten": ("kirschtomaten", "cherrytomaten", "strauchtomaten", "tomaten"),
    "rote linsen": ("rote linsen", "linsen"),
    "reis": ("reis", "jasminreis", "basmati", "basmatireis", "vollkornreis", "langkornreis"),
    "kartoffeln": ("kartoffeln", "kartoffel", "speisekartoffeln", "drillinge"),
    "karotten": ("karotten", "karotte", "möhren", "möhre"),
    "zwiebeln": ("zwiebeln", "zwiebel", "gemüsezwiebeln"),
    "frühlingszwiebeln": ("frühlingszwiebeln", "frühlingszwiebel", "lauchzwiebeln"),
    "öl": ("speiseöl", "olivenöl", "rapsöl", "sonnenblumenöl", "pflanzenöl"),
    "brot": ("brot", "fladenbrot", "vollkornbrot", "bauernbrot", "toastbrot", "ciabatta"),
    "paprika": ("paprika", "spitzpaprika", "gemüsepaprika"),
    "quark": ("quark", "speisequark", "magerquark", "skyr"),
    "brühe": ("brühe", "gemüsebrühe", "hühnerbrühe", "gemüsefond"),
    "spinat": ("spinat", "babyspinat", "blattspinat"),
    "tofu": ("tofu", "räuchertofu", "seidentofu"),
    "champignons": ("champignons", "champignon", "pilze"),
    "salat": ("salat", "romana", "salatherzen", "rucola", "feldsalat"),
}


def _food_text_matches(needle_raw: str, candidate_raw: str) -> bool:
    needle = re.sub(r"\(.*?\)", " ", needle_raw or "").strip().lower()
    cand = (candidate_raw or "").strip().lower()
    if not needle or not cand:
        return False

    if not _PREPARED_CONVENIENCE_FOOD_RE.search(needle) and _PREPARED_CONVENIENCE_FOOD_RE.search(cand):
        return False
    if re.search(r"\bmilch\b", needle) and "kokos" not in needle and "kokos" in cand:
        return False
    if re.search(r"\b(?:spaghetti|pasta|penne|fusilli|tagliatelle|rigatoni|conchiglioni)\b", needle) and re.search(
        r"(?:instant[-\s]?nudel|instantnudel|ramyun|buldak|nissin|yum\s*yum|reisnudel|glasnudel)", cand
    ):
        return False
    if re.search(r"\b(?:reis|jasminreis|basmati|vollkornreis)\b", needle) and re.search(
        r"(?:reispapier|reiswaffel|milchreis|reisnudel|reisessig|reismilch|reisdrink)", cand
    ):
        return False
    if "tomatenmark" in needle and "tomatenmark" not in cand:
        return False
    if ("passata" in needle or "passiert" in needle) and ("passata" not in cand and "passiert" not in cand):
        return False

    variants = _INGREDIENT_VARIANTS_PY.get(needle, (needle,))
    for var in variants:
        if " " in var:
            if re.search(rf"(?<![a-zäöüß]){re.escape(var)}(?![a-zäöüß])", cand):
                return True
        else:
            if re.search(rf"(?<![a-zäöüß]){re.escape(var)}(?:e|en|n|s)?(?![a-zäöüß])", cand):
                return True
    return False


def _match_pantry_ingredient(ing_name: str, inv_items: list[dict[str, Any]]) -> dict[str, Any] | None:
    needle = ing_name.strip().lower()
    if not needle:
        return None
    best: dict[str, Any] | None = None
    for item in inv_items:
        qty = float(item.get("quantity") or 0.0)
        if qty <= 0:
            continue
        iname = str(item.get("name") or "").strip().lower()
        if not iname:
            continue
        if _food_text_matches(needle, iname) or _food_text_matches(iname, needle):
            non_crit = is_shelf_stable_non_critical_item(
                str(item.get("name") or ""),
                category=str(item.get("category") or ""),
                storage_location=str(item.get("storage_location") or ""),
                amount=str(item.get("amount") or ""),
                stock=item.get("stock_json"),
                notes=str(item.get("notes") or ""),
            )
            if best is None:
                best = item
            elif not non_crit and "Kritisch" in str(item.get("status") or ""):
                return item
    return best


def _match_offer_ingredient(ing_name: str, food_offers: list[dict[str, Any]]) -> dict[str, Any] | None:
    needle = ing_name.strip().lower()
    if not needle:
        return None
    matches = [
        off
        for off in food_offers
        if _food_text_matches(needle, str(off.get("product") or ""))
    ]
    if not matches:
        return None
    matches.sort(key=lambda o: float(o.get("price") or 99.0))
    return matches[0]


def generate_deterministic_meal_plan(
    *,
    inventory: list[dict[str, Any]],
    offers: list[dict[str, Any]],
    pacing: dict[str, Any],
    prefs: Any,
    equipment: dict[str, bool],
    excluded_rules: list[dict[str, Any]],
    calendar_days: list[dict[str, Any]],
    week_key: str,
    today: date,
    day_to_replace: str = "",
    avoid_titles: list[str] | tuple[str, ...] = (),
) -> dict[str, Any]:
    """Deterministischer, LLM-freier Wochen- und Tagesplaner ohne RAM-/GPU-Last."""
    today_iso = today.isoformat()
    diet = str(getattr(prefs, "diet", "") or "").strip().lower()
    dislikes = [
        d.strip().lower()
        for d in re.split(r"[,;\n]+", str(getattr(prefs, "dislikes", "") or ""))
        if len(d.strip()) >= 2
    ]
    active_bans = [
        str(r.get("item_name") or "").strip().lower()
        for r in excluded_rules
        if str(r.get("item_name") or "").strip()
        and str(r.get("mode") or "never") != "max_per_week"
        and (
            str(r.get("mode") or "never") != "snooze"
            or not str(r.get("snooze_until") or "").strip()
            or str(r.get("snooze_until") or "") >= today_iso
        )
    ]
    avoid_set = {str(t).strip().lower() for t in (avoid_titles or ()) if str(t).strip()}
    default_servings = max(1, int(getattr(prefs, "servings", 2) or 2))
    max_prep = max(10, int(getattr(prefs, "max_prep_minutes", 35) or 35))
    selected_stores = list(getattr(prefs, "selected_stores", []) or [])
    fallback_store = selected_stores[0] if selected_stores else "Supermarkt"

    food_offers = [
        o for o in offers if str(o.get("offer_category") or "Kochen") == "Kochen"
    ]
    cal_by_iso = {str(c.get("dateIso") or ""): c for c in calendar_days if c.get("dateIso")}

    # Safe candidate recipes matching dietary rules, dislikes, exclusions, and available equipment
    safe_recipes: list[dict[str, Any]] = []
    for rec in _BUILTIN_PLAN_RECIPES:
        rec_tags = {t.lower() for t in rec["diet_tags"]}
        if "vegan" in diet and "vegan" not in rec_tags:
            continue
        if "vegetar" in diet and "vegetarisch" not in rec_tags and "vegan" not in rec_tags:
            continue
        if any(eq and not equipment.get(eq, True) for eq in rec["equipment"]):
            continue
        hay = (rec["title"] + " " + " ".join(rec["ingredients"])).lower()
        if any(ban in hay for ban in active_bans):
            continue
        if any(dis in hay for dis in dislikes):
            continue
        safe_recipes.append(rec)

    if not safe_recipes:
        safe_recipes = list(_BUILTIN_PLAN_RECIPES[:6])

    replace_needle = day_to_replace.strip().lower()
    used_titles: set[str] = set(avoid_set) if replace_needle else set()
    days_out: list[dict[str, Any]] = []
    shopping_map: dict[str, dict[str, Any]] = {}
    total_cost = 0.0

    for offset in range(7):
        dt = today + timedelta(days=offset)
        iso = dt.isoformat()
        day_name = _DAY_NAMES_DE[dt.weekday()]
        if replace_needle and day_name.lower() != replace_needle and iso.lower() != replace_needle:
            continue

        cal = cal_by_iso.get(iso)
        servings = max(1, int((cal or {}).get("servings") or default_servings))
        is_away = bool(
            cal
            and (
                cal.get("skipStorageConsumption")
                or cal.get("dayMode") in ("away", "eating_out")
            )
        )
        if is_away:
            days_out.append(
                {
                    "day": day_name,
                    "date_iso": iso,
                    "meal_title": "",
                    "prep_time": "",
                    "servings": servings,
                    "estimated_cost_eur": 0.0,
                    "store_hint": "",
                    "used_from_pantry": [],
                    "buy_items": [],
                    "notes": str((cal or {}).get("note") or "Auswärts / kein Kochen geplant"),
                }
            )
            continue

        scored: list[tuple[float, dict[str, Any], list[str], list[str], float, str]] = []
        for rec in safe_recipes:
            title_low = rec["title"].lower()
            pantry_hits: list[str] = []
            buy_items: list[str] = []
            extra_cost = 0.0
            store_counts: dict[str, int] = {}
            urgent_bonus = 0.0

            for ing in rec["ingredients"]:
                p_match = _match_pantry_ingredient(ing, inventory)
                if p_match:
                    pantry_hits.append(str(p_match.get("name") or ing))
                    non_crit = is_shelf_stable_non_critical_item(
                        str(p_match.get("name") or ""),
                        category=str(p_match.get("category") or ""),
                        storage_location=str(p_match.get("storage_location") or ""),
                        amount=str(p_match.get("amount") or ""),
                        stock=p_match.get("stock_json"),
                        notes=str(p_match.get("notes") or ""),
                    )
                    status = "" if non_crit else str(p_match.get("status") or "")
                    if "Kritisch" in status:
                        urgent_bonus += 20.0
                    elif "Bald" in status:
                        urgent_bonus += 10.0
                else:
                    buy_items.append(ing)
                    off = _match_offer_ingredient(ing, food_offers)
                    if off:
                        extra_cost += max(0.0, float(off.get("price") or 0.0))
                        st = str(off.get("store") or fallback_store)
                        store_counts[st] = store_counts.get(st, 0) + 1
                    else:
                        extra_cost += 1.15

            score = len(pantry_hits) * 12.0 + urgent_bonus + len(store_counts) * 6.0 - extra_cost * 3.0
            if rec["prep_minutes"] <= max_prep:
                score += 10.0
            if title_low in used_titles:
                score -= 200.0
            if title_low in avoid_set:
                score -= 300.0
            best_store = (
                "Vorrat"
                if not buy_items
                else (max(store_counts, key=lambda k: store_counts[k]) if store_counts else fallback_store)
            )
            scored.append((score, rec, pantry_hits, buy_items, round(extra_cost, 2), best_store))

        scored.sort(key=lambda x: -x[0])
        _, chosen, pantry_hits, buy_items, day_cost, best_store = scored[0]
        used_titles.add(chosen["title"].lower())
        total_cost = round(total_cost + day_cost, 2)

        for b_item in buy_items:
            key = b_item.lower()
            if key not in shopping_map:
                shopping_map[key] = {
                    "item": b_item,
                    "store": best_store if best_store != "Vorrat" else fallback_store,
                    "category": "Trocken & Konserven",
                }

        days_out.append(
            {
                "day": day_name,
                "date_iso": iso,
                "meal_title": chosen["title"],
                "prep_time": f"{chosen['prep_minutes']} Min.",
                "servings": servings,
                "estimated_cost_eur": day_cost,
                "store_hint": best_store,
                "used_from_pantry": pantry_hits,
                "buy_items": buy_items,
                "notes": chosen["note"],
            }
        )

    target_budget = float(pacing.get("weekly_target") or 45.0)
    active_days = sum(1 for d in days_out if d.get("meal_title"))
    summary = (
        f"Smart-Planer ({active_days} Kochtage) — geschätzter Zukauf {total_cost:.2f} € "
        f"(Ziel {target_budget:.0f} € · ohne KI-Wartezeit)."
    )
    return {
        "week_key": week_key,
        "week_summary": summary,
        "detour_recommendation": f"Priorisiert Vorräte & aktive Angebote ({fallback_store}).",
        "estimated_total_eur": total_cost,
        "days": days_out,
        "shopping_items": list(shopping_map.values()),
    }

