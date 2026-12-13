import { useRef, useState } from 'react';
import { MessageSquare, MessageSquareOff, Send, Sparkles, Swords } from 'lucide-react';
import { computeTurnTracker, useRpgStore } from '../store/useRpgStore';
import type { EntryKind } from '../types/rpg';

type InputKind = Exclude<EntryKind, 'gm' | 'system'>;

export function Composer() {
  const entries = useRpgStore((s) => s.entries);
  const participants = useRpgStore((s) => s.participants);
  const connectedPeerIds = useRpgStore((s) => s.connectedPeerIds);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const world = useRpgStore((s) => s.world);
  const role = useRpgStore((s) => s.role);
  const synced = useRpgStore((s) => s.synced);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const triggerGm = useRpgStore((s) => s.triggerGm);
  const setTyping = useRpgStore((s) => s.setTyping);

  const [kind, setKind] = useState<InputKind>('action');
  const [text, setText] = useState('');
  const typingTimerRef = useRef<number | null>(null);

  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';
  const disabled = role === 'guest' && (!synced || connectedPeerIds.length === 0);

  const tracker = computeTurnTracker(entries, participants, connectedPeerIds, selfPeerId);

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
    if (!text.trim() || disabled) return;
    submitEntry(kind, text);
    setText('');
    setTyping(false);
  };

  const placeholder =
    kind === 'action'
      ? 'Describe what your character does... (Enter to send, Shift+Enter for newline)'
      : kind === 'dialogue'
        ? 'Speak in character...'
        : 'Chat out-of-character with your partner (the AI GM ignores OOC)...';

  return (
    <div className="border-t border-zinc-800 bg-zinc-950 px-4 py-3">
      <div className="mx-auto max-w-3xl">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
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
              Action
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
            <button
              type="button"
              onClick={() => setKind('ooc')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                kind === 'ooc'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <MessageSquareOff className="h-3.5 w-3.5" />
              OOC
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-zinc-400">
            {world?.triggerMode === 'both_acted' && tracker.totalPlayers > 1 && (
              <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px]">
                {tracker.waitingPeerNames.length > 0
                  ? `Waiting on: ${tracker.waitingPeerNames.join(', ')}`
                  : 'All players acted'}
              </span>
            )}
            <button
              type="button"
              disabled={aiBusy || disabled}
              onClick={() => void triggerGm('respond')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-40"
              title="Ask the AI Game Master to narrate the next scene"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Ask GM
            </button>
          </div>
        </div>

        <div className="flex items-end gap-2">
          <textarea
            value={text}
            disabled={disabled}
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
              disabled ? 'Waiting for Host connection to sync...' : placeholder
            }
            className="max-h-36 min-h-[52px] flex-1 resize-y rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none disabled:opacity-50"
          />
          <button
            type="button"
            disabled={disabled || !text.trim()}
            onClick={handleSubmit}
            className="inline-flex h-[52px] items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
