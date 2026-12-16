import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Clock,
  CloudRain,
  Compass,
  Eye,
  FastForward,
  Gift,
  MapPin,
  MessageSquare,
  RotateCw,
  Search,
  Swords,
  Users,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { getDaylightPhase, getLunarPhaseInfo } from '../services/sim/clock';
import { getActorStaminaState } from '../services/sim/primitives';
import { computeSkillCheckOdds } from '../services/sim/skillCheck';
import {
  buildGroundedObjectLookFallback,
  buildGroundedObjectRevealFallback,
} from '../store/slices/prebakeHelpers';
import { GameOverModal } from './stage/GameOverModal';
import { SceneVignetteModal, type SceneVignetteState } from './stage/SceneVignetteModal';
import { StageQuickHotbar } from './stage/StageQuickHotbar';
import { StoryRecapModal } from './modals/StoryRecapModal';
import { getStationsNearPlayer } from '../services/sim/worldStations';
import { computeEnemyDangerTiles, type GridCoord } from '../services/sim/entityAi';
import { getFollowersOfAccount } from '../services/sim/npcs';
import {
  computeOverworldDangerTiles,
  getOverworldTileAt,
  getWorldLandmarkAnchors,
  isTileFogRevealed,
  resolveWorldBorder,
} from '../services/sim/overworldChunks';
import {
  findAdjacentInteractables,
  generateInteriorLayout,
  getSubRoomAt,
  isInteriorWalkable,
  resolveBiomePalette,
  type SpatialEntityMarker,
} from '../services/sim/spatialWorld';
import { getNpcDisplayNameForActor } from '../services/sim/socialFeelings';
import { getPlayerNode, getVisibleMapNodeIds, hasActiveLightInRoom, inferNodeShelter } from '../services/sim/worldGraph';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import { CombatStageBanner } from './CombatStageBanner';
import { Composer } from './Composer';
import { StoryFeed } from './StoryFeed';
import { WritingIndicatorBar } from './WritingIndicatorBar';
import { resolveAtmosphereVisuals, StageAtmosphereSvg } from './stage/StageAtmosphere';
import { StaticInteriorLayer } from './stage/StaticInteriorLayer';
import { NpcDialogueModal } from './stage/NpcDialogueModal';
import {
  BiomePropSvg,
  EntityMarkerSvg,
  FollowerTokenSvg,
  HeadSpeechBubbleSvg,
  HeadTypingBubbleSvg,
  InConversationBadgeSvg,
  PlayerTokenSvg,
  StageSpriteDefs,
} from './stage/sprites';

const TILE_PX = 36;
const CAM_TILES_W = 14;
const CAM_TILES_H = 10;

type MoveStance = 'sneak' | 'walk' | 'sprint';

const STANCE_CONFIG: Record<
  MoveStance,
  { label: string; interiorCost: number; overworldCost: number; steps: number; noise: number }
> = {
  sneak: { label: 'Sneak', interiorCost: 1, overworldCost: 3, steps: 1, noise: 0 },
  walk: { label: 'Walk', interiorCost: 1, overworldCost: 3, steps: 1, noise: 0 },
  sprint: { label: 'Sprint', interiorCost: 3, overworldCost: 6, steps: 2, noise: 8 },
};

interface WorldStageCanvasProps {
  onOpenOoc?: () => void;
}

type InteractionPanelMode =
  | { kind: 'closed' }
  | { kind: 'dialogue'; title: string; subtitle?: string; targetId?: string; targetKind?: 'npc' | 'player' }
  | { kind: 'action'; title: string; subtitle?: string }
  | { kind: 'log' };

interface NoiseRipple {
  id: number;
  x: number;
  y: number;
  color: string;
}

