import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildInviteEmailTemplate,
  buildInviteLoginUrl,
  escapeEmailHtml,
  sanitizeHeaderLine,
} from './inviteEmailTemplate';
import {
  authenticateBearer,
  changeUserPassword,
  claimInitialAdmin,
  createOrReplaceEmailInvite,
  generateTemporaryPassword,
  getInviteAdminSettings,
  getInviteAuditLog,
  isAdminSetupAvailable,
  listEmailInvites,
  listManagedUsers,
  loginWithEmailPassword,
  resendEmailInvite,
  resetEmailInvitesStoreForTests,
  resetManagedUserPassword,
  revokeEmailInvite,
  revokeManagedUserSessions,
  revokeSessionToken,
  updateInviteAdminSettings,
  updateManagedUser,
} from '../server/emailInvites';

test('escapeEmailHtml escapes HTML special characters', () => {
  assert.equal(
    escapeEmailHtml(`<script>alert("xss")</script> & 'test'`),
    '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;test&#39;'
  );
});

test('sanitizeHeaderLine strips CR/LF and NUL characters', () => {
  assert.equal(sanitizeHeaderLine("Hallo\r\nBcc: evil@example.com\0"), 'Hallo Bcc: evil@example.com');
});

test('buildInviteLoginUrl rejects javascript: URLs and appends invite_email safely', () => {
  const safeFromEvil = buildInviteLoginUrl('javascript:alert(1)', 'Anna@Example.DE');
  assert.ok(safeFromEvil.startsWith('https://localhost:3000/'));
  assert.ok(safeFromEvil.includes('invite_email=anna%40example.de'));

  const safeFromHttps = buildInviteLoginUrl('https://sparkueche.example.org', 'max@example.de');
  assert.equal(safeFromHttps, 'https://sparkueche.example.org/?invite_email=max%40example.de');
});

test('buildInviteEmailTemplate includes German intro, credentials, mobile PWA & desktop instructions and escapes XSS', () => {
  const built = buildInviteEmailTemplate({
    recipientEmail: 'gast@example.de',
    recipientName: '<img src=x onerror=alert(1)>Lisa',
    inviterName: 'Admin\r\nBcc: bad@example.com',
    temporaryPassword: 'SK-Ab2c-De3f-$g4H',
    appUrl: 'https://sparkueche.example.org',
    expiresAtIso: '2026-12-28T10:30:00.000Z',
    role: 'member',
    personalNote: '<script>evil()</script>\nWillkommen!',
  });

  // Subject sanitized
  assert.ok(!built.subject.includes('\r') && !built.subject.includes('\n'));

  // Required German sections in both HTML and text
  for (const body of [built.html, built.text]) {
    assert.match(body, /Was ist SparKüche\?|WAS IST SPARKÜCHE\?/);
    assert.match(body, /gast@example\.de/);
    assert.match(body, /SK-Ab2c-De3f-\$g4H/);
    assert.match(body, /Startpasswort/);
    assert.match(body, /iPhone \/ iPad \(Safari\)/);
    assert.match(body, /Android \(Chrome\)/);
    assert.match(body, /Zum Home-Bildschirm/);
    assert.match(body, /App installieren/);
    assert.match(body, /Desktop \(PC \/ Mac\)/i);
    assert.match(body, /https:\/\/sparkueche\.example\.org/);
  }

  // Forced change wording
  assert.match(built.text, /ändere dein Startpasswort direkt bei der ersten Anmeldung/i);
  assert.match(built.html, /muss direkt danach durch dein eigenes Passwort/i);

  // XSS payloads must be escaped in HTML
  assert.ok(!built.html.includes('<script>evil()</script>'));
  assert.ok(!built.html.includes('<img src=x onerror=alert(1)>'));
  assert.ok(built.html.includes('&lt;script&gt;evil()&lt;/script&gt;'));
  assert.ok(built.html.includes('&lt;img src=x onerror=alert(1)&gt;Lisa'));

  // mailto URL encodes recipient and spaces as %20
  assert.ok(built.mailtoUrl.startsWith('mailto:gast%40example.de?'));
  assert.ok(!built.mailtoUrl.includes(' '));
});

