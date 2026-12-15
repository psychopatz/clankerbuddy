import type {
  CharacterAbility,
  CharacterProfile,
  CombatActionKind,
  CombatEncounter,
  DiceRoll,
  EnemyIntent,
  GearItem,
  MechanicalDelta,
  OverworldEntity,
  RoomCorpse,
  RoomEnemy,
  WorldConfig,
  WoundArchetype,
} from '../../types/rpg';
import type { SoundEffectKind } from '../audio/audioEngine';
import { ensureBodyState, inflictWound, selectContextualBodyPart } from './body';
import { appendRoomFact } from './worldGraph';
import { adjustCharacterMeter, ensureCharacterMeters } from './worldSchema';

const INTENT_POOL: EnemyIntent[] = [
  { label: 'Lunging Strike · Heavy Hit', kind: 'heavy', dangerDice: 3 },
  { label: 'Quick Flank · Slash', kind: 'quick', dangerDice: 2 },
  { label: 'Prowling in Shadows · Feint', kind: 'prowl', dangerDice: 2 },
  { label: 'Pinning Rush · Disrupt', kind: 'debuff', dangerDice: 3 },
];

export function rollNextEnemyIntent(enemy: RoomEnemy, round: number): EnemyIntent {
  if (enemy.stance === 'staggered') {
    return { label: 'Recovering Footing · Staggered', kind: 'prowl', dangerDice: 2 };
  }
  const idx = (round + enemy.threatLevel + enemy.name.length) % INTENT_POOL.length;
  const base = INTENT_POOL[idx];
  const dangerDice: 2 | 3 | 4 =
    enemy.threatLevel >= 3 && base.kind === 'heavy' ? 4 : base.dangerDice;
  const sigMoves = enemy.signatureMoves?.filter((m) => m.trim().length > 0);
  if (sigMoves && sigMoves.length > 0) {
    const moveName = sigMoves[(round + enemy.threatLevel) % sigMoves.length];
    const tag =
      dangerDice >= 4
        ? 'Lethal'
        : base.kind === 'heavy'
          ? 'Heavy Hit'
          : base.kind === 'quick'
            ? 'Quick Strike'
            : base.kind === 'debuff'
              ? 'Disrupt'
              : 'Tactical';
    return { label: `${moveName} · ${tag}`, kind: base.kind, dangerDice };
  }
  if (enemy.threatLevel >= 3 && base.kind === 'heavy') {
    return { ...base, label: 'Overwhelming Assault · Lethal', dangerDice: 4 };
  }
  return base;
}

export function getActiveRoomEnemies(world: WorldConfig, nodeId: string): RoomEnemy[] {
  if (world.combat?.active && world.combat.isOverworld && world.combat.overworldEnemies) {
    return world.combat.overworldEnemies.filter((e) => !e.defeated && e.vitality > 0);
  }
  const node = world.campaignMap?.nodes.find((n) => n.id === nodeId);
  return (node?.enemies ?? []).filter((e) => !e.defeated && e.vitality > 0);
}

/**
 * Enters unified tactical combat directly on the Overworld against persistent roaming `OverworldEntity` hostiles
 * (including any nearby packmates within 3 tiles).
 */
export function enterOverworldCombat(
  world: WorldConfig,
  primary: OverworldEntity,
  initiator: 'player' | 'enemy_ambush' | 'mutual' = 'mutual'
): { world: WorldConfig; entered: boolean } {
  if (world.combat?.active) return { world, entered: false };
  const nearbyPack = (world.overworldEntities ?? []).filter(
    (e) =>
      !e.defeated &&
      e.hp > 0 &&
      e.kind === 'hostile' &&
      (e.id === primary.id || Math.abs(e.x - primary.x) + Math.abs(e.y - primary.y) <= 3)
  );
  const targets = nearbyPack.length > 0 ? nearbyPack : [primary];

  const owEnemies: RoomEnemy[] = targets.map((ent) => {
    const inhDef = world.schema?.inhabitants?.find(
      (ih) => ih.name.toLowerCase() === ent.name.toLowerCase()
    );
    const baseEnemy: RoomEnemy = {
      id: ent.id,
      name: ent.name,
      vitality: Math.max(1, ent.hp),
      maxVitality: Math.max(1, ent.maxHp),
      threatLevel: inhDef?.threatLevel ?? 2,
      speed: inhDef?.speed ?? (ent.behavior === 'stalker' ? 4 : 3),
      stance: 'aggressive',
      defeated: false,
      ...(inhDef?.id ? { inhabitantId: inhDef.id } : {}),
      ...(inhDef?.drops ? { drops: inhDef.drops } : {}),
      ...(inhDef?.signatureMoves ? { signatureMoves: inhDef.signatureMoves } : {}),
      ...(inhDef?.attackEffects ? { attackEffects: inhDef.attackEffects } : {}),
      ...(inhDef?.icon ? { icon: inhDef.icon } : {}),
    };
    return {
      ...baseEnemy,
      intent: rollNextEnemyIntent(baseEnemy, 1),
    };
  });

  const openerNote =
    initiator === 'player'
      ? `Surprise Ambush! Party catches ${owEnemies.map((e) => e.name).join(', ')} off-guard (+2 Round-1 Initiative).`
      : initiator === 'enemy_ambush'
        ? `OVERWORLD AMBUSH! ${owEnemies.map((e) => e.name).join(', ')} lunge out (+2 Round-1 Initiative).`
        : `Overworld Clash! Party engages ${owEnemies.map((e) => e.name).join(', ')}.`;

  const combat: CombatEncounter = {
    active: true,
    nodeId: 'overworld',
    isOverworld: true,
    overworldEnemies: owEnemies,
    round: 1,
    initiator,
    enemyIds: owEnemies.map((e) => e.id),
    guardingAccountIds: [],
    momentumByAccount: {},
    lastExchangeSummary: openerNote,
    combatLog: [openerNote],
    startedAt: Date.now(),
  };

  return {
    world: { ...world, combat },
    entered: true,
  };
}

