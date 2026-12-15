import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FastForward,
  Image as ImageIcon,
  Info,
  Loader2,
  RefreshCw,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { useRpgStore } from '../store/useRpgStore';
import type { ToastVariant } from '../types/rpg';
import { JobProgressCard } from './JobProgressCard';

const VARIANT_STYLES: Record<
  ToastVariant,
  { border: string; bg: string; iconColor: string; titleColor: string }
> = {
  connected: {
    border: 'border-emerald-500/40',
    bg: 'bg-emerald-950/90',
    iconColor: 'text-emerald-400',
    titleColor: 'text-emerald-100',
  },
  reconnected: {
    border: 'border-sky-500/40',
    bg: 'bg-sky-950/90',
    iconColor: 'text-sky-400',
    titleColor: 'text-sky-100',
  },
  disconnected: {
    border: 'border-amber-500/40',
    bg: 'bg-amber-950/90',
    iconColor: 'text-amber-400',
    titleColor: 'text-amber-100',
  },
  success: {
    border: 'border-emerald-500/45',
    bg: 'bg-emerald-950/90',
    iconColor: 'text-emerald-400',
    titleColor: 'text-emerald-100',
  },
  info: {
    border: 'border-sky-500/35',
    bg: 'bg-zinc-900/95',
    iconColor: 'text-sky-400',
    titleColor: 'text-zinc-100',
  },
  warning: {
    border: 'border-amber-500/45',
    bg: 'bg-amber-950/90',
    iconColor: 'text-amber-400',
    titleColor: 'text-amber-100',
  },
  error: {
    border: 'border-rose-500/50',
    bg: 'bg-rose-950/92',
    iconColor: 'text-rose-400',
    titleColor: 'text-rose-100',
  },
};

function ToastIcon({ variant, className }: { variant: ToastVariant; className: string }) {
  switch (variant) {
    case 'connected':
      return <UserPlus className={className} />;
    case 'reconnected':
      return <RefreshCw className={className} />;
    case 'disconnected':
      return <UserMinus className={className} />;
    case 'success':
      return <CheckCircle2 className={className} />;
    case 'warning':
    case 'error':
      return <AlertTriangle className={className} />;
    case 'info':
      return <Info className={className} />;
  }
}

/**
 * Unified bottom-right notification & live job-progress stack.
 * Active GM / Image / Recovery jobs and transient notifications share ONE smartly stacked
 * pipeline so loading bars never clutter the Composer and new alerts stack cleanly alongside them.
 */
