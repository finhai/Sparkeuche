import React from 'react';
import { getAvatarInitials, getAvatarSwatch } from '../lib/profileAvatar';

interface ProfileAvatarProps {
  username?: string | null;
  color?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<ProfileAvatarProps['size']>, string> = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-lg',
};

export const ProfileAvatar: React.FC<ProfileAvatarProps> = ({
  username,
  color,
  size = 'md',
  className = '',
}) => {
  const swatch = getAvatarSwatch(color);
  const initials = getAvatarInitials(username);
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center rounded-full border font-semibold tracking-tight select-none shrink-0 ${SIZE_CLASSES[size]} ${swatch.bgClass} ${swatch.borderClass} ${swatch.textClass} ${className}`}
    >
      {initials}
    </span>
  );
};
