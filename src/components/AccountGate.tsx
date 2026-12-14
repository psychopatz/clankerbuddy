import { useState } from 'react';
import {
  ArrowRight,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { PLAYER_COLORS } from '../data/presets';
import { confirmAction } from '../store/useConfirmStore';
import { useRpgStore } from '../store/useRpgStore';
import type { ParsedInvite } from '../utils/invite';
import { AvatarBadge } from './AvatarBadge';
import { AvatarGeneratorControl } from './AvatarGeneratorControl';
import { ClankersRealmLogo, ClankersRealmWordmark } from './ClankersRealmLogo';

interface AccountGateProps {
  pendingInvite: ParsedInvite | null;
  onDismissInvite?: () => void;
  onOpenSettings?: () => void;
}

export function AccountGate({
  pendingInvite,
  onDismissInvite,
  onOpenSettings,
}: AccountGateProps) {
  const accounts = useRpgStore((s) => s.accounts);
  const createLocalAccount = useRpgStore((s) => s.createLocalAccount);
  const selectLocalAccount = useRpgStore((s) => s.selectLocalAccount);
  const deleteLocalAccount = useRpgStore((s) => s.deleteLocalAccount);

  const [showCreateForm, setShowCreateForm] = useState(accounts.length === 0);
  const [handle, setHandle] = useState('');
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | undefined>(undefined);
  const [color, setColor] = useState(PLAYER_COLORS[accounts.length % PLAYER_COLORS.length]);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHandle = handle.trim().replace(/^@+/, '');

    if (cleanHandle.length < 2) {
      setError('Enter a player handle (at least 2 characters).');
      return;
    }

    setError(null);
    createLocalAccount({
      handle: cleanHandle,
      color,
      avatarDataUrl,
    });
  };

  return (
    <div className="relative flex min-h-full items-center justify-center overflow-hidden px-4 py-10 text-zinc-100">
      {/* Zero-lag GPU-cached static blurred realm crest watermark (rasterized once, 0 per-frame blur cost) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden select-none"
      >
        <div className="transform-gpu opacity-[0.11] blur-[12px]">
          <ClankersRealmLogo size={460} animated={false} />
        </div>
      </div>

      {onOpenSettings && (
        <button
          type="button"
          onClick={onOpenSettings}
          className="fixed top-4 right-4 z-20 inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/85 px-3 py-2 text-xs font-medium text-zinc-200 backdrop-blur-md transition hover:border-amber-500/45 hover:text-amber-200"
          title="Open Settings"
        >
          <Settings className="h-3.5 w-3.5 text-amber-400" />
          Settings
        </button>
      )}
      <div className="relative z-10 w-full max-w-lg space-y-5">
        <div className="text-center">
          <div className="mb-3 flex justify-center">
            <ClankersRealmLogo size={88} />
          </div>
          <div className="mb-2.5 flex justify-center">
            <ClankersRealmWordmark size="hero" />
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[11px] font-medium text-amber-300">
            <Sparkles className="h-3 w-3" />
            Local Player Account · Serverless P2P RPG
          </div>
          <h2 className="mt-3 text-xl font-bold tracking-tight text-zinc-100 sm:text-2xl">
            {accounts.length > 0 && !showCreateForm
              ? 'Choose Your Player Account'
              : 'Create Your Player Account'}
          </h2>
          <p className="mt-1.5 text-sm text-zinc-400">
            Account identity only — your character, stats, skills/spells, and gear are created per
            campaign session in <code className="text-zinc-300">localStorage</code>.
          </p>
        </div>

        {pendingInvite && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-sky-500/30 bg-sky-950/30 p-3.5 text-xs text-sky-200">
            <div className="flex items-start gap-3">
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
              <div>
                <div className="font-semibold">
                  Invited to room{' '}
                  <code className="rounded bg-sky-950 px-1.5 py-0.5">{pendingInvite.roomId}</code>
                </div>
                <p className="mt-0.5 text-sky-300/80">
                  Pick or create your account below to join and build your character for this world.
                </p>
              </div>
            </div>
            {onDismissInvite && (
              <button
                type="button"
                onClick={onDismissInvite}
                className="rounded-lg p-1 text-sky-300/70 hover:bg-sky-500/20 hover:text-sky-100"
                title="Dismiss invite and clear URL room link"
                aria-label="Dismiss invite"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        {accounts.length > 0 && !showCreateForm ? (
          <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5">
            <div className="space-y-2">
              {accounts.map((acct) => (
                <div
                  key={acct.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/80 p-3 transition hover:border-amber-500/40"
                >
                  <button
                    type="button"
                    onClick={() => selectLocalAccount(acct.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <AvatarBadge
                      name={acct.handle}
                      color={acct.color}
                      avatarDataUrl={acct.avatarDataUrl}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="truncate font-mono text-sm font-semibold text-zinc-100">
                        @{acct.handle}
                      </div>
                      <div className="text-[11px] text-zinc-500">
                        Local account · per-room characters
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => selectLocalAccount(acct.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
                    >
                      Continue
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void confirmAction({
                          title: 'Delete Local Account?',
                          message: `Permanently delete local account @${acct.handle} from this device?`,
                          confirmLabel: 'Delete Account',
                          cancelLabel: 'Keep Account',
                          tone: 'danger',
                        }).then((ok) => {
                          if (ok) deleteLocalAccount(acct.id);
                        });
                      }}
                      className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-950/50 hover:text-rose-300"
                      title="Delete local account"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowCreateForm(true)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 py-2.5 text-xs font-medium text-zinc-300 hover:border-amber-500/50 hover:text-amber-200"
            >
              <Plus className="h-4 w-4" />
              Create Another Player Account
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleCreate}
            className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5"
          >
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Player Account Handle *
              </label>
              <input
                type="text"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="e.g., psychopatz"
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 font-mono text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-zinc-500">
                Your account login only — no character or gear is tied to this handle.
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Account Badge Color
              </label>
              <div className="flex flex-wrap gap-2">
                {PLAYER_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`h-7 w-7 rounded-full transition ${
                      color === c ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-zinc-900' : 'opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Badge color ${c}`}
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Account Avatar (Optional)
              </label>
              <AvatarGeneratorControl
                name={handle || 'Player'}
                persona={`Account @${handle || 'player'}`}
                color={color}
                avatarDataUrl={avatarDataUrl}
                onChange={setAvatarDataUrl}
              />
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/35 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              {accounts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Back
                </button>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-400"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Save Account &amp; Continue
              </button>
            </div>
          </form>
        )}

        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-zinc-500">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500/80" />
          Zero servers, zero sign-ups — saved locally in this browser.
        </p>
      </div>
    </div>
  );
}
