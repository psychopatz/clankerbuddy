import type { UiIconSpec } from '../../types/rpg';

const MAX_SVG_BYTES = 4096;

const ALLOWED_SVG_TAGS = new Set([
  'svg',
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polyline',
  'polygon',
  'g',
  'defs',
  'lineargradient',
  'radialgradient',
  'stop',
]);

const ALLOWED_SVG_ATTRS = new Set([
  'viewbox',
  'xmlns',
  'd',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'width',
  'height',
  'points',
  'fill',
  'fill-opacity',
  'fill-rule',
  'clip-rule',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-opacity',
  'opacity',
  'transform',
  'id',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientunits',
]);

const DANGEROUS_PATTERNS = [
  /<\s*script\b/i,
  /<\s*foreignobject\b/i,
  /<\s*iframe\b/i,
  /<\s*object\b/i,
  /<\s*embed\b/i,
  /<\s*image\b/i,
  /<\s*use\b/i,
  /<\s*style\b/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
  /\bon[a-z]+\s*=/i,
];

const HEX_COLOR_RX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function sanitizeHexColor(raw: unknown, fallback = '#f59e0b'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!HEX_COLOR_RX.test(trimmed)) return fallback;
  if (trimmed.length === 4) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return trimmed.toLowerCase();
}

/**
 * Strict zero-XSS inline SVG sanitizer for user-pasted & AI-generated 24×24 icons.
 * Uses a pure token allowlist so it works identically in browsers, SSR, and Node/Vitest.
 * Returns null if the SVG is invalid, oversized (>4 KB), or contains forbidden elements/handlers.
 */
export function sanitizeInlineSvg(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_SVG_BYTES) return null;

  // Reject any explicitly dangerous constructs immediately
  for (const rx of DANGEROUS_PATTERNS) {
    if (rx.test(trimmed)) return null;
  }

  // Must start with <svg and end with </svg>
  if (!/^<svg\b/i.test(trimmed) || !/<\/svg>\s*$/i.test(trimmed)) {
    return null;
  }

  // Strip XML comments / CDATA / processing instructions
  const withoutComments = trimmed
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .trim();

  // Walk every tag and rebuild strictly from allowlisted tags & attributes
  const tagRx = /<\/?([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>/g;
  let lastIndex = 0;
  let result = '';
  let match: RegExpExecArray | null;
  let sawSvgOpen = false;
  let sawSvgClose = false;

  while ((match = tagRx.exec(withoutComments)) !== null) {
    // Reject non-whitespace raw text nodes (e.g. <text> or injected markup)
    const between = withoutComments.slice(lastIndex, match.index);
    if (between.trim().length > 0) return null;
    lastIndex = tagRx.lastIndex;

    const fullTag = match[0];
    const isClosing = fullTag.startsWith('</');
    const rawTagName = match[1];
    const lowerTag = rawTagName.toLowerCase();
    const rawAttrs = match[2] || '';
    const isSelfClosing = match[3] === '/';

    if (!ALLOWED_SVG_TAGS.has(lowerTag)) {
      return null;
    }

    if (isClosing) {
      if (lowerTag === 'svg') sawSvgClose = true;
      result += `</${rawTagName}>`;
      continue;
    }

    if (lowerTag === 'svg') sawSvgOpen = true;

    const cleanAttrs: string[] = [];
    const attrRx = /([a-zA-Z][a-zA-Z0-9:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let attrMatch: RegExpExecArray | null;
    let hasViewBox = false;

    while ((attrMatch = attrRx.exec(rawAttrs)) !== null) {
      const attrName = attrMatch[1];
      const lowerAttr = attrName.toLowerCase();
      const attrVal = (attrMatch[2] ?? attrMatch[3] ?? '').trim();

      if (!ALLOWED_SVG_ATTRS.has(lowerAttr)) continue;
      if (/javascript:|expression\(|url\s*\(\s*['"]?https?:/i.test(attrVal)) continue;

      if (lowerAttr === 'viewbox') hasViewBox = true;
      const safeVal = attrVal.replace(/"/g, '&quot;');
      cleanAttrs.push(`${attrName}="${safeVal}"`);
    }

    if (lowerTag === 'svg' && !hasViewBox) {
      cleanAttrs.push('viewBox="0 0 24 24"');
    }

    const attrStr = cleanAttrs.length > 0 ? ` ${cleanAttrs.join(' ')}` : '';
    result += `<${rawTagName}${attrStr}${isSelfClosing ? '/>' : '>'}`;
  }

  // Ensure no trailing junk after </svg>
  if (withoutComments.slice(lastIndex).trim().length > 0) return null;
  if (!sawSvgOpen || !sawSvgClose) return null;

  return result;
}

export function sanitizeUiIconSpec(raw: unknown): UiIconSpec | undefined {
  if (typeof raw === 'string') {
    const clean = raw.trim();
    if (!clean) return undefined;
    if (clean.startsWith('<svg')) {
      const cleanSvg = sanitizeInlineSvg(clean);
      return cleanSvg ? { kind: 'svg', svg: cleanSvg } : undefined;
    }
    return { kind: 'emoji', value: clean.slice(0, 8) };
  }
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (obj.kind === 'emoji' && typeof obj.value === 'string') {
    const clean = obj.value.trim().slice(0, 8);
    return clean ? { kind: 'emoji', value: clean } : undefined;
  }
  if (obj.kind === 'pz' && typeof obj.sprite === 'string') {
    const clean = obj.sprite.trim().replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 64);
    return clean ? { kind: 'pz', sprite: clean } : undefined;
  }
  if (obj.kind === 'svg' && typeof obj.svg === 'string') {
    const cleanSvg = sanitizeInlineSvg(obj.svg);
    if (!cleanSvg) return undefined;
    return {
      kind: 'svg',
      svg: cleanSvg,
      ...(typeof obj.colorHex === 'string'
        ? { colorHex: sanitizeHexColor(obj.colorHex, '#f59e0b') }
        : {}),
    };
  }
  return undefined;
}
