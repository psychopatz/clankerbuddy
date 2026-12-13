import { useRef, useState } from 'react';
import {
  ArrowRight,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import { PLAYER_COLORS } from '../data/presets';
import { generateCharacterBioFromIdea } from '../services/llm/autoFill';
import { confirmAction } from '../store/useConfirmStore';
import { useRpgStore } from '../store/useRpgStore';
import type { ParsedInvite } from '../utils/invite';
import { AutoTextarea } from './AutoTextarea';
import { AvatarBadge } from './AvatarBadge';
import { AvatarGeneratorControl } from './AvatarGeneratorControl';
import { ClankerBuddyLogo } from './ClankerBuddyLogo';

interface AccountGateProps {
  pendingInvite: ParsedInvite | null;
  onDismissInvite?: () => void;
}

export function AccountGate({ pendingInvite, onDismissInvite }: AccountGateProps) {
  const accounts = useRpgStore((s) => s.accounts);
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const createLocalAccount = useRpgStore((s) => s.createLocalAccount);
  const selectLocalAccount = useRpgStore((s) => s.selectLocalAccount);
  const deleteLocalAccount = useRpgStore((s) => s.deleteLocalAccount);
  const pushToast = useRpgStore((s) => s.pushToast);

  const [showCreateForm, setShowCreateForm] = useState(accounts.length === 0);
  const [handle, setHandle] = useState('');
  const [characterName, setCharacterName] = useState('');
  const [persona, setPersona] = useState('');
  const [bioSeedIdea, setBioSeedIdea] = useState('');
  const [bioBusy, setBioBusy] = useState(false);
  const [bioTakes, setBioTakes] = useState(0);
  const bioAbortRef = useRef<AbortController | null>(null);
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | undefined>(undefined);
  const [color, setColor] = useState(
    PLAYER_COLORS[accounts.length % PLAYER_COLORS.length]
  );
  const [error, setError] = useState<string | null>(null);

  const handleAutoFillBio = async () => {
    if (bioBusy) return;
    const ctrl = new AbortController();
    bioAbortRef.current = ctrl;
    setBioBusy(true);
    const seed = bioSeedIdea.trim() || persona.trim();
    if (!bioSeedIdea.trim() && persona.trim()) {
      setBioSeedIdea(persona.trim());
    }
    const nextTake = bioTakes + 1;
    try {
      const res = await generateCharacterBioFromIdea({
        characterName: characterName || handle || 'Adventurer',
        idea: seed,
        settings: llmSettings,
        variationSeed: nextTake,
        signal: ctrl.signal,
      });
      setPersona(res.bio);
      setBioTakes(nextTake);
      pushToast({
        variant: 'success',
        title: 'Character bio generated',
        description: `Written via ${res.model}. Click Regenerate for another take.`,
        durationMs: 2800,
      });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        pushToast({
          variant: 'error',
          title: 'Bio auto-fill failed',
          description: err instanceof Error ? err.message : 'Try again or write your own.',
        });
      }
    } finally {
      setBioBusy(false);
      if (bioAbortRef.current === ctrl) bioAbortRef.current = null;
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHandle = handle.trim().replace(/^@+/, '');
    const cleanChar = characterName.trim();

    if (cleanHandle.length < 2) {
      setError('Enter a player handle (at least 2 characters).');
      return;
    }
    if (cleanChar.length < 1) {
      setError('Enter a character name so the Game Master knows how to address you.');
      return;
    }

    setError(null);
    createLocalAccount({
      handle: cleanHandle,
      characterName: cleanChar,
      persona,
      color,
      avatarDataUrl,
    });
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-zinc-950 px-4 py-10 text-zinc-100">
      <div className="w-full max-w-lg space-y-5">
        <div className="text-center">
          <div className="mb-3 flex justify-center">
            <ClankerBuddyLogo size={52} />
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-300">
            <Sparkles className="h-3.5 w-3.5" />
            ClankerBuddy · Local Player Identity
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-zinc-50 sm:text-3xl">
            {accounts.length > 0 && !showCreateForm
              ? 'Choose Your Local Profile'
              : 'Create Your Local Player Account'}
          </h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            Stored strictly in your browser&apos;s <code className="text-zinc-300">localStorage</code>{' '}
            so the AI Game Master can tell every player apart in 2+ player parties.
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
                  Create or select your local profile below and you&apos;ll be taken straight to
                  join this adventure.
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
                      name={acct.characterName}
                      color={acct.color}
                      avatarDataUrl={acct.avatarDataUrl}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-zinc-100">
                          {acct.characterName}
                        </span>
                        <span className="truncate font-mono text-xs text-zinc-500">
                          @{acct.handle}
                        </span>
                      </div>
                      {acct.persona && (
                        <p className="mt-0.5 truncate text-xs text-zinc-400">{acct.persona}</p>
                      )}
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
                          title: 'Delete Local Profile?',
                          message: `Permanently delete local profile "${acct.characterName}" (@${acct.handle}) and its saved avatar from this device?`,
                          confirmLabel: 'Delete Profile',
                          cancelLabel: 'Keep Profile',
                          tone: 'danger',
                        }).then((ok) => {
                          if (ok) deleteLocalAccount(acct.id);
                        });
                      }}
                      className="rounded-lg p-1.5 text-zinc-500 hover:bg-rose-950/50 hover:text-rose-300"
                      title="Delete local profile"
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
              Create Another Local Profile
            </button>
          </div>
        ) : (
          <form
            onSubmit={handleCreate}
            className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Player Handle <span className="text-amber-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={handle}
                  onChange={(e) => {
                    const val = e.target.value;
                    setHandle(val);
                    if (!characterName.trim()) {
                      setCharacterName(val.replace(/^@+/, ''));
                    }
                  }}
                  placeholder="e.g., psychopatz"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-zinc-500">
                  Identifies your client across multiplayer rooms.
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Character Name <span className="text-amber-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={characterName}
                  onChange={(e) => setCharacterName(e.target.value)}
                  placeholder="e.g., Kael"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-zinc-500">
                  Name the AI Game Master calls you in-story.
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-zinc-300">
                  Character Bio / Class / Traits
                </label>
                {bioBusy ? (
                  <button
                    type="button"
                    onClick={() => bioAbortRef.current?.abort()}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] text-amber-200"
                  >
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Writing...
                    <X className="h-3 w-3" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleAutoFillBio()}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
                    title="Type a 2-word idea or leave blank, and AI will expand it into a full RPG bio"
                  >
                    {bioTakes > 0 ? (
                      <>
                        <RefreshCw className="h-3 w-3" />
                        Regenerate Bio
                      </>
                    ) : (
                      <>
                        <Wand2 className="h-3 w-3" />
                        AI Auto-Fill Bio
                      </>
                    )}
                  </button>
                )}
              </div>
              <AutoTextarea
                minRows={2}
                maxHeightPx={160}
                value={persona}
                onChange={(e) => {
                  setPersona(e.target.value);
                  if (!e.target.value.trim()) {
                    setBioSeedIdea('');
                    setBioTakes(0);
                  }
                }}
                placeholder="Type a rough idea (e.g., grumpy dwarf medic) & click AI Auto-Fill, or write your full bio..."
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 text-sm leading-relaxed text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Character Portrait Avatar (AI Generate or Upload)
              </label>
              <AvatarGeneratorControl
                name={characterName || handle || 'Adventurer'}
                persona={persona}
                color={color}
                avatarDataUrl={avatarDataUrl}
                onChange={setAvatarDataUrl}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">Badge Color</label>
              <div className="flex items-center gap-2">
                {PLAYER_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`h-6 w-6 rounded-full transition ${
                      color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-950' : ''
                    }`}
                    style={{ backgroundColor: c }}
                    aria-label={`Select color ${c}`}
                  />
                ))}
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              {accounts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Back
                </button>
              )}
              <button
                type="submit"
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400"
              >
                <UserPlus className="h-4 w-4" />
                Save Local Profile &amp; Enter
              </button>
            </div>

            <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              No servers, no sign-ups. Saved only on this device.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
