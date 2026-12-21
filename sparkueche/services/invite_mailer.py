"""Optionale SMTP-E-Mail-Zustellung für SparKüche-Einladungen (ausschließlich Python-Stdlib)."""

from __future__ import annotations

import html
import os
import re
import smtplib
import ssl
from datetime import datetime
from email.message import EmailMessage
from typing import Any
from urllib.parse import quote, urlencode, urlparse, urlunparse

_HEADER_CTRL_RE = re.compile(r"[\r\n\0]+")


def _clean_header(value: str, max_len: int = 160) -> str:
    return _HEADER_CTRL_RE.sub(" ", (value or "")).strip()[:max_len]


def _extract_safe_http_url(raw: str) -> str | None:
    cleaned = _clean_header(raw, max_len=300)
    if not cleaned:
        return None
    try:
        parsed = urlparse(cleaned)
    except ValueError:
        return None
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return None
    return urlunparse((parsed.scheme, parsed.netloc, parsed.path or "/", "", "", ""))


def is_smtp_configured() -> bool:
    host = (os.getenv("SMTP_HOST") or "").strip()
    sender = (os.getenv("SMTP_FROM") or os.getenv("SMTP_USER") or "").strip()
    return bool(host and sender)


def resolve_public_app_url(fallback_origin: str = "") -> str:
    for candidate in ((os.getenv("APP_PUBLIC_URL") or "").strip(), fallback_origin.strip()):
        safe = _extract_safe_http_url(candidate)
        if safe:
            return safe.rstrip("/")
    return "https://sparkueche.local"


def _format_german_expiry(expires_at_iso: str) -> str:
    if not expires_at_iso:
        return "in 7 Tagen"
    try:
        dt = datetime.fromisoformat(expires_at_iso)
        return dt.strftime("%d.%m.%Y %H:%M Uhr")
    except ValueError:
        return expires_at_iso[:16].replace("T", " ") + " Uhr"


def build_invite_login_url(app_url: str, recipient_email: str) -> str:
    base = _extract_safe_http_url(app_url) or "https://sparkueche.local/"
    parsed = urlparse(base)
    query = urlencode({"invite_email": recipient_email.strip().lower()})
    return urlunparse((parsed.scheme, parsed.netloc, parsed.path or "/", "", query, ""))


