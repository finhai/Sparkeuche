"""SSRF-sichere HTTP-Hilfsfunktionen und Pfad-Eingrenzung auf data/."""

from __future__ import annotations

import contextvars
import ipaddress
import socket
import ssl
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse

from config import DATA_DIR

ALLOWED_IMAGE_EXTENSIONS: frozenset[str] = frozenset({".png", ".jpg", ".jpeg", ".webp", ".gif"})
DEFAULT_USER_AGENT = "SparKuecheLocal/1.0 (+http://sparkueche.local)"
BROWSER_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
_SSL_LOCK = threading.Lock()
_CACHED_SSL_CONTEXT: ssl.SSLContext | None = None
_SCOPED_HTTP_CLIENT: contextvars.ContextVar[Any] = contextvars.ContextVar(
    "sparkueche_scoped_http_client", default=None
)
_SCOPED_DNS_CACHE: contextvars.ContextVar[dict[tuple[str, int], bool] | None] = contextvars.ContextVar(
    "sparkueche_scoped_dns_cache", default=None
)
_RESOLVED_DEFAULT_DATA_DIR: Path | None = None


def _get_ssl_context() -> ssl.SSLContext:
    global _CACHED_SSL_CONTEXT
    if _CACHED_SSL_CONTEXT is None:
        with _SSL_LOCK:
            if _CACHED_SSL_CONTEXT is None:
                _CACHED_SSL_CONTEXT = ssl.create_default_context()
    return _CACHED_SSL_CONTEXT


@contextmanager
def http_client_session(
    *,
    timeout: float = 10.0,
    max_connections: int = 16,
    max_keepalive_connections: int = 8,
) -> Iterator[None]:
    """Teilt einen begrenzten httpx.Client mit Keep-Alive über mehrere safe_get-Aufrufe hinweg."""
    import httpx

    existing = _SCOPED_HTTP_CLIENT.get()
    if existing is not None:
        yield
        return
    limits = httpx.Limits(
        max_keepalive_connections=max(1, int(max_keepalive_connections)),
        max_connections=max(1, int(max_connections)),
    )
    req_timeout = httpx.Timeout(connect=5.0, read=float(timeout), write=5.0, pool=5.0)
    dns_cache: dict[tuple[str, int], bool] = {}
    with httpx.Client(
        follow_redirects=False,
        timeout=req_timeout,
        verify=_get_ssl_context(),
        limits=limits,
    ) as client:
        client_token = _SCOPED_HTTP_CLIENT.set(client)
        dns_token = _SCOPED_DNS_CACHE.set(dns_cache)
        try:
            yield
        finally:
            _SCOPED_DNS_CACHE.reset(dns_token)
            _SCOPED_HTTP_CLIENT.reset(client_token)


def _is_forbidden_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    return (
        ip_obj.is_private
        or ip_obj.is_loopback
        or ip_obj.is_link_local
        or ip_obj.is_multicast
        or ip_obj.is_reserved
        or ip_obj.is_unspecified
    )


