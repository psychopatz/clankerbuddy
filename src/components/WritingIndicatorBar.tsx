import { PenLine } from 'lucide-react';
import { useRpgStore } from '../store/useRpgStore';
import { AvatarBadge } from './AvatarBadge';

export function WritingIndicatorBar() {
  const typingPeers = useRpgStore((s) => s.typingPeers);
  const participants = useRpgStore((s) => s.participants);

  const writers = Object.values(typingPeers);
  if (writers.length === 0) return null;

  const icWriters = writers.filter((w) => w.channel !== 'ooc');
  const oocWriters = writers.filter((w) => w.channel === 'ooc');

  const formatNames = (names: string[]): string => {
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]} and ${names[1]}`;
    return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
  };

  return (
    <div className="shrink-0 px-4 pb-1.5">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
        {icWriters.length > 0 && (
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/35 bg-amber-950/35 px-3 py-1 text-xs text-amber-100 shadow-xs">
            <div className="flex -space-x-1.5">
              {icWriters.slice(0, 3).map((w) => {
                const p = participants[w.accountId];
                return (
                  <AvatarBadge
                    key={w.accountId}
                    name={p?.name || w.name}
                    color={p?.color || '#f59e0b'}
                    avatarDataUrl={p?.avatarDataUrl}
                    size="xs"
                  />
                );
              })}
            </div>
            <PenLine className="h-3 w-3 animate-pulse text-amber-400" />
            <span>
              <strong className="font-semibold text-amber-200">
                {formatNames(icWriters.map((w) => participants[w.accountId]?.name || w.name))}
              </strong>{' '}
              {icWriters.length === 1 ? 'is writing a turn' : 'are writing turns'}
            </span>
            <span className="inline-flex items-center gap-0.5 pl-0.5" aria-hidden="true">
              <span className="h-1 w-1 animate-bounce rounded-full bg-amber-400 [animation-delay:-0.3s]" />
              <span className="h-1 w-1 animate-bounce rounded-full bg-amber-400 [animation-delay:-0.15s]" />
              <span className="h-1 w-1 animate-bounce rounded-full bg-amber-400" />
            </span>
          </div>
        )}

        {oocWriters.length > 0 && (
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/35 bg-sky-950/35 px-3 py-1 text-xs text-sky-100 shadow-xs">
            <PenLine className="h-3 w-3 animate-pulse text-sky-400" />
            <span>
              <strong className="font-semibold text-sky-200">
                {formatNames(oocWriters.map((w) => participants[w.accountId]?.name || w.name))}
              </strong>{' '}
              {oocWriters.length === 1 ? 'is writing in OOC' : 'are writing in OOC'}
            </span>
            <span className="inline-flex items-center gap-0.5 pl-0.5" aria-hidden="true">
              <span className="h-1 w-1 animate-bounce rounded-full bg-sky-400 [animation-delay:-0.3s]" />
              <span className="h-1 w-1 animate-bounce rounded-full bg-sky-400 [animation-delay:-0.15s]" />
              <span className="h-1 w-1 animate-bounce rounded-full bg-sky-400" />
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
