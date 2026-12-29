"""Optionale SMTP-E-Mail-Zustellung für SparKüche-Einladungen (ausschließlich Python-Stdlib)."""

from __future__ import annotations

import html
import os
import re
import smtplib
import ssl
from datetime import datetime
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid, parseaddr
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
    subject = _clean_header("Deine Einladung zu SparKüche – Zugangsdaten, Haushalt & Kurzanleitung", 160)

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
            "DEINE ZUGANGSDATEN (ERSTANMELDUNG)",
            f"Anmelde-Link: {login_url}",
            f"E-Mail:       {clean_email or '(deine eingeladene E-Mail-Adresse)'}",
            f"Startpasswort (einmalig): {clean_pw}",
            f"Rolle:        {role_label}",
            f"Gültig bis:   {expiry_label}",
            "",
            "ERSTER START IN 3 SCHRITTEN",
            "1. Öffne den Anmelde-Link direkt im Browser (Safari / Chrome / Firefox) und melde dich mit E-Mail und Einmal-Startpasswort an.",
            "2. Wähle deinen eigenen Benutzernamen (Achtung: nach der Einrichtung dauerhaft festgelegt und nicht mehr änderbar) und ersetze das Startpasswort durch dein eigenes Passwort (mind. 10 Zeichen, Groß-/Kleinbuchstaben & Zahl empfohlen). Diese Angaben bleiben privat – auch die Verwaltung sieht sie nicht. Danach kannst du dich jederzeit per Benutzername oder E-Mail anmelden.",
            "3. Durchlaufe die 1-Minuten-Einrichtung (PLZ, Märkte, Geschmack, Budget, Design) und aktiviere optional die 2-Faktor-Anmeldung (2FA) unter Einstellungen → Profil & Konto (Bereich „Sicherheit & Anmeldung“). Bitte speichere die 2FA-Wiederherstellungscodes sicher ab.",
            "",
            "HAUSHALT EINRICHTEN (PAARE, WGs & FREUNDE)",
            "- Gemeinsamer Haushalt (Partner / WG): Nutzt ein gemeinsames Einladungskonto für eure Küche. Weitere Handys oder PCs koppelt ihr bequem per QR-Code über „Verknüpfte Geräte“ (Geräte & Sync im Einstellungsmenü; starkes Passwort und optional 2FA empfohlen). Pro Artikel oder Ausgabe könnt ihr zwischen „Haushalt“ und „Privat“ umschalten.",
            "- Eigener Haushalt (getrennte Freunde): Jede Person bzw. jeder Haushalt bekommt eine eigene Einladung per E-Mail. Alle Vorräte, Pläne und Budgets bleiben strikt voneinander getrennt.",
            "",
            "KURZANLEITUNG: DEINE 5 BEREICHE",
            "- Heute: Dein täglicher Start – heutige Gerichte direkt starten, fehlende Zutaten mit „+ Liste“ ergänzen und dringende Vorräte retten.",
            "- Vorrat & Scannen: Haltbarkeit & offene Packungen im Blick, plus Rückgängig/Wiederholen. Live-Kamera-Scan für lange Kassenbons (mehrere Teilfotos) & Barcodes läuft ausschließlich am Smartphone; am PC stehen Datei-Upload & manuelle Eingabe bereit.",
            "- Plan & Einkauf: Abwechslungsreiche Wochenpläne passend zu Vorrat & Budget, gruppierte Angebote mit App-Preis-Kennzeichnung (z. B. Lidl Plus, Kaufland Card) & „Ohne App“-Filter, sowie eine nach Abteilungen sortierte Einkaufsliste.",
            "- Kochen: Geführter Kochmodus mit Multi-Timer, Handy-PiP-Ansicht, Wake-Lock und Einheiten-Umschalter (Metrisch/Imperial).",
            "- Budget & Kalender: Monatliche/quartalsweise Ausgaben & Ersparnis im Blick. Termine lassen sich direkt in deiner nativen Kalender-App abonnieren (Apple Kalender, Outlook, Thunderbird oder Android/ICSx⁵ per webcal:// / .ics inkl. nativer Erinnerungen – ganz ohne Google-Konto; Google Kalender ist optional) – ohne störende Push-Nachrichten aus der App.",
            "",
            "AUF DEM HANDY ALS APP & AM DESKTOP NUTZEN",
            "Hinweis: Öffne den Link dafür direkt in Safari bzw. Chrome – nicht im Vorschau-Browser deines E-Mail-Programms.",
            "- iPhone / iPad (Safari): Link öffnen → Teilen-Symbol → „Zum Home-Bildschirm“ → „Hinzufügen“.",
            "- Android (Chrome): Link öffnen → Drei-Punkte-Menü → „App installieren“.",
            f"- Desktop (PC / Mac): {safe_origin} im Browser (Chrome, Edge, Firefox, Safari) öffnen und anmelden.",
            "",
            "GUT ZU WISSEN FÜR DEN ALLTAG",
            "- Passwort vergessen / Konto gesperrt / 2FA verloren: Da es auf diesem privaten Server keinen automatischen Self-Service-Reset gibt, antworte einfach kurz auf diese E-Mail – die Verwaltung stellt dir ein neues Einmal-Passwort aus oder entsperrt dein Konto.",
            "- Datenschutz & Backups: Deine Daten bleiben privat (keine Werbung, kein Tracking, keine Weitergabe). Tägliche Backups laufen automatisch; zusätzlich kannst du jederzeit unter Einstellungen → Budget & Datenschutz einen eigenen Export herunterladen.",
            "- Fragen oder Fehler entdeckt? Falls ein Kassenbon, eine Einheit oder ein Angebotspreis komisch aussieht, antworte einfach direkt auf diese Nachricht.",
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
        f'background:#241B28;border-radius:8px;color:#F5EFF3;font-size:14px;line-height:1.5;">'
        f"{esc_note}</div>"
        if esc_note
        else ""
    )

    html_body = f"""<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(subject, quote=True)}</title>
</head>
<body style="margin:0;padding:16px;background:#120F14;color:#F5EFF3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;-webkit-text-size-adjust:100%;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;margin:0 auto;background:#1D1620;border:1px solid rgba(245,239,243,0.12);border-radius:16px;overflow:hidden;">
    <tr>
      <td style="padding:24px 24px 22px;background:#6D214F;border-bottom:1px solid rgba(245,239,243,0.12);">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.12em;color:#F5EFF3;opacity:0.85;">Persönliche Einladung</div>
        <h1 style="margin:6px 0 0;font-size:25px;font-weight:600;color:#F5EFF3;line-height:1.25;">Willkommen bei SparKüche</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:22px 24px 26px;font-size:14px;line-height:1.6;color:#E7DCE3;">
        <p style="margin:0 0 12px;color:#F5EFF3;font-size:15px;">{esc_greeting}</p>
        <p style="margin:0 0 16px;">du wurdest von <strong>{esc_inviter}</strong> zu <strong>SparKüche</strong> eingeladen. Der Zugang ist ausschließlich per persönlicher E-Mail-Einladung möglich.</p>
        {note_block}

        <div style="margin:0 0 20px;padding:16px 18px;background:#18121B;border:1px solid rgba(201,75,130,0.45);border-radius:12px;">
          <div style="font-size:11px;font-weight:600;letter-spacing:0.06em;color:#E488B2;margin-bottom:8px;">DEINE ZUGANGSDATEN FÜR DIE ERSTANMELDUNG</div>
          <div style="margin:4px 0;word-break:break-all;"><strong>E-Mail:</strong> {esc_email or '(deine eingeladene E-Mail-Adresse)'}</div>
          <div style="margin:4px 0;"><strong>Einmal-Startpasswort:</strong> <code style="display:inline-block;padding:2px 7px;border-radius:6px;background:#241B28;color:#F5EFF3;font-size:14px;letter-spacing:0.04em;">{esc_pw}</code></div>
          <div style="margin:4px 0;"><strong>Rolle:</strong> {esc_role}</div>
          <div style="margin:4px 0;"><strong>Gültig bis:</strong> {esc_expiry}</div>
          <p style="margin:10px 0 14px;font-size:12px;color:#E4B45C;">Wichtig: Bei der ersten Anmeldung wählst du deinen eigenen Benutzernamen (<strong>dauerhaft festgelegt</strong>, später nicht änderbar) und dein persönliches Passwort (mind. 10 Zeichen). Diese Angaben bleiben privat – auch die Verwaltung sieht sie nicht.</p>
          <a href="{esc_login}" style="display:inline-block;padding:11px 18px;border-radius:8px;background:#C94B82;color:#F5EFF3;text-decoration:none;font-weight:600;font-size:14px;">Jetzt anmelden &amp; starten</a>
          <div style="margin-top:10px;font-size:11px;color:#A896A3;word-break:break-all;">Direktlink (falls der Button nicht klappt): <a href="{esc_login}" style="color:#E488B2;">{esc_login}</a></div>
        </div>

        <h2 style="margin:20px 0 8px;font-size:15px;color:#F5EFF3;">Erster Start in 3 Schritten</h2>
        <ol style="margin:0 0 18px;padding-left:20px;color:#CFC1CB;">
          <li style="margin-bottom:4px;">Anmelde-Link direkt im Browser (Safari / Chrome / Firefox) öffnen und mit E-Mail &amp; Einmal-Startpasswort einloggen.</li>
          <li style="margin-bottom:4px;">Eigenen Benutzernamen (dauerhaft) &amp; privates Passwort (mind. 10 Zeichen, Groß-/Kleinbuchstaben &amp; Zahl empfohlen) festlegen. Danach funktioniert der Login per Benutzername <em>oder</em> E-Mail.</li>
          <li>1-Minuten-Einrichtung (PLZ, Märkte, Budget, Design) abschließen und optional <strong>2FA</strong> unter <em>Einstellungen → Profil &amp; Konto</em> (<em>Sicherheit &amp; Anmeldung</em>) aktivieren. Wiederherstellungscodes gut aufheben!</li>
        </ol>

        <div style="margin:0 0 20px;padding:14px 16px;background:#161119;border:1px solid rgba(184,196,240,0.28);border-radius:12px;">
          <div style="font-size:13px;font-weight:600;color:#B8C4F0;margin-bottom:6px;">Haushalt einrichten (Paare, WGs &amp; Freunde)</div>
          <p style="margin:0 0 8px;font-size:13px;color:#CFC1CB;"><strong style="color:#F5EFF3;">Gemeinsamer Haushalt (Partner / WG):</strong> Nutzt ein gemeinsames Einladungskonto. Weitere Handys oder PCs koppelt ihr per QR-Code über <em>Verknüpfte Geräte</em> (Geräte &amp; Sync im Einstellungsmenü). Ein starkes Passwort und 2FA werden empfohlen; pro Artikel &amp; Ausgabe könnt ihr zwischen <em>Haushalt</em> und <em>Privat</em> umschalten.</p>
          <p style="margin:0;font-size:13px;color:#CFC1CB;"><strong style="color:#F5EFF3;">Eigener Haushalt (getrennte Freunde):</strong> Jede Person bzw. jeder Haushalt erhält eine eigene Einladung per E-Mail – alle Vorräte, Pläne und Budgets bleiben strikt voneinander getrennt.</p>
        </div>

        <h2 style="margin:20px 0 10px;font-size:15px;color:#F5EFF3;">Kurzanleitung: Deine 5 Bereiche</h2>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 18px;">
          <tr><td style="padding:7px 10px;background:#18121B;border:1px solid rgba(245,239,243,0.08);border-radius:8px;font-size:13px;color:#CFC1CB;"><strong style="color:#6EC494;">Heute:</strong> Tages-Start – Gerichte direkt kochen, fehlende Zutaten per <em>+ Liste</em> ergänzen &amp; dringende Vorräte retten.</td></tr>
          <tr><td style="height:6px;"></td></tr>
          <tr><td style="padding:7px 10px;background:#18121B;border:1px solid rgba(245,239,243,0.08);border-radius:8px;font-size:13px;color:#CFC1CB;"><strong style="color:#E488B2;">Vorrat &amp; Scannen:</strong> Haltbarkeit &amp; geöffnete Packungen, plus Rückgängig/Wiederholen. Live-Kamera für lange Kassenbons (mehrere Teilfotos) &amp; Barcodes gibt es ausschließlich am Smartphone (PC: Datei-Upload &amp; manuelle Eingabe).</td></tr>
          <tr><td style="height:6px;"></td></tr>
          <tr><td style="padding:7px 10px;background:#18121B;border:1px solid rgba(245,239,243,0.08);border-radius:8px;font-size:13px;color:#CFC1CB;"><strong style="color:#E4B45C;">Plan &amp; Einkauf:</strong> Abwechslungsreiche Wochenpläne, gruppierte Angebote inkl. App-Preis-Tags (z.&nbsp;B. Lidl Plus, Kaufland Card) &amp; <em>Ohne App</em>-Filter sowie nach Abteilungen sortierte Einkaufsliste.</td></tr>
          <tr><td style="height:6px;"></td></tr>
          <tr><td style="padding:7px 10px;background:#18121B;border:1px solid rgba(245,239,243,0.08);border-radius:8px;font-size:13px;color:#CFC1CB;"><strong style="color:#B8C4F0;">Kochen:</strong> Geführter Kochmodus mit Multi-Timer, Handy-PiP-Ansicht, Wake-Lock und Einheiten-Umschalter (Metrisch/Imperial).</td></tr>
          <tr><td style="height:6px;"></td></tr>
          <tr><td style="padding:7px 10px;background:#18121B;border:1px solid rgba(245,239,243,0.08);border-radius:8px;font-size:13px;color:#CFC1CB;"><strong style="color:#F5EFF3;">Budget &amp; Kalender:</strong> Ausgaben &amp; Ersparnis im Blick. Termine direkt in deiner nativen Kalender-App (Apple Kalender, Outlook, Thunderbird oder Android/ICSx⁵ per <em>webcal://</em> / <em>.ics</em> inkl. Erinnerungen – Google Kalender ist optional), ohne störende Push-Nachrichten.</td></tr>
        </table>

        <h2 style="margin:20px 0 8px;font-size:15px;color:#F5EFF3;">Auf Handy (App) &amp; Desktop nutzen</h2>
        <p style="margin:0 0 8px;font-size:12px;color:#E4B45C;">Tipp: Öffne den Link dafür direkt in Safari bzw. Chrome – nicht im Vorschau-Browser deiner Mail-App.</p>
        <p style="margin:0 0 6px;font-size:13px;"><strong>iPhone / iPad (Safari):</strong> Link öffnen → Teilen-Symbol → „Zum Home-Bildschirm“ → „Hinzufügen“.</p>
        <p style="margin:0 0 6px;font-size:13px;"><strong>Android (Chrome):</strong> Link öffnen → Drei-Punkte-Menü → „App installieren“.</p>
        <p style="margin:0 0 18px;font-size:13px;"><strong>Desktop (PC / Mac):</strong> <a href="{esc_origin}" style="color:#E488B2;word-break:break-all;">{esc_origin}</a> im Browser öffnen und anmelden.</p>

        <div style="margin:0 0 16px;padding:13px 15px;background:#161119;border:1px solid rgba(245,239,243,0.12);border-radius:12px;font-size:13px;color:#CFC1CB;">
          <div style="font-weight:600;color:#F5EFF3;margin-bottom:6px;">Gut zu wissen für den Alltag</div>
          <p style="margin:0 0 6px;"><strong style="color:#F5EFF3;">Passwort vergessen / 2FA verloren:</strong> Auf diesem privaten Server gibt es keinen automatischen Self-Service-Reset. Antworte einfach kurz auf diese Mail – dann bekommst du ein neues Einmal-Passwort oder wirst entsperrt.</p>
          <p style="margin:0 0 6px;"><strong style="color:#F5EFF3;">Datenschutz &amp; Backups:</strong> Keine Werbung, kein Tracking, keine Weitergabe. Tägliche Backups laufen automatisch; einen eigenen Export findest du unter <em>Einstellungen → Budget &amp; Datenschutz</em>.</p>
          <p style="margin:0;"><strong style="color:#F5EFF3;">Feedback &amp; Fehler:</strong> Wenn ein Kassenbon, eine Einheit oder ein Angebotspreis komisch aussieht, antworte einfach direkt auf diese Nachricht.</p>
        </div>

        <p style="margin:16px 0 0;font-size:12px;color:#A896A3;">Viele Grüße · Dein SparKüche-Team ({esc_inviter})</p>
      </td>
    </tr>
  </table>
</body>
</html>"""

    mailto_body_lines = [
        greeting,
        "",
        f"du wurdest von {clean_inviter} zu SparKüche eingeladen!",
    ]
    if clean_note:
        mailto_body_lines.extend(["", f'Nachricht: „{clean_note}“'])
    mailto_body_lines.extend(
        [
            "",
            f"Anmelde-Link: {login_url}",
            f"E-Mail: {clean_email or '(deine eingeladene E-Mail-Adresse)'}",
            f"Einmal-Startpasswort: {clean_pw}",
            f"Gültig bis: {expiry_label}",
            "",
            "Erster Start: Im Browser öffnen, festen Benutzernamen & eigenes Passwort (mind. 10 Zeichen) wählen, 1-Min.-Einrichtung abschließen, optional 2FA (Profil & Konto) aktivieren.",
            "Haushalt: Paar/WG = 1 gemeinsames Konto (weitere Geräte per QR unter Verknüpfte Geräte). Getrennte Freunde = je 1 eigene Einladung.",
            "Handy-App: Direkt in Safari („Zum Home-Bildschirm“) / Chrome („App installieren“) öffnen. Kamera-Scan nur am Handy.",
            "Hilfe: Bei Passwortverlust oder Fragen einfach auf diese Mail antworten.",
            "",
            f"Viele Grüße ({clean_inviter})",
        ]
    )
    mailto_body = "\n".join(mailto_body_lines)

    mailto_url = (
        f"mailto:{quote(clean_email, safe='@.')}"
        f"?subject={quote(subject, safe='')}"
        f"&body={quote(mailto_body, safe='')}"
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
    sender_name, sender_addr = parseaddr(sender)
    from_header = formataddr((_clean_header(sender_name, 80), sender_addr)) if sender_addr else sender
    reply_to_raw = _clean_header(os.getenv("SMTP_REPLY_TO") or sender_addr or sender, 160)
    msg_domain = sender_addr.split("@", 1)[1].strip() if "@" in sender_addr else None

    msg = EmailMessage()
    msg["From"] = from_header
    msg["To"] = clean_to
    if reply_to_raw:
        msg["Reply-To"] = reply_to_raw
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain=msg_domain)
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
