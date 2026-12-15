/**
 * Animated SVG Speech & Typing Bubbles anchored directly above any Player or NPC head
 * on the 2D Adventure Stage (replaces the cluttered static top-left speech box).
 */

export function HeadSpeechBubbleSvg({
  text,
  accent = '#38bdf8',
}: {
  text: string;
  accent?: string;
}) {
  const clean = text.replace(/^["“]|["”]$/g, '').trim().slice(0, 34);
  const display = clean.length >= 34 ? `${clean.slice(0, 31)}…` : clean;
  const w = Math.max(54, Math.min(168, display.length * 4.9 + 14));
  const x = 18 - w / 2;

  return (
    <g className="cr-bob" pointerEvents="none">
      <rect
        x={x}
        y={-26}
        width={w}
        height={18}
        rx={6}
        fill="rgba(9, 9, 11, 0.92)"
        stroke={accent}
        strokeWidth="1.2"
      />
      <polygon points="15,-8 21,-8 18,-3" fill="rgba(9, 9, 11, 0.92)" stroke={accent} strokeWidth="0.9" />
      <text
        x={18}
        y={-14.5}
        textAnchor="middle"
        fontSize="7.4"
        fontWeight="600"
        fontFamily="sans-serif"
        fill="#f4f4f5"
      >
        {display}
      </text>
    </g>
  );
}

export function HeadTypingBubbleSvg({ accent = '#fbbf24' }: { accent?: string }) {
  return (
    <g pointerEvents="none">
      <rect
        x={2}
        y={-22}
        width={32}
        height={14}
        rx={6}
        fill="rgba(9, 9, 11, 0.9)"
        stroke={accent}
        strokeWidth="1.1"
      />
      <polygon points="15,-8 21,-8 18,-4" fill="rgba(9, 9, 11, 0.9)" />
      <circle cx={11} cy={-15} r={1.8} fill={accent} className="cr-pulse" />
      <circle cx={18} cy={-15} r={1.8} fill={accent} className="cr-pulse" style={{ animationDelay: '0.25s' }} />
      <circle cx={25} cy={-15} r={1.8} fill={accent} className="cr-pulse" style={{ animationDelay: '0.5s' }} />
    </g>
  );
}

/**
 * Compact multiplayer presence pill shown above BOTH participants' heads while
 * they have an active Dialogue thread open (replaces stale perpetual text).
 */
export function InConversationBadgeSvg({ accent = '#38bdf8' }: { accent?: string }) {
  return (
    <g className="cr-bob" pointerEvents="none">
      <rect
        x={3}
        y={-21}
        width={30}
        height={13}
        rx={6.5}
        fill="rgba(9, 9, 11, 0.92)"
        stroke={accent}
        strokeWidth="1.1"
      />
      <polygon points="15,-8 21,-8 18,-4" fill="rgba(9, 9, 11, 0.92)" stroke={accent} strokeWidth="0.8" />
      <circle cx={12} cy={-14.5} r={1.6} fill={accent} className="cr-pulse" />
      <circle cx={18} cy={-14.5} r={1.6} fill={accent} className="cr-pulse" style={{ animationDelay: '0.22s' }} />
      <circle cx={24} cy={-14.5} r={1.6} fill={accent} className="cr-pulse" style={{ animationDelay: '0.44s' }} />
    </g>
  );
}
