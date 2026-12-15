import { useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  ImagePlus,
  KeyRound,
  Lock,
  LogOut,
  Map as MapIcon,
  Radio,
  Settings,
  ShieldAlert,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { confirmAction } from '../store/useConfirmStore';
import { useRpgStore } from '../store/useRpgStore';
import { buildInviteUrl } from '../utils/invite';
import { ClankersRealmLogo } from './ClankersRealmLogo';
import { ModelQuickPicker } from './ModelQuickPicker';
import type { SettingsTabId } from './SettingsModal';

interface RoomHeaderProps {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onOpenSettings: (tab?: SettingsTabId) => void;
  onOpenImageModal: () => void;
  onOpenMapModal?: () => void;
}

export function RoomHeader({
  sidebarOpen,
  onToggleSidebar,
  onOpenSettings,
  onOpenImageModal,
  onOpenMapModal,
}: RoomHeaderProps) {
  const roomId = useRpgStore((s) => s.roomId);
  const passphrase = useRpgStore((s) => s.passphrase);
  const role = useRpgStore((s) => s.role);
  const onlineAccountIds = useRpgStore((s) => s.onlineAccountIds);
  const world = useRpgStore((s) => s.world);
  const synced = useRpgStore((s) => s.synced);
  const connectedPeerIds = useRpgStore((s) => s.connectedPeerIds);
  const relayHealth = useRpgStore((s) => s.relayHealth);
  const soundEnabled = useRpgStore((s) => s.soundEnabled);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const onnxLlmStatus = useRpgStore((s) => s.onnxLlmStatus);
  const toggleSound = useRpgStore((s) => s.toggleSound);
  const pushToast = useRpgStore((s) => s.pushToast);
  const leaveRoom = useRpgStore((s) => s.leaveRoom);

  const [copiedMode, setCopiedMode] = useState<'invite' | 'pass' | null>(null);

  if (!roomId || !world) return null;

  const onlineCount = Math.max(1, onlineAccountIds.length || connectedPeerIds.length + 1);
  const imageBusy = imageStatus.state === 'queued' || imageStatus.state === 'generating';
  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';

  const handleConfirmLeave = async () => {
    const warnings: string[] = [];
    if (role === 'host' && connectedPeerIds.length > 0) {
      warnings.push(
        `You are the Room Host — leaving will disconnect ${connectedPeerIds.length} online player${
          connectedPeerIds.length === 1 ? '' : 's'
        } until you resume the saved campaign.`
      );
    }
    if (aiBusy || imageBusy) {
      warnings.push('An active AI narration or image generation will be cancelled.');
    }
    if (onnxLlmStatus.state === 'loading') {
      warnings.push('An ONNX model is currently loading.');
    }
    const message =
      warnings.length > 0
        ? `${warnings.join('\n')}\n\nYour chronicle is auto-saved locally. Leave "${world.title}" now?`
        : `Leave "${world.title}" and return to the Lobby? Your progress is saved locally.`;

    const ok = await confirmAction({
      title: role === 'host' && connectedPeerIds.length > 0 ? 'Disconnect Party & Leave Room?' : 'Leave Room?',
      message,
      confirmLabel: 'Leave Room',
      cancelLabel: 'Stay in Room',
      tone: role === 'host' && connectedPeerIds.length > 0 ? 'danger' : 'warning',
    });
    if (ok) {
      void leaveRoom();
    }
  };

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
    <header className="relative z-30 shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/75 bg-zinc-950/68 px-2.5 py-1.5 backdrop-blur-md sm:gap-3 sm:px-4 sm:py-2.5">
      {/* Left: Clickable Brand Logo (returns to Lobby with warning) + Campaign Title */}
      <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
        <button
          type="button"
          onClick={() => void handleConfirmLeave()}
          className="group shrink-0 rounded-xl p-0.5 transition hover:scale-105 hover:bg-amber-500/15 focus:outline-none focus:ring-2 focus:ring-amber-500/50"
          title="Return to Landing / Lobby (warns before leaving)"
          aria-label="Return to Lobby"
        >
          <ClankersRealmLogo size={28} />
        </button>
        <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <h1 className="max-w-[42vw] truncate text-sm font-bold tracking-tight text-zinc-100 sm:max-w-none sm:text-base">
            {world.title}
          </h1>
          <span
            className={`hidden rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide sm:inline-block ${
              role === 'host'
                ? 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
                : 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30'
            }`}
          >
            {role}
          </span>
        </div>

        <div className="mt-0.5 hidden flex-wrap items-center gap-2.5 text-xs text-zinc-400 sm:flex">
          <code className="rounded bg-zinc-900 px-1.5 py-0.5 text-[11px] text-zinc-300">
            {roomId}
          </code>

          {passphrase ? (
            <button
              type="button"
              onClick={() => void copyText(passphrase, 'pass')}
              className="inline-flex items-center gap-1 rounded bg-emerald-950/50 px-1.5 py-0.5 text-[11px] text-emerald-400 hover:bg-emerald-950"
              title="Click to copy room passphrase"
            >
              <Lock className="h-3 w-3" />
              {copiedMode === 'pass' ? 'Key copied!' : passphrase}
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
              <ShieldAlert className="h-3 w-3" />
              Open
            </span>
          )}

          <span className="inline-flex items-center gap-1.5 text-[11px]">
            <span
              className={`h-2 w-2 rounded-full ${
                connectedPeerIds.length > 0 || role === 'host'
                  ? 'bg-emerald-400'
                  : role === 'guest' && !synced
                    ? 'animate-pulse bg-amber-400'
                    : 'bg-zinc-500'
              }`}
            />
            <Users className="h-3 w-3" />
            {role === 'host' || connectedPeerIds.length > 0
              ? `${onlineCount} online${role === 'host' && world.publicListing !== false ? ' · Public' : ''}`
              : synced
                ? 'Host offline'
                : 'Connecting...'}
          </span>

          <span
            className={`hidden items-center gap-1 text-[11px] sm:inline-flex ${
              relayHealth.connected > 0 ? 'text-emerald-400/80' : 'text-amber-400/80'
            }`}
            title="Public Nostr WebRTC signaling relays open"
          >
            <Radio className="h-3 w-3" />
            {relayHealth.connected}/{relayHealth.total || 4}
          </span>
        </div>
        </div>
      </div>

      {/* Right: Grouped Action Toolbar */}
      <div className="flex max-w-[62vw] shrink-0 flex-nowrap items-center gap-1 overflow-x-auto sm:max-w-none sm:flex-wrap sm:gap-1.5">
        {world.campaignMap && onOpenMapModal && (
          <button
            type="button"
            onClick={onOpenMapModal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
            title="Open Full Interactive World Map & Forecast"
          >
            <MapIcon className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Map</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => void copyText(buildInviteUrl(roomId, passphrase, true), 'invite')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
          title="Copy 1-click invite link"
        >
          {copiedMode === 'invite' ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : passphrase ? (
            <KeyRound className="h-3.5 w-3.5" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          {copiedMode === 'invite' ? 'Copied' : 'Invite'}
        </button>

        <button
          type="button"
          disabled={imageBusy}
          onClick={onOpenImageModal}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-amber-500/40 hover:text-amber-200 disabled:opacity-40"
          title="Generate a scene illustration"
        >
          <ImagePlus className="h-3.5 w-3.5 text-amber-400" />
          Image
        </button>

        <div className="mx-0.5 hidden h-5 w-px bg-zinc-800 sm:block" />

        <ModelQuickPicker onOpenBackendSettings={() => onOpenSettings('text')} compact />

        <button
          type="button"
          onClick={() => onOpenSettings('appearance')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-amber-500/40 hover:text-amber-200"
          title="Open Settings (Appearance, Audio, Text LLM, Image Gen, RAG & Sharing)"
        >
          <Settings className="h-3.5 w-3.5 text-amber-400" />
          Settings
        </button>

        <button
          type="button"
          onClick={onToggleSidebar}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
            sidebarOpen
              ? 'border-amber-500/45 bg-amber-500/15 text-amber-200'
              : 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          Panel
        </button>

        <button
          type="button"
          onClick={toggleSound}
          className={`inline-flex items-center justify-center rounded-lg border p-1.5 text-xs transition ${
            soundEnabled
              ? 'border-zinc-800 bg-zinc-900 text-zinc-200 hover:border-amber-500/40 hover:text-amber-200'
              : 'border-zinc-800 bg-zinc-900/50 text-zinc-500 hover:text-zinc-300'
          }`}
          title={soundEnabled ? 'Mute sounds' : 'Unmute sounds'}
        >
          {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={() => void handleConfirmLeave()}
          className="inline-flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:border-rose-500/40 hover:text-rose-300"
          title="Leave room and return to lobby"
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
