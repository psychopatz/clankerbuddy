import { useRef, useState } from 'react';
import {
  Dices,
  Lock,
  MessageCircle,
  MessageSquare,
  Send,
  SkipForward,
  Sparkles,
  Swords,
} from 'lucide-react';
import {
  computeFreeformTurnTracker,
  getActiveAccount,
  useRpgStore,
} from '../store/useRpgStore';
import type { SubmitEntryKind } from '../types/rpg';

type IcKind = Exclude<SubmitEntryKind, 'ooc' | 'pass'>;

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
    submitEntry(kind, text);
    setText('');
    setTyping(false);
  };

  const handlePass = () => {
    if (icLocked) return;
    submitEntry('pass', 'Holds position and observes.');
    setText('');
    setTyping(false);
  };

  const placeholder =
    kind === 'risky_action'
      ? 'Declare a risky attempt (Host rolls 2d6: 2-6 Miss, 7-9 Mixed, 10-12 Hit)...'
      : kind === 'action'
        ? 'Describe what your character attempts to do... (Enter to send)'
        : 'Speak in character...';

  return (
    <div className="border-t border-zinc-800 bg-zinc-950 px-4 py-3">
      <div className="mx-auto max-w-3xl">
        {isRoundRobin && !disconnectedGuest && (roundState.phase === 'resolving' || !isMyTurnInRoundRobin) ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/70 px-4 py-3 text-xs text-zinc-300">
            <div className="flex items-center gap-2.5">
              <Lock className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                {roundState.phase === 'resolving' || aiBusy ? (
                  <>
                    <strong className="text-amber-200">Resolving Round {roundState.roundNumber}</strong>{' '}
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
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex flex-wrap rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-xs">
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
                  Safe Action
                </button>
                <button
                  type="button"
                  onClick={() => setKind('risky_action')}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                    kind === 'risky_action'
                      ? 'bg-rose-500/20 text-rose-200'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                  title="Rolls 2d6 authoritatively on the Host before the GM narrates (2-6 Miss, 7-9 Mixed, 10-12 Strong Hit)"
                >
                  <Dices className="h-3.5 w-3.5" />
                  Risky (2d6)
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

            <div className="flex items-end gap-2">
              <textarea
                value={text}
                disabled={icLocked}
                onChange={(e) => {
                  setText(e.target.value);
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
                    : kind === 'risky_action'
                      ? 'border-rose-500/40 focus:border-rose-400'
                      : 'border-zinc-800 focus:border-amber-500/60'
                }`}
              />
              <button
                type="button"
                disabled={icLocked || !text.trim() || overCharCap}
                onClick={handleSubmit}
                className={`inline-flex h-[52px] items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  kind === 'risky_action'
                    ? 'bg-rose-500 text-zinc-950 hover:bg-rose-400'
                    : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
                }`}
              >
                {kind === 'risky_action' ? (
                  <Dices className="h-4 w-4" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {kind === 'risky_action' ? 'Roll & Act' : 'Send'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
