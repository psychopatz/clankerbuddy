import type {
  BodyPartId,
  CampaignMap,
  CampaignMapNode,
  CampaignNpc,
  CharacterAbility,
  CharacterProfile,
  DiceRoll,
  GearItem,
  MechanicalDelta,
  MissConsequenceKind,
  NpcStance,
  SceneBeatPhase,
  SceneEntity,
  SceneState,
  SuggestedChoice,
  WorldConfig,
  WorldGoalDef,
} from '../../types/rpg';
import { sanitizeGoalDef } from '../sim/goals';
import { slugifyMeterId } from '../sim/worldSchema';
import { BODY_PART_ORDER, ensureBodyState, treatBodyWound } from '../sim/body';
import {
  executeConsumableItemEffect,
  isAntibioticItem,
  isFoodOrDrinkItem,
  isPainkillerItem,
} from '../sim/metabolism';
import { recoverActorStamina, spendActorStamina } from '../sim/primitives';
import { inferDefaultMissConsequence } from '../decision/client';
import { getActiveMapNode, markActiveNodeCleared } from './campaignMap';
import { inspectActionCapabilities, type CapabilityInspection } from './loadout';
import { buildSuggestedChoices, detectDeliberateHarmIntent } from './mechanics';
import { getFogSafeNodeDisplay } from '../sim/worldGraph';
import { drawSceneRewardItem, resolveWorldRuleset } from './ruleset';
import { trimAtWordBoundary } from './validator';

/**
 * Context-grounded procedural condition builder — derives a vivid, setting-accurate condition
 * directly from the active scene threat & attempted action instead of a fixed 3-word loop.
 */
export function deriveContextualCondition(
  actionContent: string,
  threatLabel: string,
  category?: string | null,
  seedNum = 0
): string {
  const hay = `${actionContent} ${threatLabel} ${category || ''}`.toLowerCase();

  if (/\b(electric|cable|power|arc|shock|volt|lightning|surge|wire)\b/.test(hay)) return 'Arc-Shocked';
  if (/\b(fire|flame|burn|heat|thermal|lava|scorch|ember|steam|plasma)\b/.test(hay)) return 'Scorched';
  if (/\b(gas|smoke|fume|poison|toxic|acid|spore|oxygen|vacuum|chok)\b/.test(hay)) return 'Choking';
  if (/\b(rubble|debris|pipe|collapse|crush|trap|grapple|pin|fall|climb)\b/.test(hay)) return 'Pinned';
  if (/\b(curse|hex|whisper|ghost|eldritch|shadow|fear|nightmare|terror|mind)\b/.test(hay)) return 'Rattled';
  if (/\b(ice|frost|cold|freeze|zero-g|snow|blizzard)\b/.test(hay)) return 'Frostbitten';
  if (/\b(blade|slash|bite|claw|shoot|bullet|gun|shrapnel|cut|stab)\b/.test(hay)) return 'Bleeding';
  if (/\b(hack|drone|turret|alarm|laser|camera|lockdown|sensor)\b/.test(hay)) return 'Exposed';

  const fallbacks = ['Bruised', 'Winded', 'Off-Balance', 'Shaken'];
  return fallbacks[Math.abs(seedNum) % fallbacks.length];
}

/**
 * Context-grounded procedural event generator — builds fresh escalation & crisis beats
 * referencing the active scene's real hazard, location, and entities so long sessions stay coherent.
 */
function buildProceduralThresholdEvent(
  kind: 'escalation' | 'crisis',
  scene: SceneState,
  location: string
): string {
  const hazard =
    scene.entities.find((e) => e.kind === 'hazard')?.name ||
    trimAtWordBoundary(scene.threatLabel, 42) ||
    'the immediate danger';
  const objective =
    scene.entities.find((e) => e.kind === 'objective')?.name ||
    trimAtWordBoundary(scene.objectiveLabel, 40) ||
    'the objective';
  const loc = trimAtWordBoundary(location, 36) || 'the area';

  if (kind === 'crisis') {
    const patterns = [
      `CRISIS: ${hazard} surges out of control across ${loc} — shelter fails and every actor must react immediately!`,
      `CRISIS: ${hazard} reaches critical mass, threatening to sever access to ${objective} unless the party acts now!`,
    ];
    return patterns[scene.sceneNumber % patterns.length];
  }

  const escPatterns = [
    `Escalation: ${hazard} intensifies in ${loc}, closing off the safest route toward ${objective}.`,
    `Escalation: Pressure from ${hazard} forces everyone in ${loc} out of cover and raises the stakes.`,
    `Escalation: Complications around ${hazard} spill directly into the party's path toward ${objective}.`,
  ];
  return escPatterns[(scene.sceneNumber + scene.threatProgress) % escPatterns.length];
}

export function createInitialSceneState(
  world: Pick<WorldConfig, 'title' | 'location' | 'sceneThreat' | 'memoryNotes'>
): SceneState {
  const cleanLoc = trimAtWordBoundary(world.location || 'Current Area', 42) || 'Current Area';
  const cleanThreat =
    trimAtWordBoundary(world.sceneThreat || 'Escalating danger', 56) || 'Escalating danger';

  const memoryLine = (world.memoryNotes || '')
    .split('\n')
    .map((l) =>
      l
        .replace(/^[-*•]\s*/, '')
        .replace(/^(?:goal|objective|contract|target)\s*:\s*/i, '')
        .trim()
    )
    .find((l) => l.length >= 6);
  const objectiveLabel =
    trimAtWordBoundary(memoryLine || `Survive & resolve ${world.title || 'the scene'}`, 52) ||
    'Complete scene objective';

  const entities: SceneEntity[] = [
    {
      id: 'ent-objective',
      name: trimAtWordBoundary(objectiveLabel, 36),
      kind: 'objective',
    },
    {
      id: 'ent-hazard',
      name: trimAtWordBoundary(cleanThreat.split(';')[0], 36),
      kind: 'hazard',
    },
    {
      id: 'ent-lead',
      name: trimAtWordBoundary(cleanLoc, 34),
      kind: 'lead',
    },
  ];

  return {
    sceneNumber: 1,
    objectiveLabel,
    objectiveProgress: 0,
    objectiveMax: 2,
    threatLabel: cleanThreat,
    threatProgress: 0,
    threatMax: 6,
    entities,
    lastEvent: null,
    phase: 'standard',
    phaseNote: null,
    turnsInRoom: 0,
    pendingTransition: false,
  };
}

export interface ResolveConsequenceResult {
  updatedActor: CharacterProfile;
  updatedTargetActor: CharacterProfile | null;
  updatedScene: SceneState;
  updatedMap?: CampaignMap;
  deltas: MechanicalDelta[];
  sceneCleared: boolean;
}

/**
 * Deterministic pre-LLM consequence engine.
 * Computes HP, Energy, Conditions, Item charges, Objective/Threat Clocks, and Procedural Threshold Events
 * BEFORE the LLM narrates, so mechanics are 100% consistent and impossible to hallucinate.
 */
