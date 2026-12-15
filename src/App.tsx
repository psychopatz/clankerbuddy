import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, Crown, Loader2, X } from 'lucide-react';
import { debugLog } from './services/debug/debugMode';
import { AccountGate } from './components/AccountGate';
import { AdventureBackdrop } from './components/AdventureBackdrop';
import { ClankersRealmLogo, ClankersRealmWordmark } from './components/ClankersRealmLogo';
import { Composer } from './components/Composer';
import { ConfirmDialog } from './components/ConfirmDialog';
import { RoomHeader } from './components/RoomHeader';
import { RoundHud } from './components/RoundHud';
import type { SettingsTabId } from './components/SettingsModal';
import { CombatStageBanner } from './components/CombatStageBanner';
import { StoryFeed } from './components/StoryFeed';
import { ToastContainer } from './components/ToastContainer';
import { WorldSidebar, type SidebarTab } from './components/WorldSidebar';
import { WorldStageCanvas } from './components/WorldStageCanvas';
import { WritingIndicatorBar } from './components/WritingIndicatorBar';
import { roomAmbience } from './services/audio/ambience';
import { primeAudioContext } from './services/audio/sfx';
import { publishPublicRoomBeacon, stopPublicRoomBeacon } from './services/transport/lobbyBeacon';
import { getPlayerNode } from './services/sim/worldGraph';
import { collectAdventureGallery } from './services/storage/gallery';
import { getActiveAccount, useRpgStore } from './store/useRpgStore';
import { buildDynamicDocumentTitle } from './utils/pageTitle';
import { APP_VERSION_LABEL } from './version';

// Code-split heavy views & modals so initial app load and auto-resume stay snappy
const LobbyView = lazy(() =>
  import('./components/LobbyView').then((m) => ({ default: m.LobbyView }))
);
const SettingsModal = lazy(() =>
  import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal }))
);
const DebugPanel = lazy(() =>
  import('./components/DebugPanel').then((m) => ({ default: m.DebugPanel }))
);
const DiceRollModal = lazy(() =>
  import('./components/DiceRollModal').then((m) => ({ default: m.DiceRollModal }))
);
const ImagePromptModal = lazy(() =>
  import('./components/ImagePromptModal').then((m) => ({ default: m.ImagePromptModal }))
);
const SessionCharacterModal = lazy(() =>
  import('./components/SessionCharacterModal').then((m) => ({ default: m.SessionCharacterModal }))
);
const MapModal = lazy(() =>
  import('./components/MapModal').then((m) => ({ default: m.MapModal }))
);

