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
    r"mastercard|visa\b|debit\s+card|contactless|zahlung\s+erfolgt|approved|"
    r"ec[-\s]*beleg|kunden?[-\s]*beleg|kunde[-\s]*billeg|zahlungsbeleg|beleg[-\s]*nr|bon[-\s]*nr|"
    r"trace[-\s]*nr|vu[-\s]*nr|pos[-\s]*info|as[-\s]*zeit|capt\.?-\s*ref|"
    r"tse[-\s]*(?:signatur|nr|transaktion)?|ust[-\s]*id|uid[-\s]*nr|\buid\b|steuernr|summe\s+eur|zwischensumme|"
    r"r[üu]ckgeld|bar\s+eur|betrag\s+eur|geg\.?\s*(?:bar|mastercard|visa|karte|ec|debit)|aufnahme-\d|img[_-]?\d|scan[_-]?\d|"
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
    (re.compile(r"netto\s*marken[-\s]*discount|netto\s*city|\bnetto\s+markt\b|\bnetto\s*-\s*markt\b|(?<!steuer\s)(?<!mwst\s)\bnetto(?!\s*(?:steuer|brutto|mwst|ust|eur|betrag|summe|gesamt|\d+[.,]\d{2}))(?:\b|markt)", re.IGNORECASE), "Netto Marken-Discount"),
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


def _is_likely_garbled_store_fragment(clean: str) -> bool:
    stripped = re.sub(r"^[^a-zA-ZäöüßÄÖÜ0-9]+|[^a-zA-ZäöüßÄÖÜ0-9]+$", "", clean).strip()
    if not stripped:
        return True
    letters_only = re.sub(r"[^a-zA-ZäöüßÄÖÜ]", "", stripped)
    if len(letters_only) < 2:
        return True
    compact = re.sub(r"\s+", "", stripped)
    if compact and (len(letters_only) / len(compact)) < 0.52:
        return True

    tokens = [tok for tok in stripped.split() if tok]
    if not tokens:
        return True
    single_char_tokens = 0
    short_tokens = 0
    digit_only_tokens = 0
    for tok in tokens:
        core = re.sub(r"[^a-zA-ZäöüßÄÖÜ0-9]", "", tok)
        if not core:
            continue
        if core.isdigit():
            digit_only_tokens += 1
            short_tokens += 1
            if len(core) <= 1:
                single_char_tokens += 1
            continue
        if len(core) == 1:
            single_char_tokens += 1
            short_tokens += 1
        elif len(core) == 2:
            short_tokens += 1

    if len(tokens) >= 2 and single_char_tokens >= 2:
        return True
    if len(tokens) >= 3 and (short_tokens / len(tokens)) >= 0.75:
        return True
    if len(tokens) >= 2 and short_tokens == len(tokens) and digit_only_tokens >= 1:
        return True
    return False


def is_receipt_noise_label(text: str) -> bool:
    clean = (text or "").strip()
    if len(clean) <= 2:
        return True
    if re.fullmatch(r"[\d\s.,:/-]+", clean):
        return True
    if _RECEIPT_NOISE_RE.search(clean):
        return True
    if any(pattern.search(clean) for pattern, _ in _CANONICAL_STORES):
        return False
    return _is_likely_garbled_store_fragment(clean)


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
            elif norm <= 102:
                out[idx] = 0
            else:
                out[idx] = int(((norm - 102) * 255) / 130)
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


def _find_longest_span(flags: list[bool], max_gap: int = 2) -> tuple[int, int] | None:
    best_start = -1
    best_end = -1
    best_len = 0
    cur_start = -1
    gap = 0
    for idx, active in enumerate(flags):
        if active:
            if cur_start == -1:
                cur_start = idx
            gap = 0
            span_len = idx - cur_start + 1
            if span_len > best_len:
                best_len = span_len
                best_start = cur_start
                best_end = idx
        elif cur_start != -1:
            gap += 1
            if gap > max_gap:
                cur_start = -1
                gap = 0
    if best_start < 0 or best_end <= best_start:
        return None
    while best_end > best_start and not flags[best_end]:
        best_end -= 1
    return (best_start, best_end) if best_end > best_start else None


