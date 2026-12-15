import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Clock, Loader2, RefreshCw, X, Zap } from 'lucide-react';
import type { AiJobStatus } from '../types/rpg';

interface JobProgressCardProps {
  status: AiJobStatus;
  titlePrefix?: string;
  onCancel?: () => void;
  onRetry?: () => void;
  compact?: boolean;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function JobProgressCard({
  status,
  titlePrefix = '',
  onCancel,
  onRetry,
  compact = false,
}: JobProgressCardProps) {
  const [now, setNow] = useState(() => Date.now());
  const streamBoxRef = useRef<HTMLDivElement | null>(null);
  const isActive = status.state === 'queued' || status.state === 'generating';

  useEffect(() => {
    if (!isActive) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [isActive, status.startedAt]);

  useEffect(() => {
    const el = streamBoxRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [status.partialText]);

  if (status.state === 'idle') return null;

  if (status.state === 'error') {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
        <div className="flex min-w-0 items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span className="break-words leading-relaxed">
            {status.error || 'Generation failed or timed out.'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1 rounded-md bg-rose-500/20 px-2.5 py-1 text-xs font-medium text-rose-100 hover:bg-rose-500/30"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          )}
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-md p-1 text-rose-300 hover:bg-rose-500/20"
              title="Dismiss"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  const startedAt = status.startedAt ?? now;
  const elapsedSec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const timeoutSec = status.timeoutMs ? Math.round(status.timeoutMs / 1000) : 180;
  const nearTimeout = timeoutSec > 0 && elapsedSec >= Math.floor(timeoutSec * 0.72);

  // Compute progress bar percentage from explicit download/token progress or Horde ETA
  let progressPct: number | null = null;
  if (typeof status.progress === 'number' && Number.isFinite(status.progress)) {
    progressPct = Math.max(2, Math.min(100, Math.round(status.progress)));
  } else if (
    typeof status.tokensGenerated === 'number' &&
    typeof status.maxTokens === 'number' &&
    status.maxTokens > 0 &&
    status.tokensGenerated > 0
  ) {
    progressPct = Math.max(
      3,
      Math.min(98, Math.round((status.tokensGenerated / status.maxTokens) * 100))
    );
  } else if (status.waitTime !== undefined && status.waitTime >= 0) {
    const totalEst = Math.max(1, elapsedSec + status.waitTime);
    progressPct = Math.max(6, Math.min(95, Math.round((elapsedSec / totalEst) * 100)));
  }

  const runnerTag = status.runnerName ? `[${status.runnerName}] ` : '';
  const headline =
    status.phaseLabel ||
    (status.state === 'generating'
      ? `${runnerTag}${titlePrefix ? `${titlePrefix} — ` : ''}Generating response...`
      : status.queuePosition !== undefined
        ? `${runnerTag}Queued at #${status.queuePosition}${
            status.waitTime !== undefined ? ` · ETA ~${status.waitTime}s` : ''
          }`
        : `${runnerTag}Submitting request...`);

  const providerBadge =
    status.provider === 'engine-only'
      ? 'Engine Only (0ms)'
      : status.provider === 'onnx'
        ? 'Local ONNX'
        : status.provider === 'openai-compat'
          ? 'OpenAI-Compat'
          : status.provider === 'horde'
            ? 'AI Horde'
            : null;

  const hasLiveText = Boolean(status.partialText && status.partialText.trim().length > 0);

  return (
    <div
      className={`rounded-xl border border-amber-500/35 bg-amber-950/30 text-amber-100 ${
        compact ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-xs'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-400" />
          <span className="truncate font-medium text-amber-100">{headline}</span>
          {providerBadge && (
            <span className="hidden shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 sm:inline">
              {providerBadge}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {typeof status.tokensPerSec === 'number' && status.tokensPerSec > 0 && (
            <span
              className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300"
              title="Live generation speed"
            >
              <Zap className="h-2.5 w-2.5" />
              {status.tokensPerSec} tok/s
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1 font-mono text-[11px] ${
              nearTimeout ? 'font-semibold text-rose-300' : 'text-amber-300/90'
            }`}
            title={`Elapsed time vs ${formatClock(timeoutSec)} safety timeout`}
          >
            <Clock className="h-3 w-3" />
            {formatClock(elapsedSec)} / {formatClock(timeoutSec)}
          </span>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 px-2 py-0.5 text-[11px] text-amber-200 hover:bg-amber-500/20"
            >
              <X className="h-3 w-3" />
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* Progress Bar */}
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-900/90">
        {progressPct !== null ? (
          <div
            className="cb-progress-sheen h-full rounded-full bg-amber-400 transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        ) : (
          <div className="cb-progress-sheen h-full w-2/5 animate-pulse rounded-full bg-amber-400/80" />
        )}
      </div>

      {/* Live Streaming Output Preview */}
      {hasLiveText && (
        <div
          ref={streamBoxRef}
          className="mt-2 max-h-36 overflow-y-auto rounded-lg border border-zinc-800/90 bg-zinc-950/85 px-3 py-2 font-sans text-xs leading-relaxed whitespace-pre-wrap text-zinc-200"
        >
          {status.partialText}
          <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-amber-400 align-middle" />
        </div>
      )}

      {/* Sub-details: Model + Token Counter / Queue + Timeout hint */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] text-zinc-400">
        <span className="truncate font-mono">
          {status.model ? `Model: ${status.model}` : 'Waiting for worker assignment...'}
        </span>
        <div className="flex items-center gap-2">
          {typeof status.tokensGenerated === 'number' && status.tokensGenerated > 0 && (
            <span className="font-mono font-semibold text-amber-300">
              {status.tokensGenerated}
              {status.maxTokens ? ` / ${status.maxTokens}` : ''} tok
            </span>
          )}
          {typeof status.progress === 'number' && !status.tokensGenerated && (
            <span className="font-mono font-semibold text-amber-300">{status.progress}%</span>
          )}
          {status.queuePosition !== undefined && (
            <span className="font-mono text-amber-300">
              Queue #{status.queuePosition}
              {status.waitTime !== undefined ? ` · ~${status.waitTime}s` : ''}
            </span>
          )}
          {nearTimeout && (
            <span className="text-rose-300">Taking long — will auto-timeout soon or Cancel</span>
          )}
        </div>
      </div>
    </div>
  );
}