def validate_public_http_url(url: str, *, allow_private: bool = False) -> str:
    """Validiert eine HTTP/HTTPS-URL gegen private/lokale Ziele per DNS-Auflösung."""
    cleaned = (url or "").strip()
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https"):
        raise ValueError(f"Unzulässiges URL-Schema: {parsed.scheme!r}")
    hostname = (parsed.hostname or "").strip().lower()
    if not hostname:
        raise ValueError("URL enthält keinen Hostnamen.")

    if not allow_private:
        if parsed.username is not None or parsed.password is not None:
            raise ValueError("URLs mit eingebetteten Zugangsdaten sind nicht erlaubt.")
        if hostname == "localhost" or hostname.endswith(".local") or hostname.endswith(".localhost"):
            raise ValueError(f"Lokaler Hostname nicht erlaubt: {hostname}")
        try:
            literal_ip = ipaddress.ip_address(hostname)
        except ValueError:
            literal_ip = None
        if literal_ip is not None:
            if _is_forbidden_ip(literal_ip):
                raise ValueError(f"Nicht-öffentliche IP nicht erlaubt: {hostname}")
            return cleaned
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
        dns_cache = _SCOPED_DNS_CACHE.get()
        cache_key = (hostname, port)
        if dns_cache is not None and dns_cache.get(cache_key) is True:
            return cleaned
        try:
            infos = socket.getaddrinfo(hostname, port, type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise ValueError(f"Hostname konnte nicht aufgelöst werden: {hostname}") from exc
        if not infos:
            raise ValueError(f"Keine DNS-Adresse für {hostname}")
        for info in infos:
            addr = info[4][0]
            ip_obj = ipaddress.ip_address(addr.split("%", 1)[0])
            if _is_forbidden_ip(ip_obj):
                raise ValueError(f"DNS-Ziel zeigt auf nicht-öffentliche IP: {addr}")
        if dns_cache is not None and len(dns_cache) < 256:
            dns_cache[cache_key] = True
    return cleaned


def _execute_get_with_client(
    client: Any,
    url: str,
    *,
    req_headers: dict[str, str],
    req_timeout: Any,
    allow_private: bool,
    max_bytes: int,
    max_redirects: int,
) -> tuple[int, dict[str, str], bytes, str]:
    current_url = url
    for _ in range(max_redirects + 1):
        with client.stream("GET", current_url, headers=req_headers, timeout=req_timeout) as resp:
            if resp.status_code in (301, 302, 303, 307, 308):
                location = resp.headers.get("location", "").strip()
                if not location:
                    return resp.status_code, dict(resp.headers), b"", current_url
                current_url = validate_public_http_url(urljoin(current_url, location), allow_private=allow_private)
                continue
            chunks: list[bytes] = []
            total = 0
            for chunk in resp.iter_bytes():
                total += len(chunk)
                if total > max_bytes:
                    raise ValueError(f"Antwort überschreitet Limit von {max_bytes} Bytes.")
                chunks.append(chunk)
            return resp.status_code, dict(resp.headers), b"".join(chunks), str(resp.url)
    raise ValueError("Zu viele HTTP-Weiterleitungen.")


def safe_get(
    url: str,
    *,
    headers: dict[str, str] | None = None,
    timeout: float = 10.0,
    allow_private: bool = False,
    max_bytes: int = 8 * 1024 * 1024,
    max_redirects: int = 4,
) -> tuple[int, dict[str, str], bytes, str]:
    """Führt einen HTTP-GET mit Redirect-Hop-Prüfung und Byte-Limit aus."""
    import httpx

    req_headers = {"User-Agent": DEFAULT_USER_AGENT}
    if headers:
        req_headers.update(headers)

    current_url = validate_public_http_url(url, allow_private=allow_private)
    req_timeout = httpx.Timeout(connect=5.0, read=float(timeout), write=5.0, pool=5.0)
    scoped_client = _SCOPED_HTTP_CLIENT.get()
    if scoped_client is not None:
        return _execute_get_with_client(
            scoped_client,
            current_url,
            req_headers=req_headers,
            req_timeout=req_timeout,
            allow_private=allow_private,
            max_bytes=max_bytes,
            max_redirects=max_redirects,
        )
    ssl_ctx = _get_ssl_context()
    with httpx.Client(follow_redirects=False, timeout=req_timeout, verify=ssl_ctx) as client:
        return _execute_get_with_client(
            client,
            current_url,
            req_headers=req_headers,
            req_timeout=req_timeout,
            allow_private=allow_private,
            max_bytes=max_bytes,
            max_redirects=max_redirects,
        )


def safe_http_get_bytes(
    url: str,
    *,
    headers: dict[str, str] | None = None,
    timeout: float = 10.0,
    max_bytes: int = 5 * 1024 * 1024,
) -> tuple[bytes, str] | None:
    """Lädt ausschließlich öffentliche Bild-/Asset-Bytes sicher herunter."""
    try:
        status, _, body, final_url = safe_get(
            url,
            headers=headers,
            timeout=timeout,
            allow_private=False,
            max_bytes=max_bytes,
        )
        if 200 <= status < 300 and body:
            return body, final_url
    except Exception:
        return None
    return None


def safe_http_get_json_status(
    url: str,
    *,
    headers: dict[str, str] | None = None,
    timeout: float = 10.0,
    allow_private: bool = False,
    max_bytes: int = 4 * 1024 * 1024,
) -> tuple[Any | None, int, str]:
    """Lädt JSON sicher und liefert (daten, http_status, fehlertext) zurück."""
    import json

    try:
        status, _, body, _ = safe_get(
            url,
            headers=headers,
            timeout=timeout,
            allow_private=allow_private,
            max_bytes=max_bytes,
        )
        if 200 <= status < 300:
            if not body:
                return None, status, "Leere Antwort"
            try:
                return json.loads(body.decode("utf-8", errors="replace")), status, ""
            except ValueError:
                return None, status, "Ungültiges JSON"
        return None, status, f"HTTP {status}"
    except Exception as exc:
        msg = f"{type(exc).__name__}: {exc}".strip()
        return None, 0, msg[:160]


def safe_http_get_json(
    url: str,
    *,
    headers: dict[str, str] | None = None,
    timeout: float = 10.0,
    allow_private: bool = False,
    max_bytes: int = 4 * 1024 * 1024,
) -> Any | None:
    data, _, _ = safe_http_get_json_status(
        url,
        headers=headers,
        timeout=timeout,
        allow_private=allow_private,
        max_bytes=max_bytes,
    )
    return data


def _default_data_root() -> Path:
    global _RESOLVED_DEFAULT_DATA_DIR
    if _RESOLVED_DEFAULT_DATA_DIR is None:
        _RESOLVED_DEFAULT_DATA_DIR = DATA_DIR.resolve()
    return _RESOLVED_DEFAULT_DATA_DIR


def is_confined_data_image_path(
    raw_path: str | Path,
    *,
    data_root: Path | None = None,
    user_id: int | None = None,
) -> bool:
    """Prüft, dass ein lokaler Bildpfad sicher innerhalb von data/ (bzw. dem eigenen Benutzerordner) liegt."""
    if not raw_path:
        return False
    text = str(raw_path).strip()
    if not text or text.startswith(("http://", "https://", "data:")):
        return False
    root = data_root.resolve() if data_root is not None else _default_data_root()
    try:
        candidate = Path(text)
        if not candidate.is_absolute():
            candidate = (root.parent / candidate).resolve()
        else:
            candidate = candidate.resolve()
        rel = candidate.relative_to(root)
    except (OSError, ValueError):
        return False
    if candidate.suffix.lower() not in ALLOWED_IMAGE_EXTENSIONS:
        return False
    if user_id is None:
        return True
    uid = int(user_id)
    top = rel.parts[0] if rel.parts else ""
    if top == f"user_{uid}" or top in ("ingredient_icons", "offer_images", "catalog_images"):
        return True
    if uid == 1 and top == "product_images":
        return True
    return False
