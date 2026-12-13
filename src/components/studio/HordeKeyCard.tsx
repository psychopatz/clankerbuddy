import { useState } from 'react';
import { AlertTriangle, Eye, EyeOff, Loader2, Zap } from 'lucide-react';
import { isAnonymousHordeKey } from '../../services/horde/auth';
import { useRpgStore } from '../../store/useRpgStore';

interface HordeKeyCardProps {
  accent?: 'amber' | 'emerald';
  showFastModeToggle?: boolean;
}

export function HordeKeyCard({
  accent = 'amber',
  showFastModeToggle = false,
}: HordeKeyCardProps) {
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const hordeAccountStatus = useRpgStore((s) => s.hordeAccountStatus);
  const checkingHordeAccount = useRpgStore((s) => s.checkingHordeAccount);
  const updateLlmSettings = useRpgStore((s) => s.updateLlmSettings);
  const checkHordeAccount = useRpgStore((s) => s.checkHordeAccount);

  const [showKey, setShowKey] = useState(false);
  const isAnonKey = isAnonymousHordeKey(llmSettings.hordeApiKey);

  const borderClass =
    accent === 'emerald' ? 'border-emerald-500/25' : 'border-amber-500/25';
  const focusClass =
    accent === 'emerald' ? 'focus:border-emerald-500' : 'focus:border-amber-500';
  const btnClass =
    accent === 'emerald'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
      : 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25';

  return (
    <div className={`space-y-2 rounded-xl border ${borderClass} bg-zinc-900/50 p-3.5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-semibold text-zinc-200">
          AI Horde API Key{' '}
          <span className="font-normal text-zinc-400">
            (default: <code>00000</code> anonymous)
          </span>
        </label>
        {hordeAccountStatus && (
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
              hordeAccountStatus.anonymous
                ? 'bg-zinc-800 text-zinc-300'
                : 'bg-emerald-500/20 text-emerald-300'
            }`}
          >
            {hordeAccountStatus.username} ·{' '}
            {hordeAccountStatus.anonymous
              ? 'Anon tier'
              : `${hordeAccountStatus.kudos.toLocaleString()} kudos`}
          </span>
        )}
      </div>

      <div className="flex gap-2">
        <input
          type={showKey ? 'text' : 'password'}
          value={llmSettings.hordeApiKey}
          onChange={(e) => updateLlmSettings({ hordeApiKey: e.target.value })}
          placeholder="00000 (anonymous free play)"
          className={`flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 ${focusClass} focus:outline-none`}
        />
        <button
          type="button"
          onClick={() => setShowKey((v) => !v)}
          className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-zinc-400 hover:text-zinc-100"
          title={showKey ? 'Hide key' : 'Show key'}
        >
          {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
        <button
          type="button"
          disabled={checkingHordeAccount}
          onClick={() => void checkHordeAccount()}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:opacity-40 ${btnClass}`}
          title="Verify key and check kudos balance (used by party Auto-Balancer)"
        >
          {checkingHordeAccount ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Zap className="h-3.5 w-3.5" />
          )}
          Check Key
        </button>
      </div>

      {showFastModeToggle && (
        <>
          <p className="text-[11px] text-zinc-500">
            {isAnonKey
              ? 'Leave as 00000 for free anonymous play (normalized automatically to 0000000000). Register a free key at aihorde.net/register for higher priority.'
              : 'Registered Horde key detected — Auto-Balance will weight your kudos fairly across the party without ever sharing your key.'}
          </p>

          <div className="mt-2 rounded-xl border border-amber-500/30 bg-zinc-950/75 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                <Zap
                  className={`h-3.5 w-3.5 ${
                    llmSettings.hordeFastMode ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                />
                Fast Mode (Allow &lt;7B / Small Models)
              </div>
              <button
                type="button"
                onClick={() =>
                  updateLlmSettings({ hordeFastMode: !llmSettings.hordeFastMode })
                }
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                  llmSettings.hordeFastMode
                    ? 'border-amber-400/70 bg-amber-500 text-zinc-950 hover:bg-amber-400'
                    : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                }`}
              >
                {llmSettings.hordeFastMode ? 'Fast Mode ON' : 'Quality 7B+ Only'}
              </button>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">
              {llmSettings.hordeFastMode ? (
                <span className="inline-flex items-start gap-1.5 text-amber-200/90">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>
                    <strong>Warning:</strong> Unlocks fast 0.6B–4B workers when larger AI Horde
                    models are congested and uses a compact prompt. Replies are much faster, but
                    story memory and prose coherence are noticeably lower.
                  </span>
                </span>
              ) : (
                'Default quality guard: filters out sub-7B & debug Horde workers and keeps a sticky session model for coherent scenes.'
              )}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
