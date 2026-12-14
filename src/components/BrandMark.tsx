import React, { useEffect, useState } from 'react';

export const BRAND_NAME = 'BriefReady';
export const BRAND_TAGLINE = 'Make the scope clear before the work begins.';
export const BRAND_ICON_SRC = '/brand/briefready-icon.png';
export const BRAND_FULL_LOGO_SRC = '/brand/briefready-logo-full.png';

interface BrandMarkProps {
  className?: string;
  decorative?: boolean;
}

export const BrandMark: React.FC<BrandMarkProps> = ({
  className = 'w-7 h-7',
  decorative = true,
}) => (
  <img
    src={BRAND_ICON_SRC}
    alt={decorative ? '' : BRAND_NAME}
    aria-hidden={decorative ? true : undefined}
    draggable={false}
    className={`aspect-square object-contain select-none shrink-0 ${className}`}
  />
);

interface BrandLockupProps {
  showTagline?: boolean;
  wrapTagline?: boolean;
  tone?: 'light' | 'dark' | 'auto';
  iconSizeClass?: string;
  titleClassName?: string;
  taglineClassName?: string;
  className?: string;
}

export const BrandLockup: React.FC<BrandLockupProps> = ({
  showTagline = false,
  wrapTagline = false,
  tone = 'auto',
  iconSizeClass = 'w-8 h-8',
  titleClassName = 'text-[15px] font-bold tracking-tight',
  taglineClassName = 'text-[11px] font-medium',
  className = '',
}) => {
  const titleColor =
    tone === 'dark'
      ? 'text-white'
      : tone === 'light'
        ? 'text-[#071A33]'
        : 'text-[#071A33] dark:text-white';

  const taglineColor =
    tone === 'dark'
      ? 'text-[#38BDF8]'
      : tone === 'light'
        ? 'text-[#2563EB]'
        : 'text-[#2563EB] dark:text-[#38BDF8]';

  return (
    <div className={`flex ${wrapTagline ? 'items-start' : 'items-center'} gap-2.5 min-w-0 ${className}`}>
      <BrandMark className={`${iconSizeClass} ${wrapTagline ? 'mt-0.5' : ''}`} />
      <div className="min-w-0 leading-tight">
        <div className={`truncate whitespace-nowrap ${titleColor} ${titleClassName}`}>
          {BRAND_NAME}
        </div>
        {showTagline && (
          <div
            className={`${wrapTagline ? 'leading-[1.3]' : 'truncate whitespace-nowrap'} mt-0.5 ${taglineColor} ${taglineClassName}`}
          >
            {BRAND_TAGLINE}
          </div>
        )}
      </div>
    </div>
  );
};

export const BrandLoadingScreen: React.FC<{ message?: string }> = ({
  message = 'Preparing your workspace…',
}) => (
  <div
    role="status"
    aria-live="polite"
    className="min-h-screen w-full flex flex-col items-center justify-center p-6 bg-[#F4F7FC] dark:bg-[#071A33] text-[#14243A] dark:text-white relative overflow-hidden"
  >
    <div
      aria-hidden="true"
      className="pointer-events-none absolute w-96 h-96 rounded-full bg-[#2563EB]/12 dark:bg-[#2563EB]/20 blur-3xl"
    />
    <div className="relative flex flex-col items-center text-center space-y-4 max-w-xs w-full">
      <div className="p-3.5 rounded-2xl bg-white/90 dark:bg-[#0B2545] border border-slate-200/80 dark:border-[#1E3A5F] shadow-xl">
        <BrandMark className="w-14 h-14" decorative={false} />
      </div>

      <div className="space-y-1">
        <div className="text-2xl font-extrabold tracking-tight text-[#071A33] dark:text-white">
          {BRAND_NAME}
        </div>
        <p className="text-xs font-semibold tracking-wide text-[#2563EB] dark:text-[#38BDF8]">
          {BRAND_TAGLINE}
        </p>
      </div>

      <div className="w-40 h-1.5 rounded-full bg-slate-200 dark:bg-[#0B2545] overflow-hidden border border-slate-200/60 dark:border-[#1E3A5F]">
        <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#2563EB] to-[#06B6D4] animate-pulse" />
      </div>

      <p className="text-xs text-[#475569] dark:text-slate-300">{message}</p>
    </div>
  </div>
);

export function getUserInitials(name?: string | null, email?: string | null): string {
  const source = (name || '').trim() || (email || '').split('@')[0] || 'BR';
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

interface UserAvatarProps {
  photoUrl?: string | null;
  name?: string | null;
  email?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  decorative?: boolean;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

export const UserAvatar: React.FC<UserAvatarProps> = ({
  photoUrl,
  name,
  email,
  size = 'sm',
  className = '',
  decorative = false,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoUrl]);

  const initials = getUserInitials(name, email);

  if (photoUrl && !imgFailed) {
    return (
      <img
        src={photoUrl}
        alt={decorative ? '' : name ? `${name} avatar` : 'User avatar'}
        aria-hidden={decorative || undefined}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`rounded-full object-cover border border-[#2563EB]/25 dark:border-[#3B82F6]/40 shrink-0 ${SIZE_CLASSES[size]} ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden={decorative ? true : undefined}
      aria-label={decorative ? undefined : name ? `${name} initials` : 'User initials'}
      className={`inline-flex items-center justify-center rounded-full bg-gradient-to-br from-[#0B2545] via-[#2563EB] to-[#06B6D4] text-white font-semibold tracking-tight select-none shrink-0 ring-1 ring-white/20 ${SIZE_CLASSES[size]} ${className}`}
    >
      {initials}
    </span>
  );
};
