import { useEffect, useRef, useState } from 'react';
import { MessageSquareOff, PenLine, Send, X } from 'lucide-react';
import { useRpgStore } from '../store/useRpgStore';
import { AvatarBadge } from './AvatarBadge';

interface OocDrawerProps {
  open: boolean;
  onClose: () => void;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function OocDrawer({ open, onClose }: OocDrawerProps) {
  const entries = useRpgStore((s) => s.entries);
  const participants = useRpgStore((s) => s.participants);
  const typingPeers = useRpgStore((s) => s.typingPeers);
  const role = useRpgStore((s) => s.role);
  const synced = useRpgStore((s) => s.synced);
  const connectedPeerIds = useRpgStore((s) => s.connectedPeerIds);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const setTyping = useRpgStore((s) => s.setTyping);

  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  const oocEntries = entries.filter((e) => e.kind === 'ooc');
  const oocWriters = Object.values(typingPeers).filter((w) => w.channel === 'ooc');
  const disabled = role === 'guest' && (!synced || connectedPeerIds.length === 0);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [open, oocEntries.length]);

  if (!open) return null;

  const notifyOocTyping = () => {
    setTyping(true, 'ooc');
    if (typingTimerRef.current) {
      window.clearTimeout(typingTimerRef.current);
    }
    typingTimerRef.current = window.setTimeout(() => {
      setTyping(false, 'ooc');
    }, 2400);
  };

  const handleSend = () => {
    if (!draft.trim() || disabled) return;
    submitEntry('ooc', draft);
    setDraft('');
    setTyping(false, 'ooc');
  };

  return (
    <div className="flex h-full w-full flex-col border-l border-zinc-800 bg-zinc-950 md:w-80">
      <div className="flex items-center justify-between border-b border-zinc-800 px-3.5 py-2.5">
        <div>
          <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-300">
            <MessageSquareOff className="h-3.5 w-3.5" />
            OOC Party Chat
          </h2>
          <p className="text-[10px] text-zinc-500">
            Hidden from the AI Game Master · Chat anytime
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
        {oocEntries.length === 0 ? (
          <div className="rounded-lg border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
            Coordinate plans, joke around, or discuss rules here without cluttering the story or
            confusing the AI GM.
          </div>
        ) : (
          oocEntries.map((entry) => {
            const p = entry.authorAccountId ? participants[entry.authorAccountId] : undefined;
            const color = p?.color || '#38bdf8';
            return (
              <div
                key={entry.id}
                className="rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2 text-xs"
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
                    <AvatarBadge
                      name={entry.authorName}
                      color={color}
                      avatarDataUrl={p?.avatarDataUrl}
                      size="xs"
                    />
                    {entry.authorName}
                  </span>
                  <span className="text-[10px] text-zinc-500">{formatTime(entry.timestamp)}</span>
                </div>
                <p className="whitespace-pre-wrap text-zinc-300">{entry.content}</p>
              </div>
            );
          })
        )}

        {oocWriters.length > 0 && (
          <div className="inline-flex items-center gap-1.5 px-1 text-[11px] text-sky-300">
            <PenLine className="h-3 w-3 animate-pulse" />
            <span>
              {oocWriters.map((w) => participants[w.accountId]?.name || w.name).join(', ')}{' '}
              {oocWriters.length === 1 ? 'is' : 'are'} writing...
            </span>
          </div>
        )}

        <div ref={endRef} />
      </div>

      <div className="border-t border-zinc-800 p-2.5">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={draft}
            disabled={disabled}
            onChange={(e) => {
              setDraft(e.target.value);
              notifyOocTyping();
            }}
            onBlur={() => setTyping(false, 'ooc')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={disabled ? 'Connecting...' : 'Message party (OOC)...'}
            className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none disabled:opacity-50"
          />
          <button
            type="button"
            disabled={disabled || !draft.trim()}
            onClick={handleSend}
            className="inline-flex h-[34px] items-center justify-center rounded-lg bg-sky-500 px-3 text-xs font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
