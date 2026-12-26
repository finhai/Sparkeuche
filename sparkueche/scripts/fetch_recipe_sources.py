"""Multi-Quellen-Fetcher & Sitemap-Importer für den lokalen Rezeptkatalog (`data/recipes_catalog.db`).

Reines Python-stdlib (keine zusätzlichen pip-Pakete nötig). Lädt Rezepte & Backrezepte
höflich, fehlertolerant und fortsetzbar aus:
  - Offenen Bulk-Dumps (ohne Login): Wikibooks DE/EN, Open Recipe Data, TheMealDB
  - Bekannten deutschen Koch-Portalen (XML-Sitemap + Schema.org JSON-LD)
  - Bekannten deutschen Back- & Brot-Portalen (XML-Sitemap + Schema.org JSON-LD)

Sicherheit & Hygiene:
  - Nur http/https-URLs auf öffentliche Hosts (blockiert localhost/private Netze, auch bei Redirects)
  - Respektiert `robots.txt` standardmäßig, setzt klaren User-Agent & Rate-Limit (`--delay`)
  - Speichert keine urheberrechtlich geschützten Bilder, nur strukturierte Rezeptdaten + `source_url`
  - Idempotent & fortsetzbar: bereits importierte URLs werden übersprungen
  - Ein geblocktes Portal (403/429/Timeout) bricht nie den gesamten Durchlauf ab

Beispiele (auf dem Server aus ~/Sparkueche):
  .venv/bin/python3 scripts/fetch_recipe_sources.py --list-sources
  .venv/bin/python3 scripts/fetch_recipe_sources.py --all --per-site-limit 300
  .venv/bin/python3 scripts/fetch_recipe_sources.py --include-de-baking --per-site-limit 400
  .venv/bin/python3 scripts/fetch_recipe_sources.py --sources wikibooks_en,themealdb,einfachbacken_de
"""

from __future__ import annotations

import argparse
import gzip
import ipaddress
import json
import re
import socket
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

_ROOT = Path(__file__).resolve().parent.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from db.recipe_catalog_repo import (  # noqa: E402
    _looks_like_direct_recipe_url,
    get_catalog_stats,
    get_existing_source_urls,
    recompute_clusters,
    upsert_recipes_bulk,
)
from scripts.import_recipe_catalog import (  # noqa: E402
    extract_json_ld_recipes_from_html,
    iter_openrecipes,
    iter_themealdb,
    iter_wikibooks_de,
    iter_wikibooks_en,
)

USER_AGENT = "SparKueche-Personal-Catalog/1.0 (+private-household-noncommercial)"
_MAX_PAGE_BYTES = 6 * 1024 * 1024
_MAX_DUMP_BYTES = 350 * 1024 * 1024
_DEFAULT_CACHE_DIR = Path.home() / "downloads" / "sparkueche_sources"
_SKIP_SITEMAP_HINTS: tuple[str, ...] = (
    "category",
    "kategorie",
    "tag",
    "author",
    "user",
    "product",
    "produkt",
    "shop",
    "video",
    "image",
    "attachment",
    "store",
    "markt",
    "newsletter",
    "faq",
    "legal",
    "impressum",
)
_PRIORITY_SITEMAP_HINTS: tuple[str, ...] = (
    "rezept",
    "recipe",
    "backen",
    "kuchen",
    "brot",
    "baking",
    "post-sitemap",
    "posts",
    "article",
)
_NON_RECIPE_URL_HINTS: tuple[str, ...] = (
    "/impressum",
    "/datenschutz",
    "/kontakt",
    "/ueber-mich",
    "/über-mich",
    "/about",
    "/agb",
    "/newsletter",
    "/shop/",
    "/produkt",
    "/kategorie",
    "/category/",
    "/tag/",
    "/author/",
    "/wp-content/",
    "/faq",
)


