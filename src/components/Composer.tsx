import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Backpack,
  ChevronDown,
  Dices,
  Heart,
  Loader2,
  MessageSquare,
  PenLine,
  Send,
  ShieldCheck,
  Sparkles,
  Swords,
  Target,
} from 'lucide-react';
import { judgePreRollAction } from '../services/decision/client';
import { getDaylightPhase } from '../services/sim/clock';
import { getPlayerNode, hasActiveLightInRoom } from '../services/sim/worldGraph';
import { getNpcDisplayNameForActor } from '../services/sim/socialFeelings';
import { inspectActionCapabilities } from '../services/rpg/loadout';
import { assessActionRisk, getDiceSpec } from '../services/rpg/mechanics';
import { resolveWorldRuleset } from '../services/rpg/ruleset';
import { buildAtSuggestions, resolveTurnIntent } from '../services/rpg/targetResolver';
import {
  computeFreeformTurnTracker,
  getActiveAccount,
  useRpgStore,
} from '../store/useRpgStore';
import { AutoTextarea } from './AutoTextarea';

type IcKind = 'action' | 'dialogue';

interface ComposerProps {
  onOpenOoc?: () => void;
}

export function Composer(_props: ComposerProps) {
  const entries = useRpgStore((s) => s.entries);
  const participants = useRpgStore((s) => s.participants);
  const onlineAccountIds = useRpgStore((s) => s.onlineAccountIds);
  const connectedPeerIds = useRpgStore((s) => s.connectedPeerIds);
  const activeAccount = useRpgStore(getActiveAccount);
  const world = useRpgStore((s) => s.world);
  const decisionSettings = useRpgStore((s) => s.decisionSettings);
  const role = useRpgStore((s) => s.role);
  const synced = useRpgStore((s) => s.synced);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const activeDiceEvent = useRpgStore((s) => s.activeDiceEvent);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const openRollTray = useRpgStore((s) => s.openRollTray);
  const triggerGm = useRpgStore((s) => s.triggerGm);
  const setTyping = useRpgStore((s) => s.setTyping);

  const [kind, setKind] = useState<IcKind>('action');
  const [text, setText] = useState('');
  const [forceRoll, setForceRoll] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [selectedAbilityId, setSelectedAbilityId] = useState<string | null>(null);
  const [selectedTarget, setSelectedTarget] = useState<{
    label: string;
    accountId?: string;
  } | null>(null);
  const [judging, setJudging] = useState(false);
  const [composerMinimized, setComposerMinimized] = useState(false);
  const [shelfExpanded, setShelfExpanded] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const diceRolling = Boolean(activeDiceEvent);
  const disconnectedGuest = role === 'guest' && (!synced || connectedPeerIds.length === 0);
  const myAccountId = activeAccount?.id;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;
  const ruleset = world ? resolveWorldRuleset(world) : null;
  const activeDiceId = world?.dicePreset || '2d6';
  const activeScenePhase = world?.scene?.phase || 'standard';
  const isDowned = Boolean(
    myProfile && (myProfile.hp <= 0 || myProfile.condition.toLowerCase() === 'downed')
  );

  // Clear the draft cleanly once our thrown dice broadcast begins
  useEffect(() => {
    if (activeDiceEvent && myAccountId && activeDiceEvent.actorAccountId === myAccountId) {
      setText('');
      setForceRoll(false);
      setSelectedItemId(null);
      setSelectedAbilityId(null);
      setSelectedTarget(null);
      setTyping(false, 'ic');
    }
  }, [activeDiceEvent, myAccountId, setTyping]);

  // Clear selected item/ability if it was consumed or is no longer owned
  useEffect(() => {
    if (selectedItemId && !myProfile?.gear.some((g) => g.id === selectedItemId && (g.uses === undefined || g.uses > 0))) {
      setSelectedItemId(null);
    }
    if (selectedAbilityId && !myProfile?.abilities.some((a) => a.id === selectedAbilityId && a.cost <= (myProfile?.energy ?? 0))) {
      setSelectedAbilityId(null);
    }
  }, [myProfile, selectedItemId, selectedAbilityId]);

  const maxChars = world?.maxTurnChars ?? 350;
  const overCharCap = maxChars > 0 && text.trim().length > maxChars;

  const icLocked = disconnectedGuest || diceRolling;

  const freeformTracker = computeFreeformTurnTracker(entries, participants, onlineAccountIds);

  const riskPreview = useMemo(
    () => assessActionRisk(kind, text, { forceRoll }),
    [kind, text, forceRoll]
  );

  const capabilityPreview = useMemo(() => {
    if (!myProfile || !world) return null;
    return inspectActionCapabilities({
      content: text,
      player: myProfile,
      world,
      usedItemId: selectedItemId ?? undefined,
      usedAbilityId: selectedAbilityId ?? undefined,
    });
  }, [text, myProfile, world, selectedItemId, selectedAbilityId]);

  const effectiveNeedsRoll =
    capabilityPreview?.status === 'no_magic' ||
    capabilityPreview?.status === 'unowned_improvised' ||
    forceRoll ||
    riskPreview.requiresRoll;

  const effectiveDiceId = activeDiceId;
  const baseDiceSpec = getDiceSpec(effectiveDiceId);
  const currentRoomForDice = world?.campaignMap ? getPlayerNode(world.campaignMap, myProfile) : null;
  const roomLightStatus = hasActiveLightInRoom(
    participants,
    currentRoomForDice ?? null,
    getDaylightPhase(world?.clock)
  );
  const isPitchDarkPreview = roomLightStatus.isDark && !roomLightStatus.hasLight;
  const effectiveDiceCount = Math.min(6, baseDiceSpec.count + (isPitchDarkPreview ? 1 : 0));
  const effectiveDiceNotation = effectiveDiceCount === 1 ? '1 Die' : `${effectiveDiceCount} Dice`;
  const effectiveCategory =
    riskPreview.category ||
    capabilityPreview?.linkedAbility?.category ||
    'Check';

  const targetOptions = useMemo(() => {
    const opts: { key: string; label: string; accountId?: string; kind: 'ally' | 'entity' }[] = [];
    const curNodeId = myProfile?.currentNodeId || world?.campaignMap?.activeNodeId;
    for (const p of Object.values(participants)) {
      if (p.accountId === myAccountId) continue;
      if (onlineAccountIds.includes(p.accountId)) {
        opts.push({
          key: `ally-${p.accountId}`,
          label: p.hp <= 0 ? `Revive ${p.name}` : p.name,
          accountId: p.accountId,
          kind: 'ally',
        });
      }
    }
    for (const npc of (world?.npcs ?? []).filter((n) => n.currentNodeId === curNodeId)) {
      opts.push({
        key: `npc-${npc.id}`,
        label: npc.name,
        kind: 'entity',
      });
    }
    const curNode = world?.campaignMap?.nodes.find((n) => n.id === curNodeId);
    for (const enemy of (curNode?.enemies ?? []).filter((e) => !e.defeated)) {
      opts.push({
        key: `en-${enemy.id}`,
        label: enemy.name,
        kind: 'entity',
      });
    }
    for (const ent of world?.scene?.entities ?? []) {
      if (!opts.some((o) => o.label.toLowerCase() === ent.name.toLowerCase())) {
        opts.push({
          key: `ent-${ent.id}`,
          label: ent.name,
          kind: 'entity',
        });
      }
    }
    return opts;
  }, [participants, myAccountId, onlineAccountIds, world?.scene?.entities, world?.npcs, world?.campaignMap, myProfile?.currentNodeId]);

  const atMatch = /(?:^|\s)@((?:walk|search|scavenge|inspect)(?:\s+[^@]*)?|[^\s@]*)$/i.exec(text);
  const atSuggestions = useMemo(() => {
    if (!atMatch || icLocked) return [];
    return buildAtSuggestions({
      query: atMatch[1] || '',
      map: world?.campaignMap,
      actor: myProfile,
      participants,
      npcs: world?.npcs,
    });
  }, [atMatch?.[1], icLocked, world?.campaignMap, myProfile, participants, world?.npcs]);

  const resolvedIntentPreview = useMemo(
    () =>
      resolveTurnIntent({
        kind,
        text,
        explicitTargetLabel: selectedTarget?.label,
        explicitTargetAccountId: selectedTarget?.accountId,
        map: world?.campaignMap,
        actor: myProfile,
        participants,
        npcs: world?.npcs,
        inCombat: Boolean(world?.combat?.active),
      }),
    [kind, text, selectedTarget, world?.campaignMap, world?.npcs, world?.combat?.active, myProfile, participants]
  );

  const notifyTyping = () => {
    setTyping(true, 'ic');
    if (typingTimerRef.current) {
      window.clearTimeout(typingTimerRef.current);
    }
    typingTimerRef.current = window.setTimeout(() => {
      setTyping(false, 'ic');
    }, 2400);
  };

  const handleSubmit = async () => {
    const clean = text.trim();
    if (!clean || icLocked || overCharCap || judging) return;
    if (clean.toLowerCase() === '/gm') {
      submitEntry(kind, clean);
      setText('');
      return;
    }

    // Unified smart intent & target resolution (`@walk <place>`, natural-language travel, and smart actor/object targeting)
    const intent = resolveTurnIntent({
      kind,
      text: clean,
      explicitTargetLabel: selectedTarget?.label,
      explicitTargetAccountId: selectedTarget?.accountId,
      map: world?.campaignMap,
      actor: myProfile,
      participants,
      npcs: world?.npcs,
      inCombat: Boolean(world?.combat?.active),
    });

    const finalTargetLabel = selectedTarget?.label || intent.targetLabel;
    const finalTargetAccountId = selectedTarget?.accountId || intent.targetAccountId;

    if (world) {
      setJudging(true);
      try {
        const linkedItem = selectedItemId
          ? myProfile?.gear.find((g) => g.id === selectedItemId) ?? null
          : null;
        const linkedAbility = selectedAbilityId
          ? myProfile?.abilities.find((a) => a.id === selectedAbilityId) ?? null
          : null;
        const judgment = await judgePreRollAction({
          world,
          player: myProfile ?? null,
          kind,
          content: clean,
          forceRoll,
          selectedChoice: null,
          linkedItem,
          linkedAbility,
          settings: decisionSettings,
        });

        if (judgment.requiresRoll) {
          openRollTray({
            kind,
            content: clean,
            category: judgment.category,
            forceRoll: forceRoll || true,
            diceId: judgment.diceId,
            diceCount: judgment.diceCount,
            missConsequence: judgment.missConsequence,
            semanticHarmHint: judgment.semanticHarmHint,
            semanticActionIntent: judgment.semanticActionIntent,
            usedItemId: selectedItemId ?? undefined,
            usedAbilityId: selectedAbilityId ?? undefined,
            targetLabel: finalTargetLabel,
            targetAccountId: finalTargetAccountId,
          });
          return;
        }
        submitEntry(kind, clean, {
          forceRoll: false,
          semanticHarmHint: judgment.semanticHarmHint,
          semanticActionIntent: judgment.semanticActionIntent,
          usedItemId: selectedItemId ?? undefined,
          usedAbilityId: selectedAbilityId ?? undefined,
          targetLabel: finalTargetLabel,
          targetAccountId: finalTargetAccountId,
        });
        setText('');
        setForceRoll(false);
        setSelectedItemId(null);
        setSelectedAbilityId(null);
        setSelectedTarget(null);
        return;
      } finally {
        setJudging(false);
      }
    } else if (effectiveNeedsRoll) {
      openRollTray({
        kind,
        content: clean,
        category: effectiveCategory,
        forceRoll,
        diceId: effectiveDiceId,
        diceCount: effectiveDiceCount,
        usedItemId: selectedItemId ?? undefined,
        usedAbilityId: selectedAbilityId ?? undefined,
        targetLabel: finalTargetLabel,
        targetAccountId: finalTargetAccountId,
      });
      return;
    }

    submitEntry(kind, clean, {
      forceRoll: false,
      usedItemId: selectedItemId ?? undefined,
      usedAbilityId: selectedAbilityId ?? undefined,
      targetLabel: finalTargetLabel,
      targetAccountId: finalTargetAccountId,
    });
    setText('');
    setForceRoll(false);
    setSelectedItemId(null);
    setSelectedAbilityId(null);
    setSelectedTarget(null);
    setTyping(false, 'ic');
  };

  const placeholder =
    kind === 'action'
      ? 'Describe what your character tries to do... (auto-rolls dice on risky moves)'
      : 'Speak in character...';

  if (composerMinimized) {
    return (
      <div className="pointer-events-none shrink-0 bg-transparent px-3 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-1">
        <div className="pointer-events-auto mx-auto flex max-w-6xl justify-end">
          <button
            type="button"
            onClick={() => setComposerMinimized(false)}
            className="inline-flex items-center gap-2 rounded-full border border-amber-500/50 bg-zinc-950/95 px-4 py-2 text-xs font-semibold text-amber-200 shadow-xl backdrop-blur-md transition hover:border-amber-400 hover:bg-zinc-900"
          >
            <PenLine className="h-3.5 w-3.5 text-amber-400" />
            <span>Act / Say</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none shrink-0 bg-transparent px-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-1 sm:px-3.5">
      <div className="pointer-events-auto mx-auto max-w-6xl space-y-1.5">
        {/* Special Round Beat Banner (Loot Round, Bonus Round, Breather, Ambush, Climax) */}
            {!disconnectedGuest && activeScenePhase !== 'standard' && world?.scene?.phaseNote && (
              <div
                className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug ${
                  activeScenePhase === 'loot_round'
                    ? 'border-amber-500/40 bg-amber-950/35 text-amber-200'
                    : activeScenePhase === 'bonus_round'
                      ? 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
                      : activeScenePhase === 'breather'
                        ? 'border-sky-500/40 bg-sky-950/35 text-sky-200'
                        : activeScenePhase === 'climax'
                          ? 'border-violet-500/45 bg-violet-950/35 text-violet-200'
                          : 'border-rose-500/40 bg-rose-950/35 text-rose-200'
                }`}
              >
                <Sparkles className="mt-0.5 h-3 w-3 shrink-0" />
                <span className="shrink-0 font-mono text-[10px] font-bold uppercase">
                  {activeScenePhase.replace('_', ' ')}:
                </span>
                <span className="min-w-0 whitespace-normal break-words">
                  {world.scene.phaseNote}
                </span>
              </div>
            )}

            {/* Downed Warning Banner (0 HP) */}
            {!disconnectedGuest && isDowned && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-500/45 bg-rose-950/85 px-3 py-2 text-xs text-rose-200 shadow-md backdrop-blur-md">
                <Heart className="h-4 w-4 shrink-0 text-rose-400" />
                <span>
                  <strong>You are Downed (0 HP).</strong> Use a healing item/skill on yourself,
                  speak in Dialogue, or <strong>Pass</strong> while a teammate stabilizes you.
                </span>
              </div>
            )}

            {/* Owned Loadout & Target Bar (Collapsible; excludes worn clothing & duplicate HP/Stamina pills) */}
            {!disconnectedGuest && myProfile && ruleset && shelfExpanded && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800/90 bg-zinc-950/92 px-2.5 py-1.5 text-[11px] shadow-md backdrop-blur-md">
                {myProfile.gear
                  .filter((item) => !(item.clothing && item.equipped))
                  .map((item) => {
                  const depleted = item.uses !== undefined && item.uses <= 0;
                  const active = selectedItemId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={icLocked || depleted}
                      onClick={() => setSelectedItemId(active ? null : item.id)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
                        active
                          ? 'border-amber-400/80 bg-amber-500/20 text-amber-100'
                          : 'border-zinc-800 bg-zinc-950/80 text-zinc-300 hover:border-amber-500/40 hover:text-amber-200'
                      }`}
                      title={`Attach ${item.name} (${item.effect}${item.bonus ? ` +${item.bonus}` : ''})`}
                    >
                      <Backpack className="h-3 w-3 text-amber-400" />
                      {item.name}
                      {item.uses !== undefined && (
                        <span className="font-mono text-[9px] text-amber-300">×{item.uses}</span>
                      )}
                    </button>
                  );
                })}

                {myProfile.abilities.map((ab) => {
                  const notEnough = ab.cost > (myProfile.energy ?? 0);
                  const active = selectedAbilityId === ab.id;
                  return (
                    <button
                      key={ab.id}
                      type="button"
                      disabled={icLocked || notEnough}
                      onClick={() => setSelectedAbilityId(active ? null : ab.id)}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-35 ${
                        active
                          ? 'border-violet-400/80 bg-violet-500/25 text-violet-100'
                          : 'border-zinc-800 bg-zinc-950/80 text-zinc-300 hover:border-violet-500/45 hover:text-violet-200'
                      }`}
                      title={
                        notEnough
                          ? `Needs ${ab.cost} ${ruleset.resourceLabel}`
                          : `${ab.name} (${ab.category} +${ab.bonus}, costs ${ab.cost} ${ruleset.resourceLabel})`
                      }
                    >
                      <Sparkles className="h-3 w-3 text-violet-400" />
                      {ab.name}
                      {ab.cost > 0 && (
                        <span className="font-mono text-[9px] text-sky-300">{ab.cost}</span>
                      )}
                    </button>
                  );
                })}

                {targetOptions.length > 0 && (
                  <label className="ml-auto inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950/90 px-1.5 py-0.5 text-[10px] text-zinc-400">
                    <Target className="h-2.5 w-2.5 shrink-0 text-sky-400" />
                    <select
                      disabled={icLocked}
                      value={
                        selectedTarget
                          ? `${selectedTarget.accountId ?? ''}|${selectedTarget.label}`
                          : ''
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) {
                          setSelectedTarget(null);
                          return;
                        }
                        const [acctId, ...rest] = val.split('|');
                        setSelectedTarget({
                          label: rest.join('|'),
                          ...(acctId ? { accountId: acctId } : {}),
                        });
                      }}
                      className="max-w-[155px] bg-transparent text-[10px] font-medium text-zinc-200 focus:outline-none"
                      title="Optional target ally or visible scene object"
                    >
                      <option value="" className="bg-zinc-950">
                        Target: Auto
                      </option>
                      {targetOptions.map((opt) => (
                        <option
                          key={opt.key}
                          value={`${opt.accountId ?? ''}|${opt.label}`}
                          className="bg-zinc-950"
                        >
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            )}

            {/* Free-Text Phantom Claim Warning */}
            {capabilityPreview?.warning && text.trim().length > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/45 bg-amber-950/35 px-3 py-1.5 text-[11px] text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>{capabilityPreview.warning}</span>
              </div>
            )}

            {/* Slim Contextual Quick-Action Strip (NPCs here, Unsearched Spots, Uninspected Feature) */}
            {!icLocked && world && (() => {
              const curNodeId = myProfile?.currentNodeId || world.campaignMap?.activeNodeId;
              const curNode = world.campaignMap?.nodes.find((n) => n.id === curNodeId);
              const roomNpcs = (world.npcs ?? []).filter((n) => n.currentNodeId === curNodeId);
              const unsearchedSpots = (curNode?.spots ?? []).filter((s) => !s.searched).slice(0, 2);
              const firstUninspected = (curNode?.features ?? []).find((f) => !f.inspected);
              const canFallbackScavenge =
                unsearchedSpots.length === 0 &&
                Boolean(curNode && (curNode.scavengeResource ?? 50) > 5 && !world.combat?.active);
              if (
                roomNpcs.length === 0 &&
                unsearchedSpots.length === 0 &&
                !firstUninspected &&
                !canFallbackScavenge
              ) {
                return null;
              }
              return (
                <div className="flex items-center gap-1.5 overflow-x-auto px-0.5 text-[11px] [scrollbar-width:none]">
                  {roomNpcs.slice(0, 2).map((npc) => {
                    const shownNpcName = getNpcDisplayNameForActor(npc, myAccountId || '');
                    return (
                      <button
                        key={`qnpc-${npc.id}`}
                        type="button"
                        onClick={() => {
                          setKind('dialogue');
                          setSelectedTarget({ label: shownNpcName });
                          textareaRef.current?.focus();
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-500/35 bg-sky-950/40 px-2.5 py-0.5 font-medium text-sky-200 transition hover:border-sky-400 hover:bg-sky-900/50"
                        title={`Speak directly to ${shownNpcName} (${npc.role})`}
                      >
                        <span>💬</span>
                        <span>Talk to {shownNpcName}</span>
                      </button>
                    );
                  })}
                  {!world.combat?.active &&
                    unsearchedSpots.map((spot) => (
                      <button
                        key={`qspot-${spot.id}`}
                        type="button"
                        onClick={() => {
                          setKind('action');
                          setText(`@search ${spot.name}`);
                          textareaRef.current?.focus();
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-950/35 px-2.5 py-0.5 font-medium text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-900/45"
                        title={`Autofill @search ${spot.name} (${spot.category})`}
                      >
                        <span>🔎</span>
                        <span>Search {spot.name}</span>
                      </button>
                    ))}
                  {firstUninspected && (
                    <button
                      type="button"
                      onClick={() => {
                        setKind('action');
                        setText(`@inspect ${firstUninspected.name}`);
                        textareaRef.current?.focus();
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/35 bg-amber-950/35 px-2.5 py-0.5 font-medium text-amber-200 transition hover:border-amber-400 hover:bg-amber-900/45"
                      title={`Autofill @inspect ${firstUninspected.name} to uncover exits or clues`}
                    >
                      <span>👁️</span>
                      <span>Inspect {firstUninspected.name}</span>
                    </button>
                  )}
                  {canFallbackScavenge && (
                    <button
                      type="button"
                      onClick={() => {
                        setKind('action');
                        setText('Scavenge this area for supplies');
                        textareaRef.current?.focus();
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-950/35 px-2.5 py-0.5 font-medium text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-900/45"
                    >
                      <span>📦</span>
                      <span>Scavenge Area</span>
                    </button>
                  )}
                </div>
              );
            })()}

            {/* Live @ Command & Entity Autocomplete Popup */}
            {atSuggestions.length > 0 && (
              <div className="max-h-44 overflow-y-auto rounded-xl border border-amber-500/40 bg-zinc-950/96 p-1.5 shadow-2xl backdrop-blur-md">
                <div className="px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-zinc-500">
                  @ Actions, Actors, Objects &amp; Places (click to insert)
                </div>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {atSuggestions.map((sug) => (
                    <button
                      key={sug.id}
                      type="button"
                      onClick={() => {
                        setText((prev) =>
                          prev.replace(/(?:^|\s)@((?:walk|search|scavenge|inspect)(?:\s+[^@]*)?|[^\s@]*)$/i, (m) =>
                            `${m.startsWith(' ') ? ' ' : ''}${sug.insertText}`
                          )
                        );
                        if (sug.targetLabel) {
                          setSelectedTarget({
                            label: sug.targetLabel,
                            ...(sug.targetAccountId ? { accountId: sug.targetAccountId } : {}),
                          });
                        }
                        textareaRef.current?.focus();
                      }}
                      className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/75 px-2.5 py-1.5 text-left text-xs transition hover:border-amber-500/50 hover:bg-zinc-900"
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5 truncate font-semibold text-zinc-100">
                        <span>{sug.emoji}</span>
                        <span className="truncate">{sug.label}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[9px] text-zinc-400">
                        {sug.sublabel}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Solid Floating Action Input Dock over Transparent Stage */}
            <div className="space-y-1.5 rounded-2xl border border-zinc-800/95 bg-zinc-950/94 p-2.5 shadow-xl backdrop-blur-md">
            {/* Mode Switcher + Live Auto-Roll Detector Pill */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setKind('action')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                      kind === 'action'
                        ? 'bg-zinc-800 text-amber-300'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Swords className="h-3.5 w-3.5" />
                    Act
                  </button>
                  <button
                    type="button"
                    onClick={() => setKind('dialogue')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1 font-medium transition ${
                      kind === 'dialogue'
                        ? 'bg-zinc-800 text-sky-300'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Say
                  </button>
                </div>

                {/* Toggleable Loadout Drawer & Hide Composer */}
                <button
                  type="button"
                  onClick={() => setShelfExpanded((v) => !v)}
                  title={shelfExpanded ? 'Hide Loadout & Target bar' : 'Show Loadout & Target bar'}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                    shelfExpanded
                      ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Backpack className="h-3 w-3" />
                  <span className="hidden sm:inline">Loadout</span>
                </button>
                <button
                  type="button"
                  onClick={() => setComposerMinimized(true)}
                  title="Hide input box for full-screen reading"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Hide</span>
                </button>

                {/* Live Travel / Smart Target / Roll Preview Pill */}
                {resolvedIntentPreview.travelTargetTitle ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/45 bg-emerald-950/45 px-2.5 py-0.5 text-xs font-medium text-emerald-200">
                    👣 Walk path → {resolvedIntentPreview.travelTargetTitle} (no roll)
                  </span>
                ) : (
                  <>
                    {resolvedIntentPreview.targetLabel && !selectedTarget && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-950/40 px-2 py-0.5 text-[11px] font-medium text-sky-200">
                        <Target className="h-3 w-3 text-sky-400" />
                        {kind === 'dialogue' ? 'Speaking to' : 'Target'}: {resolvedIntentPreview.targetLabel}
                      </span>
                    )}
                    {text.trim().length > 0 &&
                      (effectiveNeedsRoll ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-full border border-rose-500/45 bg-rose-950/45 px-2.5 py-0.5 text-xs font-medium text-rose-200"
                          title="Opens the 3D interactive physics dice tray"
                        >
                          <Dices className="h-3.5 w-3.5 text-rose-400" />
                          {`${effectiveDiceNotation} · ${effectiveCategory}`}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-xs text-zinc-300">
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400/80" />
                          {riskPreview.reason}
                        </span>
                      ))}
                  </>
                )}

              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                {maxChars > 0 && (
                  <span
                    className={`font-mono text-xs ${
                      overCharCap ? 'font-semibold text-rose-400' : 'text-zinc-500'
                    }`}
                  >
                    {text.trim().length}/{maxChars}
                  </span>
                )}

                {world?.triggerMode === 'all_acted' && freeformTracker.totalPlayers > 1 && (
                  <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs">
                    {freeformTracker.waitingNames.length > 0
                      ? `Waiting on: ${freeformTracker.waitingNames.join(', ')}`
                      : 'All players acted'}
                  </span>
                )}
                <button
                  type="button"
                  disabled={aiBusy || disconnectedGuest}
                  onClick={() => void triggerGm('respond')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                  title="Ask the AI Game Master to narrate the next scene"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Ask GM
                </button>
              </div>
            </div>

            {/* Textarea + Submit */}
            <div className="flex items-end gap-2">
              <AutoTextarea
                ref={textareaRef}
                minRows={1}
                maxHeightPx={140}
                value={text}
                disabled={icLocked}
                onChange={(e) => {
                  setText(e.target.value);
                  notifyTyping();
                }}
                onBlur={() => setTyping(false, 'ic')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSubmit();
                  }
                }}
                placeholder={
                  disconnectedGuest ? 'Waiting for Host connection to sync...' : placeholder
                }
                className={`min-h-[44px] flex-1 rounded-xl border bg-zinc-900/90 px-3.5 py-2 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:opacity-50 ${
                  overCharCap
                    ? 'border-rose-500/70 focus:border-rose-500'
                    : effectiveNeedsRoll
                      ? 'border-rose-500/45 focus:border-rose-400'
                      : 'border-zinc-700/80 focus:border-amber-500/70'
                }`}
              />
              <button
                type="button"
                disabled={icLocked || !text.trim() || overCharCap || judging}
                onClick={() => void handleSubmit()}
                className={`inline-flex h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  effectiveNeedsRoll
                    ? 'bg-rose-500 text-zinc-950 hover:bg-rose-400'
                    : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
                }`}
              >
                {judging ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : effectiveNeedsRoll ? (
                  <Dices className="h-4 w-4" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {judging ? 'Judging...' : effectiveNeedsRoll ? `Throw ${effectiveDiceNotation}` : 'Send'}
              </button>
            </div>
            </div>
      </div>
    </div>
  );
}