export function App() {
  const activeAccount = useRpgStore(getActiveAccount);
  const savedRooms = useRpgStore((s) => s.savedRooms);
  const pendingInvite = useRpgStore((s) => s.pendingInvite);
  const autoResumeRoomId = useRpgStore((s) => s.autoResumeRoomId);
  const resumeSavedRoom = useRpgStore((s) => s.resumeSavedRoom);
  const dismissPendingInvite = useRpgStore((s) => s.dismissPendingInvite);
  const roomId = useRpgStore((s) => s.roomId);
  const passphrase = useRpgStore((s) => s.passphrase);
  const role = useRpgStore((s) => s.role);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const participants = useRpgStore((s) => s.participants);
  const hostDisconnected = useRpgStore((s) => s.hostDisconnected);
  const takeOverAsHost = useRpgStore((s) => s.takeOverAsHost);
  const world = useRpgStore((s) => s.world);
  const roundState = useRpgStore((s) => s.roundState);
  const entries = useRpgStore((s) => s.entries);
  const soundEnabled = useRpgStore((s) => s.soundEnabled);
  const uiSettings = useRpgStore((s) => s.uiSettings);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const onnxLlmStatus = useRpgStore((s) => s.onnxLlmStatus);
  const ragWorkerStatus = useRpgStore((s) => s.ragWorkerStatus);
  const transportError = useRpgStore((s) => s.transportError);
  const storageWarning = useRpgStore((s) => s.storageWarning);
  const clearTransportError = useRpgStore((s) => s.clearTransportError);
  const leaveRoom = useRpgStore((s) => s.leaveRoom);
  const relayHealth = useRpgStore((s) => s.relayHealth);

  useEffect(() => {
    debugLog('App', 'Room lifecycle state', {
      hasAccount: Boolean(activeAccount),
      roomId,
      role,
      hasWorld: Boolean(world),
      participantCount: Object.keys(participants).length,
      entryCount: entries.length,
    });
  }, [activeAccount, roomId, role, world, participants, entries.length]);

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const edgeSwipeStartX = useRef<number | null>(null);

  // Give Adventure mode the full screen width by default; users slide the right edge tab whenever needed
  useEffect(() => {
    if (world?.gameMode === 'adventure') {
      setSidebarOpen(false);
    }
  }, [world?.gameMode, roomId]);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('party');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>('appearance');
  const [imageModalOpen, setImageModalOpen] = useState(false);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [lobbyHasActiveWork, setLobbyHasActiveWork] = useState(false);

  const openSettings = (tab: SettingsTabId = 'appearance') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const oocCount = entries.filter((e) => e.kind === 'ooc').length;

  // Collect all unique generated adventure illustrations across all saved campaigns (MENU ONLY)
  const menuGallerySlides = useMemo(
    () => collectAdventureGallery(savedRooms, [], ''),
    [savedRooms]
  );

  // Strict IN-GAME scope: strictly tied to YOUR character's current room node (split-party aware)!
  const myAccountId = activeAccount?.id || selfPeerId;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;
  const activeMapNode = useMemo(
    () => getPlayerNode(world?.campaignMap, myProfile),
    [world?.campaignMap, myProfile?.currentNodeId]
  );

  const roomSlides = useMemo(() => {
    if (world?.campaignMap) {
      if (activeMapNode?.imageDataUrl && !activeMapNode.imageDataUrl.startsWith('idb://')) {
        return [
          {
            id: `node-art-${activeMapNode.id}`,
            src: activeMapNode.imageDataUrl,
            campaignTitle: activeMapNode.title,
            timestamp: Date.now(),
          },
        ];
      }
      return [];
    }
    return collectAdventureGallery({}, entries, world?.title || '');
  }, [
    world?.campaignMap,
    activeMapNode?.id,
    activeMapNode?.imageDataUrl,
    activeMapNode?.title,
    entries,
    world?.title,
  ]);

  const latestSceneImageUrl = roomSlides[0]?.src ?? null;

  const isGeneratingNow =
    aiStatus.state === 'queued' ||
    aiStatus.state === 'generating' ||
    imageStatus.state === 'queued' ||
    imageStatus.state === 'generating' ||
    lobbyHasActiveWork;

  // Unlock browser Web Audio on the very first user gesture so Menu Overture & SFX fade in cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const unlock = () => {
      primeAudioContext();
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Compute tension pulse trigger (critical HP, active bleeding, or an enemy actively pursuing the player)
  const localParticipant = activeAccount ? participants[activeAccount.id] : undefined;
  const tensionActive = useMemo(() => {
    if (!roomId || !localParticipant) return false;
    const hpRatio = localParticipant.maxHp > 0 ? localParticipant.hp / localParticipant.maxHp : 1;
    if (hpRatio <= 0.3) return true;
    if (
      localParticipant.body &&
      Object.values(localParticipant.body.parts).some((pt) =>
        pt.wounds.some((w) => w.bleedingRate > 0 && !w.bandaged)
      )
    ) {
      return true;
    }
    const pursued = (world?.campaignMap?.nodes ?? []).some((n) =>
      (n.enemies ?? []).some(
        (e) => !e.defeated && e.vitality > 0 && e.chasingAccountId === localParticipant.accountId
      )
    );
    return pursued;
  }, [roomId, localParticipant, world?.campaignMap]);

  // Sync unified Web Audio pipeline (SFX, menu/exploration soundtrack, shelter-aware room ambience & JRPG battle music)
  useEffect(() => {
    roomAmbience.sync({
      masterEnabled: soundEnabled,
      enabled: Boolean(roomId && soundEnabled && uiSettings.ambientAudioEnabled),
      volumePct: uiSettings.ambientVolume,
      nodeKind: activeMapNode?.kind,
      genre: world?.ruleset?.genre,
      shelter: activeMapNode?.shelter,
      tensionActive,
      inCombat: Boolean(roomId && world?.combat?.active),
      battleEnabled: Boolean(roomId && soundEnabled && (uiSettings.battleMusicEnabled ?? true)),
      battleVolumePct: uiSettings.battleMusicVolume ?? 55,
      musicEnabled: Boolean(soundEnabled && (uiSettings.musicEnabled ?? true)),
      musicVolumePct: uiSettings.musicVolume ?? 45,
      musicMode: roomId ? 'exploration' : 'menu',
      sfxVolumePct: uiSettings.sfxVolume ?? 80,
    });
  }, [
    roomId,
    soundEnabled,
    uiSettings.ambientAudioEnabled,
    uiSettings.ambientVolume,
    uiSettings.battleMusicEnabled,
    uiSettings.battleMusicVolume,
    uiSettings.musicEnabled,
    uiSettings.musicVolume,
    uiSettings.sfxVolume,
    activeMapNode?.kind,
    activeMapNode?.shelter,
    tensionActive,
    world?.ruleset?.genre,
    world?.combat?.active,
  ]);

  useEffect(() => () => roomAmbience.stop(), []);

  // Advertise public host rooms in the serverless Nostr Lobby Browser (never broadcasts passphrases)
  useEffect(() => {
    if (role === 'host' && roomId && world && world.publicListing !== false) {
      publishPublicRoomBeacon({
        roomId,
        title: world.title || 'Untitled Adventure',
        hostHandle: activeAccount?.handle || 'Host',
        playerCount: Math.max(1, Object.keys(participants).length),
        maxPlayers: 6,
        contentTone: world.schema?.contentTone,
        mapMode: world.schema?.geography?.mapMode,
        hasPassphrase: Boolean(passphrase?.trim()),
      });
      return;
    }
    stopPublicRoomBeacon();
  }, [
    role,
    roomId,
    world?.publicListing,
    world?.title,
    world?.schema?.contentTone,
    world?.schema?.geography?.mapMode,
    activeAccount?.handle,
    participants,
    passphrase,
  ]);

  useEffect(() => () => stopPublicRoomBeacon(), []);

  // Seamless auto-resume when refreshing a browser tab whose #room=... hash points to a locally hosted save
  useEffect(() => {
    if (!activeAccount || roomId || !autoResumeRoomId) return;
    const saved = savedRooms[autoResumeRoomId];
    if (!saved) return;
    resumeSavedRoom(autoResumeRoomId, saved.passphrase || '');
  }, [activeAccount, roomId, autoResumeRoomId, savedRooms, resumeSavedRoom]);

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

  // Warm-prefetch LobbyView chunk while the user is on the landing/login screen so entry is instant
  useEffect(() => {
    if (!activeAccount) {
      void import('./components/LobbyView');
    }
  }, [activeAccount]);

  const renderGlobalOverlays = (showVersionPill: boolean) => (
    <>
      {showVersionPill && (
        <button
          type="button"
          onClick={() => openSettings('about')}
          className="fixed bottom-3 left-3 z-30 inline-flex items-center gap-1.5 rounded-full border border-zinc-800/80 bg-zinc-950/75 px-2.5 py-1 font-mono text-[10px] text-zinc-400 backdrop-blur-md transition hover:border-amber-500/45 hover:text-amber-200"
          title="About ClankersRealm"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400/80" />
          ClankersRealm {APP_VERSION_LABEL}
        </button>
      )}
      <Suspense fallback={null}>
        {settingsOpen && (
          <SettingsModal
            open={settingsOpen}
            initialTab={settingsTab}
            onClose={() => setSettingsOpen(false)}
          />
        )}
        <DebugPanel />
      </Suspense>
      <ToastContainer />
      <ConfirmDialog />
    </>
  );

  if (!activeAccount) {
    return (
      <div className="rpg-stage-bg relative min-h-full text-zinc-100">
        <AdventureBackdrop slides={menuGallerySlides} showcaseActive showCaption />
        <div className="relative z-10 min-h-full">
          <AccountGate
            pendingInvite={pendingInvite}
            onDismissInvite={dismissPendingInvite}
            onOpenSettings={() => openSettings('appearance')}
          />
        </div>
        {renderGlobalOverlays(true)}
      </div>
    );
  }

  if (!roomId) {
    return (
      <div className="rpg-stage-bg relative min-h-full text-zinc-100">
        <AdventureBackdrop slides={menuGallerySlides} showcaseActive showCaption />
        <div className="relative z-10 min-h-full pb-10">
          <Suspense
            fallback={
              <div className="flex min-h-dvh flex-col items-center justify-center gap-3.5 px-4 text-center">
                <ClankersRealmLogo size={76} />
                <ClankersRealmWordmark size="compact" />
                <div className="text-[11px] font-medium tracking-wide text-zinc-400 animate-pulse">
                  Entering the Realm...
                </div>
              </div>
            }
          >
            <LobbyView
              initialJoinRoomId={pendingInvite?.roomId ?? ''}
              initialJoinPassphrase={pendingInvite?.passphrase ?? ''}
              initialRequiresPassphrase={pendingInvite?.requiresPassphrase ?? false}
              onOpenSettings={(tab) => openSettings(tab ?? 'appearance')}
              onWorkStateChange={setLobbyHasActiveWork}
            />
          </Suspense>
        </div>
        {renderGlobalOverlays(true)}
      </div>
    );
  }

  return (
    <div className="rpg-stage-bg relative flex h-dvh flex-col overflow-hidden text-zinc-100">
      {/* In-game backdrop strictly scoped to THIS room's own artwork only (never other campaigns) */}
      <AdventureBackdrop
        slides={roomSlides}
        showcaseActive={isGeneratingNow && roomSlides.length > 1}
        pinnedRoomImage={latestSceneImageUrl}
        showCaption={false}
      />

      <div className="relative z-10 flex h-full flex-col overflow-hidden">
        {!world ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
            <Loader2 className="h-9 w-9 animate-spin text-amber-400" />
            <div className="space-y-1">
              <h2 className="text-base font-bold text-zinc-100">
                {role === 'guest' ? 'Connecting to Host Table...' : 'Initializing World...'}
              </h2>
              <p className="font-mono text-xs text-zinc-400">
                Room <span className="text-amber-300">{roomId}</span> · Relays{' '}
                {relayHealth.connected}/{relayHealth.total || 4}
              </p>
              {transportError && (
                <p className="mt-2 max-w-md rounded-lg border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-200">
                  {transportError}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void leaveRoom()}
              className="rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800"
            >
              Cancel &amp; Return to Lobby
            </button>
          </div>
        ) : (
        <>
        <RoomHeader
          onOpenSettings={(tab) => openSettings(tab ?? 'appearance')}
          onOpenImageModal={() => setImageModalOpen(true)}
          onOpenMapModal={() => setMapModalOpen(true)}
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

        {role === 'guest' && hostDisconnected && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/45 bg-amber-950/65 px-4 py-2 text-xs text-amber-100 backdrop-blur-md">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                <strong>Host disconnected.</strong> Waiting for them to return — or promote your
                browser to keep the adventure going right now.
              </span>
            </span>
            <button
              type="button"
              onClick={takeOverAsHost}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-400"
            >
              <Crown className="h-3.5 w-3.5" />
              Take Over as Host
            </button>
          </div>
        )}

        {storageWarning && (
          <div className="border-b border-amber-500/30 bg-amber-950/50 px-4 py-1.5 text-xs text-amber-200 backdrop-blur-sm">
            {storageWarning}
          </div>
        )}

        <RoundHud />

        <div
          className="relative flex min-h-0 flex-1 overflow-hidden"
          onTouchStart={(e) => {
            const x = e.touches[0]?.clientX;
            if (typeof x === 'number') edgeSwipeStartX.current = x;
          }}
          onTouchEnd={(e) => {
            const startX = edgeSwipeStartX.current;
            const endX = e.changedTouches[0]?.clientX;
            edgeSwipeStartX.current = null;
            if (startX === null || typeof endX !== 'number') return;
            const dx = endX - startX;
            // Swipe left from near the right edge -> open sidebar; swipe right -> close sidebar
            if (!sidebarOpen && startX >= window.innerWidth - 44 && dx < -40) {
              setSidebarOpen(true);
            } else if (sidebarOpen && dx > 55) {
              setSidebarOpen(false);
            }
          }}
        >
          <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {world?.gameMode === 'adventure' ? (
              <WorldStageCanvas
                onOpenOoc={() => {
                  setSidebarTab('ooc');
                  setSidebarOpen(true);
                }}
              />
            ) : (
              <>
                <CombatStageBanner />
                <StoryFeed />
                <WritingIndicatorBar />
                <Composer
                  onOpenOoc={() => {
                    setSidebarTab('ooc');
                    setSidebarOpen(true);
                  }}
                />
              </>
            )}
          </main>

          {/* Subtle Right-Edge Slide Handle (replaces bulky Panel header button across all modes) */}
          {!sidebarOpen && (
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open Party & World Drawer"
              title="Slide open Character, Party, OOC & World Panel"
              className="group fixed top-1/2 right-0 z-30 flex -translate-y-1/2 items-center justify-center rounded-l-xl border border-r-0 border-zinc-700/80 bg-zinc-950/85 py-5 pl-1 pr-0.5 text-zinc-400 shadow-xl backdrop-blur-md transition hover:border-amber-500/50 hover:bg-zinc-900 hover:pr-1.5 hover:text-amber-200"
            >
              <ChevronLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
            </button>
          )}

          {sidebarOpen && (
            <>
              {/* Tap-outside backdrop on phones or overlay Adventure mode */}
              <div
                onClick={() => setSidebarOpen(false)}
                className={`fixed inset-0 z-30 bg-black/55 backdrop-blur-[2px] ${
                  world?.gameMode === 'adventure' ? '' : 'md:hidden'
                }`}
                aria-hidden="true"
              />
              <div
                className={`fixed inset-y-0 right-0 z-40 flex w-[88vw] max-w-[24rem] shadow-2xl ${
                  world?.gameMode === 'adventure'
                    ? ''
                    : 'md:static md:z-auto md:w-auto md:max-w-none md:shadow-none'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSidebarOpen(false)}
                  aria-label="Collapse Party & World Drawer"
                  title="Collapse Panel"
                  className="group my-auto -ml-5 flex h-12 w-5 shrink-0 items-center justify-center rounded-l-xl border border-r-0 border-zinc-700/80 bg-zinc-950/90 text-zinc-400 shadow-lg backdrop-blur-md transition hover:border-amber-500/50 hover:text-amber-200"
                >
                  <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </button>
                <WorldSidebar
                  activeTab={sidebarTab}
                  onSelectTab={setSidebarTab}
                  oocCount={oocCount}
                  onClose={() => setSidebarOpen(false)}
                  onOpenMapModal={() => setMapModalOpen(true)}
                />
              </div>
            </>
          )}
        </div>
        </>
        )}
      </div>

      <Suspense fallback={null}>
        <DiceRollModal />
        {settingsOpen && (
          <SettingsModal
            open={settingsOpen}
            initialTab={settingsTab}
            onClose={() => setSettingsOpen(false)}
          />
        )}
        {imageModalOpen && (
          <ImagePromptModal open={imageModalOpen} onClose={() => setImageModalOpen(false)} />
        )}
        {mapModalOpen && (
          <MapModal open={mapModalOpen} onClose={() => setMapModalOpen(false)} />
        )}
        <SessionCharacterModal />
        <DebugPanel />
      </Suspense>
      <ToastContainer />
      <ConfirmDialog />
    </div>
  );
}

export default App;