/**
 * Enters JRPG tactical combat mode for `nodeId` if there is at least one undefeated enemy.
 */
export function enterCombat(
  world: WorldConfig,
  nodeId: string,
  initiator: 'player' | 'enemy_ambush' | 'mutual' = 'mutual'
): {
  world: WorldConfig;
  entered: boolean;
} {
  const activeEnemies = getActiveRoomEnemies(world, nodeId);
  if (activeEnemies.length === 0) {
    return { world, entered: false };
  }
  if (world.combat?.active && world.combat.nodeId === nodeId) {
    return { world, entered: false };
  }

  const seededMap = world.campaignMap
    ? {
        ...world.campaignMap,
        nodes: world.campaignMap.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                enemies: (n.enemies ?? []).map((e) =>
                  e.defeated
                    ? e
                    : {
                        ...e,
                        stance: e.stance ?? 'aggressive',
                        intent: e.intent ?? rollNextEnemyIntent(e, 1),
                      }
                ),
              }
            : n
        ),
      }
    : undefined;

  const openerNote =
    initiator === 'player'
      ? `First Strike! Party engages ${activeEnemies.map((e) => e.name).join(', ')} (+2 Round-1 Initiative).`
      : initiator === 'enemy_ambush'
        ? `AMBUSH! ${activeEnemies.map((e) => e.name).join(', ')} strike first (+2 Round-1 Initiative).`
        : `Encounter engaged against ${activeEnemies.map((e) => e.name).join(', ')}!`;

  const combat: CombatEncounter = {
    active: true,
    nodeId,
    round: 1,
    initiator,
    enemyIds: activeEnemies.map((e) => e.id),
    guardingAccountIds: [],
    momentumByAccount: {},
    lastExchangeSummary: openerNote,
    combatLog: [openerNote],
    startedAt: Date.now(),
  };

  return {
    entered: true,
    world: {
      ...world,
      ...(seededMap ? { campaignMap: seededMap } : {}),
      combat,
    },
  };
}

export function exitCombat(
  world: WorldConfig,
  reason: 'victory' | 'fled'
): WorldConfig {
  const nodeId = world.combat?.nodeId;
  let nextMap = world.campaignMap;
  if (nextMap && nodeId && reason === 'victory') {
    nextMap = appendRoomFact(nextMap, nodeId, 'Room hostiles defeated in combat');
  }
  return {
    ...world,
    ...(nextMap ? { campaignMap: nextMap } : {}),
    ...(reason === 'victory' && world.scene
      ? { scene: { ...world.scene, phase: 'breather', phaseNote: null } }
      : {}),
    combat: null,
  };
}

export function inferCombatActionKind(text: string, hasMedItem?: boolean): CombatActionKind {
  const lower = text.toLowerCase();
  if (/\b(flee|disengage|retreat|escape|fall back|run away)\b/.test(lower)) return 'flee';
  if (/\b(guard|brace|defend|shield|take cover|hold ground|parry)\b/.test(lower)) return 'guard';
  if (hasMedItem || /\b(bandage|medkit|heal|potion|stim|use item|patch up)\b/.test(lower)) return 'item';
  if (/\b(aimed|tactical|stagger|feint|trip|disarm|shove|flank|blind|distract)\b/.test(lower)) {
    return 'tactical';
  }
  return 'strike';
}

