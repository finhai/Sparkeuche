"""Spezialisierte Vorverarbeitung für schwach kontrastierte, beschreibbare Blaupapier-Kassenbons (z. B. Edeka/Netto Blue4est) sowie Markt- und Belegbereinigung."""

from __future__ import annotations

import gc
import io
import math
import re
import threading
from typing import Any

_ENHANCE_LOCK = threading.Lock()
_MAX_SAFE_IMAGE_PIXELS = 25_000_000

_GAMMA_LUT: list[int] = [
    255
    if i >= 230
    else (
        min(255, max(0, int(round((i / 95.0) * 25))))
        if i < 95
        else min(255, max(25, int(round(25 + (((i - 95) / 135.0) ** 1.45) * 200))))
    )
    for i in range(256)
]

_RECEIPT_NOISE_RE = re.compile(
    r"(kasse\s*\d*|kassierer(?:in)?|kassiererin\*in|bediener|terminal|kartenzahlung|girocard|maestro|"
    r"ec[-\s]*beleg|kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|beleg[-\s]*nr|bon[-\s]*nr|"
    r"tse[-\s]*(?:signatur|nr|transaktion)?|ust[-\s]*id|steuernr|summe\s+eur|zwischensumme|"
    r"r[üu]ckgeld|bar\s+eur|geg\.?\s*bar|aufnahme-\d|img[_-]?\d|scan[_-]?\d|"
    r"\.(?:jpe?g|png|webp|heic)\b)",
    re.IGNORECASE,
)

_CANONICAL_STORES: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"\bedeka(?:\b|markt|center)|e\s*[-\s]?center|marktkauf", re.IGNORECASE), "Edeka"),
    (re.compile(r"\brewe(?:\b|markt|city|center)", re.IGNORECASE), "Rewe"),
    (re.compile(r"\baldi\s*s(?:ü|ue)d(?:\b|markt)?", re.IGNORECASE), "Aldi Süd"),
    (re.compile(r"\baldi\s*nord(?:\b|markt)?", re.IGNORECASE), "Aldi Nord"),
    (re.compile(r"\baldi(?:\b|markt)", re.IGNORECASE), "Aldi Süd"),
    (re.compile(r"\blidl(?:\b|markt|plus)", re.IGNORECASE), "Lidl"),
    (re.compile(r"\bpenny(?:\b|markt)", re.IGNORECASE), "Penny"),
    (re.compile(r"\bkaufland(?:\b|markt|filiale)", re.IGNORECASE), "Kaufland"),
    (re.compile(r"netto\s*marken[-\s]*discount|netto\s*city|\bnetto(?:\b|markt)", re.IGNORECASE), "Netto Marken-Discount"),
    (re.compile(r"\bdm\b[-\s]*(?:drogerie|markt)?", re.IGNORECASE), "dm"),
    (re.compile(r"\brossmann(?:\b|markt)", re.IGNORECASE), "Rossmann"),
    (re.compile(r"\bmüller(?:\b|markt)|\bmueller(?:\b|markt)", re.IGNORECASE), "Müller"),
    (re.compile(r"\bhit\b(?:\s*markt)?", re.IGNORECASE), "Hit"),
    (re.compile(r"\bnorma\b", re.IGNORECASE), "Norma"),
    (re.compile(r"\bglobus\b", re.IGNORECASE), "Globus"),
    (re.compile(r"\btegut\b", re.IGNORECASE), "tegut"),
    (re.compile(r"\bfamila\b", re.IGNORECASE), "famila"),
    (re.compile(r"\balnatura\b", re.IGNORECASE), "Alnatura"),
    (re.compile(r"\bgo[\s_-]*asia\b", re.IGNORECASE), "Go Asia"),
    (re.compile(r"\bmix[\s_-]*markt\b", re.IGNORECASE), "Mix Markt"),
)

