import { useEffect, useRef, useState } from 'react';
import { Clock, MapPin, Trash2, Upload, User } from 'lucide-react';
import { getStorageUsageBytes } from '../../services/storage/localStore';
import { getMediaDataUrl, isMediaRef } from '../../services/storage/mediaDb';
import {
  deriveSavedCampaignSummary,
  findSavedCampaignImageRef,
  formatRelativeSaveTime,
  getRoomLatestActivityTs,
  renderRoomSnapshotThumb,
  type SavedCampaignSummary,
} from '../../services/storage/savePreview';
import { confirmAction } from '../../store/useConfirmStore';
import { useRpgStore } from '../../store/useRpgStore';
import type { RoomRecord } from '../../types/rpg';

function CampaignPreviewBanner({
  room,
  summary,
}: {
  room: RoomRecord;
  summary: SavedCampaignSummary;
}) {
  const [thumbSrc, setThumbSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const ref = findSavedCampaignImageRef(room) || renderRoomSnapshotThumb(room);
      if (!ref) return;
      const resolved = isMediaRef(ref) ? await getMediaDataUrl(ref) : ref;
      if (!cancelled && resolved) {
        setThumbSrc(resolved);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [room]);

  const day = room.world?.clock?.day ?? 1;
  const rawWeather = room.world?.weather;
  const weather =
    typeof rawWeather === 'string'
      ? rawWeather
      : rawWeather?.customLabel || rawWeather?.kind || '';

  return (
    <div className="relative h-24 w-full overflow-hidden rounded-lg border border-zinc-800/90 bg-zinc-900">
      {thumbSrc ? (
        <img
          src={thumbSrc}
          alt={summary.title}
          className="h-full w-full object-cover opacity-85 transition duration-300 group-hover:scale-[1.03]"
          loading="lazy"
        />
      ) : (
        <div className="h-full w-full bg-gradient-to-br from-zinc-900 via-slate-900 to-zinc-950" />
      )}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/20 to-transparent" />
      {summary.scenarioBadge && (
        <div className="absolute top-1.5 left-1.5">
          <span className="rounded bg-zinc-950/80 px-1.5 py-0.5 text-[10px] font-medium text-emerald-200 backdrop-blur-xs">
            {summary.scenarioBadge}
          </span>
        </div>
      )}
      <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
        <span className="rounded bg-zinc-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200 backdrop-blur-xs">
          Day {day}
        </span>
        {weather && (
          <span className="rounded bg-zinc-950/80 px-1.5 py-0.5 text-[10px] capitalize text-sky-200 backdrop-blur-xs">
            {weather}
          </span>
        )}
      </div>
      <div className="absolute right-2 bottom-1.5 left-2 flex items-center justify-between gap-2 text-[10.5px] text-zinc-200">
        {summary.partyLabel ? (
          <span className="inline-flex min-w-0 items-center gap-1 truncate font-medium">
            <User className="h-3 w-3 shrink-0 text-amber-300" />
            <span className="truncate">{summary.partyLabel}</span>
          </span>
        ) : (
          <span />
        )}
        <span className="shrink-0 text-[10px] text-zinc-400">
          {room.entries.length} {room.entries.length === 1 ? 'log' : 'logs'}
        </span>
      </div>
    </div>
  );
}

export function SavedCampaignsPanel() {
  const savedRooms = useRpgStore((s) => s.savedRooms);
  const resumeSavedRoom = useRpgStore((s) => s.resumeSavedRoom);
  const deleteSavedRoom = useRpgStore((s) => s.deleteSavedRoom);
  const importSavedRoom = useRpgStore((s) => s.importSavedRoom);

  const [resumePassphrases, setResumePassphrases] = useState<Record<string, string>>({});
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sortedRooms = Object.values(savedRooms).sort(
    (a, b) => getRoomLatestActivityTs(b) - getRoomLatestActivityTs(a)
  );
  const storageMb = (getStorageUsageBytes() / (1024 * 1024)).toFixed(1);

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      importSavedRoom(text);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import save file.');
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/45 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">
            Saved Campaigns ({sortedRooms.length})
          </h2>
          <p className="text-xs text-zinc-500">Storage used: {storageMb} MB / ~5.0 MB</p>
        </div>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-amber-500/40 hover:text-amber-200"
        >
          <Upload className="h-3.5 w-3.5" />
          Import Save File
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
          No saved campaigns yet. Start a new adventure or import a save file.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sortedRooms.map((room) => {
            const summary = deriveSavedCampaignSummary(room);
            const savedAgo = formatRelativeSaveTime(getRoomLatestActivityTs(room));
            return (
              <div
                key={room.roomId}
                className="group flex flex-col justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 hover:border-zinc-700 transition"
              >
                <div className="space-y-2.5">
                  <CampaignPreviewBanner room={room} summary={summary} />

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div
                        className="truncate text-sm font-semibold text-zinc-100"
                        title={summary.title}
                      >
                        {summary.title}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-400">
                        {summary.location && (
                          <span className="flex min-w-0 items-center gap-1 truncate">
                            <MapPin className="h-3 w-3 shrink-0 text-zinc-500" />
                            <span className="truncate">{summary.location}</span>
                          </span>
                        )}
                        {savedAgo && (
                          <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-[10.5px] text-zinc-500">
                            <Clock className="h-2.5 w-2.5" />
                            {savedAgo}
                          </span>
                        )}
                      </div>
                      {summary.contextLine && (
                        <div className="mt-1 truncate text-[11px] text-zinc-500" title={summary.contextLine}>
                          {summary.contextLine}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void confirmAction({
                          title: 'Delete Saved Campaign?',
                          message: `Permanently delete "${summary.title}" (${room.entries.length} story entries)? Export a backup first if you want to keep it.`,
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
                    className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-200 focus:border-amber-500 focus:outline-none"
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
            );
          })}
        </div>
      )}
    </section>
  );
}