export interface CombatTurnResult {
  world: WorldConfig;
  actor: CharacterProfile;
  delta: MechanicalDelta;
  victory: boolean;
  fled: boolean;
  sfxKind: SoundEffectKind;
  inflictedWoundType?: WoundArchetype;
  flagsAdded?: string[];
}

/**
 * Deterministic JRPG tactical combat resolution for one player turn.
 */
export function resolveCombatTurn(params: {
  world: WorldConfig;
  actor: CharacterProfile;
  actionKind: CombatActionKind;
  roll?: DiceRoll;
  coopBonus?: number;
  weaponBonus?: number;
  itemName?: string;
  usedAbility?: CharacterAbility | null;
  actionText?: string;
  rng?: () => number;
}): CombatTurnResult {
  const {
    actor,
    actionKind,
    roll,
    coopBonus = 0,
    weaponBonus = 0,
    itemName,
    usedAbility,
    actionText = '',
    rng = Math.random,
  } = params;
  const combat = params.world.combat;
  const nodeId = combat?.nodeId || actor.currentNodeId || params.world.campaignMap?.activeNodeId || 'node-start';
  let nextActor: CharacterProfile = { ...actor };
  let inflictedWoundType: WoundArchetype | undefined;
  const flagsAdded: string[] = [];

  const activeEnemies = getActiveRoomEnemies(params.world, nodeId);
  const primaryEnemy = activeEnemies[0];

  if (!combat?.active || !primaryEnemy) {
    return {
      world: exitCombat(params.world, 'victory'),
      actor: nextActor,
      delta: {
        actorAccountId: actor.accountId,
        actorName: actor.name,
        summary: 'Combat ended — no hostiles remain.',
      },
      victory: true,
      fled: false,
      sfxKind: 'combat_victory',
    };
  }

  const prevMomentum = combat.momentumByAccount[actor.accountId] ?? 0;
  const nextMomentumMap = { ...combat.momentumByAccount };
  const nextGuarding = new Set(combat.guardingAccountIds);
  const band = roll?.band ?? 'hit';

  let enemyDamage = 0;
  let staggerEnemy = false;
  let fled = false;
  let sfxKind: SoundEffectKind = 'combat_hit';
  let summary = '';

  // Deduct custom scenario meter cost (Mana, Ki, Battery, Sanity, etc.) when casting a custom ability!
  if (usedAbility?.meterId && usedAbility.meterCost && usedAbility.meterCost > 0 && params.world.schema) {
    const curMeters = ensureCharacterMeters(nextActor.customMeters, params.world.schema);
    const res = adjustCharacterMeter({
      meters: curMeters,
      schema: params.world.schema,
      meterId: usedAbility.meterId,
      delta: -Math.abs(usedAbility.meterCost),
    });
    nextActor = { ...nextActor, customMeters: res.meters };
  }

  const lowerAction = actionText.toLowerCase();
  const isHeavyMove =
    usedAbility?.combatEffectKind === 'heavy' ||
    /\b(heavy|cleave|power blow|headshot|target:\s*head)\b/i.test(lowerAction);
  const isLimbSweep =
    usedAbility?.combatEffectKind === 'stagger' ||
    /\b(sweep|cripple|target:\s*limbs|shove|stagger)\b/i.test(lowerAction);
  const isAoeMove = usedAbility?.combatEffectKind === 'aoe';
  const isDrainMove = usedAbility?.combatEffectKind === 'drain';

  if (actionKind === 'guard' || usedAbility?.combatEffectKind === 'guard_buff') {
    nextGuarding.add(actor.accountId);
    nextMomentumMap[actor.accountId] = Math.min(2, prevMomentum + 1);
    sfxKind = 'combat_guard';
    summary = `${actor.name} braced in Guard (+1 counter-momentum, incoming damage halved).`;
  } else if (actionKind === 'item') {
    sfxKind = 'combat_guard';
    summary = `${actor.name} used ${itemName || 'supplies'} mid-combat.`;
  } else if (actionKind === 'flee') {
    if (band === 'crit' || band === 'hit') {
      fled = true;
      sfxKind = 'combat_flee';
      summary = `${actor.name} broke contact cleanly and disengaged from ${primaryEnemy.name}!`;
    } else if (band === 'mixed') {
      fled = true;
      sfxKind = 'combat_flee';
      summary = `${actor.name} scrambled free from ${primaryEnemy.name} under pressure!`;
    } else {
      sfxKind = 'dice_miss';
      summary = `${actor.name} failed to disengage — ${primaryEnemy.name} cut off the escape!`;
    }
  } else if (actionKind === 'tactical') {
    if (band === 'crit') {
      enemyDamage = 2 + Math.min(1, prevMomentum);
      staggerEnemy = true;
      nextMomentumMap[actor.accountId] = 1;
      summary = `CRITICAL TACTICAL! ${actor.name} dealt ${enemyDamage} damage and STAGGERED ${primaryEnemy.name}!`;
    } else if (band === 'hit') {
      enemyDamage = 1;
      staggerEnemy = true;
      nextMomentumMap[actor.accountId] = 1;
      summary = `${actor.name} outmaneuvered ${primaryEnemy.name} (-1 Vit, STAGGERED +1 momentum).`;
    } else if (band === 'mixed') {
      staggerEnemy = true;
      nextMomentumMap[actor.accountId] = 0;
      summary = `${actor.name} disrupted ${primaryEnemy.name}'s stance at a cost.`;
    } else {
      nextMomentumMap[actor.accountId] = 0;
      sfxKind = 'dice_miss';
      summary = `${actor.name}'s tactical gambit missed against ${primaryEnemy.name}.`;
    }
  } else {
    // Strike / Attack / Custom Spell or Technique
    const bonusDmg =
      (prevMomentum > 0 || coopBonus > 0 || weaponBonus > 0 ? 1 : 0) +
      (isHeavyMove ? 1 : 0);
    if (band === 'crit') {
      enemyDamage = 2 + bonusDmg;
      if (isLimbSweep) staggerEnemy = true;
      nextMomentumMap[actor.accountId] = 0;
      summary = `CRITICAL${usedAbility ? ` ${usedAbility.name.toUpperCase()}` : ' STRIKE'}! ${actor.name} hammered ${
        isAoeMove ? 'all hostiles' : primaryEnemy.name
      } for ${enemyDamage} Vitality${staggerEnemy ? ' & STAGGERED!' : '!'}`;
    } else if (band === 'hit') {
      enemyDamage = 1 + bonusDmg;
      if (isLimbSweep) staggerEnemy = true;
      nextMomentumMap[actor.accountId] = 0;
      summary = `${actor.name} ${usedAbility ? `cast ${usedAbility.name} on` : 'struck'} ${
        isAoeMove ? 'all hostiles' : primaryEnemy.name
      } cleanly (-${enemyDamage} Vitality${staggerEnemy ? ', STAGGERED' : ''}).`;
    } else if (band === 'mixed') {
      enemyDamage = 1;
      if (isLimbSweep) staggerEnemy = true;
      nextMomentumMap[actor.accountId] = 0;
      summary = `${actor.name} traded blows with ${primaryEnemy.name} (-1 Vitality, contested exchange).`;
    } else {
      nextMomentumMap[actor.accountId] = 0;
      sfxKind = 'dice_miss';
      summary = `${actor.name}'s ${usedAbility ? usedAbility.name : 'strike'} missed ${primaryEnemy.name}!`;
    }
    if (isDrainMove && enemyDamage > 0) {
      const drainedBody = ensureBodyState(nextActor.body);
      const nextHealth = Math.min(100, Math.round(drainedBody.overallHealth + 12));
      nextActor = {
        ...nextActor,
        body: { ...drainedBody, overallHealth: nextHealth },
        hp: nextHealth,
      };
      summary = `${summary} (+12 HP drained)`;
    }
  }

  // Unified Project Zomboid Anatomical Enemy Counter-Attack Pipeline:
  // ALWAYS fires when a living, un-staggered hostile catches the player on miss, mixed, or mid-combat item use!
  const isActorGuarding = nextGuarding.has(actor.accountId);
  const enemyStillStanding = primaryEnemy.vitality - enemyDamage > 0 && primaryEnemy.stance !== 'staggered';
  const enemyCanCounter =
    !fled &&
    actionKind !== 'guard' &&
    enemyStillStanding &&
    (band === 'miss' || band === 'mixed' || actionKind === 'item');

  let appliedCustomEffect = false;
  if (enemyCanCounter && primaryEnemy.attackEffects && primaryEnemy.attackEffects.length > 0) {
    const intentLower = (primaryEnemy.intent?.label || '').toLowerCase();
    for (const ef of primaryEnemy.attackEffects) {
      const moveOk =
        !ef.moveLabel ||
        ef.moveLabel === '*' ||
        intentLower.includes(ef.moveLabel.toLowerCase());
      if (!moveOk) continue;
      const prob = ef.chancePercent ?? 100;
      if (prob < 100 && rng() * 100 >= prob) continue;

      const effectNotes: string[] = [];
      if (ef.woundType) {
        const partId = selectContextualBodyPart(`${primaryEnemy.name} ${ef.woundType}`);
        const hit = inflictWound({
          body: ensureBodyState(nextActor.body),
          partId,
          baseType: ef.woundType,
          severity: isActorGuarding ? 1 : band === 'miss' ? 2 : 1,
          cause: `${primaryEnemy.name} (${primaryEnemy.intent?.label || ef.woundType})`,
          currentMinute: params.world.clock?.totalMinutes ?? 0,
        });
        nextActor = {
          ...nextActor,
          body: hit.body,
          hp: Math.round(hit.body.overallHealth),
          maxHp: 100,
        };
        inflictedWoundType = ef.woundType;
        effectNotes.push(`${hit.summary} (HP ${nextActor.hp}/100)`);
      }
      if (ef.meterDeltas && params.world.schema) {
        let curMeters = ensureCharacterMeters(nextActor.customMeters, params.world.schema);
        for (const [mId, delta] of Object.entries(ef.meterDeltas)) {
          const res = adjustCharacterMeter({
            meters: curMeters,
            schema: params.world.schema,
            meterId: mId,
            delta,
          });
          curMeters = res.meters;
          effectNotes.push(`${mId} ${delta >= 0 ? '+' : ''}${delta}`);
        }
        nextActor = { ...nextActor, customMeters: curMeters };
      }
      if (ef.setFlag) {
        flagsAdded.push(ef.setFlag);
      }
      if (effectNotes.length > 0) {
        summary = `${summary} [${primaryEnemy.name} counter: ${effectNotes.join(', ')}]`;
        appliedCustomEffect = true;
      }
      break;
    }
  }

  // Baseline Anatomical Counter-Attack when the enemy has no custom attackEffects (e.g. Roaming Stalkers!)
  if (enemyCanCounter && !appliedCustomEffect && !(isActorGuarding && band !== 'miss')) {
    const intentKind = primaryEnemy.intent?.kind ?? 'quick';
    const baseWound: WoundArchetype =
      intentKind === 'heavy' ? 'laceration' : intentKind === 'debuff' ? 'deep_wound' : 'scratch';
    const partId = selectContextualBodyPart(`${primaryEnemy.name} ${primaryEnemy.intent?.label ?? baseWound}`);
    const hit = inflictWound({
      body: ensureBodyState(nextActor.body),
      partId,
      baseType: baseWound,
      severity: isActorGuarding ? 1 : band === 'miss' ? 2 : 1,
      cause: `${primaryEnemy.name} (${primaryEnemy.intent?.label || 'Counterattack'})`,
      currentMinute: params.world.clock?.totalMinutes ?? 0,
    });
    nextActor = {
      ...nextActor,
      body: hit.body,
      hp: Math.round(hit.body.overallHealth),
      maxHp: 100,
    };
    inflictedWoundType = baseWound;
    summary = `${summary} [${primaryEnemy.name} counter: ${hit.summary} · HP ${nextActor.hp}/100]`;
  }

  if (fled) {
    if (combat.isOverworld) {
      // Push engaged Overworld hostiles 2 tiles away from player so fleeing doesn't immediately re-trigger aggro!
      const px = actor.spatialPos?.x ?? 0;
      const py = actor.spatialPos?.y ?? 0;
      const pushedEntities = (params.world.overworldEntities ?? []).map((ent) => {
        if (!combat.enemyIds.includes(ent.id)) return ent;
        const dx = ent.x >= px ? 2 : -2;
        const dy = ent.y >= py ? 2 : -2;
        return { ...ent, x: ent.x + dx, y: ent.y + dy };
      });
      return {
        world: exitCombat({ ...params.world, overworldEntities: pushedEntities }, 'fled'),
        actor: nextActor,
        delta: {
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary,
        },
        victory: false,
        fled: true,
        sfxKind,
      };
    }
    // Surviving enemies latch onto the fleeing player so they can pursue across rooms over time!
    const mapWithPursuit = params.world.campaignMap
      ? {
          ...params.world.campaignMap,
          nodes: params.world.campaignMap.nodes.map((n) => {
            if (n.id !== nodeId) return n;
            return {
              ...n,
              enemies: (n.enemies ?? []).map((e) =>
                e.defeated
                  ? e
                  : {
                      ...e,
                      chasingAccountId: actor.accountId,
                      pursuitAccumMinutes: 0,
                      pursuitSpeedMinutes: e.pursuitSpeedMinutes ?? 20,
                    }
              ),
            };
          }),
        }
      : undefined;
    return {
      world: exitCombat(
        mapWithPursuit ? { ...params.world, campaignMap: mapWithPursuit } : params.world,
        'fled'
      ),
      actor: nextActor,
      delta: {
        actorAccountId: actor.accountId,
        actorName: actor.name,
        summary,
      },
      victory: false,
      fled: true,
      sfxKind,
    };
  }

  const nextRound = combat.round + 1;
  let allDefeated = true;
  const droppedLootItems: GearItem[] = [];
  let droppedMoney = 0;

  let updatedOverworldEnemies: RoomEnemy[] | undefined = combat.overworldEnemies;
  let updatedOverworldEntities = params.world.overworldEntities;

  if (combat.isOverworld && combat.overworldEnemies) {
    updatedOverworldEnemies = combat.overworldEnemies.map((e) => {
      if (e.defeated) return e;
      if (e.id === primaryEnemy.id || (isAoeMove && enemyDamage > 0)) {
        const nextVit = Math.max(0, e.vitality - enemyDamage);
        const defeated = nextVit <= 0;
        if (!defeated) allDefeated = false;
        const nextStance = staggerEnemy ? 'staggered' : 'aggressive';
        const updatedEnemy: RoomEnemy = {
          ...e,
          vitality: nextVit,
          defeated,
          stance: nextStance,
        };
        return {
          ...updatedEnemy,
          intent: defeated ? undefined : rollNextEnemyIntent(updatedEnemy, nextRound),
        };
      }
      allDefeated = false;
      return {
        ...e,
        intent: rollNextEnemyIntent(e, nextRound),
      };
    });
    const byId = new Map(updatedOverworldEnemies.map((e) => [e.id, e]));
    updatedOverworldEntities = (params.world.overworldEntities ?? []).map((ent) => {
      const match = byId.get(ent.id);
      if (!match) return ent;
      return {
        ...ent,
        hp: match.vitality,
        defeated: match.defeated,
      };
    });
  }

  const updatedMap =
    !combat.isOverworld && params.world.campaignMap
    ? {
        ...params.world.campaignMap,
        nodes: params.world.campaignMap.nodes.map((n) => {
          if (n.id !== nodeId) return n;
          const nextEnemies = (n.enemies ?? []).map((e) => {
            if (e.defeated) return e;
            if (e.id === primaryEnemy.id || (isAoeMove && enemyDamage > 0)) {
              const nextVit = Math.max(0, e.vitality - enemyDamage);
              const defeated = nextVit <= 0;
              if (!defeated) allDefeated = false;
              const nextStance = staggerEnemy ? 'staggered' : 'aggressive';
              if (defeated) {
                const inhDef = params.world.schema?.inhabitants?.find(
                  (ih) =>
                    (e.inhabitantId && ih.id === e.inhabitantId) ||
                    ih.name.toLowerCase() === e.name.toLowerCase()
                );
                const drops = e.drops?.length ? e.drops : inhDef?.drops ?? [];
                for (let di = 0; di < drops.length; di += 1) {
                  const drop = drops[di];
                  if (rng() * 100 <= drop.chancePercent) {
                    if (drop.itemName) {
                      droppedLootItems.push({
                        id: `drop-${e.id}-${di}-${Date.now()}`,
                        name: drop.itemName,
                        kind: drop.kind ?? 'tool',
                        effect: drop.effect ?? 'utility',
                        tags: drop.tags ?? ['loot', 'salvage'],
                        weightKg: 0.4,
                      });
                    }
                    if (drop.moneyMax && drop.moneyMax > 0) {
                      const lo = Math.max(0, drop.moneyMin ?? 0);
                      const hi = Math.max(lo, drop.moneyMax);
                      droppedMoney += lo + Math.floor(rng() * (hi - lo + 1));
                    }
                  }
                }
              }
              const updatedEnemy: RoomEnemy = {
                ...e,
                vitality: nextVit,
                defeated,
                stance: nextStance,
                ...(defeated ? { chasingAccountId: null } : {}),
              };
              return {
                ...updatedEnemy,
                intent: defeated ? undefined : rollNextEnemyIntent(updatedEnemy, nextRound),
              };
            }
            allDefeated = false;
            return {
              ...e,
              intent: rollNextEnemyIntent(e, nextRound),
            };
          });

          const nextCorpses: RoomCorpse[] = [...(n.corpses ?? [])];
          if (droppedLootItems.length > 0) {
            nextCorpses.push({
              id: `corpse-enemy-${primaryEnemy.id}-${Date.now()}`,
              characterName: `${primaryEnemy.name} (Remains)`,
              diedAtMinute: params.world.clock?.totalMinutes ?? 0,
              cause: `Defeated by ${actor.name}`,
              loot: droppedLootItems,
            });
          }

          return {
            ...n,
            enemies: nextEnemies,
            ...(nextCorpses.length > (n.corpses?.length ?? 0) ? { corpses: nextCorpses } : {}),
            ...(allDefeated ? { cleared: true } : {}),
          };
        }),
      }
    : undefined;

  let nextWorld: WorldConfig = {
    ...params.world,
    ...(updatedMap ? { campaignMap: updatedMap } : {}),
    ...(combat.isOverworld ? { overworldEntities: updatedOverworldEntities } : {}),
  };

  if (droppedMoney > 0) {
    nextActor = {
      ...nextActor,
      wallet: (nextActor.wallet ?? params.world.schema?.currency?.startingBalance ?? 40) + droppedMoney,
    };
  }
  const dropParts: string[] = [
    ...droppedLootItems.map((it) => it.name),
    ...(droppedMoney > 0 ? [`+${droppedMoney} ${params.world.schema?.currency?.symbol || 'G'}`] : []),
  ];
  const dropNote = dropParts.length > 0 ? ` [Dropped: ${dropParts.join(', ')}]` : '';

  if (allDefeated) {
    nextWorld = exitCombat(nextWorld, 'victory');
    if (nextWorld.scene) {
      nextWorld = {
        ...nextWorld,
        scene: {
          ...nextWorld.scene,
          objectiveProgress: nextWorld.scene.objectiveMax,
          threatProgress: Math.max(0, nextWorld.scene.threatProgress - 2),
          phase: nextWorld.scene.phase === 'ambush' ? 'breather' : nextWorld.scene.phase,
          phaseNote: nextWorld.scene.phase === 'ambush' ? undefined : nextWorld.scene.phaseNote,
        },
      };
    }
    return {
      world: nextWorld,
      actor: nextActor,
      delta: {
        actorAccountId: actor.accountId,
        actorName: actor.name,
        summary: `${summary} VICTORY — ${primaryEnemy.name} defeated!${dropNote}`,
      },
      victory: true,
      fled: false,
      sfxKind: 'combat_victory',
    };
  }

  // Execute automatic Party Follower Combat Turns (medics heal wounded allies; fighters strike active enemies!)
  const nextCombatLog = [...(combat.combatLog ?? []).slice(-5), summary];
  const nextWorldWithOw: WorldConfig = combat.isOverworld
    ? {
        ...nextWorld,
        overworldEntities: updatedOverworldEntities,
        combat: {
          ...combat,
          overworldEnemies: updatedOverworldEnemies,
          round: nextRound,
          guardingAccountIds: Array.from(nextGuarding),
          momentumByAccount: nextMomentumMap,
          lastExchangeSummary: summary,
          combatLog: nextCombatLog,
        },
      }
    : {
        ...nextWorld,
        combat: {
          ...combat,
          round: nextRound,
          guardingAccountIds: Array.from(nextGuarding),
          momentumByAccount: nextMomentumMap,
          lastExchangeSummary: summary,
          combatLog: nextCombatLog,
        },
      };
  const followerTurn = runFollowerCombatTurns({
    world: nextWorldWithOw,
    nodeId,
    actor: nextActor,
  });
  nextWorld = followerTurn.world;
  nextActor = followerTurn.actor;
  const fullSummary =
    followerTurn.notes.length > 0
      ? `${summary} ${followerTurn.notes.join(' ')}`
      : summary;

  if (followerTurn.victory) {
    return {
      world: nextWorld,
      actor: nextActor,
      delta: {
        actorAccountId: actor.accountId,
        actorName: actor.name,
        summary: `${fullSummary} VICTORY!`,
      },
      victory: true,
      fled: false,
      sfxKind: 'combat_victory',
    };
  }

  return {
    world: nextWorld,
    actor: nextActor,
    delta: {
      actorAccountId: actor.accountId,
      actorName: actor.name,
      summary: fullSummary,
    },
    victory: false,
    fled: false,
    sfxKind,
    ...(inflictedWoundType ? { inflictedWoundType } : {}),
    ...(flagsAdded.length > 0 ? { flagsAdded } : {}),
  };
}

