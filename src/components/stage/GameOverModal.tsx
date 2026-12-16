import { useEffect, useState } from 'react';
import { Loader2, RotateCcw, Skull } from 'lucide-react';
import { generateGmResponse } from '../../services/llm/client';
import type { CharacterProfile, LlmSettings, WorldConfig } from '../../types/rpg';

interface GameOverModalProps {
  profile: CharacterProfile;
  world: WorldConfig;
  locationTitle: string;
  llmSettings: LlmSettings;
  onRespawn: () => void;
}

function buildFallbackEulogy(
  profile: CharacterProfile,
  locationTitle: string,
  cause: string,
  day: number,
  recentFacts: string[]
): string {
  const traits = (profile.traits ?? []).map((t) => t.name).slice(0, 2);
  const traitPhrase = traits.length > 0 ? `, shaped by ${traits.join(' and ')}` : '';
  const memoryLine =
    recentFacts.length > 0
      ? ` The world still carries the echo of what came before: ${recentFacts[recentFacts.length - 1]}.`
      : '';
  return `On Day ${day}, inside ${locationTitle}, ${profile.name}${traitPhrase} finally succumbed to ${cause}. Even to their last shallow breath they clung to the quiet hope of seeing another dawn — until stillness claimed the room.${memoryLine} Their body and carried gear remain behind for whoever walks these halls next.`;
}

export function GameOverModal({
  profile,
  world,
  locationTitle,
  llmSettings,
  onRespawn,
}: GameOverModalProps) {
  const day = world.clock?.day ?? 1;
  const cause = profile.body?.deathCause || 'fatal trauma and exhaustion';
  const recentFacts = (world.worldFacts ?? []).slice(-4);
  const fallbackText = buildFallbackEulogy(profile, locationTitle, cause, day, recentFacts);
  const [eulogy, setEulogy] = useState<string>(fallbackText);
  const [loading, setLoading] = useState(llmSettings.provider !== 'engine-only');

  useEffect(() => {
    if (llmSettings.provider === 'engine-only') {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const traits = (profile.traits ?? []).map((t) => t.name).join(', ') || 'resilient';
    const system = [
      `You are writing a dramatic, poignant 3-sentence Game Over eulogy for a fallen RPG survivor in "${world.title}" (${world.setting.slice(0, 140)}).`,
      'Ground every detail strictly in their cause of death, location, traits, and recent world history. 3rd-person literary prose, no meta commentary or bullet points.',
    ].join('\n');
    const user = [
      `Fallen Survivor: ${profile.name} (${profile.occupation || 'Survivor'}), Traits: ${traits}`,
      `Survived until: Day ${day} | Location: ${locationTitle} | Cause of Death: ${cause}`,
      recentFacts.length > 0 ? `Recent World History:\n- ${recentFacts.join('\n- ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    void generateGmResponse({
      prompt: `${system}\n\n${user}`,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      stopSequences: [],
      settings: {
        ...llmSettings,
        maxLength: Math.min(llmSettings.maxLength || 220, 220),
      },
      onStatus: () => {},
    })
      .then((res) => {
        if (cancelled) return;
        const clean = res.text.trim();
        if (clean.length >= 24) setEulogy(clean);
      })
      .catch(() => {
        // Keep grounded fallback eulogy
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [profile.accountId, profile.name, cause, locationTitle, day]);

  return (
    <div className="absolute inset-0 z-[55] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-rose-500/45 bg-gradient-to-b from-rose-950/90 via-[#0d111a]/98 to-zinc-950/98 shadow-[0_0_60px_rgba(225,29,72,0.35)] overflow-hidden text-slate-100">
        <div className="border-b border-rose-500/25 bg-rose-950/50 px-5 py-4 flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-rose-400/45 bg-rose-950/80 text-rose-300">
            <Skull className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-rose-300/90">
              You Have Fallen · Day {day}
            </div>
            <h2 className="text-lg font-bold text-rose-50 truncate">{profile.name} Has Died</h2>
            <p className="text-[11px] text-rose-200/80 truncate">
              {cause} · {locationTitle}
            </p>
          </div>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl border border-rose-500/20 bg-zinc-950/75 p-4 text-[13px] leading-relaxed text-slate-200/95 italic">
            {loading ? (
              <div className="flex items-center gap-2 text-xs text-rose-300/80 not-italic">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Writing {profile.name}&apos;s final moments...
              </div>
            ) : (
              eulogy
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              Your body &amp; carried gear remain in <strong className="text-slate-200">{locationTitle}</strong> for recovery.
            </span>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onRespawn}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-lg transition"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Create New Survivor (Spawn at Start)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
