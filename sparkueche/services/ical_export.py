"""RFC-5545-konformer iCalendar-Export (.ics) für Einkaufs-, Koch-, Batch- und Auftau-Termine."""

from __future__ import annotations

import re
from datetime import UTC, date, datetime, timedelta
from typing import Any
from urllib.parse import urlparse

_CTRL_RE = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_CLOCK_RE = re.compile(r"^([01]?\d|2[0-3]):([0-5]\d)$")


def _safe_http_url(raw: Any) -> str:
    cleaned = str(raw or "").strip()
    if not cleaned:
        return ""
    parsed = urlparse(cleaned)
    if parsed.scheme in ("http", "https") and parsed.netloc:
        return cleaned
    return ""


def escape_ics_text(value: str) -> str:
    cleaned = _CTRL_RE.sub(" ", str(value or ""))
    return (
        cleaned.replace("\\", "\\\\")
        .replace("\r\n", "\\n")
        .replace("\r", "\\n")
        .replace("\n", "\\n")
        .replace(";", "\\;")
        .replace(",", "\\,")
    )


def fold_ics_line(line: str, limit: int = 72) -> str:
    if len(line) <= limit:
        return line
    chunks: list[str] = []
    rest = line
    while len(rest) > limit:
        chunks.append(rest[:limit])
        rest = " " + rest[limit:]
    chunks.append(rest)
    return "\r\n".join(chunks)


def _compact_date(iso: str) -> str:
    return iso[:10].replace("-", "")


def _add_days(iso: str, delta: int) -> str:
    dt = date.fromisoformat(iso[:10])
    return (dt + timedelta(days=delta)).isoformat()


def _parse_clock(hhmm: str, default_hour: int) -> tuple[int, int]:
    match = _CLOCK_RE.match((hhmm or "").strip())
    if not match:
        return default_hour, 0
    return int(match.group(1)), int(match.group(2))


def _local_dt(iso: str, hour: int, minute: int, add_minutes: int = 0) -> str:
    total = min(23 * 60 + 55, hour * 60 + minute + add_minutes)
    return f"{_compact_date(iso)}T{total // 60:02d}{total % 60:02d}00"


