import { AlertTriangle, Image as ImageIcon, Loader2, RefreshCw, X } from 'lucide-react';
import { isLocalAiRunner, useRpgStore } from '../store/useRpgStore';

export function GmStatusBanner() {
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const role = useRpgStore((s) => s.role);
  const aiRunnerPeerId = useRpgStore((s) => s.aiRunnerPeerId);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const participants = useRpgStore((s) => s.participants);
  const isAiRunner = useRpgStore(isLocalAiRunner);
  const cancelGmGeneration = useRpgStore((s) => s.cancelGmGeneration);
  const cancelImageGeneration = useRpgStore((s) => s.cancelImageGeneration);
  const triggerGm = useRpgStore((s) => s.triggerGm);

  if (aiStatus.state === 'idle' && imageStatus.state === 'idle') return null;

  const canControl = role === 'host' || isAiRunner;
  const runnerProfile =
    aiRunnerPeerId && aiRunnerPeerId !== selfPeerId
      ? Object.values(participants).find((p) => p.peerId === aiRunnerPeerId)
      : null;
  const runnerName = runnerProfile?.name ?? null;
  const runnerPrefix = runnerName ? `[${runnerName}'s LLM] ` : '';

  const aiModelSuffix = aiStatus.model ? ` (${aiStatus.model})` : '';
  const aiLabel =
    aiStatus.state === 'generating'
      ? `${runnerPrefix}Game Master is writing the next scene${aiModelSuffix}...`
      : aiStatus.queuePosition !== undefined
        ? `${runnerPrefix}Waiting in queue (#${aiStatus.queuePosition}${
            aiStatus.waitTime !== undefined ? `, ~${aiStatus.waitTime}s` : ''
          })${aiModelSuffix}`
        : `${runnerPrefix}Sending turn to Game Master${aiModelSuffix}...`;

  const imgModelSuffix = imageStatus.model ? ` (${imageStatus.model})` : '';
  const imgLabel =
    imageStatus.state === 'generating'
      ? `Rendering scene illustration${imgModelSuffix}...`
      : imageStatus.queuePosition !== undefined
        ? `Image queued (#${imageStatus.queuePosition}${
            imageStatus.waitTime !== undefined ? `, ~${imageStatus.waitTime}s` : ''
          })${imgModelSuffix}`
        : `Submitting scene illustration${imgModelSuffix}...`;

  return (
    <div className="space-y-1.5">
      {aiStatus.state === 'error' && (
        <div className="mx-4 mb-1 flex items-center justify-between gap-3 rounded-lg border border-rose-500/30 bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-200">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{aiStatus.error || 'LLM generation failed.'}</span>
          </div>
          {canControl && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void triggerGm('respond')}
                className="inline-flex items-center gap-1 rounded-md bg-rose-500/20 px-2.5 py-1 text-xs font-medium text-rose-100 hover:bg-rose-500/30"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
              <button
                type="button"
                onClick={cancelGmGeneration}
                className="rounded-md p-1 text-rose-300 hover:bg-rose-500/20"
                title="Dismiss"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {(aiStatus.state === 'queued' || aiStatus.state === 'generating') && (
        <div className="mx-4 mb-1 flex items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-950/30 px-3.5 py-2 text-sm text-amber-100">
          <div className="flex items-center gap-2.5">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-400" />
            <span>{aiLabel}</span>
          </div>
          {canControl && (
            <button
              type="button"
              onClick={cancelGmGeneration}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 px-2.5 py-1 text-xs text-amber-200 hover:bg-amber-500/20"
            >
              <X className="h-3.5 w-3.5" />
              Cancel
            </button>
          )}
        </div>
      )}

      {(imageStatus.state === 'queued' || imageStatus.state === 'generating') && (
        <div className="mx-4 mb-1 flex items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-100">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-400" />
            <span>{imgLabel}</span>
          </div>
          {canControl && (
            <button
              type="button"
              onClick={cancelImageGeneration}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 px-2 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-500/20"
            >
              <X className="h-3 w-3" />
              Cancel
            </button>
          )}
        </div>
      )}
    </div>
  );
}