export function WorldStageCanvas({ onOpenOoc }: WorldStageCanvasProps) {
  const world = useRpgStore((s) => s.world);
  const role = useRpgStore((s) => s.role);
  const participants = useRpgStore((s) => s.participants);
  const onlineAccountIds = useRpgStore((s) => s.onlineAccountIds);
  const typingPeers = useRpgStore((s) => s.typingPeers);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const activeThreadId = useRpgStore((s) => s.activeThreadId);
  const activeAccount = useRpgStore(getActiveAccount);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const entries = useRpgStore((s) => s.entries);
  const travelToMapNode = useRpgStore((s) => s.travelToMapNode);
  const submitEntry = useRpgStore((s) => s.submitEntry);
  const updateMySpatialPos = useRpgStore((s) => s.updateMySpatialPos);
  const spendAdventureStep = useRpgStore((s) => s.spendAdventureStep);
  const triggerTouchCombat = useRpgStore((s) => s.triggerTouchCombat);
  const openOrJoinConversation = useRpgStore((s) => s.openOrJoinConversation);
  const setActiveThreadId = useRpgStore((s) => s.setActiveThreadId);
  const giveItemToPlayer = useRpgStore((s) => s.giveItemToPlayer);
  const proposeTimeSkip = useRpgStore((s) => s.proposeTimeSkip);
  const voteTimeSkip = useRpgStore((s) => s.voteTimeSkip);
  const toggleSleepAction = useRpgStore((s) => s.toggleSleepAction);
  const advanceSleepingTick = useRpgStore((s) => s.advanceSleepingTick);
  const deployStation = useRpgStore((s) => s.deployStation);
  const sendStagePing = useRpgStore((s) => s.sendStagePing);
  const activeStagePings = useRpgStore((s) => s.activeStagePings);
  const showResumeRecap = useRpgStore((s) => s.showResumeRecap);
  const dismissResumeRecap = useRpgStore((s) => s.dismissResumeRecap);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const llmProvider = llmSettings.provider;
  const respawnNewSurvivorAction = useRpgStore((s) => s.respawnNewSurvivorAction);
  const requestSceneImage = useRpgStore((s) => s.requestSceneImage);
  const consumeItemAction = useRpgStore((s) => s.consumeItemAction);
  const toggleEquipItemAction = useRpgStore((s) => s.toggleEquipItemAction);
  const lootCorpseAction = useRpgStore((s) => s.lootCorpseAction);
  const prebakeRoomVignettes = useRpgStore((s) => s.prebakeRoomVignettes);
  const markRoomEntrySeen = useRpgStore((s) => s.markRoomEntrySeen);

  const myAccountId = activeAccount?.id || selfPeerId;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;
  const savedSpatial = myProfile?.spatialPos;

  const [viewMode, setViewMode] = useState<'overworld' | 'interior'>(() => {
    if (savedSpatial?.mode) return savedSpatial.mode;
    const startShelter = world?.schema?.geography?.startingShelter;
    if (startShelter && startShelter !== 'outdoor') return 'interior';
    return 'overworld';
  });
  const [stance, setStance] = useState<MoveStance>('walk');
  const [pos, setPos] = useState<GridCoord>(() =>
    savedSpatial ? { x: savedSpatial.x, y: savedSpatial.y } : { x: 6, y: 8 }
  );
  const [followerPos, setFollowerPos] = useState<GridCoord>(() =>
    savedSpatial ? { x: savedSpatial.x - 1, y: savedSpatial.y } : { x: 5, y: 8 }
  );
  const [facing, setFacing] = useState<'up' | 'down' | 'left' | 'right'>(
    () => savedSpatial?.facing ?? 'up'
  );
  const [transitionFlash, setTransitionFlash] = useState(false);
  const [panel, setPanel] = useState<InteractionPanelMode>({ kind: 'closed' });
  const [promptTarget, setPromptTarget] = useState<SpatialEntityMarker | null>(null);
  const [promptPeerId, setPromptPeerId] = useState<string | null>(null);
  const [sceneModal, setSceneModal] = useState<SceneVignetteState | null>(null);
  const sleepStartMinRef = useRef<number | null>(null);
  const [hoveredEnemyId, setHoveredEnemyId] = useState<string | null>(null);
  const [ripples, setRipples] = useState<NoiseRipple[]>([]);
  const [hoverInfo, setHoverInfo] = useState<{ label: string; detail: string } | null>(null);
  const [bubbleNow, setBubbleNow] = useState(() => Date.now());
  const [logCollapsed, setLogCollapsed] = useState(false);
  const [dismissedRollId, setDismissedRollId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const prevTransitionKeyRef = useRef<string | null>(
    savedSpatial ? `${savedSpatial.nodeId}:${savedSpatial.mode}` : null
  );

  const map = world?.campaignMap;
  const currentNode = useMemo(() => getPlayerNode(map, myProfile), [map, myProfile?.currentNodeId]);
  const combatActive = Boolean(world?.combat?.active);

  const visibleIds = useMemo(
    () => (map ? getVisibleMapNodeIds(map) : new Set<string>()),
    [map]
  );

  const overworldPalette = useMemo(
    () => (world ? resolveBiomePalette(world) : null),
    [world?.title, world?.setting, world?.schema?.geography?.regionAnchor]
  );

  const worldBorder = useMemo(
    () => (world ? resolveWorldBorder(world) : null),
    [world?.title, world?.setting, world?.schema?.geography]
  );

  const worldLandmarkAnchors = useMemo(
    () => (world ? getWorldLandmarkAnchors(world) : []),
    [world?.overworldSeed, world?.campaignMap?.nodes, world?.schema?.geography]
  );

  const interior = useMemo(
    () => (world && currentNode ? generateInteriorLayout(currentNode, world, myAccountId) : null),
    [world, currentNode, myAccountId]
  );

  const myFollowers = useMemo(
    () => (world && myAccountId ? getFollowersOfAccount(world.npcs, myAccountId) : []),
    [world?.npcs, myAccountId]
  );

  // Online teammates in the SAME room (strict split-party isolation) or on Overworld
  const visibleTeammates = useMemo(() => {
    if (!currentNode) return [];
    const onlineSet = new Set(onlineAccountIds);
    return Object.values(participants).filter((p) => {
      if (p.accountId === myAccountId) return false;
      if (onlineSet.size > 0 && !onlineSet.has(p.accountId)) return false;
      if (viewMode === 'overworld') return true;
      const pNodeId = p.currentNodeId || map?.activeNodeId;
      return pNodeId === currentNode.id;
    });
  }, [participants, onlineAccountIds, myAccountId, viewMode, currentNode?.id, map?.activeNodeId]);

  // Lightweight 1s expiry ticker ONLY while a recent entry (<10s) is active for speech bubbles or Chronicle ticker
  const newestEntryTs = entries.length > 0 ? entries[entries.length - 1].timestamp : 0;
  useEffect(() => {
    if (!newestEntryTs || Date.now() - newestEntryTs > 10500) return;
    setBubbleNow(Date.now());
    const id = window.setInterval(() => {
      const now = Date.now();
      setBubbleNow(now);
      if (now - newestEntryTs > 10500) {
        window.clearInterval(id);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [newestEntryTs]);

  // Ephemeral speech bubbles per speaker (strictly fades out after 5.5s!)
  const recentSpeechBySpeaker = useMemo(() => {
    const cutoff = bubbleNow - 5500;
    const mapByKey = new Map<string, string>();
    for (const e of entries.slice(-6)) {
      if (e.kind !== 'dialogue' || e.timestamp < cutoff) continue;
      if (e.authorAccountId) {
        mapByKey.set(`acc:${e.authorAccountId}`, e.content);
      } else if (e.authorPeerId === 'npc') {
        mapByKey.set(`npcName:${e.authorName.toLowerCase()}`, e.content);
      }
    }
    return mapByKey;
  }, [entries, bubbleNow]);

  // Entities currently in an active Dialogue (both local player and multiplayer peers!)
  const activeTalkingIds = useMemo(() => {
    const set = new Set<string>();
    if (panel.kind === 'dialogue' && activeThreadId) {
      if (myAccountId) set.add(`acc:${myAccountId}`);
      if (panel.targetId) {
        set.add(panel.targetKind === 'player' ? `acc:${panel.targetId}` : `npc:${panel.targetId}`);
      }
    }
    for (const p of Object.values(participants)) {
      if (p.spatialPos?.activeConversationId) {
        set.add(`acc:${p.accountId}`);
        if (p.spatialPos.talkingTargetId) {
          set.add(`npc:${p.spatialPos.talkingTargetId}`);
          set.add(`acc:${p.spatialPos.talkingTargetId}`);
        }
      }
    }
    return set;
  }, [panel, activeThreadId, myAccountId, participants]);

  // Persistent Compact Activity Log (bottom-left, last 3 entries — zero extra network calls!)
  const recentCompactLog = useMemo(() => {
    const rows: Array<{ id: string; actor: string; text: string; isWorld: boolean }> = [];
    for (let i = entries.length - 1; i >= 0 && rows.length < 3; i -= 1) {
      const e = entries[i];
      if (e.kind !== 'gm' && e.kind !== 'action' && e.kind !== 'risky_action' && e.kind !== 'system') {
        continue;
      }
      const clean = e.content
        .replace(/^\[Engine-Only[^\]]*\]\s*/i, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
      if (!clean) continue;
      rows.push({
        id: e.id,
        actor: e.kind === 'gm' ? 'World' : e.kind === 'system' ? 'Log' : e.authorName,
        text: clean.length > 105 ? `${clean.slice(0, 102)}…` : clean,
        isWorld: e.kind === 'gm',
      });
    }
    return rows.reverse();
  }, [entries]);

  // Tactile non-blocking Roll Feedback Banner for EVERY chance-based interaction (reads synced entry.roll!)
  const latestRollFeedback = useMemo(() => {
    const cutoff = bubbleNow - 4500;
    for (let i = entries.length - 1; i >= Math.max(0, entries.length - 5); i -= 1) {
      const e = entries[i];
      if (e.timestamp < cutoff) break;
      if (e.id === dismissedRollId) continue;
      if (e.roll) {
        return {
          id: e.id,
          actor: e.authorName,
          roll: e.roll,
        };
      }
    }
    return null;
  }, [entries, bubbleNow, dismissedRollId]);

  const emitNoiseRipple = useCallback((x: number, y: number, color = '#f59e0b') => {
    const id = Date.now() + Math.random();
    setRipples((prev) => [...prev.slice(-3), { id, x, y, color }]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 950);
  }, []);

  // Sync spawn point ONLY on genuine room or perspective transitions (never wipe saved position on reload!)
  useEffect(() => {
    if (!currentNode) return;
    const transitionKey = `${currentNode.id}:${viewMode}`;
    if (prevTransitionKeyRef.current === transitionKey) {
      return;
    }
    prevTransitionKeyRef.current = transitionKey;
    setPromptTarget(null);
    if (viewMode === 'interior' && interior) {
      setPos({ x: interior.spawnX, y: interior.spawnY });
      setFollowerPos({ x: Math.max(1, interior.spawnX - 1), y: interior.spawnY });
    } else if (viewMode === 'overworld' && world) {
      const lm = worldLandmarkAnchors.find((l) => l.nodeId === currentNode.id);
      if (lm) {
        // Spawn 1 tile below the landmark so the player doesn't instantly re-trigger auto-enter
        const exitY = lm.y + 1;
        const safeY = getOverworldTileAt(world, lm.x, exitY, worldLandmarkAnchors).walkable ? exitY : lm.y;
        setPos({ x: lm.x, y: safeY });
        setFollowerPos({ x: lm.x - 1, y: safeY });
      }
    }
  }, [currentNode?.id, viewMode]);

  // Auto-close Dialogue drawer if Combat erupts or the target NPC dies/turns hostile
  useEffect(() => {
    if (panel.kind !== 'dialogue') return;
    if (combatActive) {
      setPanel({ kind: 'closed' });
      return;
    }
    if (panel.targetKind === 'npc' && panel.targetId) {
      const npc = (world?.npcs ?? []).find((n) => n.id === panel.targetId);
      if (npc && (!npc.alive || npc.stance === 'hostile')) {
        setPanel({ kind: 'closed' });
      }
    }
  }, [combatActive, panel, world?.npcs]);

  // Auto-advance continuous +30m sleep ticks when Solo or all online players are sleeping (Host-authoritative!)
  const isMySleeping = Boolean(myProfile?.isSleeping);
  const allOnlineSleeping = useMemo(() => {
    const onlineIds = onlineAccountIds.filter((id) => Boolean(participants[id]));
    const activeIds = onlineIds.length > 0 ? onlineIds : Object.keys(participants);
    return (
      activeIds.length > 0 &&
      activeIds.every((id) => Boolean(participants[id]?.isSleeping))
    );
  }, [onlineAccountIds, participants]);

  useEffect(() => {
    if (role !== 'host' || !allOnlineSleeping || combatActive) return;
    const timer = window.setInterval(() => {
      advanceSleepingTick(30);
    }, 900);
    return () => window.clearInterval(timer);
  }, [role, allOnlineSleeping, combatActive, advanceSleepingTick]);

  // Persist & broadcast spatialPos + active conversation presence for multiplayer + LLM projection
  const talkingTargetId = panel.kind === 'dialogue' ? (panel.targetId ?? null) : null;
  const activeConvoIdForSync = panel.kind === 'dialogue' ? activeThreadId : null;
  useEffect(() => {
    if (!world || world.gameMode !== 'adventure' || !currentNode) return;
    updateMySpatialPos({
      mode: viewMode,
      nodeId: currentNode.id,
      x: pos.x,
      y: pos.y,
      facing,
      activeConversationId: activeConvoIdForSync,
      talkingTargetId,
    });
  }, [
    world?.gameMode,
    myProfile?.accountId,
    currentNode?.id,
    viewMode,
    pos.x,
    pos.y,
    facing,
    activeConvoIdForSync,
    talkingTargetId,
    updateMySpatialPos,
  ]);

  const activeEntities: SpatialEntityMarker[] = useMemo(() => {
    if (viewMode === 'overworld' && world) {
      const markers: SpatialEntityMarker[] = [];
      for (const a of worldLandmarkAnchors) {
        const revealed = visibleIds.has(a.nodeId) || isTileFogRevealed(world.overworldFog, a.x, a.y);
        if (!revealed) continue;
        markers.push({
          id: `lm-${a.nodeId}`,
          kind: 'landmark',
          x: a.x,
          y: a.y,
          label: a.visited ? a.title : a.unexploredLabel,
          sublabel: a.cleared ? 'Cleared' : a.kind,
          glyph: '🏛️',
          color: a.cleared ? '#34d399' : '#f59e0b',
          refId: a.nodeId,
          interactAction: 'enter_landmark',
        });
      }
      for (const ent of world.overworldEntities ?? []) {
        if (ent.defeated || ent.hp <= 0) continue;
        const distToMe = Math.abs(ent.x - pos.x) + Math.abs(ent.y - pos.y);
        if (!isTileFogRevealed(world.overworldFog, ent.x, ent.y) && distToMe > 5) continue;
        const linkedNpc =
          ent.kind !== 'hostile' ? (world.npcs ?? []).find((n) => n.id === ent.id) : undefined;
        const owLabel =
          ent.kind === 'hostile'
            ? ent.name
            : linkedNpc && myAccountId
              ? getNpcDisplayNameForActor(linkedNpc, myAccountId)
              : `Stranger (${ent.role || (ent.kind === 'trader' ? 'Trader' : 'Scout')})`;
        markers.push({
          id: ent.id,
          kind: ent.kind === 'hostile' || linkedNpc?.stance === 'hostile' ? 'enemy' : 'npc',
          x: ent.x,
          y: ent.y,
          label: owLabel,
          sublabel: ent.role,
          glyph: ent.kind === 'hostile' || linkedNpc?.stance === 'hostile' ? '💀' : '🧑',
          color:
            ent.kind === 'hostile' || linkedNpc?.stance === 'hostile'
              ? '#f43f5e'
              : ent.accent || '#38bdf8',
          refId: ent.id,
          interactAction:
            ent.kind === 'hostile' || linkedNpc?.stance === 'hostile' ? 'engage_enemy' : 'talk_npc',
        });
      }
      return markers;
    }
    return interior?.entities ?? [];
  }, [viewMode, world, worldLandmarkAnchors, visibleIds, interior, pos.x, pos.y]);

  // Exclude exit_door & landmark from manual [E] list since stepping onto them auto-transitions!
  const nearbyInteractables = useMemo(
    () =>
      findAdjacentInteractables(pos.x, pos.y, activeEntities, 1).filter(
        (e) => e.kind !== 'exit_door' && e.kind !== 'landmark'
      ),
    [pos.x, pos.y, activeEntities]
  );

  const triggerPerspectiveShift = useCallback((nextMode: 'overworld' | 'interior') => {
    setPromptTarget(null);
    setTransitionFlash(true);
    window.setTimeout(() => {
      setViewMode(nextMode);
      window.setTimeout(() => setTransitionFlash(false), 180);
    }, 120);
  }, []);

  const openInteractionTarget = useCallback(
    (target: SpatialEntityMarker) => {
      if (target.kind === 'corpse') {
        const corpse = currentNode?.corpses?.find((c) => c.id === target.refId);
        if (corpse) {
          const subRoom =
            viewMode === 'interior' && interior
              ? getSubRoomAt(interior, target.x, target.y)?.name
              : undefined;
          setPromptTarget(null);
          setPromptPeerId(null);
          setSceneModal({
            kind: 'corpse',
            entity: target,
            corpse,
            subRoomLabel: subRoom,
          });
          return;
        }
      }
      if (target.kind === 'spot' || target.kind === 'feature') {
        const spot = currentNode?.spots?.find((s) => s.id === target.refId);
        const feat = currentNode?.features?.find((f) => f.id === target.refId);
        const subRoom =
          viewMode === 'interior' && interior
            ? getSubRoomAt(interior, target.x, target.y)?.name
            : undefined;
        const vignette =
          spot?.vignette ||
          feat?.vignette ||
          buildGroundedObjectLookFallback({
            kind: target.kind,
            label: spot?.name || feat?.name || target.label,
            spot,
            feature: feat,
            subRoom,
          });
        const oddsPct =
          target.kind === 'spot' && myProfile
            ? computeSkillCheckOdds({
                actor: myProfile,
                skillId: 'scavenging',
                difficulty: (currentNode?.scavengeResource ?? 50) < 20 ? 'hard' : 'normal',
                schema: world?.schema,
                isDarkNoLight: currentNode?.lightLevel === 'dark',
              }).chance
            : undefined;
        setPromptTarget(null);
        setPromptPeerId(null);
        setSceneModal({
          kind: 'object',
          entity: {
            ...target,
            label: spot?.name || feat?.name || target.label,
          },
          vignette,
          revealVignette: spot?.searchVignette || feat?.inspectVignette,
          subRoomLabel: subRoom,
          alreadyDone: Boolean(spot?.searched || feat?.inspected || target.searched),
          oddsPct,
        });
        return;
      }
      setSceneModal(null);
      setPromptTarget(target);
    },
    [currentNode, viewMode, interior]
  );

  // Background LLM pre-bake + First-Visit Area Arrival Scene Card (once per player per interior landmark)
  useEffect(() => {
    if (!world || world.gameMode !== 'adventure' || !currentNode) return;
    if (viewMode !== 'interior') return;
    prebakeRoomVignettes(currentNode.id);
    // Live-sync an open object card if background LLM pre-bake finishes while it's open
    setSceneModal((prev) => {
      if (prev?.kind === 'object') {
        const spot = currentNode.spots?.find((s) => s.id === prev.entity.refId);
        const feat = currentNode.features?.find((f) => f.id === prev.entity.refId);
        const nextLabel = spot?.name || feat?.name || prev.entity.label;
        const nextVignette = spot?.vignette || feat?.vignette || prev.vignette;
        const nextReveal = spot?.searchVignette || feat?.inspectVignette || prev.revealVignette;
        if (
          nextLabel !== prev.entity.label ||
          nextVignette !== prev.vignette ||
          nextReveal !== prev.revealVignette
        ) {
          return {
            ...prev,
            entity: { ...prev.entity, label: nextLabel },
            vignette: nextVignette,
            revealVignette: nextReveal,
          };
        }
        return prev;
      }
      if (
        !currentNode.entrySeenByAccountIds?.includes(myAccountId) &&
        panel.kind === 'closed' &&
        !combatActive
      ) {
        if (prev?.kind === 'area_entry' && prev.node.id === currentNode.id) {
          return { ...prev, node: currentNode };
        }
        if (prev) return prev;
        return {
          kind: 'area_entry',
          node: currentNode,
          weatherLabel: world.weather?.customLabel || world.weather?.kind || 'Clear',
          tempC: world.weather?.ambientTempC ?? 17,
        };
      }
      return prev;
    });
  }, [
    world?.gameMode,
    currentNode?.id,
    currentNode?.imageDataUrl,
    currentNode?.entryVignette,
    currentNode?.entrySeenByAccountIds,
    currentNode?.spots,
    currentNode?.features,
    llmProvider,
    viewMode,
    myAccountId,
    panel.kind,
    combatActive,
    prebakeRoomVignettes,
  ]);

  // Wake-Up Scene Card when waking after >= 60 minutes of sleep
  useEffect(() => {
    const nowMin = world?.clock?.totalMinutes ?? 0;
    if (isMySleeping) {
      if (sleepStartMinRef.current === null) {
        sleepStartMinRef.current = nowMin;
      }
      return;
    }
    if (sleepStartMinRef.current !== null) {
      const sleptMins = Math.max(0, nowMin - sleepStartMinRef.current);
      sleepStartMinRef.current = null;
      if (sleptMins >= 60 && world?.clock) {
        const hrs = (sleptMins / 60).toFixed(1).replace(/\.0$/, '');
        const h = world.clock.hour;
        const m = String(world.clock.minute).padStart(2, '0');
        const h12 = h % 12 === 0 ? 12 : h % 12;
        const ampm = h >= 12 ? 'PM' : 'AM';
        const weatherLabel = world.weather?.customLabel || world.weather?.kind || 'Clear';
        const tempC = world.weather?.ambientTempC ?? 17;
        const tiredness = Math.round(myProfile?.needs?.fatigue ?? 0);
        setSceneModal({
          kind: 'wake_up',
          timeLabel: `Day ${world.clock.day} · ${h12}:${m} ${ampm}`,
          weatherLabel,
          tempC,
          summary: `You wake after ${hrs}h of rest in ${currentNode?.title || 'shelter'}. Fatigue now sits at ${tiredness}% as ${weatherLabel.toLowerCase()} settles outside (${Math.round(tempC)}°C).`,
        });
      }
    }
  }, [isMySleeping, world?.clock?.totalMinutes]);

  // Execute confirmed action from the Quick Interaction Prompt Modal
  const executeEntityAction = useCallback(
    (target: SpatialEntityMarker, overrideKind?: 'search' | 'inspect' | 'talk' | 'use' | 'attack') => {
      setPromptTarget(null);
      const act = overrideKind ?? (
        target.interactAction === 'search_spot'
          ? 'search'
          : target.interactAction === 'inspect_feature'
            ? 'inspect'
            : target.interactAction === 'talk_npc'
              ? 'talk'
              : target.interactAction === 'use_facility'
                ? 'use'
                : 'attack'
      );

      if (act === 'search') {
        emitNoiseRipple(target.x, target.y, '#34d399');
        submitEntry('action', `@search ${target.label}`, { forceRoll: false });
        return;
      }
      if (act === 'inspect') {
        emitNoiseRipple(target.x, target.y, '#38bdf8');
        submitEntry('action', `@inspect ${target.label}`, { forceRoll: false });
        return;
      }
      if (act === 'talk') {
        openOrJoinConversation('npc', target.refId, target.label);
        setPanel({
          kind: 'dialogue',
          title: target.label,
          subtitle: target.sublabel ? `${target.sublabel}` : 'Conversation',
          targetId: target.refId,
          targetKind: 'npc',
        });
        return;
      }
      if (act === 'use') {
        emitNoiseRipple(target.x, target.y, '#f59e0b');
        submitEntry('action', `Use ${target.label}`, { forceRoll: false });
        return;
      }
      if (act === 'attack') {
        emitNoiseRipple(target.x, target.y, '#f43f5e');
        triggerTouchCombat(target.label, {
          ...(viewMode === 'overworld' ? { overworldEntityId: target.refId } : {}),
          initiator: stance === 'sneak' ? 'player' : 'mutual',
        });
      }
    },
    [submitEntry, emitNoiseRipple, triggerTouchCombat]
  );

  // Terminus AP/Stamina movement step + Auto-Enter Landmark + Auto-Exit Door + Auto-Combat on Enemy Touch!
  const stepBy = useCallback(
    (dx: number, dy: number) => {
      if (dx < 0) setFacing('left');
      else if (dx > 0) setFacing('right');
      else if (dy < 0) setFacing('up');
      else if (dy > 0) setFacing('down');

      const isIncapacitated = Boolean(
        myProfile?.body?.incapacitated || (myProfile?.hp ?? 100) <= 22
      );
      const effectiveStance: MoveStance =
        stance === 'sprint' && isIncapacitated ? 'walk' : stance;
      const cfg = STANCE_CONFIG[effectiveStance];
      let targetX = pos.x;
      let targetY = pos.y;
      let movedSteps = 0;

      for (let s = 0; s < cfg.steps; s += 1) {
        const nx = targetX + dx;
        const ny = targetY + dy;

        // Auto-Combat when stepping onto a hostile OR stepping adjacent while NOT sneaking!
        const hitEnemy = activeEntities.find(
          (e) =>
            e.kind === 'enemy' &&
            ((e.x === nx && e.y === ny) ||
              (stance !== 'sneak' && Math.abs(e.x - nx) + Math.abs(e.y - ny) <= 1))
        );
        if (hitEnemy) {
          emitNoiseRipple(hitEnemy.x, hitEnemy.y, '#f43f5e');
          triggerTouchCombat(hitEnemy.label, {
            ...(viewMode === 'overworld' ? { overworldEntityId: hitEnemy.refId } : {}),
            initiator: stance === 'sneak' ? 'player' : 'mutual',
          });
          return;
        }

        // Solid collision + Bump-to-Interact for NPCs, Containers, Features & Facilities (no walking onto NPCs!)
        const bumpedEntity = activeEntities.find(
          (e) =>
            e.x === nx &&
            e.y === ny &&
            e.kind !== 'exit_door' &&
            e.kind !== 'landmark' &&
            e.kind !== 'enemy'
        );
        if (bumpedEntity) {
          if (bumpedEntity.kind === 'npc') {
            openOrJoinConversation('npc', bumpedEntity.refId, bumpedEntity.label);
            setPanel({
              kind: 'dialogue',
              title: bumpedEntity.label,
              subtitle: bumpedEntity.sublabel || 'Conversation',
              targetId: bumpedEntity.refId,
              targetKind: 'npc',
            });
          } else if (!(bumpedEntity.kind === 'spot' && bumpedEntity.searched)) {
            // Only auto-open Quick Prompt / Scene Card for unsearched containers, features & facilities (no spam on empty looted piles!)
            openInteractionTarget(bumpedEntity);
          }
          return;
        }

        // Solid collision + Bump-to-Interact for online Teammates
        const bumpedPeer = visibleTeammates.find(
          (p) =>
            p.spatialPos?.mode === viewMode &&
            p.spatialPos.x === nx &&
            p.spatialPos.y === ny
        );
        if (bumpedPeer) {
          setPromptPeerId(bumpedPeer.accountId);
          return;
        }

        const walkable =
          viewMode === 'overworld'
            ? Boolean(world && getOverworldTileAt(world, nx, ny, worldLandmarkAnchors).walkable)
            : Boolean(interior && isInteriorWalkable(interior, nx, ny));
        if (!walkable) break;
        targetX = nx;
        targetY = ny;
        movedSteps += 1;

        // Stop stepping immediately upon hitting an exit door or landmark
        if (viewMode === 'interior' && interior?.tiles[ny]?.[nx] === 'door_exit') break;
        if (
          viewMode === 'overworld' &&
          worldLandmarkAnchors.some((lm) => lm.x === nx && lm.y === ny)
        ) {
          break;
        }
      }

      if (movedSteps === 0) return;

      const baseStepCost = viewMode === 'overworld' ? cfg.overworldCost : cfg.interiorCost;
      const dehydratedPenalty = (myProfile?.needs?.thirst ?? 0) >= 85 ? 1.4 : 1;
      const staminaCost = Math.max(1, Math.round(baseStepCost * dehydratedPenalty));
      const mins = viewMode === 'overworld' ? 10 : 1;
      const ok = spendAdventureStep(staminaCost, mins, cfg.noise);
      if (!ok) {
        useRpgStore.getState().pushToast({
          variant: 'warning',
          title: 'Low Stamina',
          description: `Need ${staminaCost} Stamina to ${cfg.label} — press [Space] to End Turn & recover.`,
          durationMs: 2600,
        });
        return;
      }

      if (cfg.noise >= 10) {
        emitNoiseRipple(targetX, targetY, '#f59e0b');
      }

      setPromptTarget(null);
      setFollowerPos(pos);
      setPos({ x: targetX, y: targetY });

      // 1. Auto-Exit to Overworld when physically stepping onto the Exit Door tile!
      if (viewMode === 'interior' && interior?.tiles[targetY]?.[targetX] === 'door_exit') {
        setPanel({ kind: 'closed' });
        triggerPerspectiveShift('overworld');
        return;
      }

      // 2. Auto-Enter Landmark when physically stepping onto it on the Overworld!
      if (viewMode === 'overworld') {
        const lm = worldLandmarkAnchors.find((l) => l.x === targetX && l.y === targetY);
        if (lm) {
          if (currentNode && lm.nodeId !== currentNode.id) {
            travelToMapNode(lm.nodeId);
            const after = useRpgStore.getState();
            const acctId = getActiveAccount(after)?.id || after.selfPeerId;
            const movedNodeId = acctId ? after.participants[acctId]?.currentNodeId : undefined;
            if (movedNodeId !== lm.nodeId) return;
          }
          triggerPerspectiveShift('interior');
        }
      }
    },
    [
      pos,
      stance,
      viewMode,
      world,
      worldLandmarkAnchors,
      activeEntities,
      interior,
      currentNode,
      spendAdventureStep,
      emitNoiseRipple,
      triggerTouchCombat,
      triggerPerspectiveShift,
      travelToMapNode,
    ]
  );

  const isDrawerOpen = combatActive || panel.kind !== 'closed';

  // WASD / Arrow Keys + E to open Prompt Modal + Space to End Turn + Esc to close
  useEffect(() => {
    if (!world || world.gameMode !== 'adventure') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (sceneModal) {
          if (sceneModal.kind === 'area_entry') markRoomEntrySeen(sceneModal.node.id);
          setSceneModal(null);
          return;
        }
        if (promptTarget || promptPeerId) {
          setPromptTarget(null);
          setPromptPeerId(null);
          return;
        }
        if (panel.kind !== 'closed' && !combatActive) {
          setPanel({ kind: 'closed' });
          return;
        }
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (isDrawerOpen || isMySleeping || Boolean(myProfile?.body?.deceased)) return;

      const dismissActiveOverlay = () => {
        if (sceneModal) {
          if (sceneModal.kind === 'area_entry') markRoomEntrySeen(sceneModal.node.id);
          setSceneModal(null);
        }
        if (promptTarget) setPromptTarget(null);
        if (promptPeerId) setPromptPeerId(null);
      };

      // Walking away with WASD / Arrows automatically cancels any open Quick Prompt / Scene Card and moves immediately!
      if (e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp') {
        e.preventDefault();
        dismissActiveOverlay();
        stepBy(0, -1);
      } else if (e.key === 's' || e.key === 'S' || e.key === 'ArrowDown') {
        e.preventDefault();
        dismissActiveOverlay();
        stepBy(0, 1);
      } else if (e.key === 'a' || e.key === 'A' || e.key === 'ArrowLeft') {
        e.preventDefault();
        dismissActiveOverlay();
        stepBy(-1, 0);
      } else if (e.key === 'd' || e.key === 'D' || e.key === 'ArrowRight') {
        e.preventDefault();
        dismissActiveOverlay();
        stepBy(1, 0);
      } else if ((e.key === 'Enter' || e.key === 'e' || e.key === 'E') && sceneModal) {
        e.preventDefault();
        if (sceneModal.kind === 'area_entry') {
          markRoomEntrySeen(sceneModal.node.id);
          setSceneModal(null);
        } else if (sceneModal.kind === 'wake_up') {
          setSceneModal(null);
        } else if (sceneModal.kind === 'object') {
          if (sceneModal.searchedNow || sceneModal.alreadyDone) {
            setSceneModal(null);
          } else {
            const target = sceneModal.entity;
            executeEntityAction(target, target.kind === 'spot' ? 'search' : 'inspect');
            const freshState = useRpgStore.getState();
            const freshNode = freshState.world?.campaignMap?.nodes.find((n) => n.id === currentNode?.id);
            const freshSpot = freshNode?.spots?.find((s) => s.id === target.refId);
            const freshFeat = freshNode?.features?.find((f) => f.id === target.refId);
            const freshGear = freshState.participants[myAccountId]?.gear ?? [];
            const foundNames = freshSpot?.foundItemNames ?? [];
            const usable =
              freshGear.find(
                (item) =>
                  foundNames.includes(item.name) &&
                  (item.kind === 'food' ||
                    item.kind === 'water' ||
                    item.kind === 'medical' ||
                    item.kind === 'consumable')
              ) ?? null;
            const equippable =
              freshGear.find(
                (item) =>
                  foundNames.includes(item.name) &&
                  !item.equipped &&
                  (item.kind === 'clothing' || item.kind === 'weapon' || item.kind === 'light')
              ) ?? null;
            const revealText =
              freshSpot?.searchVignette ||
              freshFeat?.inspectVignette ||
              buildGroundedObjectRevealFallback({
                kind: target.kind === 'spot' ? 'spot' : 'feature',
                label: freshSpot?.name || freshFeat?.name || target.label,
                foundItemNames: foundNames,
                feature: freshFeat,
              });
            const latestEntry = freshState.entries[freshState.entries.length - 1];
            const rollBadge = latestEntry?.roll?.label;
            setSceneModal((prev) =>
              prev && prev.kind === 'object'
                ? {
                    ...prev,
                    revealVignette: revealText,
                    alreadyDone: true,
                    searchedNow: true,
                    foundItemNames: foundNames,
                    usableItem: usable,
                    equippableItem: equippable,
                    rollBadge,
                  }
                : null
            );
          }
        }
      } else if ((e.key === 'Enter' || e.key === 'e' || e.key === 'E') && promptTarget) {
        e.preventDefault();
        const act =
          promptTarget.kind === 'spot'
            ? 'search'
            : promptTarget.kind === 'feature'
              ? 'inspect'
              : promptTarget.kind === 'npc'
                ? 'talk'
                : promptTarget.kind === 'facility'
                  ? 'use'
                  : 'attack';
        executeEntityAction(promptTarget, act);
      } else if ((e.key === 'e' || e.key === 'E') && nearbyInteractables[0]) {
        e.preventDefault();
        openInteractionTarget(nearbyInteractables[0]);
      } else if (e.key === ' ') {
        e.preventDefault();
        dismissActiveOverlay();
        proposeTimeSkip(15, 'End Turn');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    world?.gameMode,
    panel.kind,
    promptTarget,
    promptPeerId,
    sceneModal,
    openInteractionTarget,
    markRoomEntrySeen,
    currentNode?.id,
    myAccountId,
    executeEntityAction,
    combatActive,
    isDrawerOpen,
    isMySleeping,
    stepBy,
    nearbyInteractables,
    proposeTimeSkip,
  ]);

  if (!world || world.gameMode !== 'adventure' || !currentNode) return null;

  const gridW = viewMode === 'overworld' ? CAM_TILES_W : (interior?.width ?? 14);
  const gridH = viewMode === 'overworld' ? CAM_TILES_H : (interior?.height ?? 10);
  const palette = viewMode === 'overworld' ? overworldPalette : interior?.palette;

  // Smooth player-centered camera viewport (14x10 window): unbounded on Overworld chunks, clamped in Interiors!
  const camW = viewMode === 'overworld' ? CAM_TILES_W : Math.min(gridW, CAM_TILES_W);
  const camH = viewMode === 'overworld' ? CAM_TILES_H : Math.min(gridH, CAM_TILES_H);
  const camTileX =
    viewMode === 'overworld'
      ? Math.round(pos.x - camW / 2)
      : Math.max(0, Math.min(gridW - camW, Math.round(pos.x - camW / 2)));
  const camTileY =
    viewMode === 'overworld'
      ? Math.round(pos.y - camH / 2)
      : Math.max(0, Math.min(gridH - camH, Math.round(pos.y - camH / 2)));
  const viewX = camTileX * TILE_PX;
  const viewY = camTileY * TILE_PX;
  const viewW = camW * TILE_PX;
  const viewH = camH * TILE_PX;

  const daylight = getDaylightPhase(world.clock);
  const lunarInfo = getLunarPhaseInfo(world.clock?.day);
  const shelter = inferNodeShelter(currentNode);
  const isExposed =
    viewMode === 'overworld' ||
    shelter === 'outdoor' ||
    (shelter === 'indoor_sealed' && currentNode.roofIntact === false);
  const atmoSpec = resolveAtmosphereVisuals(world.weather, daylight);

  const stationBenefits = getStationsNearPlayer(world, myProfile);

  const rawLightInfo =
    viewMode === 'interior'
      ? hasActiveLightInRoom(participants, currentNode, daylight, {
          moonlightFactor: world.weather?.moonlightFactor,
          darknessMode: world.schema?.darknessMode,
        })
      : {
          isDark: daylight === 'night' && (world.weather?.moonlightFactor ?? 0.35) < 0.65,
          hasLight: true,
          moonlightLit: daylight === 'night' && (world.weather?.moonlightFactor ?? 0.35) >= 0.65,
          visionRadiusTiles: daylight === 'night' ? 5.2 : 8,
        };

  const lightInfo = stationBenefits.hasLightSource
    ? {
        ...rawLightInfo,
        hasLight: true,
        visionRadiusTiles: Math.max(rawLightInfo.visionRadiusTiles, 4.8),
      }
    : rawLightInfo;

  const isHardcorePitchDark =
    lightInfo.isDark &&
    !lightInfo.hasLight &&
    !lightInfo.moonlightLit &&
    (world.schema?.darknessMode === 'hardcore' || currentNode.lightSource === 'none');

  // Terminus-style Danger Tiles when hovering a hostile enemy (Interior OR Overworld!)
  const dangerTiles: GridCoord[] = useMemo(() => {
    if (!hoveredEnemyId) return [];
    if (viewMode === 'overworld' && world) {
      const owEnt = (world.overworldEntities ?? []).find((e) => e.id === hoveredEnemyId);
      return owEnt ? computeOverworldDangerTiles(owEnt, world) : [];
    }
    if (!interior) return [];
    const enemy = activeEntities.find((e) => e.id === hoveredEnemyId && e.kind === 'enemy');
    if (!enemy) return [];
    const sightRange = Math.max(
      1,
      (stance === 'sneak' ? 2 : 5) - (lightInfo.isDark && !lightInfo.hasLight ? 2 : 0)
    );
    return computeEnemyDangerTiles(interior, { x: enemy.x, y: enemy.y }, sightRange);
  }, [viewMode, world, interior, hoveredEnemyId, activeEntities, stance, lightInfo.isDark, lightInfo.hasLight]);

  const getGridCoords = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const tx = camTileX + Math.floor(((e.clientX - rect.left) / rect.width) * camW);
    const ty = camTileY + Math.floor(((e.clientY - rect.top) / rect.height) * camH);
    return { tx, ty };
  };

  const handleStageClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const coords = getGridCoords(e);
    if (!coords) return;
    const { tx, ty } = coords;

    const clickedEnt = activeEntities.find((ent) => ent.x === tx && ent.y === ty);
    if (
      clickedEnt &&
      clickedEnt.kind !== 'exit_door' &&
      clickedEnt.kind !== 'landmark' &&
      Math.abs(clickedEnt.x - pos.x) + Math.abs(clickedEnt.y - pos.y) <= 1
    ) {
      if (clickedEnt.kind === 'enemy') {
        triggerTouchCombat(clickedEnt.label, {
          ...(viewMode === 'overworld' ? { overworldEntityId: clickedEnt.refId } : {}),
          initiator: stance === 'sneak' ? 'player' : 'mutual',
        });
      } else {
        openInteractionTarget(clickedEnt);
      }
      return;
    }
    const dx = tx === pos.x ? 0 : tx > pos.x ? 1 : -1;
    const dy = ty === pos.y ? 0 : ty > pos.y ? 1 : -1;
    if (Math.abs(tx - pos.x) >= Math.abs(ty - pos.y) && dx !== 0) {
      stepBy(dx, 0);
    } else if (dy !== 0) {
      stepBy(0, dy);
    }
  };

  const handleStageMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const coords = getGridCoords(e);
    if (!coords) return;
    const { tx, ty } = coords;
    const ent = activeEntities.find((item) => item.x === tx && item.y === ty);
    if (ent) {
      setHoveredEnemyId(ent.kind === 'enemy' ? ent.id : null);
      const dist = Math.abs(ent.x - pos.x) + Math.abs(ent.y - pos.y);
      setHoverInfo({
        label: ent.label,
        detail:
          ent.kind === 'enemy'
            ? `${ent.sublabel || 'Hostile'} · Red tiles = danger zone`
            : ent.kind === 'landmark'
              ? 'Walk onto landmark to enter'
              : ent.kind === 'exit_door'
                ? 'Walk onto exit to step outside'
                : ent.kind === 'spot'
                  ? ent.searched
                    ? 'Searched · Picked clean'
                    : dist <= 1
                      ? 'Click or [E] to Search'
                      : 'Walk adjacent to Search'
                  : ent.sublabel || (dist <= 1 ? 'Click or [E] to Interact' : 'Walk adjacent'),
      });
      return;
    }
    setHoveredEnemyId(null);
    const cfg = STANCE_CONFIG[stance];
    const stepCost = viewMode === 'overworld' ? cfg.overworldCost : cfg.interiorCost;
    setHoverInfo({
      label: `${cfg.label} (${stepCost} Stamina)`,
      detail: viewMode === 'overworld' ? '+10m per step' : '+1m per step',
    });
  };

  const pxCenter = pos.x * TILE_PX + TILE_PX / 2;
  const pyCenter = pos.y * TILE_PX + TILE_PX / 2;
  const pendingSkip = world.pendingTimeSkip;
  const onlineCount = Math.max(1, onlineAccountIds.filter((id) => Boolean(participants[id])).length);
  const iAmReady = Boolean(pendingSkip && myAccountId && pendingSkip.readyAccountIds.includes(myAccountId));
  const curStamina = Math.round(myProfile?.energy ?? 0);
  const staminaInfo = getActorStaminaState(myProfile);
  const maxStamina = Math.max(1, staminaInfo.max);
  const staminaPct = Math.round((curStamina / maxStamina) * 100);
  const cappedStaminaPct = Math.max(0, 100 - staminaInfo.tiredCapPct);
  const isMyDeceased = Boolean(myProfile?.body?.deceased);
  const roomHash = currentNode.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  // Exact viewport culling bounds (unbounded seamless chunks on Overworld, clamped in Interiors!)
  const minTileX = camTileX;
  const maxTileX = viewMode === 'overworld' ? camTileX + camW - 1 : Math.min(gridW - 1, camTileX + camW - 1);
  const minTileY = camTileY;
  const maxTileY = viewMode === 'overworld' ? camTileY + camH - 1 : Math.min(gridH - 1, camTileY + camH - 1);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-950">
      {/* Fullscreen Interactive 2D Animated SVG World Viewport */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_center,rgba(24,24,27,0.9),rgba(9,9,11,1))] p-2 sm:p-3">
        <svg
          ref={svgRef}
          viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
          preserveAspectRatio="xMidYMid meet"
          onClick={handleStageClick}
          onMouseMove={handleStageMouseMove}
          onMouseLeave={() => {
            setHoverInfo(null);
            setHoveredEnemyId(null);
          }}
          role="img"
          overflow="hidden"
          aria-label={
            viewMode === 'overworld'
              ? `Adventure Overworld: ${overworldPalette?.label ?? 'Wilds'}`
              : `Adventure Area: ${currentNode.title}`
          }
          className={`h-full w-full max-h-full max-w-full cursor-pointer select-none rounded-2xl border border-zinc-800/90 bg-black shadow-2xl transition-opacity duration-150 ${
            transitionFlash ? 'opacity-20' : 'opacity-100'
          }`}
        >
          <StageSpriteDefs />

          {/* 1. Viewport-Culled Seamless Chunk / Interior Tile Grid Layer */}
          {viewMode === 'overworld' && overworldPalette
            ? Array.from({ length: maxTileY - minTileY + 1 }, (_, rIdx) => {
                const y = minTileY + rIdx;
                return Array.from({ length: maxTileX - minTileX + 1 }, (_, cIdx) => {
                  const x = minTileX + cIdx;
                  const cell = getOverworldTileAt(world, x, y, worldLandmarkAnchors);
                  const pal = overworldPalette;
                  const fill =
                    cell.kind === 'border'
                      ? worldBorder?.tileColor || '#18181b'
                      : cell.kind === 'water'
                        ? pal.overworldWater
                        : cell.kind === 'road' || cell.kind === 'landmark'
                          ? pal.overworldRoad
                          : (Math.abs(x + y)) % 2 === 0
                            ? pal.overworldGround
                            : pal.overworldGroundAlt;
                  const distToMe = Math.hypot(x - pos.x, y - pos.y);
                  const fogged =
                    distToMe > 4.6 && !isTileFogRevealed(world.overworldFog, x, y);
                  return (
                    <g key={`ow-${x}-${y}`} transform={`translate(${x * TILE_PX}, ${y * TILE_PX})`}>
                      <rect width={TILE_PX} height={TILE_PX} fill={fill} />
                      {cell.kind === 'border' && (
                        <path
                          d={
                            worldBorder?.kind === 'ocean_island'
                              ? 'M4 16 Q11 12 18 16 T32 16 M6 26 Q13 22 20 26 T32 26'
                              : worldBorder?.kind === 'quarantine_wall'
                                ? 'M4 8 H32 M4 18 H32 M4 28 H32 M14 8 V18 M24 18 V28'
                                : 'M4 30 L14 10 L22 22 L28 12 L34 30 Z'
                          }
                          fill={
                            worldBorder?.kind === 'ocean_island' || worldBorder?.kind === 'quarantine_wall'
                              ? 'none'
                              : 'rgba(255,255,255,0.08)'
                          }
                          stroke={worldBorder?.accentColor || '#71717a'}
                          strokeOpacity="0.35"
                          strokeWidth="1.4"
                        />
                      )}
                      {cell.kind === 'prop' && (
                        <BiomePropSvg
                          biomeId={pal.id}
                          accent={pal.interiorAccent}
                          groundAlt={pal.overworldGroundAlt}
                        />
                      )}
                      {fogged && (
                        <rect width={TILE_PX} height={TILE_PX} fill="rgba(4, 4, 8, 0.78)" />
                      )}
                    </g>
                  );
                });
              })
            : interior ? (
                <StaticInteriorLayer
                  interior={interior}
                  roomHash={roomHash}
                  daylight={daylight}
                  particleColor={atmoSpec.particleColor}
                  tilePx={TILE_PX}
                />
              ) : null}

          {/* 1b. Terminus-Style Hover Danger Tiles */}
          {dangerTiles.map((dt) => (
            <rect
              key={`dt-${dt.x}-${dt.y}`}
              x={dt.x * TILE_PX + 2}
              y={dt.y * TILE_PX + 2}
              width={TILE_PX - 4}
              height={TILE_PX - 4}
              rx={4}
              fill="rgba(244, 63, 94, 0.24)"
              stroke="rgba(251, 113, 133, 0.65)"
              strokeWidth="1.2"
              className="cr-pulse"
              pointerEvents="none"
            />
          ))}

          {/* 2. Interactive Entities Layer (Respects Pitch-Black Darkness & Viewport Culling) */}
          {activeEntities.map((ent) => {
            if (ent.x < minTileX || ent.x > maxTileX || ent.y < minTileY || ent.y > maxTileY) {
              return null;
            }
            // In true pitch darkness without light, hide distant enemies/objects outside vision cone!
            const distFromPlayer = Math.hypot(ent.x - pos.x, ent.y - pos.y);
            if (
              viewMode === 'interior' &&
              lightInfo.isDark &&
              !lightInfo.hasLight &&
              !lightInfo.moonlightLit &&
              ent.kind !== 'exit_door' &&
              distFromPlayer > lightInfo.visionRadiusTiles + (isHardcorePitchDark ? 0.2 : 1.0)
            ) {
              return null;
            }
            return (
              <g
                key={ent.id}
                style={{
                  transform: `translate(${ent.x * TILE_PX}px, ${ent.y * TILE_PX}px)`,
                  transition: 'transform 220ms ease-out',
                }}
              >
                <EntityMarkerSvg
                  entity={ent}
                  biomeAccent={palette?.interiorAccent || '#38bdf8'}
                />
                {ent.kind === 'npc' && (() => {
                  const cleanName = ent.label.replace(/\s*\([^)]*\)\s*$/, '').toLowerCase();
                  const spoken =
                    recentSpeechBySpeaker.get(`npcName:${ent.label.toLowerCase()}`) ||
                    recentSpeechBySpeaker.get(`npcName:${cleanName}`);
                  if (spoken) return <HeadSpeechBubbleSvg text={spoken} accent="#38bdf8" />;
                  if (aiStatus.state === 'generating' && panel.kind === 'dialogue' && panel.title === ent.label) {
                    return <HeadTypingBubbleSvg accent="#38bdf8" />;
                  }
                  if (activeTalkingIds.has(`npc:${ent.refId}`)) {
                    return <InConversationBadgeSvg accent="#38bdf8" />;
                  }
                  return null;
                })()}
                {(ent.kind === 'landmark' || ent.kind === 'npc' || ent.kind === 'enemy') && (() => {
                  const cleanLbl = ent.label.replace(/\s*\([^)]*\)\s*$/, '').trim();
                  const shownLbl = cleanLbl.length > 22 ? `${cleanLbl.slice(0, 20)}…` : cleanLbl;
                  return (
                    <text
                      x={TILE_PX / 2}
                      y={TILE_PX + 2}
                      textAnchor="middle"
                      fontSize="7.6"
                      fontWeight="700"
                      fontFamily="ui-sans-serif, system-ui, sans-serif"
                      fill="#f4f4f5"
                      stroke="#09090b"
                      strokeWidth="2.6"
                      paintOrder="stroke"
                    >
                      {shownLbl}
                    </text>
                  );
                })()}
              </g>
            );
          })}

          {/* 3. Live Multiplayer Teammates */}
          {visibleTeammates.map((peer, idx) => {
            let tx = peer.spatialPos?.x ?? (viewMode === 'interior' ? 5 + idx : 2 + idx);
            let ty = peer.spatialPos?.y ?? (viewMode === 'interior' ? 7 : 2);
            if (viewMode === 'overworld' && peer.spatialPos?.mode !== 'overworld') {
              const peerNodeId = peer.currentNodeId || map?.activeNodeId;
              const lm = worldLandmarkAnchors.find((l) => l.nodeId === peerNodeId);
              if (lm) {
                tx = lm.x + 1;
                ty = lm.y;
              }
            }
            const peerSpeech = recentSpeechBySpeaker.get(`acc:${peer.accountId}`);
            const peerTyping = Boolean(typingPeers[peer.accountId]);
            return (
              <g
                key={`peer-${peer.accountId}`}
                onClick={(ev) => {
                  ev.stopPropagation();
                  setPromptPeerId(peer.accountId);
                }}
                className="cursor-pointer"
                style={{
                  transform: `translate(${tx * TILE_PX}px, ${ty * TILE_PX}px)`,
                  transition: 'transform 130ms ease-out',
                }}
              >
                <PlayerTokenSvg
                  color={peer.color || '#38bdf8'}
                  initial={(peer.name || 'P').slice(0, 1).toUpperCase()}
                  facing={peer.spatialPos?.facing || 'down'}
                />
                {peerTyping ? (
                  <HeadTypingBubbleSvg accent="#38bdf8" />
                ) : peerSpeech ? (
                  <HeadSpeechBubbleSvg text={peerSpeech} accent={peer.color || '#38bdf8'} />
                ) : activeTalkingIds.has(`acc:${peer.accountId}`) ? (
                  <InConversationBadgeSvg accent={peer.color || '#38bdf8'} />
                ) : null}
                <text
                  x={TILE_PX / 2}
                  y={TILE_PX + 1}
                  textAnchor="middle"
                  fontSize="8"
                  fontWeight="700"
                  fontFamily="monospace"
                  fill="#bae6fd"
                  stroke="#09090b"
                  strokeWidth="2.2"
                  paintOrder="stroke"
                >
                  {peer.name.slice(0, 12)}
                </text>
              </g>
            );
          })}

          {/* 4. Trailing Follower Sprite */}
          {myFollowers.length > 0 && (
            <g
              style={{
                transform: `translate(${followerPos.x * TILE_PX}px, ${followerPos.y * TILE_PX}px)`,
                transition: 'transform 140ms ease-out',
              }}
            >
              <FollowerTokenSvg role={myFollowers[0].role} />
            </g>
          )}

          {/* 5. Active Local Player Sprite */}
          <g
            style={{
              transform: `translate(${pos.x * TILE_PX}px, ${pos.y * TILE_PX}px)`,
              transition: 'transform 120ms ease-out',
            }}
          >
            <PlayerTokenSvg
              color={myProfile?.color || '#f59e0b'}
              initial={(myProfile?.name || 'P').slice(0, 1).toUpperCase()}
              facing={facing}
              sneaking={stance === 'sneak'}
            />
            {isMySleeping && (
              <text
                x={TILE_PX / 2}
                y={-4}
                textAnchor="middle"
                fontSize="12"
                className="cr-bob"
                pointerEvents="none"
              >
                💤
              </text>
            )}
            {viewMode === 'interior' && myAccountId && recentSpeechBySpeaker.get(`acc:${myAccountId}`) ? (
              <HeadSpeechBubbleSvg
                text={recentSpeechBySpeaker.get(`acc:${myAccountId}`)!}
                accent={myProfile?.color || '#f59e0b'}
              />
            ) : viewMode === 'interior' && myAccountId && activeTalkingIds.has(`acc:${myAccountId}`) ? (
              <InConversationBadgeSvg accent={myProfile?.color || '#f59e0b'} />
            ) : null}
          </g>

          {/* 6. Animated SVG Noise Ripples */}
          {ripples.map((r) => (
            <circle
              key={r.id}
              cx={r.x * TILE_PX + TILE_PX / 2}
              cy={r.y * TILE_PX + TILE_PX / 2}
              r={16}
              fill="none"
              stroke={r.color}
              strokeWidth="2.2"
              className="cr-noise-ring"
              pointerEvents="none"
            />
          ))}

          {/* 6b. Deployed World Stations (Campfires, Barricades, Workbenches, Beacons) */}
          {(world.stations ?? [])
            .filter((st) =>
              viewMode === 'overworld'
                ? st.scope === 'overworld'
                : st.scope === 'interior' && (!st.nodeId || st.nodeId === currentNode.id)
            )
            .map((st) => {
              const cx = (st.x + 0.5) * TILE_PX;
              const cy = (st.y + 0.5) * TILE_PX;
              const isFire = st.kind === 'campfire';
              const icon =
                st.kind === 'campfire'
                  ? '🔥'
                  : st.kind === 'barricade'
                    ? '🧱'
                    : st.kind === 'workbench'
                      ? '🔧'
                      : '📡';
              return (
                <g key={st.id} transform={`translate(${cx}, ${cy})`} pointerEvents="none">
                  {st.providesLight && (
                    <circle
                      r={TILE_PX * (isFire ? 2.1 : 1.7)}
                      fill={isFire ? 'rgba(251, 146, 60, 0.16)' : 'rgba(56, 189, 248, 0.14)'}
                    />
                  )}
                  <circle
                    r={TILE_PX * 0.34}
                    fill="rgba(9, 9, 11, 0.85)"
                    stroke={isFire ? '#fb923c' : st.kind === 'barricade' ? '#38bdf8' : '#a78bfa'}
                    strokeWidth={1.6}
                  />
                  <text
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={16}
                  >
                    {icon}
                  </text>
                  <text
                    y={TILE_PX * 0.52}
                    textAnchor="middle"
                    fill="#e4e4e7"
                    fontSize={9}
                    fontWeight={700}
                  >
                    {st.label}
                  </text>
                </g>
              );
            })}

          {/* 6c. Shared Party Stage Pings (synced across multiplayer peers!) */}
          {activeStagePings
            .filter(
              (p) =>
                Date.now() - p.createdAt < 12_000 &&
                (viewMode === 'overworld'
                  ? p.scope === 'overworld'
                  : p.scope === 'interior' && (!p.nodeId || p.nodeId === currentNode.id))
            )
            .map((p) => {
              const cx = (p.x + 0.5) * TILE_PX;
              const cy = (p.y + 0.5) * TILE_PX;
              const color =
                p.kind === 'danger' ? '#f43f5e' : p.kind === 'loot' ? '#fbbf24' : '#34d399';
              const label =
                p.kind === 'danger' ? '⚠ Danger' : p.kind === 'loot' ? '★ Loot' : '⚑ Regroup';
              return (
                <g key={p.id} transform={`translate(${cx}, ${cy})`} pointerEvents="none">
                  <circle
                    r={TILE_PX * 0.65}
                    fill="none"
                    stroke={color}
                    strokeWidth={2.5}
                    className="cr-noise-ring"
                  />
                  <rect
                    x={-36}
                    y={-TILE_PX * 0.85}
                    width={72}
                    height={16}
                    rx={6}
                    fill="rgba(9,9,11,0.9)"
                    stroke={color}
                    strokeWidth={1}
                  />
                  <text
                    y={-TILE_PX * 0.85 + 11}
                    textAnchor="middle"
                    fill={color}
                    fontSize={9}
                    fontWeight={700}
                  >
                    {label} · {p.senderName.slice(0, 8)}
                  </text>
                </g>
              );
            })}

          {/* 7. Dynamic Reactive Weather + Time-of-Day + Custom Hue Tinting Atmosphere */}
          <g transform={`translate(${viewX}, ${viewY})`}>
            <StageAtmosphereSvg
              width={viewW}
              height={viewH}
              weather={world.weather}
              daylight={daylight}
              isExposed={isExposed}
            />
          </g>

          {/* 8. Dynamic Pitch-Black / Flashlight / Moonlight Vignette */}
          {lightInfo.isDark && (
            <>
              <defs>
                <radialGradient
                  id="cr-darkness-mask"
                  gradientUnits="userSpaceOnUse"
                  cx={pxCenter}
                  cy={pyCenter}
                  r={TILE_PX * lightInfo.visionRadiusTiles}
                >
                  <stop offset="0%" stopColor="#000000" stopOpacity="0" />
                  <stop
                    offset="100%"
                    stopColor={lightInfo.moonlightLit ? '#0f172a' : '#000000'}
                    stopOpacity={
                      lightInfo.moonlightLit
                        ? '0.46'
                        : lightInfo.hasLight
                          ? '0.58'
                          : isHardcorePitchDark
                            ? '0.99'
                            : '0.94'
                    }
                  />
                </radialGradient>
              </defs>
              <rect
                x={0}
                y={0}
                width={gridW * TILE_PX}
                height={gridH * TILE_PX}
                fill="url(#cr-darkness-mask)"
                pointerEvents="none"
              />
            </>
          )}
        </svg>

        {/* Top Floating HUD Bar (No Overworld Teleport Cheese Button!) */}
        <div className="pointer-events-none absolute top-3 right-3 left-3 flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800/90 bg-zinc-950/85 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur-md">
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-200">
              {viewMode === 'overworld' ? (
                <>
                  <Compass className="h-3 w-3" /> Overworld · {overworldPalette?.label ?? 'Wilds'}
                </>
              ) : (
                <>
                  <MapPin className="h-3 w-3" />{' '}
                  {shelter === 'outdoor'
                    ? 'Outdoor'
                    : shelter === 'covered_open'
                      ? 'Covered'
                      : 'Interior'}{' '}
                  · {currentNode.title}
                  {interior && (() => {
                    const sr = getSubRoomAt(interior, pos.x, pos.y);
                    return sr && interior.subRooms.length > 1 ? ` · ${sr.name}` : '';
                  })()}
                </>
              )}
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-md border border-zinc-700/80 bg-zinc-900/90 px-2 py-0.5 font-mono text-[10px] capitalize text-zinc-200"
              title="Live weather, lunar cycle & time-of-day atmosphere"
            >
              <CloudRain className="h-3 w-3" style={{ color: atmoSpec.particleColor }} />
              {atmoSpec.label} · {daylight}
              {(daylight === 'night' || daylight === 'dusk') && (
                <span className="ml-0.5 text-sky-200">
                  · {lunarInfo.glyph} {lunarInfo.label}
                </span>
              )}
            </span>
            {visibleTeammates.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/35 bg-sky-500/10 px-2 py-0.5 font-mono text-[10px] text-sky-200">
                <Users className="h-3 w-3" /> +{visibleTeammates.length} nearby
              </span>
            )}
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-zinc-800/90 bg-zinc-950/85 px-2 py-1.5 shadow-lg backdrop-blur-md">
            <button
              type="button"
              onClick={() => proposeTimeSkip(60, 'Rest & recover')}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[10px] font-semibold text-amber-200 transition hover:bg-amber-500/20"
            >
              <Clock className="h-3 w-3" />
              Rest 1h
            </button>
            <button
              type="button"
              onClick={() => toggleSleepAction()}
              title={
                isMySleeping
                  ? 'Wake up immediately'
                  : 'Sleep dynamically (auto-skips turns in multiplayer without blocking others; recovers until you Wake Up)'
              }
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-semibold transition ${
                isMySleeping
                  ? 'border-amber-400/70 bg-amber-500/25 text-amber-100 hover:bg-amber-500/35'
                  : 'border-violet-500/45 bg-violet-500/15 text-violet-200 hover:bg-violet-500/25'
              }`}
            >
              {isMySleeping ? '☀️ Wake Up' : '🌙 Sleep'}
            </button>
          </div>
        </div>

        {/* Hover Tile / Entity Cost & Danger Preview Pill */}
        {!isDrawerOpen && hoverInfo && (
          <div className="pointer-events-none absolute top-16 right-4 hidden rounded-lg border border-zinc-800/90 bg-zinc-950/90 px-2.5 py-1 text-[10px] text-zinc-200 shadow-lg backdrop-blur-md sm:block">
            <span className="font-semibold text-amber-200">{hoverInfo.label}</span>
            <span className="ml-1.5 text-zinc-400">· {hoverInfo.detail}</span>
          </div>
        )}

        {/* Co-op Multiplayer Time-Skip / Turn Ready Check Banner */}
        {pendingSkip && (
          <div className="absolute top-16 left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-amber-500/50 bg-zinc-950/95 px-3 py-2 text-xs text-amber-100 shadow-2xl backdrop-blur-md">
            <Clock className="h-4 w-4 text-amber-400" />
            <span>
              <strong>{pendingSkip.proposerName}</strong> proposed passing{' '}
              <strong>
                {pendingSkip.minutes >= 60
                  ? `${(pendingSkip.minutes / 60).toFixed(pendingSkip.minutes % 60 === 0 ? 0 : 1)}h`
                  : `${pendingSkip.minutes}m`}
              </strong>{' '}
              ({pendingSkip.reason}) ·{' '}
              <span className="font-mono text-amber-300">
                {pendingSkip.readyAccountIds.length}/{onlineCount} Ready
              </span>
            </span>
            {!iAmReady && (
              <button
                type="button"
                onClick={() => voteTimeSkip('ready')}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-zinc-950 hover:bg-emerald-400"
              >
                <Check className="h-3 w-3" /> Ready
              </button>
            )}
            {role === 'host' && (
              <button
                type="button"
                onClick={() => voteTimeSkip('force')}
                className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-500/20 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
              >
                <FastForward className="h-3 w-3" /> Skip Now
              </button>
            )}
            <button
              type="button"
              onClick={() => voteTimeSkip('cancel')}
              className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Player-to-Player Interaction & Trade Prompt Modal */}
        {!isDrawerOpen && promptPeerId && participants[promptPeerId] && (() => {
          const peer = participants[promptPeerId];
          const giveableGear = (myProfile?.gear ?? []).filter((g) => !g.equipped).slice(0, 6);
          return (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 p-3 backdrop-blur-[1px]">
              <div className="w-full max-w-sm rounded-2xl border border-sky-500/45 bg-zinc-950/95 p-4 shadow-2xl">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900">
                      <svg viewBox="0 0 36 36" className="h-10 w-10">
                        <StageSpriteDefs />
                        <PlayerTokenSvg
                          color={peer.color || '#38bdf8'}
                          initial={(peer.name || 'P').slice(0, 1).toUpperCase()}
                          facing="down"
                        />
                      </svg>
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-zinc-100">{peer.name}</h3>
                      <p className="mt-0.5 text-xs text-sky-300">
                        Teammate · HP {Math.round(peer.body?.overallHealth ?? peer.hp)}/{peer.maxHp}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPromptPeerId(null)}
                    className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      openOrJoinConversation('player', peer.accountId, peer.name);
                      setPromptPeerId(null);
                      setPanel({
                        kind: 'dialogue',
                        title: peer.name,
                        subtitle: 'Player Conversation',
                        targetId: peer.accountId,
                        targetKind: 'player',
                      });
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 py-2 text-xs font-bold text-zinc-950 transition hover:bg-sky-400"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Talk / Join Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      openOrJoinConversation('player', peer.accountId, peer.name);
                      setPromptPeerId(null);
                      setPanel({
                        kind: 'action',
                        title: `Act Toward ${peer.name}`,
                        subtitle: 'Co-op Action',
                      });
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/45 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-500/25"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    Act
                  </button>
                </div>

                {giveableGear.length > 0 && (
                  <div className="mt-3 border-t border-zinc-800 pt-2.5">
                    <div className="mb-1.5 flex items-center gap-1 font-mono text-[10px] uppercase text-zinc-400">
                      <Gift className="h-3 w-3 text-emerald-400" />
                      Hand Over / Trade Item
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {giveableGear.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            giveItemToPlayer(peer.accountId, item.id);
                            setPromptPeerId(null);
                          }}
                          className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-[11px] font-medium text-emerald-200 transition hover:bg-emerald-500/20"
                        >
                          {item.name}
                          {(item.uses ?? 1) > 1 ? ` ×${item.uses}` : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* Non-Blocking Docked Quick Object/NPC Interaction Card (Walk away with WASD to auto-cancel!) */}
        {!isDrawerOpen && promptTarget && (
          <div className="pointer-events-none absolute right-3 bottom-16 left-3 z-20 flex justify-center sm:bottom-16">
            <div className="pointer-events-auto w-full max-w-sm rounded-2xl border border-amber-500/45 bg-zinc-950/95 p-3.5 shadow-2xl backdrop-blur-md">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900">
                    <svg viewBox="0 0 36 36" className="h-10 w-10">
                      <StageSpriteDefs />
                      <EntityMarkerSvg
                        entity={promptTarget}
                        biomeAccent={palette?.interiorAccent || '#38bdf8'}
                      />
                    </svg>
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-zinc-100">{promptTarget.label}</h3>
                    {promptTarget.sublabel && (
                      <p className="mt-0.5 text-xs text-zinc-400">{promptTarget.sublabel}</p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPromptTarget(null)}
                  className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {promptTarget.kind === 'spot' && (
                  <button
                    type="button"
                    onClick={() => executeEntityAction(promptTarget, 'search')}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400"
                  >
                    <Search className="h-3.5 w-3.5" />
                    {promptTarget.searched ? 'Search Again' : 'Scavenge / Search'}
                  </button>
                )}
                {promptTarget.kind === 'feature' && (
                  <button
                    type="button"
                    onClick={() => executeEntityAction(promptTarget, 'inspect')}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-400"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Inspect Feature
                  </button>
                )}
                {promptTarget.kind === 'npc' && (
                  <button
                    type="button"
                    onClick={() => executeEntityAction(promptTarget, 'talk')}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-3 py-2 text-xs font-bold text-zinc-950 transition hover:bg-sky-400"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Talk to {promptTarget.label.replace(/\s*\([^)]*\)\s*$/, '')}
                  </button>
                )}
                {promptTarget.kind === 'facility' && (
                  <button
                    type="button"
                    onClick={() => executeEntityAction(promptTarget, 'use')}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-violet-500 px-3 py-2 text-xs font-bold text-zinc-950 transition hover:bg-violet-400"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    Use Facility
                  </button>
                )}
                {promptTarget.kind === 'enemy' && (
                  <button
                    type="button"
                    onClick={() => executeEntityAction(promptTarget, 'attack')}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-500 px-3 py-2 text-xs font-bold text-zinc-950 transition hover:bg-rose-400"
                  >
                    <Swords className="h-3.5 w-3.5" />
                    Engage Combat
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPromptTarget(null)}
                  className="rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bottom-Center Terminus AP/Stamina Stance & End Turn Bar (or Dynamic Sleeping Banner) */}
        {!isDrawerOpen && isMySleeping && (
          <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-violet-500/55 bg-zinc-950/95 px-4 py-2 text-xs text-violet-100 shadow-2xl backdrop-blur-md">
            <span className="text-base">💤</span>
            <div className="min-w-0">
              <div className="font-bold text-violet-200">
                Sleeping · {Math.round(myProfile?.needs?.fatigue ?? 0)}% Tiredness
              </div>
              <div className="text-[10px] text-zinc-400">
                {allOnlineSleeping
                  ? 'Time advancing automatically — click Wake Up anytime.'
                  : 'Auto-skipping turns while teammates explore.'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => toggleSleepAction(true)}
              className="shrink-0 rounded-xl bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-zinc-950 transition hover:bg-amber-300"
            >
              ☀️ Wake Up
            </button>
          </div>
        )}
        {/* Tactile Animated Roll Feedback Banner for every chance-based check */}
        {!isMyDeceased && latestRollFeedback && (
          <div className="pointer-events-none absolute bottom-16 left-1/2 z-40 -translate-x-1/2 sm:bottom-14">
            <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-amber-400/50 bg-zinc-950/94 px-3 py-1.5 text-[11px] shadow-2xl backdrop-blur-md">
              <span className="text-sm">🎲</span>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-bold uppercase text-amber-300">
                    {latestRollFeedback.roll.category || 'Check'}
                  </span>
                  <span
                    className={`font-bold ${
                      latestRollFeedback.roll.band === 'crit'
                        ? 'text-emerald-300'
                        : latestRollFeedback.roll.band === 'hit'
                          ? 'text-sky-200'
                          : latestRollFeedback.roll.band === 'mixed'
                            ? 'text-amber-200'
                            : 'text-rose-300'
                    }`}
                  >
                    {latestRollFeedback.roll.label}
                  </span>
                  {latestRollFeedback.roll.rawTotal !== undefined && (
                    <span className="font-mono text-[10px] text-zinc-400">
                      (Rolled {latestRollFeedback.roll.rawTotal})
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDismissedRollId(latestRollFeedback.id)}
                className="rounded p-0.5 text-zinc-500 hover:text-zinc-200"
                aria-label="Dismiss roll"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}

        {!isDrawerOpen && !isMySleeping && !isMyDeceased && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 flex-col items-center gap-1.5">
            <StageQuickHotbar
              profile={myProfile}
              disabled={isDrawerOpen || Boolean(sceneModal) || isMyDeceased}
              onUseOrEquipItem={(item) => {
                const isConsumable =
                  item.kind === 'consumable' ||
                  typeof item.uses === 'number' ||
                  /water|canteen|bottle|food|ration|bandage|med|kit|potion|salve/i.test(item.name);
                if (isConsumable) {
                  consumeItemAction(item.id);
                } else {
                  toggleEquipItemAction(item.id);
                }
              }}
              onDeployStation={(kind) => deployStation(kind)}
            />
            <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-zinc-800/90 bg-zinc-950/90 px-3 py-1.5 text-[11px] shadow-2xl backdrop-blur-md">
            <div
              className="flex items-center gap-1.5"
              title={
                cappedStaminaPct > 0
                  ? `Stamina ${curStamina}/${maxStamina} · Temporarily capped at ${staminaInfo.tiredCapPct}% (${staminaInfo.capReason || 'Limited'})`
                  : `Stamina ${curStamina}/${maxStamina}`
              }
            >
              <Zap className="h-3.5 w-3.5 text-sky-400" />
              <div className="relative h-2 w-20 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className={`h-full rounded-full transition-all ${
                    staminaPct <= 20 ? 'bg-rose-500' : staminaPct <= 50 ? 'bg-amber-400' : 'bg-sky-400'
                  }`}
                  style={{ width: `${staminaPct}%` }}
                />
                {cappedStaminaPct > 0 && (
                  <div
                    className="absolute inset-y-0 right-0 border-l-2 border-rose-300/90 bg-rose-600/80"
                    style={{
                      width: `${cappedStaminaPct}%`,
                      backgroundImage:
                        'repeating-linear-gradient(-45deg, rgba(225,29,72,0.88), rgba(225,29,72,0.88) 3px, rgba(136,19,55,0.92) 3px, rgba(136,19,55,0.92) 6px)',
                    }}
                  />
                )}
              </div>
              <span className="font-mono text-[10px] font-semibold text-sky-200">
                {curStamina}/{maxStamina}
              </span>
            </div>

            <div className="h-4 w-px bg-zinc-800" />

            <div className="flex items-center gap-1">
              {(['sneak', 'walk', 'sprint'] as MoveStance[]).map((s) => {
                const cfg = STANCE_CONFIG[s];
                const cost = viewMode === 'overworld' ? cfg.overworldCost : cfg.interiorCost;
                const active = stance === s;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={(e) => {
                      setStance(s);
                      e.currentTarget.blur();
                    }}
                    className={`rounded-lg border px-2 py-0.5 text-[10px] font-semibold transition ${
                      active
                        ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-100'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                    title={`${cfg.label}: ${cost} Stamina${cfg.steps > 1 ? ` · ${cfg.steps} tiles` : ''}`}
                  >
                    {cfg.label} <span className="opacity-70">{cost}</span>
                  </button>
                );
              })}
            </div>

            <div className="h-4 w-px bg-zinc-800" />

            <button
              type="button"
              onClick={() => sendStagePing('regroup')}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
              title="Ping your current tile for party members"
            >
              <MapPin className="h-3 w-3" />
              Ping
            </button>

            <button
              type="button"
              onClick={() => proposeTimeSkip(15, 'End Turn')}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold text-amber-200 transition hover:bg-amber-500/25"
              title="End Turn (+15m world tick, enemies move, recover Stamina)"
            >
              <RotateCw className="h-3 w-3" />
              End Turn
              <kbd className="hidden rounded bg-amber-500/20 px-1 font-mono text-[9px] sm:inline">
                Space
              </kbd>
            </button>
          </div>
          </div>
        )}

        {/* Persistent Compact Activity Log (bottom-left — readable, collapsible, opens full Log on click!) */}
        {!isDrawerOpen && !promptTarget && !sceneModal && !isMyDeceased && (
          <div className="absolute bottom-16 left-3 z-10 w-[min(22rem,calc(100vw-1.5rem))] sm:bottom-14">
            <div className="rounded-xl border border-zinc-700/75 bg-zinc-950/86 shadow-xl backdrop-blur-md overflow-hidden">
              <div className="flex items-center justify-between border-b border-zinc-800/80 px-2.5 py-1">
                <button
                  type="button"
                  onClick={() => setPanel({ kind: 'log' })}
                  className="inline-flex items-center gap-1.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-zinc-300 hover:text-amber-200 transition"
                  title="Open full Activity Log"
                >
                  <BookOpen className="h-3 w-3 text-amber-400" />
                  Log ({entries.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLogCollapsed((v) => !v)}
                  className="rounded px-1.5 py-0.5 font-mono text-[9px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                >
                  {logCollapsed ? 'Show' : 'Hide'}
                </button>
              </div>
              {!logCollapsed && (
                <button
                  type="button"
                  onClick={() => setPanel({ kind: 'log' })}
                  className="block w-full space-y-1 px-2.5 py-1.5 text-left text-[10.5px] leading-snug text-zinc-200 hover:bg-zinc-900/60 transition"
                >
                  {recentCompactLog.length === 0 ? (
                    <div className="text-zinc-500 italic">No recent activity yet.</div>
                  ) : (
                    recentCompactLog.map((row) => (
                      <div key={row.id} className="truncate">
                        <span
                          className={`mr-1 font-mono text-[9px] font-bold uppercase ${
                            row.isWorld ? 'text-amber-300' : 'text-emerald-300'
                          }`}
                        >
                          {row.actor}:
                        </span>
                        <span className="text-zinc-200/95">{row.text}</span>
                      </div>
                    ))
                  )}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Contextual Nearby [E] Action Pills (hidden whenever any modal/card is open — zero collisions!) */}
        {!isDrawerOpen && !promptTarget && !sceneModal && (
          <div className="absolute right-3 bottom-16 flex w-64 flex-col gap-2 sm:bottom-14 sm:w-72">
            {nearbyInteractables.length > 0 && (
              <div className="rounded-xl border border-amber-500/35 bg-zinc-950/90 p-2 text-[11px] shadow-xl backdrop-blur-md">
                <div className="space-y-1">
                  {nearbyInteractables.slice(0, 3).map((ent) => (
                    <button
                      key={ent.id}
                      type="button"
                      onClick={() => openInteractionTarget(ent)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-amber-500/45 bg-amber-500/15 px-2.5 py-1.5 text-left text-[11px] font-semibold text-amber-100 transition hover:bg-amber-500/25"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <svg viewBox="0 0 36 36" className="h-4 w-4 shrink-0">
                          <EntityMarkerSvg
                            entity={ent}
                            biomeAccent={palette?.interiorAccent || '#38bdf8'}
                          />
                        </svg>
                        <span className="leading-tight">{ent.label}</span>
                      </span>
                      <span className="shrink-0 rounded bg-amber-500/25 px-1.5 py-0.5 font-mono text-[9px] text-amber-200">
                        [E]
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Compact Mobile D-Pad */}
            <div className="grid grid-cols-3 gap-1 rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1.5 sm:hidden">
              <div />
              <button
                type="button"
                onClick={() => stepBy(0, -1)}
                className="rounded bg-zinc-900 py-1.5 text-xs text-zinc-200 active:bg-zinc-800"
              >
                ▲
              </button>
              <div />
              <button
                type="button"
                onClick={() => stepBy(-1, 0)}
                className="rounded bg-zinc-900 py-1.5 text-xs text-zinc-200 active:bg-zinc-800"
              >
                ◀
              </button>
              <button
                type="button"
                onClick={() => stepBy(0, 1)}
                className="rounded bg-zinc-900 py-1.5 text-xs text-zinc-200 active:bg-zinc-800"
              >
                ▼
              </button>
              <button
                type="button"
                onClick={() => stepBy(1, 0)}
                className="rounded bg-zinc-900 py-1.5 text-xs text-zinc-200 active:bg-zinc-800"
              >
                ▶
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Unified Scene Vignette Modal (First-Visit Area Arrival, Object/Container Story Card, Wake-Up Beat) */}
      {!isDrawerOpen && sceneModal && (
        <SceneVignetteModal
          scene={sceneModal}
          imageStatus={imageStatus}
          biomeAccent={palette?.interiorAccent || '#38bdf8'}
          onClose={() => {
            if (sceneModal.kind === 'area_entry') {
              markRoomEntrySeen(sceneModal.node.id);
            }
            setSceneModal(null);
          }}
          onPaintScene={(node) => {
            const autoPrompt = `${node.title}, ${node.summary}, ${node.threatLabel}, grounded tabletop RPG environment, atmospheric wide shot`;
            void requestSceneImage(autoPrompt);
          }}
          onExecuteObject={(target) => {
            executeEntityAction(target, target.kind === 'spot' ? 'search' : 'inspect');
            const freshState = useRpgStore.getState();
            const freshNode = freshState.world?.campaignMap?.nodes.find(
              (n) => n.id === currentNode?.id
            );
            const freshSpot = freshNode?.spots?.find((s) => s.id === target.refId);
            const freshFeat = freshNode?.features?.find((f) => f.id === target.refId);
            const freshGear = freshState.participants[myAccountId]?.gear ?? [];
            const foundNames = freshSpot?.foundItemNames ?? [];
            const usable =
              freshGear.find(
                (item) =>
                  foundNames.includes(item.name) &&
                  (item.kind === 'food' ||
                    item.kind === 'water' ||
                    item.kind === 'medical' ||
                    item.kind === 'consumable')
              ) ?? null;
            const equippable =
              freshGear.find(
                (item) =>
                  foundNames.includes(item.name) &&
                  !item.equipped &&
                  (item.kind === 'clothing' || item.kind === 'weapon' || item.kind === 'light')
              ) ?? null;
            const revealText =
              freshSpot?.searchVignette ||
              freshFeat?.inspectVignette ||
              buildGroundedObjectRevealFallback({
                kind: target.kind === 'spot' ? 'spot' : 'feature',
                label: freshSpot?.name || freshFeat?.name || target.label,
                foundItemNames: foundNames,
                feature: freshFeat,
              });
            const latestEntry = freshState.entries[freshState.entries.length - 1];
            const rollBadge = latestEntry?.roll?.label;
            setSceneModal((prev) =>
              prev && prev.kind === 'object'
                ? {
                    ...prev,
                    revealVignette: revealText,
                    alreadyDone: true,
                    searchedNow: true,
                    foundItemNames: foundNames,
                    usableItem: usable,
                    equippableItem: equippable,
                    rollBadge,
                  }
                : null
            );
          }}
          onUseFoundItem={(itemId) => {
            consumeItemAction(itemId);
          }}
          onEquipFoundItem={(itemId) => {
            toggleEquipItemAction(itemId);
          }}
          onLootCorpseItem={(corpseId, itemId) => {
            lootCorpseAction(corpseId, itemId);
            const freshNode = useRpgStore
              .getState()
              .world?.campaignMap?.nodes.find((n) => n.id === currentNode?.id);
            const freshCorpse = freshNode?.corpses?.find((c) => c.id === corpseId);
            if (freshCorpse) {
              setSceneModal((prev) =>
                prev && prev.kind === 'corpse' ? { ...prev, corpse: freshCorpse } : prev
              );
            }
          }}
          onCorpseAct={(_corpse, actionText) => {
            submitEntry('action', actionText, { forceRoll: false });
            setPanel({ kind: 'log' });
          }}
          fateTokens={myProfile?.fateTokens ?? 0}
          onPushLuckSearch={(target) => {
            submitEntry('action', `@search --luck ${target.label}`, { forceRoll: false });
            const freshState = useRpgStore.getState();
            const freshNode = freshState.world?.campaignMap?.nodes.find(
              (n) => n.id === currentNode?.id
            );
            const freshSpot = freshNode?.spots?.find((s) => s.id === target.refId);
            const freshGear = freshState.participants[myAccountId]?.gear ?? [];
            const foundNames = freshSpot?.foundItemNames ?? [];
            const usable =
              freshGear.find(
                (item) =>
                  foundNames.includes(item.name) &&
                  (item.kind === 'food' ||
                    item.kind === 'water' ||
                    item.kind === 'medical' ||
                    item.kind === 'consumable')
              ) ?? null;
            const equippable =
              freshGear.find(
                (item) =>
                  foundNames.includes(item.name) &&
                  !item.equipped &&
                  (item.kind === 'clothing' || item.kind === 'weapon' || item.kind === 'light')
              ) ?? null;
            const latestEntry = freshState.entries[freshState.entries.length - 1];
            setSceneModal((prev) =>
              prev && prev.kind === 'object'
                ? {
                    ...prev,
                    foundItemNames: foundNames,
                    usableItem: usable,
                    equippableItem: equippable,
                    rollBadge: latestEntry?.roll?.label || '🍀 Fate Surge',
                    luckUsed: true,
                  }
                : null
            );
          }}
        />
      )}

      {/* Properly Bounded, Scrollable Contextual Interaction / Pokémon Combat / Split-Pane NPC Dialogue / Chronicle Modal */}
      {isDrawerOpen && (
        <div className="absolute inset-0 z-30 flex items-end justify-center bg-black/50 p-2 backdrop-blur-[2px] sm:items-center sm:p-4">
          {!combatActive && panel.kind === 'dialogue' ? (
            <NpcDialogueModal
              targetId={panel.targetId}
              targetKind={panel.targetKind}
              fallbackTitle={panel.title}
              fallbackSubtitle={panel.subtitle}
              activeThreadId={activeThreadId}
              onClose={() => {
                setPanel({ kind: 'closed' });
                setActiveThreadId(null);
              }}
              onOpenOoc={onOpenOoc}
            />
          ) : (
            <div
              className={`flex w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-700/90 bg-zinc-950/95 shadow-2xl ${
                combatActive ? 'max-h-[90%]' : 'h-[84%] max-h-[780px]'
              }`}
            >
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800 px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-xs">
                  {combatActive ? (
                    <Swords className="h-4 w-4 text-rose-400" />
                  ) : (
                    <BookOpen className="h-4 w-4 text-emerald-400" />
                  )}
                  <span className="font-semibold text-zinc-100">
                    {combatActive ? 'Active Combat Encounter' : 'Activity Log'}
                  </span>
                </div>
                {!combatActive && (
                  <button
                    type="button"
                    onClick={() => {
                      setPanel({ kind: 'closed' });
                      setActiveThreadId(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-800"
                  >
                    <X className="h-3.5 w-3.5" />
                    Back to Exploring
                  </button>
                )}
              </div>

              {combatActive ? (
                <div className="overflow-y-auto">
                  <CombatStageBanner />
                </div>
              ) : (
                <>
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                    <StoryFeed filterThreadId={null} filterDay={world.clock?.day ?? 1} />
                  </div>
                  <WritingIndicatorBar />
                  <Composer
                    onOpenOoc={onOpenOoc ?? (() => {})}
                    mode="chronicle"
                    lockedTarget={null}
                  />
                </>
              )}
            </div>
          )}
        </div>
      )}
      {/* "Previously On..." Story Recap Modal when resuming a saved campaign */}
      <StoryRecapModal
        open={showResumeRecap && !isMyDeceased}
        world={world}
        entries={entries}
        onClose={dismissResumeRecap}
      />

      {/* Dramatic Context-Aware Game Over Modal (locks out all actions until respawn) */}
      {isMyDeceased && myProfile && (
        <GameOverModal
          profile={myProfile}
          world={world}
          locationTitle={currentNode.title}
          llmSettings={llmSettings}
          onRespawn={respawnNewSurvivorAction}
        />
      )}
    </div>
  );
}
