import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Backpack,
  ChevronDown,
  ChevronUp,
  Dices,
  Heart,
  Loader2,
  Lock,
  MessageCircle,
  MessageSquare,
  PenLine,
  Send,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Swords,
  Target,
  Zap,
} from 'lucide-react';
import { judgePreRollAction } from '../services/decision/client';
import { getAvailableNextNodes } from '../services/rpg/campaignMap';
import { getFogSafeNodeDisplay, getPlayerNode } from '../services/sim/worldGraph';
import { inspectActionCapabilities } from '../services/rpg/loadout';
import { assessActionRisk, getDiceSpec } from '../services/rpg/mechanics';
import { resolveWorldRuleset } from '../services/rpg/ruleset';
import { buildAtSuggestions, resolveTurnIntent } from '../services/rpg/targetResolver';
import {
  computeFreeformTurnTracker,
  getActiveAccount,
  useRpgStore,
} from '../store/useRpgStore';
import type { SuggestedChoice } from '../types/rpg';
import { AutoTextarea } from './AutoTextarea';
import { getNodeKindStyle, NodeKindIcon } from './sidebar/SectorMapView';

type IcKind = 'action' | 'dialogue';

interface ComposerProps {
  onOpenOoc: () => void;
}

export function Composer({ onOpenOoc }: ComposerProps) {
  const entries = useRpgStore((s) => s.entries);
  const participants = useRpgStore((s) => s.participants);
  const onlineAccountIds = useRpgStore((s) => s.onlineAccountIds);
  const connectedPeerIds = useRpgStore((s) => s.connectedPeerIds);
  const activeAccount = useRpgStore(getActiveAccount);
  const world = useRpgStore((s) => s.world);
  const decisionSettings = useRpgStore((s) => s.decisionSettings);
  const roundState = useRpgStore((s) => s.roundState);
  const role = useRpgStore((s) => s.role);
  const synced = useRpgStore((s) => s.synced);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const activeDiceEvent = useRpgStore((s) => s.activeDiceEvent);
  const typingPeers = useRpgStore((s) => s.typingPeers);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const openRollTray = useRpgStore((s) => s.openRollTray);
  const triggerGm = useRpgStore((s) => s.triggerGm);
  const travelToMapNode = useRpgStore((s) => s.travelToMapNode);
  const voteForMapNode = useRpgStore((s) => s.voteForMapNode);
  const inspectRoomAction = useRpgStore((s) => s.inspectRoomAction);
  const scavengeRoomAction = useRpgStore((s) => s.scavengeRoomAction);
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
  const [openPlaceholder, setOpenPlaceholder] = useState<string | null>(null);
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [choicesExpanded, setChoicesExpanded] = useState(false);
  const [judging, setJudging] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const diceRolling = Boolean(activeDiceEvent);
  const disconnectedGuest = role === 'guest' && (!synced || connectedPeerIds.length === 0);
  const isRoundRobin = world?.gameMode === 'round_robin';
  const myAccountId = activeAccount?.id;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;
  const ruleset = world ? resolveWorldRuleset(world) : null;
  const activeDiceId = world?.dicePreset || '2d6';
  const activeScenePhase = world?.scene?.phase || 'standard';
  const availableNextNodes = useMemo(
    () => getAvailableNextNodes(world?.campaignMap),
    [world?.campaignMap]
  );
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
      setSelectedChoiceId(null);
      setOpenPlaceholder(null);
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

  const isMyTurnInRoundRobin =
    !isRoundRobin ||
    (roundState.phase === 'collecting' &&
      (!roundState.activeTurnAccountId || roundState.activeTurnAccountId === myAccountId));

  const waitingOnName =
    isRoundRobin && roundState.activeTurnAccountId
      ? participants[roundState.activeTurnAccountId]?.name || 'another player'
      : null;

  const waitingOnIsWriting =
    isRoundRobin &&
    Boolean(
      roundState.activeTurnAccountId && typingPeers[roundState.activeTurnAccountId]
    );

  const maxChars = world?.maxTurnChars ?? 350;
  const overCharCap = maxChars > 0 && text.trim().length > maxChars;

  const icLocked =
    disconnectedGuest ||
    diceRolling ||
    (isRoundRobin && (roundState.phase === 'resolving' || aiBusy || !isMyTurnInRoundRobin));

  const freeformTracker = computeFreeformTurnTracker(entries, participants, onlineAccountIds);

  // Pull the 3 recommended choices from the most recent GM situation entry
  const latestChoices = useMemo<SuggestedChoice[]>(() => {
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i].kind === 'gm' && entries[i].choices && entries[i].choices!.length > 0) {
        return entries[i].choices!;
      }
    }
    return [];
  }, [entries]);

  const selectedChoice = useMemo(
    () => (selectedChoiceId ? latestChoices.find((c) => c.id === selectedChoiceId) ?? null : null),
    [selectedChoiceId, latestChoices]
  );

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

  const choiceDirectedRoll = Boolean(
    selectedChoice && !selectedChoice.openEnded && selectedChoice.llmDirected && kind === 'action'
  );
  const effectiveNeedsRoll =
    capabilityPreview?.status === 'no_magic' ||
    capabilityPreview?.status === 'unowned_improvised' ||
    forceRoll ||
    (choiceDirectedRoll ? selectedChoice!.autoRoll : riskPreview.requiresRoll);

  const effectiveDiceId = selectedChoice?.diceId || activeDiceId;
  const baseDiceSpec = getDiceSpec(effectiveDiceId, selectedChoice?.diceCount);
  const effectiveDiceCount = selectedChoice?.diceCount ?? baseDiceSpec.count;
  const effectiveDiceNotation = effectiveDiceCount === 1 ? '1 Die' : `${effectiveDiceCount} Dice`;
  const effectiveCategory =
    selectedChoice?.rollCategory ||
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

  const atMatch = /(?:^|\s)@([^\s@]*)$/.exec(text);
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

    if (intent.travelTargetNodeId) {
      travelToMapNode(intent.travelTargetNodeId);
      setText('');
      setForceRoll(false);
      setSelectedChoiceId(null);
      setTyping(false, 'ic');
      return;
    }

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
          selectedChoice,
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
            usedItemId: selectedItemId ?? undefined,
            usedAbilityId: selectedAbilityId ?? undefined,
            targetLabel: finalTargetLabel,
            targetAccountId: finalTargetAccountId,
          });
          return;
        }
      } finally {
        setJudging(false);
      }
    } else if (effectiveNeedsRoll) {
      openRollTray({
        kind,
        content: clean,
        category: effectiveCategory,
        forceRoll: forceRoll || Boolean(choiceDirectedRoll && selectedChoice?.autoRoll),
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
    setSelectedChoiceId(null);
    setOpenPlaceholder(null);
    setTyping(false, 'ic');
  };

  const handlePass = () => {
    if (icLocked) return;
    submitEntry('pass', 'Holds position and observes.');
    setText('');
    setForceRoll(false);
    setSelectedChoiceId(null);
    setOpenPlaceholder(null);
    setTyping(false, 'ic');
  };

  const handlePickChoice = (choice: SuggestedChoice) => {
    if (icLocked) return;
    setKind('action');
    setSelectedChoiceId(choice.id);

    if (choice.openEnded) {
      setText('');
      setOpenPlaceholder(choice.text);
    } else {
      setText(choice.text);
      setOpenPlaceholder(null);
    }

    window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 0);
  };

  const placeholder = openPlaceholder
    ? `Open-ended: ${openPlaceholder}`
    : kind === 'action'
      ? 'Describe what your character tries to do... (auto-rolls dice on risky moves)'
      : 'Speak in character...';

  return (
    <div className="pointer-events-none shrink-0 bg-transparent px-3.5 pb-2.5 pt-1">
      <div className="pointer-events-auto mx-auto max-w-5xl space-y-1.5">
        {isRoundRobin &&
        !disconnectedGuest &&
        (roundState.phase === 'resolving' || !isMyTurnInRoundRobin) ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/92 px-4 py-3 text-sm text-zinc-200 shadow-lg backdrop-blur-md">
            <div className="flex items-center gap-2.5">
              {waitingOnIsWriting ? (
                <PenLine className="h-4 w-4 shrink-0 animate-pulse text-amber-400" />
              ) : (
                <Lock className="h-4 w-4 shrink-0 text-amber-400" />
              )}
              <span>
                {roundState.phase === 'resolving' || aiBusy ? (
                  <>
                    <strong className="text-amber-200">
                      Resolving Round {roundState.roundNumber}
                    </strong>{' '}
                    — Waiting for the Game Master to narrate the outcome.
                  </>
                ) : waitingOnIsWriting ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span>
                      <strong className="text-amber-200">{waitingOnName}</strong> is writing their
                      turn in Round {roundState.roundNumber}
                    </span>
                    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                      <span className="h-1 w-1 animate-bounce rounded-full bg-amber-400 [animation-delay:-0.3s]" />
                      <span className="h-1 w-1 animate-bounce rounded-full bg-amber-400 [animation-delay:-0.15s]" />
                      <span className="h-1 w-1 animate-bounce rounded-full bg-amber-400" />
                    </span>
                  </span>
                ) : (
                  <>
                    Waiting for <strong className="text-amber-200">{waitingOnName}</strong> to take
                    their turn in Round {roundState.roundNumber}.
                  </>
                )}
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenOoc}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-950/40 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-950/70"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Chat in OOC
            </button>
          </div>
        ) : (
          <>
            {/* JRPG Combat Command Strip — quick tactical actions alongside freeform input */}
            {!disconnectedGuest && world?.combat?.active && myProfile && (
              <div className="cb-animate-card flex flex-wrap items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-950/35 px-2.5 py-1.5 shadow-md backdrop-blur-md">
                <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-wider text-rose-300">
                  <Swords className="h-3 w-3 text-rose-400" />
                  Battle Commands:
                </span>
                {(() => {
                  const enemy = world.campaignMap?.nodes
                    .find((n) => n.id === world.combat?.nodeId)
                    ?.enemies?.find((e) => !e.defeated && e.vitality > 0);
                  const eName = enemy?.name || 'the hostile';
                  const weapon = myProfile.gear.find(
                    (g) => (g.kind === 'weapon' || g.kind === 'tool') && (g.uses === undefined || g.uses > 0)
                  );
                  const med = myProfile.gear.find(
                    (g) => (g.kind === 'medical' || g.effect === 'heal') && (g.uses === undefined || g.uses > 0)
                  );
                  const cmds = [
                    {
                      label: 'Strike',
                      tone: 'border-rose-500/50 bg-rose-950/60 text-rose-100 hover:bg-rose-900/70',
                      fill: weapon
                        ? `Strike ${eName} directly with my ${weapon.name}`
                        : `Strike ${eName} with a fierce close-quarters attack`,
                      itemId: weapon?.id ?? null,
                    },
                    {
                      label: 'Tactical',
                      tone: 'border-amber-500/50 bg-amber-950/55 text-amber-100 hover:bg-amber-900/65',
                      fill: `Execute an aimed tactical move to stagger ${eName} and break their stance`,
                      itemId: null,
                    },
                    {
                      label: 'Guard',
                      tone: 'border-sky-500/50 bg-sky-950/55 text-sky-100 hover:bg-sky-900/65',
                      fill: `Brace in Guard behind cover, watching ${eName}'s attack to counter`,
                      itemId: null,
                    },
                    ...(med
                      ? [
                          {
                            label: `Item (${med.name})`,
                            tone: 'border-emerald-500/50 bg-emerald-950/55 text-emerald-100 hover:bg-emerald-900/65',
                            fill: `Use ${med.name} to patch myself up mid-combat`,
                            itemId: med.id,
                          },
                        ]
                      : []),
                    {
                      label: 'Flee',
                      tone: 'border-zinc-600/60 bg-zinc-900/80 text-zinc-200 hover:bg-zinc-800',
                      fill: `Disengage and flee from ${eName} back toward safety`,
                      itemId: null,
                    },
                  ];
                  return cmds.map((cmd) => (
                    <button
                      key={cmd.label}
                      type="button"
                      disabled={icLocked}
                      onClick={() => {
                        setKind('action');
                        setText(cmd.fill);
                        setSelectedItemId(cmd.itemId);
                        setSelectedChoiceId(null);
                        textareaRef.current?.focus();
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-40 ${cmd.tone}`}
                    >
                      {cmd.label}
                    </button>
                  ));
                })()}
              </div>
            )}

            {/* FTL Branching Path Selector — appears automatically when the current room is cleared (or at a Camp) */}
            {!disconnectedGuest && availableNextNodes.length > 0 && (
              <div className="cb-animate-card rounded-xl border border-emerald-500/45 bg-zinc-950/94 p-2.5 shadow-xl backdrop-blur-md">
                <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    {onlineAccountIds.length > 1
                      ? 'Path Unlocked — Vote Your Next Room'
                      : 'Path Unlocked — Choose Your Next Room'}
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400">
                    Sector {world?.campaignMap?.sectorNumber ?? 1}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {availableNextNodes.map((node) => {
                    const currentNode = getPlayerNode(world?.campaignMap, myProfile);
                    const exitForNode = currentNode?.exits?.find((ex) => ex.toNodeId === node.id);
                    const fog = getFogSafeNodeDisplay(node, exitForNode);
                    const st = getNodeKindStyle(node.kind);
                    const multiVote = onlineAccountIds.length > 1;
                    const voteCount = Object.values(world?.campaignMap?.pathVotes ?? {}).filter(
                      (id) => id === node.id
                    ).length;
                    return (
                      <button
                        key={node.id}
                        type="button"
                        disabled={aiBusy || diceRolling}
                        onClick={() =>
                          multiVote ? voteForMapNode(node.id) : travelToMapNode(node.id)
                        }
                        className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-zinc-900/90 px-2.5 py-2 text-left transition hover:border-amber-400 hover:bg-amber-950/30 disabled:opacity-45"
                      >
                        {fog.revealed ? (
                          <span
                            className={`mt-0.5 inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${st.badge}`}
                          >
                            <NodeKindIcon kind={node.kind} className="h-2.5 w-2.5" />
                            {st.label}
                          </span>
                        ) : (
                          <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded border border-zinc-600/60 bg-zinc-800/80 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-zinc-300">
                            Unexplored
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-xs font-semibold text-zinc-100">
                              {fog.title}
                            </span>
                            {multiVote && voteCount > 0 && (
                              <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9px] font-bold text-emerald-200">
                                {voteCount}/{onlineAccountIds.length}
                              </span>
                            )}
                          </div>
                          <div className="truncate text-[10px] text-zinc-400">
                            {fog.subtitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Suggested Moves — compact solid card floating cleanly over the transparent stage */}
            {!disconnectedGuest && latestChoices.length > 0 && (
              <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/92 px-2.5 py-1.5 shadow-md backdrop-blur-md">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setChoicesExpanded((v) => !v)}
                    className="inline-flex min-w-0 flex-1 items-center gap-1.5 text-left text-[11px] font-medium text-zinc-300 hover:text-amber-200"
                  >
                    <Sparkles className="h-3 w-3 shrink-0 text-amber-400" />
                    <span className="shrink-0">Suggested Moves ({latestChoices.length})</span>
                    {!choicesExpanded && latestChoices[0] && (
                      <span className="hidden truncate text-zinc-500 sm:inline">
                        — {latestChoices[0].text}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setChoicesExpanded((v) => !v)}
                    className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    {choicesExpanded ? (
                      <>
                        Hide
                        <ChevronDown className="h-3 w-3" />
                      </>
                    ) : (
                      <>
                        Show
                        <ChevronUp className="h-3 w-3" />
                      </>
                    )}
                  </button>
                </div>

                {choicesExpanded && (
                  <div className="mt-1.5 flex flex-col gap-1 pb-1">
                    {latestChoices.map((choice, idx) => {
                      const isSelected = selectedChoiceId === choice.id;
                      return (
                        <button
                          key={choice.id}
                          type="button"
                          disabled={icLocked}
                          onClick={() => {
                            handlePickChoice(choice);
                            setChoicesExpanded(false);
                          }}
                          className={`group flex w-full items-start gap-2.5 rounded-lg border px-2.5 py-1.5 text-left transition disabled:opacity-40 ${
                            choice.openEnded
                              ? isSelected
                                ? 'border-sky-400/75 bg-sky-500/15 text-sky-50'
                                : 'border-dashed border-zinc-700/90 bg-zinc-950/60 text-zinc-200 hover:border-sky-500/50 hover:bg-sky-950/25'
                              : isSelected
                                ? 'border-amber-400/75 bg-amber-500/15 text-amber-50'
                                : 'border-zinc-800 bg-zinc-950/75 text-zinc-100 hover:border-amber-500/50 hover:bg-zinc-900'
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded text-[10px] font-bold ${
                              choice.openEnded
                                ? 'bg-sky-500/20 text-sky-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {choice.openEnded ? <PenLine className="h-2.5 w-2.5" /> : idx + 1}
                          </span>
                          <span className="min-w-0 flex-1 text-xs leading-snug text-zinc-100">
                            {choice.openEnded && (
                              <span className="mr-1 font-semibold text-sky-300">Open-Ended:</span>
                            )}
                            {choice.text}
                          </span>
                          {!choice.openEnded && choice.autoRoll ? (
                            <span
                              className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded border border-rose-500/30 bg-rose-950/50 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-rose-200"
                              title={`Triggers ${choice.diceCount ? `${choice.diceCount}d${getDiceSpec(choice.diceId || activeDiceId).sides}` : choice.diceId || activeDiceId} roll (${choice.rollCategory || 'Check'})`}
                            >
                              <Dices className="h-2.5 w-2.5 text-rose-400" />
                              {choice.diceCount
                                ? `${choice.diceCount}d${getDiceSpec(choice.diceId || activeDiceId).sides}`
                                : choice.diceId || activeDiceId}
                              {choice.rollCategory ? ` · ${choice.rollCategory}` : ''}
                            </span>
                          ) : !choice.openEnded && choice.llmDirected ? (
                            <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded border border-emerald-500/30 bg-emerald-950/40 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-200">
                              <ShieldCheck className="h-2.5 w-2.5 text-emerald-400" />
                              Safe
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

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

            {/* Owned Loadout & Target Bar (Strict Ownership Enforcement) */}
            {!disconnectedGuest && myProfile && ruleset && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800/90 bg-zinc-950/92 px-2.5 py-1.5 text-[11px] shadow-md backdrop-blur-md">
                <span className="inline-flex items-center gap-1 rounded-md bg-zinc-950/80 px-2 py-0.5 font-mono text-[10px] text-rose-300">
                  <Heart className="h-2.5 w-2.5" />
                  {myProfile.hp}/{myProfile.maxHp}
                </span>
                <span className="inline-flex items-center gap-0.5 rounded-md bg-zinc-950/80 px-2 py-0.5 font-mono text-[10px] text-sky-300">
                  <Zap className="h-2.5 w-2.5" />
                  {ruleset.resourceLabel} {myProfile.energy ?? 4}/{myProfile.maxEnergy ?? 4}
                </span>

                {myProfile.gear.map((item) => {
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

            {/* In-Room Contextual Quick Action Chips (NPCs here, Uninspected Objects, Scavenge) */}
            {!icLocked && world && (() => {
              const curNodeId = myProfile?.currentNodeId || world.campaignMap?.activeNodeId;
              const curNode = world.campaignMap?.nodes.find((n) => n.id === curNodeId);
              const roomNpcs = (world.npcs ?? []).filter((n) => n.currentNodeId === curNodeId);
              const uninspected = (curNode?.features ?? []).filter((f) => !f.inspected).slice(0, 2);
              const canScavenge = Boolean(
                curNode &&
                  (curNode.scavengeResource ?? 50) > 5 &&
                  !world.combat?.active
              );
              if (roomNpcs.length === 0 && uninspected.length === 0 && !canScavenge) return null;
              return (
                <div className="flex flex-wrap items-center gap-1.5 px-0.5 text-[11px]">
                  {roomNpcs.slice(0, 3).map((npc) => (
                    <button
                      key={`qnpc-${npc.id}`}
                      type="button"
                      onClick={() => {
                        setKind('dialogue');
                        setSelectedTarget({ label: npc.name });
                        textareaRef.current?.focus();
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-sky-500/35 bg-sky-950/40 px-2.5 py-0.5 font-medium text-sky-200 transition hover:border-sky-400 hover:bg-sky-900/50"
                      title={`Speak directly to ${npc.name} (${npc.role})`}
                    >
                      <span>💬</span>
                      <span>Talk to {npc.name}</span>
                    </button>
                  ))}
                  {uninspected.map((feat) => (
                    <button
                      key={`qfeat-${feat.id}`}
                      type="button"
                      onClick={() => inspectRoomAction(feat.id)}
                      className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-950/35 px-2.5 py-0.5 font-medium text-amber-200 transition hover:border-amber-400 hover:bg-amber-900/45"
                      title={`Inspect ${feat.name} in this area`}
                    >
                      <span>🔎</span>
                      <span>Inspect {feat.name}</span>
                    </button>
                  ))}
                  {canScavenge && (
                    <button
                      type="button"
                      onClick={() => scavengeRoomAction()}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-950/35 px-2.5 py-0.5 font-medium text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-900/45"
                      title="Search this area for supplies"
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
                        setText((prev) => prev.replace(/(?:^|\s)@([^\s@]*)$/, (m) => `${m.startsWith(' ') ? ' ' : ''}${sug.insertText}`));
                        if (sug.targetLabel) {
                          setSelectedTarget({
                            label: sug.targetLabel,
                            ...(sug.targetAccountId ? { accountId: sug.targetAccountId } : {}),
                          });
                        }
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
                          {choiceDirectedRoll
                            ? `GM Roll · ${effectiveDiceNotation} (${effectiveCategory})`
                            : `${effectiveDiceNotation} · ${effectiveCategory}`}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-xs text-zinc-300">
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400/80" />
                          {choiceDirectedRoll ? 'GM-marked safe move' : riskPreview.reason}
                        </span>
                      ))}
                  </>
                )}

                {/* Optional opt-in Force Roll */}
                {!effectiveNeedsRoll && (
                  <button
                    type="button"
                    onClick={() => setForceRoll((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs transition ${
                      forceRoll
                        ? 'border-rose-500/50 bg-rose-500/15 font-medium text-rose-200'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:text-zinc-200'
                    }`}
                    title={`Optionally request a ${effectiveDiceNotation} roll even on a safe action or tense dialogue`}
                  >
                    <Dices className="h-3.5 w-3.5" />
                    {forceRoll ? `${effectiveDiceNotation} Forced` : `+ Roll ${effectiveDiceNotation}`}
                  </button>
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

                {isRoundRobin ? (
                  <button
                    type="button"
                    disabled={icLocked}
                    onClick={handlePass}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-500 hover:text-white disabled:opacity-40"
                    title="Hold position and pass your turn to the next player"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    Pass Turn
                  </button>
                ) : (
                  <>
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
                  </>
                )}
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
                  if (selectedChoiceId && e.target.value === '') {
                    setSelectedChoiceId(null);
                  }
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
          </>
        )}
      </div>
    </div>
  );
}
