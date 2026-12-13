import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Dices,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Shuffle,
  Target,
  UserPlus,
  Wand2,
} from 'lucide-react';
import { PLAYER_COLORS } from '../data/presets';
import { playSoundEffect } from '../services/audio/sfx';
import { generateCharacterBioFromIdea } from '../services/llm/autoFill';
import { createSweetSpot, simulateDiceToRest } from '../services/rpg/dicePhysics';
import {
  DICE_PRESETS,
  evaluateDiceOutcome,
  generateRollSeed,
  getDiceSpec,
} from '../services/rpg/mechanics';
import { resolveWorldRuleset } from '../services/rpg/ruleset';
import { parseWishList, resolveWishLoadout } from '../services/rpg/wishRoll';
import { useRpgStore } from '../store/useRpgStore';
import type {
  DicePresetId,
  DiceSweetSpot,
  DiceThrowVector,
  WishRollMode,
  WishRollOutcome,
} from '../types/rpg';
import { AvatarBadge } from './AvatarBadge';
import { AutoTextarea } from './AutoTextarea';
import { ClankerBuddyLogo } from './ClankerBuddyLogo';
import { DiceTrayCanvas, type DiceTrayPlaybackSpec } from './DiceTrayCanvas';

export function SessionCharacterModal() {
  const roomId = useRpgStore((s) => s.roomId);
  const role = useRpgStore((s) => s.role);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const soundEnabled = useRpgStore((s) => s.soundEnabled);
  const activeAccount = useRpgStore((s) =>
    s.activeAccountId ? s.accounts.find((a) => a.id === s.activeAccountId) ?? null : null
  );
  const participants = useRpgStore((s) => s.participants);
  const world = useRpgStore((s) => s.world);
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const completeSessionCharacter = useRpgStore((s) => s.completeSessionCharacter);
  const leaveRoom = useRpgStore((s) => s.leaveRoom);
  const pushToast = useRpgStore((s) => s.pushToast);

  const accountId = activeAccount?.id || selfPeerId;
  const existingProfile = accountId ? participants[accountId] : undefined;

  const isSeatedInRoom = Boolean(
    roomId && world && role && accountId && (role === 'host' || selfPeerId)
  );
  const needsSessionCharacter = Boolean(
    isSeatedInRoom &&
      existingProfile &&
      existingProfile.gear.length === 0 &&
      existingProfile.abilities.length === 0
  );

  const ruleset = useMemo(
    () => (world ? resolveWorldRuleset(world) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roomId, world?.title, world?.setting, world?.location]
  );

  const [charName, setCharName] = useState('');
  const [persona, setPersona] = useState('');
  const [bioSeed, setBioSeed] = useState('');
  const [bioBusy, setBioBusy] = useState(false);
  const [bioTakes, setBioTakes] = useState(0);
  const [wishMode, setWishMode] = useState<WishRollMode>('refinement');
  const [wishText, setWishText] = useState('');
  const [diceId, setDiceId] = useState<DicePresetId>('2d6');
  const [diceCount, setDiceCount] = useState<number>(2);
  const [calledNumber, setCalledNumber] = useState<number>(7);
  const [aimSweetSpot, setAimSweetSpot] = useState<DiceSweetSpot>(() => createSweetSpot(2026));
  const [outcome, setOutcome] = useState<WishRollOutcome | null>(null);
  const [playbackSpec, setPlaybackSpec] = useState<DiceTrayPlaybackSpec | null>(null);
  const [rollSettled, setRollSettled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!needsSessionCharacter || !world) return;
    const defaultDice = world.dicePreset || '2d6';
    const spec = getDiceSpec(defaultDice);
    setDiceId(defaultDice);
    setDiceCount(spec.count);
    setCalledNumber(Math.round((spec.min + spec.max) / 2));
    setAimSweetSpot(createSweetSpot(generateRollSeed()));
    setCharName('');
    setPersona('');
    setWishText('');
    setOutcome(null);
    setPlaybackSpec(null);
    setRollSettled(false);
    setError(null);
  }, [needsSessionCharacter, roomId]);

  const activeSpec = useMemo(() => getDiceSpec(diceId, diceCount), [diceId, diceCount]);

  const handleSelectDice = (next: DicePresetId) => {
    const sp = getDiceSpec(next);
    setDiceId(next);
    setDiceCount(sp.count);
    setCalledNumber(Math.round((sp.min + sp.max) / 2));
  };

  const handleAdjustCount = (delta: number) => {
    const next = Math.max(1, Math.min(6, diceCount + delta));
    setDiceCount(next);
    const sp = getDiceSpec(diceId, next);
    setCalledNumber((prev) =>
      prev < sp.min || prev > sp.max ? Math.round((sp.min + sp.max) / 2) : prev
    );
  };

  const handleAutoBio = async () => {
    if (bioBusy || !ruleset || !world) return;
    setBioBusy(true);
    const nextTake = bioTakes + 1;
    try {
      const res = await generateCharacterBioFromIdea({
        characterName: charName.trim() || activeAccount?.handle || 'Adventurer',
        idea: `${bioSeed.trim() || persona.trim()} (${ruleset.genre} world: ${world.title})`,
        settings: llmSettings,
        variationSeed: nextTake,
      });
      setPersona(res.bio);
      setBioTakes(nextTake);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Bio generation failed',
        description: err instanceof Error ? err.message : 'Try again.',
      });
    } finally {
      setBioBusy(false);
    }
  };

  const handleThrowLoadoutDice = useCallback(
    (vector: DiceThrowVector) => {
      if (!ruleset) return;
      const cleanName = charName.trim();
      if (cleanName.length < 1) {
        setError('Give your character a name for this session before throwing.');
        return;
      }
      setError(null);

      // Run true deterministic 3D physics from player's actual throw vector!
      const seed = generateRollSeed();
      const phys = simulateDiceToRest({
        sides: activeSpec.sides,
        diceCount: activeSpec.count,
        seed,
        sweetSpot: aimSweetSpot,
        throwVector: vector,
      });

      const roll = evaluateDiceOutcome({
        dice: phys.faces,
        diceId,
        sides: activeSpec.sides,
        category: wishMode === 'random' ? 'Random RNG Kit' : 'Loadout Wish Roll',
        calledNumber: wishMode === 'refinement' ? calledNumber : undefined,
        modifiers: phys.precisionHit ? [{ label: 'Precision Toss', value: 1 }] : [],
        precisionBonus: phys.precisionHit,
      });

      const resolved = resolveWishLoadout({
        mode: wishMode,
        wishText,
        ruleset,
        persona,
        diceId,
        calledNumber: wishMode === 'refinement' ? calledNumber : undefined,
        throwVector: vector,
        preResolvedRoll: roll,
        preResolvedSeed: seed,
      });

      setOutcome(resolved);
      setRollSettled(false);
      setPlaybackSpec({
        id: `session-roll-${seed}`,
        sides: activeSpec.sides,
        diceCount: activeSpec.count,
        targetFaces: phys.faces,
        seed,
        sweetSpot: aimSweetSpot,
        throwVector: vector,
        accentColor: activeAccount?.color || '#f59e0b',
        highlightCrit: roll.band === 'crit',
      });
    },
    [
      ruleset,
      charName,
      activeSpec,
      aimSweetSpot,
      diceId,
      wishMode,
      calledNumber,
      wishText,
      persona,
      activeAccount?.color,
    ]
  );

  const handleSettled = useCallback(() => {
    setRollSettled(true);
    if (outcome) {
      const b = outcome.roll.band;
      playSoundEffect(
        b === 'crit' ? 'dice_crit' : b === 'miss' ? 'dice_miss' : 'dice_hit',
        soundEnabled
      );
    }
  }, [outcome, soundEnabled]);

  if (!needsSessionCharacter || !ruleset || !world || !existingProfile) return null;

  const parsedWishes = parseWishList(wishText);
  const rangeNums = Array.from(
    { length: activeSpec.max - activeSpec.min + 1 },
    (_, i) => activeSpec.min + i
  );
  const diceNotation = `${activeSpec.count}d${activeSpec.sides}`;

  const handleEnterSession = () => {
    const cleanName = charName.trim();
    if (!cleanName || !outcome) return;
    completeSessionCharacter({
      name: cleanName,
      persona: persona.trim(),
      gear: outcome.grantedGear,
      abilities: outcome.grantedAbilities,
      wishSummary: outcome.summary,
    });
  };

  const wishPlaceholder =
    ruleset.genre === 'fantasy'
      ? 'e.g., healing potion, iron sword, fireball spell (or leave blank)'
      : ruleset.genre === 'scifi'
        ? 'e.g., stim patch, bypass deck, stun sidearm (or leave blank)'
        : 'e.g., food rations, bandages, crowbar, AK-47 (or leave blank)';

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/80 p-3 backdrop-blur-xs sm:p-5">
      <div className="cb-animate-modal flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-zinc-950 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900/60 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <ClankerBuddyLogo size={32} />
            <div>
              <h2 className="text-sm font-bold text-zinc-100">
                Session Character — &ldquo;{world.title}&rdquo;
              </h2>
              <p className="text-[11px] text-zinc-400">
                @{activeAccount?.handle || existingProfile.handle} ·{' '}
                <span className="font-semibold text-amber-300 uppercase">{ruleset.genre}</span> ·
                Resource: <span className="font-semibold text-sky-300">{ruleset.resourceLabel}</span>{' '}
                · {ruleset.magicAllowed ? 'Magic Enabled' : 'No Magic'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void leaveRoom()}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-400 hover:text-zinc-200"
          >
            Back
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* Character Identity for this Campaign */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-zinc-300">
                Session Character Name *
              </label>
              <input
                type="text"
                value={charName}
                onChange={(e) => setCharName(e.target.value)}
                placeholder="Fresh name for this campaign..."
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-300">
                Pools ({ruleset.statLabels.body} / {ruleset.statLabels.mind} /{' '}
                {ruleset.statLabels.craft})
              </label>
              <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2 font-mono text-[11px] text-zinc-300">
                <span>HP 6/6</span>
                <span>·</span>
                <span className="text-sky-300">{ruleset.resourceLabel} 4/4</span>
              </div>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="font-medium text-zinc-300">Role / Concept in This World</label>
              <button
                type="button"
                disabled={bioBusy}
                onClick={() => void handleAutoBio()}
                className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
              >
                {bioBusy ? (
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                ) : bioTakes > 0 ? (
                  <RefreshCw className="h-2.5 w-2.5" />
                ) : (
                  <Wand2 className="h-2.5 w-2.5" />
                )}
                {bioTakes > 0 ? 'Regenerate Bio' : 'AI Auto-Fill Bio'}
              </button>
            </div>
            <AutoTextarea
              minRows={2}
              maxHeightPx={110}
              value={persona}
              onChange={(e) => {
                setPersona(e.target.value);
                setBioSeed(e.target.value);
              }}
              placeholder={`Fresh role/concept for ${world.title} (influences starting skills & gear)`}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
          </div>

          {/* Starter Loadout Mode: Refinement vs Pure RNG + Unified 3D Interactive Dice Tray */}
          <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/45 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-zinc-100">
                Starting Loadout Roll ({diceNotation})
              </span>
              <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                <button
                  type="button"
                  disabled={Boolean(outcome)}
                  onClick={() => setWishMode('refinement')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition disabled:opacity-50 ${
                    wishMode === 'refinement'
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Target className="h-3 w-3" />
                  Refinement (Wish + Call)
                </button>
                <button
                  type="button"
                  disabled={Boolean(outcome)}
                  onClick={() => setWishMode('random')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition disabled:opacity-50 ${
                    wishMode === 'random'
                      ? 'bg-violet-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Shuffle className="h-3 w-3" />
                  Pure RNG Kit
                </button>
              </div>
            </div>

            {!outcome && (
              <>
                {wishMode === 'refinement' ? (
                  <div className="space-y-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-400">
                        What do you want to bring? (up to 4 items — your 3D dice throw decides
                        quality &amp; what lands)
                      </label>
                      <input
                        type="text"
                        value={wishText}
                        onChange={(e) => setWishText(e.target.value)}
                        placeholder={wishPlaceholder}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                      />
                      {parsedWishes.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {parsedWishes.map((w, i) => (
                            <span
                              key={i}
                              className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] text-amber-200"
                            >
                              {w}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-zinc-300">
                        Call natural total ({activeSpec.min}–{activeSpec.max}):
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <div className="inline-flex items-center rounded-md border border-zinc-800 bg-zinc-950 px-1 py-0.5 text-[10px]">
                          <button
                            type="button"
                            disabled={diceCount <= 1}
                            onClick={() => handleAdjustCount(-1)}
                            className="rounded p-0.5 text-zinc-400 hover:text-zinc-100 disabled:opacity-35"
                          >
                            <Minus className="h-2.5 w-2.5" />
                          </button>
                          <span className="px-1.5 font-mono font-bold text-amber-300">
                            {diceCount}×d{activeSpec.sides}
                          </span>
                          <button
                            type="button"
                            disabled={diceCount >= 6}
                            onClick={() => handleAdjustCount(1)}
                            className="rounded p-0.5 text-zinc-400 hover:text-zinc-100 disabled:opacity-35"
                          >
                            <Plus className="h-2.5 w-2.5" />
                          </button>
                        </div>
                        {(['2d6', '3d6', '1d20', '2d10', '1d6'] as DicePresetId[]).map((id) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => handleSelectDice(id)}
                            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                              diceId === id && diceCount === DICE_PRESETS[id].count
                                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                                : 'border-zinc-800 bg-zinc-950 text-zinc-400'
                            }`}
                          >
                            {id}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex max-h-16 flex-wrap gap-1 overflow-y-auto">
                      {rangeNums.map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setCalledNumber(n)}
                          className={`h-7 min-w-[28px] rounded border font-mono text-[11px] font-bold transition ${
                            calledNumber === n
                              ? 'border-sky-400 bg-sky-500 text-zinc-950'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-sky-500/50'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] leading-relaxed text-zinc-400">
                    Pure RNG rolls your 3D dice across the felt for a randomized{' '}
                    <strong className="text-zinc-200">{ruleset.genre}</strong> loadout — land inside
                    the Sweet Spot for +1 Precision!
                  </p>
                )}
              </>
            )}

            {/* Unified Interactive 3D Physics Dice Tray (Drag & Flick directly!) */}
            <DiceTrayCanvas
              mode={playbackSpec ? 'playback' : 'aim'}
              sides={activeSpec.sides}
              diceCount={activeSpec.count}
              sweetSpot={aimSweetSpot}
              accentColor={activeAccount?.color || '#f59e0b'}
              soundEnabled={soundEnabled}
              playback={playbackSpec}
              onThrow={handleThrowLoadoutDice}
              onSettled={handleSettled}
            />

            {!outcome && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-400">
                  One fair roll per session character — grab &amp; flick the dice above, or Quick Toss:
                </span>
                <button
                  type="button"
                  onClick={() =>
                    handleThrowLoadoutDice({
                      startX: 0.18 + Math.random() * 0.1,
                      startY: 0.62 + Math.random() * 0.14,
                      vx: 1.5 + Math.random() * 0.5,
                      vy: -0.95 - Math.random() * 0.45,
                      spin: (Math.random() > 0.5 ? 1 : -1) * (15 + Math.random() * 7),
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25"
                >
                  <Dices className="h-3.5 w-3.5 text-amber-400" />
                  Quick Toss {diceNotation}
                </button>
              </div>
            )}

            {outcome && rollSettled && (
              <div className="cb-animate-card space-y-1.5 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-200">{outcome.summary}</span>
                  <span className="font-mono text-[11px] font-bold text-amber-300">
                    [{outcome.roll.dice.join('+')}]{' '}
                    {outcome.roll.precisionBonus ? '+1 Precision ' : ''}= {outcome.roll.total} ·{' '}
                    {outcome.roll.label}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {outcome.grantedGear.map((g) => (
                    <span
                      key={g.id}
                      className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-amber-200"
                    >
                      {g.name}
                      {g.uses !== undefined ? ` (×${g.uses})` : g.bonus ? ` (+${g.bonus})` : ''}
                    </span>
                  ))}
                  {outcome.grantedAbilities.map((a) => (
                    <span
                      key={a.id}
                      className="rounded bg-violet-950/70 px-2 py-0.5 font-mono text-[10px] text-violet-200"
                    >
                      {a.name} ({a.cost} {ruleset.resourceLabel})
                    </span>
                  ))}
                </div>
                {outcome.rejectedNotes.length > 0 && (
                  <div className="text-[10px] text-amber-300/90">
                    {outcome.rejectedNotes.join(' · ')}
                  </div>
                )}
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/35 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-900/40 px-5 py-3">
          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
            <AvatarBadge
              name={charName || activeAccount?.handle || 'P'}
              color={activeAccount?.color || PLAYER_COLORS[0]}
              avatarDataUrl={activeAccount?.avatarDataUrl}
              size="xs"
            />
            <span>
              {outcome && rollSettled
                ? 'Loadout locked — ready to enter!'
                : 'Flick the 3D dice on the felt to lock your starting loadout'}
            </span>
          </div>
          <button
            type="button"
            disabled={!outcome || !rollSettled || !charName.trim()}
            onClick={handleEnterSession}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Enter {world.title}
          </button>
        </div>
      </div>
    </div>
  );
}
