"""100 % lokaler Ollama-Client mit Streaming, <think>-Bereinigung, Retries und Modell-Unload."""

from __future__ import annotations

import base64
import gc
import io
import json
import logging
import os
import re
import time
from collections import Counter
from collections.abc import Callable
from typing import Any, TypeVar

from pydantic import BaseModel

from config import (
    ensure_ollama_prefix,
    get_default_dual_llm_enabled,
    get_default_ram_min_free_mb,
    get_default_ram_model,
    get_default_recipe_model,
    get_default_vision_model,
    get_ollama_base_url,
    strip_ollama_prefix,
)
from services.job_progress import JobCancelledError
from services.llm_queue import (
    LLMOverloadError,
    acquire_llm_slot,
    classify_task_kind,
    emit_progress,
    get_available_ram_mb,
    resolve_dual_llm_route,
)

logger = logging.getLogger("services.local_llm")

TModel = TypeVar("TModel", bound=BaseModel)

_THINK_RE = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)
_FENCE_RE = re.compile(r"```(?:json)?\s*(.*?)```", re.DOTALL | re.IGNORECASE)


def strip_think_blocks(text: str) -> str:
    """Entfernt optionale <think>...</think>-Abschnitte aus lokalen Modellantworten."""
    cleaned = _THINK_RE.sub("", text or "")
    if "<think>" in cleaned.lower():
        cleaned = re.split(r"<think>", cleaned, flags=re.IGNORECASE)[0]
    return cleaned.strip()


_TRAILING_COMMA_RE = re.compile(r",\s*([}\]])")


def _loads_relaxed_json(text: str) -> Any:
    try:
        return json.loads(text)
    except ValueError:
        repaired = _TRAILING_COMMA_RE.sub(r"\1", text)
        return json.loads(repaired)


def extract_json_payload(raw_text: str) -> Any:
    """Extrahiert JSON-Objekte oder -Arrays robust aus Text- oder Markdown-Codeblöcken."""
    cleaned = strip_think_blocks(raw_text)
    if not cleaned:
        raise ValueError("Leere Antwort vom lokalen Modell.")
    try:
        return _loads_relaxed_json(cleaned)
    except ValueError:
        pass

    for match in _FENCE_RE.finditer(cleaned):
        candidate = match.group(1).strip()
        try:
            return _loads_relaxed_json(candidate)
        except ValueError:
            continue

    first_obj = cleaned.find("{")
    first_arr = cleaned.find("[")
    starts = [idx for idx in (first_obj, first_arr) if idx != -1]
    for start in sorted(starts):
        opener = cleaned[start]
        closer = "}" if opener == "{" else "]"
        end = cleaned.rfind(closer)
        if end > start:
            snippet = cleaned[start : end + 1]
            try:
                return _loads_relaxed_json(snippet)
            except ValueError:
                continue
    raise ValueError("Antwort enthielt kein gültiges JSON.")


_VALID_ROTATIONS = (0, 90, 180, 270)


def normalize_quarter_turn(value: Any) -> int:
    """Normalisiert eine Drehungsangabe strikt auf 0, 90, 180 oder 270 Grad im Uhrzeigersinn."""
    try:
        deg = int(round(float(value)))
    except (TypeError, ValueError):
        return 0
    snapped = (round(deg / 90) * 90) % 360
    return snapped if snapped in _VALID_ROTATIONS else 0


def _apply_transpose_clockwise(img: Any, rotate_deg: int, image_mod: Any) -> Any:
    deg = normalize_quarter_turn(rotate_deg)
    if deg == 90:
        return img.transpose(image_mod.Transpose.ROTATE_270)
    if deg == 180:
        return img.transpose(image_mod.Transpose.ROTATE_180)
    if deg == 270:
        return img.transpose(image_mod.Transpose.ROTATE_90)
    return img


def rotate_image_bytes(
    image_bytes: bytes,
    rotate_deg: int = 0,
    *,
    max_side: int = 1280,
    quality: int = 82,
) -> bytes:
    """Wendet EXIF-Ausrichtung und eine optionale 90°-Schritte-Drehung speicherschonend als JPEG an."""
    deg = normalize_quarter_turn(rotate_deg)
    if deg == 0:
        return image_bytes
    try:
        import pillow_heif

        pillow_heif.register_heif_opener()
    except ImportError:
        pass
    from PIL import Image, ImageOps

    from services.receipt_enhance import _ENHANCE_LOCK, _MAX_SAFE_IMAGE_PIXELS

    if getattr(Image, "MAX_IMAGE_PIXELS", None) is None or Image.MAX_IMAGE_PIXELS > _MAX_SAFE_IMAGE_PIXELS:
        Image.MAX_IMAGE_PIXELS = _MAX_SAFE_IMAGE_PIXELS

    with _ENHANCE_LOCK:
        with Image.open(io.BytesIO(image_bytes)) as img:
            upright = ImageOps.exif_transpose(img)
            upright.thumbnail((max_side * 2, max_side * 2), Image.Resampling.LANCZOS)
            rotated = _apply_transpose_clockwise(upright, deg, Image)
            if rotated is not upright:
                upright.close()
            if rotated.mode != "RGB":
                rgb = rotated.convert("RGB")
                rotated.close()
                rotated = rgb
            rotated.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            rotated.save(buf, format="JPEG", quality=quality, optimize=True)
            data = buf.getvalue()
            buf.close()
            rotated.close()
    return data


def prepare_image_base64(
    image_bytes: bytes,
    *,
    max_side: int = 1280,
    quality: int = 82,
    rotate_deg: int = 0,
) -> str:
    """Skaliert, EXIF-korrigiert und dreht PNG/JPG/WEBP/HEIC-Uploads speicherschonend als JPEG."""
    try:
        import pillow_heif

        pillow_heif.register_heif_opener()
    except ImportError:
        pass
    from PIL import Image, ImageOps

    from services.receipt_enhance import _ENHANCE_LOCK, _MAX_SAFE_IMAGE_PIXELS

    if getattr(Image, "MAX_IMAGE_PIXELS", None) is None or Image.MAX_IMAGE_PIXELS > _MAX_SAFE_IMAGE_PIXELS:
        Image.MAX_IMAGE_PIXELS = _MAX_SAFE_IMAGE_PIXELS

    with _ENHANCE_LOCK:
        with Image.open(io.BytesIO(image_bytes)) as img:
            upright = ImageOps.exif_transpose(img)
            upright.thumbnail((max_side * 2, max_side * 2), Image.Resampling.LANCZOS)
            rotated = _apply_transpose_clockwise(upright, rotate_deg, Image)
            if rotated is not upright:
                upright.close()
            if rotated.mode != "RGB":
                rgb = rotated.convert("RGB")
                rotated.close()
                rotated = rgb
            rotated.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            rotated.save(buf, format="JPEG", quality=quality, optimize=True)
            encoded = base64.b64encode(buf.getvalue()).decode("ascii")
            buf.close()
            rotated.close()
            return encoded


def _unload_model_best_effort(base_url: str, model_name: str) -> None:
    if not model_name:
        return
    try:
        import httpx

        httpx.post(
            f"{base_url}/api/generate",
            json={"model": strip_ollama_prefix(model_name), "keep_alive": 0, "prompt": ""},
            timeout=6.0,
        )
    except Exception:
        return


def _unload_other_ollama_models(base_url: str, keep_model: str) -> None:
    """Entlädt andere aktuell geladene Ollama-Modelle über /api/ps, um RAM/VRAM-OOM zu verhindern."""
    target = strip_ollama_prefix(keep_model).lower()
    try:
        import httpx

        resp = httpx.get(f"{base_url}/api/ps", timeout=2.5)
        if resp.status_code != 200:
            return
        models = (resp.json() or {}).get("models") or []
    except Exception:
        return
    for entry in models:
        if not isinstance(entry, dict):
            continue
        loaded_name = str(entry.get("name") or entry.get("model") or "").strip()
        if not loaded_name:
            continue
        if strip_ollama_prefix(loaded_name).lower() == target:
            continue
        _unload_model_best_effort(base_url, loaded_name)


def _resolve_num_thread(num_thread: int | None) -> int | None:
    raw = num_thread
    if raw is None:
        env_val = (os.getenv("SPARKUECHE_LLM_NUM_THREAD") or "").strip()
        if not env_val:
            return None
        try:
            raw = int(env_val)
        except ValueError:
            return None
    clamped = max(0, min(32, int(raw)))
    return clamped if clamped > 0 else None


