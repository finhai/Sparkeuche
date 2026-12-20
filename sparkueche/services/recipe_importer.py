"""Sicherer Rezept-URL-Importer (Schema.org JSON-LD zuerst, optionaler lokaler Ollama-Fallback)."""

from __future__ import annotations

import html
import json
import logging
import re
from typing import Any

from services.net_safety import BROWSER_USER_AGENT, safe_get, validate_public_http_url
from services.recipe_verifier import _JSONLD_RE, extract_domain

logger = logging.getLogger(__name__)

_ISO_DURATION_RE = re.compile(
    r"^P(?:(?P<days>\d+)D)?(?:T(?:(?P<hours>\d+)H)?(?:(?P<minutes>\d+)M)?(?:(?P<seconds>\d+)S)?)?$",
    re.IGNORECASE,
)
_LEADING_INT_RE = re.compile(r"(\d+)")
_UNIT_PATTERN = (
    r"kg|g|mg|l|ml|dl|cl|el|tl|esslöffel|teelöffel|prise|prisen|bund|bünde|"
    r"zehe|zehen|stück|stk\.?|st\.?|packung|pck\.?|pkg\.?|päckchen|becher|dose|dosen|"
    r"glas|gläser|tasse|tassen|scheibe|scheiben|zweig|zweige|stiel|stiele|knolle|knollen|"
    r"messerspitze|msp\.?|handvoll|tropfen|spritzer|flasche|fl\.?|würfel|tbsp\.?|tsp\.?|cup|cups|oz|lb"
)
_INGREDIENT_SPLIT_RE = re.compile(
    rf"^(?P<qty>(?:\d+(?:[.,/]\d+)?(?:\s*[-–]\s*\d+(?:[.,/]\d+)?)?|[¼½¾⅓⅔⅛])\s*(?:(?:{_UNIT_PATTERN})\b\.?)?)\s+(?P<name>.+)$",
    re.IGNORECASE,
)
_STRIP_BLOCKS_RE = re.compile(
    r"<(script|style|noscript|svg|iframe|nav|footer|header|aside|form)[^>]*>.*?</\1>",
    re.DOTALL | re.IGNORECASE,
)
_TAG_RE = re.compile(r"<[^>]+>")
_WS_RE = re.compile(r"[ \t\r\f\v]+")
_MULTI_NL_RE = re.compile(r"\n{3,}")
_OG_TITLE_RE = re.compile(
    r"""<meta[^>]+(?:property|name)=["'](?:og:title|twitter:title)["'][^>]+content=["']([^"']+)["']""",
    re.IGNORECASE,
)
_HTML_TITLE_RE = re.compile(r"<title[^>]*>(.*?)</title>", re.DOTALL | re.IGNORECASE)
_META_DESC_RE = re.compile(
    r"""<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']+)["']""",
    re.IGNORECASE,
)


def _clean_text(raw: Any) -> str:
    if raw is None:
        return ""
    text = html.unescape(str(raw))
    text = _TAG_RE.sub(" ", text)
    text = _WS_RE.sub(" ", text)
    return text.strip()


def _safe_public_url_or_empty(raw: Any) -> str:
    if isinstance(raw, dict):
        raw = raw.get("url") or raw.get("contentUrl") or ""
    elif isinstance(raw, list):
        raw = raw[0] if raw else ""
        if isinstance(raw, dict):
            raw = raw.get("url") or raw.get("contentUrl") or ""
    candidate = str(raw or "").strip()
    if not candidate:
        return ""
    try:
        return validate_public_http_url(candidate, allow_private=False)
    except ValueError:
        return ""


