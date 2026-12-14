import type { CharacterProfile, StoryEntry, WorldConfig } from '../../types/rpg';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatRollSummary(roll: NonNullable<StoryEntry['roll']>): string {
  const diceLabel = roll.diceId || `${roll.dice.length}d6`;
  const mod =
    roll.modifierTotal && roll.modifierTotal !== 0
      ? ` ${roll.modifierTotal > 0 ? '+' : ''}${roll.modifierTotal}`
      : '';
  const call =
    roll.calledNumber !== undefined
      ? ` · Called #${roll.calledNumber}${roll.callMatch === 'exact' ? ' (EXACT!)' : ''}`
      : '';
  return `${diceLabel} [${roll.dice.join('+')}]${mod} = ${roll.total} — ${roll.label}${call}`;
}

/**
 * Exports a campaign chronicle as clean, readable Markdown (excluding OOC chat).
 */
export function exportChronicleToMarkdown(params: {
  world: WorldConfig;
  participants: Record<string, CharacterProfile>;
  entries: StoryEntry[];
}): string {
  const { world, participants, entries } = params;
  const party = Object.values(participants);
  const icEntries = entries.filter((e) => e.kind !== 'ooc');

  const lines: string[] = [
    `# ${world.title}`,
    '',
    `> **Setting:** ${world.setting.trim() || 'Custom tabletop campaign'}`,
    `> **Final Location:** ${world.location || 'Unknown'}`,
    '',
  ];

  if (party.length > 0) {
    lines.push('## Party Roster', '');
    for (const p of party) {
      const gear = p.gear.map((g) => g.name).join(', ') || 'None';
      lines.push(
        `- **${p.name}** (@${p.handle}) — HP ${p.hp}/${p.maxHp}, ${p.condition} · Gear: ${gear}`
      );
    }
    lines.push('');
  }

  lines.push('## Story Chronicle', '');
  let lastRound: number | undefined;

  for (const entry of icEntries) {
    if (entry.roundNumber !== undefined && entry.roundNumber !== lastRound) {
      lastRound = entry.roundNumber;
      lines.push(`### Round ${entry.roundNumber}`, '');
    }

    if (entry.kind === 'gm') {
      lines.push(entry.content.trim(), '');
    } else if (entry.kind === 'system') {
      lines.push(`*${entry.content.trim()}*`, '');
    } else if (entry.kind === 'dialogue') {
      lines.push(`**${entry.authorName}:** "${entry.content.trim()}"`, '');
    } else if (entry.kind === 'pass') {
      lines.push(`*${entry.authorName} holds position.*`, '');
    } else {
      const rollNote = entry.roll ? ` _(${formatRollSummary(entry.roll)})_` : '';
      lines.push(`**${entry.authorName}:** ${entry.content.trim()}${rollNote}`, '');
    }
  }

  return lines.join('\n').trim() + '\n';
}

/**
 * Exports a self-contained, dark-themed Illustrated HTML Story Book with embedded scene artwork,
 * character roster, and dice roll badges that opens cleanly in any browser offline.
 */