test('generateTemporaryPassword produces grouped high-entropy temporary passwords', () => {
  const pw1 = generateTemporaryPassword();
  const pw2 = generateTemporaryPassword();
  assert.match(pw1, /^SK-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[!@#$%*?\-][a-z][2-9][A-Z]$/);
  assert.notEqual(pw1, pw2);
});

test('email invite lifecycle enforces admin lock, hashed storage, forced password change, resend rotation, and revoke', async () => {
  resetEmailInvitesStoreForTests();
  const prevSmtpHost = process.env.SMTP_HOST;
  const prevEnvPass = process.env.INVITE_ADMIN_PASSCODE;
  delete process.env.SMTP_HOST;
  delete process.env.INVITE_ADMIN_PASSCODE;

  try {
    assert.equal(isAdminSetupAvailable(), true);

    // 1. Initial admin claim works once and then locks
    const adminRes = claimInitialAdmin({
      email: 'admin@example.de',
      password: 'StrongAdminPassword!1',
      displayName: 'Chef Admin',
    });
    assert.equal(adminRes.ok, true);
    if (!adminRes.ok) return;
    assert.equal(isAdminSetupAvailable(), false);

    const secondAdmin = claimInitialAdmin({
      email: 'other@example.de',
      password: 'AnotherStrongPassword!2',
    });
    assert.equal(secondAdmin.ok, false);
    if (!secondAdmin.ok) {
      assert.equal(secondAdmin.status, 403);
    }

    // 2. Create email-only invite (preview mode without SMTP)
    const inviteRes = await createOrReplaceEmailInvite({
      email: 'Gast@Example.DE',
      displayName: 'Gast',
      role: 'member',
      expiresHours: 72,
      personalNote: 'Schön, dass du dabei bist!',
      invitedBy: 'Chef Admin',
      appUrl: 'https://sparkueche.example.org',
    });
    assert.equal(inviteRes.ok, true);
    if (!inviteRes.ok) return;

    assert.equal(inviteRes.invitation.email, 'gast@example.de');
    assert.equal(inviteRes.invitation.status, 'pending');
    assert.equal(inviteRes.invitation.mustChangePassword, true);
    assert.equal(inviteRes.invitation.deliveryMode, 'preview');
    assert.equal(inviteRes.invitation.emailSent, false);

    // Listed invite must never leak plaintext temp password or hash/salt
    const listed = listEmailInvites();
    assert.equal(listed.length, 1);
    const serialized = JSON.stringify(listed[0]);
    assert.ok(!serialized.includes(inviteRes.temporaryPassword));
    assert.ok(!('passwordHash' in listed[0]));
    assert.ok(!('passwordSalt' in listed[0]));

    // 3. Wrong password rejected
    const badLogin = loginWithEmailPassword({
      email: 'gast@example.de',
      password: 'wrong-password',
    });
    assert.equal(badLogin.ok, false);

    // 4. First login with temp password succeeds and flags mustChangePassword
    const tempLogin = loginWithEmailPassword({
      email: 'gast@example.de',
      password: inviteRes.temporaryPassword,
    });
    assert.equal(tempLogin.ok, true);
    if (!tempLogin.ok) return;
    assert.equal(tempLogin.user.mustChangePassword, true);

    const oldAuthHeader = `Bearer ${tempLogin.token}`;
    assert.ok(authenticateBearer(oldAuthHeader));

    // 5. Reject reusing temporary password or short password
    const samePw = changeUserPassword({
      user: tempLogin.user,
      currentPassword: inviteRes.temporaryPassword,
      newPassword: inviteRes.temporaryPassword,
    });
    assert.equal(samePw.ok, false);

    const shortPw = changeUserPassword({
      user: tempLogin.user,
      currentPassword: inviteRes.temporaryPassword,
      newPassword: 'short',
    });
    assert.equal(shortPw.ok, false);

    // 6. Valid password change clears mustChangePassword, revokes old token, issues new token
    const changed = changeUserPassword({
      user: tempLogin.user,
      currentPassword: inviteRes.temporaryPassword,
      newPassword: 'MyNewPersonalPassword!42',
    });
    assert.equal(changed.ok, true);
    if (!changed.ok) return;
    assert.equal(changed.user.mustChangePassword, false);
    assert.ok(changed.user.acceptedAt);
    assert.equal(authenticateBearer(oldAuthHeader), null);
    assert.ok(authenticateBearer(`Bearer ${changed.token}`));

    // Temp password no longer works
    const oldTempRetry = loginWithEmailPassword({
      email: 'gast@example.de',
      password: inviteRes.temporaryPassword,
    });
    assert.equal(oldTempRetry.ok, false);

    // New password works
    const newLogin = loginWithEmailPassword({
      email: 'gast@example.de',
      password: 'MyNewPersonalPassword!42',
    });
    assert.equal(newLogin.ok, true);
    if (!newLogin.ok) return;
    assert.equal(newLogin.user.mustChangePassword, false);

    // 7. Create a second pending invite, resend rotates temp password
    const secondInvite = await createOrReplaceEmailInvite({
      email: 'zweiter@example.de',
      invitedBy: 'Chef Admin',
      appUrl: 'https://sparkueche.example.org',
    });
    assert.equal(secondInvite.ok, true);
    if (!secondInvite.ok) return;

    const resent = await resendEmailInvite({
      id: secondInvite.invitation.id,
      invitedBy: 'Chef Admin',
      appUrl: 'https://sparkueche.example.org',
    });
    assert.equal(resent.ok, true);
    if (!resent.ok) return;
    assert.notEqual(resent.temporaryPassword, secondInvite.temporaryPassword);
    assert.equal(
      loginWithEmailPassword({ email: 'zweiter@example.de', password: secondInvite.temporaryPassword }).ok,
      false
    );
    assert.equal(
      loginWithEmailPassword({ email: 'zweiter@example.de', password: resent.temporaryPassword }).ok,
      true
    );

    // 8. Revoking invalidates login and active sessions
    const activeToken = `Bearer ${newLogin.token}`;
    const revoked = revokeEmailInvite(inviteRes.invitation.id);
    assert.equal(revoked.ok, true);
    if (!revoked.ok) return;
    assert.equal(revoked.invitation.status, 'revoked');
    assert.equal(authenticateBearer(activeToken), null);
    assert.equal(
      loginWithEmailPassword({ email: 'gast@example.de', password: 'MyNewPersonalPassword!42' }).ok,
      false
    );

    // 9. Logout revokes token
    revokeSessionToken(adminRes.token);
    assert.equal(authenticateBearer(`Bearer ${adminRes.token}`), null);
  } finally {
    if (prevSmtpHost !== undefined) process.env.SMTP_HOST = prevSmtpHost;
    else delete process.env.SMTP_HOST;
    if (prevEnvPass !== undefined) process.env.INVITE_ADMIN_PASSCODE = prevEnvPass;
    else delete process.env.INVITE_ADMIN_PASSCODE;
    resetEmailInvitesStoreForTests();
  }
});

test('admin user management supports policy defaults, pause/limit, role change guards, password reset, session revoke, and secret-free audit log', async () => {
  resetEmailInvitesStoreForTests();
  const prevSmtpHost = process.env.SMTP_HOST;
  const prevEnvPass = process.env.INVITE_ADMIN_PASSCODE;
  delete process.env.SMTP_HOST;
  delete process.env.INVITE_ADMIN_PASSCODE;

  try {
    const adminSetup = claimInitialAdmin({
      email: 'chef@example.de',
      password: 'ChefStrongPassword!1',
      displayName: 'Chef',
    });
    assert.equal(adminSetup.ok, true);
    if (!adminSetup.ok) return;

    // Settings defaults and pause/cap enforcement
    assert.equal(getInviteAdminSettings().invitesEnabled, true);
    updateInviteAdminSettings(
      {
        defaultRole: 'member',
        defaultExpiryHours: 48,
        maxPendingInvites: 1,
        defaultPersonalNote: 'Herzlich willkommen!',
        invitesEnabled: false,
      },
      adminSetup.user.email
    );
    const pausedRes = await createOrReplaceEmailInvite({
      email: 'blocked@example.de',
      invitedBy: 'Chef',
      actorEmail: adminSetup.user.email,
      appUrl: 'https://sparkueche.example.org',
    });
    assert.equal(pausedRes.ok, false);
    if (!pausedRes.ok) assert.equal(pausedRes.status, 403);

    updateInviteAdminSettings({ invitesEnabled: true }, adminSetup.user.email);

    const firstInvite = await createOrReplaceEmailInvite({
      email: 'anna@example.de',
      invitedBy: 'Chef',
      actorEmail: adminSetup.user.email,
      appUrl: 'https://sparkueche.example.org',
    });
    assert.equal(firstInvite.ok, true);
    if (!firstInvite.ok) return;
    assert.equal(firstInvite.invitation.personalNote, 'Herzlich willkommen!');

    // Pending invite cap of 1 blocks a second pending invite
    const cappedRes = await createOrReplaceEmailInvite({
      email: 'ben@example.de',
      invitedBy: 'Chef',
      actorEmail: adminSetup.user.email,
      appUrl: 'https://sparkueche.example.org',
    });
    assert.equal(cappedRes.ok, false);
    if (!cappedRes.ok) assert.equal(cappedRes.status, 409);

    // Activate Anna
    const annaTempLogin = loginWithEmailPassword({
      email: 'anna@example.de',
      password: firstInvite.temporaryPassword,
    });
    assert.equal(annaTempLogin.ok, true);
    if (!annaTempLogin.ok) return;

    const annaChanged = changeUserPassword({
      user: annaTempLogin.user,
      currentPassword: firstInvite.temporaryPassword,
      newPassword: 'AnnasPrivatePassword!9',
    });
    assert.equal(annaChanged.ok, true);
    if (!annaChanged.ok) return;

    // Directory includes both primary admin and Anna with active session counts
    const directory = listManagedUsers();
    assert.equal(directory.length, 2);
    const primaryRow = directory.find((u) => u.email === 'chef@example.de');
    const annaRow = directory.find((u) => u.email === 'anna@example.de');
    assert.equal(primaryRow?.isPrimaryAdmin, true);
    assert.equal(annaRow?.activeSessionCount, 1);

    // Self-demote and primary-admin deactivation are blocked
    const selfDemote = updateManagedUser({
      id: adminSetup.user.id,
      actorUser: adminSetup.user,
      role: 'member',
    });
    assert.equal(selfDemote.ok, false);
    const selfDeactivate = updateManagedUser({
      id: adminSetup.user.id,
      actorUser: adminSetup.user,
      revoked: true,
    });
    assert.equal(selfDeactivate.ok, false);

    // Promote Anna to admin (invalidates old session)
    const promoted = updateManagedUser({
      id: annaChanged.user.id,
      actorUser: adminSetup.user,
      role: 'admin',
      displayName: 'Anna Admin',
    });
    assert.equal(promoted.ok, true);
    if (!promoted.ok) return;
    assert.equal(promoted.user.role, 'admin');
    assert.equal(promoted.user.displayName, 'Anna Admin');
    assert.equal(authenticateBearer(`Bearer ${annaChanged.token}`), null);

    // Fresh session can be revoked without deactivating Anna
    const annaLogin2 = loginWithEmailPassword({
      email: 'anna@example.de',
      password: 'AnnasPrivatePassword!9',
    });
    assert.equal(annaLogin2.ok, true);
    if (!annaLogin2.ok) return;
    const kicked = revokeManagedUserSessions({
      id: annaChanged.user.id,
      actorUser: adminSetup.user,
    });
    assert.equal(kicked.ok, true);
    if (!kicked.ok) return;
    assert.equal(kicked.revokedCount, 1);
    assert.equal(authenticateBearer(`Bearer ${annaLogin2.token}`), null);

    // Deactivate & reactivate
    const deactivated = updateManagedUser({
      id: annaChanged.user.id,
      actorUser: adminSetup.user,
      revoked: true,
    });
    assert.equal(deactivated.ok, true);
    assert.equal(
      loginWithEmailPassword({ email: 'anna@example.de', password: 'AnnasPrivatePassword!9' }).ok,
      false
    );
    const reactivated = updateManagedUser({
      id: annaChanged.user.id,
      actorUser: adminSetup.user,
      revoked: false,
    });
    assert.equal(reactivated.ok, true);

    // Admin password reset forces mustChangePassword and rotates temp pw
    const resetRes = await resetManagedUserPassword({
      id: annaChanged.user.id,
      actorUser: adminSetup.user,
      appUrl: 'https://sparkueche.example.org',
    });
    assert.equal(resetRes.ok, true);
    if (!resetRes.ok) return;
    assert.equal(resetRes.invitation.mustChangePassword, true);
    assert.equal(
      loginWithEmailPassword({ email: 'anna@example.de', password: 'AnnasPrivatePassword!9' }).ok,
      false
    );
    const resetLogin = loginWithEmailPassword({
      email: 'anna@example.de',
      password: resetRes.temporaryPassword,
    });
    assert.equal(resetLogin.ok, true);
    if (!resetLogin.ok) return;
    assert.equal(resetLogin.user.mustChangePassword, true);

    // Audit log records events and never leaks any passwords
    const logs = getInviteAuditLog(50);
    const actions = new Set(logs.map((l) => l.action));
    assert.ok(actions.has('admin_setup'));
    assert.ok(actions.has('settings_updated'));
    assert.ok(actions.has('invite_created'));
    assert.ok(actions.has('password_changed'));
    assert.ok(actions.has('user_role_changed'));
    assert.ok(actions.has('sessions_revoked'));
    assert.ok(actions.has('invite_revoked'));
    assert.ok(actions.has('user_reactivated'));
    assert.ok(actions.has('password_reset'));
    const serializedLogs = JSON.stringify(logs);
    assert.ok(!serializedLogs.includes(firstInvite.temporaryPassword));
    assert.ok(!serializedLogs.includes(resetRes.temporaryPassword));
    assert.ok(!serializedLogs.includes('AnnasPrivatePassword!9'));
    assert.ok(!serializedLogs.includes('ChefStrongPassword!1'));
  } finally {
    if (prevSmtpHost !== undefined) process.env.SMTP_HOST = prevSmtpHost;
    else delete process.env.SMTP_HOST;
    if (prevEnvPass !== undefined) process.env.INVITE_ADMIN_PASSCODE = prevEnvPass;
    else delete process.env.INVITE_ADMIN_PASSCODE;
    resetEmailInvitesStoreForTests();
  }
});