_PRIVATE_LABELS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(r"gut\s*(?:&|und)\s*günstig|\bg\s*&\s*g\b|\bedeka\b", re.IGNORECASE), "Edeka"),
    (re.compile(r"\bja!(?=\s|$|[,.)])|\brewe\s+beste\s+wahl\b|\brewe\s+bio\b", re.IGNORECASE), "Rewe"),
    (re.compile(r"\bk[-\s]?classic\b|\bkaufland\b", re.IGNORECASE), "Kaufland"),
    (re.compile(r"\bsan\s+fabio\b|\bmike\s+mitchell\b|\bnaturgut\b", re.IGNORECASE), "Penny"),
    (re.compile(r"\bmilbona\b|\bchef\s+select\b|\bsol\s*&\s*mar\b|\bcombino\b|\bfreshona\b", re.IGNORECASE), "Lidl"),
    (re.compile(r"\bmilsani\b|\bcucina\s+nobile\b|\bgoldähren\b", re.IGNORECASE), "Aldi Süd"),
    (re.compile(r"\bbalea\b|\bdmbio\b|\bdenkmit\b|\bprofissimo\b", re.IGNORECASE), "dm"),
    (re.compile(r"\bisana\b|\benerbio\b|\brossmann\b", re.IGNORECASE), "Rossmann"),
    (re.compile(r"\bgo[\s_-]*asia\b", re.IGNORECASE), "Go Asia"),
)

_PROMPT_ECHO_RE = re.compile(
    r"pfand,?\s*leergut,?\s*tragetaschen,?\s*rabattzeilen\s+und\s+reines\s+non-food\s+ausgeschlossen\.?",
    re.IGNORECASE,
)


def is_receipt_noise_label(text: str) -> bool:
    clean = (text or "").strip()
    if len(clean) <= 2:
        return True
    if re.fullmatch(r"[\d\s.,:/-]+", clean):
        return True
    return bool(_RECEIPT_NOISE_RE.search(clean))


def infer_store_from_items(items: list[Any]) -> str:
    for item in items:
        if isinstance(item, dict):
            name = str(item.get("name") or "")
        else:
            name = str(getattr(item, "name", "") or "")
        if not name:
            continue
        for pattern, store in _PRIVATE_LABELS:
            if pattern.search(name):
                return store
    return ""


