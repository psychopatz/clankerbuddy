import type { UiIconSpec } from '../types/rpg';
import { sanitizeInlineSvg } from '../services/sim/svgSanitize';

interface SchemaIconProps {
  icon?: UiIconSpec | string | null;
  fallbackPath?: string;
  alt?: string;
  sizePx?: number;
  className?: string;
}

/**
 * Unified icon renderer for WorldSchema UI overrides:
 * supports native PZ sprite PNGs, crisp emojis, and zero-XSS sanitized inline SVGs.
 */
export function SchemaIcon({
  icon,
  fallbackPath,
  alt = '',
  sizePx = 18,
  className = '',
}: SchemaIconProps) {
  if (typeof icon === 'string') {
    const trimmed = icon.trim();
    if (!trimmed) return null;
    return (
      <span
        role="img"
        aria-label={alt || trimmed}
        style={{ fontSize: `${Math.max(12, Math.round(sizePx * 0.88))}px`, lineHeight: 1 }}
        className={`inline-flex shrink-0 select-none items-center justify-center ${className}`}
      >
        {trimmed}
      </span>
    );
  }

  if (icon?.kind === 'emoji') {
    return (
      <span
        role="img"
        aria-label={alt || icon.value}
        style={{ fontSize: `${Math.max(12, Math.round(sizePx * 0.88))}px`, lineHeight: 1 }}
        className={`inline-flex shrink-0 select-none items-center justify-center ${className}`}
      >
        {icon.value}
      </span>
    );
  }

  if (icon?.kind === 'svg') {
    const safeSvg = sanitizeInlineSvg(icon.svg);
    if (safeSvg) {
      return (
        <span
          aria-label={alt}
          style={{
            width: `${sizePx}px`,
            height: `${sizePx}px`,
            color: icon.colorHex || 'currentColor',
          }}
          className={`inline-flex shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:w-full ${className}`}
          dangerouslySetInnerHTML={{ __html: safeSvg }}
        />
      );
    }
  }

  if (icon?.kind === 'pz') {
    const src = icon.sprite.startsWith('/')
      ? icon.sprite
      : `/assets/pz/moodles/${icon.sprite.endsWith('.png') ? icon.sprite : `${icon.sprite}.png`}`;
    return (
      <img
        src={src}
        alt={alt}
        style={{ width: `${sizePx}px`, height: `${sizePx}px` }}
        className={`shrink-0 object-contain ${className}`}
        draggable={false}
      />
    );
  }

  if (fallbackPath) {
    return (
      <img
        src={fallbackPath}
        alt={alt}
        style={{ width: `${sizePx}px`, height: `${sizePx}px` }}
        className={`shrink-0 object-contain ${className}`}
        draggable={false}
      />
    );
  }

  return null;
}
