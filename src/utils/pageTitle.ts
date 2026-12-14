import type { AiJobStatus, ImageJobStatus, RoundState, WorldConfig } from '../types/rpg';

export interface DynamicTitleInput {
  hasAccount: boolean;
  roomId: string | null;
  world: WorldConfig | null;
  roundState: RoundState;
  activeAccountId: string | null;
  aiStatus: AiJobStatus;
  imageStatus: ImageJobStatus;
}

function truncateText(text: string, maxLen: number): string {
  const clean = text.trim().replace(/^["']|["']$/g, '');
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

export function buildDynamicDocumentTitle(input: DynamicTitleInput): string {
  if (!input.hasAccount) {
    return 'Choose Profile — ClankersRealm';
  }

  if (!input.roomId || !input.world) {
    return 'ClankersRealm — Multiplayer AI RPG';
  }

  const campaign = truncateText(input.world.title || 'Adventure', 30);
  const isRoundRobin = input.world.gameMode === 'round_robin';
  const roundTag = isRoundRobin ? `R${input.roundState.roundNumber}` : '';

  if (input.aiStatus.state === 'generating' || input.aiStatus.state === 'queued') {
    return `✦ GM Writing… · ${campaign} — ClankersRealm`;
  }

  if (input.imageStatus.state === 'generating' || input.imageStatus.state === 'queued') {
    return `◈ Painting Scene… · ${campaign} — ClankersRealm`;
  }

  if (
    isRoundRobin &&
    input.roundState.phase === 'collecting' &&
    input.activeAccountId &&
    input.roundState.activeTurnAccountId === input.activeAccountId
  ) {
    return `⚔ Your Turn (${roundTag}) · ${campaign} — ClankersRealm`;
  }

  const loc = input.world.location.trim();
  if (loc) {
    const shortLoc = truncateText(loc.split('--')[0].split('(')[0], 26);
    if (shortLoc) {
      return `${roundTag ? `${roundTag} · ` : ''}${shortLoc} · ${campaign} — ClankersRealm`;
    }
  }

  return `${roundTag ? `${roundTag} · ` : ''}${campaign} — ClankersRealm`;
}