export function resolveTurnConsequences(params: {
  actor: CharacterProfile;
  targetActor: CharacterProfile | null;
  world: WorldConfig;
  actionContent?: string;
  roll?: DiceRoll;
  missConsequence?: MissConsequenceKind;
  inspection: CapabilityInspection;
  isPass?: boolean;
  isDialogue?: boolean;
  blockObjectiveProgress?: boolean;
  /** Item ID already consumed by intentCompiler this turn — NEVER double-consume! */
  alreadyConsumedItemId?: string;
}): ResolveConsequenceResult {
  const { world, roll, inspection, isPass, actionContent = '' } = params;
  const ruleset = resolveWorldRuleset(world);
  const scene: SceneState = world.scene
    ? { ...world.scene, entities: [...world.scene.entities], lastEvent: null }
    : createInitialSceneState(world);

  const actor: CharacterProfile = {
    ...params.actor,
    gear: params.actor.gear.map((g) => ({ ...g })),
    abilities: params.actor.abilities.map((a) => ({ ...a })),
    inventory: [...params.actor.inventory],
  };

  let targetActor: CharacterProfile | null = params.targetActor
    ? {
        ...params.targetActor,
        gear: params.targetActor.gear.map((g) => ({ ...g })),
        abilities: params.targetActor.abilities.map((a) => ({ ...a })),
        inventory: [...params.targetActor.inventory],
      }
    : null;

  const deltas: MechanicalDelta[] = [];

  const activePhase: SceneBeatPhase = scene.phase ?? 'standard';

  if (isPass) {
    const isBreather = activePhase === 'breather';
    const staminaGainTarget = isBreather ? 25 : 15;
    const rested = recoverActorStamina(actor, staminaGainTarget);
    const restedActor: CharacterProfile = { ...rested.actor };
    let actualHp = 0;
    if (isBreather && restedActor.hp > 0 && restedActor.hp < restedActor.maxHp) {
      restedActor.hp = Math.min(restedActor.maxHp, restedActor.hp + 5);
      actualHp = restedActor.hp - actor.hp;
    }
    if (rested.gained > 0 || actualHp > 0) {
      deltas.push({
        actorAccountId: restedActor.accountId,
        actorName: restedActor.name,
        summary: `Rested${isBreather ? ' (Breather)' : ''}: ${[
          actualHp > 0 ? `+${actualHp} HP` : '',
          rested.gained > 0 ? `+${rested.gained} Stamina (${rested.stamina.current}/${rested.stamina.max})` : '',
        ]
          .filter(Boolean)
          .join(', ')}.`,
        ...(actualHp > 0 ? { hpDelta: actualHp } : {}),
        ...(rested.gained > 0 ? { energyDelta: rested.gained } : {}),
      });
    }
    return {
      updatedActor: restedActor,
      updatedTargetActor: targetActor,
      updatedScene: scene,
      deltas,
      sceneCleared: false,
    };
  }

  let hpDelta = 0;
  let energyDelta = 0;
  let conditionSet: string | undefined;
  let itemUsed: string | undefined;
  let itemGained: string | undefined;
  let abilityUsed: string | undefined;
  let objectiveDelta = 0;
  let threatDelta = 0;
  const summaryParts: string[] = [];

  // 1. Spend linked ability resource cost (unified 0–100 Stamina primitive; legacy <50 pool fallback for unit fixtures)
  const ability: CharacterAbility | null = inspection.linkedAbility;
  if (ability && ability.cost > 0) {
    if (actor.maxEnergy >= 50) {
      const staminaCost = Math.min(40, ability.cost * 10);
      const spent = spendActorStamina(actor, staminaCost);
      actor.needs = spent.actor.needs;
      actor.energy = spent.actor.energy;
      energyDelta -= spent.spent;
      abilityUsed = ability.name;
      summaryParts.push(`used ${ability.name} (-${spent.spent} Stamina)`);
    } else if (actor.energy >= ability.cost) {
      actor.energy = Math.max(0, actor.energy - ability.cost);
      energyDelta -= ability.cost;
      abilityUsed = ability.name;
      summaryParts.push(`used ${ability.name} (-${ability.cost} ${ruleset.resourceLabel})`);
    } else {
      abilityUsed = ability.name;
      summaryParts.push(`used ${ability.name}`);
    }
  } else if (ability) {
    abilityUsed = ability.name;
    summaryParts.push(`used ${ability.name}`);
  }

  // 2 & 3. Direct Heal / Consumable Item Usage (never double-consume if intentCompiler already consumed a supply this turn!)
  const rawLinkedItem: GearItem | null = inspection.linkedItem;
  const item: GearItem | null =
    rawLinkedItem &&
    (rawLinkedItem.id === params.alreadyConsumedItemId ||
      (Boolean(params.alreadyConsumedItemId) &&
        (isFoodOrDrinkItem(rawLinkedItem) ||
          isPainkillerItem(rawLinkedItem) ||
          isAntibioticItem(rawLinkedItem) ||
          Boolean(rawLinkedItem.meterDeltas))))
      ? null
      : rawLinkedItem;
  const healTriggered = item?.effect === 'heal' || ability?.effect === 'heal';
  let skipItemConsumption = false;

  // Route food/drink/painkiller/antibiotic/meter consumables through the single canonical engine!
  if (
    item &&
    !healTriggered &&
    (isFoodOrDrinkItem(item) ||
      isPainkillerItem(item) ||
      isAntibioticItem(item) ||
      Boolean(item.meterDeltas))
  ) {
    const cRes = executeConsumableItemEffect({
      actor,
      item,
      schema: world.schema,
      clockTotalMinutes: world.clock?.totalMinutes ?? 0,
    });
    actor.needs = cRes.actor.needs;
    if (cRes.actor.body) actor.body = cRes.actor.body;
    if (cRes.actor.customMeters) actor.customMeters = cRes.actor.customMeters;
    actor.gear = cRes.actor.gear;
    actor.inventory = cRes.actor.inventory;
    itemUsed = item.name;
    skipItemConsumption = true;
    summaryParts.push(cRes.summary);
  }

  if (healTriggered) {
    const recipient = targetActor ?? actor;
    const recBody = recipient.body ? ensureBodyState(recipient.body) : null;
    const woundedPartId = recBody
      ? BODY_PART_ORDER.find((pid) =>
          recBody.parts[pid].wounds.some((w) => !w.bandaged || w.bleedingRate > 0)
        ) ?? BODY_PART_ORDER.find((pid) => recBody.parts[pid].wounds.length > 0)
      : undefined;
    const needsHealing =
      Boolean(woundedPartId) || recipient.hp < recipient.maxHp || recipient.condition !== 'Healthy';

    if (!needsHealing && item?.effect === 'heal' && ability?.effect !== 'heal') {
      skipItemConsumption = true;
      summaryParts.push(
        `checked ${recipient === actor ? 'self' : recipient.name} — already at full health (${recipient.hp}/${recipient.maxHp}, no ${item.name} wasted)`
      );
    } else {
      const prevHp = recipient.hp;
      let woundNote = '';
      if (recBody && woundedPartId) {
        const treated = treatBodyWound({
          body: recBody,
          partId: woundedPartId,
          action: 'bandage',
          item,
          firstAidLevel: actor.skills?.firstAid?.level ?? 0,
        });
        if (treated.ok) {
          recipient.body = treated.body;
          woundNote = treated.summary;
        }
      }
      const healAmt = recipient.maxHp >= 50 ? Math.max(8, Math.round(recipient.maxHp * 0.15)) : 2;
      recipient.hp = Math.min(recipient.maxHp, recipient.hp + healAmt);
      const healed = recipient.hp - prevHp;
      const clearedCond = recipient.condition !== 'Healthy' ? recipient.condition : undefined;
      if (clearedCond) {
        recipient.condition = 'Healthy';
      }
      if (recipient.hp > 0) {
        recipient.bleedOutTicks = 0;
      }
      const healDetail = woundNote
        ? `${woundNote}${healed > 0 ? ` (+${healed} HP -> ${recipient.hp}/${recipient.maxHp})` : ''}`
        : `healed ${recipient === actor ? '' : `${recipient.name} `}+${healed} HP (${recipient.hp}/${recipient.maxHp})${clearedCond ? `, cleared ${clearedCond}` : ''}`;
      if (recipient === actor) {
        hpDelta += healed;
        if (clearedCond) conditionSet = 'Healthy';
        summaryParts.push(healDetail);
      } else {
        summaryParts.push(healDetail);
        deltas.push({
          actorAccountId: recipient.accountId,
          actorName: recipient.name,
          summary: woundNote
            ? `Treated by ${actor.name}: ${woundNote}${healed > 0 ? ` (+${healed} HP -> ${recipient.hp}/${recipient.maxHp})` : ''}.`
            : `Healed by ${actor.name} (+${healed} HP -> ${recipient.hp}/${recipient.maxHp}${clearedCond ? `, now Healthy` : ''}).`,
          hpDelta: healed,
          ...(clearedCond ? { conditionSet: 'Healthy' } : {}),
        });
      }
    }
  }

  if (item && !skipItemConsumption) {
    itemUsed = item.name;
    if (item.uses !== undefined) {
      const idx = actor.gear.findIndex((g) => g.id === item.id);
      if (idx !== -1) {
        const nextUses = Math.max(0, (actor.gear[idx].uses ?? 1) - 1);
        if (nextUses <= 0) {
          actor.gear.splice(idx, 1);
          summaryParts.unshift(`used last ${item.name}`);
        } else {
          actor.gear[idx] = { ...actor.gear[idx], uses: nextUses };
          summaryParts.unshift(`used ${item.name} (${nextUses} left)`);
        }
      }
    } else {
      summaryParts.unshift(`used ${item.name}`);
    }
    actor.inventory = actor.gear.map((g) => g.name);
  }

  if (item?.effect === 'calm_threat' || ability?.effect === 'calm_threat') {
    if (scene.threatProgress > 0) {
      scene.threatProgress = Math.max(0, scene.threatProgress - 1);
      threatDelta -= 1;
      summaryParts.push(`reduced Threat to ${scene.threatProgress}/${scene.threatMax}`);
    }
  }

  // 4. Resolve unowned phantom claims
  if (inspection.status === 'no_magic' || inspection.status === 'unowned_improvised') {
    if (!roll) {
      scene.threatProgress = Math.min(scene.threatMax, scene.threatProgress + 1);
      threatDelta += 1;
    }
    summaryParts.push(
      inspection.status === 'no_magic'
        ? inspection.warning || 'attempted unavailable magic (fizzled)'
        : inspection.warning
          ? `${inspection.warning} (empty-handed / does NOT have this item — react diegetically)`
          : 'improvised without the claimed gear'
    );
  }

  // 5. Resolve dice roll band consequences (phase-aware: loot_round, bonus_round, climax, ambush, breather)
  if (roll && !params.blockObjectiveProgress) {
    if (actor.assistFrom) {
      actor.assistFrom = null;
    }
    const prevThreat = scene.threatProgress;
    const isLootRound = activePhase === 'loot_round';
    const isBonusRound = activePhase === 'bonus_round';
    const isClimax = activePhase === 'climax';

    if (roll.band === 'miss') {
      // D&D Context-Aware Miss Consequence: never blindly subtract HP on failed stealth/social/scavenge/arcane checks!
      const effectiveMissKind: MissConsequenceKind =
        params.missConsequence ??
        inferDefaultMissConsequence(roll.category, actionContent, activePhase);

      if (effectiveMissKind === 'hp_damage' && !isLootRound) {
        const baseStep = actor.maxHp >= 50 ? Math.max(6, Math.round(actor.maxHp * 0.1)) : 1;
        const dmg = scene.threatProgress >= 4 || activePhase === 'ambush' ? baseStep * 2 : baseStep;
        actor.hp = Math.max(0, actor.hp - dmg);
        hpDelta -= dmg;
        scene.threatProgress = Math.min(scene.threatMax, scene.threatProgress + 2);
        threatDelta += scene.threatProgress - prevThreat;

        if (actor.hp === 0) {
          actor.condition = 'Downed';
          conditionSet = 'Downed';
          summaryParts.push(`suffered severe trauma (DOWNED!)`);
        } else if (actor.condition === 'Healthy') {
          const nextCond = deriveContextualCondition(
            actionContent,
            scene.threatLabel,
            roll.category,
            roll.total + scene.threatProgress
          );
          actor.condition = nextCond;
          conditionSet = nextCond;
          summaryParts.push(`took a blow and became ${nextCond}`);
        } else {
          summaryParts.push(`took a painful blow`);
        }
      } else if (effectiveMissKind === 'social_fallout') {
        scene.threatProgress = Math.min(scene.threatMax, scene.threatProgress + 1);
        threatDelta += scene.threatProgress - prevThreat;
        summaryParts.push(
          `social fallout — lost leverage/trust (0 HP lost, Threat -> ${scene.threatProgress}/${scene.threatMax})`
        );
      } else if (effectiveMissKind === 'resource_drain') {
        if (actor.maxEnergy >= 50) {
          const drained = spendActorStamina(actor, 12);
          actor.needs = drained.actor.needs;
          actor.energy = drained.actor.energy;
          energyDelta -= drained.spent;
          scene.threatProgress = Math.min(scene.threatMax, scene.threatProgress + 1);
          threatDelta += scene.threatProgress - prevThreat;
          summaryParts.push(
            `attempt fizzled (-${drained.spent} Stamina, 0 HP lost, Threat -> ${scene.threatProgress}/${scene.threatMax})`
          );
        } else {
          if (actor.energy > 0) {
            actor.energy = Math.max(0, actor.energy - 1);
            energyDelta -= 1;
          }
          scene.threatProgress = Math.min(scene.threatMax, scene.threatProgress + 1);
          threatDelta += scene.threatProgress - prevThreat;
          summaryParts.push(
            `attempt fizzled (-1 ${ruleset.resourceLabel}, 0 HP lost, Threat -> ${scene.threatProgress}/${scene.threatMax})`
          );
        }
      } else if (effectiveMissKind === 'condition_only') {
        const nextCond = deriveContextualCondition(
          actionContent,
          scene.threatLabel,
          roll.category,
          roll.total + scene.threatProgress
        );
        if (actor.condition === 'Healthy') {
          actor.condition = nextCond;
          conditionSet = nextCond;
        }
        scene.threatProgress = Math.min(scene.threatMax, scene.threatProgress + 1);
        threatDelta += scene.threatProgress - prevThreat;
        summaryParts.push(
          `lost footing — became ${actor.condition} (0 HP lost, Threat -> ${scene.threatProgress}/${scene.threatMax})`
        );
      } else {
        // threat_spike (stealth blown, lock jammed, scavenge noise, alarm tripped)
        const threatAdd = isLootRound ? 1 : 2;
        scene.threatProgress = Math.min(scene.threatMax, scene.threatProgress + threatAdd);
        threatDelta += scene.threatProgress - prevThreat;
        if (!isLootRound && actor.condition === 'Healthy' && /stealth|sneak|hide/i.test(`${roll.category || ''} ${actionContent}`)) {
          actor.condition = 'Exposed';
          conditionSet = 'Exposed';
          summaryParts.push(
            `cover blown — Exposed (0 HP lost, +${threatDelta} Threat -> ${scene.threatProgress}/${scene.threatMax})`
          );
        } else {
          summaryParts.push(
            isLootRound
              ? `scavenge came up empty (+${threatDelta} Threat -> ${scene.threatProgress}/${scene.threatMax})`
              : `setback raised danger (0 HP lost, +${threatDelta} Threat -> ${scene.threatProgress}/${scene.threatMax})`
          );
        }
      }
    } else if (roll.band === 'mixed') {
      const objGain = ability?.effect === 'progress' || isBonusRound ? 2 : 1;
      scene.objectiveProgress = Math.min(scene.objectiveMax, scene.objectiveProgress + objGain);
      objectiveDelta += objGain;
      const threatAdd = isLootRound ? 0 : 1;
      if (threatAdd > 0) {
        scene.threatProgress = Math.min(scene.threatMax, scene.threatProgress + threatAdd);
        threatDelta += scene.threatProgress - prevThreat;
      }
      if (isLootRound && actor.gear.length < 6) {
        const loot = drawSceneRewardItem(ruleset, scene.sceneNumber + roll.total, world.location);
        actor.gear.push(loot);
        actor.inventory = actor.gear.map((g) => g.name);
        itemGained = loot.name;
        summaryParts.push(`Loot Round find: ${loot.name} (Objective ${scene.objectiveProgress}/${scene.objectiveMax})`);
      } else if (!isLootRound && scene.threatProgress >= 4 && actor.hp > 1) {
        actor.hp -= 1;
        hpDelta -= 1;
        summaryParts.push(
          `advanced Objective (${scene.objectiveProgress}/${scene.objectiveMax}), took -1 HP (${actor.hp}/${actor.maxHp}), Threat -> ${scene.threatProgress}/${scene.threatMax}`
        );
      } else {
        summaryParts.push(
          `advanced Objective (${scene.objectiveProgress}/${scene.objectiveMax}), Threat -> ${scene.threatProgress}/${scene.threatMax}`
        );
      }
    } else if (roll.band === 'hit') {
      const objGain = ability?.effect === 'progress' || isBonusRound || isClimax ? 2 : 1;
      scene.objectiveProgress = Math.min(scene.objectiveMax, scene.objectiveProgress + objGain);
      objectiveDelta += objGain;
      // Strong Hit restores momentum/Stamina with ZERO Threat added (distinctly better than Mixed!)
      if (actor.maxEnergy >= 50) {
        const rec = recoverActorStamina(actor, 10);
        actor.needs = rec.actor.needs;
        actor.energy = rec.actor.energy;
        energyDelta += rec.gained;
      } else if (actor.energy < actor.maxEnergy) {
        actor.energy = Math.min(actor.maxEnergy, actor.energy + 1);
        energyDelta += 1;
      }
      const nonClothingCount = actor.gear.filter((g) => !(g.equipped && g.clothing)).length;
      if (isLootRound && nonClothingCount < 8) {
        const loot = drawSceneRewardItem(ruleset, scene.sceneNumber + roll.total, world.location);
        actor.gear.push(loot);
        actor.inventory = actor.gear.map((g) => g.name);
        itemGained = loot.name;
        summaryParts.push(`Loot Round hit! Claimed ${loot.name} (Objective ${scene.objectiveProgress}/${scene.objectiveMax})`);
      } else if (actor.condition !== 'Healthy' && actor.condition !== 'Downed') {
        actor.condition = 'Healthy';
        conditionSet = 'Healthy';
        summaryParts.push(
          `advanced Objective (${scene.objectiveProgress}/${scene.objectiveMax}) and shook off injury`
        );
      } else {
        summaryParts.push(
          `clean Strong Hit — Objective (${scene.objectiveProgress}/${scene.objectiveMax})${
            energyDelta > 0 ? `, +${energyDelta} ${ruleset.resourceLabel}` : ''
          }`
        );
      }
    } else if (roll.band === 'crit') {
      const objGain = isClimax ? 3 : 2;
      scene.objectiveProgress = Math.min(scene.objectiveMax, scene.objectiveProgress + objGain);
      objectiveDelta += objGain;
      if (scene.threatProgress > 0) {
        scene.threatProgress = Math.max(0, scene.threatProgress - 1);
        threatDelta -= 1;
      }
      if (actor.maxEnergy >= 50) {
        const rec = recoverActorStamina(actor, 15);
        actor.needs = rec.actor.needs;
        actor.energy = rec.actor.energy;
        energyDelta += rec.gained;
      } else if (actor.energy < actor.maxEnergy) {
        actor.energy = Math.min(actor.maxEnergy, actor.energy + 1);
        energyDelta += 1;
      }
      // Context-appropriate Crit payoff: only spawn loot on Scavenge/Loot actions (never out of thin air on Social/Combat!)
      const isScavengeCrit =
        isLootRound || /scavenge|loot|search|forage|cache|supply/i.test(`${roll.category || ''} ${actionContent}`);
      const nonClothingCount = actor.gear.filter((g) => !(g.equipped && g.clothing)).length;
      if (isScavengeCrit && nonClothingCount < 8) {
        const loot = drawSceneRewardItem(ruleset, scene.sceneNumber + roll.total, world.location);
        actor.gear.push(loot);
        actor.inventory = actor.gear.map((g) => g.name);
        itemGained = loot.name;
        summaryParts.push(
          `CRIT! Objective -> ${scene.objectiveProgress}/${scene.objectiveMax}, salvaged ${loot.name}`
        );
      } else {
        summaryParts.push(
          `CRIT! Decisive mastery — Objective -> ${scene.objectiveProgress}/${scene.objectiveMax}${
            threatDelta < 0 ? `, Threat eased (${scene.threatProgress}/${scene.threatMax})` : ''
          }`
        );
      }
    }
  } else if (
    !isPass &&
    !params.isDialogue &&
    !params.blockObjectiveProgress &&
    detectDeliberateHarmIntent({ text: actionContent, targetIsAlly: Boolean(targetActor) }).kind === 'none' &&
    inspection.status !== 'no_magic' &&
    inspection.status !== 'unowned_improvised' &&
    actionContent.trim().length >= 8
  ) {
    // Meaningful non-roll roleplay / tactical / utility turns also advance the room objective
    // so players aren't forced to spam combat rolls just to progress out of a room!
    if (scene.objectiveProgress < scene.objectiveMax) {
      scene.objectiveProgress = Math.min(scene.objectiveMax, scene.objectiveProgress + 1);
      objectiveDelta += 1;
      summaryParts.push(
        `advanced Objective (${scene.objectiveProgress}/${scene.objectiveMax})`
      );
    }
  }

  // 6. Context-Grounded Threshold Scene Events (Threat 3/6 Escalation or 6/6 Crisis Climax)
  let sceneEvent: string | undefined;
  const oldThreat = world.scene?.threatProgress ?? 0;
  if (scene.threatProgress >= scene.threatMax && oldThreat < scene.threatMax) {
    sceneEvent = buildProceduralThresholdEvent('crisis', scene, world.location);
    scene.lastEvent = sceneEvent;
    scene.threatProgress = 2;
    // Crisis creates a desperate opening/breakthrough (+1 Objective) so bad luck streaks never soft-lock a room
    if (scene.objectiveProgress < scene.objectiveMax) {
      scene.objectiveProgress = Math.min(scene.objectiveMax, scene.objectiveProgress + 1);
      objectiveDelta += 1;
    }
  } else if (scene.threatProgress >= 3 && oldThreat < 3) {
    sceneEvent = buildProceduralThresholdEvent('escalation', scene, world.location);
    scene.lastEvent = sceneEvent;
  }

  // 7. Objective Completion -> Room Clear (FTL Campaign Map unlocks next branching paths!)
  let sceneCleared = false;
  let updatedMap: CampaignMap | undefined = world.campaignMap;
  const activeNode = getActiveMapNode(world.campaignMap);

  if (scene.objectiveProgress >= scene.objectiveMax) {
    sceneCleared = true;
    const alreadyCleared = Boolean(activeNode?.cleared);

    if (world.campaignMap && activeNode) {
      updatedMap = markActiveNodeCleared(world.campaignMap);
      scene.objectiveProgress = scene.objectiveMax;
      scene.threatProgress = Math.max(0, scene.threatProgress - 2);
      scene.pendingTransition = false;

      if (!alreadyCleared) {
        if (actor.hp > 0 && actor.hp < actor.maxHp) {
          actor.hp = Math.min(actor.maxHp, actor.hp + 1);
          hpDelta += 1;
        }
        const bonusLoot =
          actor.gear.length < 6
            ? drawSceneRewardItem(ruleset, scene.sceneNumber, world.location)
            : null;
        if (bonusLoot) {
          actor.gear.push(bonusLoot);
          actor.inventory = actor.gear.map((g) => g.name);
          itemGained = itemGained ? `${itemGained}, ${bonusLoot.name}` : bonusLoot.name;
        }
        const isBoss = activeNode.kind === 'boss' || activeNode.nextNodeIds.length === 0;
        const clearMsg = isBoss
          ? `CAMPAIGN COMPLETE! "${activeNode.title}" cleared — final goal achieved${
              bonusLoot ? ` (claimed ${bonusLoot.name})` : ''
            }!`
          : `Room Cleared: "${activeNode.title}"!${
              bonusLoot ? ` Scavenged ${bonusLoot.name}.` : ''
            } Step out the exit door to continue across the Overworld.`;
        sceneEvent = sceneEvent ? `${sceneEvent} | ${clearMsg}` : clearMsg;
        scene.lastEvent = clearMsg;
      }
    } else {
      scene.sceneNumber += 1;
      scene.objectiveProgress = 0;
      scene.threatProgress = Math.max(0, scene.threatProgress - 2);
      scene.pendingTransition = true;
      if (actor.hp > 0 && actor.hp < actor.maxHp) {
        actor.hp = Math.min(actor.maxHp, actor.hp + 1);
        hpDelta += 1;
      }
      const bonusLoot =
        actor.gear.length < 6
          ? drawSceneRewardItem(ruleset, scene.sceneNumber, world.location)
          : null;
      if (bonusLoot) {
        actor.gear.push(bonusLoot);
        actor.inventory = actor.gear.map((g) => g.name);
        itemGained = itemGained ? `${itemGained}, ${bonusLoot.name}` : bonusLoot.name;
      }
      const clearMsg = `Scene ${scene.sceneNumber - 1} Objective Cleared! Party regains momentum${
        bonusLoot ? ` and scavenges ${bonusLoot.name}` : ''
      } — entering Scene ${scene.sceneNumber}.`;
      sceneEvent = sceneEvent ? `${sceneEvent} | ${clearMsg}` : clearMsg;
      scene.lastEvent = clearMsg;
    }
  }

  if (summaryParts.length > 0 || sceneEvent) {
    deltas.unshift({
      actorAccountId: actor.accountId,
      actorName: actor.name,
      summary: summaryParts.length > 0 ? summaryParts.join(' · ') : 'Scene pressure shifted.',
      ...(hpDelta !== 0 ? { hpDelta } : {}),
      ...(energyDelta !== 0 ? { energyDelta } : {}),
      ...(conditionSet ? { conditionSet } : {}),
      ...(itemUsed ? { itemUsed } : {}),
      ...(itemGained ? { itemGained } : {}),
      ...(abilityUsed ? { abilityUsed } : {}),
      ...(objectiveDelta !== 0 ? { objectiveDelta } : {}),
      ...(threatDelta !== 0 ? { threatDelta } : {}),
      ...(sceneEvent ? { sceneEvent } : {}),
      ...(inspection.status !== 'ok' ? { capabilityStatus: inspection.status } : {}),
    });
  }

  return {
    updatedActor: actor,
    updatedTargetActor: targetActor,
    updatedScene: scene,
    ...(updatedMap ? { updatedMap } : {}),
    deltas,
    sceneCleared,
  };
}

