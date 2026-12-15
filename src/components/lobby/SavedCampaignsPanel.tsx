import { useRef, useState } from 'react';
import { Trash2, Upload } from 'lucide-react';
import { getStorageUsageBytes } from '../../services/storage/localStore';
import { confirmAction } from '../../store/useConfirmStore';
import { useRpgStore } from '../../store/useRpgStore';

export function SavedCampaignsPanel() {
  const savedRooms = useRpgStore((s) => s.savedRooms);
  const resumeSavedRoom = useRpgStore((s) => s.resumeSavedRoom);
  const deleteSavedRoom = useRpgStore((s) => s.deleteSavedRoom);
  const importSavedRoom = useRpgStore((s) => s.importSavedRoom);

  const [resumePassphrases, setResumePassphrases] = useState<Record<string, string>>({});
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sortedRooms = Object.values(savedRooms).sort((a, b) => b.updatedAt - a.updatedAt);
  const storageKb = Math.round(getStorageUsageBytes() / 1024);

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

  return (
    <section className="space-y-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/45 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">
            Local Saved Campaigns ({sortedRooms.length})
          </h2>
          <p className="text-xs text-zinc-500">
            Browser localStorage used: {storageKb} KB / ~5120 KB
          </p>
        </div>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-amber-500/40 hover:text-amber-200"
        >
          <Upload className="h-3.5 w-3.5" />
          Import Campaign JSON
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
        <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 p-2.5 text-xs text-rose-300">
          {importError}
        </div>
      )}

      {sortedRooms.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 py-12 text-center text-sm text-zinc-500">
          No saved campaigns yet. Launch a new adventure or import a JSON backup.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sortedRooms.map((room) => (
            <div
              key={room.roomId}
              className="flex flex-col justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/80 p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-zinc-100">
                      {room.world.title}
                    </span>
                    <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] uppercase text-zinc-400">
                      {room.world.gameMode === 'freeform'
                        ? 'Freeform'
                        : room.world.gameMode === 'adventure'
                          ? 'Adventure'
                          : 'Round-Robin'}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-zinc-500">
                    {room.roomId} · {room.entries.length} entries
                  </div>
                  {room.world.location && (
                    <div className="mt-1 truncate text-xs text-zinc-400">{room.world.location}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void confirmAction({
                      title: 'Delete Saved Campaign?',
                      message: `Permanently delete "${room.world.title}" (${room.entries.length} story entries) from localStorage? Export a JSON backup first if you want to keep it.`,
                      confirmLabel: 'Delete Campaign',
                      cancelLabel: 'Keep Save',
                      tone: 'danger',
                    }).then((ok) => {
                      if (ok) deleteSavedRoom(room.roomId);
                    });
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
                  className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    resumeSavedRoom(room.roomId, resumePassphrases[room.roomId] ?? '')
                  }
                  className="rounded-lg bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
                >
                  Resume
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
