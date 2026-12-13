import { useEffect, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { Composer } from './components/Composer';
import { GmStatusBanner } from './components/GmStatusBanner';
import { HordeDrawer } from './components/HordeDrawer';
import { LobbyView } from './components/LobbyView';
import { RoomHeader } from './components/RoomHeader';
import { StoryFeed } from './components/StoryFeed';
import { WorldSidebar } from './components/WorldSidebar';
import { useRpgStore } from './store/useRpgStore';
import { parseInviteFromHash } from './utils/invite';

export function App() {
  const roomId = useRpgStore((s) => s.roomId);
  const transportError = useRpgStore((s) => s.transportError);
  const storageWarning = useRpgStore((s) => s.storageWarning);
  const clearTransportError = useRpgStore((s) => s.clearTransportError);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [hordeOpen, setHordeOpen] = useState(false);
  const [initialInvite] = useState(() =>
    typeof window !== 'undefined' ? parseInviteFromHash(window.location.hash) : null
  );

  // Close sidebar by default on narrow viewports so the story takes focus
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  }, []);

  if (!roomId) {
    return (
      <>
        <LobbyView
          initialJoinRoomId={initialInvite?.roomId ?? ''}
          initialJoinPassphrase={initialInvite?.passphrase ?? ''}
          onOpenHordeSettings={() => setHordeOpen(true)}
        />
        <HordeDrawer open={hordeOpen} onClose={() => setHordeOpen(false)} />
      </>
    );
  }

  return (
    <div className="flex h-full flex-col bg-zinc-950 text-zinc-100">
      <RoomHeader
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
        onOpenHordeSettings={() => setHordeOpen(true)}
      />

      {transportError && (
        <div className="flex items-center justify-between gap-2 border-b border-rose-500/30 bg-rose-950/50 px-4 py-2 text-xs text-rose-200">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            {transportError}
          </span>
          <button
            type="button"
            onClick={clearTransportError}
            className="rounded p-1 hover:bg-rose-500/20"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {storageWarning && (
        <div className="border-b border-amber-500/30 bg-amber-950/40 px-4 py-1.5 text-xs text-amber-200">
          {storageWarning}
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <main className="flex min-w-0 flex-1 flex-col">
          <StoryFeed />
          <GmStatusBanner />
          <Composer />
        </main>

        {sidebarOpen && (
          <div className="fixed inset-y-0 right-0 z-30 w-80 max-w-full bg-zinc-950 shadow-2xl md:static md:w-auto md:shadow-none">
            <WorldSidebar />
          </div>
        )}
      </div>

      <HordeDrawer open={hordeOpen} onClose={() => setHordeOpen(false)} />
    </div>
  );
}

export default App;
