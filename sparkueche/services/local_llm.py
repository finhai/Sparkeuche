"""100 % lokaler Ollama-Client mit Streaming, <think>-Bereinigung, Retries und Modell-Unload."""

from __future__ import annotations

import base64
import gc
import io
import json
import os
import re
import time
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

TModel = TypeVar("TModel", bound=BaseModel)

_THINK_RE = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)
_FENCE_RE = re.compile(r"```(?:json)?\s*(.*?)```", re.DOTALL | re.IGNORECASE)


def strip_think_blocks(text: str) -> str:
    """Entfernt optionale <think>...</think>-Abschnitte aus lokalen Modellantworten."""
    cleaned = _THINK_RE.sub("", text or "")
    if "<think>" in cleaned.lower():
        cleaned = re.split(r"<think>", cleaned, flags=re.IGNORECASE)[0]
    return cleaned.strip()


def extract_json_payload(raw_text: str) -> Any:
    """Extrahiert JSON-Objekte oder -Arrays robust aus Text- oder Markdown-Codeblöcken."""
    cleaned = strip_think_blocks(raw_text)
    if not cleaned:
        raise ValueError("Leere Antwort vom lokalen Modell.")
    try:
        return json.loads(cleaned)
    except ValueError:
        pass

    for match in _FENCE_RE.finditer(cleaned):
        candidate = match.group(1).strip()
        try:
            return json.loads(candidate)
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
                return json.loads(snippet)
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
    max_side: int = 2000,
    quality: int = 88,
) -> bytes:
    """Wendet EXIF-Ausrichtung und eine optionale 90°-Schritte-Drehung sauber als JPEG an."""
    deg = normalize_quarter_turn(rotate_deg)
    if deg == 0:
        return image_bytes
    try:
        import pillow_heif

        pillow_heif.register_heif_opener()
    except ImportError:
        pass
    from PIL import Image, ImageOps

    with Image.open(io.BytesIO(image_bytes)) as img:
        img = ImageOps.exif_transpose(img)
        img = _apply_transpose_clockwise(img, deg, Image)
        if img.mode not in ("RGB",):
            img = img.convert("RGB")
        img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=quality, optimize=True)
    return buf.getvalue()


def prepare_image_base64(
    image_bytes: bytes,
    *,
    max_side: int = 1400,
    quality: int = 86,
    rotate_deg: int = 0,
) -> str:
    """Skaliert, EXIF-korrigiert und dreht PNG/JPG/WEBP/HEIC-Uploads auf max. 1400 px JPEG."""
    try:
        import pillow_heif

        pillow_heif.register_heif_opener()
    except ImportError:
        pass
    from PIL import Image, ImageOps

    with Image.open(io.BytesIO(image_bytes)) as img:
        img = ImageOps.exif_transpose(img)
        img = _apply_transpose_clockwise(img, rotate_deg, Image)
        if img.mode not in ("RGB",):
            img = img.convert("RGB")
        img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=quality, optimize=True)
    return base64.b64encode(buf.getvalue()).decode("ascii")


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
        if slot.lane == "vram" and slot.previous_model and slot.previous_model != prefixed_model:
            avail = get_available_ram_mb()
            if avail is not None and avail < 3800:
                emit_progress(progress_cb, f"Entlade vorheriges Modell ({slot.previous_model}) …", phase="switching")
                _unload_model_best_effort(resolved_url, slot.previous_model)

        chunks: list[str] = []
        last_emit = 0.0
        with httpx.Client(timeout=httpx.Timeout(connect=10.0, read=180.0, write=30.0, pool=10.0)) as client:
            with client.stream("POST", f"{resolved_url}/api/chat", json=payload) as resp:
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
        return strip_think_blocks("".join(chunks))


