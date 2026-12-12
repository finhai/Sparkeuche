"""Injiziert Manifest, Theme-Color, Apple-Touch-Icon und SW-Registrierung idempotent in Streamlit."""

from __future__ import annotations

from pathlib import Path

MARKER = "<!-- SPARKUECHE_PWA -->"
SNIPPET = f"""{MARKER}
<link rel="manifest" href="/manifest.webmanifest" />
<meta name="theme-color" content="#6d214f" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<meta name="apple-mobile-web-app-title" content="SparKüche" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<script>
if ("serviceWorker" in navigator) {{
  window.addEventListener("load", function () {{
    navigator.serviceWorker.register("/sw.js").catch(function () {{}});
  }});
}}
</script>
"""


def main() -> None:
    import streamlit

    index_path = Path(streamlit.__file__).resolve().parent / "static" / "index.html"
    if not index_path.exists():
        raise FileNotFoundError(f"Streamlit index.html nicht gefunden: {index_path}")
    html_text = index_path.read_text(encoding="utf-8")
    if MARKER in html_text:
        return
    if "</head>" not in html_text:
        raise RuntimeError("Kein </head>-Tag in Streamlits index.html gefunden.")
    patched = html_text.replace("</head>", f"{SNIPPET}</head>", 1)
    index_path.write_text(patched, encoding="utf-8")


if __name__ == "__main__":
    main()