export interface ParsedNpcUpdate {
  name: string;
  stance?: NpcStance;
  alive?: boolean;
  note?: string;
}

export interface ParsedWoundDetail {
  partId: BodyPartId;
  displayName: string;
  lodgedObject?: string | null;
}

export interface ParsedCraftRequest {
  outputName: string;
  ingredientNames: string[];
}

export interface ParsedMeterChange {
  actorName: string;
  meterId: string;
  delta: number;
  reason?: string;
}

export interface ParsedNpcTrustUpdate {
  name: string;
  delta: number;
  note?: string;
}

export interface ParsedSceneEvolution {
  cleanedProse: string;
  phase?: SceneBeatPhase;
  phaseNote?: string;
  progressDelta?: number;
  roomCleared?: boolean;
  rewardItem?: string;
  location?: string;
  objectiveLabel?: string;
  threatLabel?: string;
  entities?: SceneEntity[];
  npcUpdates?: ParsedNpcUpdate[];
  npcTrustUpdates?: ParsedNpcTrustUpdate[];
  npcIntroduced?: string[];
  npcSecretsRevealed?: string[];
  woundDetails?: ParsedWoundDetail[];
  craftRequests?: ParsedCraftRequest[];
  meterChanges?: ParsedMeterChange[];
  weatherId?: string;
  timeMinutes?: number;
  goalAdds?: WorldGoalDef[];
  goalFlags?: string[];
}

