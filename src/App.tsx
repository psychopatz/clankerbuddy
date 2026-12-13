import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { AccountGate } from './components/AccountGate';
import { AdventureBackdrop } from './components/AdventureBackdrop';
import { Composer } from './components/Composer';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DebugPanel } from './components/DebugPanel';
import { DiceRollModal } from './components/DiceRollModal';
import { GmStatusBanner } from './components/GmStatusBanner';
import { ImagePromptModal } from './components/ImagePromptModal';
import { LobbyView } from './components/LobbyView';
import { OocDrawer } from './components/OocDrawer';
import { RoomHeader } from './components/RoomHeader';
import { RoundHud } from './components/RoundHud';
import { SessionCharacterModal } from './components/SessionCharacterModal';
import { SettingsModal, type SettingsTabId } from './components/SettingsModal';
import { StoryFeed } from './components/StoryFeed';
import { ToastContainer } from './components/ToastContainer';
import { WorldSidebar } from './components/WorldSidebar';
import { WritingIndicatorBar } from './components/WritingIndicatorBar';
import { collectAdventureGallery } from './services/storage/gallery';
import { getActiveAccount, useRpgStore } from './store/useRpgStore';
import { buildDynamicDocumentTitle } from './utils/pageTitle';

export function App() {
  const activeAccount = useRpgStore(getActiveAccount);
  const savedRooms = useRpgStore((s) => s.savedRooms);
  const pendingInvite = useRpgStore((s) => s.pendingInvite);
  const dismissPendingInvite = useRpgStore((s) => s.dismissPendingInvite);
  const roomId = useRpgStore((s) => s.roomId);
  const world = useRpgStore((s) => s.world);
  const roundState = useRpgStore((s) => s.roundState);
  const entries = useRpgStore((s) => s.entries);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const onnxLlmStatus = useRpgStore((s) => s.onnxLlmStatus);
  const ragWorkerStatus = useRpgStore((s) => s.ragWorkerStatus);
  const transportError = useRpgStore((s) => s.transportError);
  const storageWarning = useRpgStore((s) => s.storageWarning);
  const clearTransportError = useRpgStore((s) => s.clearTransportError);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [oocOpen, setOocOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>('appearance');
  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [lobbyHasActiveWork, setLobbyHasActiveWork] = useState(false);

  const openSettings = (tab: SettingsTabId = 'appearance') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const oocCount = entries.filter((e) => e.kind === 'ooc').length;

  // Collect all unique generated adventure illustrations across all saved campaigns + current room
  const adventureSlides = useMemo(
    () => collectAdventureGallery(savedRooms, entries, world?.title || ''),
    [savedRooms, entries, world?.title]
  );

  // Newest scene illustration in the active room (used when idle in-room)
  const latestSceneImageUrl = useMemo(() => {
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i].imageDataUrl) {
        return entries[i].imageDataUrl!;
      }
    }
    return null;
  }, [entries]);

  const isGeneratingNow =
    aiStatus.state === 'queued' ||
    aiStatus.state === 'generating' ||
    imageStatus.state === 'queued' ||
    imageStatus.state === 'generating' ||
    lobbyHasActiveWork;

  // Dynamic context-aware browser tab title
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = buildDynamicDocumentTitle({
      hasAccount: Boolean(activeAccount),
      roomId,
      world,
      roundState,
      activeAccountId: activeAccount?.id ?? null,
      aiStatus,
      imageStatus,
    });
  }, [activeAccount, roomId, world, roundState, aiStatus, imageStatus]);

  // Close sidebar by default on narrow viewports so the story takes focus
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  }, []);

  // Warn before closing/reloading browser tab during an active room, generation, ONNX download, or unsaved scenario edit
  const shouldWarnBeforeUnload =
    Boolean(roomId) ||
    aiStatus.state === 'queued' ||
    aiStatus.state === 'generating' ||
    imageStatus.state === 'queued' ||
    imageStatus.state === 'generating' ||
    onnxLlmStatus.state === 'loading' ||
    onnxLlmStatus.state === 'generating' ||
    ragWorkerStatus.state === 'loading' ||
    lobbyHasActiveWork;

  useEffect(() => {
    if (typeof window === 'undefined' || !shouldWarnBeforeUnload) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [shouldWarnBeforeUnload]);

  if (!activeAccount) {
    return (
      <div className="rpg-stage-bg relative min-h-full text-zinc-100">
        <AdventureBackdrop slides={adventureSlides} showcaseActive showCaption />
        <div className="relative z-10 min-h-full">
          <AccountGate
            pendingInvite={pendingInvite}
            onDismissInvite={dismissPendingInvite}
            onOpenSettings={() => openSettings('appearance')}
          />
        </div>
        <SettingsModal
          open={settingsOpen}
          initialTab={settingsTab}
          onClose={() => setSettingsOpen(false)}
        />
        <ToastContainer />
        <DebugPanel />
        <ConfirmDialog />
      </div>
    );
  }

  if (!roomId) {
    return (
      <div className="rpg-stage-bg relative min-h-full text-zinc-100">
        <AdventureBackdrop slides={adventureSlides} showcaseActive showCaption />
        <div className="relative z-10 min-h-full">
          <LobbyView
            initialJoinRoomId={pendingInvite?.roomId ?? ''}
            initialJoinPassphrase={pendingInvite?.passphrase ?? ''}
            initialRequiresPassphrase={pendingInvite?.requiresPassphrase ?? false}
            onOpenSettings={(tab) => openSettings(tab ?? 'appearance')}
            onWorkStateChange={setLobbyHasActiveWork}
          />
        </div>
        <SettingsModal
          open={settingsOpen}
          initialTab={settingsTab}
          onClose={() => setSettingsOpen(false)}
        />
        <ToastContainer />
        <DebugPanel />
        <ConfirmDialog />
      </div>
    );
  }

  return (
    <div className="rpg-stage-bg relative flex h-dvh flex-col overflow-hidden text-zinc-100">
      <AdventureBackdrop
        slides={adventureSlides}
        showcaseActive={isGeneratingNow || !latestSceneImageUrl}
        pinnedRoomImage={latestSceneImageUrl}
        showCaption={isGeneratingNow}
      />

      <div className="relative z-10 flex h-full flex-col overflow-hidden">
        <RoomHeader
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => {
            setSidebarOpen((v) => {
              const next = !v;
              if (next) setOocOpen(false);
              return next;
            });
          }}
          onOpenSettings={(tab) => openSettings(tab ?? 'appearance')}
          onOpenImageModal={() => setImageModalOpen(true)}
        />

        {transportError && (
          <div className="flex items-center justify-between gap-2 border-b border-rose-500/30 bg-rose-950/60 px-4 py-2 text-xs text-rose-200 backdrop-blur-sm">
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
          <div className="border-b border-amber-500/30 bg-amber-950/50 px-4 py-1.5 text-xs text-amber-200 backdrop-blur-sm">
            {storageWarning}
          </div>
        )}

        <RoundHud
          oocOpen={oocOpen}
          oocCount={oocCount}
          onToggleOoc={() => {
            setOocOpen((v) => {
              const next = !v;
              if (next) setSidebarOpen(false);
              return next;
            });
          }}
        />

        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          <main className="flex min-w-0 flex-1 flex-col">
            <StoryFeed />
            <GmStatusBanner />
            <WritingIndicatorBar />
            <Composer
              onOpenOoc={() => {
                setSidebarOpen(false);
                setOocOpen(true);
              }}
            />
          </main>

          {oocOpen && (
            <div className="fixed inset-y-0 right-0 z-30 w-80 max-w-full bg-zinc-950/95 shadow-2xl backdrop-blur-md md:static md:w-auto md:shadow-none">
              <OocDrawer open={oocOpen} onClose={() => setOocOpen(false)} />
            </div>
          )}

          {sidebarOpen && (
            <div className="fixed inset-y-0 right-0 z-30 w-80 max-w-full bg-zinc-950/95 shadow-2xl backdrop-blur-md md:static md:w-auto md:shadow-none">
              <WorldSidebar />
            </div>
          )}
        </div>
      </div>

      <DiceRollModal />
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        onClose={() => setSettingsOpen(false)}
      />
      <ImagePromptModal open={imageModalOpen} onClose={() => setImageModalOpen(false)} />
      <SessionCharacterModal />
      <ToastContainer />
      <DebugPanel />
      <ConfirmDialog />
    </div>
  );
}

export default App;
