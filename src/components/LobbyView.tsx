import { useRef, useState } from 'react';
import {
  Dices,
  FolderOpen,
  KeyRound,
  Lock,
  Play,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  User,
  Users,
} from 'lucide-react';
import { PLAYER_COLORS, WORLD_PRESETS } from '../data/presets';
import { getStorageUsageBytes } from '../services/storage/localStore';
import { useRpgStore } from '../store/useRpgStore';
import type { GmTriggerMode } from '../types/rpg';
import { generatePassphrase, generateRoomId, parseInviteInput } from '../utils/invite';

interface LobbyViewProps {
  initialJoinRoomId?: string;
  initialJoinPassphrase?: string;
  onOpenHordeSettings: () => void;
}

export function LobbyView({
  initialJoinRoomId = '',
  initialJoinPassphrase = '',
  onOpenHordeSettings,
}: LobbyViewProps) {
  const localProfile = useRpgStore((s) => s.localProfile);
  const savedRooms = useRpgStore((s) => s.savedRooms);
  const updateLocalProfile = useRpgStore((s) => s.updateLocalProfile);
  const createRoom = useRpgStore((s) => s.createRoom);
  const resumeSavedRoom = useRpgStore((s) => s.resumeSavedRoom);
  const joinRoomAsGuest = useRpgStore((s) => s.joinRoomAsGuest);
  const deleteSavedRoom = useRpgStore((s) => s.deleteSavedRoom);
  const importSavedRoom = useRpgStore((s) => s.importSavedRoom);

  const [tab, setTab] = useState<'host' | 'join'>(initialJoinRoomId ? 'join' : 'host');

  // Host form state
  const [selectedPresetId, setSelectedPresetId] = useState(WORLD_PRESETS[0].id);
  const [title, setTitle] = useState(WORLD_PRESETS[0].world.title);
  const [setting, setSetting] = useState(WORLD_PRESETS[0].world.setting);
  const [openingScene, setOpeningScene] = useState(WORLD_PRESETS[0].world.openingScene);
  const [memoryNotes, setMemoryNotes] = useState(WORLD_PRESETS[0].world.memoryNotes);
  const [gmInstructions, setGmInstructions] = useState(WORLD_PRESETS[0].world.gmInstructions);
  const [triggerMode, setTriggerMode] = useState<GmTriggerMode>('both_acted');
  const [hostRoomId, setHostRoomId] = useState(() => generateRoomId());
  const [hostPassphrase, setHostPassphrase] = useState(() => generatePassphrase());

  // Join form state
  const [joinInput, setJoinInput] = useState(initialJoinRoomId);
  const [joinPassphrase, setJoinPassphrase] = useState(initialJoinPassphrase);
  const [resumePassphrases, setResumePassphrases] = useState<Record<string, string>>({});
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const applyPreset = (presetId: string) => {
    const preset = WORLD_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedPresetId(preset.id);
    setTitle(preset.world.title);
    setSetting(preset.world.setting);
    setOpeningScene(preset.world.openingScene);
    setMemoryNotes(preset.world.memoryNotes);
    setGmInstructions(preset.world.gmInstructions);
  };

  const handleHostStart = () => {
    createRoom({
      roomId: hostRoomId,
      passphrase: hostPassphrase,
      world: {
        title: title.trim() || 'Untitled Campaign',
        setting: setting.trim(),
        openingScene: openingScene.trim(),
        gmInstructions: gmInstructions.trim(),
        memoryNotes: memoryNotes.trim(),
        triggerMode,
      },
    });
  };

  const handleJoinInputChange = (val: string) => {
    const parsed = parseInviteInput(val);
    if (parsed && val.includes('#')) {
      setJoinInput(parsed.roomId);
      if (parsed.passphrase) {
        setJoinPassphrase(parsed.passphrase);
      }
      return;
    }
    setJoinInput(val);
  };

  const handleJoin = () => {
    const parsed = parseInviteInput(joinInput);
    if (!parsed) return;
    joinRoomAsGuest({
      roomId: parsed.roomId,
      passphrase: joinPassphrase || parsed.passphrase,
    });
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      importSavedRoom(text);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import JSON.');
    }
  };

  const sortedRooms = Object.values(savedRooms).sort((a, b) => b.updatedAt - a.updatedAt);
  const storageKb = Math.round(getStorageUsageBytes() / 1024);

  return (
    <div className="min-h-full bg-zinc-950 px-4 py-8 text-zinc-100">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              Zero-Backend P2P · WebRTC E2E · AI Horde
            </div>
            <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-zinc-50 sm:text-3xl">
              ClankerBuddy
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              Two-player tabletop AI RPG running purely in your browsers with localStorage saves.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenHordeSettings}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:border-amber-500/40 hover:text-amber-200"
          >
            <Sliders className="h-4 w-4 text-amber-400" />
            AI Horde Key & Models
          </button>
        </header>

        {/* Character Identity Card */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <User className="h-4 w-4 text-amber-400" />
            Your Character (Saved in localStorage)
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="md:col-span-4">
              <label className="mb-1 block text-xs text-zinc-400">Character Name</label>
              <input
                type="text"
                value={localProfile.name}
                onChange={(e) => updateLocalProfile({ name: e.target.value })}
                placeholder="e.g., Kael"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div className="md:col-span-6">
              <label className="mb-1 block text-xs text-zinc-400">
                Brief Persona / Traits (Injected into AI GM Prompt)
              </label>
              <input
                type="text"
                value={localProfile.persona}
                onChange={(e) => updateLocalProfile({ persona: e.target.value })}
                placeholder="e.g., Cynical field medic with a rusted revolver and steady hands."
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs text-zinc-400">Badge Color</label>
              <div className="flex h-[38px] items-center gap-1.5">
                {PLAYER_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => updateLocalProfile({ color })}
                    className={`h-5 w-5 rounded-full transition ${
                      localProfile.color === color
                        ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-950'
                        : ''
                    }`}
                    style={{ backgroundColor: color }}
                    aria-label={`Select color ${color}`}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Main Panel: Host or Join */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 lg:col-span-8">
            <div className="mb-5 flex gap-2 border-b border-zinc-800 pb-3">
              <button
                type="button"
                onClick={() => setTab('host')}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
                  tab === 'host'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'bg-zinc-900 text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Sparkles className="h-4 w-4" />
                Host Adventure
              </button>
              <button
                type="button"
                onClick={() => setTab('join')}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
                  tab === 'join'
                    ? 'bg-sky-500 text-zinc-950'
                    : 'bg-zinc-900 text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Users className="h-4 w-4" />
                Join Friend&apos;s Room
              </button>
            </div>

            {tab === 'host' ? (
              <div className="space-y-4">
                <div>
                  <label className="mb-2 block text-xs font-medium text-zinc-400">
                    Choose a Scenario Preset
                  </label>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {WORLD_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset.id)}
                        className={`rounded-xl border p-3 text-left transition ${
                          selectedPresetId === preset.id
                            ? 'border-amber-500/60 bg-amber-500/10'
                            : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
                        }`}
                      >
                        <div className="text-xs font-semibold text-zinc-100">{preset.label}</div>
                        <div className="mt-1 text-[11px] leading-snug text-zinc-400">
                          {preset.tagline}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-zinc-400">Campaign Title</label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-zinc-400">AI GM Turn Pacing</label>
                    <select
                      value={triggerMode}
                      onChange={(e) => setTriggerMode(e.target.value as GmTriggerMode)}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                    >
                      <option value="both_acted">Auto after both players act</option>
                      <option value="manual">Manual only (Ask GM button / /gm)</option>
                      <option value="every_turn">Auto after every player turn</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs text-zinc-400">World Setting</label>
                  <textarea
                    value={setting}
                    onChange={(e) => setSetting(e.target.value)}
                    rows={2}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Opening Scene</label>
                  <textarea
                    value={openingScene}
                    onChange={(e) => setOpeningScene(e.target.value)}
                    rows={3}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs text-zinc-400">Room Code</label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={hostRoomId}
                        onChange={(e) => setHostRoomId(e.target.value)}
                        className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setHostRoomId(generateRoomId())}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-zinc-400 hover:text-zinc-100"
                        title="Roll new room code"
                      >
                        <Dices className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 flex items-center gap-1 text-xs text-emerald-400">
                      <Lock className="h-3 w-3" />
                      Room Passphrase (AES-GCM E2E)
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={hostPassphrase}
                        onChange={(e) => setHostPassphrase(e.target.value)}
                        placeholder="Optional secret passphrase"
                        className="flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setHostPassphrase(generatePassphrase())}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-zinc-400 hover:text-zinc-100"
                        title="Generate random passphrase"
                      >
                        <KeyRound className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleHostStart}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400"
                >
                  <Play className="h-4 w-4" />
                  Launch Multiplayer Room as Host
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-zinc-400">
                  Paste either the full invite link or the room code from your Host. You don&apos;t need an
                  AI Horde API key—the Host runs AI generation and syncs the story directly to you over WebRTC.
                </p>

                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Room Code or Invite Link</label>
                  <input
                    type="text"
                    value={joinInput}
                    onChange={(e) => handleJoinInputChange(e.target.value)}
                    placeholder="e.g., ashen-lantern-4k9p or paste full #room=... URL"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 font-mono text-sm text-zinc-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-xs text-emerald-400">
                    <Lock className="h-3 w-3" />
                    Room Passphrase (if set by Host)
                  </label>
                  <input
                    type="text"
                    value={joinPassphrase}
                    onChange={(e) => setJoinPassphrase(e.target.value)}
                    placeholder="Enter shared passphrase"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 font-mono text-sm text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  disabled={!joinInput.trim()}
                  onClick={handleJoin}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Users className="h-4 w-4" />
                  Connect & Join Adventure
                </button>
              </div>
            )}
          </section>

          {/* Right Panel: LocalStorage Saved Adventures */}
          <section className="flex flex-col rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 lg:col-span-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <FolderOpen className="h-4 w-4 text-amber-400" />
                Saved Campaigns ({sortedRooms.length})
              </h2>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
              >
                <Upload className="h-3 w-3" />
                Import
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => void handleImportFile(e.target.files?.[0])}
              />
            </div>

            {importError && (
              <div className="mb-3 rounded-lg border border-rose-500/30 bg-rose-950/30 p-2 text-xs text-rose-300">
                {importError}
              </div>
            )}

            <div className="flex-1 space-y-2.5 overflow-y-auto">
              {sortedRooms.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-xs text-zinc-500">
                  No local adventures yet. Host or join a room and it will auto-save here.
                </div>
              ) : (
                sortedRooms.map((room) => (
                  <div
                    key={room.roomId}
                    className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-zinc-100">
                          {room.world.title}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                          {room.roomId} · {room.entries.length} entries
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Delete saved campaign "${room.world.title}"?`)) {
                            deleteSavedRoom(room.roomId);
                          }
                        }}
                        className="rounded p-1 text-zinc-500 hover:bg-rose-950/50 hover:text-rose-300"
                        title="Delete save"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={resumePassphrases[room.roomId] ?? ''}
                        onChange={(e) =>
                          setResumePassphrases((prev) => ({
                            ...prev,
                            [room.roomId]: e.target.value,
                          }))
                        }
                        placeholder="Passphrase (optional)"
                        className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-200 focus:border-amber-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          resumeSavedRoom(room.roomId, resumePassphrases[room.roomId] ?? '')
                        }
                        className="rounded-lg bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
                      >
                        Host
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="mt-4 border-t border-zinc-800 pt-3 text-[11px] text-zinc-500">
              Browser localStorage: {storageKb} KB / ~5120 KB
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
