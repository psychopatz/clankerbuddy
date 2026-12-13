import type {
  CharacterAbility,
  CharacterProfile,
  DiceRoll,
  GearItem,
  MechanicalDelta,
  SceneEntity,
  SceneState,
  SuggestedChoice,
  WorldConfig,
  WorldGenre,
} from '../../types/rpg';
import type { CapabilityInspection } from './loadout';
import { buildSuggestedChoices } from './mechanics';
import { drawSceneRewardItem, resolveWorldRuleset } from './ruleset';
import { trimAtWordBoundary } from './validator';

const ESCALATION_EVENTS: Record<WorldGenre, string[]> = {
  survival: [
    'A structural tremor shakes loose debris and cuts off the easiest exit.',
    'Power arcs violently across the wet floor, forcing everyone to reposition.',
    'A fresh pack of scavengers or infected closes in from the blind side.',
  ],
  fantasy: [
    'An ancient ward fractures, unleashing stinging ash and unstable arcane static.',
    'Armed rivals or cursed guardians converge on the sound of the struggle.',
    'The ground cracks beneath the chamber, threatening to swallow dropped gear.',
  ],
  scifi: [
    'Security bulkheads begin sealing on a 30-second lockdown countdown.',
    'A patrol drone sweeps the corridor with crimson targeting lasers.',
    'Thermal vents blow superheated steam across the central chokepoint.',
  ],
  horror: [
    'Every light source flickers dead for three agonizing heartbeats.',
    'A heavy scrape echoes from the dark right behind the party.',
    'The exit latch jams shut, trapping everyone inside the cold chamber.',
  ],
};

const CRISIS_EVENTS: Record<WorldGenre, string[]> = {
  survival: [
    'CRISIS: The hazard erupts at full force — shelter collapses and every survivor must scramble!',
    'CRISIS: The perimeter breaches completely; danger floods into the immediate area!',
  ],
  fantasy: [
    'CRISIS: The curse surges to its peak, tearing open the room with lethal force!',
    'CRISIS: The guardian awakens fully and strikes across the entire chamber!',
  ],
  scifi: [
    'CRISIS: System overload triggers lethal countermeasures across the entire bay!',
    'CRISIS: Hull integrity alarm screams — emergency purge vents open!',
  ],
  horror: [
    'CRISIS: The presence manifests directly in the room, shattering composure!',
    'CRISIS: The environment turns hostile all at once — escape or endure!',
  ],
};

const NEGATIVE_CONDITIONS = ['Bleeding', 'Pinned', 'Shaken'] as const;

export function createInitialSceneState(
  world: Pick<WorldConfig, 'title' | 'location' | 'sceneThreat' | 'memoryNotes'>
): SceneState {
  const cleanLoc = trimAtWordBoundary(world.location || 'Current Area', 42) || 'Current Area';
  const cleanThreat =
    trimAtWordBoundary(world.sceneThreat || 'Escalating danger', 56) || 'Escalating danger';

  // Extract a crisp objective label from memoryNotes or title
  const memoryLine = (world.memoryNotes || '')
    .split('\n')
    .map((l) => l.replace(/^[-*•]\s*/, '').replace(/^(?:goal|objective|contract|target)\s*:\s*/i, '').trim())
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
    objectiveMax: 4,
    threatLabel: cleanThreat,
    threatProgress: 0,
    threatMax: 6,
    entities,
    lastEvent: null,
  };
}

export interface ResolveConsequenceResult {
  updatedActor: CharacterProfile;
  updatedTargetActor: CharacterProfile | null;
  updatedScene: SceneState;
  deltas: MechanicalDelta[];
  sceneCleared: boolean;
}

/**
 * Deterministic pre-LLM consequence engine.
 * Computes HP, Energy, Conditions, Item charges, Objective/Threat Clocks, and Threshold Events
 * BEFORE the LLM narrates, so mechanics are 100% consistent and impossible to hallucinate.
 */