def ollama_chat_json(
    messages: list[dict[str, Any]],
    *,
    model: str | None = None,
    task_label: str = "Strukturierte Anfrage",
    user_label: str = "Lokal",
    retries: int = 2,
    temperature: float = 0.15,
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
        try:
            raw = ollama_chat_text(
                attempt_messages,
                model=model,
                task_label=task_label,
                user_label=user_label,
                expect_json=True,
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
            return extract_json_payload(raw)
        except JobCancelledError:
            raise
        except Exception as exc:
            last_err = exc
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

    def scan_receipt(self, images: list[bytes], *, hint_store: str = "", **kw: Any):
        from schemas import ReceiptScanResult
        from services.prompts import build_receipt_prompt
        from services.receipt_enhance import prepare_receipt_images, sanitize_receipt_store
        from services.receipt_ocr import run_ocr_receipt_with_fallback

        prepared_bytes = prepare_receipt_images(images, max_side=1600, quality=86, max_total_frames=3)
        confident_ocr, partial_ocr = run_ocr_receipt_with_fallback(prepared_bytes, hint_store=hint_store)
        if confident_ocr is not None:
            self.last_used_model = f"ocr/{confident_ocr.get('engine') or 'local'}"
            return ReceiptScanResult.model_validate(confident_ocr)

        avail_ram = get_available_ram_mb()
        if avail_ram is not None and avail_ram < 1800:
            if partial_ocr is not None:
                self.last_used_model = f"ocr/{partial_ocr.get('engine') or 'local'}"
                return ReceiptScanResult.model_validate(partial_ocr)
            raise LLMOverloadError(
                f"Serverschutz aktiv: Nur {avail_ram:.0f} MB freier RAM verfügbar (Vision-Scan benötigt mind. 1800 MB). "
                "Tipp: PDF-eBon direkt hochladen oder kurz warten.",
                status_code=503,
                retry_after=20,
            )

        # Vision-Fallback streng speicherschonend: maximal 1 Abschnitt pro Aufruf (max. 960 px),
        # reduzierter Kontext (4096) und max. 1 Retry, um VRAM-/System-Abstürze zuverlässig zu verhindern.
        vision_source = prepared_bytes[:3]
        system_prompt = build_receipt_prompt(hint_store=hint_store)
        merged_items: list[Any] = []
        seen_item_keys: set[tuple[str, float]] = set()
        merged_store = hint_store
        merged_source = hint_store or "Kassenbon"
        merged_excluded: list[str] = []
        merged_cooking = 0.0
        merged_snacks = 0.0
        merged_other = 0.0
        any_payment_slip = False

        try:
            for frame_idx, frame_blob in enumerate(vision_source):
                encoded = [prepare_image_base64(frame_blob, max_side=960, quality=80)]
                part_hint = (
                    f" (Abschnitt {frame_idx + 1} von {len(vision_source)})" if len(vision_source) > 1 else ""
                )
                messages = [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": f"Analysiere diesen Kassenbon exakt als JSON{part_hint}.", "images": encoded},
                ]
                try:
                    part_res = self._run_schema(
                        ReceiptScanResult,
                        messages,
                        model=self.vision_model,
                        task_label="Kassenbon-Scan",
                        retries=1,
                        num_ctx=4096,
                        min_ram_mb=1500,
                        **kw,
                    )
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
                for item in part_res.items:
                    key = (item.name.strip().lower(), round(float(item.price_eur or 0.0), 2))
                    if len(vision_source) > 1 and key in seen_item_keys:
                        continue
                    seen_item_keys.add(key)
                    merged_items.append(item)
                merged_cooking += float(part_res.cooking_total_eur or 0.0)
                merged_snacks += float(part_res.snacks_total_eur or 0.0)
                merged_other += float(part_res.other_food_total_eur or 0.0)
                if part_res.excluded_note:
                    merged_excluded.append(part_res.excluded_note.strip())

            final_store = sanitize_receipt_store(
                merged_store,
                merged_source,
                hint_store=hint_store,
                items=merged_items,
            )
            return ReceiptScanResult(
                store=final_store,
                source_label=final_store or merged_source or "Unbekannter Markt",
                is_payment_slip_only=any_payment_slip and len(merged_items) == 0,
                items=merged_items,
                cooking_total_eur=round(merged_cooking, 2),
                snacks_total_eur=round(merged_snacks, 2),
                other_food_total_eur=round(merged_other, 2),
                excluded_note=" · ".join(dict.fromkeys(x for x in merged_excluded if x)),
            )
        except JobCancelledError:
            raise
        except Exception:
            if partial_ocr is not None:
                self.last_used_model = f"ocr/{partial_ocr.get('engine') or 'local'}"
                return ReceiptScanResult.model_validate(partial_ocr)
            raise

    def scan_products(self, images: list[bytes], **kw: Any):
        from schemas import ProductScanResult
        from services.prompts import build_product_scan_prompt

        encoded = [prepare_image_base64(img, max_side=1280, quality=84) for img in images[:4]]
        messages = [
            {"role": "system", "content": build_product_scan_prompt()},
            {"role": "user", "content": "Erkenne alle Lebensmittel inklusive Bounding-Boxes [ymin, xmin, ymax, xmax] (0-1000).", "images": encoded},
        ]
        return self._run_schema(ProductScanResult, messages, model=self.vision_model, task_label="Produktfoto-Scan", **kw)

    def scan_flyer(self, images: list[bytes], store: str, **kw: Any):
        from schemas import OfferList
        from services.offer_fetcher import normalize_store_name
        from services.prompts import build_flyer_prompt

        clean_store = normalize_store_name(store)
        encoded = [prepare_image_base64(img, max_side=1280, quality=84) for img in images[:4]]
        messages = [
            {"role": "system", "content": build_flyer_prompt(clean_store)},
            {"role": "user", "content": f"Extrahiere alle Lebensmittelangebote für {clean_store} als JSON.", "images": encoded},
        ]
        return self._run_schema(OfferList, messages, model=self.vision_model, task_label="Prospekt-Scan", **kw)

    def classify_scan(self, images: list[bytes], **kw: Any):
        from schemas import ScanClassification
        from services.prompts import build_scan_classify_prompt

        encoded = [prepare_image_base64(img, max_side=960, quality=80) for img in images[:1]]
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
                retries=1,
                num_ctx=4096,
                min_ram_mb=1500,
                **kw,
            )
        except JobCancelledError:
            raise
        except Exception:
            return ScanClassification(
                scan_type="product",
                detected_store="",
                confidence=0.0,
                reason="Standard-Auswertung als Vorratsfoto",
            )

    def scan_auto(self, images: list[bytes], *, hint_store: str = "", **kw: Any):
        from schemas import ReceiptScanResult, ScanClassification
        from services.offer_fetcher import normalize_store_name
        from services.receipt_enhance import prepare_receipt_images, sanitize_receipt_store
        from services.receipt_ocr import try_ocr_receipt_result

        # Zuerst lokal/deterministisch per Non-LLM-OCR prüfen: vermeidet doppelte Vision-Aufrufe bei Bons
        if images:
            quick_prepared = prepare_receipt_images(images[:3], max_side=1600, quality=86, max_total_frames=3)
            ocr_hit = try_ocr_receipt_result(quick_prepared, hint_store=hint_store)
            if ocr_hit is not None and (len(ocr_hit.get("items") or []) >= 2 or ocr_hit.get("is_payment_slip_only")):
                self.last_used_model = f"ocr/{ocr_hit.get('engine') or 'local'}"
                res_obj = ReceiptScanResult.model_validate(ocr_hit)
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

        classification = self.classify_scan(images, **kw)
        detected_type = classification.scan_type
        raw_store = (classification.detected_store or hint_store or "").strip()[:40]
        resolved_store = normalize_store_name(raw_store) if raw_store else ""

        if detected_type == "receipt":
            result = self.scan_receipt(images, hint_store=resolved_store or hint_store, **kw)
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
            result = self.scan_flyer(images, flyer_store, **kw)
            return "flyer", result, classification, flyer_store
        result = self.scan_products(images, **kw)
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
