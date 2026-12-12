"""Rezept-Verifizierung über lokales SearXNG mit Filter auf echte Einzelrezept-Seiten."""

from __future__ import annotations

import json
import logging
import re
from typing import Any
from urllib.parse import parse_qs, urlencode, urlparse

from config import get_searxng_url
from schemas import GroundedRecipeResult
from services.net_safety import safe_get, safe_http_get_json

logger = logging.getLogger(__name__)

_JSONLD_RE = re.compile(
    r"""<script[^>]+type=["']application/ld\+json["'][^>]*>(.*?)</script>""",
    re.DOTALL | re.IGNORECASE,
)

_BLOCKED_HOSTS: tuple[str, ...] = (
    "pinterest.",
    "youtube.com",
    "youtu.be",
    "tiktok.com",
    "instagram.com",
    "facebook.com",
    "amazon.",
    "idealo.",
    "ebay.",
    "wikipedia.org",
)

_LISTING_PATH_MARKERS: tuple[str, ...] = (
    "/rs/s",
    "/search",
    "/suche",
    "/suchergebnis",
    "/kategorie",
    "/categories",
    "/category/",
    "/rezeptsammlung",
    "/sammlung/",
    "/thema/",
    "/themen/",
    "/tag/",
    "/tags/",
    "/zutat/",
    "/zutaten/",
    "/collection/",
    "/collections/",
    "/magazin/",
    "/ratgeber/",
)

_SEARCH_QUERY_KEYS: frozenset[str] = frozenset({"s", "q", "query", "search", "keyword", "term", "suchbegriff"})

_DIRECT_RECIPE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"(?:^|\.)chefkoch\.de/rezepte/\d+/", re.IGNORECASE),
    re.compile(r"(?:^|\.)eatsmarter\.de/rezepte/[a-z0-9äöüß-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)essen-und-trinken\.de/rezepte/\d+", re.IGNORECASE),
    re.compile(r"(?:^|\.)lecker\.de/[a-z0-9äöüß-]+-\d+\.html", re.IGNORECASE),
    re.compile(r"(?:^|\.)rewe\.de/rezepte/[a-z0-9äöüß-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)kochbar\.de/rezept/\d+/", re.IGNORECASE),
    re.compile(r"(?:^|\.)zuckerjagdwurst\.com/(?:de|en)/rezepte/[a-z0-9-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)biancazapatka\.com/(?:de|en)/[a-z0-9-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)gaumenfreundin\.de/[a-z0-9-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)emmikochteinfach\.de/[a-z0-9-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)eat-this\.org/[a-z0-9-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)justonecookbook\.com/[a-z0-9-]+/?$", re.IGNORECASE),
    re.compile(r"(?:^|\.)springlane\.de/magazin/rezeptideen/[a-z0-9-]+", re.IGNORECASE),
    re.compile(r"(?:^|\.)gutekueche\.(?:de|at)/[a-z0-9-]+-rezept-\d+", re.IGNORECASE),
    re.compile(r"(?:^|\.)kuechengoetter\.de/rezepte/[a-z0-9-]+-\d+", re.IGNORECASE),
)

_PREFERRED_DOMAINS: tuple[str, ...] = (
    "chefkoch.de",
    "eatsmarter.de",
    "essen-und-trinken.de",
    "lecker.de",
    "rewe.de",
    "emmikochteinfach.de",
    "gaumenfreundin.de",
    "biancazapatka.com",
    "zuckerjagdwurst.com",
    "eat-this.org",
    "justonecookbook.com",
    "gutekueche.de",
    "kuechengoetter.de",
    "kochbar.de",
)


