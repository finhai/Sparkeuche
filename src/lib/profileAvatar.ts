export type ProfileAvatarColor = 'rose' | 'emerald' | 'sky' | 'amber' | 'violet' | 'slate';

export interface AvatarColorOption {
  key: ProfileAvatarColor;
  label: string;
  bgClass: string;
  borderClass: string;
  textClass: string;
  swatchHex: string;
}

export const AVATAR_COLOR_OPTIONS: readonly AvatarColorOption[] = [
  {
    key: 'rose',
    label: 'Beere',
    bgClass: 'bg-[#C94B82]/25',
    borderClass: 'border-[#DE6B9C]/55',
    textClass: 'text-[#F5D6E4]',
    swatchHex: '#DE6B9C',
  },
  {
    key: 'emerald',
    label: 'Salbei',
    bgClass: 'bg-[#6EC494]/22',
    borderClass: 'border-[#6EC494]/55',
    textClass: 'text-[#D6F3E2]',
    swatchHex: '#6EC494',
  },
  {
    key: 'sky',
    label: 'Himmel',
    bgClass: 'bg-[#90C2F0]/22',
    borderClass: 'border-[#90C2F0]/55',
    textClass: 'text-[#DBEBF9]',
    swatchHex: '#90C2F0',
  },
  {
    key: 'amber',
    label: 'Bernstein',
    bgClass: 'bg-[#E4B45C]/22',
    borderClass: 'border-[#E4B45C]/55',
    textClass: 'text-[#F8E9C9]',
    swatchHex: '#E4B45C',
  },
  {
    key: 'violet',
    label: 'Lavendel',
    bgClass: 'bg-[#B197FC]/22',
    borderClass: 'border-[#B197FC]/55',
    textClass: 'text-[#E7E0FE]',
    swatchHex: '#B197FC',
  },
  {
    key: 'slate',
    label: 'Schiefer',
    bgClass: 'bg-[#94A3B8]/22',
    borderClass: 'border-[#94A3B8]/50',
    textClass: 'text-[#E2E8F0]',
    swatchHex: '#94A3B8',
  },
] as const;

export const USERNAME_REGEX = /^[a-z0-9._-]{2,32}$/;

export function normalizeAvatarColor(raw?: string | null): ProfileAvatarColor {
  const cleaned = (raw || '').trim().toLowerCase();
  if (AVATAR_COLOR_OPTIONS.some((opt) => opt.key === cleaned)) {
    return cleaned as ProfileAvatarColor;
  }
  return 'rose';
}

export function getAvatarSwatch(raw?: string | null): AvatarColorOption {
  const key = normalizeAvatarColor(raw);
  return AVATAR_COLOR_OPTIONS.find((opt) => opt.key === key) ?? AVATAR_COLOR_OPTIONS[0];
}

export function getAvatarInitials(username?: string | null): string {
  const cleaned = (username || '').trim().replace(/^@+/, '');
  if (!cleaned) return 'SK';
  const parts = cleaned.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function isValidUsername(raw: string): boolean {
  return USERNAME_REGEX.test(raw.trim().toLowerCase());
}
