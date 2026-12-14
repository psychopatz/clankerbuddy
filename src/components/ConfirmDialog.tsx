import { useEffect } from 'react';
import { AlertTriangle, ShieldAlert, X } from 'lucide-react';
import { useConfirmStore } from '../store/useConfirmStore';
import { ClankersRealmLogo } from './ClankersRealmLogo';

export function ConfirmDialog() {
  const active = useConfirmStore((s) => s.active);
  const respond = useConfirmStore((s) => s.respond);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        respond(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, respond]);

  if (!active) return null;

  const isDanger = active.tone === 'danger';

  return (
    <div
      onClick={() => respond(false)}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`cb-animate-modal w-full max-w-md overflow-hidden rounded-2xl border bg-zinc-950 shadow-2xl ${
          isDanger ? 'border-rose-500/45' : 'border-amber-500/45'
        }`}
      >
        <div
          className={`flex items-start justify-between gap-3 border-b px-5 py-3.5 ${
            isDanger
              ? 'border-rose-500/25 bg-rose-950/30'
              : 'border-amber-500/25 bg-amber-950/25'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <ClankersRealmLogo size={26} />
            {isDanger ? (
              <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            )}
            <h3 id="confirm-dialog-title" className="text-sm font-semibold text-zinc-100">
              {active.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => respond(false)}
            className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
            aria-label="Cancel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-4 text-xs leading-relaxed text-zinc-300 whitespace-pre-line">
          {active.message}
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-800 px-5 py-3">
          <button
            type="button"
            onClick={() => respond(false)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            {active.cancelLabel || 'Keep Going'}
          </button>
          <button
            type="button"
            onClick={() => respond(true)}
            className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
              isDanger
                ? 'bg-rose-500 text-zinc-950 hover:bg-rose-400'
                : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
            }`}
          >
            {active.confirmLabel || 'Continue'}
          </button>
        </div>
      </div>
    </div>
  );
}
