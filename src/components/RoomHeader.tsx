import { useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  KeyRound,
  Lock,
  LogOut,
  ShieldAlert,
  Sliders,
  Users,
} from 'lucide-react';
import { useRpgStore } from '../store/useRpgStore';
import { buildInviteUrl } from '../utils/invite';

interface RoomHeaderProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onOpenHordeSettings: () => void;
}

export function RoomHeader({
  sidebarOpen,
  onToggleSidebar,
  onOpenHordeSettings,
}: RoomHeaderProps) {
  const roomId = useRpgStore((s) => s.roomId);
  const passphrase = useRpgStore((s) => s.passphrase);
  const role = useRpgStore((s) => s.role);
  const world = useRpgStore((s) => s.world);
  const synced = useRpgStore((s) => s.synced);
  const connectedPeerIds = useRpgStore((s) => s.connectedPeerIds);
  const leaveRoom = useRpgStore((s) => s.leaveRoom);

  const [copiedMode, setCopiedMode] = useState<'link' | 'full' | null>(null);

  if (!roomId || !world) return null;

  const peerCount = connectedPeerIds.length + 1;

  const handleCopy = async (includePass: boolean) => {
    const url = buildInviteUrl(roomId, passphrase, includePass);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedMode(includePass ? 'full' : 'link');
      setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      // Fallback prompt if clipboard API blocked
      window.prompt('Copy invite link:', url);
    }
  };

  return (
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/95 px-4 py-2.5">
      <div className="flex min-w-0 items-center gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-base font-semibold text-zinc-100">{world.title}</h1>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide ${
                role === 'host'
                  ? 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
                  : 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30'
              }`}
            >
              {role}
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <code className="rounded bg-zinc-900 px-1.5 py-0.5 text-zinc-300">{roomId}</code>
            {passphrase ? (
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <Lock className="h-3 w-3" />
                E2E Encrypted
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-zinc-500">
                <ShieldAlert className="h-3 w-3" />
                No passphrase
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-2 w-2 rounded-full ${
                  connectedPeerIds.length > 0
                    ? 'bg-emerald-400'
                    : role === 'guest' && !synced
                      ? 'animate-pulse bg-amber-400'
                      : 'bg-zinc-500'
                }`}
              />
              <Users className="h-3 w-3" />
              {connectedPeerIds.length > 0
                ? `${peerCount} connected`
                : role === 'host'
                  ? 'Waiting for Player 2'
                  : synced
                    ? 'Host disconnected'
                    : 'Searching for Host...'}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => void handleCopy(false)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800"
          title="Copy invite link without passphrase"
        >
          {copiedMode === 'link' ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          {copiedMode === 'link' ? 'Copied' : 'Invite Link'}
        </button>

        {passphrase && (
          <button
            type="button"
            onClick={() => void handleCopy(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-950/60"
            title="Copy invite link with embedded passphrase in URL hash"
          >
            {copiedMode === 'full' ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <KeyRound className="h-3.5 w-3.5" />
            )}
            {copiedMode === 'full' ? 'Copied + Key' : 'Link + Key'}
          </button>
        )}

        {role === 'host' && (
          <button
            type="button"
            onClick={onOpenHordeSettings}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-amber-500/40 hover:text-amber-200"
            title="Configure AI Horde API key, models, and parameters"
          >
            <Sliders className="h-3.5 w-3.5" />
            AI Horde
          </button>
        )}

        <button
          type="button"
          onClick={onToggleSidebar}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
            sidebarOpen
              ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
              : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          World & Party
        </button>

        <button
          type="button"
          onClick={() => void leaveRoom()}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-400 hover:border-rose-500/40 hover:text-rose-300"
          title="Leave room and return to lobby"
        >
          <LogOut className="h-3.5 w-3.5" />
          Leave
        </button>
      </div>
    </header>
  );
}
