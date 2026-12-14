import { useEffect, useState } from 'react';
import { Globe, Lock, Radio, Users } from 'lucide-react';
import { subscribePublicRooms } from '../../services/transport/lobbyBeacon';
import { useRpgStore } from '../../store/useRpgStore';
import type { PublicRoomBeacon } from '../../types/rpg';
import { parseInviteInput } from '../../utils/invite';

interface JoinRoomPanelProps {
  initialJoinRoomId?: string;
  initialJoinPassphrase?: string;
  initialRequiresPassphrase?: boolean;
}

export function JoinRoomPanel({
  initialJoinRoomId = '',
  initialJoinPassphrase = '',
  initialRequiresPassphrase = false,
}: JoinRoomPanelProps) {
  const joinRoomAsGuest = useRpgStore((s) => s.joinRoomAsGuest);

  const [joinInput, setJoinInput] = useState(initialJoinRoomId);
  const [joinPassphrase, setJoinPassphrase] = useState(initialJoinPassphrase);
  const [joinNeedsPassphrase, setJoinNeedsPassphrase] = useState(
    initialRequiresPassphrase && !initialJoinPassphrase
  );
  const [publicRooms, setPublicRooms] = useState<PublicRoomBeacon[]>([]);

  useEffect(() => {
    return subscribePublicRooms(setPublicRooms);
  }, []);

  const handleJoinInputChange = (val: string) => {
    const parsed = parseInviteInput(val);
    if (parsed && val.includes('#')) {
      setJoinInput(parsed.roomId);
      if (parsed.passphrase) {
        setJoinPassphrase(parsed.passphrase);
        setJoinNeedsPassphrase(false);
      } else if (parsed.requiresPassphrase) {
        setJoinNeedsPassphrase(true);
      }
      return;
    }
    setJoinInput(val);
  };

  const handleJoin = () => {
    const parsed = parseInviteInput(joinInput);
    if (!parsed) return;
    joinRoomAsGuest({
      roomId: parsed.roomId,
      passphrase: joinPassphrase || parsed.passphrase,
    });
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      {/* Serverless Public Room Browser (Nostr Beacon Directory) */}
      <section className="space-y-2.5 rounded-2xl border border-sky-500/30 bg-zinc-900/55 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-200">
            <Globe className="h-3.5 w-3.5 text-sky-400" />
            Live Public Rooms (Serverless)
          </div>
          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-300">
            <Radio className="h-3 w-3 animate-pulse" />
            {publicRooms.length} live
          </span>
        </div>
        {publicRooms.length === 0 ? (
          <p className="text-[11px] text-zinc-400">
            Listening on public Nostr relays for open tables… Hosts can toggle{' '}
            <strong>Public Lobby</strong> in Host Setup to appear here automatically.
          </p>
        ) : (
          <div className="space-y-1.5">
            {publicRooms.map((r) => (
              <div
                key={r.roomId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                    {r.hasPassphrase && <Lock className="h-3 w-3 shrink-0 text-amber-400" />}
                    <span className="truncate">{r.title}</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                    Host @{r.hostHandle} · {r.playerCount}/{r.maxPlayers} players
                    {r.mapMode ? ` · ${r.mapMode}` : ''}
                    {r.contentTone ? ` · ${r.contentTone}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (r.hasPassphrase) {
                      setJoinInput(r.roomId);
                      setJoinNeedsPassphrase(true);
                    } else {
                      joinRoomAsGuest({ roomId: r.roomId, passphrase: '' });
                    }
                  }}
                  className="rounded-lg bg-sky-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 transition hover:bg-sky-400"
                >
                  {r.hasPassphrase ? 'Enter Key' : 'Join'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-6">
      <div>
        <h2 className="text-base font-semibold text-zinc-100">Join a Multiplayer Room</h2>
        <p className="mt-1 text-xs text-zinc-400">
          Paste the invite link or room code from your Host. No API key is needed to play (or
          configure your own in <strong>Settings</strong> to help power the party).
        </p>
      </div>

      <div>
        <label className="mb-1.5 block text-xs font-medium text-zinc-300">
          Room Code or Invite Link
        </label>
        <input
          type="text"
          value={joinInput}
          onChange={(e) => handleJoinInputChange(e.target.value)}
          placeholder="e.g., ashen-lantern-4k9p or paste full #room=... URL"
          className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5 font-mono text-sm text-zinc-100 focus:border-sky-500 focus:outline-none"
        />
      </div>

      <div>
        <label className="mb-1.5 flex items-center gap-1 text-xs font-medium text-emerald-400">
          <Lock className="h-3.5 w-3.5" />
          Room Passphrase {joinNeedsPassphrase ? '(Required by Host)' : '(if set by Host)'}
        </label>
        <input
          type="text"
          value={joinPassphrase}
          onChange={(e) => {
            setJoinPassphrase(e.target.value);
            if (e.target.value.trim()) setJoinNeedsPassphrase(false);
          }}
          placeholder="Enter the exact passphrase from your Host"
          className={`w-full rounded-xl border bg-zinc-950 px-3.5 py-2.5 font-mono text-sm text-zinc-100 focus:outline-none ${
            joinNeedsPassphrase
              ? 'border-amber-500 focus:border-amber-400'
              : 'border-zinc-800 focus:border-emerald-500'
          }`}
        />
        {joinNeedsPassphrase && (
          <p className="mt-1.5 text-xs text-amber-300">
            This room is encrypted. Ask the Host to click <strong>Copy Invite</strong> (which
            includes the key) or paste the passphrase shown in the Host&apos;s header.
          </p>
        )}
      </div>

      <button
        type="button"
        disabled={!joinInput.trim() || (joinNeedsPassphrase && !joinPassphrase.trim())}
        onClick={handleJoin}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-3 text-sm font-bold text-zinc-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Users className="h-4 w-4" />
        Connect &amp; Join Adventure
      </button>
      </section>
    </div>
  );
}
