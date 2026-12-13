import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Dices,
  Lock,
  MessageCircle,
  MessageSquare,
  PenLine,
  Send,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Swords,
} from 'lucide-react';
import { assessActionRisk } from '../services/rpg/mechanics';
import {
  computeFreeformTurnTracker,
  getActiveAccount,
  useRpgStore,
} from '../store/useRpgStore';
import type { SuggestedChoice } from '../types/rpg';
import { AutoTextarea } from './AutoTextarea';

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
  const roundState = useRpgStore((s) => s.roundState);
  const role = useRpgStore((s) => s.role);
  const synced = useRpgStore((s) => s.synced);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const activeDiceEvent = useRpgStore((s) => s.activeDiceEvent);
  const typingPeers = useRpgStore((s) => s.typingPeers);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const openRollTray = useRpgStore((s) => s.openRollTray);
  const triggerGm = useRpgStore((s) => s.triggerGm);
  const setTyping = useRpgStore((s) => s.setTyping);

  const [kind, setKind] = useState<IcKind>('action');
  const [text, setText] = useState('');
  const [forceRoll, setForceRoll] = useState(false);
  const [openPlaceholder, setOpenPlaceholder] = useState<string | null>(null);
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [choicesExpanded, setChoicesExpanded] = useState(true);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const diceRolling = Boolean(activeDiceEvent);
  const disconnectedGuest = role === 'guest' && (!synced || connectedPeerIds.length === 0);
  const isRoundRobin = world?.gameMode === 'round_robin';
  const myAccountId = activeAccount?.id;
  const activeDiceId = world?.dicePreset || '2d6';

  // Clear the draft cleanly once our thrown dice broadcast begins
  useEffect(() => {
    if (activeDiceEvent && myAccountId && activeDiceEvent.actorAccountId === myAccountId) {
      setText('');
      setForceRoll(false);
      setSelectedChoiceId(null);
      setOpenPlaceholder(null);
      setTyping(false, 'ic');
    }
  }, [activeDiceEvent, myAccountId, setTyping]);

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

  const riskPreview = useMemo(
    () => assessActionRisk(kind, text, { forceRoll }),
    [kind, text, forceRoll]
  );

  const autoTriggeredRoll = useMemo(
    () => assessActionRisk(kind, text, { forceRoll: false }).requiresRoll,
    [kind, text]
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

  const handleSubmit = () => {
    const clean = text.trim();
    if (!clean || icLocked || overCharCap) return;
    if (clean.toLowerCase() === '/gm') {
      submitEntry(kind, clean);
      setText('');
      return;
    }
    // Open the interactive physics dice tray & called-number picker for any risky/forced roll
    if (riskPreview.requiresRoll) {
      openRollTray({
        kind,
        content: clean,
        category: riskPreview.category || 'Check',
        forceRoll,
        diceId: activeDiceId,
      });
      return;
    }
    submitEntry(kind, clean, { forceRoll: false });
    setText('');
    setForceRoll(false);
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
      ? 'Describe what your character tries to do... (auto-rolls 2d6 on risky moves)'
      : 'Speak in character...';

  return (
    <div className="shrink-0 border-t border-zinc-800/90 bg-zinc-950/95 px-4 py-3 backdrop-blur-md">
      <div className="mx-auto max-w-3xl space-y-2.5">
        {isRoundRobin &&
        !disconnectedGuest &&
        (roundState.phase === 'resolving' || !isMyTurnInRoundRobin) ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/80 px-4 py-3 text-sm text-zinc-200">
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
            {/* 3 Recommended Moves — full-width stacked rows with ZERO text truncation */}
            {!disconnectedGuest && latestChoices.length > 0 && (
              <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/50 p-2.5">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300">
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                    Suggested Moves
                    <span className="hidden text-zinc-500 sm:inline">
                      — click one to load &amp; edit, or write your own below
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setChoicesExpanded((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    {choicesExpanded ? (
                      <>
                        Hide
                        <ChevronDown className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        Show ({latestChoices.length})
                        <ChevronUp className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                </div>

                {choicesExpanded && (
                  <div className="mt-2 flex flex-col gap-1.5">
                    {latestChoices.map((choice, idx) => {
                      const isSelected = selectedChoiceId === choice.id;
                      return (
                        <button
                          key={choice.id}
                          type="button"
                          disabled={icLocked}
                          onClick={() => handlePickChoice(choice)}
                          className={`group flex w-full items-start gap-3 rounded-lg border px-3 py-2 text-left transition disabled:opacity-40 ${
                            choice.openEnded
                              ? isSelected
                                ? 'border-sky-400/75 bg-sky-500/15 text-sky-50'
                                : 'border-dashed border-zinc-700/90 bg-zinc-950/60 text-zinc-200 hover:border-sky-500/50 hover:bg-sky-950/25'
                              : isSelected
                                ? 'border-amber-400/75 bg-amber-500/15 text-amber-50'
                                : 'border-zinc-800 bg-zinc-950/75 text-zinc-100 hover:border-amber-500/50 hover:bg-zinc-900'
                          }`}
                        >
                          {/* Numbered badge */}
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${
                              choice.openEnded
                                ? 'bg-sky-500/20 text-sky-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {choice.openEnded ? <PenLine className="h-3 w-3" /> : idx + 1}
                          </span>

                          {/* Full unwrapped readable text */}
                          <span className="min-w-0 flex-1 text-[13px] leading-relaxed text-zinc-100">
                            {choice.openEnded && (
                              <span className="mr-1.5 font-semibold text-sky-300">
                                Open-Ended:
                              </span>
                            )}
                            {choice.text}
                          </span>

                          {/* Risk indicator badge */}
                          {!choice.openEnded && choice.autoRoll && (
                            <span
                              className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md border border-rose-500/30 bg-rose-950/50 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-200"
                              title={`Triggers automatic 2d6 roll (${choice.rollCategory || 'Risk'})`}
                            >
                              <Dices className="h-3 w-3 text-rose-400" />
                              {choice.rollCategory ? `${choice.rollCategory} · 2d6` : '2d6'}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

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

                {/* Live Smart Auto-Detector Status */}
                {text.trim().length > 0 &&
                  (riskPreview.requiresRoll ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full border border-rose-500/45 bg-rose-950/45 px-2.5 py-0.5 text-xs font-medium text-rose-200"
                      title="Host automatically rolls 2d6 (2-6 Miss, 7-9 Mixed, 10-12 Strong Hit)"
                    >
                      <Dices className="h-3.5 w-3.5 text-rose-400" />
                      {riskPreview.reason}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-xs text-zinc-300">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-400/80" />
                      {riskPreview.reason}
                    </span>
                  ))}

                {/* Optional opt-in Force 2d6 */}
                {!autoTriggeredRoll && (
                  <button
                    type="button"
                    onClick={() => setForceRoll((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs transition ${
                      forceRoll
                        ? 'border-rose-500/50 bg-rose-500/15 font-medium text-rose-200'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:text-zinc-200'
                    }`}
                    title="Optionally request a 2d6 roll even on a safe action or tense dialogue"
                  >
                    <Dices className="h-3.5 w-3.5" />
                    {forceRoll ? '2d6 Forced' : '+ Roll 2d6'}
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
                minRows={2}
                maxHeightPx={180}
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
                    handleSubmit();
                  }
                }}
                placeholder={
                  disconnectedGuest ? 'Waiting for Host connection to sync...' : placeholder
                }
                className={`min-h-[54px] flex-1 rounded-xl border bg-zinc-900/90 px-3.5 py-2.5 text-[14.5px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:opacity-50 ${
                  overCharCap
                    ? 'border-rose-500/70 focus:border-rose-500'
                    : riskPreview.requiresRoll
                      ? 'border-rose-500/45 focus:border-rose-400'
                      : 'border-zinc-700/80 focus:border-amber-500/70'
                }`}
              />
              <button
                type="button"
                disabled={icLocked || !text.trim() || overCharCap}
                onClick={handleSubmit}
                className={`inline-flex h-[54px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  riskPreview.requiresRoll
                    ? 'bg-rose-500 text-zinc-950 hover:bg-rose-400'
                    : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
                }`}
              >
                {riskPreview.requiresRoll ? (
                  <Dices className="h-4 w-4" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {riskPreview.requiresRoll ? `Throw ${activeDiceId}` : 'Send'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