/**
 * Executes automatic allied follower turns inside the active combat room (Darkest Dungeon party-vs-party):
 * - Medic followers heal injured party members (+10 HP)
 * - Combat/other followers strike the weakest active enemy (-1 Vitality)
 */
export function runFollowerCombatTurns(params: {
  world: WorldConfig;
  nodeId: string;
  actor: CharacterProfile;
}): {
  world: WorldConfig;
  actor: CharacterProfile;
  notes: string[];
  victory: boolean;
} {
  const { nodeId } = params;
  let nextWorld = params.world;
  let nextActor = params.actor;
  const notes: string[] = [];

  const followers = (nextWorld.npcs ?? []).filter(
    (n) =>
      n.alive &&
      Boolean(n.followingAccountId) &&
      (n.currentNodeId || n.homeNodeId) === nodeId
  );
  if (followers.length === 0) {
    return { world: nextWorld, actor: nextActor, notes, victory: false };
  }

  let map = nextWorld.campaignMap;
  for (const ally of followers) {
    const node = map?.nodes.find((n) => n.id === nodeId);
    const activeEnemies = (node?.enemies ?? []).filter((e) => !e.defeated && e.vitality > 0);
    if (activeEnemies.length === 0) break;

    const isMedic =
      (ally.skills?.firstAid ?? 0) >= 2 ||
      (ally.capabilities ?? []).some((c) => /med|heal|surg|triage|first aid/i.test(c));

    if (isMedic && nextActor.hp > 0 && nextActor.hp < Math.round(nextActor.maxHp * 0.75)) {
      const healed = Math.min(10, nextActor.maxHp - nextActor.hp);
      nextActor = { ...nextActor, hp: nextActor.hp + healed };
      notes.push(`${ally.name} patches up ${nextActor.name} (+${healed} HP).`);
      continue;
    }

    // Strike the active enemy with lowest vitality
    const target = [...activeEnemies].sort((a, b) => a.vitality - b.vitality)[0];
    const nextVit = Math.max(0, target.vitality - 1);
    const defeatedNow = nextVit <= 0;
    if (map) {
      map = {
        ...map,
        nodes: map.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                enemies: (n.enemies ?? []).map((e) =>
                  e.id === target.id
                    ? { ...e, vitality: nextVit, ...(defeatedNow ? { defeated: true } : {}) }
                    : e
                ),
              }
            : n
        ),
      };
    }
    notes.push(
      defeatedNow
        ? `${ally.name} finishes off ${target.name}!`
        : `${ally.name} flanks ${target.name} (-1 Vitality).`
    );
  }

  nextWorld = { ...nextWorld, ...(map ? { campaignMap: map } : {}) };
  const remaining = getActiveRoomEnemies(nextWorld, nodeId);
  if (remaining.length === 0) {
    nextWorld = exitCombat(nextWorld, 'victory');
    return { world: nextWorld, actor: nextActor, notes, victory: true };
  }
  return { world: nextWorld, actor: nextActor, notes, victory: false };
}

