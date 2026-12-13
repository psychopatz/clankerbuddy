import { useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  Cpu,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  Radio,
  ShieldAlert,
  Sliders,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { isLocalAiRunner, useRpgStore } from '../store/useRpgStore';
import { buildInviteUrl } from '../utils/invite';
import { ModelQuickPicker } from './ModelQuickPicker';

interface RoomHeaderProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onOpenLlmSettings: () => void;
  onOpenImageModal: () => void;
}

export function RoomHeader({
  sidebarOpen,
  onToggleSidebar,
  onOpenLlmSettings,
  onOpenImageModal,
}: RoomHeaderProps) {
  const roomId = useRpgStore((s) => s.roomId);
  const passphrase = useRpgStore((s) => s.passphrase);
  const role = useRpgStore((s) => s.role);
  const aiRunnerPeerId = useRpgStore((s) => s.aiRunnerPeerId);
  const participants = useRpgStore((s) => s.participants);
  const onlineAccountIds = useRpgStore((s) => s.onlineAccountIds);
  const world = useRpgStore((s) => s.world);
  const synced = useRpgStore((s) => s.synced);
  const connectedPeerIds = useRpgStore((s) => s.connectedPeerIds);
  const relayHealth = useRpgStore((s) => s.relayHealth);
  const soundEnabled = useRpgStore((s) => s.soundEnabled);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const toggleSound = useRpgStore((s) => s.toggleSound);
  const pushToast = useRpgStore((s) => s.pushToast);
  const leaveRoom = useRpgStore((s) => s.leaveRoom);
  const isAiRunner = useRpgStore(isLocalAiRunner);

  const [copiedMode, setCopiedMode] = useState<'invite' | 'pass' | null>(null);

  if (!roomId || !world) return null;

  const onlineCount = Math.max(1, onlineAccountIds.length || connectedPeerIds.length + 1);
  const runnerProfile = aiRunnerPeerId
    ? Object.values(participants).find((p) => p.peerId === aiRunnerPeerId) ?? null
    : null;
  const imageBusy = imageStatus.state === 'queued' || imageStatus.state === 'generating';

  const copyText = async (text: string, mode: 'invite' | 'pass') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      pushToast({
        variant: 'success',
        title: mode === 'invite' ? 'Invite link copied' : 'Passphrase copied',
        description:
          mode === 'invite'
            ? 'Send this link to your friends to connect directly.'
            : 'Room encryption key copied to clipboard.',
        durationMs: 2600,
      });
      setTimeout(() => setCopiedMode(null), 2000);
    } catch {
      window.prompt('Copy:', text);
    }
  };

  return (
    <header className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-950/95 px-4 py-2.5 backdrop-blur-md">
      <div className="flex min-w-0 items-center gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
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
            {isAiRunner && role === 'guest' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-emerald-500/30">
                <Cpu className="h-3 w-3" />
                AI Runner
              </span>
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <code className="rounded bg-zinc-900 px-1.5 py-0.5 text-zinc-300">{roomId}</code>
            {passphrase ? (
              <button
                type="button"
                onClick={() => void copyText(passphrase, 'pass')}
                className="inline-flex items-center gap-1 rounded bg-emerald-950/50 px-1.5 py-0.5 text-emerald-400 hover:bg-emerald-950"
                title="Click to copy room passphrase"
              >
                <Lock className="h-3 w-3" />
                {copiedMode === 'pass' ? 'Key copied!' : `Key: ${passphrase}`}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 text-zinc-500">
                <ShieldAlert className="h-3 w-3" />
                Open room (no key)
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
                ? `${onlineCount} players online`
                : role === 'host'
                  ? 'Waiting for players'
                  : synced
                    ? 'Host disconnected'
                    : 'Searching for Host...'}
            </span>
            <span
              className={`inline-flex items-center gap-1 text-[11px] ${
                relayHealth.connected > 0 ? 'text-emerald-400/80' : 'text-amber-400/80'
              }`}
              title="Public Nostr WebRTC signaling relays currently open"
            >
              <Radio className="h-3 w-3" />
              Relays {relayHealth.connected}/{relayHealth.total || 4}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={toggleSound}
          className={`inline-flex items-center justify-center rounded-lg border p-1.5 text-xs transition ${
            soundEnabled
              ? 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:border-amber-500/40 hover:text-amber-200'
              : 'border-zinc-800 bg-zinc-900/50 text-zinc-500 hover:text-zinc-300'
          }`}
          title={soundEnabled ? 'Mute connection/turn sounds' : 'Unmute connection/turn sounds'}
        >
          {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          disabled={imageBusy}
          onClick={onOpenImageModal}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-amber-500/40 hover:text-amber-200 disabled:opacity-40"
          title="Generate a scene illustration and post it to the chronicle"
        >
          <ImagePlus className="h-3.5 w-3.5 text-amber-400" />
          Make Image
        </button>

        <button
          type="button"
          onClick={() => void copyText(buildInviteUrl(roomId, passphrase, true), 'invite')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-950/35 px-2.5 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-950/65"
          title={
            passphrase
              ? 'Copy 1-click invite link (includes room code + passphrase in URL hash)'
              : 'Copy 1-click invite link'
          }
        >
          {copiedMode === 'invite' ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : passphrase ? (
            <KeyRound className="h-3.5 w-3.5" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          {copiedMode === 'invite' ? 'Invite Copied!' : 'Copy Invite'}
        </button>

        {isAiRunner ? (
          <>
            <ModelQuickPicker onOpenBackendSettings={onOpenLlmSettings} compact />
            <button
              type="button"
              onClick={onOpenLlmSettings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-amber-500/40 hover:text-amber-200"
              title="Configure AI Horde, OpenAI-compatible Text LLM, or Image Gen backend"
            >
              <Sliders className="h-3.5 w-3.5" />
              AI Backend
            </button>
          </>
        ) : (
          <span
            className="inline-flex max-w-[220px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5 text-[11px] font-mono text-zinc-400"
            title="Active AI Runner and GM model"
          >
            <Cpu className="h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
            <span className="truncate">
              {runnerProfile ? `${runnerProfile.name}: ` : ''}
              {world.activeModelLabel || 'Remote LLM'}
            </span>
          </span>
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
          World &amp; Party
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
