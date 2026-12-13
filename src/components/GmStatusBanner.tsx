import { Image as ImageIcon, Loader2, X } from 'lucide-react';
import { useRpgStore } from '../store/useRpgStore';
import { JobProgressCard } from './JobProgressCard';

export function GmStatusBanner() {
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const role = useRpgStore((s) => s.role);
  const cancelGmGeneration = useRpgStore((s) => s.cancelGmGeneration);
  const cancelImageGeneration = useRpgStore((s) => s.cancelImageGeneration);
  const triggerGm = useRpgStore((s) => s.triggerGm);

  if (aiStatus.state === 'idle' && imageStatus.state === 'idle') return null;

  const isHost = role === 'host';
  const imgRunnerPrefix = imageStatus.runnerName ? `[${imageStatus.runnerName}] ` : '';
  const imgModelSuffix = imageStatus.model ? ` (${imageStatus.model})` : '';
  const imgLabel =
    imageStatus.state === 'generating'
      ? `${imgRunnerPrefix}Rendering scene illustration${imgModelSuffix}...`
      : imageStatus.queuePosition !== undefined
        ? `${imgRunnerPrefix}Image queued (#${imageStatus.queuePosition}${
            imageStatus.waitTime !== undefined ? `, ~${imageStatus.waitTime}s` : ''
          })${imgModelSuffix}`
        : `${imgRunnerPrefix}Racing AI Horde lanes${imgModelSuffix}...`;

  return (
    <div className="shrink-0 space-y-1.5 px-4 pb-1.5">
      <div className="mx-auto max-w-3xl space-y-1.5">
        {aiStatus.state !== 'idle' && (
          <JobProgressCard
            status={aiStatus}
            titlePrefix="Game Master"
            onCancel={cancelGmGeneration}
            onRetry={isHost ? () => void triggerGm('respond') : undefined}
          />
        )}

        {(imageStatus.state === 'queued' || imageStatus.state === 'generating') && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-950/30 px-3.5 py-2 text-xs text-emerald-100">
            <div className="flex items-center gap-2">
              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-400" />
              <span>{imgLabel}</span>
            </div>
            <button
              type="button"
              onClick={cancelImageGeneration}
              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 px-2 py-0.5 text-[11px] text-emerald-200 hover:bg-emerald-500/20"
            >
              <X className="h-3 w-3" />
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
