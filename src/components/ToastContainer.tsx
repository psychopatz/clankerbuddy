import {
  AlertTriangle,
  CheckCircle2,
  Info,
  RefreshCw,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { useRpgStore } from '../store/useRpgStore';
import type { ToastVariant } from '../types/rpg';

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

export function ToastContainer() {
  const toasts = useRpgStore((s) => s.toasts);
  const dismissToast = useRpgStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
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
    </div>
  );
}