def ollama_chat_text(
    messages: list[dict[str, Any]],
    *,
    model: str | None = None,
    task_label: str = "Lokale Anfrage",
    user_label: str = "Lokal",
    expect_json: bool = False,
    think: bool | None = None,
    temperature: float = 0.25,
    base_url: str | None = None,
    num_thread: int | None = None,
    num_gpu: int | None = None,
    lane: str = "vram",
    min_ram_mb: float | None = None,
    cooldown_s: float | None = None,
    batch_same_model: bool = True,
    num_ctx: int | None = None,
    progress_cb: Callable[..., Any] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> str:
    """Streamt /api/chat über die Warteschlange (VRAM-FIFO oder paralleler RAM-Offload) inkl. Live-Abbruch."""
    import httpx

    resolved_url = (base_url or get_ollama_base_url()).rstrip("/")
    prefixed_model = ensure_ollama_prefix(model or get_default_recipe_model())
    ollama_model = strip_ollama_prefix(prefixed_model)
    default_ctx = int(os.getenv("SPARKUECHE_OLLAMA_CTX") or "8192")
    resolved_ctx = max(1024, min(default_ctx, int(num_ctx))) if num_ctx is not None else default_ctx
    resolved_kind = classify_task_kind(task_label)
    if resolved_kind == "vision":
        keep_alive = (os.getenv("SPARKUECHE_VISION_KEEP_ALIVE") or "90s").strip()
    else:
        keep_alive = (os.getenv("SPARKUECHE_OLLAMA_KEEP_ALIVE") or "5m").strip()
    options: dict[str, Any] = {"num_ctx": resolved_ctx, "temperature": temperature}
    resolved_threads = _resolve_num_thread(num_thread)
    if resolved_threads is not None:
        options["num_thread"] = resolved_threads
    if num_gpu is not None:
        options["num_gpu"] = max(0, int(num_gpu))

    payload: dict[str, Any] = {
        "model": ollama_model,
        "messages": messages,
        "stream": True,
        "keep_alive": keep_alive,
        "options": options,
    }
    if expect_json:
        payload["format"] = "json"
    resolved_think = False if (expect_json and think is None) else think
    if resolved_think is not None:
        payload["think"] = bool(resolved_think)

    with acquire_llm_slot(
        task_label=task_label,
        model_name=prefixed_model,
        user_label=user_label,
        min_ram_mb=min_ram_mb,
        cooldown_s=cooldown_s,
        batch_same_model=batch_same_model,
        lane=lane,
        progress_cb=progress_cb,
        cancel_check=cancel_check,
    ) as slot:
        if slot.lane == "vram":
            avail = get_available_ram_mb()
            should_unload_others = (
                resolved_kind == "vision"
                or (avail is not None and avail < 5200)
                or (slot.previous_model and slot.previous_model != prefixed_model)
            )
            if should_unload_others:
                emit_progress(progress_cb, "Gebe Modell-Speicher für Anfrage frei …", phase="switching")
                _unload_other_ollama_models(resolved_url, ollama_model)
                if slot.previous_model and slot.previous_model != prefixed_model and (avail is not None and avail < 3800):
                    _unload_model_best_effort(resolved_url, slot.previous_model)

        chunks: list[str] = []
        last_emit = 0.0
        with httpx.Client(timeout=httpx.Timeout(connect=10.0, read=240.0, write=30.0, pool=10.0)) as client:
            for send_attempt in range(2):
                chunks.clear()
                with client.stream("POST", f"{resolved_url}/api/chat", json=payload) as resp:
                    if resp.status_code == 400 and "think" in payload and send_attempt == 0:
                        payload.pop("think", None)
                        continue
                    if resp.status_code >= 400:
                        err_body = ""
                        try:
                            err_body = resp.read().decode("utf-8", errors="replace").strip()[:260]
                        except Exception:
                            err_body = ""
                        logger.warning(
                            "Ollama HTTP %s (%s, %s): %s",
                            resp.status_code,
                            ollama_model,
                            task_label,
                            err_body or resp.reason_phrase,
                        )
                    resp.raise_for_status()
                    for line in resp.iter_lines():
                        if cancel_check and cancel_check():
                            raise JobCancelledError(f"'{task_label}' während der Generierung abgebrochen.")
                        if not line:
                            continue
                        frame = json.loads(line)
                        if frame.get("error"):
                            raise RuntimeError(f"Ollama-Fehler: {frame['error']}")
                        delta = ((frame.get("message") or {}).get("content")) or ""
                        if delta:
                            chunks.append(delta)
                        now = time.monotonic()
                        if progress_cb and (now - last_emit) >= 0.45:
                            joined = "".join(chunks)
                            emit_progress(
                                progress_cb,
                                f"{task_label} läuft ({len(joined)} Zeichen) …",
                                phase="streaming",
                                active_model=prefixed_model,
                                live_chars=len(joined),
                                live_snippet=joined[-160:].strip(),
                            )
                            last_emit = now
                        if frame.get("done"):
                            break
                break
        return strip_think_blocks("".join(chunks))


def ollama_chat_json(
    messages: list[dict[str, Any]],
    *,
    model: str | None = None,
    task_label: str = "Strukturierte Anfrage",
    user_label: str = "Lokal",
    retries: int = 2,
    temperature: float = 0.15,
    think: bool | None = False,
    base_url: str | None = None,
    num_thread: int | None = None,
    num_gpu: int | None = None,
    lane: str = "vram",
    min_ram_mb: float | None = None,
    cooldown_s: float | None = None,
    batch_same_model: bool = True,
    num_ctx: int | None = None,
    progress_cb: Callable[..., Any] | None = None,
    cancel_check: Callable[[], bool] | None = None,
) -> Any:
    last_err: Exception | None = None
    attempt_messages = list(messages)
    for attempt in range(retries + 1):
        raw = ""
        try:
            raw = ollama_chat_text(
                attempt_messages,
                model=model,
                task_label=task_label,
                user_label=user_label,
                expect_json=True,
                think=think,
                temperature=temperature,
                base_url=base_url,
                num_thread=num_thread,
                num_gpu=num_gpu,
                lane=lane,
                min_ram_mb=min_ram_mb,
                cooldown_s=cooldown_s,
                batch_same_model=batch_same_model,
                num_ctx=num_ctx,
                progress_cb=progress_cb,
                cancel_check=cancel_check,
            )
            if not raw.strip():
                raise ValueError(f"Leere Modellantwort bei '{task_label}'.")
            return extract_json_payload(raw)
        except JobCancelledError:
            raise
        except Exception as exc:
            last_err = exc
            if raw.strip():
                logger.warning(
                    "JSON-Auswertung '%s' (Versuch %d/%d) fehlgeschlagen: %s | Antwort-Auszug: %s",
                    task_label,
                    attempt + 1,
                    retries + 1,
                    exc,
                    raw.strip()[:240].replace("\n", " "),
                )
            msg_low = str(exc).lower()
            if any(tok in msg_low for tok in ("terminated", "out of memory", "cuda", "vram", "model requires more", "serverschutz")):
                break
            if attempt < retries:
                attempt_messages.append(
                    {"role": "user", "content": "Antworte ausschließlich mit einem gültigen JSON-Objekt ohne Erklärtext."}
                )
    raise RuntimeError(f"Lokale JSON-Auswertung fehlgeschlagen: {last_err}") from last_err


class LocalKitchenClient:
    """High-Level-Facade für Vision-Scans, Reste-Retter, Koch-Rückfragen und Wochenplanung."""

    def __init__(
        self,
        *,
        base_url: str | None = None,
        recipe_model: str | None = None,
        vision_model: str | None = None,
        user_label: str = "Lokal",
        num_thread: int | None = None,
        cooldown_s: float | None = None,
        batch_same_model: bool = True,
        dual_enabled: bool | None = None,
        ram_model: str | None = None,
        ram_min_free_mb: int | None = None,
    ) -> None:
        self.base_url = (base_url or get_ollama_base_url()).rstrip("/")
        self.recipe_model = ensure_ollama_prefix(recipe_model or get_default_recipe_model())
        self.vision_model = ensure_ollama_prefix(vision_model or get_default_vision_model())
        self.user_label = (user_label or "Lokal").strip() or "Lokal"
        self.num_thread = num_thread
        self.cooldown_s = cooldown_s
        self.batch_same_model = batch_same_model
        self.dual_enabled = get_default_dual_llm_enabled() if dual_enabled is None else bool(dual_enabled)
        self.ram_model = ensure_ollama_prefix(ram_model or get_default_ram_model())
        self.ram_min_free_mb = max(2048, int(ram_min_free_mb or get_default_ram_min_free_mb()))
        self.last_used_model: str = ""

    def _resolve_route(self, task_kind: str, vram_model: str) -> dict[str, Any]:
        return resolve_dual_llm_route(
            task_kind,
            dual_enabled=self.dual_enabled,
            ram_model=self.ram_model,
            ram_min_free_mb=self.ram_min_free_mb,
            vram_model=ensure_ollama_prefix(vram_model),
        )

    def _run_schema(
        self,
        schema_cls: type[TModel],
        messages: list[dict[str, Any]],
        *,
        model: str,
        task_label: str,
        task_kind: str | None = None,
        user_label: str | None = None,
        retries: int = 2,
        num_ctx: int | None = None,
        min_ram_mb: float | None = None,
        progress_cb: Callable[..., Any] | None = None,
        cancel_check: Callable[[], bool] | None = None,
    ) -> TModel:
        resolved_kind = task_kind or classify_task_kind(task_label)
        route = self._resolve_route(resolved_kind, model)
        self.last_used_model = ensure_ollama_prefix(route["model"])
        resolved_min_ram = route["min_ram_mb"] if min_ram_mb is None else min_ram_mb
        data = ollama_chat_json(
            messages,
            model=self.last_used_model,
            task_label=task_label,
            user_label=user_label or self.user_label,
            retries=retries,
            base_url=self.base_url,
            num_thread=self.num_thread,
            num_gpu=route["num_gpu"],
            lane=route["lane"],
            min_ram_mb=resolved_min_ram,
            cooldown_s=self.cooldown_s,
            batch_same_model=self.batch_same_model,
            num_ctx=num_ctx,
            progress_cb=progress_cb,
            cancel_check=cancel_check,
        )
        return schema_cls.model_validate(data)

    def _vision_min_free_ram_mb(self) -> int:
        raw = (os.getenv("SPARKUECHE_VISION_MIN_RAM_MB") or "512").strip()
        try:
            return max(0, int(raw))
        except ValueError:
            return 512

    def _is_vision_scan_enabled(self) -> bool:
        raw = (os.getenv("SPARKUECHE_VISION_SCAN_ENABLED") or "1").strip().lower()
        return raw not in ("0", "false", "no", "off")

    def _ensure_vision_ram_guard(self, task_label: str) -> None:
        if not self._is_vision_scan_enabled():
            raise LLMOverloadError(
                f"{task_label}: Server-Vision ist in der Server-Konfiguration deaktiviert "
                "(SPARKUECHE_VISION_SCAN_ENABLED=0). Bitte PDF-eBon, Browser-OCR oder Barcode-Scan nutzen.",
                status_code=503,
                retry_after=30,
            )
        min_ram = self._vision_min_free_ram_mb()
        if min_ram <= 0:
            return
        avail_ram = get_available_ram_mb()
        if avail_ram is not None and avail_ram < min_ram:
            raise LLMOverloadError(
                f"Serverschutz aktiv ({task_label}): Nur {avail_ram:.0f} MB freier RAM verfügbar "
                f"(Vision benötigt mind. {min_ram} MB). Bitte PDF-eBon, Browser-OCR oder Barcode-Scan nutzen.",
                status_code=503,
                retry_after=25,
            )

    @staticmethod
    def _image_looks_like_receipt(images: list[bytes]) -> bool:
        """Erkennt Kassenbon-Geometrie (Hochformat) oder Blue4est-Thermopapier ohne LLM-Aufruf."""
        if not images:
            return False
        try:
            from PIL import Image, ImageOps

            from services.receipt_enhance import _ENHANCE_LOCK, _MAX_SAFE_IMAGE_PIXELS, is_blue_thermal_paper

            if getattr(Image, "MAX_IMAGE_PIXELS", None) is None or Image.MAX_IMAGE_PIXELS > _MAX_SAFE_IMAGE_PIXELS:
                Image.MAX_IMAGE_PIXELS = _MAX_SAFE_IMAGE_PIXELS

            with _ENHANCE_LOCK:
                with Image.open(io.BytesIO(images[0])) as img:
                    upright = ImageOps.exif_transpose(img)
                    try:
                        w, h = upright.size
                        if w > 0 and (h / float(w)) >= 1.38:
                            return True
                        return is_blue_thermal_paper(upright)
                    finally:
                        upright.close()
        except Exception:
            return False

    @staticmethod
    def _norm_alnum_de(text: str) -> str:
        low = (text or "").lower()
        low = (
            low.replace("ä", "ae")
            .replace("ö", "oe")
            .replace("ü", "ue")
            .replace("ß", "ss")
        )
        return re.sub(r"[^a-z0-9]+", "", low)

    @staticmethod
    def _char_bigrams(token: str) -> set[str]:
        if len(token) < 2:
            return {token} if token else set()
        return {token[i : i + 2] for i in range(len(token) - 1)}

    @classmethod
    def _is_item_grounded_in_text(cls, item_name: str, source_text: str) -> bool:
        """Prüft, ob ein von der Text-KI gelieferter Artikelname tatsächlich Buchstaben-Belege im OCR-/Vision-Text hat."""
        src_norm = cls._norm_alnum_de(source_text)
        if not src_norm:
            return False
        raw_words = [
            cls._norm_alnum_de(w)
            for w in re.split(r"[\s/,()\-·]+", item_name or "")
        ]
        stop_words = {"bio", "mit", "und", "der", "die", "das", "frisch", "natur", "klein", "gross", "stk", "pack"}
        words = [w for w in raw_words if len(w) >= 3 and w not in stop_words]
        if not words:
            words = [w for w in raw_words if len(w) >= 2]
        if not words:
            return False
        src_tokens = [
            cls._norm_alnum_de(t)
            for t in re.split(r"[\s/,()\-·:;]+", source_text or "")
        ]
        src_tokens = [t for t in src_tokens if len(t) >= 3]
        for w in words:
            # Kurze Wörter exakt als Worttoken prüfen
            if len(w) <= 3:
                if any(w == st for st in src_tokens):
                    return True
                continue
            # Direkter Treffer innerhalb eines einzelnen OCR-Tokens (verhindert "Weizen" -> "Weizenmehl" Zufallstreffer nur wenn w < 0.65 * st)
            for st in src_tokens:
                if w == st:
                    return True
                if len(w) >= 4 and len(st) >= 4:
                    if (w in st or st in w) and (min(len(w), len(st)) / max(len(w), len(st))) >= 0.65:
                        return True
                    wb = cls._char_bigrams(w)
                    sb = cls._char_bigrams(st)
                    if wb and sb:
                        overlap = len(wb & sb) / max(len(wb), len(sb))
                        if overlap >= 0.68:
                            return True
        return False

    @classmethod
    def _is_llm_repair_grounded(cls, repaired: Any, source_text: str) -> bool:
        """Verwirft halluzinierte Einkaufslisten (z. B. 'Freier Reiter' + 10 generische Produkte) ohne OCR-Bezug."""
        items = list(getattr(repaired, "items", []) or [])
        if not items:
            return False
        src_norm = cls._norm_alnum_de(source_text)
        if len(src_norm) < 12:
            return False
        matched = sum(1 for it in items if cls._is_item_grounded_in_text(str(getattr(it, "name", "") or ""), source_text))
        if len(items) == 1:
            return matched >= 1 or (
                # Einzeltreffer mit stark verstümmeltem Wort wie 'Crry-y-St.35' -> 'Currywurst' zulassen,
                # wenn ein expliziter Preis-Treffer aus source_text übereinstimmt und Name kurz ist.
                any(
                    abs(float(getattr(items[0], "price_eur", 0.0) or 0.0) - float(m.replace(",", "."))) <= 0.02
                    for m in re.findall(r"\b\d{1,3}[.,]\d{2}\b", source_text or "")
                )
            )
        ratio = matched / float(len(items))
        if len(items) >= 3 and ratio < 0.45:
            return False
        return ratio >= 0.35

    @classmethod
    def _sanitize_llm_receipt_result(cls, res: Any, *, raw_ocr_text: str = "") -> Any:
        """Bereinigt typische 4B/8B-LLM-Artefakte: Multiplikator-Zeilen, Steuerbuchstabe 'B'->qty 8, T550->1550, Preise in qty, Hausnummern in amount."""
        from db.inventory_repo import sanitize_amount_label
        from services.offers.base import infer_inventory_category
        from services.receipt_ocr import (
            _CORRUPTED_TOTAL_NAME_RE,
            _classify_item,
            _is_tax_breakdown_line,
            expand_receipt_abbreviations,
            reconcile_shifted_receipt_multipliers,
        )

        mult_only_re = re.compile(
            r"^\s*\d+(?:[.,]\d+)?\s*(?:stk\.?|st\.?|stück|x|×|\*)?\s*[x×*]\s*\d+[.,]\d{2}\s*(?:€|eur)?\s*$",
            re.IGNORECASE,
        )
        noise_item_re = re.compile(
            r"^(?:summe|zwischensumme|gesamt(?:betrag)?|zu\s+zahlen|mwst|ust|steuer|netto|brutto|bra|bru|brt|"
            r"rückgeld|wechselgeld|geg\.?\s*(?:bar|mastercard|visa|ec|karte)|kunden[-\s]*beleg|tse|uid|"
            r"[abce8]\s*(?:=)?\s*(?:7|19|0|5|16)(?:[.,]0)?\s*%)\b",
            re.IGNORECASE,
        )
        vat_pct_only_re = re.compile(r"\b(?:7|19)(?:[.,]0)?\s*%", re.IGNORECASE)
        weight_unit_re = re.compile(r"\b(?:kg|g|ml|l|liter|gramm)\b", re.IGNORECASE)
        raw_has_8x = bool(re.search(r"\b8\s*(?:x|×|\*|stk\.?|st\.?)\b", raw_ocr_text or "", re.IGNORECASE))

        cleaned_items: list[Any] = []
        for it in list(getattr(res, "items", []) or []):
            raw_name = str(getattr(it, "name", "") or "").strip()
            if (
                len(raw_name) < 2
                or mult_only_re.match(raw_name)
                or noise_item_re.match(raw_name)
                or _is_tax_breakdown_line(raw_name)
                or _CORRUPTED_TOTAL_NAME_RE.match(raw_name)
                or (vat_pct_only_re.search(raw_name) and re.search(r"\d[.,]\d", raw_name))
            ):
                continue
            name = expand_receipt_abbreviations(raw_name) or raw_name
            price = round(max(0.0, float(getattr(it, "price_eur", 0.0) or 0.0)), 2)
            qty = float(getattr(it, "quantity", 1.0) or 1.0)
            amount = sanitize_amount_label(str(getattr(it, "amount", "") or ""), fallback_name=name) or "1 Stk."

            is_weight_amount = bool(weight_unit_re.search(amount)) and not re.match(r"^\d+(?:[.,]\d+)?\s*stk", amount, re.IGNORECASE)
            # Mehltype T550 -> 1550, unrealistische Großmengen oder negativer Müll
            if qty >= 50.0 or qty <= 0.0:
                qty = 1.0
            # Preis versehentlich in quantity kopiert (z. B. 0.75 für 0,75 €, 1.1 für 1,10 €)
            elif price > 0.0 and abs(qty - price) <= 0.01 and abs(qty - round(qty)) > 0.01:
                qty = 1.0
            # Nicht-ganzzahlige Menge bei Stückartikel ohne Gewichtseinheit (z. B. 1.1 × 1 Stk.)
            elif not is_weight_amount and abs(qty - round(qty)) > 0.01:
                qty = 1.0
            # Klassischer OCR-Fehler: Steuerbuchstabe 'B' wird als quantity=8 gelesen
            elif abs(qty - 8.0) < 0.01 and not raw_has_8x:
                qty = 1.0

            it.name = name
            it.quantity = round(qty, 2)
            it.amount = amount
            # Deterministische Kategorie-Korrektur, damit z. B. Romanasalat BIO nicht in Kühlung
            # oder WEIZENMEHL T550 / Glühwürmchen nicht in Backwaren/Kühlung landen.
            _inferred_cat, _inferred_days, confident = infer_inventory_category(name)
            if confident:
                inv_cat, shelf_days, budget_cat = _classify_item(name)
                it.category = inv_cat
                it.shelf_life_days = shelf_days
                it.budget_category = budget_cat
            cleaned_items.append(it)

        cleaned_items = reconcile_shifted_receipt_multipliers(cleaned_items, raw_ocr_text)
        res.items = cleaned_items
        if cleaned_items:
            c_sum = 0.0
            s_sum = 0.0
            o_sum = 0.0
            for it in cleaned_items:
                p = round(max(0.0, float(it.price_eur or 0.0)), 2)
                bcat = (it.budget_category or "").lower()
                inv_cat = (it.category or "").lower()
                if "snack" in bcat or "getränk" in bcat or "snack" in inv_cat or "getränk" in inv_cat:
                    s_sum += p
                elif "auswärts" in bcat or "sonstig" in bcat or "bäcker" in bcat:
                    o_sum += p
                else:
                    c_sum += p
            res.cooking_total_eur = round(c_sum, 2)
            res.snacks_total_eur = round(s_sum, 2)
            res.other_food_total_eur = round(o_sum, 2)
        else:
            res.cooking_total_eur = 0.0
            res.snacks_total_eur = 0.0
            res.other_food_total_eur = 0.0
        return res

    @staticmethod
    def _orient_receipt_blob_for_vision(blob: bytes) -> bytes:
        """Dreht quer fotografierte Kassenbons (90°/270° ohne EXIF) vor dem Vision-LLM aufrecht."""
        try:
            import shutil

            from PIL import Image, ImageOps

            from services.receipt_enhance import detect_text_orientation_axis_pil
            from services.receipt_ocr import _run_tesseract_pass

            with Image.open(io.BytesIO(blob)) as img:
                upright = ImageOps.exif_transpose(img)
                try:
                    axis = detect_text_orientation_axis_pil(upright)
                    if axis != "vertical":
                        return blob
                    candidates: list[tuple[int, bytes]] = []
                    for angle_ccw in (90, 270):
                        transpose = (
                            Image.Transpose.ROTATE_90 if angle_ccw == 90 else Image.Transpose.ROTATE_270
                        )
                        rot = upright.transpose(transpose)
                        try:
                            if rot.mode != "RGB":
                                rgb = rot.convert("RGB")
                                rot.close()
                                rot = rgb
                            buf = io.BytesIO()
                            rot.save(buf, format="JPEG", quality=88)
                            candidates.append((angle_ccw, buf.getvalue()))
                        finally:
                            rot.close()
                    if not candidates:
                        return blob
                    tess_bin = shutil.which("tesseract")
                    if tess_bin:
                        best_blob = candidates[0][1]
                        best_score = -1
                        for _angle, c_blob in candidates:
                            _txt, score = _run_tesseract_pass(tess_bin, c_blob, ("deu",), ("6",), "", -1)
                            if score > best_score:
                                best_score = score
                                best_blob = c_blob
                        return best_blob
                    # Ohne Tesseract-Binary: 90° im Uhrzeigersinn (== 270° CCW) entspricht der häufigsten Quer-Handyhaltung
                    for angle_ccw, c_blob in candidates:
                        if angle_ccw == 270:
                            return c_blob
                    return candidates[0][1]
                finally:
                    upright.close()
        except Exception:
            return blob

    def _repair_receipt_ocr_via_text_llm(
        self,
        raw_ocr_text: str,
        *,
        hint_store: str = "",
        **kw: Any,
    ):
        from schemas import ReceiptScanResult
        from services.prompts import build_receipt_ocr_repair_prompt
        from services.receipt_enhance import _CANONICAL_STORES, sanitize_receipt_store

        cleaned = (raw_ocr_text or "").strip()
        if len(cleaned) < 25 or not re.search(r"\d", cleaned):
            return None
        messages = [
            {"role": "system", "content": build_receipt_ocr_repair_prompt(hint_store=hint_store)},
            {
                "role": "user",
                "content": f"Bereinige ausschließlich tatsächlich lesbare Positionen dieses Kassenbon-OCR-Texts als JSON (nichts erfinden!):\n\n{cleaned[:3200]}",
            },
        ]
        repaired = self._run_schema(
            ReceiptScanResult,
            messages,
            model=self.recipe_model,
            task_label="Kassenbon-OCR-Reparatur",
            task_kind="recipe",
            retries=1,
            num_ctx=4096,
            **kw,
        )
        repaired = self._sanitize_llm_receipt_result(repaired, raw_ocr_text=cleaned)
        if not self._is_llm_repair_grounded(repaired, cleaned):
            logger.warning(
                "OCR-Textreparatur verworfen (Anti-Halluzination): %d Artikel ohne ausreichenden Textbezug (store=%r).",
                len(repaired.items),
                repaired.store,
            )
            return None

        repaired_store = sanitize_receipt_store(
            repaired.store,
            repaired.source_label or hint_store,
            hint_store=hint_store,
            items=repaired.items,
        )
        # Erfundene Nicht-Ketten-Marktnamen wie 'Freier Reiter' entfernen, falls sie nicht im OCR-Text stehen
        if repaired_store and repaired_store != hint_store:
            is_canonical = any(pat.search(repaired_store) for pat, _ in _CANONICAL_STORES)
            if not is_canonical and not self._is_item_grounded_in_text(repaired_store, cleaned):
                repaired_store = hint_store or ""
        repaired.store = repaired_store
        if not repaired.source_label or repaired.source_label == "Kassenbon" or repaired.store:
            repaired.source_label = repaired.store or hint_store or "Unbekannter Markt"
        return repaired

    def scan_receipt(
        self,
        images: list[bytes],
        *,
        hint_store: str = "",
        allow_vision: bool = True,
        precomputed_ocr: tuple[Any, ...] | None = None,
        **kw: Any,
    ):
        from schemas import ReceiptScanResult
        from services.prompts import build_receipt_prompt
        from services.receipt_enhance import prepare_receipt_images, sanitize_receipt_store
        from services.receipt_ocr import (
            is_likely_garbled_ocr_name,
            is_suspicious_receipt_price,
            run_ocr_receipt_with_cues,
        )
        from services.scan_diagnostics import record_scan_diagnostic

        def _receipt_quality_issues(res: ReceiptScanResult) -> tuple[int, int]:
            prices = [float(it.price_eur or 0.0) for it in (res.items or [])]
            garbled_n = sum(1 for it in (res.items or []) if is_likely_garbled_ocr_name(str(it.name or "")))
            susp_n = sum(
                1 for it in (res.items or []) if is_suspicious_receipt_price(float(it.price_eur or 0.0), prices)
            )
            return garbled_n, susp_n

        t0 = time.monotonic()
        input_images = images[:5]
        best_ocr_raw_text = ""
        raw_tiles: list[bytes] = []
        if precomputed_ocr is not None:
            prepared_bytes = precomputed_ocr[0]
            confident_ocr = precomputed_ocr[1] if len(precomputed_ocr) > 1 else None
            partial_ocr = precomputed_ocr[2] if len(precomputed_ocr) > 2 else None
            if len(precomputed_ocr) > 3:
                best_ocr_raw_text = str(precomputed_ocr[3] or "")
        else:
            prepared_bytes = prepare_receipt_images(
                input_images,
                max_side=1280,
                quality=86,
                max_total_frames=5,
                enhance=True,
            )
            confident_ocr, partial_ocr, best_ocr_raw_text, _ = run_ocr_receipt_with_cues(
                prepared_bytes,
                hint_store=hint_store,
            )
            if confident_ocr is None and input_images:
                raw_tiles = prepare_receipt_images(
                    input_images,
                    max_side=1280,
                    quality=86,
                    max_total_frames=5,
                    enhance=False,
                )
                raw_ocr_candidates = raw_tiles if (raw_tiles and raw_tiles != prepared_bytes) else input_images
                raw_conf, raw_part, raw_txt, _ = run_ocr_receipt_with_cues(
                    raw_ocr_candidates,
                    hint_store=hint_store,
                )
                if len(raw_txt or "") > len(best_ocr_raw_text or ""):
                    best_ocr_raw_text = raw_txt or ""
                if raw_conf is not None:
                    confident_ocr, partial_ocr = raw_conf, raw_part
                elif raw_part is not None and (
                    partial_ocr is None
                    or len(raw_part.get("items") or []) > len(partial_ocr.get("items") or [])
                ):
                    partial_ocr = raw_part
            logger.info(
                "scan_receipt OCR-Check: frames=%d tiles=%d confident=%s partial_items=%d",
                len(input_images),
                len(prepared_bytes),
                bool(confident_ocr),
                len((confident_ocr or partial_ocr or {}).get("items") or []),
            )

        ocr_item_count = len((confident_ocr or partial_ocr or {}).get("items") or [])
        ocr_sample = best_ocr_raw_text.strip().replace("\n", " | ")[:180]

        if confident_ocr is not None:
            engine = f"ocr/{confident_ocr.get('engine') or 'local'}"
            self.last_used_model = engine
            res_obj = ReceiptScanResult.model_validate(confident_ocr)
            record_scan_diagnostic(
                scan_type="receipt",
                stage="ocr_confident",
                engine=engine,
                status="ok",
                duration_ms=int((time.monotonic() - t0) * 1000),
                frames=len(input_images),
                tiles=len(prepared_bytes or []),
                ocr_chars=len(best_ocr_raw_text),
                ocr_items=ocr_item_count,
                final_items=len(res_obj.items),
                store=res_obj.store,
                sample=ocr_sample,
            )
            return res_obj

        if not allow_vision:
            if partial_ocr is not None and (
                partial_ocr.get("items")
                or float(partial_ocr.get("cooking_total_eur") or 0)
                + float(partial_ocr.get("snacks_total_eur") or 0)
                + float(partial_ocr.get("other_food_total_eur") or 0)
                > 0
            ):
                engine = f"ocr/{partial_ocr.get('engine') or 'local'}"
                self.last_used_model = engine
                res_obj = ReceiptScanResult.model_validate(partial_ocr)
                record_scan_diagnostic(
                    scan_type="receipt",
                    stage="ocr_partial_no_vision",
                    engine=engine,
                    status="ok",
                    duration_ms=int((time.monotonic() - t0) * 1000),
                    frames=len(input_images),
                    tiles=len(prepared_bytes or []),
                    ocr_chars=len(best_ocr_raw_text),
                    ocr_items=ocr_item_count,
                    final_items=len(res_obj.items),
                    store=res_obj.store,
                    sample=ocr_sample,
                )
                return res_obj
            if len(best_ocr_raw_text.strip()) >= 40 and re.search(r"\d", best_ocr_raw_text):
                try:
                    repaired = self._repair_receipt_ocr_via_text_llm(
                        best_ocr_raw_text,
                        hint_store=hint_store,
                        **kw,
                    )
                    if repaired is not None and (
                        repaired.items
                        or (repaired.cooking_total_eur + repaired.snacks_total_eur + repaired.other_food_total_eur) > 0
                    ):
                        record_scan_diagnostic(
                            scan_type="receipt",
                            stage="ocr_text_repair_no_vision",
                            engine="ocr+text_llm",
                            status="ok",
                            duration_ms=int((time.monotonic() - t0) * 1000),
                            frames=len(input_images),
                            tiles=len(prepared_bytes or []),
                            ocr_chars=len(best_ocr_raw_text),
                            ocr_items=ocr_item_count,
                            final_items=len(repaired.items),
                            store=repaired.store,
                            model=self.last_used_model,
                            sample=ocr_sample,
                        )
                        return repaired
                except Exception as repair_exc:
                    logger.warning("OCR-Textreparatur (ohne Vision) fehlgeschlagen: %s", repair_exc)
            if partial_ocr is not None:
                self.last_used_model = f"ocr/{partial_ocr.get('engine') or 'local'}"
                return ReceiptScanResult.model_validate(partial_ocr)
            record_scan_diagnostic(
                scan_type="receipt",
                stage="no_vision_unreadable",
                engine="ocr",
                status="error",
                duration_ms=int((time.monotonic() - t0) * 1000),
                frames=len(input_images),
                tiles=len(prepared_bytes or []),
                ocr_chars=len(best_ocr_raw_text),
                ocr_items=ocr_item_count,
                error="OCR ohne Vision unvollständig",
                sample=ocr_sample,
            )
            raise LLMOverloadError(
                "Kassenbon per Texterkennung nicht eindeutig lesbar (Vision-Fallback wurde zum Serverschutz übersprungen). "
                "Bitte Browser-OCR, PDF-eBon oder Barcode-Scan nutzen.",
                status_code=503,
                retry_after=15,
            )

        try:
            self._ensure_vision_ram_guard("Kassenbon-Vision")
        except LLMOverloadError as guard_exc:
            if partial_ocr is not None and (partial_ocr.get("items") or partial_ocr.get("is_payment_slip_only")):
                self.last_used_model = f"ocr/{partial_ocr.get('engine') or 'local'}"
                return ReceiptScanResult.model_validate(partial_ocr)
            record_scan_diagnostic(
                scan_type="receipt",
                stage="vision_ram_guard",
                engine="ocr",
                status="error",
                duration_ms=int((time.monotonic() - t0) * 1000),
                frames=len(input_images),
                tiles=len(prepared_bytes or []),
                ocr_chars=len(best_ocr_raw_text),
                ocr_items=ocr_item_count,
                error=str(guard_exc),
                sample=ocr_sample,
            )
            raise

        # Für qwen3-vl liefern natürliche (unbinarisierte, ungeschnittene) 1280px-Bilder deutlich sauberere
        # Ergebnisse — insbesondere wenn der Kassenbon quer liegt (90°/270° gedreht in 3:4-Foto), damit
        # keine Textzeile mitten durchgeschnitten wird.
        if input_images:
            should_split_for_vision = False
            try:
                from PIL import Image, ImageOps

                for blob in input_images[:1]:
                    with Image.open(io.BytesIO(blob)) as _im:
                        _up = ImageOps.exif_transpose(_im)
                        _w, _h = _up.size
                        should_split_for_vision = _w > 0 and (_h / float(_w)) > 2.35
            except Exception:
                should_split_for_vision = False
            vision_tiles = prepare_receipt_images(
                input_images,
                max_side=1280,
                quality=88,
                max_total_frames=5,
                enhance=False,
                allow_split=should_split_for_vision,
            )
        else:
            vision_tiles = []
        vision_candidates = vision_tiles if vision_tiles else (raw_tiles if raw_tiles else prepared_bytes)
        vision_source = [self._orient_receipt_blob_for_vision(b) for b in vision_candidates[:5]]
        system_prompt = build_receipt_prompt(hint_store=hint_store)
        ocr_hint_block = ""
        clean_ocr_hint = (best_ocr_raw_text or "").strip()
        if len(clean_ocr_hint) >= 25:
            alnum_count = sum(1 for ch in clean_ocr_hint if ch.isalnum())
            if (alnum_count / max(1, len(clean_ocr_hint))) >= 0.55:
                ocr_hint_block = (
                    "\n\nOCR-Rohtext als Lesehilfe (prüfe anhand des Fotos auf fehlende Zeilen, "
                    "Tippfehler oder abgeschnittene Produkte — Bild hat immer Vorrang):\n"
                    f"{clean_ocr_hint[:2400]}"
                )

        merged_items: list[Any] = []
        prev_tile_counts: Counter[tuple[str, float]] = Counter()
        merged_store = hint_store
        merged_source = hint_store or "Kassenbon"
        merged_excluded: list[str] = []
        merged_cooking = 0.0
        merged_snacks = 0.0
        merged_other = 0.0
        any_payment_slip = False

        try:
            for frame_idx, frame_blob in enumerate(vision_source):
                if frame_idx > 0:
                    try:
                        self._ensure_vision_ram_guard("Kassenbon-Vision")
                    except LLMOverloadError:
                        break
                encoded = [prepare_image_base64(frame_blob, max_side=1280, quality=85)]
                part_hint = (
                    f" (Abschnitt {frame_idx + 1} von {len(vision_source)})" if len(vision_source) > 1 else ""
                )
                messages = [
                    {"role": "system", "content": system_prompt},
                    {
                        "role": "user",
                        "content": f"Analysiere diesen Kassenbon exakt als JSON{part_hint}.{ocr_hint_block}",
                        "images": encoded,
                    },
                ]
                try:
                    part_res = self._run_schema(
                        ReceiptScanResult,
                        messages,
                        model=self.vision_model,
                        task_label="Kassenbon-Scan",
                        retries=1,
                        num_ctx=4096,
                        min_ram_mb=self._vision_min_free_ram_mb(),
                        **kw,
                    )
                except JobCancelledError:
                    raise
                except Exception as tile_exc:
                    if frame_idx > 0 and (merged_items or (merged_cooking + merged_snacks + merged_other) > 0):
                        logger.warning(
                            "Kassenbon-Vision Abschnitt %d fehlgeschlagen (%s) — behalte %d bisherige Artikel.",
                            frame_idx + 1,
                            tile_exc,
                            len(merged_items),
                        )
                        break
                    raise
                finally:
                    encoded.clear()
                    messages.clear()
                    gc.collect()
                if part_res.is_payment_slip_only and not part_res.items:
                    any_payment_slip = True
                if not merged_store and part_res.store:
                    merged_store = part_res.store
                if part_res.source_label and (merged_source == "Kassenbon" or merged_source == hint_store):
                    merged_source = part_res.source_label
                curr_tile_counts: Counter[tuple[str, float]] = Counter()
                skipped_overlap_eur = 0.0
                for item in part_res.items:
                    norm_name = re.sub(r"\s+", " ", item.name.strip().lower())
                    key = (norm_name, round(float(item.price_eur or 0.0), 2))
                    curr_tile_counts[key] += 1
                    if len(vision_source) > 1 and prev_tile_counts.get(key, 0) > 0:
                        prev_tile_counts[key] -= 1
                        skipped_overlap_eur += float(item.price_eur or 0.0)
                        continue
                    merged_items.append(item)
                prev_tile_counts = curr_tile_counts
                merged_cooking += max(0.0, float(part_res.cooking_total_eur or 0.0) - skipped_overlap_eur)
                merged_snacks += float(part_res.snacks_total_eur or 0.0)
                merged_other += float(part_res.other_food_total_eur or 0.0)
                if part_res.excluded_note:
                    merged_excluded.append(part_res.excluded_note.strip())

            if not merged_items and (merged_cooking + merged_snacks + merged_other) <= 0.0:
                if len(clean_ocr_hint) >= 40 and re.search(r"\d", clean_ocr_hint):
                    try:
                        repaired = self._repair_receipt_ocr_via_text_llm(
                            clean_ocr_hint,
                            hint_store=hint_store,
                            **kw,
                        )
                        if repaired is not None and (
                            repaired.items
                            or (repaired.cooking_total_eur + repaired.snacks_total_eur + repaired.other_food_total_eur) > 0
                        ):
                            record_scan_diagnostic(
                                scan_type="receipt",
                                stage="ocr_text_repair_after_empty_vision",
                                engine="vision_empty->text_llm",
                                status="ok",
                                duration_ms=int((time.monotonic() - t0) * 1000),
                                frames=len(input_images),
                                tiles=len(vision_source),
                                ocr_chars=len(clean_ocr_hint),
                                ocr_items=ocr_item_count,
                                final_items=len(repaired.items),
                                store=repaired.store,
                                model=self.last_used_model,
                                sample=ocr_sample,
                            )
                            return repaired
                    except Exception as repair_exc:
                        logger.warning("OCR-Textreparatur nach leerer Vision-Antwort fehlgeschlagen: %s", repair_exc)
                if partial_ocr is not None and (
                    partial_ocr.get("items")
                    or float(partial_ocr.get("cooking_total_eur") or 0)
                    + float(partial_ocr.get("snacks_total_eur") or 0)
                    + float(partial_ocr.get("other_food_total_eur") or 0)
                    > 0
                ):
                    engine = f"ocr/{partial_ocr.get('engine') or 'local'}"
                    self.last_used_model = engine
                    fallback_res = ReceiptScanResult.model_validate(partial_ocr)
                    record_scan_diagnostic(
                        scan_type="receipt",
                        stage="partial_ocr_preserved",
                        engine=f"vision_empty->{engine}",
                        status="ok",
                        duration_ms=int((time.monotonic() - t0) * 1000),
                        frames=len(input_images),
                        tiles=len(vision_source),
                        ocr_chars=len(clean_ocr_hint),
                        ocr_items=ocr_item_count,
                        final_items=len(fallback_res.items),
                        store=fallback_res.store,
                        model=engine,
                        sample=ocr_sample,
                    )
                    return fallback_res

            final_store = sanitize_receipt_store(
                merged_store,
                merged_source,
                hint_store=hint_store,
                items=merged_items,
            )
            final_res = self._sanitize_llm_receipt_result(
                ReceiptScanResult(
                    store=final_store,
                    source_label=final_store or merged_source or "Unbekannter Markt",
                    is_payment_slip_only=any_payment_slip and len(merged_items) == 0,
                    items=merged_items,
                    cooking_total_eur=round(merged_cooking, 2),
                    snacks_total_eur=round(merged_snacks, 2),
                    other_food_total_eur=round(merged_other, 2),
                    excluded_note=" · ".join(dict.fromkeys(x for x in merged_excluded if x)),
                ),
                raw_ocr_text=clean_ocr_hint,
            )

            best_res = final_res
            best_g, best_s = _receipt_quality_issues(best_res)
            ocr_price_hits = len(re.findall(r"\b\d{1,3}[.,]\d{2}\b", clean_ocr_hint))
            vision_matched = (
                sum(
                    1
                    for it in best_res.items
                    if self._is_item_grounded_in_text(str(getattr(it, "name", "") or ""), clean_ocr_hint)
                )
                if clean_ocr_hint and best_res.items
                else 0
            )
            vision_ungrounded = (
                len(clean_ocr_hint) >= 45
                and ocr_price_hits >= 3
                and len(best_res.items) >= 3
                and (
                    vision_matched == 0
                    or (ocr_price_hits >= 4 and (vision_matched / float(len(best_res.items))) < 0.20)
                )
            )
            vision_compromised = vision_ungrounded or (
                bool(best_res.items) and ((best_g / len(best_res.items)) >= 0.34 or best_s > 0)
            )
            if vision_compromised:
                if partial_ocr is not None and partial_ocr.get("items"):
                    try:
                        partial_res = ReceiptScanResult.model_validate(partial_ocr)
                        part_g, part_s = _receipt_quality_issues(partial_res)
                        if (part_g + part_s) < (best_g + best_s) and len(partial_res.items) >= max(1, len(best_res.items) - 1):
                            best_res = partial_res
                            best_g, best_s = part_g, part_s
                            self.last_used_model = f"ocr/{partial_ocr.get('engine') or 'local'}"
                    except Exception:
                        pass

                still_compromised = vision_ungrounded or (
                    bool(best_res.items) and ((best_g / len(best_res.items)) >= 0.34 or best_s > 0)
                )
                if still_compromised:
                    vision_lines = "\n".join(
                        f"- {it.name} | {it.amount} | {float(it.price_eur or 0.0):.2f} EUR"
                        for it in best_res.items
                    )
                    repair_source = (
                        f"Vision-Vorauswertung (fehlerhaft/verrauscht):\n{vision_lines}"
                        + (f"\n\nOCR-Rohtext:\n{clean_ocr_hint[:2400]}" if clean_ocr_hint else "")
                    )
                    try:
                        repaired = self._repair_receipt_ocr_via_text_llm(
                            repair_source,
                            hint_store=best_res.store or hint_store,
                            **kw,
                        )
                        if repaired is not None and repaired.items:
                            rep_g, rep_s = _receipt_quality_issues(repaired)
                            if vision_ungrounded or (rep_g + rep_s) < (best_g + best_s):
                                record_scan_diagnostic(
                                    scan_type="receipt",
                                    stage="ocr_text_repair_after_garbled_vision",
                                    engine="vision_garbled->text_llm",
                                    status="ok",
                                    duration_ms=int((time.monotonic() - t0) * 1000),
                                    frames=len(input_images),
                                    tiles=len(vision_source),
                                    ocr_chars=len(clean_ocr_hint),
                                    ocr_items=ocr_item_count,
                                    final_items=len(repaired.items),
                                    store=repaired.store,
                                    model=self.last_used_model,
                                    sample=ocr_sample,
                                )
                                return repaired
                    except Exception as repair_exc:
                        logger.warning("Text-Reparatur nach verrauschter Vision-Antwort fehlgeschlagen: %s", repair_exc)
                if vision_ungrounded and best_res is final_res:
                    logger.warning(
                        "Vision-LLM-Ergebnis verworfen (Anti-Halluzination): %d Artikel ohne OCR-Bezug (store=%r).",
                        len(best_res.items),
                        best_res.store,
                    )
                    return ReceiptScanResult(
                        store=hint_store or "",
                        source_label=hint_store or "Unbekannter Markt",
                        is_payment_slip_only=False,
                        items=[],
                        cooking_total_eur=0.0,
                        snacks_total_eur=0.0,
                        other_food_total_eur=0.0,
                        excluded_note="Automatische KI-Auswertung wirkte unsicher — bitte Positionen anhand des Fotos kurz ergänzen.",
                    )

            record_scan_diagnostic(
                scan_type="receipt",
                stage="vision",
                engine=self.last_used_model or self.vision_model,
                status="ok" if (best_res.items or (merged_cooking + merged_snacks + merged_other) > 0) else "empty",
                duration_ms=int((time.monotonic() - t0) * 1000),
                frames=len(input_images),
                tiles=len(vision_source),
                ocr_chars=len(clean_ocr_hint),
                ocr_items=ocr_item_count,
                final_items=len(best_res.items),
                store=best_res.store,
                model=self.last_used_model or self.vision_model,
                sample=ocr_sample,
            )
            return best_res
        except JobCancelledError:
            raise
        except Exception as exc:
            if len(clean_ocr_hint) >= 40 and re.search(r"\d", clean_ocr_hint) and not (
                partial_ocr is not None and partial_ocr.get("items")
            ):
                try:
                    repaired = self._repair_receipt_ocr_via_text_llm(
                        clean_ocr_hint,
                        hint_store=hint_store,
                        **kw,
                    )
                    if repaired is not None and (
                        repaired.items
                        or (repaired.cooking_total_eur + repaired.snacks_total_eur + repaired.other_food_total_eur) > 0
                    ):
                        record_scan_diagnostic(
                            scan_type="receipt",
                            stage="ocr_text_repair_on_vision_error",
                            engine="vision_error->text_llm",
                            status="ok",
                            duration_ms=int((time.monotonic() - t0) * 1000),
                            frames=len(input_images),
                            tiles=len(vision_source),
                            ocr_chars=len(clean_ocr_hint),
                            ocr_items=ocr_item_count,
                            final_items=len(repaired.items),
                            store=repaired.store,
                            model=self.last_used_model,
                            error=str(exc),
                            sample=ocr_sample,
                        )
                        return repaired
                except Exception:
                    pass
            if partial_ocr is not None and partial_ocr.get("items"):
                engine = f"ocr/{partial_ocr.get('engine') or 'local'}"
                self.last_used_model = engine
                fallback_res = ReceiptScanResult.model_validate(partial_ocr)
                record_scan_diagnostic(
                    scan_type="receipt",
                    stage="partial_ocr_on_vision_error",
                    engine=engine,
                    status="ok",
                    duration_ms=int((time.monotonic() - t0) * 1000),
                    frames=len(input_images),
                    tiles=len(vision_source),
                    ocr_chars=len(clean_ocr_hint),
                    ocr_items=ocr_item_count,
                    final_items=len(fallback_res.items),
                    store=fallback_res.store,
                    error=str(exc),
                    sample=ocr_sample,
                )
                return fallback_res
            record_scan_diagnostic(
                scan_type="receipt",
                stage="vision_error",
                engine=self.vision_model,
                status="error",
                duration_ms=int((time.monotonic() - t0) * 1000),
                frames=len(input_images),
                tiles=len(vision_source),
                ocr_chars=len(clean_ocr_hint),
                ocr_items=ocr_item_count,
                error=str(exc),
                model=self.last_used_model or self.vision_model,
                sample=ocr_sample,
            )
            raise

    def scan_products(self, images: list[bytes], **kw: Any):
        from schemas import ProductScanResult
        from services.prompts import build_product_scan_prompt

        self._ensure_vision_ram_guard("Produktfoto-Scan")
        encoded = [prepare_image_base64(img, max_side=896, quality=78) for img in images[:1]]
        messages = [
            {"role": "system", "content": build_product_scan_prompt()},
            {"role": "user", "content": "Erkenne alle Lebensmittel inklusive Bounding-Boxes [ymin, xmin, ymax, xmax] (0-1000).", "images": encoded},
        ]
        try:
            return self._run_schema(
                ProductScanResult,
                messages,
                model=self.vision_model,
                task_label="Produktfoto-Scan",
                retries=1,
                num_ctx=3072,
                min_ram_mb=self._vision_min_free_ram_mb(),
                **kw,
            )
        finally:
            encoded.clear()
            messages.clear()
            gc.collect()

    def scan_flyer(self, images: list[bytes], store: str, **kw: Any):
        from schemas import OfferList
        from services.offer_fetcher import normalize_store_name
        from services.prompts import build_flyer_prompt

        self._ensure_vision_ram_guard("Prospekt-Scan")
        clean_store = normalize_store_name(store)
        encoded = [prepare_image_base64(img, max_side=896, quality=78) for img in images[:1]]
        messages = [
            {"role": "system", "content": build_flyer_prompt(clean_store)},
            {"role": "user", "content": f"Extrahiere alle Lebensmittelangebote für {clean_store} als JSON.", "images": encoded},
        ]
        try:
            return self._run_schema(
                OfferList,
                messages,
                model=self.vision_model,
                task_label="Prospekt-Scan",
                retries=1,
                num_ctx=3072,
                min_ram_mb=self._vision_min_free_ram_mb(),
                **kw,
            )
        finally:
            encoded.clear()
            messages.clear()
            gc.collect()

    def classify_scan(self, images: list[bytes], **kw: Any):
        from schemas import ScanClassification
        from services.prompts import build_scan_classify_prompt

        self._ensure_vision_ram_guard("Motiv erkennen")
        encoded = [prepare_image_base64(img, max_side=768, quality=76) for img in images[:1]]
        messages = [
            {"role": "system", "content": build_scan_classify_prompt()},
            {
                "role": "user",
                "content": "Was zeigt dieses Foto? Entscheide zwischen receipt, flyer oder product als JSON.",
                "images": encoded,
            },
        ]
        try:
            return self._run_schema(
                ScanClassification,
                messages,
                model=self.vision_model,
                task_label="Motiv erkennen",
                retries=0,
                num_ctx=2048,
                min_ram_mb=self._vision_min_free_ram_mb(),
                **kw,
            )
        finally:
            encoded.clear()
            messages.clear()
            gc.collect()

    def scan_auto(self, images: list[bytes], *, hint_store: str = "", allow_vision: bool = True, **kw: Any):
        from schemas import ReceiptScanResult, ScanClassification
        from services.offer_fetcher import normalize_store_name
        from services.receipt_enhance import prepare_receipt_images, sanitize_receipt_store
        from services.receipt_ocr import run_ocr_receipt_with_cues

        # Zuerst lokal/deterministisch per Non-LLM-OCR prüfen: vermeidet Vision-Aufrufe bei Bons vollständig
        input_images = images[:5]
        quick_prepared: list[bytes] = []
        confident_ocr: dict[str, Any] | None = None
        partial_ocr_hit: dict[str, Any] | None = None
        best_raw_ocr = ""
        ocr_cued = False
        if input_images:
            quick_prepared = prepare_receipt_images(
                input_images,
                max_side=1280,
                quality=86,
                max_total_frames=5,
                enhance=True,
            )
            confident_ocr, partial_ocr_hit, best_raw_ocr, ocr_cued = run_ocr_receipt_with_cues(
                quick_prepared, hint_store=hint_store
            )
            if confident_ocr is None:
                raw_tiles = prepare_receipt_images(
                    input_images,
                    max_side=1280,
                    quality=86,
                    max_total_frames=5,
                    enhance=False,
                )
                raw_ocr_candidates = raw_tiles if (raw_tiles and raw_tiles != quick_prepared) else input_images
                raw_conf, raw_part, raw_txt, raw_cued = run_ocr_receipt_with_cues(
                    raw_ocr_candidates, hint_store=hint_store
                )
                ocr_cued = bool(ocr_cued or raw_cued)
                if len(raw_txt or "") > len(best_raw_ocr or ""):
                    best_raw_ocr = raw_txt or ""
                if raw_conf is not None:
                    confident_ocr, partial_ocr_hit = raw_conf, raw_part
                elif raw_part is not None and (
                    partial_ocr_hit is None
                    or len(raw_part.get("items") or []) > len(partial_ocr_hit.get("items") or [])
                ):
                    partial_ocr_hit = raw_part
            if confident_ocr is not None and (
                len(confident_ocr.get("items") or []) >= 2 or confident_ocr.get("is_payment_slip_only")
            ):
                self.last_used_model = f"ocr/{confident_ocr.get('engine') or 'local'}"
                res_obj = ReceiptScanResult.model_validate(confident_ocr)
                clean_store = sanitize_receipt_store(
                    str(getattr(res_obj, "store", "") or ""),
                    hint_store,
                    hint_store=hint_store,
                    items=list(getattr(res_obj, "items", []) or []),
                )
                cls = ScanClassification(
                    scan_type="receipt",
                    detected_store=clean_store,
                    confidence=0.95,
                    reason="Kassenbon direkt per lokaler Texterkennung ausgelesen",
                )
                return "receipt", res_obj, cls, clean_store

        partial_has_receipt_cues = bool(
            ocr_cued
            or (
                partial_ocr_hit
                and (
                    len(partial_ocr_hit.get("items") or []) >= 1
                    or partial_ocr_hit.get("is_payment_slip_only")
                    or float(partial_ocr_hit.get("cooking_total_eur") or 0.0)
                    + float(partial_ocr_hit.get("snacks_total_eur") or 0.0)
                    + float(partial_ocr_hit.get("other_food_total_eur") or 0.0)
                    > 0
                )
            )
        )
        geom_looks_like_receipt = self._image_looks_like_receipt(input_images[:1])

        if partial_has_receipt_cues or geom_looks_like_receipt:
            if allow_vision:
                try:
                    self._ensure_vision_ram_guard("Auto-Scan")
                    result = self.scan_receipt(
                        input_images,
                        hint_store=hint_store,
                        allow_vision=allow_vision,
                        precomputed_ocr=(quick_prepared, confident_ocr, partial_ocr_hit, best_raw_ocr),
                        **kw,
                    )
                except LLMOverloadError:
                    if partial_ocr_hit is not None and (
                        partial_ocr_hit.get("items") or partial_ocr_hit.get("is_payment_slip_only")
                    ):
                        self.last_used_model = f"ocr/{partial_ocr_hit.get('engine') or 'local'}"
                        result = ReceiptScanResult.model_validate(partial_ocr_hit)
                    else:
                        raise
            elif partial_ocr_hit is not None and (
                partial_ocr_hit.get("items") or partial_ocr_hit.get("is_payment_slip_only")
            ):
                self.last_used_model = f"ocr/{partial_ocr_hit.get('engine') or 'local'}"
                result = ReceiptScanResult.model_validate(partial_ocr_hit)
            else:
                raise LLMOverloadError(
                    "Auto-Vision wurde zum Serverschutz übersprungen. Bitte wähle direkt Kassenbon, PDF-eBon oder Barcode.",
                    status_code=503,
                    retry_after=15,
                )
            clean_store = sanitize_receipt_store(
                str(getattr(result, "store", "") or ""),
                hint_store,
                hint_store=hint_store,
                items=list(getattr(result, "items", []) or []),
            )
            cls = ScanClassification(
                scan_type="receipt",
                detected_store=clean_store,
                confidence=0.88 if partial_has_receipt_cues else 0.78,
                reason="Kassenbon per Vorab-Analyse erkannt",
            )
            return "receipt", result, cls, clean_store

        if not allow_vision:
            raise LLMOverloadError(
                "Auto-Vision wurde zum Serverschutz übersprungen. Bitte wähle direkt Kassenbon, PDF-eBon oder Barcode.",
                status_code=503,
                retry_after=15,
            )

        self._ensure_vision_ram_guard("Auto-Scan")
        classification = self.classify_scan(input_images[:1], **kw)
        detected_type = classification.scan_type
        raw_store = (classification.detected_store or hint_store or "").strip()[:40]
        resolved_store = normalize_store_name(raw_store) if raw_store else ""

        if detected_type == "receipt":
            result = self.scan_receipt(
                input_images,
                hint_store=resolved_store or hint_store,
                allow_vision=allow_vision,
                precomputed_ocr=(quick_prepared, confident_ocr, partial_ocr_hit, best_raw_ocr),
                **kw,
            )
            clean_store = sanitize_receipt_store(
                str(getattr(result, "store", "") or ""),
                resolved_store,
                hint_store=hint_store,
                items=list(getattr(result, "items", []) or []),
            )
            if clean_store:
                resolved_store = clean_store
            return "receipt", result, classification, resolved_store
        if detected_type == "flyer":
            flyer_store = resolved_store or "Unbekannt"
            result = self.scan_flyer(images[:1], flyer_store, **kw)
            return "flyer", result, classification, flyer_store
        result = self.scan_products(images[:1], **kw)
        return "product", result, classification, resolved_store

    def generate_rescue_recipes(self, prompt_text: str, **kw: Any):
        from schemas import StructuredRecipeList

        messages = [
            {"role": "system", "content": "Du bist SparKüche Koch. Antworte strikt auf Deutsch und als gültiges JSON."},
            {"role": "user", "content": prompt_text},
        ]
        return self._run_schema(StructuredRecipeList, messages, model=self.recipe_model, task_label="Reste-Retter Rezepte", **kw)

    def identify_appliance(self, images: list[bytes], *, equipment_keys: list[str] | None = None, **kw: Any):
        from schemas import ApplianceIdentification
        from services.prompts import build_appliance_identify_prompt

        encoded = [prepare_image_base64(images[0], max_side=1200, quality=84)]
        messages = [
            {"role": "system", "content": build_appliance_identify_prompt(equipment_keys or [])},
            {
                "role": "user",
                "content": "Erkenne dieses Küchengerät oder Kochgeschirr als JSON mit Schätzwerten und nur wirklich nötigen Rückfragen.",
                "images": encoded,
            },
        ]
        return self._run_schema(
            ApplianceIdentification,
            messages,
            model=self.vision_model,
            task_label="Gerätefoto erkennen",
            **kw,
        )

    def ask_cooking_followup(self, recipe_context: str, question: str, **kw: Any) -> str:
        route = self._resolve_route("followup", self.recipe_model)
        self.last_used_model = ensure_ollama_prefix(route["model"])
        kw.setdefault("user_label", self.user_label)
        kw.setdefault("num_thread", self.num_thread)
        kw.setdefault("cooldown_s", self.cooldown_s)
        kw.setdefault("batch_same_model", self.batch_same_model)
        kw.setdefault("lane", route["lane"])
        kw.setdefault("num_gpu", route["num_gpu"])
        kw.setdefault("min_ram_mb", route["min_ram_mb"])
        messages = [
            {"role": "system", "content": "Du bist ein praktischer, sparsamer deutscher Küchenassistent. Antworte kurz und konkret."},
            {"role": "user", "content": f"Rezeptkontext:\n{recipe_context}\n\nFrage: {question}"},
        ]
        return ollama_chat_text(
            messages,
            model=self.last_used_model,
            task_label="Koch-Rückfrage",
            base_url=self.base_url,
            **kw,
        )

    def generate_meal_plan(self, prompt_text: str, *, single_day: bool = False, **kw: Any):
        from schemas import StructuredMealPlan

        label = "Tag neu planen" if single_day else "7-Tage-Wochenplan"
        messages = [
            {"role": "system", "content": "Du bist SparKüche Koch. Erstelle realistische, günstige deutsche Essenspläne als gültiges JSON."},
            {"role": "user", "content": prompt_text},
        ]
        return self._run_schema(StructuredMealPlan, messages, model=self.recipe_model, task_label=label, **kw)


def fetch_ollama_health(base_url: str | None = None) -> dict[str, Any]:
    """Liest /api/tags und /api/ps ausschließlich vom lokalen Ollama-Dienst."""
    import httpx

    url = (base_url or get_ollama_base_url()).rstrip("/")
    info: dict[str, Any] = {"reachable": False, "url": url, "models": [], "running": [], "ram_available_mb": get_available_ram_mb()}
    try:
        with httpx.Client(timeout=3.5) as client:
            tags = client.get(f"{url}/api/tags")
            if tags.status_code == 200:
                info["reachable"] = True
                info["models"] = [m.get("name", "") for m in (tags.json().get("models") or []) if m.get("name")]
            ps = client.get(f"{url}/api/ps")
            if ps.status_code == 200:
                info["running"] = [m.get("name", "") for m in (ps.json().get("models") or []) if m.get("name")]
    except Exception as exc:
        info["error"] = str(exc)
    return info