export function exportChronicleToHtml(params: {
  world: WorldConfig;
  participants: Record<string, CharacterProfile>;
  entries: StoryEntry[];
}): string {
  const { world, participants, entries } = params;
  const party = Object.values(participants);
  const icEntries = entries.filter((e) => e.kind !== 'ooc');

  const rosterHtml = party
    .map(
      (p) => `<div class="char">
        <div class="char-name">${escapeHtml(p.name)} <span class="muted">@${escapeHtml(p.handle)}</span></div>
        <div class="char-meta">HP ${p.hp}/${p.maxHp} · ${escapeHtml(p.condition)}${
          p.gear.length > 0 ? ` · ${escapeHtml(p.gear.map((g) => g.name).join(', '))}` : ''
        }</div>
      </div>`
    )
    .join('');

  let lastRound: number | undefined;
  const bodyHtml = icEntries
    .map((entry) => {
      const roundHeader =
        entry.roundNumber !== undefined && entry.roundNumber !== lastRound
          ? ((lastRound = entry.roundNumber),
            `<div class="round-divider"><span>Round ${entry.roundNumber}</span></div>`)
          : '';

      const imgHtml =
        entry.imageDataUrl && entry.imageDataUrl.startsWith('data:image/')
          ? `<figure class="scene-art"><img src="${entry.imageDataUrl}" alt="Scene illustration" /></figure>`
          : '';

      const rollHtml = entry.roll
        ? `<div class="roll-badge band-${entry.roll.band}">${escapeHtml(formatRollSummary(entry.roll))}</div>`
        : '';

      const prose = escapeHtml(entry.content.trim()).replace(/\n\n+/g, '</p><p>').replace(/\n/g, '<br />');

      if (entry.kind === 'gm') {
        return `${roundHeader}<article class="card gm"><div class="label">Game Master</div><p>${prose}</p>${imgHtml}</article>`;
      }
      if (entry.kind === 'system') {
        return `${roundHeader}<div class="system-beat">${prose}${imgHtml}</div>`;
      }
      return `${roundHeader}<article class="card player"><div class="label">${escapeHtml(entry.authorName)} <span class="muted">(${entry.kind})</span></div><p>${prose}</p>${rollHtml}</article>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(world.title)} — ClankersRealm Story Book</title>
<style>
  body { margin: 0; background: #09090b; color: #e4e4e7; font-family: system-ui, -apple-system, sans-serif; line-height: 1.65; }
  main { max-width: 780px; margin: 0 auto; padding: 36px 20px 72px; }
  header { border-bottom: 1px solid #27272a; padding-bottom: 20px; margin-bottom: 28px; }
  h1 { margin: 0 0 8px; font-size: 2rem; color: #fef3c7; }
  .setting { color: #a1a1aa; font-size: 0.95rem; margin: 0; }
  .roster { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; margin: 20px 0 32px; }
  .char { background: #18181b; border: 1px solid #27272a; border-radius: 12px; padding: 10px 14px; }
  .char-name { font-weight: 700; color: #f4f4f5; }
  .char-meta { font-size: 0.8rem; color: #a1a1aa; margin-top: 2px; }
  .muted { color: #71717a; font-weight: 400; }
  .round-divider { text-align: center; margin: 28px 0 14px; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.14em; color: #fbbf24; }
  .card { border-radius: 14px; padding: 16px 20px; margin-bottom: 14px; }
  .card.gm { background: #18181b; border: 1px solid rgba(245, 158, 11, 0.35); }
  .card.player { background: #111114; border: 1px solid #27272a; }
  .label { font-size: 0.75rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #fbbf24; margin-bottom: 6px; }
  .card.player .label { color: #38bdf8; }
  .card p { margin: 0 0 10px; }
  .card p:last-child { margin-bottom: 0; }
  .system-beat { font-size: 0.85rem; color: #a1a1aa; font-style: italic; text-align: center; margin: 12px 0; }
  .roll-badge { display: inline-block; margin-top: 8px; padding: 3px 10px; border-radius: 999px; font-family: ui-monospace, monospace; font-size: 0.78rem; font-weight: 700; }
  .band-crit { background: #4c1d95; color: #ede9fe; }
  .band-hit { background: #064e3b; color: #d1fae5; }
  .band-mixed { background: #78350f; color: #fef3c7; }
  .band-miss { background: #881337; color: #ffe4e6; }
  .scene-art { margin: 14px 0 4px; }
  .scene-art img { width: 100%; border-radius: 10px; border: 1px solid #27272a; display: block; }
</style>
</head>
<body>
<main>
  <header>
    <h1>${escapeHtml(world.title)}</h1>
    <p class="setting">${escapeHtml(world.setting.trim() || 'ClankersRealm AI RPG Chronicle')}</p>
  </header>
  ${rosterHtml ? `<section class="roster">${rosterHtml}</section>` : ''}
  <section>${bodyHtml}</section>
</main>
</body>
</html>`;
}
