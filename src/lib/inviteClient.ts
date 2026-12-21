import type { BuiltInviteEmail } from './inviteEmailTemplate';

export type InviteRole = 'admin' | 'member';
export type InviteStatus = 'pending' | 'active' | 'expired' | 'revoked';

export interface InviteAuthUser {
  id: string;
  email: string;
  displayName: string;
  role: InviteRole;
  mustChangePassword: boolean;
  createdAt: string;
  acceptedAt: string | null;
  lastLoginAt?: string | null;
}

export interface EmailInviteRecord {
  id: string;
  email: string;
  displayName: string;
  role: InviteRole;
  status: InviteStatus;
  mustChangePassword: boolean;
  invitedBy: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  lastLoginAt?: string | null;
  deliveryMode: 'smtp' | 'preview';
  emailSent: boolean;
  lastSentAt: string | null;
  personalNote: string;
  isPrimaryAdmin?: boolean;
  activeSessionCount?: number;
}

export interface InviteAdminSettings {
  invitesEnabled: boolean;
  defaultRole: InviteRole;
  defaultExpiryHours: number;
  maxPendingInvites: number;
  defaultPersonalNote: string;
  updatedAt: string | null;
  updatedBy: string | null;
}

export interface InviteAuditEntry {
  id: string;
  at: string;
  actorEmail: string;
  action:
    | 'admin_setup'
    | 'invite_created'
    | 'invite_resent'
    | 'invite_revoked'
    | 'user_reactivated'
    | 'user_role_changed'
    | 'user_updated'
    | 'password_changed'
    | 'password_reset'
    | 'sessions_revoked'
    | 'settings_updated';
  targetEmail: string;
  detail: string;
}

export interface InviteAuthMeResponse {
  adminSetupAvailable: boolean;
  envPasscodeConfigured: boolean;
  smtpConfigured: boolean;
  inviteOnly: boolean;
  user: InviteAuthUser | null;
}

export interface InviteCreateResponse {
  invitation: EmailInviteRecord;
  temporaryPassword: string;
  emailPreview: BuiltInviteEmail;
  deliveryNote: string;
  smtpConfigured: boolean;
}

export class InviteClientError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'InviteClientError';
  }
}

async function inviteRequest<T>(
  path: string,
  options: RequestInit = {},
  token: string | null = null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, {
    ...options,
    headers,
    cache: 'no-store',
  });
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const detail =
      payload && typeof payload === 'object' && 'detail' in payload && typeof (payload as { detail?: unknown }).detail === 'string'
        ? (payload as { detail: string }).detail
        : `Anfrage fehlgeschlagen (HTTP ${res.status})`;
    throw new InviteClientError(res.status, detail);
  }
  return payload as T;
}

export const inviteClient = {
  getMe: (token: string | null) => inviteRequest<InviteAuthMeResponse>('/api/invite-auth/me', {}, token),

  setupAdmin: (payload: { email: string; password: string; displayName?: string }) =>
    inviteRequest<{ token: string; user: InviteAuthUser; smtpConfigured: boolean }>(
      '/api/invite-auth/admin-setup',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  login: (payload: { email: string; password: string }) =>
    inviteRequest<{ token: string; user: InviteAuthUser; smtpConfigured: boolean }>(
      '/api/invite-auth/login',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  changePassword: (token: string, payload: { currentPassword: string; newPassword: string }) =>
    inviteRequest<{ token: string; user: InviteAuthUser; smtpConfigured: boolean }>(
      '/api/invite-auth/change-password',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  logout: (token: string | null) =>
    inviteRequest<{ ok: boolean }>('/api/invite-auth/logout', { method: 'POST' }, token),

  listInvites: (token: string) =>
    inviteRequest<{
      invites: EmailInviteRecord[];
      users: EmailInviteRecord[];
      settings: InviteAdminSettings;
      smtpConfigured: boolean;
      appUrl: string;
    }>('/api/invites', {}, token),

  createInvite: (
    token: string,
    payload: {
      email: string;
      displayName?: string;
      role?: InviteRole;
      expiresHours?: number;
      personalNote?: string;
    }
  ) =>
    inviteRequest<InviteCreateResponse>(
      '/api/invites',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  updateUser: (
    token: string,
    id: string,
    payload: { role?: InviteRole; displayName?: string; revoked?: boolean }
  ) =>
    inviteRequest<{ ok: boolean; user: EmailInviteRecord }>(
      `/api/invites/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      token
    ),

  resetUserPassword: (token: string, id: string, expiresHours?: number) =>
    inviteRequest<InviteCreateResponse>(
      `/api/invites/${encodeURIComponent(id)}/reset-password`,
      { method: 'POST', body: JSON.stringify(expiresHours ? { expiresHours } : {}) },
      token
    ),

  revokeUserSessions: (token: string, id: string) =>
    inviteRequest<{ ok: boolean; user: EmailInviteRecord; revokedCount: number }>(
      `/api/invites/${encodeURIComponent(id)}/revoke-sessions`,
      { method: 'POST' },
      token
    ),

  resendInvite: (token: string, id: string, expiresHours?: number) =>
    inviteRequest<InviteCreateResponse>(
      `/api/invites/${encodeURIComponent(id)}/resend`,
      { method: 'POST', body: JSON.stringify(expiresHours ? { expiresHours } : {}) },
      token
    ),

  revokeInvite: (token: string, id: string) =>
    inviteRequest<{ ok: boolean; invitation: EmailInviteRecord }>(
      `/api/invites/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token
    ),

  getSettings: (token: string) =>
    inviteRequest<{ settings: InviteAdminSettings; smtpConfigured: boolean; appUrl: string }>(
      '/api/invites/settings',
      {},
      token
    ),

  updateSettings: (
    token: string,
    payload: Partial<Pick<InviteAdminSettings, 'invitesEnabled' | 'defaultRole' | 'defaultExpiryHours' | 'maxPendingInvites' | 'defaultPersonalNote'>>
  ) =>
    inviteRequest<{ settings: InviteAdminSettings; smtpConfigured: boolean }>(
      '/api/invites/settings',
      { method: 'PATCH', body: JSON.stringify(payload) },
      token
    ),

  getAuditLog: (token: string, limit = 80) =>
    inviteRequest<{ logs: InviteAuditEntry[] }>(
      `/api/invites/audit?limit=${encodeURIComponent(String(limit))}`,
      {},
      token
    ),
};
