import { useCallback, useEffect, useRef, useState } from 'react';
import { Globe, KeyRound, Lock, RefreshCw, Search, Users, X } from 'lucide-react';
import { scanPublicRoomsOnce } from '../../services/transport/lobbyBeacon';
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

  // Manual refresh server browser (no perpetual background polling)
  const [publicRooms, setPublicRooms] = useState<PublicRoomBeacon[]>([]);
  const [scanning, setScanning] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [lastScannedAt, setLastScannedAt] = useState<number | null>(null);
  const cancelScanRef = useRef<(() => void) | null>(null);

  // Dedicated Passphrase Modal when clicking "Enter Key" on a locked room in the list
  const [keyModalRoom, setKeyModalRoom] = useState<PublicRoomBeacon | null>(null);
  const [modalKeyInput, setModalKeyInput] = useState('');

  const handleRefreshServers = useCallback(() => {
    cancelScanRef.current?.();
    setScanning(true);
    setPublicRooms([]);
    cancelScanRef.current = scanPublicRoomsOnce(
      (rooms) => setPublicRooms(rooms),
      () => {
        setScanning(false);
        setLastScannedAt(Date.now());
      },
      5500
    );
  }, []);

  useEffect(() => {
    handleRefreshServers();
    return () => {
      cancelScanRef.current?.();
    };
  }, [handleRefreshServers]);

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

  const handleDirectJoin = () => {
    const parsed = parseInviteInput(joinInput);
    if (!parsed) return;
    joinRoomAsGuest({
      roomId: parsed.roomId,
      passphrase: joinPassphrase || parsed.passphrase,
    });
  };

  const handleConfirmModalKey = () => {
    if (!keyModalRoom || !modalKeyInput.trim()) return;
    const room = keyModalRoom;
    const key = modalKeyInput.trim();
    setKeyModalRoom(null);
    setModalKeyInput('');
    joinRoomAsGuest({ roomId: room.roomId, passphrase: key });
  };

  const filteredRooms = publicRooms.filter((r) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      r.title.toLowerCase().includes(q) ||
      r.hostHandle.toLowerCase().includes(q) ||
      (r.contentTone || '').toLowerCase().includes(q) ||
      (r.mapMode || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="mx-auto max-w-5xl">
      {/* Classic 2-Column Game Server Browser: Left = Public Room List, Right = Direct Join */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* LEFT (8 cols): Serverless Public Server Browser */}
        <section className="flex flex-col rounded-2xl border border-sky-500/30 bg-zinc-900/55 p-4 lg:col-span-7 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 pb-3">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-sky-400" />
              <div>
                <h2 className="text-sm font-bold text-sky-100">Public Server Browser</h2>
                <p className="text-[11px] text-zinc-400">
                  {scanning
                    ? 'Scanning serverless Nostr relays for open tables...'
                    : lastScannedAt
                      ? `${filteredRooms.length} table${filteredRooms.length === 1 ? '' : 's'} found · click Refresh to rescan`
                      : 'Click Refresh to scan for public tables'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleRefreshServers}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? 'Scanning...' : 'Refresh'}
            </button>
          </div>

          {/* Search Filter */}
          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by campaign title, host, sandbox/expedition..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          {/* Table Header */}
          <div className="mt-3 grid grid-cols-12 gap-2 px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
            <span className="col-span-6">Adventure / Host</span>
            <span className="col-span-2 text-center">Players</span>
            <span className="col-span-2 text-center">Mode</span>
            <span className="col-span-2 text-right">Action</span>
          </div>

          {/* Server Rows */}
          <div className="min-h-[240px] flex-1 space-y-1.5 overflow-y-auto pr-0.5">
            {filteredRooms.length === 0 ? (
              <div className="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/40 px-4 text-center text-xs text-zinc-400">
                <Globe className="mb-2 h-6 w-6 text-zinc-600" />
                {scanning ? (
                  <span>Listening for live host beacons (~5s)...</span>
                ) : (
                  <span>
                    No public tables matched right now. Click <strong>Refresh</strong> to scan again
                    or paste an invite link on the right.
                  </span>
                )}
              </div>
            ) : (
              filteredRooms.map((r) => (
                <div
                  key={r.roomId}
                  className="grid grid-cols-12 items-center gap-2 rounded-xl border border-zinc-800/90 bg-zinc-950/80 px-3 py-2.5 text-xs transition hover:border-sky-500/40"
                >
                  <div className="col-span-6 min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                      {r.hasPassphrase && (
                        <span title="Passphrase protected">
                          <Lock className="h-3 w-3 shrink-0 text-amber-400" />
                        </span>
                      )}
                      <span className="truncate">{r.title}</span>
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
                      Host @{r.hostHandle}
                      {r.contentTone ? ` · ${r.contentTone}` : ''}
                    </div>
                  </div>
                  <div className="col-span-2 text-center font-mono text-[11px] font-semibold text-emerald-300">
                    {r.playerCount}/{r.maxPlayers}
                  </div>
                  <div className="col-span-2 text-center">
                    <span className="rounded-md border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] capitalize text-zinc-300">
                      {r.mapMode || 'open'}
                    </span>
                  </div>
                  <div className="col-span-2 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        if (r.hasPassphrase) {
                          setKeyModalRoom(r);
                          setModalKeyInput('');
                        } else {
                          joinRoomAsGuest({ roomId: r.roomId, passphrase: '' });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1.5 text-[11px] font-bold text-zinc-950 transition hover:bg-sky-400"
                    >
                      {r.hasPassphrase ? (
                        <>
                          <KeyRound className="h-3 w-3" />
                          Key
                        </>
                      ) : (
                        'Join'
                      )}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* RIGHT (4 cols): Direct Join by Invite Link / Room Code */}
        <section className="space-y-4 rounded-2xl border border-zinc-800/90 bg-zinc-900/50 p-5 lg:col-span-5 xl:col-span-4">
          <div>
            <h2 className="text-sm font-bold text-zinc-100">Direct Join</h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              Have an invite link or private room code? Paste it below. No API key is needed to play.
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
              placeholder="e.g., buffton-living-a7k9m2x4 or #room=..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 font-mono text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1 text-xs font-medium text-emerald-400">
              <Lock className="h-3.5 w-3.5" />
              Room Passphrase {joinNeedsPassphrase ? '(Required)' : '(optional)'}
            </label>
            <input
              type="text"
              value={joinPassphrase}
              onChange={(e) => {
                setJoinPassphrase(e.target.value);
                if (e.target.value.trim()) setJoinNeedsPassphrase(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && joinInput.trim()) handleDirectJoin();
              }}
              placeholder="Enter passphrase if room is locked"
              className={`w-full rounded-xl border bg-zinc-950 px-3 py-2.5 font-mono text-xs text-zinc-100 focus:outline-none ${
                joinNeedsPassphrase
                  ? 'border-amber-500 focus:border-amber-400'
                  : 'border-zinc-800 focus:border-emerald-500'
              }`}
            />
          </div>

          <button
            type="button"
            disabled={!joinInput.trim() || (joinNeedsPassphrase && !joinPassphrase.trim())}
            onClick={handleDirectJoin}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Users className="h-4 w-4" />
            Connect &amp; Join Adventure
          </button>
        </section>
      </div>

      {/* Dedicated Passphrase Modal when clicking "Key" on a Locked Public Room */}
      {keyModalRoom && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setKeyModalRoom(null)}
        >
          <div
            className="w-full max-w-md space-y-4 rounded-2xl border border-amber-500/40 bg-zinc-950 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="flex items-center gap-2 text-sm font-bold text-amber-200">
                  <Lock className="h-4 w-4 text-amber-400" />
                  Enter Room Key
                </h3>
                <p className="mt-0.5 truncate text-xs text-zinc-400">
                  {keyModalRoom.title} · Host @{keyModalRoom.hostHandle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setKeyModalRoom(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Passphrase
              </label>
              <input
                type="text"
                autoFocus
                value={modalKeyInput}
                onChange={(e) => setModalKeyInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleConfirmModalKey();
                }}
                placeholder="Paste the host's room passphrase..."
                className="w-full rounded-xl border border-amber-500/50 bg-zinc-900 px-3.5 py-2.5 font-mono text-sm text-zinc-100 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setKeyModalRoom(null)}
                className="rounded-xl border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!modalKeyInput.trim()}
                onClick={handleConfirmModalKey}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-40"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Unlock &amp; Join
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
