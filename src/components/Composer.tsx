import { useMemo, useRef, useState } from 'react';
import {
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
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const triggerGm = useRpgStore((s) => s.triggerGm);
  const setTyping = useRpgStore((s) => s.setTyping);

  const [kind, setKind] = useState<IcKind>('action');
  const [text, setText] = useState('');
  const [forceRoll, setForceRoll] = useState(false);
  const [openPlaceholder, setOpenPlaceholder] = useState<string | null>(null);
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const disconnectedGuest = role === 'guest' && (!synced || connectedPeerIds.length === 0);
  const isRoundRobin = world?.gameMode === 'round_robin';
  const myAccountId = activeAccount?.id;

  const isMyTurnInRoundRobin =
    !isRoundRobin ||
    (roundState.phase === 'collecting' &&
      (!roundState.activeTurnAccountId || roundState.activeTurnAccountId === myAccountId));

  const waitingOnName =
    isRoundRobin && roundState.activeTurnAccountId
      ? participants[roundState.activeTurnAccountId]?.name || 'another player'
      : null;

  const maxChars = world?.maxTurnChars ?? 350;
  const overCharCap = maxChars > 0 && text.trim().length > maxChars;

  const icLocked =
    disconnectedGuest ||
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

  // Live preview using the exact same risk detector the Host executes on commit
  const riskPreview = useMemo(
    () => assessActionRisk(kind, text, { forceRoll }),
    [kind, text, forceRoll]
  );

  const autoTriggeredRoll = useMemo(
    () => assessActionRisk(kind, text, { forceRoll: false }).requiresRoll,
    [kind, text]
  );

  const notifyTyping = () => {
    setTyping(true);
    if (typingTimerRef.current) {
      window.clearTimeout(typingTimerRef.current);
    }
    typingTimerRef.current = window.setTimeout(() => {
      setTyping(false);
    }, 1800);
  };

  const handleSubmit = () => {
    if (!text.trim() || icLocked || overCharCap) return;
    submitEntry(kind, text, { forceRoll });
    setText('');
    setForceRoll(false);
    setSelectedChoiceId(null);
    setOpenPlaceholder(null);
    setTyping(false);
  };

  const handlePass = () => {
    if (icLocked) return;
    submitEntry('pass', 'Holds position and observes.');
    setText('');
    setForceRoll(false);
    setSelectedChoiceId(null);
    setOpenPlaceholder(null);
    setTyping(false);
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

  const placeholder =
    openPlaceholder
      ? `Open-ended: ${openPlaceholder}`
      : kind === 'action'
        ? 'Describe what your character tries to do... (auto-rolls 2d6 on risky moves)'
        : 'Speak in character...';

  return (
    <div className="border-t border-zinc-800 bg-zinc-950 px-4 py-3">
      <div className="mx-auto max-w-3xl space-y-2.5">
        {isRoundRobin &&
        !disconnectedGuest &&
        (roundState.phase === 'resolving' || !isMyTurnInRoundRobin) ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-xs text-zinc-300">
            <div className="flex items-center gap-2.5">
              <Lock className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                {roundState.phase === 'resolving' || aiBusy ? (
                  <>
                    <strong className="text-amber-200">
                      Resolving Round {roundState.roundNumber}
                    </strong>{' '}
                    — Waiting for the Game Master to narrate the outcome.
                  </>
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-950/35 px-2.5 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-950/60"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              Chat in OOC
            </button>
          </div>
        ) : (
          <>
            {/* 3 Recommended Choices (2 Concrete + 3rd Open-Ended) */}
            {!disconnectedGuest && latestChoices.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span className="inline-flex items-center gap-1 font-medium text-zinc-400">
                    <Sparkles className="h-3 w-3 text-amber-400" />
                    Suggested Moves (click to fill &amp; customize, or write your own)
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  {latestChoices.map((choice, idx) => {
                    const isSelected = selectedChoiceId === choice.id;
                    return (
                      <button
                        key={choice.id}
                        type="button"
                        disabled={icLocked}
                        onClick={() => handlePickChoice(choice)}
                        className={`flex flex-col justify-between gap-1.5 rounded-xl border px-3 py-2 text-left transition disabled:opacity-40 ${
                          choice.openEnded
                            ? isSelected
                              ? 'border-sky-400/70 bg-sky-500/15 text-sky-100'
                              : 'border-dashed border-zinc-700 bg-zinc-900/50 text-zinc-200 hover:border-sky-500/50 hover:bg-sky-950/25'
                            : isSelected
                              ? 'border-amber-400/70 bg-amber-500/15 text-amber-100'
                              : 'border-zinc-800 bg-zinc-900/75 text-zinc-200 hover:border-amber-500/45 hover:bg-zinc-900'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide ${
                              choice.openEnded ? 'text-sky-300' : 'text-amber-300'
                            }`}
                          >
                            {choice.openEnded ? (
                              <>
                                <PenLine className="h-2.5 w-2.5" />
                                3. Open-Ended
                              </>
                            ) : (
                              <>
                                {idx + 1}. Option
                              </>
                            )}
                          </span>
                          {!choice.openEnded && choice.autoRoll && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-rose-300"
                              title={`Triggers automatic 2d6 roll (${choice.rollCategory || 'Risk'})`}
                            >
                              <Dices className="h-2.5 w-2.5" />
                              2d6
                            </span>
                          )}
                        </div>
                        <span className="line-clamp-2 text-[11px] leading-snug text-zinc-300">
                          {choice.text}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Mode Switcher + Live Auto-Roll Detector Pill */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setKind('action')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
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
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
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
                {text.trim().length > 0 && (
                  riskPreview.requiresRoll ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-950/40 px-2.5 py-0.5 text-[11px] font-medium text-rose-200"
                      title="Host automatically rolls 2d6 (2-6 Miss, 7-9 Mixed, 10-12 Strong Hit)"
                    >
                      <Dices className="h-3 w-3 text-rose-400" />
                      {riskPreview.reason}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-0.5 text-[11px] text-zinc-400">
                      <ShieldCheck className="h-3 w-3 text-emerald-400/80" />
                      {riskPreview.reason}
                    </span>
                  )
                )}

                {/* Optional opt-in Force 2d6 (players can add a roll, never suppress an auto-detected risk) */}
                {!autoTriggeredRoll && (
                  <button
                    type="button"
                    onClick={() => setForceRoll((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] transition ${
                      forceRoll
                        ? 'border-rose-500/50 bg-rose-500/15 font-medium text-rose-200'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-500 hover:text-zinc-300'
                    }`}
                    title="Optionally request a 2d6 roll even on a safe action or tense dialogue"
                  >
                    <Dices className="h-3 w-3" />
                    {forceRoll ? '2d6 Forced' : '+ Roll 2d6'}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                {maxChars > 0 && (
                  <span
                    className={`font-mono text-[11px] ${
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
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-500 hover:text-zinc-100 disabled:opacity-40"
                    title="Hold position and pass your turn to the next player"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                    Pass Turn
                  </button>
                ) : (
                  <>
                    {world?.triggerMode === 'all_acted' && freeformTracker.totalPlayers > 1 && (
                      <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px]">
                        {freeformTracker.waitingNames.length > 0
                          ? `Waiting on: ${freeformTracker.waitingNames.join(', ')}`
                          : 'All players acted'}
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={aiBusy || disconnectedGuest}
                      onClick={() => void triggerGm('respond')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-40"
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
              <textarea
                ref={textareaRef}
                value={text}
                disabled={icLocked}
                onChange={(e) => {
                  setText(e.target.value);
                  if (selectedChoiceId && e.target.value === '') {
                    setSelectedChoiceId(null);
                  }
                  notifyTyping();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                rows={2}
                placeholder={
                  disconnectedGuest ? 'Waiting for Host connection to sync...' : placeholder
                }
                className={`max-h-36 min-h-[52px] flex-1 resize-y rounded-xl border bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:opacity-50 ${
                  overCharCap
                    ? 'border-rose-500/70 focus:border-rose-500'
                    : riskPreview.requiresRoll
                      ? 'border-rose-500/40 focus:border-rose-400'
                      : 'border-zinc-800 focus:border-amber-500/60'
                }`}
              />
              <button
                type="button"
                disabled={icLocked || !text.trim() || overCharCap}
                onClick={handleSubmit}
                className={`inline-flex h-[52px] items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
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
                {riskPreview.requiresRoll ? 'Roll & Act' : 'Send'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