def parse_iso_duration_minutes(raw: Any) -> int:
    """Parst ISO-8601-Dauern wie PT1H20M oder P0DT35M in Minuten."""
    if raw is None:
        return 0
    if isinstance(raw, (int, float)):
        return max(0, min(1440, int(raw)))
    text = str(raw).strip()
    if not text:
        return 0
    m = _ISO_DURATION_RE.match(text)
    if m:
        days = int(m.group("days") or 0)
        hours = int(m.group("hours") or 0)
        minutes = int(m.group("minutes") or 0)
        seconds = int(m.group("seconds") or 0)
        total = days * 1440 + hours * 60 + minutes + (1 if seconds >= 30 else 0)
        return max(0, min(1440, total))
    # Fallback: "35 Min.", "1 Std. 15 Min."
    low = text.lower()
    hours_match = re.search(r"(\d+)\s*(?:std|stunde|stunden|h\b)", low)
    mins_match = re.search(r"(\d+)\s*(?:min|minute|minuten|m\b)", low)
    total = 0
    if hours_match:
        total += int(hours_match.group(1)) * 60
    if mins_match:
        total += int(mins_match.group(1))
    if total > 0:
        return min(1440, total)
    lead = _LEADING_INT_RE.search(low)
    return min(1440, int(lead.group(1))) if lead else 0


def parse_servings(raw: Any, default: int = 2) -> int:
    if isinstance(raw, list):
        raw = raw[0] if raw else ""
    if isinstance(raw, (int, float)):
        return max(1, min(32, int(round(raw))))
    text = _clean_text(raw)
    if not text:
        return default
    m = _LEADING_INT_RE.search(text)
    if not m:
        return default
    return max(1, min(32, int(m.group(1))))


def parse_german_ingredient_line(line: str) -> dict[str, str]:
    """Teilt eine Zutatenzeile wie '200 g Mehl' in Menge und Name auf."""
    cleaned = re.sub(r"^\s*[-•*]\s*", "", _clean_text(line)).strip()
    if not cleaned:
        return {"name": "", "amount": "", "amountNoScale": "", "status": "vorrat"}
    m = _INGREDIENT_SPLIT_RE.match(cleaned)
    if m:
        qty = m.group("qty").strip()
        name = m.group("name").strip(" ,;:")
        if name:
            return {"name": name, "amount": qty, "amountNoScale": qty, "status": "vorrat"}
    return {"name": cleaned, "amount": "", "amountNoScale": "", "status": "vorrat"}


def _is_recipe_type(raw_type: Any) -> bool:
    types = [raw_type] if isinstance(raw_type, str) else (raw_type if isinstance(raw_type, list) else [])
    return any(str(t).rsplit("/", 1)[-1].strip().lower() == "recipe" for t in types)


def _find_recipe_jsonld_node(node: Any, depth: int = 0) -> dict[str, Any] | None:
    if depth > 10:
        return None
    if isinstance(node, list):
        for item in node:
            found = _find_recipe_jsonld_node(item, depth + 1)
            if found is not None:
                return found
        return None
    if not isinstance(node, dict):
        return None
    if _is_recipe_type(node.get("@type")):
        return node
    for key in ("@graph", "mainEntity", "item"):
        if key in node:
            found = _find_recipe_jsonld_node(node[key], depth + 1)
            if found is not None:
                return found
    return None


def _extract_instruction_steps(raw_instructions: Any) -> list[str]:
    steps: list[str] = []

    def _visit(node: Any, depth: int = 0) -> None:
        if depth > 6 or node is None:
            return
        if isinstance(node, str):
            text = _clean_text(node)
            if not text:
                return
            parts = [p.strip() for p in re.split(r"\n+", text) if p.strip()]
            for part in parts:
                cleaned = re.sub(r"^\s*\d{1,2}[.)]\s+", "", part).strip()
                if len(cleaned) >= 3:
                    steps.append(cleaned)
            return
        if isinstance(node, list):
            for entry in node:
                _visit(entry, depth + 1)
            return
        if isinstance(node, dict):
            node_type = str(node.get("@type") or "").rsplit("/", 1)[-1].lower()
            if node_type == "howtosection" or "itemListElement" in node:
                _visit(node.get("itemListElement"), depth + 1)
                return
            text = node.get("text") or node.get("name") or ""
            _visit(text, depth + 1)

    _visit(raw_instructions)
    # Deduplicate adjacent identical steps
    deduped: list[str] = []
    for s in steps:
        if not deduped or deduped[-1].lower() != s.lower():
            deduped.append(s[:800])
    return deduped[:40]


