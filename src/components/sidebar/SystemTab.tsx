import { Brain, Download, HardDrive, Zap } from 'lucide-react';
import { exportRoomToJson, getStorageUsageBytes } from '../../services/storage/localStore';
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
  const computePolicy = useRpgStore((s) => s.computePolicy);
  const lastRagMeta = useRpgStore((s) => s.lastRagMeta);
  const setBalancingMode = useRpgStore((s) => s.setBalancingMode);

  if (!roomId || !world || !role) return null;

  const isHost = role === 'host';
  const storageKb = Math.round(getStorageUsageBytes() / 1024);
  const storagePct = Math.min(100, Math.round((storageKb / 5120) * 100));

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
    const blob = new Blob([exportRoomToJson(record)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clankerbuddy-${roomId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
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

      {/* Storage & Backup */}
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
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:border-amber-500/40 hover:text-amber-200"
        >
          <Download className="h-3.5 w-3.5" />
          Export Campaign JSON Backup
        </button>
      </div>
    </>
  );
}