def extract_domain(url: str) -> str:
    parsed = urlparse((url or "").strip())
    host = (parsed.hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def is_recipe_listing_url(url: str) -> bool:
    """Erkennt Suchergebnis-, Kategorie-, Social- und Übersichtsseiten statt Einzelrezepten."""
    cleaned = (url or "").strip()
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https"):
        return True
    host = (parsed.hostname or "").lower()
    if not host or any(bad in host for bad in _BLOCKED_HOSTS):
        return True
    path = (parsed.path or "/").lower().rstrip("/")
    if not path or path in ("/rezepte", "/rezept", "/recipes", "/recipe", "/de/rezepte", "/en/recipes"):
        return True
    if any(marker in f"{path}/" for marker in _LISTING_PATH_MARKERS):
        return True
    qs_keys = {k.lower() for k in parse_qs(parsed.query).keys()}
    if qs_keys & _SEARCH_QUERY_KEYS:
        return True
    return False


def _looks_like_direct_recipe_url(url: str) -> bool:
    if is_recipe_listing_url(url):
        return False
    parsed = urlparse(url.strip())
    target = f"{(parsed.hostname or '').lower()}{parsed.path}"
    if any(pat.search(target) for pat in _DIRECT_RECIPE_PATTERNS):
        return True
    segments = [seg for seg in (parsed.path or "").split("/") if seg]
    if segments and ("rezept" in (parsed.path or "").lower() or "recipe" in (parsed.path or "").lower()):
        last = segments[-1].lower()
        return len(last) >= 6 and last not in ("rezepte", "rezept", "recipes", "recipe", "index.html")
    return False


def _node_has_recipe_schema(node: Any, depth: int = 0) -> bool:
    if depth > 8:
        return False
    if isinstance(node, list):
        return any(_node_has_recipe_schema(item, depth + 1) for item in node)
    if not isinstance(node, dict):
        return False
    raw_type = node.get("@type")
    types = [raw_type] if isinstance(raw_type, str) else (raw_type if isinstance(raw_type, list) else [])
    for t in types:
        if str(t).rsplit("/", 1)[-1].strip().lower() == "recipe":
            return True
    for key in ("@graph", "mainEntity", "item"):
        if key in node and _node_has_recipe_schema(node[key], depth + 1):
            return True
    return False


def verify_single_recipe_schema(url: str) -> bool:
    """Prüft sicher (nur öffentliche HTTP/HTTPS-Ziele), ob die Seite Schema.org-Recipe-Daten enthält."""
    if is_recipe_listing_url(url):
        return False
    try:
        status, headers, body, final_url = safe_get(
            url,
            timeout=4.0,
            allow_private=False,
            max_bytes=1_500_000,
            max_redirects=3,
        )
    except Exception:
        return False
    if not (200 <= status < 300) or not body or is_recipe_listing_url(final_url):
        return False
    ctype = str(headers.get("content-type") or headers.get("Content-Type") or "").lower()
    if ctype and "html" not in ctype and "json" not in ctype:
        return False
    html_text = body.decode("utf-8", errors="replace")
    for match in _JSONLD_RE.finditer(html_text):
        try:
            block = json.loads(match.group(1))
        except ValueError:
            continue
        if _node_has_recipe_schema(block):
            return True
    return False


def search_grounded_recipes(
    title: str,
    *,
    limit: int = 3,
    probe_schema: bool = True,
) -> list[GroundedRecipeResult]:
    clean_title = (title or "").strip()
    if not clean_title:
        return []
    query = f"{clean_title} Rezept deutsch"
    url = f"{get_searxng_url()}/search?{urlencode({'q': query, 'format': 'json', 'language': 'de-DE'})}"
    payload = safe_http_get_json(url, timeout=6.0, allow_private=True)
    if not isinstance(payload, dict):
        logger.info("Lokales SearXNG nicht erreichbar — Rezeptprüfung übersprungen.")
        return []

    terms = tuple(tok.lower() for tok in re.split(r"\W+", clean_title) if len(tok) > 2)
    scored: list[tuple[int, dict[str, Any], bool, str, tuple[str, ...]]] = []
    seen_urls: set[str] = set()

    for raw in (payload.get("results") or [])[: max(12, limit * 5)]:
        if not isinstance(raw, dict):
            continue
        r_title = str(raw.get("title") or "").strip()
        r_url = str(raw.get("url") or "").strip()
        if not r_title or r_url in seen_urls or is_recipe_listing_url(r_url):
            continue
        seen_urls.add(r_url)
        domain = extract_domain(r_url)
        looks_direct = _looks_like_direct_recipe_url(r_url)
        haystack = f"{r_title} {r_url}".lower()
        matched = tuple(t for t in terms if t in haystack)
        score = len(matched) * 4
        if looks_direct:
            score += 8
        if any(domain == d or domain.endswith(f".{d}") for d in _PREFERRED_DOMAINS):
            score += 5
        scored.append((score, raw, looks_direct, domain, matched))

    scored.sort(key=lambda item: item[0], reverse=True)
    results: list[GroundedRecipeResult] = []
    probes_done = 0

    for _, raw, looks_direct, domain, matched in scored[: limit * 2]:
        r_url = str(raw.get("url") or "").strip()
        verified = False
        if probe_schema and probes_done < 2:
            probes_done += 1
            verified = verify_single_recipe_schema(r_url)
        is_direct = bool(verified or looks_direct)
        results.append(
            GroundedRecipeResult(
                title=str(raw.get("title") or "").strip(),
                url=r_url,
                snippet=str(raw.get("content") or "").strip()[:180],
                engine=str(raw.get("engine") or ""),
                matched_terms=matched,
                is_direct=is_direct,
                domain=domain,
                verified_schema=verified,
            )
        )

    results.sort(key=lambda r: (r.verified_schema, r.is_direct, len(r.matched_terms)), reverse=True)
    return results[:limit]


def find_direct_recipe_match(title: str, *, probe_schema: bool = True) -> GroundedRecipeResult | None:
    """Gibt das beste echte Einzelrezept zum Titel zurück (niemals Suchergebnis-Seiten)."""
    hits = search_grounded_recipes(title, limit=3, probe_schema=probe_schema)
    for hit in hits:
        if hit.verified_schema or (hit.is_direct and len(hit.matched_terms) >= 1):
            return hit
    return None