def _extract_tags(node: dict[str, Any]) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for field in ("recipeCategory", "keywords", "suitableForDiet"):
        val = node.get(field)
        items: list[str] = []
        if isinstance(val, str):
            items = [p.strip() for p in re.split(r"[,;]", val) if p.strip()]
        elif isinstance(val, list):
            for entry in val:
                txt = str(entry or "").strip()
                if "schema.org/" in txt:
                    txt = txt.rsplit("/", 1)[-1].replace("Diet", "")
                if txt:
                    items.append(txt)
        for item in items:
            clean = _clean_text(item)[:36]
            key = clean.lower()
            if clean and key not in seen:
                seen.add(key)
                out.append(clean)
    return out[:15]


def extract_recipe_from_jsonld(html_text: str, source_url: str) -> dict[str, Any] | None:
    """Extrahiert ein strukturiertes Rezept deterministisch aus Schema.org JSON-LD."""
    if not html_text:
        return None
    best_node: dict[str, Any] | None = None
    for match in _JSONLD_RE.finditer(html_text):
        raw_block = match.group(1).strip()
        if not raw_block:
            continue
        try:
            payload = json.loads(raw_block)
        except ValueError:
            continue
        node = _find_recipe_jsonld_node(payload)
        if node is not None:
            best_node = node
            break
    if best_node is None:
        return None

    title = _clean_text(best_node.get("name") or "")[:120]
    raw_ingredients = best_node.get("recipeIngredient") or best_node.get("ingredients") or []
    if isinstance(raw_ingredients, str):
        raw_ingredients = [raw_ingredients]
    ingredients = [
        parsed
        for line in raw_ingredients
        if (parsed := parse_german_ingredient_line(str(line))) and parsed["name"]
    ][:60]
    steps = _extract_instruction_steps(best_node.get("recipeInstructions"))
    if not title or (not ingredients and not steps):
        return None

    total_min = parse_iso_duration_minutes(best_node.get("totalTime"))
    if total_min <= 0:
        prep_min = parse_iso_duration_minutes(best_node.get("prepTime"))
        cook_min = parse_iso_duration_minutes(best_node.get("cookTime"))
        total_min = prep_min + cook_min
    if total_min <= 0:
        total_min = 30

    cuisine_raw = best_node.get("recipeCuisine")
    if isinstance(cuisine_raw, list):
        cuisine = _clean_text(cuisine_raw[0] if cuisine_raw else "") or "Alltagsküche"
    else:
        cuisine = _clean_text(cuisine_raw) or "Alltagsküche"

    domain = extract_domain(source_url)
    return {
        "title": title,
        "prepTime": f"{total_min} Min.",
        "prepMinutes": total_min,
        "servings": parse_servings(best_node.get("recipeYield"), default=2),
        "cuisine": cuisine[:48],
        "difficulty": "einfach" if total_min <= 25 else ("mittel" if total_min <= 60 else "anspruchsvoll"),
        "spiceLevel": "mild",
        "dietTags": [],
        "tags": _extract_tags(best_node),
        "mealTypes": [],
        "requiredEquipment": [],
        "estimatedExtraCostEur": 0.0,
        "summary": _clean_text(best_node.get("description") or "")[:400],
        "ingredients": ingredients,
        "steps": steps,
        "usedIngredients": [],
        "missingIngredients": [],
        "equipmentNotes": "",
        "sourceTitle": domain or "Importiertes Rezept",
        "sourceUrl": source_url,
        "isDirectSource": True,
        "imageUrl": _safe_public_url_or_empty(best_node.get("image")),
    }


