import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Dices,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Target,
  UserPlus,
  Wand2,
} from 'lucide-react';
import { PLAYER_COLORS } from '../data/presets';
import { playSoundEffect } from '../services/audio/sfx';
import { debugLog } from '../services/debug/debugMode';
import { generateCharacterBioFromIdea } from '../services/llm/characterBio';
import {
  auditCharacterSetupLocal,
  auditCharacterSetupWithAi,
  clampCharacterStats,
  STAT_PRESETS,
} from '../services/rpg/aiAdjudicator';
import { createSweetSpot, simulateDiceToRest } from '../services/rpg/dicePhysics';
import {
  diceIdForCount,
  evaluateDiceOutcome,
  generateRollSeed,
  getDiceSpec,
} from '../services/rpg/mechanics';
import { resolveWorldRuleset } from '../services/rpg/ruleset';
import { computeGreedStakesPreview, parseWishList, resolveWishLoadout } from '../services/rpg/wishRoll';
import { getGenreOccupationLabel, OCCUPATION_PRESETS, SKILL_CATALOG } from '../services/sim/skills';
import {
  clampCharacterPrimitives,
  computeVitalityBodyModifiers,
  deriveLegacyStatsFromPrimitives,
  deriveMaxStaminaFromVitality,
  derivePrimitivesFromLegacyStats,
  PRIMITIVE_CATALOG,
  PRIMITIVE_CREATION_BUDGET,
  PRIMITIVE_ORDER,
  resolvePrimitivePointGamble,
  ZERO_PRIMITIVES,
  type PrimitiveGambleOutcome,
} from '../services/sim/primitives';
import {
  DEFAULT_FATE_TOKEN,
  getFallbackStarterItemPool,
  getFallbackTraitPool,
} from '../services/sim/worldSchema';
import { useRpgStore } from '../store/useRpgStore';
import type {
  CharacterAuditResult,
  CharacterPrimitives,
  CharacterStats,
  DiceSweetSpot,
  DiceThrowVector,
  Gender,
  OccupationId,
  PrimitiveId,
  WishRollMode,
  WishRollOutcome,
} from '../types/rpg';
import { AvatarBadge } from './AvatarBadge';
import { AutoTextarea } from './AutoTextarea';
import { ClankersRealmLogo } from './ClankersRealmLogo';
import type { DiceTrayPlaybackSpec } from './DiceTrayCanvas';
import { SchemaIcon } from './SchemaIcon';
import { formatDiceCountLabel, UnifiedDiceRoller } from './UnifiedDiceRoller';

const QUICK_NAMES_MALE = ['Kael', 'Ronan', 'Mateo', 'Dante', 'Soren', 'Taro', 'Gideon', 'Bram'];
const QUICK_NAMES_FEMALE = ['Lyra', 'Nadia', 'Sora', 'Elena', 'Mira', 'Freya', 'Vesper', 'Talia'];
const QUICK_APPEARANCES = [
  'Weathered coat over practical layers, sharp watchful eyes, ink-stained fingers, and a calm, measured stance.',
  'Lean athletic build, cropped dark hair, faint scar across the cheekbone, and worn utility boots ready to move.',
  'Broad-shouldered frame, heavy hooded cloak, brass compass clipped to the belt, and a dry, observant expression.',
  'Compact agile frame, tucked scarf, satchel stuffed with field notes, and restless hands always checking gear.',
];