@dataclass(frozen=True)
class SourceSpec:
    name: str
    kind: str  # "dump" | "themealdb" | "sitemap"
    group: str  # "open_dumps" | "de_cooking" | "de_baking"
    language: str
    focus: str  # "cooking" | "baking" | "bread" | "mixed"
    url: str = ""
    sitemap_urls: tuple[str, ...] = field(default_factory=tuple)
    url_include_regex: str = ""
    default_category: str = ""
    filename: str = ""
    dump_format: str = ""


SOURCE_REGISTRY: tuple[SourceSpec, ...] = (
    # --- Gruppe 1: Offene Bulk-Dumps (ohne Login) ---
    SourceSpec(
        name="wikibooks_de",
        kind="dump",
        group="open_dumps",
        language="de",
        focus="mixed",
        url="https://dumps.wikimedia.org/dewikibooks/latest/dewikibooks-latest-pages-articles.xml.bz2",
        filename="dewikibooks-latest-pages-articles.xml.bz2",
        dump_format="wikibooks_de",
    ),
    SourceSpec(
        name="wikibooks_en",
        kind="dump",
        group="open_dumps",
        language="en",
        focus="mixed",
        url="https://dumps.wikimedia.org/enwikibooks/latest/enwikibooks-latest-pages-articles.xml.bz2",
        filename="enwikibooks-latest-pages-articles.xml.bz2",
        dump_format="wikibooks_en",
    ),
    SourceSpec(
        name="open_recipe_data",
        kind="dump",
        group="open_dumps",
        language="en",
        focus="mixed",
        url="https://raw.githubusercontent.com/jakevdp/open-recipe-data/main/recipeitems.json.gz",
        filename="recipeitems.json.gz",
        dump_format="openrecipes",
    ),
    SourceSpec(
        name="themealdb",
        kind="themealdb",
        group="open_dumps",
        language="en",
        focus="mixed",
        url="https://www.themealdb.com/api/json/v1/1/search.php?f=",
    ),
    # --- Gruppe 2: Bekannte deutsche Koch-Portale ---
    SourceSpec(
        name="rewe_de",
        kind="sitemap",
        group="de_cooking",
        language="de",
        focus="mixed",
        sitemap_urls=("https://www.rewe.de/robots.txt",),
        url_include_regex=r"rewe\.de/rezepte/[a-z0-9äöüß-]+/?$",
    ),
    SourceSpec(
        name="eatsmarter_de",
        kind="sitemap",
        group="de_cooking",
        language="de",
        focus="cooking",
        sitemap_urls=("https://eatsmarter.de/robots.txt", "https://eatsmarter.de/sitemap.xml"),
        url_include_regex=r"eatsmarter\.de/rezepte/[a-z0-9äöüß-]+",
    ),
    SourceSpec(
        name="emmikochteinfach_de",
        kind="sitemap",
        group="de_cooking",
        language="de",
        focus="mixed",
        sitemap_urls=("https://emmikochteinfach.de/sitemap_index.xml", "https://emmikochteinfach.de/wp-sitemap.xml"),
        url_include_regex=r"emmikochteinfach\.de/[a-z0-9äöüß-]+/?$",
    ),
    SourceSpec(
        name="gaumenfreundin_de",
        kind="sitemap",
        group="de_cooking",
        language="de",
        focus="mixed",
        sitemap_urls=("https://www.gaumenfreundin.de/sitemap_index.xml", "https://www.gaumenfreundin.de/wp-sitemap.xml"),
        url_include_regex=r"gaumenfreundin\.de/[a-z0-9äöüß-]+/?$",
    ),
    SourceSpec(
        name="biancazapatka_de",
        kind="sitemap",
        group="de_cooking",
        language="de",
        focus="mixed",
        sitemap_urls=("https://biancazapatka.com/sitemap_index.xml", "https://biancazapatka.com/wp-sitemap.xml"),
        url_include_regex=r"biancazapatka\.com/de/[a-z0-9-]+/?$",
    ),
    SourceSpec(
        name="zuckerjagdwurst_de",
        kind="sitemap",
        group="de_cooking",
        language="de",
        focus="mixed",
        sitemap_urls=("https://www.zuckerjagdwurst.com/sitemap_index.xml", "https://www.zuckerjagdwurst.com/sitemap.xml"),
        url_include_regex=r"zuckerjagdwurst\.com/de/rezepte/[a-z0-9-]+",
    ),
    SourceSpec(
        name="einfachkochen_de",
        kind="sitemap",
        group="de_cooking",
        language="de",
        focus="cooking",
        sitemap_urls=("https://www.einfachkochen.de/sitemap.xml", "https://www.einfachkochen.de/robots.txt"),
        url_include_regex=r"einfachkochen\.de/rezepte/[a-z0-9äöüß-]+",
    ),
    SourceSpec(
        name="eat_this_org",
        kind="sitemap",
        group="de_cooking",
        language="de",
        focus="cooking",
        sitemap_urls=("https://www.eat-this.org/sitemap_index.xml", "https://www.eat-this.org/wp-sitemap.xml"),
        url_include_regex=r"eat-this\.org/[a-z0-9-]+/?$",
    ),
    SourceSpec(
        name="malteskitchen_de",
        kind="sitemap",
        group="de_cooking",
        language="de",
        focus="cooking",
        sitemap_urls=("https://www.malteskitchen.de/sitemap_index.xml", "https://www.malteskitchen.de/wp-sitemap.xml"),
        url_include_regex=r"malteskitchen\.de/[a-z0-9äöüß-]+/?$",
    ),
    SourceSpec(
        name="kochkarussell_de",
        kind="sitemap",
        group="de_cooking",
        language="de",
        focus="mixed",
        sitemap_urls=("https://www.kochkarussell.com/sitemap_index.xml", "https://www.kochkarussell.com/wp-sitemap.xml"),
        url_include_regex=r"kochkarussell\.com/[a-z0-9äöüß-]+/?$",
    ),
    # --- Gruppe 3: Bekannte deutsche Back- & Brot-Portale ---
    SourceSpec(
        name="einfachbacken_de",
        kind="sitemap",
        group="de_baking",
        language="de",
        focus="baking",
        sitemap_urls=("https://www.einfachbacken.de/sitemap.xml", "https://www.einfachbacken.de/robots.txt"),
        url_include_regex=r"einfachbacken\.de/rezepte/[a-z0-9äöüß-]+",
        default_category="baking",
    ),
    SourceSpec(
        name="backenmachtgluecklich_de",
        kind="sitemap",
        group="de_baking",
        language="de",
        focus="baking",
        sitemap_urls=(
            "https://www.backenmachtgluecklich.de/sitemap_index.xml",
            "https://www.backenmachtgluecklich.de/wp-sitemap.xml",
        ),
        url_include_regex=r"backenmachtgluecklich\.de/rezepte/[a-z0-9äöüß-]+",
        default_category="baking",
    ),
    SourceSpec(
        name="sallys_blog_de",
        kind="sitemap",
        group="de_baking",
        language="de",
        focus="baking",
        sitemap_urls=("https://sallys-blog.de/sitemap.xml", "https://sallys-blog.de/robots.txt"),
        url_include_regex=r"sallys-blog\.de/rezepte/[a-z0-9äöüß-]+",
    ),
    SourceSpec(
        name="dr_oetker_de",
        kind="sitemap",
        group="de_baking",
        language="de",
        focus="baking",
        sitemap_urls=("https://www.oetker.de/sitemap.xml", "https://www.oetker.de/robots.txt"),
        url_include_regex=r"oetker\.de/rezepte/r/[a-z0-9äöüß-]+",
    ),
    SourceSpec(
        name="marcelpaa_de",
        kind="sitemap",
        group="de_baking",
        language="de",
        focus="bread",
        sitemap_urls=("https://www.marcelpaa.com/sitemap_index.xml", "https://www.marcelpaa.com/wp-sitemap.xml"),
        url_include_regex=r"marcelpaa\.com/rezepte/[a-z0-9äöüß-]+",
        default_category="bread",
    ),
    SourceSpec(
        name="hefe_und_mehr_de",
        kind="sitemap",
        group="de_baking",
        language="de",
        focus="bread",
        sitemap_urls=("https://www.hefe-und-mehr.de/sitemap_index.xml", "https://www.hefe-und-mehr.de/wp-sitemap.xml"),
        url_include_regex=r"hefe-und-mehr\.de/\d{4}/\d{2}/[a-z0-9äöüß-]+",
        default_category="bread",
    ),
    SourceSpec(
        name="ploetzblog_de",
        kind="sitemap",
        group="de_baking",
        language="de",
        focus="bread",
        sitemap_urls=("https://www.ploetzblog.de/sitemap.xml", "https://www.ploetzblog.de/robots.txt"),
        url_include_regex=r"ploetzblog\.de/rezepte/[a-z0-9äöüß-]+",
        default_category="bread",
    ),
)