def _extract_canonical_store(raw: str) -> str:
    cleaned = re.sub(r"\(\+\d+\s+weitere\)", " ", raw or "", flags=re.IGNORECASE)
    cleaned = re.sub(r"\b(?:bon|kassenbon|kassenzettel|scan)\b", " ", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned:
        return ""
    for pattern, store in _CANONICAL_STORES:
        if pattern.search(cleaned):
            return store
    if is_receipt_noise_label(cleaned):
        return ""
    head = cleaned.split("·", 1)[0].strip()
    if not head or is_receipt_noise_label(head):
        return ""
    return head[:48]


def sanitize_receipt_store(
    raw_store: str,
    fallback_label: str = "",
    *,
    hint_store: str = "",
    items: list[Any] | None = None,
) -> str:
    """Bereinigt Kassen-/EC-Texte (z. B. 'Kasse 764, Kassiererin*in 3573', 'KUNDE-BILLEG') zu einem sauberen Marktnamen."""
    for candidate in (raw_store, hint_store, fallback_label):
        resolved = _extract_canonical_store(candidate)
        if resolved:
            return resolved
    if items:
        inferred = infer_store_from_items(items)
        if inferred:
            return inferred
    return ""


def sanitize_excluded_note(note: str) -> str:
    cleaned = _PROMPT_ECHO_RE.sub("", note or "")
    cleaned = re.sub(
        r"(?:^|\s)Auto-Erkennung:\s*Kassenbon(?:\s+mit\s+Artikeln\s+und\s+Summe)?",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"\s*·\s*·\s*", " · ", cleaned)
    return cleaned.strip(" ·,;-\t\n\r")


def is_blue_thermal_paper(img: Any) -> bool:
    """Erkennt bläulich-graues Öko-Thermopapier (Koehler Blue4est bei Edeka/Netto)."""
    thumb = img.convert("RGB")
    thumb.thumbnail((120, 120))
    pixels = thumb.getdata()
    samples = 0
    b_minus_r_sum = 0
    b_sum = 0
    for r, g, b in pixels:
        if b >= 70 and b >= g - 8:
            b_minus_r_sum += b - r
            b_sum += b
            samples += 1
    if samples < 25:
        return False
    return (b_minus_r_sum / samples) >= 6.0 and (b_sum / samples) >= 95.0


def is_already_high_contrast_monochrome(img: Any) -> bool:
    """Erkennt bereits binarisierte/monochrome Kassenbons, um Doppel-Schärfung und Halos zu vermeiden."""
    thumb = img.convert("RGB")
    thumb.thumbnail((120, 120))
    pixels = thumb.getdata()
    total = 0
    near_gray = 0
    extreme_bw = 0
    for r, g, b in pixels:
        total += 1
        if max(abs(r - g), abs(g - b), abs(r - b)) <= 8:
            near_gray += 1
        lum = (r + g + b) / 3.0
        if lum >= 232 or lum <= 55:
            extreme_bw += 1
    thumb.close()
    if total < 25:
        return False
    return (near_gray / total) >= 0.94 and (extreme_bw / total) >= 0.72


def _flatfield_normalize_gray(gray: Any) -> Any:
    """Entfernt Schatten, Knicke und ungleichmäßige Beleuchtung über eine schnelle lokale Hintergrund-Division."""
    from PIL import Image, ImageFilter

    w, h = gray.size
    if w < 16 or h < 16:
        return gray
    small_w = max(8, w // 4)
    small_h = max(8, h // 4)
    blur_radius = max(8, min(32, int(round(min(small_w, small_h) * 0.08))))
    small = gray.resize((small_w, small_h), Image.Resampling.BILINEAR)
    try:
        blurred = small.filter(ImageFilter.BoxBlur(blur_radius))
        try:
            bg = blurred.resize((w, h), Image.Resampling.BILINEAR)
        finally:
            blurred.close()
    finally:
        small.close()

    try:
        src_bytes = gray.tobytes()
        bg_bytes = bg.tobytes()
        out = bytearray(len(src_bytes))
        for idx, (pix, bg_val) in enumerate(zip(src_bytes, bg_bytes, strict=False)):
            denom = bg_val if bg_val > 64 else 64
            norm = (pix * 255) // denom
            if norm >= 232:
                out[idx] = 255
            elif norm <= 115:
                out[idx] = 0
            else:
                out[idx] = int(((norm - 115) * 255) / 117)
        return Image.frombytes("L", (w, h), bytes(out))
    finally:
        bg.close()


def enhance_receipt_image(img: Any) -> Any:
    """Normalisiert Blaupapier-Stich, Schatten und schwach kontrastierte Thermodruck-Schrift speicherschonend."""
    from PIL import ImageFilter, ImageOps

    if is_already_high_contrast_monochrome(img):
        gray_mono = img.convert("L")
        try:
            auto = ImageOps.autocontrast(gray_mono, cutoff=0.5)
            try:
                return auto.convert("RGB")
            finally:
                auto.close()
        finally:
            gray_mono.close()

    rgb = img if img.mode == "RGB" else img.convert("RGB")
    blue_paper = is_blue_thermal_paper(rgb)
    # Rot/Grün stärker gewichten, um blauen Hintergrund von Blue4est-Papier anzuheben
    weights = (0.56, 0.34, 0.10, 0.0) if blue_paper else (0.42, 0.43, 0.15, 0.0)
    gray = rgb.convert("L", weights)
    if rgb is not img:
        rgb.close()

    flat = None
    sharpened = None
    try:
        flat = _flatfield_normalize_gray(gray)
        sharpened = flat.filter(ImageFilter.UnsharpMask(radius=1.0, percent=115, threshold=4))
        return sharpened.convert("RGB")
    finally:
        for handle in (sharpened, flat, gray):
            if handle is not None:
                try:
                    handle.close()
                except Exception:
                    pass


def split_tall_receipt(
    img: Any,
    *,
    aspect_threshold: float = 1.55,
    min_height: int = 1350,
    max_strips: int = 5,
) -> list[Any]:
    """Teilt hohe/lange Kassenbons in überlappende horizontale Streifen, damit kleine Preise scharf bleiben."""
    w, h = img.size
    if w <= 0 or h < min_height:
        return [img]
    if (h / w) < aspect_threshold and h < 1900:
        return [img]
    target_strip_h = max(720, int(round(w * 0.78)))
    num_strips = min(max_strips, max(2, math.ceil(h / target_strip_h)))
    overlap = int(round((h / num_strips) * 0.20))
    step = (h - overlap) / num_strips
    strips: list[Any] = []
    for idx in range(num_strips):
        top = max(0, int(round(idx * step)))
        bottom = h if idx == num_strips - 1 else min(h, int(round(top + (h / num_strips) + overlap)))
        if bottom - top >= 200:
            strips.append(img.crop((0, top, w, bottom)))
    return strips or [img]


def _fit_strip_dimensions(w: int, h: int, *, max_side: int, max_pixels: int = 2_200_000) -> tuple[int, int]:
    """Berechnet speicherschonende Zielmaße für Kassenbon-Streifen bei scharfer Textbreite."""
    if w <= 0 or h <= 0:
        return max(1, w), max(1, h)
    scale = 1.0
    if w > max_side:
        scale = min(scale, max_side / float(w))
    elif h > max_side * 1.45:
        scale = min(scale, (max_side * 1.45) / float(h))
    elif w < 920 and h < 1600:
        scale = min(1.5, 1080.0 / float(w))
    scaled_pixels = (w * scale) * (h * scale)
    if scaled_pixels > max_pixels:
        scale *= (max_pixels / scaled_pixels) ** 0.5
    return max(1, int(round(w * scale))), max(1, int(round(h * scale)))


def prepare_receipt_images(
    images: list[bytes],
    *,
    max_side: int = 1280,
    quality: int = 86,
    max_total_frames: int = 5,
    enhance: bool = True,
) -> list[bytes]:
    """Bereitet Kassenbon-Fotos überlappend gekachelt, aufrecht und optional kontrastverstärkt vor."""
    try:
        import pillow_heif

        pillow_heif.register_heif_opener()
    except ImportError:
        pass
    try:
        from PIL import Image, ImageOps

        if getattr(Image, "MAX_IMAGE_PIXELS", None) is None or Image.MAX_IMAGE_PIXELS > _MAX_SAFE_IMAGE_PIXELS:
            Image.MAX_IMAGE_PIXELS = _MAX_SAFE_IMAGE_PIXELS
    except ImportError:
        return list(images[:max_total_frames])

    safe_frames = max(1, min(8, int(max_total_frames or 5)))
    prepared: list[bytes] = []
    with _ENHANCE_LOCK:
        for raw in images[:safe_frames]:
            if len(prepared) >= safe_frames:
                break
            try:
                with Image.open(io.BytesIO(raw)) as img:
                    upright = ImageOps.exif_transpose(img)
                    uw, uh = upright.size
                    # Breite auf max_side deckeln, aber Höhe für langes Bon-Tiling bis ~4800px bewahren
                    if uw > 0 and uh > uw * 1.15:
                        upright.thumbnail((max_side, max(max_side * 4, 4800)), Image.Resampling.LANCZOS)
                    else:
                        upright.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
                    if upright.mode != "RGB":
                        rgb_upright = upright.convert("RGB")
                        upright.close()
                        upright = rgb_upright
                    remaining_slots = max(1, safe_frames - len(prepared))
                    strips = split_tall_receipt(upright, max_strips=remaining_slots)
                    for strip in strips:
                        if len(prepared) >= safe_frames:
                            if strip is not upright:
                                strip.close()
                            break
                        sw, sh = strip.size
                        tw, th = _fit_strip_dimensions(sw, sh, max_side=max_side)
                        resized = strip if (tw == sw and th == sh) else strip.resize((tw, th), Image.Resampling.LANCZOS)
                        processed = enhance_receipt_image(resized) if enhance else resized
                        buf = io.BytesIO()
                        processed.save(buf, format="JPEG", quality=quality, optimize=True)
                        prepared.append(buf.getvalue())
                        buf.close()
                        if processed is not resized:
                            processed.close()
                        if resized is not strip:
                            resized.close()
                        if strip is not upright:
                            strip.close()
                    upright.close()
            except Exception:
                if len(prepared) < safe_frames:
                    prepared.append(raw)
        gc.collect()
    return prepared or list(images[:safe_frames])