export function ToastContainer() {
  const toasts = useRpgStore((s) => s.toasts);
  const dismissToast = useRpgStore((s) => s.dismissToast);
  const roomId = useRpgStore((s) => s.roomId);
  const role = useRpgStore((s) => s.role);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const interruptedLlm = useRpgStore((s) => s.interruptedLlm);
  const interruptedImage = useRpgStore((s) => s.interruptedImage);
  const cancelGmGeneration = useRpgStore((s) => s.cancelGmGeneration);
  const cancelImageGeneration = useRpgStore((s) => s.cancelImageGeneration);
  const triggerGm = useRpgStore((s) => s.triggerGm);
  const commitInterruptedLlmDraft = useRpgStore((s) => s.commitInterruptedLlmDraft);
  const continueInterruptedLlmDraft = useRpgStore((s) => s.continueInterruptedLlmDraft);
  const retryInterruptedLlm = useRpgStore((s) => s.retryInterruptedLlm);
  const dismissInterruptedLlm = useRpgStore((s) => s.dismissInterruptedLlm);
  const retryInterruptedImage = useRpgStore((s) => s.retryInterruptedImage);
  const dismissInterruptedImage = useRpgStore((s) => s.dismissInterruptedImage);

  const isHost = role === 'host';
  const showAiJob = Boolean(roomId) && aiStatus.state !== 'idle';
  const showImageJob =
    Boolean(roomId) && (imageStatus.state === 'queued' || imageStatus.state === 'generating');
  const showInterruptedLlm = Boolean(roomId) && isHost && aiStatus.state === 'idle' && Boolean(interruptedLlm);
  const showInterruptedImage =
    Boolean(roomId) && isHost && imageStatus.state === 'idle' && Boolean(interruptedImage);

  const hasAnything =
    toasts.length > 0 ||
    showAiJob ||
    showImageJob ||
    showInterruptedLlm ||
    showInterruptedImage;

  if (!hasAnything) return null;

  const imgRunnerPrefix = imageStatus.runnerName ? `[${imageStatus.runnerName}] ` : '';
  const imgModelSuffix = imageStatus.model ? ` (${imageStatus.model})` : '';
  const imgLabel =
    imageStatus.state === 'generating'
      ? `${imgRunnerPrefix}Rendering illustration${imgModelSuffix}...`
      : imageStatus.queuePosition !== undefined
        ? `${imgRunnerPrefix}Image queued (#${imageStatus.queuePosition}${
            imageStatus.waitTime !== undefined ? `, ~${imageStatus.waitTime}s` : ''
          })${imgModelSuffix}`
        : `${imgRunnerPrefix}Racing AI Horde lanes${imgModelSuffix}...`;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed top-[7.25rem] left-1/2 z-[60] flex w-[22rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-col gap-1.5"
    >
      {/* Transient Notifications (errors, weather, joins, saves, etc.) */}
      {toasts.map((toast) => {
        const style = VARIANT_STYLES[toast.variant];
        return (
          <div
            key={toast.id}
            className={`cb-animate-toast pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 shadow-xl backdrop-blur-md transition-all ${style.border} ${style.bg}`}
          >
            <ToastIcon variant={toast.variant} className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconColor}`} />
            <div className="min-w-0 flex-1 text-xs">
              <div className={`font-semibold ${style.titleColor}`}>{toast.title}</div>
              {toast.description && (
                <div className="mt-0.5 leading-snug text-zinc-300/90">{toast.description}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}

      {/* Interrupted Text Generation Recovery Toast (Host) */}
      {showInterruptedLlm && interruptedLlm && (
        <div className="cb-animate-toast pointer-events-auto space-y-2 rounded-xl border border-amber-500/50 bg-amber-950/95 px-3.5 py-2.5 text-xs text-amber-100 shadow-xl backdrop-blur-md">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="min-w-0">
                <div className="font-semibold text-amber-100">
                  Interrupted GM Draft Recovered
                  {interruptedLlm.roundNumber ? ` (R${interruptedLlm.roundNumber})` : ''}
                </div>
                <p className="mt-0.5 text-[11px] text-amber-200/80">{interruptedLlm.reason}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissInterruptedLlm}
              className="rounded p-0.5 text-amber-300/80 hover:bg-amber-500/20 hover:text-amber-100"
              title="Dismiss & unlock round"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {interruptedLlm.partialText && (
            <div className="max-h-20 overflow-y-auto rounded-lg border border-amber-500/25 bg-zinc-950/85 px-2.5 py-1.5 text-[11px] leading-snug whitespace-pre-wrap text-zinc-200">
              {interruptedLlm.partialText}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {interruptedLlm.partialText && (
              <>
                <button
                  type="button"
                  onClick={commitInterruptedLlmDraft}
                  className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-1 text-[11px] font-semibold text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30"
                >
                  <Check className="h-3 w-3" />
                  Keep
                </button>
                <button
                  type="button"
                  onClick={() => void continueInterruptedLlmDraft()}
                  className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400"
                >
                  <FastForward className="h-3 w-3" />
                  Continue
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void retryInterruptedLlm()}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/25"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Interrupted Image Recovery Toast (Host) */}
      {showInterruptedImage && interruptedImage && (
        <div className="cb-animate-toast pointer-events-auto flex items-center justify-between gap-2 rounded-xl border border-emerald-500/45 bg-emerald-950/92 px-3.5 py-2.5 text-xs text-emerald-100 shadow-xl backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-2">
            <ImageIcon className="h-4 w-4 shrink-0 text-emerald-400" />
            <span className="truncate">
              Interrupted art:{' '}
              <strong className="text-emerald-200">
                {interruptedImage.imagePrompt?.slice(0, 42) || 'Scene render'}
              </strong>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => void retryInterruptedImage()}
              className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/30"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
            <button
              type="button"
              onClick={dismissInterruptedImage}
              className="rounded p-0.5 text-emerald-300 hover:bg-emerald-500/20"
              title="Dismiss"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Active GM Generation Progress Toast */}
      {showAiJob && (
        <div className="cb-animate-toast pointer-events-auto shadow-xl">
          <JobProgressCard
            status={aiStatus}
            titlePrefix="Chronicle"
            onCancel={cancelGmGeneration}
            onRetry={isHost ? () => void triggerGm('respond') : undefined}
          />
        </div>
      )}

      {/* Active Image Queue / Render Progress Toast */}
      {showImageJob && (
        <div className="cb-animate-toast pointer-events-auto flex items-center justify-between gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/92 px-3.5 py-2.5 text-xs text-emerald-100 shadow-xl backdrop-blur-md">
          <div className="flex min-w-0 items-center gap-2">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-400" />
            <div className="min-w-0">
              <div className="truncate font-semibold text-emerald-100">{imgLabel}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={cancelImageGeneration}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25"
          >
            <X className="h-3 w-3" />
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