_SOURCE_BY_NAME = {s.name: s for s in SOURCE_REGISTRY}


def _assert_public_http_url(url: str) -> str:
    parsed = urllib.parse.urlparse(str(url or "").strip())
    if parsed.scheme not in ("http", "https"):
        raise ValueError(f"Unzulässiges URL-Schema: {parsed.scheme!r}")
    host = (parsed.hostname or "").strip().lower()
    if not host or host in ("localhost", "127.0.0.1", "::1") or host.endswith(".local"):
        raise ValueError(f"Lokaler/nicht-öffentlicher Host blockiert: {host!r}")
    try:
        infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise ValueError(f"DNS-Auflösung fehlgeschlagen für {host!r}: {exc}") from exc
    if not infos:
        raise ValueError(f"Keine IP-Adresse für {host!r}")
    for info in infos:
        ip_str = info[4][0]
        ip = ipaddress.ip_address(ip_str)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved or ip.is_unspecified:
            raise ValueError(f"Nicht-öffentliche Ziel-IP blockiert: {host} -> {ip_str}")
    return parsed.geturl()


class _SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req: Any, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> Any:
        _assert_public_http_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_OPENER = urllib.request.build_opener(_SafeRedirectHandler())


def _http_get_bytes(url: str, *, timeout: float = 20.0, max_bytes: int = _MAX_PAGE_BYTES) -> bytes:
    safe_url = _assert_public_http_url(url)
    req = urllib.request.Request(
        safe_url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml,application/json;q=0.9,*/*;q=0.8",
            "Accept-Language": "de-DE,de;q=0.9,en;q=0.7",
        },
    )
    with _OPENER.open(req, timeout=timeout) as resp:
        chunks: list[bytes] = []
        total = 0
        while True:
            buf = resp.read(65536)
            if not buf:
                break
            total += len(buf)
            if total > max_bytes:
                raise ValueError(f"Antwort überschreitet {max_bytes} Bytes: {safe_url}")
            chunks.append(buf)
        raw = b"".join(chunks)
        enc = str(resp.headers.get("Content-Encoding") or "").lower()
        if enc == "gzip" or (raw[:2] == b"\x1f\x8b" and safe_url.lower().endswith(".gz")):
            return gzip.decompress(raw)
        return raw


def _download_dump(url: str, dest: Path, *, refresh: bool = False) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file() and dest.stat().st_size > 1024 and not refresh:
        return dest
    safe_url = _assert_public_http_url(url)
    tmp_dest = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(safe_url, headers={"User-Agent": USER_AGENT})
    downloaded = 0
    with _OPENER.open(req, timeout=60.0) as resp, tmp_dest.open("wb") as out:
        while True:
            chunk = resp.read(131072)
            if not chunk:
                break
            downloaded += len(chunk)
            if downloaded > _MAX_DUMP_BYTES:
                tmp_dest.unlink(missing_ok=True)
                raise ValueError(f"Dump größer als {_MAX_DUMP_BYTES} Bytes: {safe_url}")
            out.write(chunk)
    tmp_dest.replace(dest)
    return dest


def parse_sitemap_xml(xml_bytes: bytes) -> tuple[list[str], list[str]]:
    """Gibt `(sub_sitemaps, page_urls)` aus einer Sitemap- oder Index-XML zurück."""
    if xml_bytes[:2] == b"\x1f\x8b":
        xml_bytes = gzip.decompress(xml_bytes)
    text = xml_bytes.decode("utf-8", errors="replace").lstrip("\ufeff \t\r\n")
    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        return [], []
    sub_sitemaps: list[str] = []
    page_urls: list[str] = []
    root_tag = root.tag.lower()
    if root_tag.endswith("sitemapindex"):
        for elem in root.iter():
            if elem.tag.lower().endswith("loc") and elem.text:
                sub_sitemaps.append(elem.text.strip())
    else:
        for elem in root.iter():
            if elem.tag.lower().endswith("loc") and elem.text:
                page_urls.append(elem.text.strip())
    return sub_sitemaps, page_urls


def parse_sitemaps_from_robots(robots_text: str) -> list[str]:
    urls: list[str] = []
    for line in (robots_text or "").splitlines():
        m = re.match(r"^\s*Sitemap:\s*(\S+)", line, re.IGNORECASE)
        if m:
            candidate = m.group(1).strip()
            if candidate.startswith(("http://", "https://")):
                urls.append(candidate)
    return urls


def _sitemap_priority_key(url: str) -> tuple[int, str]:
    low = url.lower()
    if any(h in low for h in _PRIORITY_SITEMAP_HINTS):
        return (0, low)
    return (1, low)


def _should_skip_sitemap(url: str) -> bool:
    low = url.lower()
    return any(bad in low for bad in _SKIP_SITEMAP_HINTS)


def _load_robots_parser(base_url: str) -> urllib.robotparser.RobotFileParser | None:
    parsed = urllib.parse.urlparse(base_url)
    robots_url = f"{parsed.scheme}://{parsed.netloc}/robots.txt"
    try:
        raw = _http_get_bytes(robots_url, timeout=12.0, max_bytes=512 * 1024)
        rp = urllib.robotparser.RobotFileParser()
        rp.parse(raw.decode("utf-8", errors="replace").splitlines())
        return rp
    except Exception:
        return None


def _is_candidate_recipe_url(url: str, pattern: re.Pattern[str] | None) -> bool:
    low = (url or "").strip().lower()
    if not low.startswith(("http://", "https://")):
        return False
    if any(bad in low for bad in _NON_RECIPE_URL_HINTS):
        return False
    if pattern is not None and not pattern.search(url):
        return False
    return _looks_like_direct_recipe_url(url) or (pattern is not None and bool(pattern.search(url)))


def discover_recipe_urls(
    spec: SourceSpec,
    *,
    max_urls: int = 1000,
    delay: float = 0.4,
    max_sub_sitemaps: int = 12,
) -> list[str]:
    pattern = re.compile(spec.url_include_regex, re.IGNORECASE) if spec.url_include_regex else None
    queue: list[tuple[str, int]] = [(u, 0) for u in spec.sitemap_urls]
    visited_sitemaps: set[str] = set()
    found_urls: list[str] = []
    seen_urls: set[str] = set()
    sub_fetched = 0

    while queue and len(found_urls) < max_urls:
        sm_url, depth = queue.pop(0)
        if sm_url in visited_sitemaps or depth > 2:
            continue
        visited_sitemaps.add(sm_url)
        try:
            raw = _http_get_bytes(sm_url, timeout=18.0, max_bytes=8 * 1024 * 1024)
        except Exception:
            continue
        if sm_url.lower().endswith("robots.txt"):
            discovered = parse_sitemaps_from_robots(raw.decode("utf-8", errors="replace"))
            discovered = [u for u in discovered if not _should_skip_sitemap(u)]
            discovered.sort(key=_sitemap_priority_key)
            for d in discovered[:max_sub_sitemaps]:
                queue.append((d, depth + 1))
            time.sleep(min(delay, 0.3))
            continue

        subs, pages = parse_sitemap_xml(raw)
        if subs and sub_fetched < max_sub_sitemaps:
            filtered_subs = [u for u in subs if not _should_skip_sitemap(u)]
            filtered_subs.sort(key=_sitemap_priority_key)
            for sub in filtered_subs:
                if sub_fetched >= max_sub_sitemaps:
                    break
                if sub not in visited_sitemaps:
                    queue.append((sub, depth + 1))
                    sub_fetched += 1
        for purl in pages:
            norm = purl.strip().lower().rstrip("/")
            if norm in seen_urls:
                continue
            if _is_candidate_recipe_url(purl, pattern):
                seen_urls.add(norm)
                found_urls.append(purl.strip())
                if len(found_urls) >= max_urls:
                    break
        time.sleep(min(delay, 0.3))
    return found_urls


def _fetch_sitemap_source(
    spec: SourceSpec,
    *,
    db_path: Path | None,
    existing_urls: set[str],
    per_site_limit: int,
    delay: float,
    skip_robots: bool,
    dry_run: bool,
) -> dict[str, Any]:
    summary: dict[str, Any] = {"source": spec.name, "group": spec.group, "focus": spec.focus, "status": "ok", "imported": 0, "skipped": 0, "discovered": 0, "errors": 0}
    candidates = discover_recipe_urls(spec, max_urls=max(per_site_limit * 3, 200), delay=delay)
    summary["discovered"] = len(candidates)
    if not candidates:
        summary["status"] = "no_sitemap_urls"
        return summary

    fresh_candidates = [u for u in candidates if u.strip().lower().rstrip("/") not in existing_urls]
    if dry_run:
        summary["wouldFetch"] = min(len(fresh_candidates), per_site_limit)
        summary["sampleUrls"] = fresh_candidates[:5]
        return summary

    rp = None if skip_robots else _load_robots_parser(spec.sitemap_urls[0])
    batch: list[dict[str, Any]] = []
    fetched = 0
    for url in fresh_candidates:
        if fetched >= per_site_limit:
            break
        if rp is not None:
            try:
                if not rp.can_fetch(USER_AGENT, url):
                    summary["skipped"] += 1
                    continue
            except Exception:
                pass
        try:
            raw = _http_get_bytes(url, timeout=15.0)
            html_text = raw.decode("utf-8", errors="replace")
            extracted = extract_json_ld_recipes_from_html(
                html_text,
                page_url=url,
                source_name=spec.name,
                language=spec.language,
            )
            if extracted:
                batch.extend(extracted)
                existing_urls.add(url.strip().lower().rstrip("/"))
                fetched += 1
            else:
                summary["skipped"] += 1
        except urllib.error.HTTPError as exc:
            summary["errors"] += 1
            if exc.code in (403, 429):
                summary["status"] = f"rate_limited_or_blocked_http_{exc.code}"
                print(f"  [!] {spec.name}: HTTP {exc.code} — Portal wird übersprungen, fahre fort.", flush=True)
                break
        except Exception:
            summary["errors"] += 1
            if summary["errors"] >= 8 and fetched == 0:
                summary["status"] = "unreachable"
                break
        time.sleep(max(0.2, delay))

    if batch:
        res = upsert_recipes_bulk(
            batch,
            source_name=spec.name,
            file_path=spec.sitemap_urls[0],
            db_path=db_path,
            recompute_clusters=False,
            notes=f"sitemap:{spec.focus}",
        )
        summary["imported"] = res["imported"]
        summary["skipped"] += res["skipped"]
    return summary


def _fetch_themealdb_source(
    spec: SourceSpec,
    *,
    db_path: Path | None,
    cache_dir: Path,
    delay: float,
    dry_run: bool,
) -> dict[str, Any]:
    summary: dict[str, Any] = {"source": spec.name, "group": spec.group, "focus": spec.focus, "status": "ok", "imported": 0, "skipped": 0}
    if dry_run:
        summary["wouldFetch"] = "a-z"
        return summary
    meals: list[dict[str, Any]] = []
    for ch in "abcdefghijklmnopqrstuvwxyz":
        try:
            raw = _http_get_bytes(f"{spec.url}{ch}", timeout=15.0)
            payload = json.loads(raw.decode("utf-8", errors="replace"))
            batch = payload.get("meals") or []
            if isinstance(batch, list):
                meals.extend(batch)
        except Exception:
            continue
        time.sleep(min(delay, 0.25))
    if not meals:
        summary["status"] = "empty"
        return summary
    cache_dir.mkdir(parents=True, exist_ok=True)
    cache_file = cache_dir / "themealdb_all.json"
    cache_file.write_text(json.dumps({"meals": meals}, ensure_ascii=False), encoding="utf-8")
    res = upsert_recipes_bulk(
        iter_themealdb(cache_file),
        source_name=spec.name,
        file_path=str(cache_file),
        db_path=db_path,
        recompute_clusters=False,
        notes="themealdb_api_a_z",
    )
    summary["imported"] = res["imported"]
    summary["skipped"] = res["skipped"]
    return summary


def _fetch_dump_source(
    spec: SourceSpec,
    *,
    db_path: Path | None,
    cache_dir: Path,
    dump_limit: int,
    refresh_dumps: bool,
    dry_run: bool,
) -> dict[str, Any]:
    dest = cache_dir / spec.filename
    summary: dict[str, Any] = {"source": spec.name, "group": spec.group, "focus": spec.focus, "status": "ok", "imported": 0, "skipped": 0, "file": str(dest)}
    if dry_run:
        summary["url"] = spec.url
        summary["cached"] = dest.is_file()
        return summary
    print(f"  [↓] Lade/prüfe Dump {spec.name} ({spec.url}) …", flush=True)
    _download_dump(spec.url, dest, refresh=refresh_dumps)

    parser_map = {
        "wikibooks_de": iter_wikibooks_de,
        "wikibooks_en": iter_wikibooks_en,
        "openrecipes": iter_openrecipes,
    }
    parser = parser_map[spec.dump_format]

    def _limited() -> Any:
        count = 0
        for item in parser(dest):
            yield item
            count += 1
            if dump_limit > 0 and count >= dump_limit:
                break

    res = upsert_recipes_bulk(
        _limited(),
        source_name=spec.name,
        file_path=str(dest),
        db_path=db_path,
        recompute_clusters=False,
        notes=f"dump:{spec.dump_format}",
    )
    summary["imported"] = res["imported"]
    summary["skipped"] = res["skipped"]
    return summary


def _select_sources(args: argparse.Namespace) -> list[SourceSpec]:
    if args.sources:
        names = [n.strip() for n in args.sources.split(",") if n.strip()]
        selected: list[SourceSpec] = []
        for n in names:
            if n not in _SOURCE_BY_NAME:
                raise SystemExit(f"Unbekannte Quelle: {n}. Verfügbar: {', '.join(sorted(_SOURCE_BY_NAME))}")
            selected.append(_SOURCE_BY_NAME[n])
        return selected

    groups: set[str] = set()
    if args.all:
        groups.update({"open_dumps", "de_cooking", "de_baking"})
    if args.include_open_dumps:
        groups.add("open_dumps")
    if args.include_de_cooking:
        groups.add("de_cooking")
    if args.include_de_baking:
        groups.add("de_baking")
    if not groups:
        groups.update({"open_dumps", "de_cooking", "de_baking"})
    return [s for s in SOURCE_REGISTRY if s.group in groups]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Multi-Quellen-Fetcher für SparKüche recipes_catalog.db (Kochen & Backen).")
    parser.add_argument("--list-sources", action="store_true", help="Alle konfigurierten Quellen anzeigen.")
    parser.add_argument("--all", action="store_true", help="Alle Quellen (Open Dumps + DE Kochen + DE Backen) abrufen.")
    parser.add_argument("--include-open-dumps", action="store_true", help="Offene Bulk-Dumps (Wikibooks DE/EN, Open Recipe Data, TheMealDB).")
    parser.add_argument("--include-de-cooking", action="store_true", help="Bekannte deutsche Kochportale via Sitemap + Schema.org.")
    parser.add_argument("--include-de-baking", action="store_true", help="Bekannte deutsche Back- & Brotportale via Sitemap + Schema.org.")
    parser.add_argument("--sources", type=str, default="", help="Kommagetrennte Liste bestimmter Quellen-Namen.")
    parser.add_argument("--per-site-limit", type=int, default=250, help="Max. neue Rezepte pro Portal (Standard: 250).")
    parser.add_argument("--dump-limit", type=int, default=0, help="Max. Rezepte pro großem Bulk-Dump (0 = alle).")
    parser.add_argument("--delay", type=float, default=0.8, help="Höfliche Pause in Sekunden pro Portal-Anfrage (Standard: 0.8).")
    parser.add_argument("--cache-dir", type=Path, default=_DEFAULT_CACHE_DIR, help="Cache-Ordner für heruntergeladene Bulk-Dumps.")
    parser.add_argument("--db", type=Path, default=None, help="Optionaler Zielpfad (Standard: data/recipes_catalog.db).")
    parser.add_argument("--refresh-dumps", action="store_true", help="Gecachte Dumps erneut herunterladen.")
    parser.add_argument("--skip-robots", action="store_true", help="robots.txt-Prüfung überspringen (Standard: respektiert).")
    parser.add_argument("--dry-run", action="store_true", help="Nur Sitemaps/URLs prüfen, nichts importieren.")
    args = parser.parse_args(argv)

    if args.list_sources:
        rows = [
            {"name": s.name, "group": s.group, "kind": s.kind, "language": s.language, "focus": s.focus}
            for s in SOURCE_REGISTRY
        ]
        print(json.dumps(rows, indent=2, ensure_ascii=False))
        return 0

    selected = _select_sources(args)
    existing_urls = set() if args.dry_run else get_existing_source_urls(args.db)
    results: list[dict[str, Any]] = []

    print(f"Starte Multi-Quellen-Import ({len(selected)} Quellen, bereits bekannt: {len(existing_urls)} URLs) …", flush=True)
    for spec in selected:
        print(f"-> Quelle: {spec.name} [{spec.group} · {spec.focus} · {spec.language}]", flush=True)
        try:
            if spec.kind == "dump":
                res = _fetch_dump_source(
                    spec,
                    db_path=args.db,
                    cache_dir=args.cache_dir,
                    dump_limit=args.dump_limit,
                    refresh_dumps=args.refresh_dumps,
                    dry_run=args.dry_run,
                )
            elif spec.kind == "themealdb":
                res = _fetch_themealdb_source(
                    spec,
                    db_path=args.db,
                    cache_dir=args.cache_dir,
                    delay=args.delay,
                    dry_run=args.dry_run,
                )
            else:
                res = _fetch_sitemap_source(
                    spec,
                    db_path=args.db,
                    existing_urls=existing_urls,
                    per_site_limit=max(1, args.per_site_limit),
                    delay=max(0.2, args.delay),
                    skip_robots=args.skip_robots,
                    dry_run=args.dry_run,
                )
        except Exception as exc:
            res = {"source": spec.name, "group": spec.group, "focus": spec.focus, "status": "error", "error": str(exc), "imported": 0, "skipped": 0}
        print(f"   Ergebnis: {json.dumps(res, ensure_ascii=False)}", flush=True)
        results.append(res)

    if not args.dry_run:
        print("Berechne Dubletten-Cluster & Qualitäts-Gewinner neu …", flush=True)
        clusters = recompute_clusters(args.db)
        stats = get_catalog_stats(args.db)
        print(
            json.dumps(
                {
                    "runs": results,
                    "rebuiltClusters": clusters,
                    "catalogStats": stats,
                },
                indent=2,
                ensure_ascii=False,
            )
        )
    else:
        print(json.dumps({"dryRun": True, "runs": results}, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