export function resolveTurnConsequences(params: {
  actor: CharacterProfile;
  targetActor: CharacterProfile | null;
  world: WorldConfig;
  roll?: DiceRoll;
  inspection: CapabilityInspection;
  isPass?: boolean;
}): ResolveConsequenceResult {
  const { world, roll, inspection, isPass } = params;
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

  if (isPass) {
    // Passing recovers +1 Energy (resting/catching breath)
    if (actor.energy < actor.maxEnergy) {
      actor.energy = Math.min(actor.maxEnergy, actor.energy + 1);
      deltas.push({
        actorAccountId: actor.accountId,
        actorName: actor.name,
        summary: `Recovered +1 ${ruleset.resourceLabel} (${actor.energy}/${actor.maxEnergy}) while holding position.`,
        energyDelta: 1,
      });
    }
    return {
      updatedActor: actor,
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

  // 1. Spend linked ability resource cost
  const ability: CharacterAbility | null = inspection.linkedAbility;
  if (ability && ability.cost > 0 && actor.energy >= ability.cost) {
    actor.energy = Math.max(0, actor.energy - ability.cost);
    energyDelta -= ability.cost;
    abilityUsed = ability.name;
    summaryParts.push(`used ${ability.name} (-${ability.cost} ${ruleset.resourceLabel})`);
  } else if (ability) {
    abilityUsed = ability.name;
    summaryParts.push(`used ${ability.name}`);
  }

  // 2. Consume linked item charge (if consumable)
  const item: GearItem | null = inspection.linkedItem;
  if (item) {
    itemUsed = item.name;
    if (item.uses !== undefined) {
      const idx = actor.gear.findIndex((g) => g.id === item.id);
      if (idx !== -1) {
        const nextUses = Math.max(0, (actor.gear[idx].uses ?? 1) - 1);
        if (nextUses <= 0) {
          actor.gear.splice(idx, 1);
          summaryParts.push(`used last ${item.name}`);
        } else {
          actor.gear[idx] = { ...actor.gear[idx], uses: nextUses };
          summaryParts.push(`used ${item.name} (${nextUses} left)`);
        }
      }
    } else {
      summaryParts.push(`used ${item.name}`);
    }
    actor.inventory = actor.gear.map((g) => g.name);
  }

  // 3. Apply deterministic direct effects (Heal / Calm Threat) from item or ability
  const healTriggered = item?.effect === 'heal' || ability?.effect === 'heal';
  if (healTriggered) {
    const recipient = targetActor ?? actor;
    const prevHp = recipient.hp;
    recipient.hp = Math.min(recipient.maxHp, recipient.hp + 2);
    const healed = recipient.hp - prevHp;
    const clearedCond =
      recipient.condition !== 'Healthy' ? recipient.condition : undefined;
    if (clearedCond) {
      recipient.condition = 'Healthy';
    }
    if (recipient === actor) {
      hpDelta += healed;
      if (clearedCond) conditionSet = 'Healthy';
      summaryParts.push(
        `healed +${healed} HP (${actor.hp}/${actor.maxHp})${clearedCond ? `, cleared ${clearedCond}` : ''}`
      );
    } else {
      summaryParts.push(
        `healed ${recipient.name} +${healed} HP (${recipient.hp}/${recipient.maxHp})${clearedCond ? `, revived/cleared ${clearedCond}` : ''}`
      );
      deltas.push({
        actorAccountId: recipient.accountId,
        actorName: recipient.name,
        summary: `Healed by ${actor.name} (+${healed} HP -> ${recipient.hp}/${recipient.maxHp}${clearedCond ? `, now Healthy` : ''}).`,
        hpDelta: healed,
        ...(clearedCond ? { conditionSet: 'Healthy' } : {}),
      });
    }
  }

  if (item?.effect === 'calm_threat' || ability?.effect === 'calm_threat') {
    if (scene.threatProgress > 0) {
      scene.threatProgress = Math.max(0, scene.threatProgress - 1);
      threatDelta -= 1;
      summaryParts.push(`reduced Threat to ${scene.threatProgress}/${scene.threatMax}`);
    }
  }

  // 4. Resolve unowned phantom claims (no magic / unowned weapon)
  if (inspection.status === 'no_magic' || inspection.status === 'unowned_improvised') {
    if (!roll) {
      scene.threatProgress = Math.min(scene.threatMax, scene.threatProgress + 1);
      threatDelta += 1;
    }
    summaryParts.push(
      inspection.status === 'no_magic'
        ? 'attempted unavailable magic (fizzled)'
        : 'improvised without the claimed gear'
    );
  }

  // 5. Resolve dice roll band consequences
  if (roll) {
    const prevThreat = scene.threatProgress;

    if (roll.band === 'miss') {
      const dmg = scene.threatProgress >= 4 ? 2 : 1;
      actor.hp = Math.max(0, actor.hp - dmg);
      hpDelta -= dmg;
      scene.threatProgress = Math.min(scene.threatMax, scene.threatProgress + 2);
      threatDelta += scene.threatProgress - prevThreat;

      if (actor.hp === 0) {
        actor.condition = 'Downed';
        conditionSet = 'Downed';
        summaryParts.push(`took -${dmg} HP (0/${actor.maxHp} — DOWNED!)`);
      } else if (actor.condition === 'Healthy') {
        const nextCond =
          NEGATIVE_CONDITIONS[(roll.total + scene.threatProgress) % NEGATIVE_CONDITIONS.length];
        actor.condition = nextCond;
        conditionSet = nextCond;
        summaryParts.push(`took -${dmg} HP (${actor.hp}/${actor.maxHp}) and became ${nextCond}`);
      } else {
        summaryParts.push(`took -${dmg} HP (${actor.hp}/${actor.maxHp})`);
      }
    } else if (roll.band === 'mixed') {
      const objGain = ability?.effect === 'progress' ? 2 : 1;
      scene.objectiveProgress = Math.min(scene.objectiveMax, scene.objectiveProgress + objGain);
      objectiveDelta += objGain;
      // Mixed cost: +1 Threat, and -1 HP if Threat is already high
      scene.threatProgress = Math.min(scene.threatMax, scene.threatProgress + 1);
      threatDelta += scene.threatProgress - prevThreat;
      if (scene.threatProgress >= 4 && actor.hp > 1) {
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
      const objGain = ability?.effect === 'progress' ? 2 : 1;
      scene.objectiveProgress = Math.min(scene.objectiveMax, scene.objectiveProgress + objGain);
      objectiveDelta += objGain;
      if (actor.condition !== 'Healthy' && actor.condition !== 'Downed') {
        actor.condition = 'Healthy';
        conditionSet = 'Healthy';
        summaryParts.push(
          `advanced Objective (${scene.objectiveProgress}/${scene.objectiveMax}) and shook off injury`
        );
      } else {
        summaryParts.push(`advanced Objective (${scene.objectiveProgress}/${scene.objectiveMax})`);
      }
    } else if (roll.band === 'crit') {
      scene.objectiveProgress = Math.min(scene.objectiveMax, scene.objectiveProgress + 2);
      objectiveDelta += 2;
      if (scene.threatProgress > 0) {
        scene.threatProgress = Math.max(0, scene.threatProgress - 1);
        threatDelta -= 1;
      }
      if (actor.gear.length < 6) {
        const loot = drawSceneRewardItem(ruleset, scene.sceneNumber + roll.total);
        actor.gear.push(loot);
        actor.inventory = actor.gear.map((g) => g.name);
        itemGained = loot.name;
        summaryParts.push(
          `CRIT! Objective -> ${scene.objectiveProgress}/${scene.objectiveMax}, found ${loot.name}`
        );
      } else {
        summaryParts.push(`CRIT! Objective -> ${scene.objectiveProgress}/${scene.objectiveMax}`);
      }
    }
  }

  // 6. Threshold Scene Events (Threat 3/6 Escalation or 6/6 Crisis Climax)
  let sceneEvent: string | undefined;
  const oldThreat = world.scene?.threatProgress ?? 0;
  if (scene.threatProgress >= scene.threatMax && oldThreat < scene.threatMax) {
    const crisisPool = CRISIS_EVENTS[ruleset.genre] || CRISIS_EVENTS.survival;
    sceneEvent = crisisPool[scene.sceneNumber % crisisPool.length];
    scene.lastEvent = sceneEvent;
    // After Crisis Climax triggers, reset Threat to 2/6 so danger remains tense without locking
    scene.threatProgress = 2;
  } else if (scene.threatProgress >= 3 && oldThreat < 3) {
    const escPool = ESCALATION_EVENTS[ruleset.genre] || ESCALATION_EVENTS.survival;
    sceneEvent = escPool[scene.sceneNumber % escPool.length];
    scene.lastEvent = sceneEvent;
  }

  // 7. Objective Completion -> Scene Clear Transition
  let sceneCleared = false;
  if (scene.objectiveProgress >= scene.objectiveMax) {
    sceneCleared = true;
    scene.sceneNumber += 1;
    scene.objectiveProgress = 0;
    scene.threatProgress = Math.max(0, scene.threatProgress - 2);
    if (actor.hp > 0 && actor.hp < actor.maxHp) {
      actor.hp = Math.min(actor.maxHp, actor.hp + 1);
      hpDelta += 1;
    }
    const bonusLoot = actor.gear.length < 6 ? drawSceneRewardItem(ruleset, scene.sceneNumber) : null;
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
    deltas,
    sceneCleared,
  };
}

/**
 * Deterministically builds 2 grounded concrete choices + 1 open-ended prompt from the active
 * Scene Entities & Party state (used as rock-solid fallback and in Fast Mode <7B).
 */
export function buildContextualChoices(
  scene: SceneState | undefined,
  participants: CharacterProfile[],
  fallbackContext?: { location?: string; sceneThreat?: string }
): SuggestedChoice[] {
  const downedAlly = participants.find((p) => p.hp <= 0 || p.condition.toLowerCase() === 'downed');
  const objectiveEntity = scene?.entities.find((e) => e.kind === 'objective');
  const hazardEntity = scene?.entities.find((e) => e.kind === 'hazard');
  const leadEntity = scene?.entities.find((e) => e.kind === 'lead');

  const c1 = downedAlly
    ? `Rush to stabilize and shield ${downedAlly.name} before the danger closes in`
    : objectiveEntity
      ? `Push toward the objective: work on ${objectiveEntity.name}`
      : fallbackContext?.sceneThreat
        ? `Confront the immediate threat: ${trimAtWordBoundary(fallbackContext.sceneThreat, 50)}`
        : 'Press forward and confront the immediate threat head-on';

  const c2 = hazardEntity
    ? `Find cover or counter the hazard (${hazardEntity.name})`
    : leadEntity
      ? `Scout ${leadEntity.name} for tools, cover, or a safer route`
      : 'Search the surroundings for cover, leverage, or useful gear';

  return buildSuggestedChoices(
    [c1, c2],
    'Improvise your own move, activate a skill/item below, or coordinate with the party'
  );
}
