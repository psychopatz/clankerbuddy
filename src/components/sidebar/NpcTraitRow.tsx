import type { CampaignNpc } from '../../types/rpg';
import { resolveNpcProfile } from '../../services/sim/npcs';
import { isNpcSecretsKnownByActor } from '../../services/sim/socialFeelings';

interface NpcTraitRowProps {
  npc: CampaignNpc;
  accountId?: string;
  showSkills?: boolean;
  compact?: boolean;
}

/**
 * Reusable NPC Trait, Skill & Fog-of-War Secrets row shared across WorldTab and BodyInspectorPanel.
 */
export function NpcTraitRow({
  npc,
  accountId,
  showSkills = true,
  compact = false,
}: NpcTraitRowProps) {
  const npcProf = resolveNpcProfile(npc);
  const secretsKnown = isNpcSecretsKnownByActor(npc, accountId);
  const topSkills = showSkills
    ? Object.entries(npcProf.skills)
        .filter(([, lv]) => (lv ?? 0) >= 2)
        .slice(0, 2)
    : [];

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        {npcProf.traits.slice(0, 2).map((tr) => (
          <span
            key={tr}
            className="rounded bg-zinc-900 px-1.5 py-0.5 text-[9px] text-zinc-300"
          >
            ✦ {tr}
          </span>
        ))}
        {secretsKnown ? (
          <span className="rounded bg-rose-950/40 px-1.5 py-0.5 text-[9px] text-rose-200">
            Flaw: {npcProf.flaw}
          </span>
        ) : (
          <span className="text-[9px] italic text-zinc-500">🔒 Flaw/Drive hidden</span>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-1">
        {npcProf.traits.slice(0, 2).map((tr) => (
          <span
            key={tr}
            className="rounded border border-zinc-700/80 bg-zinc-900 px-1.5 py-0.5 text-[9px] text-zinc-300"
          >
            ✦ {tr}
          </span>
        ))}
        {topSkills.map(([sk, lv]) => (
          <span
            key={sk}
            className="rounded border border-sky-500/30 bg-sky-950/35 px-1.5 py-0.5 font-mono text-[9px] text-sky-200"
          >
            {sk} Lv{lv}
          </span>
        ))}
      </div>
      {secretsKnown ? (
        <div className="rounded bg-zinc-900/75 px-2 py-1 text-[9px] leading-relaxed text-zinc-400">
          <span className="text-rose-300/90">Flaw: {npcProf.flaw}</span>
          {' · '}
          <span className="text-amber-200/85">
            Drive: {npcProf.personalityProfile.motivation}
          </span>
        </div>
      ) : (
        <div className="text-[9px] italic text-zinc-500">
          🔒 Flaw &amp; Motivation hidden — build rapport or ask to learn more
        </div>
      )}
    </div>
  );
}