/**
 * Escalates a neutral/hostile room NPC into an active RoomEnemy when a player initiates battle against them.
 */
export function escalateNpcToCombatant(params: {
  world: WorldConfig;
  nodeId: string;
  npcId: string;
}): { world: WorldConfig; escalated: boolean; enemyName?: string } {
  const npc = (params.world.npcs ?? []).find((n) => n.id === params.npcId && n.alive);
  if (!npc || !params.world.campaignMap) {
    return { world: params.world, escalated: false };
  }
  const enemyId = `npc-hostile-${npc.id}`;
  const combatSkill = npc.skills?.combat ?? 1;
  const threatLevel: 1 | 2 | 3 = combatSkill >= 3 ? 3 : combatSkill >= 2 ? 2 : 1;
  const newEnemy: RoomEnemy = {
    id: enemyId,
    name: npc.name,
    threatLevel,
    speed: npc.speed ?? Math.max(2, Math.min(5, 2 + (npc.skills?.stealth ?? 1))),
    vitality: Math.max(2, Math.min(5, Math.round((npc.health ?? 90) / 30))),
    maxVitality: Math.max(2, Math.min(5, Math.round((npc.health ?? 90) / 30))),
    defeated: false,
    signatureMoves: ['Desperate Strike · Heavy', 'Defensive Counter · Quick'],
  };
  const nextMap = {
    ...params.world.campaignMap,
    nodes: params.world.campaignMap.nodes.map((n) =>
      n.id === params.nodeId
        ? {
            ...n,
            enemies: [...(n.enemies ?? []).filter((e) => e.id !== enemyId), newEnemy],
          }
        : n
    ),
  };
  const nextNpcs = (params.world.npcs ?? []).map((n) =>
    n.id === npc.id
      ? { ...n, followingAccountId: null, trust: -80 }
      : n
  );
  const entered = enterCombat(
    { ...params.world, campaignMap: nextMap, npcs: nextNpcs },
    params.nodeId,
    'player'
  );
  return { world: entered.world, escalated: true, enemyName: npc.name };
}