export function SessionCharacterModal() {
  const roomId = useRpgStore((s) => s.roomId);
  const role = useRpgStore((s) => s.role);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const soundEnabled = useRpgStore((s) => s.soundEnabled);
  const activeAccount = useRpgStore((s) =>
    s.activeAccountId ? s.accounts.find((a) => a.id === s.activeAccountId) ?? null : null
  );
  const participants = useRpgStore((s) => s.participants);
  const world = useRpgStore((s) => s.world);
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const completeSessionCharacter = useRpgStore((s) => s.completeSessionCharacter);
  const leaveRoom = useRpgStore((s) => s.leaveRoom);
  const pushToast = useRpgStore((s) => s.pushToast);

  const accountId = activeAccount?.id || selfPeerId;
  const existingProfile = accountId ? participants[accountId] : undefined;

  const isSeatedInRoom = Boolean(
    roomId && world && role && accountId && (role === 'host' || selfPeerId)
  );
  const alreadyCompleted = Boolean(
    existingProfile &&
      (existingProfile.setupComplete ||
        (existingProfile.gear?.length ?? 0) > 0 ||
        (existingProfile.abilities?.length ?? 0) > 0 ||
        Boolean(existingProfile.stats) ||
        ((existingProfile.name || '').trim().length > 0 &&
          (existingProfile.name || '').trim() !== 'Adventurer'))
  );
  const needsSessionCharacter = Boolean(isSeatedInRoom && existingProfile && !alreadyCompleted);

  useEffect(() => {
    debugLog('SessionCharacterModal', 'State evaluated', {
      roomId,
      role,
      hasWorld: Boolean(world),
      hasExistingProfile: Boolean(existingProfile),
      alreadyCompleted,
      needsSessionCharacter,
    });
  }, [roomId, role, world, existingProfile, alreadyCompleted, needsSessionCharacter]);

  const ruleset = useMemo(
    () => (world ? resolveWorldRuleset(world) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roomId, world?.title, world?.setting, world?.location, world?.ruleset]
  );

  const [charName, setCharName] = useState('');
  const [gender, setGender] = useState<Gender>('male');
  const [occupation, setOccupation] = useState<OccupationId>('ranger');
  const [selectedCustomOccId, setSelectedCustomOccId] = useState<string | null>(null);
  const [persona, setPersona] = useState('');
  const [bioSeed, setBioSeed] = useState('');
  const [bioBusy, setBioBusy] = useState(false);
  const [bioTakes, setBioTakes] = useState(0);

  const customOccupations = world?.schema?.occupations ?? [];
  const hasCustomOccupations = customOccupations.length > 0;
  const activeCustomOcc = hasCustomOccupations
    ? customOccupations.find((o) => o.id === selectedCustomOccId) ?? customOccupations[0]
    : null;

  const activeStatProfiles = useMemo(() => {
    const custom = world?.schema?.statProfiles ?? [];
    if (custom.length > 0) {
      return custom.map((p) => ({
        id: p.id,
        label: p.label,
        stats: clampCharacterStats(p.stats),
      }));
    }
    return STAT_PRESETS;
  }, [world?.schema?.statProfiles]);

  // 4 Universal Primitives — start strictly UNALLOCATED (0/0/0/0) with scenario-packaged free points
  const [primitives, setPrimitives] = useState<CharacterPrimitives>(ZERO_PRIMITIVES);
  const [gambleStake, setGambleStake] = useState<1 | 2 | 3 | null>(null);
  const [gambleCall, setGambleCall] = useState<number | null>(null);
  const [gamblePlayback, setGamblePlayback] = useState<DiceTrayPlaybackSpec | null>(null);
  const [gambleResult, setGambleResult] = useState<PrimitiveGambleOutcome | null>(null);
  const [gambleSettled, setGambleSettled] = useState(false);
  const gambleSweetSpot = useMemo<DiceSweetSpot>(
    () => createSweetSpot(generateRollSeed() ^ 0x51a7),
    []
  );
  const stats = useMemo<CharacterStats>(
    () => deriveLegacyStatsFromPrimitives(primitives),
    [primitives]
  );
  const setStats = useCallback((next: CharacterStats) => {
    setPrimitives(derivePrimitivesFromLegacyStats(next));
  }, []);
  const [strengthInput, setStrengthInput] = useState('');
  const [flawInput, setFlawInput] = useState('');

  // Refinement vs Pure RNG + AI Fact-Check + Curated Greed Draft + Startup Fate Tokens
  const [wishMode, setWishMode] = useState<WishRollMode>('refinement');
  const [wishText, setWishText] = useState('');
  const [selectedStarterIds, setSelectedStarterIds] = useState<string[]>([]);
  const [startupFateTokens, setStartupFateTokens] = useState<number>(
    () => world?.schema?.fateToken?.startingCount ?? DEFAULT_FATE_TOKEN.startingCount
  );
  const [aiAudit, setAiAudit] = useState<CharacterAuditResult | null>(null);
  const [auditBusy, setAuditBusy] = useState(false);
  const auditAbortRef = useRef<AbortController | null>(null);

  const traitPool = useMemo(
    () => world?.schema?.traitPool ?? getFallbackTraitPool(ruleset?.genre),
    [world?.schema?.traitPool, ruleset?.genre]
  );
  const starterItemPool = useMemo(
    () => world?.schema?.starterItemPool ?? getFallbackStarterItemPool(ruleset?.genre),
    [world?.schema?.starterItemPool, ruleset?.genre]
  );

  // Greed Score: Common (+1), Uncommon (+2), Rare (+3), No Flaw (+2), Balanced 1S+1F (+0)
  const greedScore = useMemo(() => {
    let score = 0;
    for (const id of selectedStarterIds) {
      const it = starterItemPool.find((x) => x.id === id);
      if (!it) continue;
      score += it.tier === 'rare' ? 3 : it.tier === 'uncommon' ? 2 : 1;
    }
    if (strengthInput.trim() && !flawInput.trim()) {
      score += 2; // Skipping a flaw makes your startup roll greedier!
    }
    return Math.max(0, score);
  }, [selectedStarterIds, starterItemPool, strengthInput, flawInput]);

  const toggleStarterItem = (itemId: string) => {
    if (outcome) return;
    setSelectedStarterIds((prev) => {
      const exists = prev.includes(itemId);
      const next = exists ? prev.filter((x) => x !== itemId) : prev.length < 6 ? [...prev, itemId] : prev;
      const names = next
        .map((id) => starterItemPool.find((x) => x.id === id)?.name)
        .filter((n): n is string => Boolean(n));
      setWishText(names.join(', '));
      setAiAudit(null);
      return next;
    });
  };

  // Unified Pure-Nd6 3D Dice Tray state (no auto-selected Called Number!)
  const [calledNumber, setCalledNumber] = useState<number | null>(null);
  const [aimSweetSpot, setAimSweetSpot] = useState<DiceSweetSpot>(() =>
    createSweetSpot(generateRollSeed())
  );
  const [outcome, setOutcome] = useState<WishRollOutcome | null>(null);
  const [playbackSpec, setPlaybackSpec] = useState<DiceTrayPlaybackSpec | null>(null);
  const [rollSettled, setRollSettled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!needsSessionCharacter || !world) return;
    setCalledNumber(null);
    setAimSweetSpot(createSweetSpot(generateRollSeed()));
    setCharName('');
    setPersona('');
    setSelectedCustomOccId(world.schema?.occupations?.[0]?.id ?? null);
    setPrimitives(ZERO_PRIMITIVES);
    setGambleStake(null);
    setGambleCall(null);
    setGamblePlayback(null);
    setGambleResult(null);
    setGambleSettled(false);
    setStrengthInput('');
    setFlawInput('');
    setWishText('');
    setSelectedStarterIds([]);
    setStartupFateTokens(world.schema?.fateToken?.startingCount ?? DEFAULT_FATE_TOKEN.startingCount);
    setAiAudit(null);
    setAuditBusy(false);
    setOutcome(null);
    setPlaybackSpec(null);
    setRollSettled(false);
    setError(null);
  }, [needsSessionCharacter, roomId]);

  const parsedWishes = useMemo(() => parseWishList(wishText), [wishText]);

  // Always maintain an instant zero-latency local audit; AI Fact-Check upgrades it cleanly when clicked
  const liveLocalAudit = useMemo(() => {
    if (!world) return null;
    return auditCharacterSetupLocal({
      world,
      persona,
      strengthText: strengthInput,
      flawText: flawInput,
      wishes: parsedWishes,
    });
  }, [world, persona, strengthInput, flawInput, parsedWishes]);

  const activeAudit = aiAudit ?? liveLocalAudit;

  // Difficulty Gauge scales directly with Greed Score (more greedy haul = more d6 dice = harder!)
  const wishDifficultyCount = useMemo(() => {
    const baseCount = getDiceSpec(world?.dicePreset || '2d6').count;
    if (wishMode === 'random') return Math.max(2, Math.min(4, baseCount));
    if (selectedStarterIds.length > 0) {
      if (greedScore <= 1) return 1;
      if (greedScore <= 2) return 2;
      if (greedScore <= 4) return 3;
      if (greedScore <= 6) return 4;
      if (greedScore <= 8) return 5;
      return 6;
    }
    const legalWishes = (activeAudit?.auditedWishes ?? []).filter((w) => w.legal);
    if (legalWishes.length === 0) return Math.max(1, Math.min(3, baseCount));
    const rareCount = legalWishes.filter((w) => w.tier === 'rare').length;
    const uncommonCount = legalWishes.filter((w) => w.tier === 'uncommon').length;
    let count = 2;
    if (rareCount >= 2) count = 5;
    else if (rareCount === 1) count = 4;
    else if (legalWishes.length >= 3 || uncommonCount >= 2) count = 3;
    return Math.max(1, Math.min(6, count));
  }, [world?.dicePreset, wishMode, activeAudit, selectedStarterIds.length, greedScore]);

  const activeSpec = useMemo(() => getDiceSpec(undefined, wishDifficultyCount), [wishDifficultyCount]);

  // Strictly enforce choosing a Called Number first (never auto-select!); reset only if greed changed the range
  useEffect(() => {
    if (calledNumber !== null && (calledNumber < activeSpec.min || calledNumber > activeSpec.max)) {
      setCalledNumber(null);
    }
  }, [activeSpec.min, activeSpec.max, calledNumber]);

  const greedStakes = useMemo(
    () =>
      computeGreedStakesPreview(
        wishMode === 'random' ? 0 : Math.max(selectedStarterIds.length, parsedWishes.length),
        activeSpec.count
      ),
    [wishMode, selectedStarterIds.length, parsedWishes.length, activeSpec.count]
  );

  const basePrimitiveBudget =
    world?.schema?.characterCreation?.startingPrimitivePoints ?? PRIMITIVE_CREATION_BUDGET;
  const maxPrimitiveAtStart = world?.schema?.characterCreation?.maxPrimitiveAtStart ?? 4;
  const allowPrimitiveGamble = world?.schema?.characterCreation?.allowPrimitiveGamble !== false;
  const effectivePrimitiveBudget = Math.max(
    1,
    basePrimitiveBudget + (gambleResult ? gambleResult.pointsDelta : 0)
  );

  const primitiveSum =
    primitives.vitality + primitives.speed + primitives.charisma + primitives.perception;
  const remainingPts = Math.max(0, effectivePrimitiveBudget - primitiveSum);
  const derivedMaxStamina = useMemo(
    () => deriveMaxStaminaFromVitality(primitives.vitality),
    [primitives.vitality]
  );
  const vitMods = useMemo(
    () => computeVitalityBodyModifiers(primitives.vitality),
    [primitives.vitality]
  );
  const derivedInitSpeed = 4 + primitives.speed * 2;

  const handleAdjustPrimitive = (key: PrimitiveId, delta: number) => {
    if (outcome) return;
    setPrimitives((prev) => {
      const nextVal = prev[key] + delta;
      if (nextVal < 0 || nextVal > maxPrimitiveAtStart) return prev;
      const nextSum = prev.vitality + prev.speed + prev.charisma + prev.perception + delta;
      if (delta > 0 && nextSum > effectivePrimitiveBudget) return prev;
      return { ...prev, [key]: nextVal };
    });
  };

  const handleThrowPrimitiveGamble = useCallback(
    (vector: DiceThrowVector) => {
      if (!gambleStake || gambleResult || gambleCall === null) return;
      const diceCount = (gambleStake + 1) as 2 | 3 | 4;
      const seed = generateRollSeed();
      const phys = simulateDiceToRest({
        diceCount,
        sides: 6,
        seed,
        throwVector: vector,
        sweetSpot: gambleSweetSpot,
      });
      const roll = evaluateDiceOutcome({
        dice: phys.faces,
        diceId: diceIdForCount(diceCount),
        sides: 6,
        category: `Primitive Gamble (+${gambleStake} pts)`,
        calledNumber: gambleCall,
        modifiers: phys.precisionHit ? [{ label: 'Precision Toss', value: 1 }] : [],
        precisionBonus: phys.precisionHit,
      });
      const res = resolvePrimitivePointGamble({ stake: gambleStake, roll, seed });
      setGambleResult(res);
      setGambleSettled(false);
      const nextBudget = Math.max(1, basePrimitiveBudget + res.pointsDelta);
      setPrimitives((prev) => clampCharacterPrimitives(prev, nextBudget));
      setGamblePlayback({
        id: `prim-gamble-${seed}`,
        sides: 6,
        diceCount,
        targetFaces: phys.faces,
        seed,
        sweetSpot: gambleSweetSpot,
        throwVector: vector,
        accentColor: '#f59e0b',
        highlightCrit: roll.band === 'crit',
      });
    },
    [gambleStake, gambleResult, gambleCall, gambleSweetSpot, basePrimitiveBudget]
  );

  const handleQuickFillCharacter = () => {
    if (outcome) return;
    const pool = gender === 'female' ? QUICK_NAMES_FEMALE : QUICK_NAMES_MALE;
    const pickedName = pool[Math.floor(Math.random() * pool.length)];
    const pickedLook = QUICK_APPEARANCES[Math.floor(Math.random() * QUICK_APPEARANCES.length)];
    setCharName(pickedName);
    setPersona(pickedLook);
    setBioSeed(pickedLook);
    if (hasCustomOccupations) {
      const randOcc = customOccupations[Math.floor(Math.random() * customOccupations.length)];
      setSelectedCustomOccId(randOcc.id);
    } else {
      const randOcc = OCCUPATION_PRESETS[Math.floor(Math.random() * OCCUPATION_PRESETS.length)];
      setOccupation(randOcc.id);
    }
    const randProf = activeStatProfiles[Math.floor(Math.random() * activeStatProfiles.length)];
    if (randProf) setStats({ ...randProf.stats });
    setAiAudit(null);
  };

  const handleAutoBio = async () => {
    if (bioBusy || !ruleset || !world) return;
    setBioBusy(true);
    const nextTake = bioTakes + 1;
    try {
      const selectedOcc = OCCUPATION_PRESETS.find((o) => o.id === occupation);
      const occLabel = activeCustomOcc
        ? activeCustomOcc.label
        : getGenreOccupationLabel(occupation, ruleset.genre);
      const rawSkills = activeCustomOcc
        ? activeCustomOcc.startingSkills
        : selectedOcc?.startingSkills ?? {};
      const startingSkills = Object.entries(rawSkills).map(
        ([k, v]) => `${SKILL_CATALOG[k as keyof typeof SKILL_CATALOG]?.label || k} +${v}`
      );
      const statsSummary = `${ruleset.statLabels.body} ${stats.body >= 0 ? '+' : ''}${stats.body}, ${ruleset.statLabels.mind} ${stats.mind >= 0 ? '+' : ''}${stats.mind}, ${ruleset.statLabels.craft} ${stats.craft >= 0 ? '+' : ''}${stats.craft}`;

      const res = await generateCharacterBioFromIdea({
        characterName: charName.trim() || activeAccount?.handle || 'Adventurer',
        idea: bioSeed.trim() || persona.trim(),
        context: {
          gender: gender === 'female' ? 'Female' : 'Male',
          occupation: occLabel,
          startingSkills,
          statsSummary,
          strength: strengthInput.trim() || undefined,
          flaw: flawInput.trim() || undefined,
          wishedItems: parsedWishes,
          worldTitle: world.title,
          worldSetting: world.setting,
          genre: ruleset.genre,
          magicAllowed: ruleset.magicAllowed,
          resourceLabel: ruleset.resourceLabel,
        },
        settings: llmSettings,
        variationSeed: nextTake,
      });
      setPersona(res.bio);
      setBioTakes(nextTake);
      setAiAudit(null);
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Bio generation failed',
        description: err instanceof Error ? err.message : 'Try again.',
      });
    } finally {
      setBioBusy(false);
    }
  };

  const handleAiFactCheck = async () => {
    if (!world || auditBusy || outcome) return;
    const ctrl = new AbortController();
    auditAbortRef.current = ctrl;
    setAuditBusy(true);
    setError(null);
    try {
      const res = await auditCharacterSetupWithAi({
        world,
        characterName: charName.trim() || activeAccount?.handle || 'Adventurer',
        persona,
        strengthText: strengthInput,
        flawText: flawInput,
        wishes: parsedWishes,
        settings: llmSettings,
        signal: ctrl.signal,
      });
      setAiAudit(res);
      setStrengthInput(res.strength.name);
      setFlawInput(res.flaw.name);
      pushToast({
        variant: 'success',
        title:
          res.source === 'ai'
            ? `Fact-checked via ${res.model || 'AI Referee'}`
            : 'Fact-checked locally',
        description:
          res.traitWarnings.length > 0
            ? res.traitWarnings[0]
            : 'Traits, abilities, and wished items tailored to this setting.',
        durationMs: 3600,
      });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        pushToast({
          variant: 'warning',
          title: 'AI referee unavailable — using instant local gate',
          description: err instanceof Error ? err.message : 'Proceeding with local audit.',
        });
      }
    } finally {
      setAuditBusy(false);
      if (auditAbortRef.current === ctrl) auditAbortRef.current = null;
    }
  };

  const handleThrowLoadoutDice = useCallback(
    (vector: DiceThrowVector) => {
      if (!ruleset || !activeAudit || calledNumber === null) return;
      setError(null);

      const seed = generateRollSeed();
      const phys = simulateDiceToRest({
        sides: 6,
        diceCount: activeSpec.count,
        seed,
        sweetSpot: aimSweetSpot,
        throwVector: vector,
      });

      const roll = evaluateDiceOutcome({
        dice: phys.faces,
        diceId: diceIdForCount(activeSpec.count),
        sides: 6,
        category: wishMode === 'random' ? 'Random RNG Kit' : 'Loadout Wish Roll',
        calledNumber,
        modifiers: phys.precisionHit ? [{ label: 'Precision Toss', value: 1 }] : [],
        precisionBonus: phys.precisionHit,
      });

      const safeStats = clampCharacterStats(stats);
      const auditedTraits = [activeAudit.strength, activeAudit.flaw];

      const resolved = resolveWishLoadout({
        mode: wishMode,
        wishText,
        ruleset,
        persona,
        diceId: diceIdForCount(activeSpec.count),
        calledNumber,
        throwVector: vector,
        preResolvedRoll: roll,
        preResolvedSeed: seed,
        auditedWishes: activeAudit.auditedWishes,
        suggestedAbilities: activeAudit.suggestedAbilities,
        allocatedStats: safeStats,
        allocatedPrimitives: primitives,
        auditedTraits,
      });

      if (resolved.grantedPrimitives) {
        setPrimitives(resolved.grantedPrimitives);
      } else if (wishMode === 'random' && resolved.grantedStats) {
        setStats(resolved.grantedStats);
      }
      if (roll.band === 'crit') {
        setStartupFateTokens((prev) => prev + 1);
      }

      setOutcome(resolved);
      setRollSettled(false);
      setPlaybackSpec({
        id: `session-roll-${seed}`,
        sides: 6,
        diceCount: activeSpec.count,
        targetFaces: phys.faces,
        seed,
        sweetSpot: aimSweetSpot,
        throwVector: vector,
        accentColor: activeAccount?.color || '#f59e0b',
        highlightCrit: roll.band === 'crit',
      });
    },
    [
      ruleset,
      activeAudit,
      calledNumber,
      activeSpec,
      aimSweetSpot,
      wishMode,
      stats,
      wishText,
      persona,
      activeAccount?.color,
    ]
  );

  const handleSettled = useCallback(() => {
    setRollSettled(true);
    if (outcome) {
      const b = outcome.roll.band;
      playSoundEffect(
        b === 'crit' ? 'dice_crit' : b === 'miss' ? 'dice_miss' : 'dice_hit',
        soundEnabled
      );
    }
  }, [outcome, soundEnabled]);

  if (!needsSessionCharacter || !ruleset || !world || !existingProfile || !activeAudit) return null;

  const diceNotation = formatDiceCountLabel(activeSpec.count);

  const handleEnterSession = () => {
    const cleanName = charName.trim();
    if (!cleanName) {
      setError('Give your session character a name before entering.');
      return;
    }
    if (!outcome) return;

    const finalStats = clampCharacterStats(outcome.grantedStats ?? stats);
    const finalTraits = outcome.grantedTraits ?? [activeAudit.strength, activeAudit.flaw];
    const occPreset = OCCUPATION_PRESETS.find((o) => o.id === occupation) ?? OCCUPATION_PRESETS[0];
    const occGear = occPreset.starterGear();
    const customOccGear = (activeCustomOcc?.starterGearNames ?? []).map((itemName, idx) => ({
      id: `occ-item-${idx}-${Date.now().toString(36)}`,
      name: itemName,
      kind: 'tool' as const,
      effect: 'utility' as const,
      weightKg: 0.5,
      condition: 100,
      tags: ['starter'],
    }));
    // Merge occupation base clothing & survival supplies with any custom occupation & rolled wishlist items
    const baseGear = [...customOccGear, ...occGear];
    const existingNames = new Set(baseGear.map((g) => g.name.toLowerCase()));
    const mergedGear = [
      ...baseGear,
      ...outcome.grantedGear.filter((g) => !existingNames.has(g.name.toLowerCase())),
    ];
    const occDisplayLabel = activeCustomOcc ? activeCustomOcc.label : occPreset.label;
    const occFallbackTagline = activeCustomOcc?.tagline || occPreset.tagline;

    const combinedAfflictions = [
      ...(gambleResult?.entryAffliction ? [gambleResult.entryAffliction] : []),
      ...(outcome.entryAffliction ? [outcome.entryAffliction] : []),
    ];

    completeSessionCharacter({
      name: cleanName,
      gender,
      occupation,
      persona: persona.trim() || occFallbackTagline,
      stats: finalStats,
      primitives: outcome.grantedPrimitives ?? primitives,
      ...(combinedAfflictions.length > 0 ? { entryAfflictions: combinedAfflictions } : {}),
      traits: finalTraits,
      gear: mergedGear,
      abilities: outcome.grantedAbilities,
      fateTokens: startupFateTokens,
      wishSummary: `${occDisplayLabel} (${gender === 'female' ? 'F' : 'M'}) · ${outcome.summary}`,
    });
  };

  const wishPlaceholder = ruleset.magicAllowed
    ? 'e.g., healing draught, iron blade, ember focus (comma-separated, up to 4)'
    : 'e.g., food rations, field bandages, repair kit, rifle (comma-separated, up to 4)';

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-black/80 p-3 backdrop-blur-xs sm:p-5">
      <div className="cb-animate-modal flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-amber-500/35 bg-zinc-950 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900/60 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <ClankersRealmLogo size={32} />
            <div>
              <h2 className="text-sm font-bold text-zinc-100">
                Session Character — &ldquo;{world.title}&rdquo;
              </h2>
              <p className="text-[11px] text-zinc-400">
                @{activeAccount?.handle || existingProfile.handle} ·{' '}
                <span className="font-semibold text-amber-300 uppercase">{ruleset.genre}</span> ·
                Resource: <span className="font-semibold text-sky-300">{ruleset.resourceLabel}</span>{' '}
                · {ruleset.magicAllowed ? 'Magic Enabled' : 'No Magic'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void leaveRoom()}
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-400 hover:text-zinc-200"
          >
            Back
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {/* 1. Identity & Mode Switch */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="font-medium text-zinc-300">Session Character Name *</label>
                {!outcome && (
                  <button
                    type="button"
                    onClick={handleQuickFillCharacter}
                    className="inline-flex items-center gap-1 rounded border border-violet-500/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/25"
                    title="Auto-fill name, appearance, occupation, and stat profile in one click"
                  >
                    <Sparkles className="h-2.5 w-2.5" />
                    Quick Fill
                  </button>
                )}
              </div>
              <input
                type="text"
                value={charName}
                onChange={(e) => setCharName(e.target.value)}
                placeholder="Fresh name for this campaign..."
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-zinc-300">Creation Style</label>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-1 text-[11px]">
                <button
                  type="button"
                  disabled={Boolean(outcome)}
                  onClick={() => setWishMode('refinement')}
                  className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 font-semibold transition disabled:opacity-50 ${
                    wishMode === 'refinement'
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Target className="h-3 w-3" />
                  Refinement
                </button>
                <button
                  type="button"
                  disabled={Boolean(outcome)}
                  onClick={() => setWishMode('random')}
                  className={`inline-flex items-center justify-center gap-1 rounded-md py-1.5 font-semibold transition disabled:opacity-50 ${
                    wishMode === 'random'
                      ? 'bg-violet-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Shuffle className="h-3 w-3" />
                  Pure RNG
                </button>
              </div>
            </div>
          </div>

          {/* 1B. Body Silhouette Gender & Grounded Occupation */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label className="mb-1 block font-medium text-zinc-300">
                Body Silhouette (Gender)
              </label>
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-1 text-[11px]">
                <button
                  type="button"
                  disabled={Boolean(outcome)}
                  onClick={() => setGender('male')}
                  className={`rounded-md py-1.5 font-semibold transition disabled:opacity-50 ${
                    gender === 'male'
                      ? 'bg-sky-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Male
                </button>
                <button
                  type="button"
                  disabled={Boolean(outcome)}
                  onClick={() => setGender('female')}
                  className={`rounded-md py-1.5 font-semibold transition disabled:opacity-50 ${
                    gender === 'female'
                      ? 'bg-rose-400 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Female
                </button>
              </div>
            </div>

            <div className="sm:col-span-8">
              <label className="mb-1 block font-medium text-zinc-300">
                {hasCustomOccupations
                  ? `${world.title} Occupations (Gated Scenario Kits)`
                  : 'Background / Occupation (Starting Skills & Clothing)'}
              </label>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {hasCustomOccupations
                  ? customOccupations.map((occ) => {
                      const selected = activeCustomOcc?.id === occ.id;
                      const skillTags = Object.entries(occ.startingSkills ?? {})
                        .map(
                          ([k, v]) =>
                            `${SKILL_CATALOG[k as keyof typeof SKILL_CATALOG]?.shortLabel || k} +${v}`
                        )
                        .join(' · ');
                      return (
                        <button
                          key={occ.id}
                          type="button"
                          disabled={Boolean(outcome)}
                          onClick={() => setSelectedCustomOccId(occ.id)}
                          title={`${occ.tagline || occ.label} (${skillTags})`}
                          className={`rounded-lg border px-2 py-1.5 text-left transition disabled:opacity-50 ${
                            selected
                              ? 'border-amber-400/75 bg-amber-500/15 text-amber-100'
                              : 'border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:border-zinc-700'
                          }`}
                        >
                          <div className="flex items-center gap-1 truncate text-[11px] font-semibold">
                            {occ.icon && <SchemaIcon icon={occ.icon} sizePx={13} />}
                            <span className="truncate">{occ.label}</span>
                          </div>
                          <div className="truncate font-mono text-[9px] text-zinc-400">
                            {skillTags || occ.tagline || 'Custom Kit'}
                          </div>
                        </button>
                      );
                    })
                  : OCCUPATION_PRESETS.map((occ) => {
                      const selected = occupation === occ.id;
                      const skillTags = Object.entries(occ.startingSkills)
                        .map(
                          ([k, v]) =>
                            `${SKILL_CATALOG[k as keyof typeof SKILL_CATALOG].shortLabel} +${v}`
                        )
                        .join(' · ');
                      return (
                        <button
                          key={occ.id}
                          type="button"
                          disabled={Boolean(outcome)}
                          onClick={() => setOccupation(occ.id)}
                          title={`${occ.tagline} (${skillTags})`}
                          className={`rounded-lg border px-2 py-1.5 text-left transition disabled:opacity-50 ${
                            selected
                              ? 'border-amber-400/75 bg-amber-500/15 text-amber-100'
                              : 'border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:border-zinc-700'
                          }`}
                        >
                          <div className="truncate text-[11px] font-semibold">
                            {getGenreOccupationLabel(occ.id, ruleset?.genre)}
                          </div>
                          <div className="truncate font-mono text-[9px] text-zinc-400">
                            {skillTags}
                          </div>
                        </button>
                      );
                    })}
              </div>
            </div>
          </div>

          {/* Character Appearance & Characteristics */}
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="font-medium text-zinc-300">
                Character Appearance &amp; Characteristics
              </label>
              <button
                type="button"
                disabled={bioBusy}
                onClick={() => void handleAutoBio()}
                className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
              >
                {bioBusy ? (
                  <Loader2 className="h-2.5 w-2.5 animate-spin" />
                ) : bioTakes > 0 ? (
                  <RefreshCw className="h-2.5 w-2.5" />
                ) : (
                  <Wand2 className="h-2.5 w-2.5" />
                )}
                {bioTakes > 0 ? 'Regenerate Look' : 'AI Auto-Fill Look & Vibe'}
              </button>
            </div>
            <AutoTextarea
              minRows={2}
              maxHeightPx={96}
              value={persona}
              onChange={(e) => {
                setPersona(e.target.value);
                setBioSeed(e.target.value);
                setAiAudit(null);
              }}
              placeholder={`Describe physical appearance, clothing vibe & traits for ${world.title} (used by the GM & portrait generator)`}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
          </div>

          {/* 2. Universal Primitives Allocation (Scenario-Packaged Free Points + Optional 3D Dice Gamble) */}
          <div className="space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-900/45 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-zinc-100">Core Primitives</span>
                <span
                  className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                    remainingPts === 0
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {remainingPts} free pt{remainingPts === 1 ? '' : 's'} (pool {effectivePrimitiveBudget})
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[11px]">
                <span
                  className="text-rose-300"
                  title="Project Zomboid 17-part anatomical body integrity (Vitality scales trauma resistance & bleed control)"
                >
                  ❤️ Body 100% ({Math.round(vitMods.damageTakenScale * 100)}% dmg)
                </span>
                <span className="text-zinc-600">·</span>
                <span className="text-amber-300" title="Darkest Dungeon Turn-Order Initiative Speed (4 + SPD×2)">
                  ⚡ Init {derivedInitSpeed}
                </span>
                <span className="text-zinc-600">·</span>
                <span className="text-sky-300" title="Max Stamina derived from Vitality (80–130)">
                  💧 Stamina {derivedMaxStamina}
                </span>
              </div>
            </div>

            {/* Optional 1-Shot 3D Dice Gamble to grow Free Primitive Points */}
            {allowPrimitiveGamble && wishMode === 'refinement' && !outcome && (
              <div className="space-y-2 rounded-lg border border-amber-500/25 bg-amber-950/15 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-200">
                    🎲 Gamble for Bonus Primitive Points (Optional · 1 Shot)
                  </span>
                  {!gambleResult && (
                    <div className="flex flex-wrap gap-1">
                      {([1, 2, 3] as const).map((stk) => (
                        <button
                          key={stk}
                          type="button"
                          onClick={() => {
                            setGambleStake((prev) => (prev === stk ? null : stk));
                            setGambleCall(null);
                          }}
                          className={`rounded border px-2 py-0.5 text-[10px] font-semibold transition ${
                            gambleStake === stk
                              ? 'border-amber-400 bg-amber-500/25 text-amber-100'
                              : 'border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-amber-500/40'
                          }`}
                        >
                          +{stk} pt ({stk + 1} Dice)
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {gambleStake && !gambleResult && (
                  <UnifiedDiceRoller
                    diceCount={(gambleStake + 1) as 2 | 3 | 4}
                    calledNumber={gambleCall}
                    onSelectCalledNumber={setGambleCall}
                    sweetSpot={gambleSweetSpot}
                    accentColor="#f59e0b"
                    soundEnabled={soundEnabled}
                    playback={gamblePlayback}
                    onThrow={handleThrowPrimitiveGamble}
                    onSettled={() => setGambleSettled(true)}
                    hideControls={Boolean(gambleResult)}
                    hintText={`Gamble +${gambleStake} pt (${gambleStake + 1} Dice): Crit +${gambleStake + 1} · Hit +${gambleStake} · Mixed +1${gambleStake >= 2 ? ' + Affliction' : ''} · Miss ${gambleStake === 3 ? '-2' : '-1'}${gambleStake >= 2 ? ' + Affliction' : ''}`}
                  />
                )}

                {gambleResult && (
                  <div
                    className={`rounded border px-2.5 py-1.5 text-[11px] font-medium ${
                      gambleResult.pointsDelta > 0
                        ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                        : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                    }`}
                  >
                    {gambleResult.summary}
                    {!gambleSettled && ' (rolling...)'}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {PRIMITIVE_ORDER.map((pid) => {
                const meta = PRIMITIVE_CATALOG[pid];
                const val = primitives[pid];
                const canDec = !outcome && wishMode === 'refinement' && val > 0;
                const canInc =
                  !outcome && wishMode === 'refinement' && val < maxPrimitiveAtStart && remainingPts > 0;
                return (
                  <div
                    key={pid}
                    title={meta.description}
                    className="flex flex-col items-center justify-between gap-1.5 rounded-lg border border-zinc-800/90 bg-zinc-950/80 p-2"
                  >
                    <div className="text-center">
                      <div className={`font-semibold ${meta.accentClass}`}>
                        {meta.emoji} {meta.label}
                      </div>
                      <div className="text-[9px] text-zinc-500">
                        {pid === 'vitality'
                          ? `${Math.round(computeVitalityBodyModifiers(val).damageTakenScale * 100)}% trauma`
                          : pid === 'speed'
                            ? `Init ⚡${4 + val * 2}`
                            : pid === 'charisma'
                              ? 'Trust / Barter'
                              : 'Inspect / Scout'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!canDec}
                        onClick={() => handleAdjustPrimitive(pid, -1)}
                        className="rounded border border-zinc-800 bg-zinc-900 p-1 text-zinc-300 hover:bg-zinc-800 disabled:opacity-30"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span
                        className={`min-w-[24px] text-center font-mono text-sm font-extrabold ${
                          val >= 3 ? 'text-emerald-300' : val === 0 ? 'text-zinc-400' : 'text-zinc-100'
                        }`}
                      >
                        {val}
                      </span>
                      <button
                        type="button"
                        disabled={!canInc}
                        onClick={() => handleAdjustPrimitive(pid, 1)}
                        className="rounded border border-zinc-800 bg-zinc-900 p-1 text-zinc-300 hover:bg-zinc-800 disabled:opacity-30"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {world.schema?.skills && world.schema.skills.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 border-t border-zinc-800/70 pt-2 text-[10px]">
                <span className="text-zinc-500">Scenario Skills:</span>
                {world.schema.skills.slice(0, 6).map((sk) => (
                  <span
                    key={sk.id}
                    title={`${sk.description} (Synergy: ${PRIMITIVE_CATALOG[sk.linkedPrimitive].label})`}
                    className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-zinc-300"
                  >
                    {sk.icon?.kind === 'emoji' ? `${sk.icon.value} ` : ''}
                    {sk.label}
                  </span>
                ))}
              </div>
            )}
            {wishMode === 'random' && !outcome && (
              <p className="text-[10px] text-violet-300/90">
                Pure RNG will randomize a balanced legal stat array and traits when you throw the
                dice below.
              </p>
            )}
          </div>

          {/* 3. Gated Traits (1 Strength + 1 Flaw) + Wishes + AI Fact-Check Gatekeeper */}
          {wishMode === 'refinement' && !outcome && (
            <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/45 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-100">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                    Curated Traits &amp; Greed Draft
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                      greedScore <= 2
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : greedScore <= 4
                          ? 'bg-amber-500/20 text-amber-300'
                          : greedScore <= 6
                            ? 'bg-orange-500/20 text-orange-300'
                            : 'bg-rose-500/20 text-rose-300'
                    }`}
                    title="Higher Greed Score adds more d6 dice to your startup roll (harder odds, bigger haul!)"
                  >
                    Greed {greedScore} → {diceNotation}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const rs = traitPool.strengths[Math.floor(Math.random() * traitPool.strengths.length)];
                      const rf = traitPool.flaws[Math.floor(Math.random() * traitPool.flaws.length)];
                      if (rs) setStrengthInput(rs.name);
                      if (rf) setFlawInput(rf.name);
                      const shuffled = [...starterItemPool].sort(() => Math.random() - 0.5).slice(0, 3);
                      setSelectedStarterIds(shuffled.map((x) => x.id));
                      setWishText(shuffled.map((x) => x.name).join(', '));
                      setAiAudit(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-violet-500/40 bg-violet-500/15 px-2 py-1 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/25"
                    title="Randomly draft 1 Strength, 1 Flaw, and 3 starter items from this scenario"
                  >
                    <Dices className="h-3 w-3" />
                    Randomize
                  </button>
                  {auditBusy ? (
                    <button
                      type="button"
                      onClick={() => auditAbortRef.current?.abort()}
                      className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200"
                    >
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Auditing...
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleAiFactCheck()}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
                      title="Let the AI Referee fact-check your traits, tailor bespoke skills, and grade your wished gear for this world"
                    >
                      <Sparkles className="h-3 w-3" />
                      {aiAudit ? 'Re-Audit AI' : 'Fact-Check AI'}
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block text-[11px] text-emerald-300">
                    Strength Trait (+1 on matching rolls)
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {traitPool.strengths.map((t) => {
                      const active = strengthInput.trim().toLowerCase() === t.name.toLowerCase();
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setStrengthInput(active ? '' : t.name);
                            setAiAudit(null);
                          }}
                          title={t.description}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition ${
                            active
                              ? 'border-emerald-400 bg-emerald-500/20 text-emerald-100'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-emerald-500/40 hover:text-emerald-200'
                          }`}
                        >
                          {t.icon && <SchemaIcon icon={t.icon} sizePx={11} />}
                          {t.name}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    value={strengthInput}
                    onChange={(e) => {
                      setStrengthInput(e.target.value);
                      setAiAudit(null);
                    }}
                    placeholder="Or type custom strength..."
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-[11px] text-rose-300">
                    Flaw / Drawback (−1 · skipping adds +2 Greed)
                  </label>
                  <div className="flex flex-wrap gap-1">
                    {traitPool.flaws.map((t) => {
                      const active = flawInput.trim().toLowerCase() === t.name.toLowerCase();
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setFlawInput(active ? '' : t.name);
                            setAiAudit(null);
                          }}
                          title={t.description}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition ${
                            active
                              ? 'border-rose-400 bg-rose-500/20 text-rose-100'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-rose-500/40 hover:text-rose-200'
                          }`}
                        >
                          {t.icon && <SchemaIcon icon={t.icon} sizePx={11} />}
                          {t.name}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    value={flawInput}
                    onChange={(e) => {
                      setFlawInput(e.target.value);
                      setAiAudit(null);
                    }}
                    placeholder="Or type custom flaw..."
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-100 focus:border-rose-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] text-zinc-300">
                  Scenario Starter Items — Click to Draft (Common +1G · Uncommon +2G · Rare +3G)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {starterItemPool.map((it) => {
                    const picked = selectedStarterIds.includes(it.id);
                    const cost = it.tier === 'rare' ? 3 : it.tier === 'uncommon' ? 2 : 1;
                    return (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => toggleStarterItem(it.id)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                          picked
                            ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-amber-500/45'
                        }`}
                      >
                        {it.icon && <SchemaIcon icon={it.icon} sizePx={12} />}
                        <span>{it.name}</span>
                        <span
                          className={`rounded px-1 font-mono text-[9px] ${
                            it.tier === 'rare'
                              ? 'bg-violet-500/25 text-violet-200'
                              : it.tier === 'uncommon'
                                ? 'bg-sky-500/20 text-sky-200'
                                : 'bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          +{cost}G
                        </span>
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={wishText}
                  onChange={(e) => {
                    setWishText(e.target.value);
                    setSelectedStarterIds([]);
                    setAiAudit(null);
                  }}
                  placeholder={wishPlaceholder}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              {/* Live Audit Preview Strip */}
              <div className="space-y-1.5 rounded-lg border border-zinc-800/80 bg-zinc-950/75 p-2.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-300">
                    + {activeAudit.strength.name}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-2 py-0.5 font-medium text-rose-300">
                    − {activeAudit.flaw.name}
                  </span>
                  {activeAudit.suggestedAbilities.map((ab) => (
                    <span
                      key={ab.id}
                      className="rounded bg-violet-500/15 px-2 py-0.5 font-mono text-[10px] text-violet-200"
                    >
                      {ab.name} ({ab.cost} {ruleset.resourceLabel})
                    </span>
                  ))}
                  {activeAudit.source === 'ai' && (
                    <span className="ml-auto inline-flex items-center gap-1 font-mono text-[9px] text-emerald-400">
                      <CheckCircle2 className="h-3 w-3" />
                      AI Verified
                    </span>
                  )}
                </div>

                {activeAudit.auditedWishes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {activeAudit.auditedWishes.map((w, i) => (
                      <span
                        key={i}
                        title={w.note || `${w.tier} · ${w.kind}`}
                        className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                          !w.legal
                            ? 'border-rose-500/40 bg-rose-950/40 text-rose-300 line-through'
                            : w.tier === 'rare'
                              ? 'border-amber-500/40 bg-amber-950/35 text-amber-200'
                              : 'border-emerald-500/35 bg-emerald-950/30 text-emerald-200'
                        }`}
                      >
                        {w.raw} · {w.legal ? w.tier.toUpperCase() : 'REJECTED'}
                      </span>
                    ))}
                  </div>
                )}

                {activeAudit.traitWarnings.length > 0 && (
                  <div className="flex items-start gap-1.5 pt-1 text-[10px] text-amber-300">
                    <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                    <span>{activeAudit.traitWarnings.join(' · ')}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 4. Unified 3D Interactive Physics Dice Roller + Live Greed Stakes */}
          <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/45 p-3.5">
            {!outcome && (
              <div className="rounded-lg border border-zinc-800/90 bg-zinc-950/80 px-3 py-2 text-[10px]">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold uppercase tracking-wider text-amber-300">
                    Greed Stakes · {formatDiceCountLabel(activeSpec.count)} ({activeSpec.difficultyLabel})
                  </span>
                  <span className="font-mono text-zinc-400">Greed {greedScore} pts</span>
                </div>
                <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
                  <div className="rounded bg-emerald-950/40 px-2 py-1 text-emerald-200">
                    <span className="font-bold">Crit:</span> {greedStakes.critLabel}
                  </div>
                  <div className="rounded bg-sky-950/40 px-2 py-1 text-sky-200">
                    <span className="font-bold">Hit:</span> {greedStakes.hitLabel}
                  </div>
                  <div className="rounded bg-amber-950/40 px-2 py-1 text-amber-200">
                    <span className="font-bold">Mixed:</span> {greedStakes.mixedLabel}
                  </div>
                  <div className="rounded bg-rose-950/40 px-2 py-1 text-rose-200">
                    <span className="font-bold">Miss:</span> {greedStakes.missLabel}
                  </div>
                </div>
              </div>
            )}

            <UnifiedDiceRoller
              diceCount={activeSpec.count}
              calledNumber={calledNumber}
              onSelectCalledNumber={setCalledNumber}
              sweetSpot={aimSweetSpot}
              accentColor={activeAccount?.color || '#f59e0b'}
              soundEnabled={soundEnabled}
              playback={playbackSpec}
              onThrow={handleThrowLoadoutDice}
              onSettled={handleSettled}
              hideControls={Boolean(outcome)}
              hintText="One fair roll per session character — grab & flick the 3D dice, or click Roll:"
            />

            {outcome && rollSettled && (
              <div className="cb-animate-card space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-emerald-200">{outcome.summary}</span>
                  <span className="font-mono text-[11px] font-bold text-amber-300">
                    [{outcome.roll.dice.join('+')}]{' '}
                    {outcome.roll.precisionBonus ? '+1 Precision ' : ''}= {outcome.roll.total} ·{' '}
                    {outcome.roll.label}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {outcome.grantedTraits?.map((tr) => (
                    <span
                      key={tr.id}
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                        tr.kind === 'strength'
                          ? 'bg-emerald-500/20 text-emerald-200'
                          : 'bg-rose-500/20 text-rose-200'
                      }`}
                    >
                      {tr.kind === 'strength' ? '+' : '−'} {tr.name}
                    </span>
                  ))}
                  {outcome.grantedGear.map((g) => (
                    <span
                      key={g.id}
                      className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-amber-200"
                    >
                      {g.name}
                      {g.uses !== undefined ? ` (×${g.uses})` : g.bonus ? ` (+${g.bonus})` : ''}
                    </span>
                  ))}
                  {outcome.grantedAbilities.map((a) => (
                    <span
                      key={a.id}
                      className="rounded bg-violet-950/70 px-2 py-0.5 font-mono text-[10px] text-violet-200"
                    >
                      {a.name} ({a.cost} {ruleset.resourceLabel})
                    </span>
                  ))}
                </div>
                {outcome.rejectedNotes.length > 0 && (
                  <div className="text-[10px] text-amber-300/90">
                    {outcome.rejectedNotes.join(' · ')}
                  </div>
                )}
                {startupFateTokens > 0 && (outcome.roll.band === 'miss' || outcome.roll.band === 'mixed') && (
                  <div className="flex items-center justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setStartupFateTokens((t) => Math.max(0, t - 1));
                        setOutcome(null);
                        setPlaybackSpec(null);
                        setRollSettled(false);
                        setAimSweetSpot(createSweetSpot(generateRollSeed()));
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30"
                    >
                      🍀 Spend 1 {world.schema?.fateToken?.name || 'Fate Token'} ({startupFateTokens} left) — Reroll
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/35 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-900/40 px-5 py-3">
          <div className="flex items-center gap-2 text-[11px] text-zinc-400">
            <AvatarBadge
              name={charName || activeAccount?.handle || 'P'}
              color={activeAccount?.color || PLAYER_COLORS[0]}
              avatarDataUrl={activeAccount?.avatarDataUrl}
              size="xs"
            />
            <span>
              {outcome && rollSettled
                ? charName.trim()
                  ? 'Character & loadout locked — ready to enter!'
                  : 'Enter a character name above to continue'
                : 'Flick the 3D dice on the felt to lock your starting loadout'}
            </span>
          </div>
          <button
            type="button"
            disabled={!outcome || !rollSettled || !charName.trim()}
            onClick={handleEnterSession}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Enter {world.title}
          </button>
        </div>
      </div>
    </div>
  );
}