def extract_visible_recipe_text(html_text: str, *, max_chars: int = 8000) -> tuple[str, str, str]:
    """Liefert (Titel-Hinweis, Beschreibung, bereinigter sichtbarer Seitentext)."""
    if not html_text:
        return "", "", ""
    title_hint = ""
    og_m = _OG_TITLE_RE.search(html_text)
    if og_m:
        title_hint = _clean_text(og_m.group(1))[:120]
    else:
        t_m = _HTML_TITLE_RE.search(html_text)
        if t_m:
            title_hint = _clean_text(t_m.group(1))[:120]
    desc_hint = ""
    d_m = _META_DESC_RE.search(html_text)
    if d_m:
        desc_hint = _clean_text(d_m.group(1))[:360]

    stripped = _STRIP_BLOCKS_RE.sub("\n", html_text)
    stripped = re.sub(r"</(?:p|div|li|tr|h[1-6]|br|section|article)\s*>", "\n", stripped, flags=re.IGNORECASE)
    stripped = _TAG_RE.sub(" ", stripped)
    stripped = html.unescape(stripped)
    lines = [_WS_RE.sub(" ", ln).strip() for ln in stripped.splitlines()]
    lines = [ln for ln in lines if len(ln) >= 2]
    text = _MULTI_NL_RE.sub("\n\n", "\n".join(lines)).strip()
    return title_hint, desc_hint, text[:max_chars]


def _extract_recipe_via_local_llm(
    page_text: str,
    *,
    source_url: str,
    title_hint: str,
    desc_hint: str,
    llm_client: Any,
) -> dict[str, Any] | None:
    if llm_client is None or len(page_text.strip()) < 80:
        return None
    prompt = (
        "Extrahiere ausschließlich das ECHTE Rezept aus dem folgenden Webseiten-Text als strenges JSON.\n"
        "Erfinde KEINE Zutaten oder Schritte, die nicht im Text stehen. Falls kein Rezept enthalten ist, "
        'gib {"title": "", "ingredients": [], "steps": []} zurück.\n\n'
        "JSON-Format:\n"
        '{\n'
        '  "title": "Rezepttitel",\n'
        '  "prepMinutes": 30,\n'
        '  "servings": 2,\n'
        '  "cuisine": "Alltagsküche",\n'
        '  "summary": "Kurze Beschreibung (1 Satz)",\n'
        '  "ingredients": ["200 g Spaghetti", "2 EL Olivenöl"],\n'
        '  "steps": ["Schritt 1 ...", "Schritt 2 ..."]\n'
        '}\n\n'
        f"Titel-Hinweis: {title_hint}\n"
        f"Beschreibung: {desc_hint}\n\n"
        f"Seitentext:\n{page_text[:6500]}"
    )
    raw_reply = llm_client.ask_cooking_followup(
        "Du bist ein präziser Rezept-Extraktor. Antworte ausschließlich mit validem JSON ohne Markdown-Codeblocks.",
        prompt,
    )
    cleaned = (raw_reply or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE | re.DOTALL).strip()
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start < 0 or end <= start:
        return None
    try:
        parsed = json.loads(cleaned[start : end + 1])
    except ValueError:
        return None
    if not isinstance(parsed, dict):
        return None
    title = _clean_text(parsed.get("title") or title_hint)[:120]
    raw_ings = parsed.get("ingredients") if isinstance(parsed.get("ingredients"), list) else []
    ingredients = [
        p
        for item in raw_ings
        if (
            p := (
                {
                    "name": _clean_text(item.get("name") or ""),
                    "amount": _clean_text(item.get("amount") or ""),
                    "amountNoScale": _clean_text(item.get("amount") or ""),
                    "status": "vorrat",
                }
                if isinstance(item, dict)
                else parse_german_ingredient_line(str(item))
            )
        )
        and p["name"]
    ][:60]
    steps = _extract_instruction_steps(parsed.get("steps") or [])
    if not title or (not ingredients and not steps):
        return None
    prep_min = parse_iso_duration_minutes(parsed.get("prepMinutes") or 30) or 30
    domain = extract_domain(source_url)
    return {
        "title": title,
        "prepTime": f"{prep_min} Min.",
        "prepMinutes": prep_min,
        "servings": parse_servings(parsed.get("servings"), default=2),
        "cuisine": _clean_text(parsed.get("cuisine") or "Alltagsküche")[:48] or "Alltagsküche",
        "difficulty": "einfach" if prep_min <= 25 else ("mittel" if prep_min <= 60 else "anspruchsvoll"),
        "spiceLevel": "mild",
        "dietTags": [],
        "tags": [],
        "mealTypes": [],
        "requiredEquipment": [],
        "estimatedExtraCostEur": 0.0,
        "summary": _clean_text(parsed.get("summary") or desc_hint)[:400],
        "ingredients": ingredients,
        "steps": steps,
        "usedIngredients": [],
        "missingIngredients": [],
        "equipmentNotes": "",
        "sourceTitle": domain or "Importiertes Rezept",
        "sourceUrl": source_url,
        "isDirectSource": True,
        "imageUrl": "",
    }


