"""Spezialisierte Vorverarbeitung für schwach kontrastierte, beschreibbare Blaupapier-Kassenbons (z. B. Edeka/Netto Blue4est) sowie Markt- und Belegbereinigung."""

from __future__ import annotations

import io
import re
from typing import Any

_GAMMA_LUT: list[int] = [
    255 if i >= 232 else min(255, max(0, int(round(((i / 232.0) ** 1.38) * 242))))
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
    (re.compile(r"\bedeka\b|e\s*[-\s]?center|marktkauf", re.IGNORECASE), "Edeka"),
    (re.compile(r"\brewe\b", re.IGNORECASE), "Rewe"),
    (re.compile(r"aldi\s*s(?:ü|ue)d", re.IGNORECASE), "Aldi Süd"),
    (re.compile(r"aldi\s*nord", re.IGNORECASE), "Aldi Nord"),
    (re.compile(r"\baldi\b", re.IGNORECASE), "Aldi Süd"),
    (re.compile(r"\blidl\b", re.IGNORECASE), "Lidl"),
    (re.compile(r"\bpenny\b", re.IGNORECASE), "Penny"),
    (re.compile(r"\bkaufland\b", re.IGNORECASE), "Kaufland"),
    (re.compile(r"netto\s*marken[-\s]*discount|netto\s*city|\bnetto\b", re.IGNORECASE), "Netto Marken-Discount"),
    (re.compile(r"\bdm\b[-\s]*(?:drogerie|markt)?", re.IGNORECASE), "dm"),
    (re.compile(r"\brossmann\b", re.IGNORECASE), "Rossmann"),
    (re.compile(r"\bmüller\b|\bmueller\b", re.IGNORECASE), "Müller"),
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


def enhance_receipt_image(img: Any) -> Any:
    """Normalisiert Blaupapier-Stich, Schatten und schwach kontrastierte Thermodruck-Schrift."""
    from PIL import Image, ImageChops, ImageFilter, ImageMath, ImageOps

    rgb = img.convert("RGB")
    blue_paper = is_blue_thermal_paper(rgb)
    # Rot/Grün stärker gewichten, um blauen Hintergrund von Blue4est-Papier anzuheben
    weights = (0.56, 0.34, 0.10, 0.0) if blue_paper else (0.42, 0.43, 0.15, 0.0)
    gray = rgb.convert("L", weights)

    w, h = gray.size
    radius = max(12, min(36, int(min(w, h) * 0.028)))
    bg_blur = gray.filter(ImageFilter.BoxBlur(radius))
    floor_img = Image.new("L", gray.size, 44)
    bg_safe = ImageChops.lighter(bg_blur, floor_img)

    try:
        flat = ImageMath.eval(
            "convert(int(min(255, max(0, (float(s) * 244.0) / float(b)))), 'L')",
            s=gray,
            b=bg_safe,
        )
    except Exception:
        flat = ImageOps.autocontrast(gray, cutoff=1)

    contrasted = flat.point(_GAMMA_LUT)
    sharpened = contrasted.filter(ImageFilter.UnsharpMask(radius=1.2, percent=140, threshold=4))
    return sharpened.convert("RGB")


def split_tall_receipt(img: Any, *, aspect_threshold: float = 2.2, min_height: int = 1500, max_strips: int = 3) -> list[Any]:
    """Teilt extrem hohe, schmale Bon-Streifen in überlappende Teilbilder, damit kleine Zahlen nicht verloren gehen."""
    w, h = img.size
    if w <= 0 or h < min_height or (h / w) < aspect_threshold:
        return [img]
    num_strips = 2 if (h / w) < 3.4 else min(max_strips, 3)
    overlap = int(round((h / num_strips) * 0.18))
    step = (h - overlap) / num_strips
    strips: list[Any] = []
    for idx in range(num_strips):
        top = max(0, int(round(idx * step)))
        bottom = h if idx == num_strips - 1 else min(h, int(round(top + (h / num_strips) + overlap)))
        if bottom - top >= 200:
            strips.append(img.crop((0, top, w, bottom)))
    return strips or [img]


def prepare_receipt_images(
    images: list[bytes],
    *,
    max_side: int = 2400,
    quality: int = 90,
    max_total_frames: int = 6,
) -> list[bytes]:
    """Bereitet Kassenbon-Fotos hochauflösend und kontrastverstärkt (inkl. Streifen-Tiling) für das Vision-Modell vor."""
    try:
        import pillow_heif

        pillow_heif.register_heif_opener()
    except ImportError:
        pass
    try:
        from PIL import Image, ImageOps
    except ImportError:
        return list(images)

    prepared: list[bytes] = []
    for raw in images:
        try:
            with Image.open(io.BytesIO(raw)) as img:
                upright = ImageOps.exif_transpose(img).convert("RGB")
                strips = split_tall_receipt(upright)
                for strip in strips:
                    if len(prepared) >= max_total_frames:
                        break
                    sw, sh = strip.size
                    longest = max(sw, sh, 1)
                    if longest > max_side:
                        strip.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
                    elif sw < 920 and sh < 1600:
                        scale = min(1.6, 1100.0 / max(1, sw))
                        strip = strip.resize(
                            (max(1, int(round(sw * scale))), max(1, int(round(sh * scale)))),
                            Image.Resampling.LANCZOS,
                        )
                    enhanced = enhance_receipt_image(strip)
                    buf = io.BytesIO()
                    enhanced.save(buf, format="JPEG", quality=quality, optimize=True)
                    prepared.append(buf.getvalue())
        except Exception:
            if len(prepared) < max_total_frames:
                prepared.append(raw)
    return prepared or list(images)