def auto_crop_receipt_image(img: Any) -> Any:
    """Schneidet Tisch-/Hintergrundränder um einen erkannten Kassenbon speicherschonend per reinem PIL zu."""
    w, h = img.size
    if w < 240 or h < 240:
        return img

    thumb = img.convert("RGB")
    thumb.thumbnail((160, 160))
    tw, th = thumb.size
    if tw < 24 or th < 24:
        thumb.close()
        return img

    rgb_bytes = thumb.tobytes()
    thumb.close()
    n = tw * th
    lum = [0] * n
    hist = [0] * 256
    for idx in range(n):
        off = idx * 3
        lv = min(255, max(0, (36 * rgb_bytes[off] + 52 * rgb_bytes[off + 1] + 12 * rgb_bytes[off + 2]) // 100))
        lum[idx] = lv
        hist[lv] += 1

    def _pct(frac: float) -> int:
        target = int(n * frac)
        acc = 0
        for val, count in enumerate(hist):
            acc += count
            if acc >= target:
                return val
        return 255

    p20 = _pct(0.20)
    p50 = _pct(0.50)
    p85 = _pct(0.85)
    p90 = _pct(0.90)
    if (p90 - p20) < 20 or p85 < 100:
        return img

    border_vals: list[int] = []
    for y in range(th):
        row_off = y * tw
        for x in range(tw):
            if x < 2 or x >= tw - 2 or y < 2 or y >= th - 2:
                border_vals.append(lum[row_off + x])
    border_vals.sort()
    border_med = border_vals[len(border_vals) // 2] if border_vals else p20

    has_dark_border = (p85 - border_med) >= 24
    if has_dark_border:
        if p90 >= 175:
            paper_thresh = max(115, int(round(border_med + (p90 - border_med) * 0.52)))
        else:
            paper_thresh = max(92, int(round(border_med + (p85 - border_med) * 0.45)))
    else:
        paper_thresh = max(108, int(round(p50 * 0.88)))

    col_active = [False] * tw
    min_col_hits = max(3, int(round(th * 0.22)))
    for x in range(tw):
        bright = 0
        ink = 0
        for y in range(1, th - 1):
            idx = y * tw + x
            if lum[idx] >= paper_thresh:
                bright += 1
            if 0 < x < tw - 1:
                left = lum[idx - 1]
                right = lum[idx + 1]
                if max(left, right) >= paper_thresh - 10 and abs(left - right) >= 14:
                    ink += 1
        if bright >= min_col_hits and (has_dark_border or ink >= 3 or bright >= th * 0.48):
            col_active[x] = True

    max_gap_x = max(3, int(round(tw * 0.04)))
    x_span = _find_longest_span(col_active, max_gap=max_gap_x)
    if not x_span or (x_span[1] - x_span[0] + 1) < max(6, int(round(tw * 0.16))):
        return img

    sx0, sx1 = x_span
    span_w = sx1 - sx0 + 1
    row_active = [False] * th
    min_row_hits = max(3, int(round(span_w * 0.24)))
    for y in range(th):
        row_off = y * tw
        hits = 0
        row_ink = 0
        for x in range(sx0, sx1 + 1):
            if lum[row_off + x] >= paper_thresh:
                hits += 1
            if x > sx0 and abs(lum[row_off + x] - lum[row_off + x - 1]) >= 14:
                row_ink += 1
        if hits >= min_row_hits or (hits >= span_w * 0.16 and row_ink >= 2):
            row_active[y] = True

    max_gap_y = max(4, int(round(th * 0.08)))
    y_span = _find_longest_span(row_active, max_gap=max_gap_y)
    if not y_span or (y_span[1] - y_span[0] + 1) < max(6, int(round(th * 0.16))):
        return img

    sy0, sy1 = y_span
    fill_w = (sx1 - sx0 + 1) / float(tw)
    fill_h = (sy1 - sy0 + 1) / float(th)
    # Only crop when a clear dark border surrounds the receipt and left/right edges are safely inside frame
    if not has_dark_border or fill_w < 0.24 or (fill_w >= 0.89 and fill_h >= 0.89):
        return img
    if sx0 <= 2 or sx1 >= tw - 3 or fill_w > fill_h * 1.35:
        return img

    pad_x = max(0.055, fill_w * 0.08)
    pad_y = max(0.06, fill_h * 0.075)
    px0 = max(0, int(math.floor(((sx0 / float(tw)) - pad_x) * w)))
    py0 = max(0, int(math.floor(((sy0 / float(th)) - pad_y) * h)))
    px1 = min(w, int(math.ceil((((sx1 + 1) / float(tw)) + pad_x) * w)))
    py1 = min(h, int(math.ceil((((sy1 + 1) / float(th)) + pad_y) * h)))
    if (px1 - px0) < 220 or (py1 - py0) < 220 or ((px1 - px0) >= w * 0.92 and (py1 - py0) >= h * 0.92):
        return img
    return img.crop((px0, py0, px1, py1))


def detect_text_orientation_axis_pil(img: Any) -> str:
    """Erkennt schnell per Projektionsprofil-Varianz, ob Textzeilen waagerecht ('horizontal') oder quer ('vertical') laufen."""
    try:
        thumb = img.convert("L")
        thumb.thumbnail((220, 220))
        tw, th = thumb.size
        if tw < 24 or th < 24:
            thumb.close()
            return "ambiguous"
        raw = thumb.tobytes()
        thumb.close()
    except Exception:
        return "ambiguous"

    x0 = int(tw * 0.14)
    x1 = int(math.ceil(tw * 0.86))
    y0 = int(th * 0.14)
    y1 = int(math.ceil(th * 0.86))
    inner_w = x1 - x0
    inner_h = y1 - y0
    if inner_w < 12 or inner_h < 12:
        return "ambiguous"

    row_means: list[float] = []
    col_sums = [0.0] * inner_w
    for y in range(inner_h):
        off = (y0 + y) * tw
        r_sum = 0.0
        for x in range(inner_w):
            v = float(raw[off + x0 + x])
            r_sum += v
            col_sums[x] += v
        row_means.append(r_sum / inner_w)
    col_means = [c / inner_h for c in col_sums]

    row_energy = sum((row_means[i] - row_means[i - 1]) ** 2 for i in range(1, inner_h)) / max(1, inner_h - 1)
    col_energy = sum((col_means[i] - col_means[i - 1]) ** 2 for i in range(1, inner_w)) / max(1, inner_w - 1)
    if row_energy < 0.8 and col_energy < 0.8:
        return "ambiguous"
    ratio = row_energy / max(0.01, col_energy)
    if ratio >= 1.28:
        return "horizontal"
    if ratio <= (1.0 / 1.28):
        return "vertical"
    return "ambiguous"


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
    allow_split: bool = True,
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
                    cropped = auto_crop_receipt_image(upright)
                    if cropped is not upright:
                        upright.close()
                        upright = cropped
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
                    strips = (
                        split_tall_receipt(upright, max_strips=remaining_slots)
                        if allow_split
                        else [upright]
                    )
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