export function upsertCampaignNpc(
  existing: CampaignNpc[] | undefined,
  update: ParsedNpcUpdate,
  activeNodeId?: string
): CampaignNpc[] {
  const list = [...(existing ?? [])];
  const key = update.name.trim().toLowerCase();
  const idx = list.findIndex((n) => n.name.trim().toLowerCase() === key);
  if (idx >= 0) {
    const prev = list[idx];
    list[idx] = {
      ...prev,
      stance: update.stance ?? prev.stance,
      alive: update.alive !== undefined ? update.alive : prev.alive,
      ...(activeNodeId ? { lastSeenNodeId: activeNodeId } : {}),
      ...(update.note ? { note: update.note } : {}),
    };
    return list;
  }
  const created: CampaignNpc = {
    id: `npc-${Date.now().toString(36).slice(-4)}-${list.length}`,
    name: trimAtWordBoundary(update.name, 34) || 'Unknown Contact',
    role: 'Encountered NPC',
    stance: update.stance ?? 'neutral',
    alive: update.alive !== undefined ? update.alive : true,
    ...(activeNodeId ? { lastSeenNodeId: activeNodeId } : {}),
    ...(update.note ? { note: update.note } : {}),
  };
  return [...list.slice(-7), created];
}

function normalizePhaseToken(raw: string): SceneBeatPhase | undefined {
  const v = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (v === 'standard' || v === 'normal' || v === 'tactical') return 'standard';
  if (v === 'loot_round' || v === 'loot' || v === 'scavenge' || v === 'treasure') return 'loot_round';
  if (v === 'bonus_round' || v === 'bonus' || v === 'momentum') return 'bonus_round';
  if (v === 'breather' || v === 'camp' || v === 'rest' || v === 'safe') return 'breather';
  if (v === 'ambush' || v === 'danger' || v === 'trap') return 'ambush';
  if (v === 'climax' || v === 'boss' || v === 'showdown') return 'climax';
  return undefined;
}

