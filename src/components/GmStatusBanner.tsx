import { AlertTriangle, Check, FastForward, Image as ImageIcon, Loader2, RefreshCw, X } from 'lucide-react';
import { useRpgStore } from '../store/useRpgStore';
import { JobProgressCard } from './JobProgressCard';

export function GmStatusBanner() {
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const interruptedLlm = useRpgStore((s) => s.interruptedLlm);
  const interruptedImage = useRpgStore((s) => s.interruptedImage);
  const role = useRpgStore((s) => s.role);
  const cancelGmGeneration = useRpgStore((s) => s.cancelGmGeneration);
  const cancelImageGeneration = useRpgStore((s) => s.cancelImageGeneration);
  const triggerGm = useRpgStore((s) => s.triggerGm);
  const commitInterruptedLlmDraft = useRpgStore((s) => s.commitInterruptedLlmDraft);
  const continueInterruptedLlmDraft = useRpgStore((s) => s.continueInterruptedLlmDraft);
  const retryInterruptedLlm = useRpgStore((s) => s.retryInterruptedLlm);
  const dismissInterruptedLlm = useRpgStore((s) => s.dismissInterruptedLlm);
  const retryInterruptedImage = useRpgStore((s) => s.retryInterruptedImage);
  const dismissInterruptedImage = useRpgStore((s) => s.dismissInterruptedImage);

  const hasAnything =
    aiStatus.state !== 'idle' ||
    imageStatus.state !== 'idle' ||
    Boolean(interruptedLlm) ||
    Boolean(interruptedImage);

  if (!hasAnything) return null;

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

        {/* Interrupted Text Generation Recovery Card (Host) */}
        {isHost && aiStatus.state === 'idle' && interruptedLlm && (
          <div className="cb-animate-card space-y-2.5 rounded-xl border border-amber-500/45 bg-amber-950/40 px-4 py-3 text-xs text-amber-100 backdrop-blur-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  <div className="font-semibold text-amber-100">
                    Interrupted GM Generation Recovered
                    {interruptedLlm.roundNumber ? ` (Round ${interruptedLlm.roundNumber})` : ''}
                  </div>
                  <p className="mt-0.5 text-[11px] text-amber-200/80">{interruptedLlm.reason}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissInterruptedLlm}
                className="rounded p-1 text-amber-300/75 hover:bg-amber-500/20 hover:text-amber-100"
                title="Dismiss & unlock round"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {interruptedLlm.partialText && (
              <div className="max-h-28 overflow-y-auto rounded-lg border border-amber-500/25 bg-zinc-950/80 px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap text-zinc-200">
                {interruptedLlm.partialText}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {interruptedLlm.partialText && (
                <>
                  <button
                    type="button"
                    onClick={commitInterruptedLlmDraft}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Keep Partial Draft
                  </button>
                  <button
                    type="button"
                    onClick={() => void continueInterruptedLlmDraft()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
                  >
                    <FastForward className="h-3.5 w-3.5" />
                    Keep &amp; Continue GM
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => void retryInterruptedLlm()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/25"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Fresh
              </button>
              <button
                type="button"
                onClick={dismissInterruptedLlm}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Dismiss &amp; Unlock
              </button>
            </div>
          </div>
        )}

        {/* Interrupted Image Generation Recovery Card (Host) */}
        {isHost && imageStatus.state === 'idle' && interruptedImage && (
          <div className="cb-animate-card flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-950/35 px-3.5 py-2.5 text-xs text-emerald-100">
            <div className="flex min-w-0 items-center gap-2">
              <ImageIcon className="h-4 w-4 shrink-0 text-emerald-400" />
              <span className="truncate">
                Interrupted scene illustration:{' '}
                <strong className="text-emerald-200">
                  {interruptedImage.imagePrompt?.slice(0, 75) || 'Scene render'}
                </strong>
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void retryInterruptedImage()}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/30"
              >
                <RefreshCw className="h-3 w-3" />
                Retry Render
              </button>
              <button
                type="button"
                onClick={dismissInterruptedImage}
                className="rounded-md p-1 text-emerald-300 hover:bg-emerald-500/20"
                title="Dismiss"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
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
