/**
 * Animated vector character tokens (Player, Follower, NPC, Hostile Enemy).
 */

export function PlayerTokenSvg({
  color,
  initial,
  facing,
  sneaking,
}: {
  color: string;
  initial: string;
  facing: 'up' | 'down' | 'left' | 'right';
  sneaking?: boolean;
}) {
  const eyeOffsetX = facing === 'left' ? -2.2 : facing === 'right' ? 2.2 : 0;
  const eyeOffsetY = facing === 'up' ? -1.5 : 0.8;
  return (
    <g opacity={sneaking ? 0.78 : 1}>
      <circle cx="18" cy="18" r="17" fill="url(#cr-player-glow)" className="cr-pulse" />
      <ellipse cx="18" cy="30" rx="9" ry="3" fill="#000" opacity="0.45" />
      <g className={sneaking ? undefined : 'cr-bob-fast'} transform={sneaking ? 'translate(0, 2)' : undefined}>
        <path
          d="M10 27 C10 20, 26 20, 26 27 Z"
          fill={color}
          stroke="#fef3c7"
          strokeWidth="1.5"
        />
        <circle cx="18" cy="14" r="6.8" fill="#fde68a" stroke={color} strokeWidth="1.6" />
        {facing !== 'up' && (
          <>
            <circle cx={15.6 + eyeOffsetX} cy={13.5 + eyeOffsetY} r="1.15" fill="#18181b" />
            <circle cx={20.4 + eyeOffsetX} cy={13.5 + eyeOffsetY} r="1.15" fill="#18181b" />
          </>
        )}
        <text
          x="18"
          y="25.5"
          textAnchor="middle"
          fontSize="7"
          fontWeight="800"
          fill="#09090b"
          fontFamily="monospace"
        >
          {initial}
        </text>
      </g>
    </g>
  );
}

export function FollowerTokenSvg({ role }: { role: string }) {
  const accent = role === 'medic' ? '#34d399' : role === 'trader' ? '#fbbf24' : '#38bdf8';
  return (
    <g>
      <ellipse cx="18" cy="29" rx="7.5" ry="2.5" fill="#000" opacity="0.4" />
      <g className="cr-bob">
        <path d="M11 27 C11 21, 25 21, 25 27 Z" fill="#064e3b" stroke={accent} strokeWidth="1.4" />
        <circle cx="18" cy="15" r="5.5" fill="#d1fae5" stroke={accent} strokeWidth="1.3" />
        {role === 'medic' ? (
          <path d="M18 22 V26 M16 24 H20" stroke={accent} strokeWidth="1.5" strokeLinecap="round" />
        ) : (
          <circle cx="18" cy="24" r="1.6" fill={accent} />
        )}
      </g>
    </g>
  );
}

export function NpcSpriteSvg({ color, role }: { color: string; role?: string }) {
  return (
    <g>
      <ellipse cx="18" cy="29" rx="8" ry="2.6" fill="#000" opacity="0.4" />
      <g className="cr-bob">
        <path d="M10.5 27 C10.5 20.5, 25.5 20.5, 25.5 27 Z" fill="#0f172a" stroke={color} strokeWidth="1.6" />
        <circle cx="18" cy="14" r="5.8" fill="#e2e8f0" stroke={color} strokeWidth="1.4" />
        <circle cx="16" cy="14" r="1" fill="#0f172a" />
        <circle cx="20" cy="14" r="1" fill="#0f172a" />
        {role === 'trader' && (
          <rect x="22" y="19" width="5" height="6" rx="1" fill="#fbbf24" stroke="#78350f" strokeWidth="0.8" />
        )}
        {role === 'medic' && (
          <path d="M18 22 V26 M16 24 H20" stroke="#34d399" strokeWidth="1.5" strokeLinecap="round" />
        )}
      </g>
    </g>
  );
}

export function EnemySpriteSvg({ color }: { color: string }) {
  return (
    <g>
      <circle cx="18" cy="18" r="16" fill="url(#cr-danger-glow)" className="cr-pulse" />
      <ellipse cx="18" cy="29" rx="9" ry="2.8" fill="#000" opacity="0.5" />
      <g className="cr-bob-fast">
        <polygon
          points="18,7 26,15 24,27 12,27 10,15"
          fill="#4c0519"
          stroke={color}
          strokeWidth="1.6"
        />
        <circle cx="15" cy="16" r="1.7" fill="#fda4af" className="cr-flicker" />
        <circle cx="21" cy="16" r="1.7" fill="#fda4af" className="cr-flicker" />
        <path d="M14 22 L16 20 L18 22 L20 20 L22 22" stroke="#fda4af" strokeWidth="1.2" fill="none" />
      </g>
    </g>
  );
}
