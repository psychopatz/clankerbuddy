import type {
  CharacterProfile,
  CombatActionKind,
  CombatEncounter,
  DiceRoll,
  EnemyIntent,
  MechanicalDelta,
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
  const node = world.campaignMap?.nodes.find((n) => n.id === nodeId);
  return (node?.enemies ?? []).filter((e) => !e.defeated && e.vitality > 0);
}

/**
 * Enters JRPG tactical combat mode for `nodeId` if there is at least one undefeated enemy.
 */
export function enterCombat(world: WorldConfig, nodeId: string): {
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

  const combat: CombatEncounter = {
    active: true,
    nodeId,
    round: 1,
    enemyIds: activeEnemies.map((e) => e.id),
    guardingAccountIds: [],
    momentumByAccount: {},
    lastExchangeSummary: `Encounter engaged against ${activeEnemies.map((e) => e.name).join(', ')}!`,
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
}): CombatTurnResult {
  const { actor, actionKind, roll, coopBonus = 0, weaponBonus = 0, itemName } = params;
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

  if (actionKind === 'guard') {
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
    // Strike / Attack
    const bonusDmg = prevMomentum > 0 || coopBonus > 0 || weaponBonus > 0 ? 1 : 0;
    if (band === 'crit') {
      enemyDamage = 2 + bonusDmg;
      nextMomentumMap[actor.accountId] = 0;
      summary = `CRITICAL STRIKE! ${actor.name} hammered ${primaryEnemy.name} for ${enemyDamage} Vitality!`;
    } else if (band === 'hit') {
      enemyDamage = 1 + bonusDmg;
      nextMomentumMap[actor.accountId] = 0;
      summary = `${actor.name} struck ${primaryEnemy.name} cleanly (-${enemyDamage} Vitality).`;
    } else if (band === 'mixed') {
      enemyDamage = 1;
      nextMomentumMap[actor.accountId] = 0;
      summary = `${actor.name} traded blows with ${primaryEnemy.name} (-1 Vitality, contested exchange).`;
    } else {
      nextMomentumMap[actor.accountId] = 0;
      sfxKind = 'dice_miss';
      summary = `${actor.name}'s strike missed ${primaryEnemy.name}!`;
    }
  }

  // Apply enemy deterministic `attackEffects` on contested/missed exchanges (e.g., Zombie Bite -> bite wound + infection!)
  const enemyCounterHit =
    !fled &&
    actionKind !== 'guard' &&
    (band === 'miss' || band === 'mixed') &&
    primaryEnemy.attackEffects &&
    primaryEnemy.attackEffects.length > 0 &&
    primaryEnemy.vitality - enemyDamage > 0;

  if (enemyCounterHit && primaryEnemy.attackEffects) {
    const intentLower = (primaryEnemy.intent?.label || '').toLowerCase();
    for (const ef of primaryEnemy.attackEffects) {
      const moveOk =
        !ef.moveLabel ||
        ef.moveLabel === '*' ||
        intentLower.includes(ef.moveLabel.toLowerCase());
      if (!moveOk) continue;
      const prob = ef.chancePercent ?? 100;
      if (prob < 100 && Math.random() * 100 >= prob) continue;

      const effectNotes: string[] = [];
      if (ef.woundType) {
        const partId = selectContextualBodyPart(`${primaryEnemy.name} ${ef.woundType}`);
        const hit = inflictWound({
          body: ensureBodyState(nextActor.body),
          partId,
          baseType: ef.woundType,
          severity: band === 'miss' ? 2 : 1,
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
        effectNotes.push(hit.summary);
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
      }
      break;
    }
  }

  if (fled) {
    return {
      world: exitCombat(params.world, 'fled'),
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

  const updatedMap = params.world.campaignMap
    ? {
        ...params.world.campaignMap,
        nodes: params.world.campaignMap.nodes.map((n) => {
          if (n.id !== nodeId) return n;
          const nextEnemies = (n.enemies ?? []).map((e) => {
            if (e.defeated) return e;
            if (e.id === primaryEnemy.id) {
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
          return {
            ...n,
            enemies: nextEnemies,
            ...(allDefeated ? { cleared: true } : {}),
          };
        }),
      }
    : undefined;

  let nextWorld: WorldConfig = {
    ...params.world,
    ...(updatedMap ? { campaignMap: updatedMap } : {}),
  };

  if (allDefeated) {
    nextWorld = exitCombat(nextWorld, 'victory');
    return {
      world: nextWorld,
      actor: nextActor,
      delta: {
        actorAccountId: actor.accountId,
        actorName: actor.name,
        summary: `${summary} VICTORY — ${primaryEnemy.name} defeated!`,
      },
      victory: true,
      fled: false,
      sfxKind: 'combat_victory',
    };
  }

  nextWorld = {
    ...nextWorld,
    combat: {
      ...combat,
      round: nextRound,
      guardingAccountIds: Array.from(nextGuarding),
      momentumByAccount: nextMomentumMap,
      lastExchangeSummary: summary,
    },
  };

  return {
    world: nextWorld,
    actor: nextActor,
    delta: {
      actorAccountId: actor.accountId,
      actorName: actor.name,
      summary,
    },
    victory: false,
    fled: false,
    sfxKind,
    ...(inflictedWoundType ? { inflictedWoundType } : {}),
    ...(flagsAdded.length > 0 ? { flagsAdded } : {}),
  };
}