def build_invite_email(
    *,
    recipient_email: str,
    recipient_name: str,
    inviter_name: str,
    temporary_password: str,
    app_url: str,
    expires_at_iso: str,
    role: str = "member",
    personal_note: str = "",
) -> dict[str, str]:
    """Erstellt eine deutschsprachige Einladungs-E-Mail (HTML + Text + mailto-Link)."""
    clean_email = _clean_header(recipient_email.lower(), 160)
    clean_name = _clean_header(recipient_name, 80)
    clean_inviter = _clean_header(inviter_name or "dem SparKüche-Admin", 80)
    clean_note = (personal_note or "").replace("\0", "").strip()[:400]
    clean_pw = _clean_header(temporary_password, 64)
    role_label = "Administrator" if role == "admin" else "Mitglied"
    expiry_label = _format_german_expiry(expires_at_iso)
    safe_origin = (_extract_safe_http_url(app_url) or "https://sparkueche.local").rstrip("/")
    login_url = build_invite_login_url(safe_origin, clean_email) if clean_email else safe_origin

    greeting = f"Hallo {clean_name}," if clean_name else "Hallo,"
    subject = _clean_header("Deine Einladung zu SparKüche – Zugangsdaten & Kurzanleitung", 160)

    text_lines = [
        greeting,
        "",
        f"du wurdest von {clean_inviter} zu SparKüche eingeladen!",
        "Der Zugang ist ausschließlich per persönlicher E-Mail-Einladung möglich.",
        "",
    ]
    if clean_note:
        text_lines.extend([f'Nachricht: „{clean_note}“', ""])
    text_lines.extend(
        [
            "WAS IST SPARKÜCHE?",
            "SparKüche ist dein persönlicher Küchen-, Vorrats- und Einkaufsplaner:",
            "- Vorräte & Haltbarkeit im Blick behalten, damit weniger im Müll landet.",
            "- Kassenbons (auch lange in mehreren Teilfotos) & Barcodes einfach scannen.",
            "- Abwechslungsreiche Wochenpläne passend zu Vorrat, Budget & Angeboten.",
            "- Einkaufsliste unterwegs am Handy abhaken und zu Hause in Ruhe planen.",
            "",
            "DEINE ZUGANGSDATEN (ERSTANMELDUNG)",
            f"Anmelde-Link: {login_url}",
            f"E-Mail:       {clean_email or '(deine eingeladene E-Mail-Adresse)'}",
            f"Startpasswort (einmalig): {clean_pw}",
            f"Rolle:        {role_label}",
            f"Gültig bis:   {expiry_label}",
            "",
            "WICHTIG & DATENSCHUTZ:",
            "Bei der ersten Anmeldung wählst du selbst deinen eigenen Benutzernamen (optional deinen Anzeigenamen) und ersetzt das Startpasswort durch dein eigenes Passwort.",
            "Diese Angaben bleiben privat – auch die Verwaltung sieht sie nicht.",
            "Danach führt dich eine kurze Ersteinrichtung in etwa einer Minute durch die App.",
            "",
            "AUF DEM HANDY INSTALLIEREN (ALS APP)",
            "iPhone / iPad (Safari):",
            "1. Öffne den Anmelde-Link in Safari.",
            "2. Tippe unten auf das Teilen-Symbol (Quadrat mit Pfeil nach oben).",
            "3. Wähle „Zum Home-Bildschirm“ und bestätige mit „Hinzufügen“.",
            "",
            "Android (Chrome):",
            "1. Öffne den Anmelde-Link in Chrome.",
            "2. Tippe oben rechts auf das Drei-Punkte-Menü.",
            "3. Wähle „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.",
            "",
            "AM DESKTOP (PC / MAC)",
            f"Öffne einfach {safe_origin} im Browser (Chrome, Edge, Firefox oder Safari) und melde dich mit deiner E-Mail und dem Startpasswort an.",
            "",
            "Viele Grüße",
            f"Dein SparKüche-Team ({clean_inviter})",
        ]
    )
    text_body = "\n".join(text_lines)

    esc_greeting = html.escape(greeting, quote=True)
    esc_inviter = html.escape(clean_inviter, quote=True)
    esc_email = html.escape(clean_email, quote=True)
    esc_pw = html.escape(clean_pw, quote=True)
    esc_login = html.escape(login_url, quote=True)
    esc_origin = html.escape(safe_origin, quote=True)
    esc_expiry = html.escape(expiry_label, quote=True)
    esc_role = html.escape(role_label, quote=True)
    esc_note = html.escape(clean_note, quote=True).replace("\n", "<br />")

    note_block = (
        f'<div style="margin:0 0 18px;padding:12px 14px;border-left:3px solid #C94B82;'
        f'background:#241B28;border-radius:6px;color:#F5EFF3;font-size:14px;line-height:1.5;">'
        f"{esc_note}</div>"
        if esc_note
        else ""
    )

    html_body = f"""<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8" />
  <title>{html.escape(subject, quote=True)}</title>
</head>
<body style="margin:0;padding:24px;background:#120F14;color:#F5EFF3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <div style="max-width:600px;margin:0 auto;background:#1D1620;border:1px solid rgba(245,239,243,0.12);border-radius:16px;overflow:hidden;">
    <div style="padding:24px 28px;background:#6D214F;border-bottom:1px solid rgba(245,239,243,0.12);">
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.12em;color:#F5EFF3;opacity:0.85;">Persönliche Einladung</div>
      <h1 style="margin:6px 0 0;font-size:26px;font-weight:600;color:#F5EFF3;">Willkommen bei SparKüche</h1>
    </div>
    <div style="padding:24px 28px;font-size:14px;line-height:1.6;color:#E7DCE3;">
      <p style="margin:0 0 14px;color:#F5EFF3;font-size:15px;">{esc_greeting}</p>
      <p style="margin:0 0 16px;">du wurdest von <strong>{esc_inviter}</strong> zu <strong>SparKüche</strong> eingeladen. Der Zugang ist ausschließlich per persönlicher E-Mail-Einladung möglich.</p>
      {note_block}
      <div style="margin:0 0 18px;padding:16px 18px;background:#18121B;border:1px solid rgba(201,75,130,0.45);border-radius:12px;">
        <div style="font-size:12px;font-weight:600;color:#E488B2;margin-bottom:8px;">DEINE ZUGANGSDATEN FÜR DIE ERSTANMELDUNG</div>
        <div style="margin:4px 0;"><strong>E-Mail:</strong> {esc_email or '(deine eingeladene E-Mail-Adresse)'}</div>
        <div style="margin:4px 0;"><strong>Einmal-Startpasswort:</strong> <code style="padding:2px 6px;border-radius:6px;background:#241B28;color:#F5EFF3;font-size:14px;letter-spacing:0.04em;">{esc_pw}</code></div>
        <div style="margin:4px 0;"><strong>Rolle:</strong> {esc_role}</div>
        <div style="margin:4px 0;"><strong>Gültig bis:</strong> {esc_expiry}</div>
        <p style="margin:10px 0 14px;font-size:12px;color:#E4B45C;">Wichtig: Bei der ersten Anmeldung wählst du deinen eigenen Benutzernamen (optional deinen Anzeigenamen) und dein persönliches Passwort. Diese Angaben bleiben privat.</p>
        <a href="{esc_login}" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#C94B82;color:#F5EFF3;text-decoration:none;font-weight:600;font-size:14px;">Jetzt anmelden &amp; starten</a>
      </div>
      <h2 style="margin:20px 0 8px;font-size:15px;color:#F5EFF3;">Kurz erklärt: Was ist SparKüche?</h2>
      <ul style="margin:0 0 16px;padding-left:18px;color:#CFC1CB;">
        <li>Vorräte &amp; Haltbarkeit einfach im Blick behalten.</li>
        <li>Kassenbons (auch lange Bons in mehreren Teilfotos) &amp; Barcodes scannen.</li>
        <li>Abwechslungsreiche Wochenpläne passend zu Vorrat, Budget &amp; Angeboten.</li>
        <li>Einkaufsliste unterwegs am Handy abhaken &amp; zu Hause bequem planen.</li>
      </ul>
      <h2 style="margin:20px 0 8px;font-size:15px;color:#F5EFF3;">Auf dem Handy als App installieren</h2>
      <p style="margin:0 0 6px;"><strong>iPhone / iPad (Safari):</strong> Link öffnen → Teilen-Symbol → „Zum Home-Bildschirm“ → „Hinzufügen“.</p>
      <p style="margin:0 0 14px;"><strong>Android (Chrome):</strong> Link öffnen → Drei-Punkte-Menü → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.</p>
      <h2 style="margin:20px 0 8px;font-size:15px;color:#F5EFF3;">Auf dem Desktop nutzen</h2>
      <p style="margin:0 0 10px;">Öffne <a href="{esc_origin}" style="color:#E488B2;">{esc_origin}</a> in Chrome, Edge, Firefox oder Safari und melde dich mit deiner E-Mail-Adresse und dem Startpasswort an.</p>
      <p style="margin:18px 0 0;font-size:12px;color:#A896A3;">Nach dem ersten Passwortwechsel führt dich eine kurze 1-Minuten-Einrichtung durch die wichtigsten Funktionen.</p>
    </div>
  </div>
</body>
</html>"""

    mailto_url = (
        f"mailto:{quote(clean_email, safe='@.')}"
        f"?subject={quote(subject, safe='')}"
        f"&body={quote(text_body, safe='')}"
    ) if clean_email else ""

    return {
        "subject": subject,
        "html": html_body,
        "text": text_body,
        "mailtoUrl": mailto_url,
        "loginUrl": login_url,
    }


