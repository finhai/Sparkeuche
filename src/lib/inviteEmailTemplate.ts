import { extractSafeHttpUrl } from './tasteLearning';

export interface InviteEmailTemplateInput {
  recipientEmail: string;
  recipientName?: string;
  inviterName?: string;
  temporaryPassword: string;
  appUrl: string;
  expiresAtIso: string;
  role?: 'member' | 'admin';
  personalNote?: string;
}

export interface BuiltInviteEmail {
  subject: string;
  html: string;
  text: string;
  mailtoUrl: string;
  loginUrl: string;
}

export function escapeEmailHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHeaderLine(value: string, maxLen = 140): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim().slice(0, maxLen);
}

export function formatGermanExpiry(expiresAtIso: string): string {
  const dt = new Date(expiresAtIso);
  if (Number.isNaN(dt.getTime())) return 'in 7 Tagen';
  try {
    return new Intl.DateTimeFormat('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt) + ' Uhr';
  } catch {
    return expiresAtIso.slice(0, 16).replace('T', ' ') + ' Uhr';
  }
}

export function buildInviteLoginUrl(appUrl: string, recipientEmail: string): string {
  const safeBase = extractSafeHttpUrl(appUrl) ?? 'https://localhost:3000';
  try {
    const parsed = new URL(safeBase);
    parsed.searchParams.set('invite_email', recipientEmail.trim().toLowerCase());
    return parsed.toString();
  } catch {
    return safeBase;
  }
}

/**
 * Generates a localized German HTML + plain-text invitation email containing:
 * - Short friendly introduction to SparKüche
 * - Login email, one-time temporary password, and mandatory first-login password change notice
 * - Step-by-step phone install instructions (iPhone Safari & Android Chrome PWA)
 * - Desktop access instructions
 */
export function buildInviteEmailTemplate(input: InviteEmailTemplateInput): BuiltInviteEmail {
  const cleanEmail = sanitizeHeaderLine(input.recipientEmail.toLowerCase(), 160);
  const cleanName = sanitizeHeaderLine(input.recipientName || '', 80);
  const cleanInviter = sanitizeHeaderLine(input.inviterName || 'dem SparKüche-Admin', 80);
  const cleanNote = (input.personalNote || '').replace(/\0/g, '').trim().slice(0, 400);
  const roleLabel = input.role === 'admin' ? 'Administrator' : 'Mitglied';
  const expiryLabel = formatGermanExpiry(input.expiresAtIso);
  const safeAppOrigin = extractSafeHttpUrl(input.appUrl) ?? 'https://localhost:3000';
  const loginUrl = buildInviteLoginUrl(safeAppOrigin, cleanEmail);
  const tempPassword = input.temporaryPassword.replace(/[\r\n\0]+/g, '');

  const greetingName = cleanName ? ` ${cleanName}` : '';
  const subject = sanitizeHeaderLine('Deine Einladung zu SparKüche – Zugangsdaten & Kurzanleitung');

  const safeGreeting = escapeEmailHtml(`Hallo${greetingName},`);
  const safeInviterHtml = escapeEmailHtml(cleanInviter);
  const safeEmailHtml = escapeEmailHtml(cleanEmail);
  const safeTempPwHtml = escapeEmailHtml(tempPassword);
  const safeLoginUrlHtml = escapeEmailHtml(loginUrl);
  const safeAppOriginHtml = escapeEmailHtml(safeAppOrigin);
  const safeExpiryHtml = escapeEmailHtml(expiryLabel);
  const safeRoleHtml = escapeEmailHtml(roleLabel);
  const safeNoteHtml = cleanNote ? escapeEmailHtml(cleanNote).replace(/\n/g, '<br />') : '';

  const textLines = [
    `Hallo${greetingName},`,
    '',
    `du wurdest von ${cleanInviter} zu SparKüche eingeladen!`,
    'Der Zugang ist ausschließlich per persönlicher E-Mail-Einladung möglich.',
    '',
    ...(cleanNote ? [`Nachricht: „${cleanNote}“`, ''] : []),
    'WAS IST SPARKÜCHE?',
    'SparKüche ist dein persönlicher Küchen-, Vorrats- und Einkaufsplaner:',
    '- Vorräte & Haltbarkeit im Blick behalten, damit weniger im Müll landet.',
    '- Kassenbons (auch lange in mehreren Teilfotos) & Barcodes einfach scannen.',
    '- Abwechslungsreiche Wochenpläne passend zu Vorrat, Budget & Angeboten.',
    '- Einkaufsliste unterwegs am Handy abhaken und zu Hause in Ruhe planen.',
    '',
    'DEINE ZUGANGSDATEN (ERSTANMELDUNG)',
    `Anmelde-Link: ${loginUrl}`,
    `E-Mail:       ${cleanEmail}`,
    `Startpasswort (einmalig): ${tempPassword}`,
    `Rolle:        ${roleLabel}`,
    `Gültig bis:   ${expiryLabel}`,
    '',
    'WICHTIG: Bitte ändere dein Startpasswort direkt bei der ersten Anmeldung.',
    'Danach führt dich eine kurze Ersteinrichtung in etwa einer Minute durch die App.',
    '',
    'AUF DEM HANDY INSTALLIEREN (ALS APP)',
    'iPhone / iPad (Safari):',
    '1. Öffne den Anmelde-Link in Safari.',
    '2. Tippe unten auf das Teilen-Symbol (Quadrat mit Pfeil nach oben).',
    '3. Wähle „Zum Home-Bildschirm“ und tippe oben rechts auf „Hinzufügen“.',
    '',
    'Android (Chrome):',
    '1. Öffne den Anmelde-Link in Chrome.',
    '2. Tippe oben rechts auf das Menü-Symbol (drei Punkte ⋮).',
    '3. Wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“.',
    '',
    'AUF DEM DESKTOP (PC / MAC) ÖFFNEN',
    `1. Öffne ${safeAppOrigin} in Chrome, Edge, Firefox oder Safari.`,
    '2. Melde dich mit deiner E-Mail-Adresse und dem Startpasswort an.',
    '3. Tipp: Setze dir ein Lesezeichen oder klicke in der Adressleiste auf das Installieren-Symbol, um SparKüche als eigene Desktop-App zu nutzen.',
    '',
    'Bei Fragen antworte einfach auf diese E-Mail.',
    'Viel Freude in der Küche!',
    'Dein SparKüche-Team',
  ];
  const text = textLines.join('\n');

  const html = `<!doctype html>
<html lang="de">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeEmailHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#120F14;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F5EFF3;line-height:1.55;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#120F14;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;width:100%;background-color:#1D1620;border:1px solid #3D2B3F;border-radius:16px;overflow:hidden;">
          <!-- Header -->
          <tr>
            <td style="background-color:#6D214F;padding:24px 28px;border-bottom:1px solid #8A3065;">
              <p style="margin:0 0 4px 0;font-size:12px;letter-spacing:0.06em;text-transform:uppercase;color:#F7CFE2;">Persönliche Einladung</p>
              <h1 style="margin:0;font-size:26px;font-weight:700;color:#FAF5F8;font-family:Georgia,'Times New Roman',serif;">SparKüche</h1>
            </td>
          </tr>
          <!-- Intro -->
          <tr>
            <td style="padding:26px 28px 18px 28px;">
              <p style="margin:0 0 12px 0;font-size:16px;font-weight:600;color:#FAF5F8;">${safeGreeting}</p>
              <p style="margin:0 0 14px 0;font-size:14px;color:#CFC1CB;">
                du wurdest von <strong style="color:#FAF5F8;">${safeInviterHtml}</strong> zu <strong style="color:#FAF5F8;">SparKüche</strong> eingeladen.
                Der Zugang ist ausschließlich per persönlicher E-Mail-Einladung möglich.
              </p>
              ${
                safeNoteHtml
                  ? `<div style="margin:0 0 16px 0;padding:12px 14px;background-color:#241B28;border-left:3px solid #DE6B9C;border-radius:6px;font-size:13px;color:#F5EFF3;">${safeNoteHtml}</div>`
                  : ''
              }
              <!-- Short German Intro -->
              <div style="padding:16px 18px;background-color:#18121B;border:1px solid #332436;border-radius:12px;margin:0 0 18px 0;">
                <p style="margin:0 0 8px 0;font-size:13px;font-weight:700;color:#DE6B9C;">Was ist SparKüche?</p>
                <p style="margin:0 0 8px 0;font-size:13px;color:#CFC1CB;">Dein ruhiger Alltagshelfer für Vorrat, Einkauf und abwechslungsreiches Kochen:</p>
                <ul style="margin:0;padding-left:18px;font-size:13px;color:#F5EFF3;">
                  <li style="margin-bottom:4px;"><strong>Vorrat &amp; Haltbarkeit:</strong> Behalte im Blick, was bald verbraucht werden sollte.</li>
                  <li style="margin-bottom:4px;"><strong>Bon- &amp; Barcode-Scan:</strong> Scanne Kassenbons (auch lange in Teilfotos) in Sekunden.</li>
                  <li style="margin-bottom:4px;"><strong>Wochenplan &amp; Angebote:</strong> Plane vielfältige Gerichte passend zu Budget &amp; Prospekten.</li>
                  <li><strong>Überall griffbereit:</strong> Im Supermarkt am Handy abhaken, am Computer entspannt planen.</li>
                </ul>
              </div>
              <!-- Credentials Card -->
              <div style="padding:18px;background-color:#241B28;border:1px solid #C94B82;border-radius:12px;margin:0 0 18px 0;">
                <p style="margin:0 0 10px 0;font-size:13px;font-weight:700;color:#FAF5F8;">Deine Zugangsdaten für die Erstanmeldung</p>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="font-size:13px;">
                  <tr>
                    <td style="padding:5px 0;color:#A896A3;width:128px;">E-Mail:</td>
                    <td style="padding:5px 0;color:#FAF5F8;font-weight:600;">${safeEmailHtml}</td>
                  </tr>
                  <tr>
                    <td style="padding:5px 0;color:#A896A3;">Startpasswort:</td>
                    <td style="padding:5px 0;">
                      <code style="display:inline-block;padding:4px 10px;background-color:#120F14;border:1px solid #4A354D;border-radius:6px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:14px;color:#6EC494;letter-spacing:0.04em;">${safeTempPwHtml}</code>
                    </td>
                  </tr>
                  <tr>
                    <td style="padding:5px 0;color:#A896A3;">Rolle:</td>
                    <td style="padding:5px 0;color:#CFC1CB;">${safeRoleHtml}</td>
                  </tr>
                  <tr>
                    <td style="padding:5px 0;color:#A896A3;">Gültig bis:</td>
                    <td style="padding:5px 0;color:#CFC1CB;">${safeExpiryHtml}</td>
                  </tr>
                </table>
                <p style="margin:12px 0 14px 0;padding:10px 12px;background-color:#322618;border:1px solid #E4B45C;border-radius:8px;font-size:12px;color:#F6DBA1;">
                  <strong>Wichtiger Sicherheitshinweis:</strong> Dieses Startpasswort gilt nur für den ersten Login und muss direkt danach durch dein eigenes Passwort (mind. 10 Zeichen) ersetzt werden.
                </p>
                <p style="margin:0;text-align:center;">
                  <a href="${safeLoginUrlHtml}" style="display:inline-block;padding:12px 24px;background-color:#C94B82;color:#FAF5F8;text-decoration:none;border-radius:8px;font-size:14px;font-weight:700;">Jetzt bei SparKüche anmelden</a>
                </p>
              </div>
              <!-- Mobile Install -->
              <div style="padding:16px 18px;background-color:#18121B;border:1px solid #332436;border-radius:12px;margin:0 0 14px 0;">
                <p style="margin:0 0 8px 0;font-size:13px;font-weight:700;color:#6EC494;">Auf dem Handy installieren (wie eine normale App)</p>
                <p style="margin:0 0 6px 0;font-size:13px;color:#FAF5F8;font-weight:600;">iPhone / iPad (Safari)</p>
                <ol style="margin:0 0 12px 0;padding-left:18px;font-size:12.5px;color:#CFC1CB;">
                  <li>Anmelde-Link in Safari öffnen.</li>
                  <li>Unten auf das Teilen-Symbol (Quadrat mit Pfeil) tippen.</li>
                  <li>„Zum Home-Bildschirm“ wählen und mit „Hinzufügen“ bestätigen.</li>
                </ol>
                <p style="margin:0 0 6px 0;font-size:13px;color:#FAF5F8;font-weight:600;">Android (Chrome)</p>
                <ol style="margin:0;padding-left:18px;font-size:12.5px;color:#CFC1CB;">
                  <li>Anmelde-Link in Chrome öffnen.</li>
                  <li>Oben rechts auf das Menü (⋮) tippen.</li>
                  <li>„App installieren“ bzw. „Zum Startbildschirm hinzufügen“ wählen.</li>
                </ol>
              </div>
              <!-- Desktop Access -->
              <div style="padding:16px 18px;background-color:#18121B;border:1px solid #332436;border-radius:12px;margin:0 0 16px 0;">
                <p style="margin:0 0 8px 0;font-size:13px;font-weight:700;color:#90C2F0;">Auf dem Desktop (PC / Mac) öffnen</p>
                <ol style="margin:0;padding-left:18px;font-size:12.5px;color:#CFC1CB;">
                  <li>Öffne <a href="${safeAppOriginHtml}" style="color:#DE6B9C;text-decoration:underline;">${safeAppOriginHtml}</a> in Chrome, Edge, Firefox oder Safari.</li>
                  <li>Melde dich mit deiner E-Mail-Adresse und deinem Startpasswort an.</li>
                  <li>Optional: Klicke rechts in der Adressleiste auf das Installieren-Symbol oder setze dir ein Lesezeichen für schnellen Zugriff.</li>
                </ol>
              </div>
              <p style="margin:0;font-size:12px;color:#A896A3;text-align:center;">
                Nach deinem ersten Login und Passwortwechsel erwartet dich eine ganz kurze Ersteinrichtung (ca. 1 Minute).<br />
                Falls du diese Einladung nicht erwartet hast, kannst du sie ignorieren.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const mailtoParams = new URLSearchParams({
    subject,
    body: text,
  });
  // URLSearchParams encodes spaces as '+', while mailto clients expect '%20'
  const mailtoUrl = `mailto:${encodeURIComponent(cleanEmail)}?${mailtoParams.toString().replace(/\+/g, '%20')}`;

  return {
    subject,
    html,
    text,
    mailtoUrl,
    loginUrl,
  };
}