def render_ics_feed(
    calendar_days: list[dict[str, Any]],
    components: list[dict[str, Any]],
    meal_plan_days: list[dict[str, Any]] | None = None,
) -> str:
    """Erzeugt einen schreibgeschützten RFC-5545-Kalenderstring ohne externe Abhängigkeiten."""
    comp_by_id = {str(c.get("id") or ""): c for c in components}
    day_by_date = {str(d.get("dateIso") or ""): d for d in calendar_days if _ISO_DATE_RE.match(str(d.get("dateIso") or ""))}
    plan_by_date = {
        str(d.get("dateIso") or d.get("date_iso") or ""): d
        for d in (meal_plan_days or [])
        if _ISO_DATE_RE.match(str(d.get("dateIso") or d.get("date_iso") or ""))
    }
    all_dates = sorted(set(day_by_date.keys()) | set(plan_by_date.keys()))
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//SparKueche//Kuechenkalender 2.6//DE",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "X-WR-CALNAME:SparKüche",
        "REFRESH-INTERVAL;VALUE=DURATION:PT2H",
        "X-PUBLISHED-TTL:PT2H",
    ]

    for date_iso in all_dates:
        entry = day_by_date.get(date_iso)
        plan_day = plan_by_date.get(date_iso)
        compact = _compact_date(date_iso)

        if entry and (entry.get("hasShopping") or entry.get("dayMode") == "shopping"):
            store = str(entry.get("shoppingStore") or (plan_day or {}).get("storeHint") or (plan_day or {}).get("store_hint") or "Supermarkt")
            hh, mm = _parse_clock(str(entry.get("shoppingTime") or ""), 17)
            lines.extend(
                [
                    "BEGIN:VEVENT",
                    f"UID:sparkueche-shop-{compact}@local",
                    f"DTSTAMP:{stamp}",
                    f"DTSTART:{_local_dt(date_iso, hh, mm)}",
                    f"DTEND:{_local_dt(date_iso, hh, mm, 45)}",
                    fold_ics_line(f"SUMMARY:{escape_ics_text(f'Einkaufen: {store}')}"),
                    fold_ics_line(f"DESCRIPTION:{escape_ics_text(str(entry.get('note') or 'Einkaufsliste in SparKüche öffnen.'))}"),
                    "END:VEVENT",
                ]
            )

        if entry and (entry.get("skipStorageConsumption") or entry.get("dayMode") in ("away", "eating_out")):
            label = "Auswärts essen (kein Kochen)" if entry.get("dayMode") == "eating_out" else "Kein Kochen / Vorrat frei"
            lines.extend(
                [
                    "BEGIN:VEVENT",
                    f"UID:sparkueche-off-{compact}@local",
                    f"DTSTAMP:{stamp}",
                    f"DTSTART;VALUE=DATE:{compact}",
                    f"DTEND;VALUE=DATE:{_compact_date(_add_days(date_iso, 1))}",
                    fold_ics_line(f"SUMMARY:{escape_ics_text(label)}"),
                    fold_ics_line(f"DESCRIPTION:{escape_ics_text(str(entry.get('note') or 'Kein Verbrauch aus dem Vorrat eingeplant.'))}"),
                    "END:VEVENT",
                ]
            )
            continue

        comp = comp_by_id.get(str(entry.get("componentId") or "")) if entry else None
        fresh_base = str(entry.get("freshBase") or "") if entry else ""
        disabled_slots: set[str] = set()
        raw_disabled = entry.get("disabledSlotIds") if (entry and entry.get("disabledSlotIds") is not None) else (plan_day or {}).get("disabledSlotIds")
        if isinstance(raw_disabled, list):
            disabled_slots = {str(s).strip() for s in raw_disabled if str(s or "").strip()}

        raw_slots = (
            entry.get("mealSlots")
            if (entry and isinstance(entry.get("mealSlots"), list) and len(entry["mealSlots"]) > 0)
            else ((plan_day or {}).get("slots") if isinstance((plan_day or {}).get("slots"), list) else [])
        )
        day_slots = [
            sl for sl in raw_slots
            if isinstance(sl, dict) and str(sl.get("slotId") or "") not in disabled_slots
        ]

        if day_slots:
            servings = max(1, int((entry or {}).get("servings") or (plan_day or {}).get("servings") or 1))
            for slot_idx, sl in enumerate(day_slots):
                sl_title = str(sl.get("title") or "").strip()
                if not sl_title:
                    continue
                sl_label = str(sl.get("label") or "Kochen").strip()
                sl_id = str(sl.get("slotId") or f"s{slot_idx}")
                default_hr = 8 if sl.get("slotType") == "breakfast" else (12 if sl.get("slotType") == "lunch" else 18)
                hh, mm = _parse_clock(str(sl.get("time") or ""), default_hr)
                duration = max(10, min(120, int(sl.get("prepMinutes") or 20)))
                desc_parts = [f"{servings} {'Person' if servings == 1 else 'Personen'}"]
                if sl.get("whyGoodForSlot"):
                    desc_parts.append(str(sl["whyGoodForSlot"]))
                safe_url = _safe_http_url(sl.get("sourceUrl"))
                if safe_url:
                    desc_parts.append(safe_url)
                lines.extend(
                    [
                        "BEGIN:VEVENT",
                        f"UID:sparkueche-slot-{compact}-{sl_id}-{slot_idx}@local",
                        f"DTSTAMP:{stamp}",
                        f"DTSTART:{_local_dt(date_iso, hh, mm)}",
                        f"DTEND:{_local_dt(date_iso, hh, mm, duration)}",
                        fold_ics_line(f"SUMMARY:{escape_ics_text(f'{sl_label}: {sl_title}')}"),
                        fold_ics_line(f"DESCRIPTION:{escape_ics_text(' · '.join(desc_parts))}"),
                        "END:VEVENT",
                    ]
                )
        else:
            plan_title = str((plan_day or {}).get("mealTitle") or (plan_day or {}).get("meal_title") or "")
            title = str(entry.get("plannedTitle") or "") if entry else ""
            if not title and comp:
                title = f"{comp['name']} + {fresh_base}" if fresh_base else str(comp["name"])
            if not title and not (isinstance(raw_slots, list) and len(raw_slots) == 0 and (plan_day or {}).get("disabledSlotIds")):
                title = plan_title

            if title:
                mode = str(entry.get("dayMode") or "normal") if entry else "normal"
                servings = max(1, int(entry.get("servings") or 1)) if entry else 1
                if mode == "batch":
                    prefix, duration = "Batch kochen: ", 60
                elif mode == "quick_reheat":
                    prefix, duration = "Aufwärmen: ", 15
                elif mode == "guests":
                    prefix, duration = f"Kochen ({servings} P.): ", 40
                else:
                    prefix, duration = "Kochen: ", 30
                hh, mm = _parse_clock(str(entry.get("cookTime") or "") if entry else "", 18)
                parts = [f"{servings} {'Person' if servings == 1 else 'Personen'}"]
                if comp:
                    loc = "Gefrierfach" if comp.get("storage") == "freezer" else "Kühlschrank"
                    parts.append(f"Aus {loc} ({comp.get('containerVolumeMl', 500)} ml Dose)")
                if fresh_base:
                    parts.append(f"Frisch dazu: {fresh_base}")
                if entry and entry.get("note"):
                    parts.append(str(entry["note"]))
                lines.extend(
                    [
                        "BEGIN:VEVENT",
                        f"UID:sparkueche-meal-{compact}@local",
                        f"DTSTAMP:{stamp}",
                        f"DTSTART:{_local_dt(date_iso, hh, mm)}",
                        f"DTEND:{_local_dt(date_iso, hh, mm, duration)}",
                        fold_ics_line(f"SUMMARY:{escape_ics_text(f'{prefix}{title}')}"),
                        fold_ics_line(f"DESCRIPTION:{escape_ics_text(' · '.join(parts))}"),
                        "END:VEVENT",
                    ]
                )

        if comp and comp.get("storage") == "freezer" and (entry is None or entry.get("needsThawReminder", True)):
            thaw_iso = _add_days(date_iso, -1)
            servings = max(1, int(entry.get("servings") or 1)) if entry else 1
            comp_name = str(comp.get("name") or "Vorrat")
            box_vol = int(comp.get("containerVolumeMl") or 500)
            thaw_summary = f"Auftauen für morgen: {comp_name}"
            thaw_desc = f"{servings} Portion(en) ({box_vol} ml Dose) über Nacht in den Kühlschrank stellen."
            lines.extend(
                [
                    "BEGIN:VEVENT",
                    f"UID:sparkueche-thaw-{compact}@local",
                    f"DTSTAMP:{stamp}",
                    f"DTSTART:{_local_dt(thaw_iso, 19, 0)}",
                    f"DTEND:{_local_dt(thaw_iso, 19, 15)}",
                    fold_ics_line(f"SUMMARY:{escape_ics_text(thaw_summary)}"),
                    fold_ics_line(f"DESCRIPTION:{escape_ics_text(thaw_desc)}"),
                    "END:VEVENT",
                ]
            )

    lines.append("END:VCALENDAR")
    lines.append("")
    return "\r\n".join(lines)
