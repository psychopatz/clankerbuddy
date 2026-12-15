import { useEffect, useState } from 'react';
import { BookOpen, Brain, Bug, Download, FileText, HardDrive, ImageOff, Trash2, Zap } from 'lucide-react';
import { isDebugModeEnabled, setDebugModeEnabled } from '../../services/debug/debugMode';
import {
  exportRoomToJson,
  getAllSavedImagesStats,
  getRoomImageStats,
  getStorageUsageBytes,
} from '../../services/storage/localStore';
import { getMediaDbStats } from '../../services/storage/mediaDb';
import {
  exportChronicleToHtml,
  exportChronicleToMarkdown,
} from '../../services/storage/storyExport';
import { confirmAction } from '../../store/useConfirmStore';
import { useRpgStore } from '../../store/useRpgStore';
import type { RoomRecord } from '../../types/rpg';

export function SystemTab() {
  const roomId = useRpgStore((s) => s.roomId);
  const role = useRpgStore((s) => s.role);
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);
  const roundState = useRpgStore((s) => s.roundState);
  const entries = useRpgStore((s) => s.entries);
  const lastSeq = useRpgStore((s) => s.lastSeq);
  const roomCreatedAt = useRpgStore((s) => s.roomCreatedAt);
  const savedRooms = useRpgStore((s) => s.savedRooms);
  const computePolicy = useRpgStore((s) => s.computePolicy);
  const lastRagMeta = useRpgStore((s) => s.lastRagMeta);
  const setBalancingMode = useRpgStore((s) => s.setBalancingMode);
  const purgeRoomImages = useRpgStore((s) => s.purgeRoomImages);
  const purgeAllSavedImages = useRpgStore((s) => s.purgeAllSavedImages);

  const [idbStats, setIdbStats] = useState<{ count: number; bytes: number }>({
    count: 0,
    bytes: 0,
  });
  const [debugOn, setDebugOn] = useState<boolean>(() => isDebugModeEnabled());

  useEffect(() => {
    void getMediaDbStats().then(setIdbStats);
  }, [entries.length, savedRooms]);

  const storageKb = Math.round(getStorageUsageBytes() / 1024);
  const storagePct = Math.min(100, Math.round((storageKb / 5120) * 100));

  if (!roomId || !world || !role) {
    return (
      <div className="space-y-3">
        <div className="space-y-1.5 rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-200">
              <Bug className="h-3.5 w-3.5 text-emerald-400" />
              Debug &amp; Benchmark Panel
            </span>
            <button
              type="button"
              onClick={() => {
                const next = !debugOn;
                setDebugModeEnabled(next);
                setDebugOn(next);
                window.dispatchEvent(new CustomEvent('cr:debug-mode-changed', { detail: next }));
              }}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                debugOn
                  ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-100'
                  : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-emerald-500/40'
              }`}
            >
              {debugOn ? 'Debug ON' : 'Enable Debug'}
            </button>
          </div>
          <p className="text-[11px] text-zinc-400">
            Enables the floating Debug &amp; Benchmark drawer (Prompt Inspector, Decision log, Rule
            Trace, Wire P2P events, and 8-Invariant Lifecycle Benchmark).
          </p>
        </div>

        <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
          <div className="flex items-center justify-between text-zinc-300">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <HardDrive className="h-3.5 w-3.5 text-zinc-400" />
              localStorage Used
            </span>
            <span className="font-mono text-[11px] text-zinc-400">{storageKb} KB / 5120 KB</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
            <div className="h-full bg-amber-500 transition-all" style={{ width: `${storagePct}%` }} />
          </div>
          <p className="text-[10px] text-zinc-500">
            Join or create a room to access campaign export, chronicle download, and room-specific compute controls.
          </p>
        </div>
      </div>
    );
  }

  const isHost = role === 'host';

  const roomImgStats = getRoomImageStats({ entries, world });
  const allImgStats = getAllSavedImagesStats(savedRooms);
  const roomImgKb = Math.round(roomImgStats.bytes / 1024);
  const allImgKb = Math.max(
    Math.round(allImgStats.bytes / 1024),
    Math.round(idbStats.bytes / 1024)
  );
  const allImgCount = Math.max(allImgStats.imageCount, idbStats.count);

  const downloadBlob = (content: string, mime: string, filename: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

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
      roundState,
    };
    downloadBlob(exportRoomToJson(record), 'application/json', `clankersrealm-${roomId}.json`);
  };

  const handleExportStoryHtml = () => {
    const html = exportChronicleToHtml({ world, participants, entries });
    downloadBlob(html, 'text/html;charset=utf-8', `clankersrealm-${roomId}-storybook.html`);
  };

  const handleExportStoryMd = () => {
    const md = exportChronicleToMarkdown({ world, participants, entries });
    downloadBlob(md, 'text/markdown;charset=utf-8', `clankersrealm-${roomId}-chronicle.md`);
  };

  const handlePurgeRoomImages = async () => {
    if (roomImgStats.imageCount === 0) return;
    const ok = await confirmAction({
      title: 'Purge Images in This Room?',
      message: `Delete ${roomImgStats.imageCount} generated scene illustration${
        roomImgStats.imageCount === 1 ? '' : 's'
      } (~${roomImgKb} KB) from "${world.title}"?\n\nAll story text, character sheets, map progress, and avatars are kept intact.`,
      confirmLabel: 'Purge Room Images',
      cancelLabel: 'Keep Images',
      tone: 'warning',
    });
    if (ok) {
      purgeRoomImages();
    }
  };

  const handlePurgeAllImages = async () => {
    if (allImgStats.imageCount === 0) return;
    const ok = await confirmAction({
      title: 'Purge All Saved Scene Images?',
      message: `Delete ${allImgStats.imageCount} generated scene illustration${
        allImgStats.imageCount === 1 ? '' : 's'
      } (~${allImgKb} KB) across ALL locally saved campaigns?\n\nEvery story chronicle, character sheet, and avatar remains untouched.`,
      confirmLabel: 'Purge All Images',
      cancelLabel: 'Cancel',
      tone: 'danger',
    });
    if (ok) {
      purgeAllSavedImages();
    }
  };

  return (
    <>
      {/* Developer Debug Mode & 8-Invariant Benchmark Panel Toggle */}
      <div className="space-y-1.5 rounded-xl border border-emerald-500/30 bg-emerald-950/15 p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-200">
            <Bug className="h-3.5 w-3.5 text-emerald-400" />
            Debug &amp; Benchmark Panel
          </span>
          <button
            type="button"
            onClick={() => {
              const next = !debugOn;
              setDebugModeEnabled(next);
              setDebugOn(next);
              window.dispatchEvent(new CustomEvent('cr:debug-mode-changed', { detail: next }));
            }}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
              debugOn
                ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-100'
                : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-emerald-500/40'
            }`}
          >
            {debugOn ? 'Debug ON' : 'Enable Debug'}
          </button>
        </div>
        <p className="text-[11px] text-zinc-400">
          Enables the floating Debug &amp; Benchmark drawer (Prompt Inspector, Decision log, Rule
          Trace, Wire P2P events, and 8-Invariant Lifecycle Benchmark).
        </p>
      </div>

      {/* Compute Balancing Mode */}
      <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-200">
            <Zap className="h-3.5 w-3.5 text-emerald-400" />
            Compute Balancing
          </span>
          {isHost ? (
            <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
              <button
                type="button"
                onClick={() => setBalancingMode('auto')}
                className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold ${
                  computePolicy.balancingMode === 'auto'
                    ? 'bg-emerald-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Auto
              </button>
              <button
                type="button"
                onClick={() => setBalancingMode('manual')}
                className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold ${
                  computePolicy.balancingMode === 'manual'
                    ? 'bg-amber-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Pin
              </button>
            </div>
          ) : (
            <span className="text-[11px] font-medium text-emerald-300">
              {computePolicy.balancingMode === 'auto' ? 'Auto-Balanced' : 'Host Pinned'}
            </span>
          )}
        </div>
        <p className="text-[11px] leading-relaxed text-zinc-400">
          {computePolicy.balancingMode === 'auto'
            ? 'Spreads Text, Image & ONNX RAG across players sharing compute, prioritizing volunteered Server Managers with automatic failover.'
            : 'Use the Text / Img / RAG pin buttons under the Party tab to assign roles manually.'}
        </p>
      </div>

      {/* Semantic RAG Context Inspector */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <Brain className="h-3.5 w-3.5 text-violet-400" />
            Semantic RAG Inspector
          </h2>
          {lastRagMeta && (
            <span className="font-mono text-[10px] text-violet-300">{lastRagMeta.method}</span>
          )}
        </div>

        {lastRagMeta ? (
          <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 text-xs">
            <div className="flex items-center justify-between text-zinc-200">
              <span>Runner: {lastRagMeta.runnerName}</span>
              <span className="font-mono text-amber-300">~{lastRagMeta.estimatedTokens} tok</span>
            </div>
            <div className="truncate font-mono text-[10px] text-zinc-500">
              {lastRagMeta.model} · Recalled {lastRagMeta.recalledCount}/{lastRagMeta.poolSize}{' '}
              beats
            </div>
            {lastRagMeta.recalledExcerpts.length > 0 && (
              <div className="space-y-1 border-t border-zinc-800/80 pt-2">
                {lastRagMeta.recalledExcerpts.map((ex, i) => (
                  <div
                    key={i}
                    className="rounded-lg bg-zinc-950/80 px-2.5 py-1.5 text-[11px] leading-snug text-zinc-300"
                  >
                    {ex.roundNumber !== undefined && (
                      <span className="mr-1 font-semibold text-violet-300">
                        R{ex.roundNumber}:
                      </span>
                    )}
                    {ex.preview}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-500">
            RAG memory stats appear here once the chronicle grows past the recent sliding window.
          </div>
        )}
      </div>

      {/* Storage, Image Purge & Backup */}
      <div className="space-y-2.5 border-t border-zinc-800/80 pt-4">
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span className="inline-flex items-center gap-1.5">
            <HardDrive className="h-3.5 w-3.5" />
            localStorage Used
          </span>
          <span className="font-mono text-[11px] text-zinc-200">{storageKb} KB / 5120 KB</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
          <div
            className={`h-full transition-all ${storagePct > 80 ? 'bg-rose-400' : 'bg-amber-400'}`}
            style={{ width: `${Math.max(2, storagePct)}%` }}
          />
        </div>

        <div className="flex items-center justify-between text-[11px] text-zinc-400">
          <span>IndexedDB Scene Art</span>
          <span className="font-mono text-zinc-300">
            Room: {roomImgKb} KB ({roomImgStats.imageCount}) · All: {allImgKb} KB ({allImgCount})
          </span>
        </div>

        <div className="grid grid-cols-1 gap-1.5">
          <button
            type="button"
            disabled={roomImgStats.imageCount === 0}
            onClick={() => void handlePurgeRoomImages()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-950/25 px-3 py-2 text-xs font-medium text-amber-200 transition hover:bg-amber-950/45 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ImageOff className="h-3.5 w-3.5" />
            Purge This Room&apos;s Images ({roomImgKb} KB)
          </button>

          <button
            type="button"
            disabled={allImgCount === 0}
            onClick={() => void handlePurgeAllImages()}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-950/25 px-3 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-950/45 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Purge All Saved Images ({allImgKb} KB)
          </button>

          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <button
              type="button"
              onClick={handleExportStoryHtml}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/35 bg-sky-950/25 px-2.5 py-2 text-[11px] font-medium text-sky-200 transition hover:bg-sky-950/45"
              title="Download a self-contained illustrated HTML Story Book"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Story Book (.html)
            </button>
            <button
              type="button"
              onClick={handleExportStoryMd}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-[11px] font-medium text-zinc-200 transition hover:border-amber-500/40 hover:text-amber-200"
              title="Download chronicle as clean Markdown"
            >
              <FileText className="h-3.5 w-3.5" />
              Chronicle (.md)
            </button>
          </div>

          <button
            type="button"
            onClick={handleExport}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-amber-500/40 hover:text-amber-200"
          >
            <Download className="h-3.5 w-3.5" />
            Export Campaign JSON Backup
          </button>
        </div>
      </div>
    </>
  );
}