def send_invite_email_smtp(
    *,
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str,
) -> dict[str, Any]:
    """Versendet die Einladung per SMTP, sofern SMTP_HOST und SMTP_FROM gesetzt sind."""
    host = (os.getenv("SMTP_HOST") or "").strip()
    sender = _clean_header(os.getenv("SMTP_FROM") or os.getenv("SMTP_USER") or "", 160)
    if not host or not sender:
        return {
            "mode": "preview",
            "message": "SMTP nicht konfiguriert – Einladung bereit zum Kopieren oder Öffnen im E-Mail-Programm.",
        }

    port_raw = (os.getenv("SMTP_PORT") or "587").strip()
    try:
        port = max(1, min(65535, int(port_raw)))
    except ValueError:
        port = 587
    secure_env = (os.getenv("SMTP_SECURE") or "").strip().lower()
    use_ssl = secure_env in ("1", "true", "yes", "ssl") or port == 465
    smtp_user = (os.getenv("SMTP_USER") or "").strip()
    smtp_pass = os.getenv("SMTP_PASS") or ""

    clean_to = _clean_header(to_email.lower(), 160)
    msg = EmailMessage()
    msg["From"] = sender
    msg["To"] = clean_to
    msg["Subject"] = _clean_header(subject, 160)
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    tls_ctx = ssl.create_default_context()
    try:
        if use_ssl:
            with smtplib.SMTP_SSL(host, port, timeout=15, context=tls_ctx) as server:
                if smtp_user and smtp_pass:
                    server.login(smtp_user, smtp_pass)
                server.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=15) as server:
                server.ehlo()
                if server.has_extn("starttls"):
                    server.starttls(context=tls_ctx)
                    server.ehlo()
                if smtp_user and smtp_pass:
                    server.login(smtp_user, smtp_pass)
                server.send_message(msg)
        return {
            "mode": "smtp",
            "message": f"Einladungs-E-Mail erfolgreich per SMTP an {clean_to} gesendet.",
        }
    except Exception:
        return {
            "mode": "failed",
            "message": "SMTP-Versand fehlgeschlagen. Prüfe SMTP-Einstellungen oder nutze die Vorschau zum Versenden.",
        }
