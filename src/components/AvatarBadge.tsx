interface AvatarBadgeProps {
  name: string;
  color: string;
  avatarDataUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarBadgeProps['size']>, string> = {
  xs: 'h-4 w-4 text-[9px]',
  sm: 'h-6 w-6 text-[11px]',
  md: 'h-8 w-8 text-xs',
  lg: 'h-12 w-12 text-base',
};

export function AvatarBadge({
  name,
  color,
  avatarDataUrl,
  size = 'sm',
  className = '',
}: AvatarBadgeProps) {
  const sizeClass = SIZE_CLASSES[size];
  const initial = (name.trim().slice(0, 1) || '?').toUpperCase();

  if (avatarDataUrl) {
    return (
      <img
        src={avatarDataUrl}
        alt={`${name} avatar`}
        className={`shrink-0 rounded-full object-cover ring-1 ring-white/20 ${sizeClass} ${className}`}
      />
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold text-zinc-950 ${sizeClass} ${className}`}
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}
