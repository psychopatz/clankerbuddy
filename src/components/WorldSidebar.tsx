import { BookMarked, Download, HardDrive, ScrollText, Users } from 'lucide-react';
import { PLAYER_COLORS } from '../data/presets';
import { exportRoomToJson, getStorageUsageBytes } from '../services/storage/localStore';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import type { GmTriggerMode, RoomRecord } from '../types/rpg';

export function WorldSidebar() {
  const roomId = useRpgStore((s) => s.roomId);
  const role = useRpgStore((s) => s.role);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const connectedPeerIds = useRpgStore((s) => s.connectedPeerIds);
  const activeAccount = useRpgStore(getActiveAccount);
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);
  const entries = useRpgStore((s) => s.entries);
  const lastSeq = useRpgStore((s) => s.lastSeq);
  const roomCreatedAt = useRpgStore((s) => s.roomCreatedAt);
  const updateActiveAccount = useRpgStore((s) => s.updateActiveAccount);
  const updateWorld = useRpgStore((s) => s.updateWorld);

  if (!roomId || !world || !role) return null;

  const isHost = role === 'host';
  const onlineSet = new Set([selfPeerId, ...connectedPeerIds]);
  const storageKb = Math.round(getStorageUsageBytes() / 1024);

  const handleExport = () => {
    const record: RoomRecord = {
      roomId,
      role,
      createdAt: roomCreatedAt || Date.now(),
      updatedAt: Date.now(),
      world,
      participants,
      entries,
      lastSeq,
    };
    const blob = new Blob([exportRoomToJson(record)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clankerbuddy-${roomId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <aside className="flex h-full w-full flex-col overflow-y-auto border-l border-zinc-800 bg-zinc-950 p-4 md:w-80 lg:w-96">
      <section className="mb-5 space-y-3">
        <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <Users className="h-3.5 w-3.5 text-amber-400" />
          Party Roster ({Object.keys(participants).length})
        </h2>
        <div className="space-y-2">
          {Object.values(participants).map((p) => {
            const online = onlineSet.has(p.peerId);
            const isSelf = p.peerId === selfPeerId;
            return (
              <div
                key={p.peerId}
                className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 font-semibold text-zinc-100">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: p.color }}
                    />
                    <span className="truncate">{p.name}</span>
                    {p.handle && (
                      <span className="truncate font-mono text-[10px] font-normal text-zinc-500">
                        @{p.handle}
                      </span>
                    )}
                    {isSelf && <span className="text-[10px] text-amber-400/80">(you)</span>}
                  </span>
                  <span className={online ? 'text-emerald-400' : 'text-zinc-500'}>
                    {online ? 'online' : 'offline'}
                  </span>
                </div>
                {p.persona && <p className="mt-1 text-zinc-400">{p.persona}</p>}
              </div>
            );
          })}
        </div>

        {activeAccount && (
          <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
            <div className="flex items-center justify-between text-[11px] font-medium text-zinc-400">
              <span>Your Character</span>
              <span className="font-mono text-zinc-500">@{activeAccount.handle}</span>
            </div>
            <input
              type="text"
              value={activeAccount.characterName}
              onChange={(e) => updateActiveAccount({ characterName: e.target.value })}
              placeholder="Character name"
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
            <textarea
              value={activeAccount.persona}
              onChange={(e) => updateActiveAccount({ persona: e.target.value })}
              rows={2}
              placeholder="Short bio, class, traits (read by AI GM)"
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
            <div className="flex items-center gap-1.5">
              {PLAYER_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => updateActiveAccount({ color })}
                  className={`h-5 w-5 rounded-full transition ${
                    activeAccount.color === color
                      ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-950'
                      : ''
                  }`}
                  style={{ backgroundColor: color }}
                  aria-label={`Select color ${color}`}
                />
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="mb-5 space-y-3 border-t border-zinc-800 pt-4">
        <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <BookMarked className="h-3.5 w-3.5 text-amber-400" />
          Story Memory (Lorebook)
        </h2>
        <p className="text-[11px] text-zinc-500">
          Pinned facts injected into every GM prompt so the AI remembers NPCs, items, and quests.
        </p>
        <textarea
          value={world.memoryNotes}
          disabled={!isHost}
          onChange={(e) => updateWorld({ memoryNotes: e.target.value })}
          rows={5}
          placeholder="- Key items, NPC names, active quests..."
          className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
        />
      </section>

      <section className="mb-5 space-y-3 border-t border-zinc-800 pt-4">
        <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <ScrollText className="h-3.5 w-3.5 text-amber-400" />
          World & GM Pacing
        </h2>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">GM Trigger Mode</label>
          <select
            value={world.triggerMode}
            disabled={!isHost}
            onChange={(e) => updateWorld({ triggerMode: e.target.value as GmTriggerMode })}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
          >
            <option value="all_acted">Auto after all active players act</option>
            <option value="manual">Manual only (Ask GM button or /gm)</option>
            <option value="every_turn">Auto after every in-character turn</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">World Setting</label>
          <textarea
            value={world.setting}
            disabled={!isHost}
            onChange={(e) => updateWorld({ setting: e.target.value })}
            rows={4}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">GM System Instructions</label>
          <textarea
            value={world.gmInstructions}
            disabled={!isHost}
            onChange={(e) => updateWorld({ gmInstructions: e.target.value })}
            rows={4}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
          />
        </div>
      </section>

      <section className="mt-auto space-y-2 border-t border-zinc-800 pt-4">
        <div className="flex items-center justify-between text-[11px] text-zinc-500">
          <span className="inline-flex items-center gap-1">
            <HardDrive className="h-3 w-3" />
            localStorage used
          </span>
          <span>{storageKb} KB / ~5120 KB</span>
        </div>
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
        >
          <Download className="h-3.5 w-3.5" />
          Export Campaign JSON
        </button>
      </section>
    </aside>
  );
}