/**
 * Extracts and strips a `DIRECTOR:` / `SCENE_UPDATE:` block OR a headerless trailing
 * metadata block (`**PHASE:** ambush`, `**LOCATION:** ...`, `**OBJECTIVE:** ...`) emitted
 * by the GM so raw schema keys NEVER leak into visible story prose.
 */
export function extractGmSceneUpdate(rawProse: string): ParsedSceneEvolution {
  // Match both newline-delimited AND inline `DIRECTOR: PHASE: ...` blocks so schema keys NEVER leak!
  const explicitRx =
    /(?:^|\n|\s+)(?:\*{0,2}|#{1,3}\s*)(?:DIRECTOR|SCENE_UPDATE)(?:\*{0,2})\s*:\s*([\s\S]*?)(?=(?:(?:\n|\s+)(?:\*{0,2}|#{1,3}\s*)(?:CHOICES|OPTIONS)\b)|$)/i;
  // Also catch headerless blocks starting with PHASE: / LOCATION: / OBJECTIVE: / ROOM_CLEARED: / NPC_STANCE: / NPC_TRUST: / WOUND_DETAIL: / CRAFT: / TIME_MINS: / METER: / WEATHER:
  const headerlessRx =
    /(?:^|\n)((?:\s*(?:[-*•]\s*)?(?:\*{0,2})(?:PHASE|BEAT|NOTE|PROGRESS|ROOM_CLEARED|CLEARED|REWARD|LOOT|LOCATION|OBJECTIVE|THREAT|TARGETS?|NPC_STANCE|NPC_STATUS|NPC_TRUST|NPC_FEELING|NPC_INTRODUCED|NPC_SECRET_REVEALED|NPC|WOUND_DETAIL|CRAFT|TIME_MINS|METER|WEATHER|GOAL_ADD|GOAL_FLAG)(?:\*{0,2})\s*:\s*[^\n]+(?:\n|$))+)/i;

  let block = '';
  let cleanedProse = rawProse;

  const explicitMatch = explicitRx.exec(rawProse);
  if (explicitMatch) {
    block = explicitMatch[1];
    cleanedProse = (
      rawProse.slice(0, explicitMatch.index).trimEnd() +
      '\n\n' +
      rawProse.slice(explicitMatch.index + explicitMatch[0].length).trimStart()
    ).trim();
    // Also strip trailing inline mechanical echoes like "Noise meter: +5. Stress: 21/100 — ..."
    cleanedProse = cleanedProse
      .replace(/(?:\s+(?:Noise(?:\s+meter)?|Stress|Infection|Generator\s+Fuel|HP|Stamina)\s*:\s*[+-]?\d+(?:\/\d+)?(?:\s*[—-][^.]+)?\.?)+$/i, '')
      .trim();
  } else {
    const hlMatch = headerlessRx.exec(rawProse);
    if (hlMatch && hlMatch.index >= Math.min(20, rawProse.length - 1)) {
      block = hlMatch[1];
      cleanedProse = (
        rawProse.slice(0, hlMatch.index).trimEnd() +
        '\n\n' +
        rawProse.slice(hlMatch.index + hlMatch[0].length).trimStart()
      ).trim();
    } else {
      return { cleanedProse: rawProse };
    }
  }

  let phase: SceneBeatPhase | undefined;
  let phaseNote: string | undefined;
  let progressDelta: number | undefined;
  let roomCleared: boolean | undefined;
  let rewardItem: string | undefined;
  let location: string | undefined;
  let objectiveLabel: string | undefined;
  let threatLabel: string | undefined;
  let entities: SceneEntity[] | undefined;
  const npcUpdates: ParsedNpcUpdate[] = [];
  const npcTrustUpdates: ParsedNpcTrustUpdate[] = [];
  const npcIntroduced: string[] = [];
  const npcSecretsRevealed: string[] = [];
  const woundDetails: ParsedWoundDetail[] = [];
  const craftRequests: ParsedCraftRequest[] = [];
  const meterChanges: ParsedMeterChange[] = [];
  let weatherId: string | undefined;
  let timeMinutes: number | undefined;
  const goalAdds: WorldGoalDef[] = [];
  const goalFlags: string[] = [];
  const bodyPartByLower = new Map<string, BodyPartId>(
    BODY_PART_ORDER.map((id) => [id.toLowerCase(), id])
  );

  for (const rawLine of block.split('\n')) {
    const line = rawLine.trim().replace(/^[-*•]\s*/, '');
    const m =
      /^(?:\*{0,2})(PHASE|BEAT|NOTE|PROGRESS|ROOM_CLEARED|CLEARED|REWARD|LOOT|LOCATION|OBJECTIVE|THREAT|TARGETS?|NPC_STANCE|NPC_STATUS|NPC_TRUST|NPC_FEELING|NPC_INTRODUCED|NPC_SECRET_REVEALED|NPC|WOUND_DETAIL|CRAFT|TIME_MINS|METER|WEATHER|GOAL_ADD|GOAL_FLAG)(?:\*{0,2})\s*:\s*(.+)$/i.exec(
        line
      );
    if (!m) continue;
    const key = m[1].toUpperCase();
    const val = m[2].trim().replace(/^\*{1,2}|\*{1,2}$/g, '').trim();
    if (
      !val ||
      val.length < 1 ||
      /^<[^>]+>$/.test(val) ||
      /^(?:none|n\/a|null|unchanged|same|-)$/i.test(val)
    ) {
      continue;
    }

    if (key === 'PHASE' || key === 'BEAT') {
      const norm = normalizePhaseToken(val);
      if (norm) phase = norm;
    } else if (key === 'NOTE') {
      phaseNote = trimAtWordBoundary(val, 110);
    } else if (key === 'PROGRESS') {
      const parsedNum = Number(val.replace(/[^0-9+-]/g, ''));
      if (Number.isFinite(parsedNum) && parsedNum > 0) {
        progressDelta = Math.min(1, Math.round(parsedNum));
      }
    } else if (key === 'ROOM_CLEARED' || key === 'CLEARED') {
      if (/^(?:yes|true|1|cleared)$/i.test(val)) {
        roomCleared = true;
      }
    } else if (key === 'REWARD' || key === 'LOOT') {
      rewardItem = trimAtWordBoundary(val, 36);
    } else if (key === 'LOCATION') {
      location = trimAtWordBoundary(val, 80);
    } else if (key === 'OBJECTIVE') {
      objectiveLabel = trimAtWordBoundary(val, 64);
    } else if (key === 'THREAT') {
      threatLabel = trimAtWordBoundary(val, 84);
    } else if (key === 'WEATHER') {
      const cleanId = val.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      if (cleanId.length >= 2) weatherId = cleanId.slice(0, 32);
    } else if (key === 'METER') {
      // METER: ActorName | meter_id | +/-N | optional reason (Engine-Law clamped to [-35..+35])
      const parts = val.split('|').map((p) => p.trim());
      const actorName = trimAtWordBoundary(parts[0] || '', 34);
      const meterId = (parts[1] || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      const rawDelta = Number((parts[2] || '').replace(/[^0-9+-.]/g, ''));
      if (actorName.length >= 2 && meterId.length >= 2 && Number.isFinite(rawDelta) && rawDelta !== 0) {
        const clamped = Math.max(-35, Math.min(35, Math.round(rawDelta)));
        const reason = parts[3] ? trimAtWordBoundary(parts[3], 64) : undefined;
        meterChanges.push({
          actorName,
          meterId,
          delta: clamped,
          ...(reason ? { reason } : {}),
        });
      }
    } else if (key === 'TIME_MINS') {
      const parsedMins = Number(val.replace(/[^0-9.]/g, ''));
      if (Number.isFinite(parsedMins) && parsedMins >= 2) {
        timeMinutes = Math.max(2, Math.min(120, Math.round(parsedMins)));
      }
    } else if (key === 'WOUND_DETAIL') {
      const parts = val.split('|').map((p) => p.trim());
      const rawPart = (parts[0] || '').toLowerCase().replace(/\s+/g, '_');
      const matchedPart = bodyPartByLower.get(rawPart);
      const displayName = trimAtWordBoundary(parts[1] || '', 48);
      if (matchedPart && displayName.length >= 3) {
        const rawLodged = parts[2] ? trimAtWordBoundary(parts[2], 36) : '';
        const lodgedObject =
          rawLodged && !/^(?:none|no|n\/a|null|-)$/i.test(rawLodged) ? rawLodged : null;
        woundDetails.push({
          partId: matchedPart,
          displayName,
          ...(lodgedObject !== null ? { lodgedObject } : {}),
        });
      }
    } else if (key === 'CRAFT') {
      const parts = val.split('|').map((p) => p.trim());
      const outputName = trimAtWordBoundary(parts[0] || '', 38);
      const ingredientNames = (parts[1] || '')
        .split(/[+,]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
        .slice(0, 3);
      if (outputName.length >= 3 && ingredientNames.length > 0) {
        craftRequests.push({ outputName, ingredientNames });
      }
    } else if (key === 'NPC_INTRODUCED') {
      const introduced = trimAtWordBoundary(val.split('|')[0] || '', 40);
      if (introduced.length >= 2 && !npcIntroduced.includes(introduced)) {
        npcIntroduced.push(introduced);
      }
    } else if (key === 'NPC_SECRET_REVEALED') {
      const revealed = trimAtWordBoundary(val.split('|')[0] || '', 40);
      if (revealed.length >= 2 && !npcSecretsRevealed.includes(revealed)) {
        npcSecretsRevealed.push(revealed);
      }
    } else if (key === 'NPC_FEELING') {
      // NPC_FEELING: NpcName | PlayerName | mood | delta | reason (or 4-part without PlayerName)
      const parts = val.split('|').map((p) => p.trim());
      const npcName = trimAtWordBoundary(parts[0] || '', 34);
      const rawDelta = Number((parts.length >= 4 ? parts[3] : parts[2] || '').replace(/[^0-9+-.]/g, ''));
      const reason = trimAtWordBoundary((parts.length >= 5 ? parts[4] : parts[3]) || '', 70);
      if (npcName.length >= 2 && Number.isFinite(rawDelta) && rawDelta !== 0) {
        npcTrustUpdates.push({
          name: npcName,
          delta: Math.max(-15, Math.min(15, Math.round(rawDelta))),
          ...(reason ? { note: reason } : {}),
        });
      }
    } else if (key === 'NPC_TRUST') {
      const parts = val.split('|').map((p) => p.trim());
      const npcName = trimAtWordBoundary(parts[0] || '', 34);
      const rawDelta = Number((parts[1] || '').replace(/[^0-9+-.]/g, ''));
      if (npcName.length >= 2 && Number.isFinite(rawDelta) && rawDelta !== 0) {
        const clamped = Math.max(-30, Math.min(30, Math.round(rawDelta)));
        const note = parts[2] ? trimAtWordBoundary(parts[2], 70) : undefined;
        npcTrustUpdates.push({
          name: npcName,
          delta: clamped,
          ...(note ? { note } : {}),
        });
      }
    } else if (key === 'NPC_STANCE' || key === 'NPC_STATUS' || key === 'NPC') {
      const parts = val.split('|').map((p) => p.trim());
      const npcName = trimAtWordBoundary(parts[0] || '', 34);
      if (npcName.length >= 2) {
        const rawStance = (parts[1] || '').toLowerCase();
        const isDead = /dead|deceased|killed|slain/.test(rawStance);
        const stance: NpcStance | undefined =
          rawStance.includes('intimate') || rawStance.includes('romance') || rawStance.includes('lover')
            ? 'intimate'
            : rawStance.includes('hostile')
              ? 'hostile'
              : rawStance.includes('wary') || rawStance.includes('suspicious')
                ? 'wary'
                : rawStance.includes('allied') || rawStance.includes('friendly')
                  ? 'allied'
                  : rawStance.includes('neutral')
                    ? 'neutral'
                    : undefined;
        const note = parts[2] ? trimAtWordBoundary(parts[2], 70) : undefined;
        npcUpdates.push({
          name: npcName,
          ...(stance ? { stance } : {}),
          ...(isDead ? { alive: false } : {}),
          ...(note ? { note } : {}),
        });
      }
    } else if (key === 'GOAL_FLAG') {
      const flag = slugifyMeterId(val);
      if (flag && !goalFlags.includes(flag)) {
        goalFlags.push(flag);
      }
    } else if (key === 'GOAL_ADD') {
      // Syntax: GOAL_ADD: Title | type=defeat_target/collect_items/reach_location/survive_days/npc_relation/has_flag | target=... | count=N
      const parts = val.split('|').map((p) => p.trim()).filter(Boolean);
      const title = trimAtWordBoundary(parts[0] || '', 54);
      if (title.length >= 3 && goalAdds.length < 2) {
        const kv: Record<string, string> = {};
        for (const seg of parts.slice(1)) {
          const eq = seg.indexOf('=');
          if (eq > 0) {
            kv[seg.slice(0, eq).trim().toLowerCase()] = seg.slice(eq + 1).trim();
          }
        }
        const condType = kv.type || kv.kind || 'has_flag';
        const target = kv.target || kv.location || kv.npc || kv.item || slugifyMeterId(title);
        const count = Number(kv.count ?? kv.days ?? 1) || 1;
        const built = sanitizeGoalDef({
          id: `gm-goal-${slugifyMeterId(title)}-${Date.now().toString(36).slice(-3)}`,
          title,
          description: kv.desc || title,
          kind: kv.scope === 'personal' ? 'personal' : 'side',
          scope: kv.scope === 'personal' ? 'personal' : 'party',
          status: 'active',
          source: 'gm',
          ...(kv.deadline ? { deadlineDay: Number(kv.deadline) } : {}),
          conditions: [
            {
              kind: condType,
              target,
              location: target,
              npcName: kv.npc || target,
              itemNameOrTag: kv.item || target,
              targetName: target,
              flag: kv.flag || slugifyMeterId(target),
              days: count,
              count,
              ...(kv.stance ? { stance: kv.stance } : {}),
            },
          ],
        });
        if (built) goalAdds.push(built);
      }
    } else if (key.startsWith('TARGET')) {
      const names = val
        .split(/[,;|]+/)
        .map((s) => trimAtWordBoundary(s, 36))
        .filter((s) => s.length >= 3)
        .slice(0, 3);
      if (names.length >= 2) {
        const kinds: SceneEntity['kind'][] = ['objective', 'hazard', 'lead'];
        entities = names.map((name, idx) => ({
          id: `ent-dyn-${Date.now().toString(36).slice(-3)}-${idx}`,
          name,
          kind: kinds[idx % kinds.length],
        }));
      }
    }
  }

  return {
    cleanedProse,
    ...(phase ? { phase } : {}),
    ...(phaseNote ? { phaseNote } : {}),
    ...(progressDelta ? { progressDelta } : {}),
    ...(roomCleared ? { roomCleared } : {}),
    ...(rewardItem ? { rewardItem } : {}),
    ...(location ? { location } : {}),
    ...(objectiveLabel ? { objectiveLabel } : {}),
    ...(threatLabel ? { threatLabel } : {}),
    ...(entities ? { entities } : {}),
    ...(npcUpdates.length > 0 ? { npcUpdates } : {}),
    ...(npcTrustUpdates.length > 0 ? { npcTrustUpdates } : {}),
    ...(npcIntroduced.length > 0 ? { npcIntroduced } : {}),
    ...(npcSecretsRevealed.length > 0 ? { npcSecretsRevealed } : {}),
    ...(woundDetails.length > 0 ? { woundDetails } : {}),
    ...(craftRequests.length > 0 ? { craftRequests } : {}),
    ...(meterChanges.length > 0 ? { meterChanges } : {}),
    ...(weatherId ? { weatherId } : {}),
    ...(timeMinutes !== undefined ? { timeMinutes } : {}),
    ...(goalAdds.length > 0 ? { goalAdds } : {}),
    ...(goalFlags.length > 0 ? { goalFlags } : {}),
  };
}

/**
 * Builds varied, room-aware dynamic fallback choices with explicit Nd6 difficulty tags
 * whenever an LLM omits CHOICES (never repeats the same static 2 sentences forever).
 */
export function buildContextualChoices(
  scene: SceneState | undefined,
  participants: CharacterProfile[],
  fallbackContext?: {
    location?: string;
    sceneThreat?: string;
    activeNode?: CampaignMapNode | null;
  }
): SuggestedChoice[] {
  const downedAlly = participants.find((p) => p.hp <= 0 || p.condition.toLowerCase() === 'downed');
  const objectiveEntity = scene?.entities.find((e) => e.kind === 'objective');
  const hazardEntity = scene?.entities.find((e) => e.kind === 'hazard');
  const leadEntity = scene?.entities.find((e) => e.kind === 'lead');
  const nodeKind = fallbackContext?.activeNode?.kind ?? 'start';
  const turns = scene?.turnsInRoom ?? 0;
  const highThreat = (scene?.threatProgress ?? 0) >= 3;

  const objName =
    objectiveEntity?.name ||
    trimAtWordBoundary(scene?.objectiveLabel || 'the objective', 40) ||
    'the objective';
  const hazName =
    hazardEntity?.name ||
    trimAtWordBoundary(scene?.threatLabel || fallbackContext?.sceneThreat || 'the danger', 42) ||
    'the danger';
  const locName =
    leadEntity?.name ||
    trimAtWordBoundary(fallbackContext?.location || 'this area', 36) ||
    'this area';

  const primaryActor = participants[0];
  const activeNode = fallbackContext?.activeNode;
  const activeEnemies = (activeNode?.enemies ?? []).filter((e) => !e.defeated);
  const ownedWeapon = primaryActor?.gear.find(
    (g) => (g.kind === 'weapon' || g.kind === 'tool') && (g.uses === undefined || g.uses > 0)
  );
  const ownedMed = primaryActor?.gear.find(
    (g) => (g.kind === 'medical' || g.effect === 'heal') && (g.uses === undefined || g.uses > 0)
  );
  const isInjured = Boolean(
    primaryActor &&
      (primaryActor.hp < primaryActor.maxHp * 0.8 ||
        (primaryActor.body &&
          BODY_PART_ORDER.some((id) => primaryActor.body!.parts[id].wounds.length > 0)))
  );
  const discoveredForwardExit = (activeNode?.exits ?? []).find((ex) => ex.discovered && (!ex.locked || ex.unlocked));
  const fogExitLabel = discoveredForwardExit?.passageLabel || 'the discovered passage ahead';

  let c1: string;
  let c2: string;

  if (downedAlly) {
    c1 = ownedMed
      ? `[ROLL: 2d6 | First Aid] Use ${ownedMed.name} to stabilize ${downedAlly.name} in cover`
      : `[ROLL: 2d6 | Support] Drag ${downedAlly.name} into cover and stabilize their wounds`;
    c2 = `[ROLL: 3d6 | Combat] Draw ${hazName}'s attention away from ${downedAlly.name}`;
  } else if (activeEnemies.length > 0) {
    const enemyName = activeEnemies[0].name;
    const diff = nodeKind === 'boss' || highThreat ? '3d6' : '2d6';
    c1 = ownedWeapon
      ? `[ROLL: ${diff} | Combat] Strike ${enemyName} with your ${ownedWeapon.name}`
      : `[ROLL: ${diff} | Combat] Rush ${enemyName} with a desperate close-quarters strike`;
    c2 = isInjured && ownedMed
      ? `[SAFE] Fall back behind cover and apply ${ownedMed.name}`
      : `[ROLL: 2d6 | Stealth] Circle for cover and study ${enemyName}'s opening`;
  } else if (activeNode?.cleared) {
    // Room is ALREADY cleared — suggest moving forward, scouting (Very Hard 4d6), or tending wounds/scavenging!
    c1 = discoveredForwardExit
      ? `[SAFE] Move out through ${fogExitLabel} into the next area`
      : `[ROLL: 2d6 | Perception] Search ${locName} carefully for an unspotted exit`;
    c2 = isInjured && ownedMed
      ? `[SAFE] Catch your breath and use ${ownedMed.name} before moving on`
      : discoveredForwardExit
        ? `[ROLL: 4d6 | Scouting] Carefully scout ${fogExitLabel} before stepping inside`
        : `[ROLL: 2d6 | Scavenge] Sweep ${locName} for leftover supplies before leaving`;
  } else if (nodeKind === 'camp') {
    c1 = isInjured && ownedMed
      ? `[SAFE] Tend your wounds with ${ownedMed.name} and rest at ${locName}`
      : `[SAFE] Tend wounds, share supplies, and catch your breath at ${locName}`;
    c2 = `[ROLL: 4d6 | Scouting] Keep watch by ${fogExitLabel} and scout what lies beyond`;
  } else if (nodeKind === 'loot') {
    c1 = ownedWeapon
      ? `[ROLL: 2d6 | Scavenge] Use your ${ownedWeapon.name} to open the cache around ${objName}`
      : `[ROLL: 2d6 | Scavenge] Search and pry open the cache around ${objName} for useful gear`;
    c2 = `[ROLL: 2d6 | Stealth] Check ${locName} quietly for traps or hidden compartments`;
  } else if (nodeKind === 'monster' || nodeKind === 'boss') {
    const diff = nodeKind === 'boss' || highThreat ? '4d6' : '3d6';
    c1 =
      turns % 2 === 0
        ? `[ROLL: ${diff} | Combat] ${ownedWeapon ? `Use ${ownedWeapon.name} against` : 'Strike directly at'} ${hazName} to force an opening toward ${objName}`
        : `[ROLL: ${diff} | Athletics] Exploit the terrain around ${locName} to outmaneuver ${hazName}`;
    c2 =
      turns % 2 === 0
        ? `[ROLL: 2d6 | Stealth] Use debris and cover to slip past ${hazName} toward ${objName}`
        : `[ROLL: 2d6 | Tech] Trigger or rig an obstacle in ${locName} to slow ${hazName}`;
  } else if (nodeKind === 'incident' || nodeKind === 'mystery') {
    c1 = `[ROLL: 2d6 | Social] Confront or negotiate through ${hazName} to secure ${objName}`;
    c2 = `[ROLL: 2d6 | Investigation] Study ${locName} closely for a clever workaround or hidden clue`;
  } else {
    const diff = highThreat ? '3d6' : '2d6';
    c1 =
      turns % 2 === 0
        ? `[ROLL: ${diff} | Action] Push past ${hazName} to secure ${objName}`
        : `[ROLL: ${diff} | Athletics] Make a decisive break through ${locName} toward ${objName}`;
    c2 =
      turns % 2 === 0
        ? `[ROLL: 2d6 | Stealth] Flank around ${hazName} and search ${locName} for leverage`
        : `[SAFE] Assess ${objName} and coordinate your next move with the party`;
  }

  return buildSuggestedChoices(
    [c1, c2],
    'Improvise your own move, activate a skill/item below, or coordinate with the party'
  );
}

/**
 * Stage 3 Choice Grounding Guard:
 * Validates LLM-authored choices against the active player's real inventory, world magic rules,
 * and room-cleared state — replacing any phantom-gear or stale-objective choices deterministically.
 */
export function sanitizeAndGroundChoices(params: {
  rawChoices: SuggestedChoice[];
  world: WorldConfig;
  participants: CharacterProfile[];
  activeNode?: CampaignMapNode | null;
}): SuggestedChoice[] {
  const { rawChoices, world, participants, activeNode } = params;
  const primaryActor = participants[0];
  const fallbackGrounded = buildContextualChoices(world.scene, participants, {
    location: world.location,
    sceneThreat: world.sceneThreat,
    activeNode,
  });

  if (!rawChoices || rawChoices.length === 0) return fallbackGrounded;

  const fallbackConcrete = fallbackGrounded.filter((c) => !c.openEnded);
  const openEndedChoice =
    rawChoices.find((c) => c.openEnded) ??
    fallbackGrounded.find((c) => c.openEnded);

  const concreteOut: SuggestedChoice[] = [];
  let fallbackIdx = 0;

  for (const choice of rawChoices.filter((c) => !c.openEnded).slice(0, 2)) {
    let invalid = false;

    // 1. Reject choices referencing unowned weapons/items or forbidden magic
    if (primaryActor) {
      const cap = inspectActionCapabilities({
        content: choice.text,
        player: primaryActor,
        world,
      });
      if (cap.status === 'no_magic' || cap.status === 'unowned_improvised') {
        invalid = true;
      }
    }

    // 2. Reject choices that spoil an unvisited, unscouted room's secret title
    if (!invalid && world.campaignMap) {
      const lower = choice.text.toLowerCase();
      for (const node of world.campaignMap.nodes) {
        if (!node.visited && !node.scouted && node.title.length >= 5) {
          const fog = getFogSafeNodeDisplay(node);
          if (!fog.revealed && lower.includes(node.title.toLowerCase())) {
            invalid = true;
            break;
          }
        }
      }
    }

    // 3. When room is cleared, reject choices that stall on prying/forcing the already-cleared objective
    if (!invalid && activeNode?.cleared && activeNode.objectiveLabel) {
      const objTokens = activeNode.objectiveLabel
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 5);
      const lower = choice.text.toLowerCase();
      const mentionsMoveOrRest = /\b(move|head|exit|leave|passage|door|alley|stair|scout|rest|bandage|heal|scavenge|camp)\b/i.test(lower);
      if (!mentionsMoveOrRest && objTokens.length > 0 && objTokens.some((tok) => lower.includes(tok))) {
        invalid = true;
      }
    }

    if (invalid) {
      const replacement = fallbackConcrete[fallbackIdx % fallbackConcrete.length];
      fallbackIdx += 1;
      if (replacement) {
        concreteOut.push({ ...replacement, id: choice.id });
      }
    } else {
      concreteOut.push(choice);
    }
  }

  while (concreteOut.length < 2 && fallbackIdx < fallbackConcrete.length) {
    concreteOut.push({ ...fallbackConcrete[fallbackIdx], id: `choice-${concreteOut.length + 1}` });
    fallbackIdx += 1;
  }

  return openEndedChoice ? [...concreteOut, openEndedChoice] : concreteOut;
}