def import_recipe_from_url(url: str, *, llm_client: Any = None) -> dict[str, Any]:
    """Lädt eine öffentliche Rezept-URL sicher und gibt ein formatiertes SparKüche-Rezept zurück."""
    cleaned_url = validate_public_http_url((url or "").strip(), allow_private=False)
    status_code, headers, body, final_url = safe_get(
        cleaned_url,
        headers={
            "User-Agent": BROWSER_USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
            "Accept-Language": "de-DE,de;q=0.9,en;q=0.7",
        },
        timeout=10.0,
        allow_private=False,
        max_bytes=2_000_000,
        max_redirects=4,
    )
    if not (200 <= status_code < 300) or not body:
        raise ValueError(f"Die Seite konnte nicht geladen werden (HTTP {status_code}).")
    ctype = str(headers.get("content-type") or headers.get("Content-Type") or "").lower()
    if ctype and "html" not in ctype and "json" not in ctype and "text/plain" not in ctype:
        raise ValueError("Die URL liefert keine HTML-Rezeptseite.")

    safe_final_url = validate_public_http_url(final_url, allow_private=False)
    html_text = body.decode("utf-8", errors="replace")

    # 1. Deterministische Schema.org JSON-LD Extraktion (schnell, exakt, ohne KI-Halluzination)
    jsonld_recipe = extract_recipe_from_jsonld(html_text, safe_final_url)
    if jsonld_recipe is not None:
        return {
            "recipe": jsonld_recipe,
            "importMethod": "jsonld",
            "warning": (
                "Zutaten erkannt, aber keine Schritte gefunden — bitte kurz ergänzen."
                if not jsonld_recipe["steps"]
                else (
                    "Schritte erkannt, aber keine Zutaten gefunden — bitte kurz ergänzen."
                    if not jsonld_recipe["ingredients"]
                    else ""
                )
            ),
        }

    # 2. Optionaler Fallback über lokales Ollama auf bereinigtem Seitentext
    title_hint, desc_hint, visible_text = extract_visible_recipe_text(html_text)
    llm_recipe = None
    if llm_client is not None:
        try:
            llm_recipe = _extract_recipe_via_local_llm(
                visible_text,
                source_url=safe_final_url,
                title_hint=title_hint,
                desc_hint=desc_hint,
                llm_client=llm_client,
            )
        except Exception as exc:
            logger.warning("Rezept-URL LLM-Fallback fehlgeschlagen: %s", exc)
    if llm_recipe is not None:
        return {
            "recipe": llm_recipe,
            "importMethod": "llm",
            "warning": "Kein Schema.org-Rezept gefunden — mit lokaler KI formatiert. Bitte Zutaten und Mengen kurz prüfen.",
        }

    raise ValueError(
        "Auf dieser Seite wurden keine strukturierten Rezeptdaten (Schema.org) gefunden. "
        "Bitte kopiere Zutaten und Schritte direkt in „Eigenes Rezept“."
    )
