import type {
  BodyPartId,
  CampaignMap,
  CharacterProfile,
  GearItem,
  MechanicalDelta,
  MedicalActionKind,
  SemanticActionIntent,
  WorldConfig,
} from '../../types/rpg';
import {
  BODY_PART_CATALOG,
  BODY_PART_ORDER,
  ensureBodyState,
  inflictWound,
  treatBodyWound,
} from './body';
import { getDaylightPhase } from './clock';
import { executeCraftRecipe, getAllCraftRecipes } from './crafting';
import { getPartClothingProtection, tearClothingToRags, toggleEquipItem } from './equipment';
import { detectDeliberateHarmIntent } from '../rpg/mechanics';
import {
  executeConsumableItemEffect,
  isAntibioticItem,
  isDrinkItem,
  isFoodOrDrinkItem,
  isPainkillerItem,
} from './metabolism';
import { ensurePhysiologyNeeds } from './physiology';
import { executeNpcTrade, getNpcsInRoom, recruitOrDismissFollower } from './npcs';
import { getActorBasePrimitives } from './primitives';
import { awardSkillXp, ensureCharacterSkills } from './skills';
import {
  ensureWorldGraph,
  getPlayerNode,
  getPlayerNodeId,
  inspectRoomFeature,
  scavengeCurrentRoom,
  unlockRoomExit,
} from './worldGraph';
import { resolveAfflictionDisplayName } from './worldSchema';

function escapeRx(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Matches a natural-language teammate mention (e.g., "give Bob my apple", "heal Sarah")
 * against room participants, checking room proximity strictly.
 */
function resolveMentionedAlly(
  text: string,
  actor: CharacterProfile,
  participants: Record<string, CharacterProfile>,
  map?: CampaignMap
): { ally: CharacterProfile | null; outOfRoomName?: string } {
  const actorNode = getPlayerNodeId(map, actor);
  const candidates = Object.values(participants)
    .filter((p) => p.accountId !== actor.accountId)
    .sort((a, b) => b.name.length - a.name.length);

  for (const p of candidates) {
    const cleanName = p.name.trim();
    if (cleanName.length < 2) continue;
    const rx = new RegExp(`\\b${escapeRx(cleanName)}(?:'s)?\\b`, 'i');
    if (rx.test(text)) {
      const targetNode = getPlayerNodeId(map, p);
      if (targetNode !== actorNode) {
        return { ally: null, outOfRoomName: p.name };
      }
      return { ally: p };
    }
  }
  return { ally: null };
}

function matchOwnedItemInText(
  text: string,
  gear: GearItem[],
  filter?: (item: GearItem) => boolean
): GearItem | null {
  const lower = text.toLowerCase();
  const pool = filter ? gear.filter(filter) : gear;
  // 1. Exact item name substring match first (longest name wins)
  const byLen = [...pool].sort((a, b) => b.name.length - a.name.length);
  for (const item of byLen) {
    if (lower.includes(item.name.toLowerCase())) return item;
  }
  // 2. Distinctive token or tag match (e.g., "apple" -> "Fresh Apple", "fur jacket" -> "Heavy Fur Jacket")
  for (const item of byLen) {
    const words = item.name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !/^(clean|heavy|dry|field|hand|duty|steel|wool|canvas|leather|worn|fresh)$/.test(w));
    if (words.some((w) => new RegExp(`\\b${escapeRx(w)}s?\\b`, 'i').test(lower))) {
      return item;
    }
  }
  return null;
}

function resolveBodyPartInText(text: string, target: CharacterProfile): BodyPartId | null {
  const lower = text.toLowerCase();
  const body = ensureBodyState(target.body);

  // Explicit side + limb match
  const isLeft = /\bleft\b/.test(lower);
  const isRight = /\bright\b/.test(lower);

  const pickWoundedOrDefault = (a: BodyPartId, b?: BodyPartId): BodyPartId => {
    if (b && isRight) return b;
    if (isLeft) return a;
    if (b && body.parts[b].wounds.length > body.parts[a].wounds.length) return b;
    return a;
  };

  if (/\b(head|skull|temple|face)\b/.test(lower)) return 'Head';
  if (/\b(neck|throat)\b/.test(lower)) return 'Neck';
  if (/\b(chest|rib|upper torso|shoulder)\b/.test(lower)) return 'Torso_Upper';
  if (/\b(stomach|abdomen|belly|gut|lower torso)\b/.test(lower)) return 'Torso_Lower';
  if (/\b(groin|hip|pelvis)\b/.test(lower)) return 'Groin';
  if (/\b(hand|palm|finger|wrist)\b/.test(lower)) return pickWoundedOrDefault('Hand_L', 'Hand_R');
  if (/\b(forearm|lower arm)\b/.test(lower)) return pickWoundedOrDefault('ForeArm_L', 'ForeArm_R');
  if (/\b(upper arm|bicep|arm)\b/.test(lower)) return pickWoundedOrDefault('ForeArm_L', 'ForeArm_R');
  if (/\b(thigh|upper leg)\b/.test(lower)) return pickWoundedOrDefault('UpperLeg_L', 'UpperLeg_R');
  if (/\b(shin|calf|lower leg|knee|leg)\b/.test(lower)) return pickWoundedOrDefault('LowerLeg_L', 'LowerLeg_R');
  if (/\b(foot|ankle|toe)\b/.test(lower)) return pickWoundedOrDefault('Foot_L', 'Foot_R');

  // Auto-select most urgent wounded body part on target
  let bestPart: BodyPartId | null = null;
  let bestUrgency = -1;
  for (const partId of BODY_PART_ORDER) {
    const p = body.parts[partId];
    if (p.wounds.length === 0) continue;
    const urgency = p.wounds.reduce(
      (sum, w) => sum + (w.bandaged ? (w.bandageDirty ? 30 : 5) : 50 + w.bleedingRate * 4),
      0
    );
    if (urgency > bestUrgency) {
      bestUrgency = urgency;
      bestPart = partId;
    }
  }
  return bestPart;
}

export interface CompiledIntentResult {
  actor: CharacterProfile;
  updatedPeers: Record<string, CharacterProfile>;
  world: WorldConfig;
  deltas: MechanicalDelta[];
  /** Extra minutes spent by executed emergent intents (merged with turn duration). */
  extraMinutes: number;
  /** True when the player's text triggered at least one concrete engine mutation. */
  mutated: boolean;
  /** Optional proximity or missing-supply warning to show cleanly. */
  warnings: string[];
  /** True when the action is self-harm/PvP or non-constructive and must NOT grant +1 Objective. */
  blockObjectiveProgress?: boolean;
  /** Item ID already consumed by intentCompiler so director.ts NEVER double-consumes it! */
  consumedItemId?: string;
  /** True when the player explicitly slept/rested this turn (skips Lingering stress micro-event). */
  isSleepAction?: boolean;
  /** True when this was a routine self-care turn (eat/drink/sleep/painkillers) — skip Lingering stress spam. */
  skipMicroEvent?: boolean;
}

/**
 * Unified Natural-Language Intent Compiler (Single-Pipeline Engine Law):
 * Parses grounded emergent actions ("I give Bob my apple", "I bandage Bob's arm",
 * "I eat dry rations", "I put on the fur jacket", "I craft a splint", "I inspect the desk",
 * "I unlock the door", as well as deliberate self-harm / PvP trauma) and executes them
 * atomically against canonical engine state so typed text and UI buttons run through the
 * EXACT same simulation truth!
 */
export function compileAndExecuteTextIntents(params: {
  text: string;
  kind: 'action' | 'dialogue' | 'pass' | 'ooc';
  actor: CharacterProfile;
  participants: Record<string, CharacterProfile>;
  world: WorldConfig;
  targetAccountId?: string;
  semanticHarmHint?: 'none' | 'self' | 'pvp' | 'mutual';
  semanticActionIntent?: SemanticActionIntent;
}): CompiledIntentResult {
  const { text, kind, semanticActionIntent } = params;
  let actor: CharacterProfile = { ...params.actor, gear: params.actor.gear.map((g) => ({ ...g })) };
  let world: WorldConfig = { ...params.world };
  const updatedPeers: Record<string, CharacterProfile> = {};
  const deltas: MechanicalDelta[] = [];
  const warnings: string[] = [];
  let extraMinutes = 0;
  let mutated = false;
  let blockObjectiveProgress = false;
  let consumedItemId: string | undefined;
  let isSleepAction = false;
  let skipMicroEvent = false;

  if (kind !== 'action' || actor.body?.deceased) {
    return {
    actor,
    updatedPeers,
    world,
    deltas,
    extraMinutes,
    mutated,
    warnings,
    ...(blockObjectiveProgress ? { blockObjectiveProgress } : {}),
    ...(consumedItemId ? { consumedItemId } : {}),
    ...(isSleepAction ? { isSleepAction } : {}),
    ...(skipMicroEvent ? { skipMicroEvent } : {}),
  };
  }

  const lower = text.toLowerCase();

  // 0. DELIBERATE SELF-HARM / MUTUAL HARM / PvP TRAUMA
  // Ensures actions like "*kills self*" or "*banging our heads into the concrete*" inflict real
  // 17-part PZ anatomical wounds, lower HP, and NEVER falsely award "+1 Obj"!
  {
    const actorNode = getPlayerNodeId(world.campaignMap, actor);
    const explicitTarget =
      params.targetAccountId && params.targetAccountId !== actor.accountId
        ? params.participants[params.targetAccountId] ?? null
        : null;
    const explicitInRoom =
      explicitTarget && getPlayerNodeId(world.campaignMap, explicitTarget) === actorNode
        ? explicitTarget
        : null;
    const mentioned = explicitInRoom
      ? { ally: explicitInRoom }
      : resolveMentionedAlly(text, actor, params.participants, world.campaignMap);
    const harmAlly = mentioned.ally;
    const effectiveHarmHint =
      params.semanticHarmHint && params.semanticHarmHint !== 'none'
        ? params.semanticHarmHint
        : semanticActionIntent === 'self_harm'
          ? 'self'
          : semanticActionIntent === 'pvp_harm'
            ? 'pvp'
            : semanticActionIntent === 'mutual_harm'
              ? 'mutual'
              : params.semanticHarmHint;
    const harm = detectDeliberateHarmIntent({
      text,
      targetIsAlly: Boolean(harmAlly),
      semanticHarmHint: effectiveHarmHint,
    });

    if (harm.kind !== 'none') {
      blockObjectiveProgress = true;
      const protScale = world.schema?.odds?.clothingProtectionScale ?? 1.0;
      const customLabel = resolveAfflictionDisplayName(harm.woundType, world.schema);

      const applyHarmTo = (victim: CharacterProfile, isSelf: boolean): CharacterProfile => {
        const prevHp = victim.hp;
        const vit = getActorBasePrimitives(victim).vitality;
        const prot = isSelf
          ? { protection: 0, item: null }
          : getPartClothingProtection(victim.gear, harm.partId);
        let res = inflictWound({
          body: ensureBodyState(victim.body),
          partId: harm.partId,
          baseType: harm.woundType,
          severity: harm.severity,
          cause: text.slice(0, 80),
          displayName: customLabel,
          clothingProtection: Math.round(prot.protection * protScale),
          clothingItemName: prot.item?.name,
          vitalityLevel: vit,
          currentMinute: world.clock?.totalMinutes ?? 0,
        });
        // Severe lethal self-harm deals a second trauma impact on the vital part
        if (harm.lethalAttempt && isSelf && !res.body.deceased) {
          res = inflictWound({
            body: res.body,
            partId: harm.partId,
            baseType: harm.woundType,
            severity: 4,
            cause: text.slice(0, 80),
            displayName: customLabel,
            clothingProtection: 0,
            vitalityLevel: vit,
            currentMinute: world.clock?.totalMinutes ?? 0,
          });
        }
        const nextHp = Math.round(res.body.overallHealth);
        const hpDiff = nextHp - prevHp;
        const nextCond = res.body.deceased
          ? 'Deceased'
          : res.body.incapacitated
            ? 'Downed'
            : res.wound
              ? 'Wounded'
              : victim.condition;
        deltas.push({
          actorAccountId: victim.accountId,
          actorName: victim.name,
          summary: `${res.summary} (${nextHp}/100 HP${
            nextCond === 'Deceased' ? ' — DECEASED' : nextCond === 'Downed' ? ' — DOWNED' : ''
          })`,
          hpDelta: hpDiff !== 0 ? hpDiff : undefined,
          conditionSet: nextCond !== victim.condition ? nextCond : undefined,
        });
        return {
          ...victim,
          body: res.body,
          hp: nextHp,
          maxHp: 100,
          condition: nextCond,
        };
      };

      if (harm.kind === 'self_harm' || harm.kind === 'mutual_harm') {
        actor = applyHarmTo(actor, true);
        mutated = true;
      }
      if ((harm.kind === 'pvp_harm' || harm.kind === 'mutual_harm') && harmAlly) {
        const peerBase = updatedPeers[harmAlly.accountId] ?? harmAlly;
        updatedPeers[harmAlly.accountId] = applyHarmTo(peerBase, harm.kind === 'mutual_harm');
        mutated = true;
      }
      if (mutated) {
        extraMinutes += 3;
        return {
          actor,
          updatedPeers,
          world,
          deltas,
          extraMinutes,
          mutated,
          warnings,
          blockObjectiveProgress,
        };
      }
    }
  }

  // 1. GIVE / PASS / HAND ITEM TO ALLY ("I give Bob my apple")
  if (/\b(give|hand|pass|toss|share|offer)\b/.test(lower)) {
    const { ally, outOfRoomName } = resolveMentionedAlly(
      text,
      actor,
      params.participants,
      world.campaignMap
    );
    if (outOfRoomName) {
      warnings.push(`${outOfRoomName} is in another room — you must be in the same room to trade items.`);
    } else if (ally) {
      const item = matchOwnedItemInText(text, actor.gear, (g) => !(g.clothing && g.equipped));
      if (item) {
        const idx = actor.gear.findIndex((g) => g.id === item.id);
        if (idx >= 0) {
          const transferred = actor.gear[idx];
          actor.gear.splice(idx, 1);
          actor.inventory = actor.gear.map((g) => g.name);

          const peerBase = updatedPeers[ally.accountId] ?? ally;
          const nextPeerGear = [...peerBase.gear, { ...transferred, equipped: false }];
          updatedPeers[ally.accountId] = {
            ...peerBase,
            gear: nextPeerGear,
            inventory: nextPeerGear.map((g) => g.name),
          };
          mutated = true;
          extraMinutes += 2;
          deltas.push({
            actorAccountId: actor.accountId,
            actorName: actor.name,
            summary: `Gave ${transferred.name} to ${ally.name}`,
            itemUsed: transferred.name,
          });
          deltas.push({
            actorAccountId: ally.accountId,
            actorName: ally.name,
            summary: `Received ${transferred.name} from ${actor.name}`,
            itemGained: transferred.name,
          });
        }
      }
    }
  }

  // 2. MEDICAL CARE ON SELF OR ALLY ("I bandage Bob's left arm", "I heal Bob", "disinfect my hand")
  const medVerbRx =
    /\b(bandage|wrap|dress|patch up|heal|treat|triage|stabilize|disinfect|cleanse|stitch|suture|splint|extract|pull out|remove glass|remove bullet|take painkiller)\b/i;
  if (medVerbRx.test(lower) || semanticActionIntent === 'medical_care') {
    const { ally, outOfRoomName } = resolveMentionedAlly(
      text,
      actor,
      params.participants,
      world.campaignMap
    );
    if (outOfRoomName) {
      warnings.push(`${outOfRoomName} is in another room — travel to their room to treat their wounds.`);
    } else {
      const patient = ally ? updatedPeers[ally.accountId] ?? ally : actor;
      const partId = resolveBodyPartInText(text, patient);
      if (partId && ensureBodyState(patient.body).parts[partId].wounds.length > 0) {
        const action: MedicalActionKind = /\b(extract|pull out|tweezer|remove glass|remove bullet)\b/.test(lower)
          ? 'extract'
          : /\b(disinfect|antiseptic|alcohol|cleanse)\b/.test(lower)
            ? 'disinfect'
            : /\b(stitch|suture|sew)\b/.test(lower)
              ? 'stitch'
              : /\b(splint|immobilize)\b/.test(lower)
                ? 'splint'
                : /\b(painkiller|pills|ibuprofen)\b/.test(lower)
                  ? 'painkiller'
                  : 'bandage';

        const supply = actor.gear.find((g) => {
          if (g.uses !== undefined && g.uses <= 0) return false;
          if (g.medicalAction === action) return true;
          const hay = `${g.name} ${g.tags.join(' ')}`.toLowerCase();
          if (action === 'bandage') return /\b(bandage|rag|sheet|gauze|dressing)\b/.test(hay);
          if (action === 'disinfect') return /\b(alcohol|antiseptic|wipe|disinfect)\b/.test(hay);
          if (action === 'extract') return /\b(tweezer|plier|knife|blade)\b/.test(hay);
          if (action === 'stitch') return /\b(suture|needle|stitch)\b/.test(hay);
          if (action === 'splint') return /\b(splint|plank|brace)\b/.test(hay);
          if (action === 'painkiller') return /\b(painkiller|pill)\b/.test(hay);
          return false;
        });

        if (supply) {
          const skills = ensureCharacterSkills(actor.skills, actor.occupation);
          const treated = treatBodyWound({
            body: ensureBodyState(patient.body),
            partId,
            action,
            item: supply,
            firstAidLevel: skills.firstAid.level,
          });
          if (treated.ok) {
            // Consume 1 charge if consumable
            if (supply.uses !== undefined) {
              actor.gear = actor.gear
                .map((g) => (g.id === supply.id ? { ...g, uses: Math.max(0, (g.uses ?? 1) - 1) } : g))
                .filter((g) => g.uses === undefined || g.uses > 0);
              actor.inventory = actor.gear.map((g) => g.name);
            }
            const xpRes = awardSkillXp(skills, 'firstAid', 20);
            actor.skills = xpRes.skills;

            const updatedPatient: CharacterProfile = {
              ...(ally ? patient : actor),
              body: treated.body,
              hp: Math.round(treated.body.overallHealth),
              maxHp: 100,
              condition: treated.body.deceased
                ? 'Deceased'
                : treated.body.incapacitated
                  ? 'Downed'
                  : treated.body.bleedingRate > 0
                    ? 'Bleeding'
                    : treated.body.openWoundCount > 0 || treated.body.bandagedWoundCount > 0
                      ? 'Injured'
                      : 'Healthy',
            };

            if (ally) {
              updatedPeers[ally.accountId] = updatedPatient;
            } else {
              actor = updatedPatient;
            }

            mutated = true;
            extraMinutes += treated.minutesSpent;
            deltas.push({
              actorAccountId: patient.accountId,
              actorName: patient.name,
              summary: ally
                ? `${actor.name} treated ${ally.name}'s ${BODY_PART_CATALOG[partId].label}: ${treated.summary}`
                : treated.summary,
              itemUsed: supply.name,
            });
          }
        } else {
          warnings.push(`No ${action} supply in your pack to treat ${BODY_PART_CATALOG[partId].label}.`);
        }
      }
    }
  }

  // 3. EAT / DRINK / TAKE PAINKILLERS, ANTIBIOTICS & CUSTOM CONSUMABLES (Single Canonical Engine!)
  if (
    /\b(eat|bite into|chew|snack on|consume|drink|sip|gulp|hydrate|take|use|apply|pop|swallow)\b/.test(lower) ||
    semanticActionIntent === 'consume_supply'
  ) {
    const wantsDrink = /\b(drink|sip|gulp|hydrate|water|canteen|bottle|tonic|potion|elixir|coffee|tea|thirst|parched)\b/.test(lower);
    const wantsEat = /\b(eat|bite into|chew|snack|rations|apple|beans|jerky|food|canned|hungry|starving|meal)\b/.test(lower);
    const wantsPain = /\b(painkiller|painkillers|pills|ibuprofen|morphine|analgesic)\b/.test(lower);
    const wantsAbx = /\b(antibiotic|antibiotics)\b/.test(lower);
    const isEligible = (g: GearItem) =>
      (g.uses === undefined || g.uses > 0) &&
      (isFoodOrDrinkItem(g) || isPainkillerItem(g) || isAntibioticItem(g) || Boolean(g.meterDeltas));

    const consumable =
      matchOwnedItemInText(text, actor.gear, isEligible) ??
      (wantsPain
        ? actor.gear.find((g) => isPainkillerItem(g) && (g.uses === undefined || g.uses > 0)) ?? null
        : wantsAbx
          ? actor.gear.find((g) => isAntibioticItem(g) && (g.uses === undefined || g.uses > 0)) ?? null
          : wantsDrink
            ? actor.gear.find((g) => isDrinkItem(g) && (g.uses === undefined || g.uses > 0)) ?? null
            : wantsEat
              ? actor.gear.find((g) => isFoodOrDrinkItem(g) && !isDrinkItem(g) && (g.uses === undefined || g.uses > 0)) ?? null
              : semanticActionIntent === 'consume_supply'
                ? actor.gear.find(isEligible) ?? null
                : null);

    if (consumable) {
      const res = executeConsumableItemEffect({
        actor,
        item: consumable,
        schema: world.schema,
        clockTotalMinutes: world.clock?.totalMinutes ?? 0,
      });
      actor = res.actor;
      consumedItemId = consumable.id;
      skipMicroEvent = true;
      blockObjectiveProgress = true;
      mutated = true;
      extraMinutes += 5;
      deltas.push({
        actorAccountId: actor.accountId,
        actorName: actor.name,
        summary: res.summary,
        itemUsed: consumable.name,
      });
    }
  }

  // 3b. SLEEP / NAP / REST ("i sleep fo 7 hours", "nap 2 hours", "rest for 30 minutes", or Decision Model rest_sleep)
  if (
    !world.combat?.active &&
    (/\b(sleep|nap|doze|slumber|rest)\b/i.test(lower) || semanticActionIntent === 'rest_sleep')
  ) {
    const hrMatch = /\b(?:fo[r]?\s+)?(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b/i.exec(lower);
    const minMatch = /\b(?:fo[r]?\s+)?(\d+)\s*(?:m|min|mins|minute|minutes)\b/i.exec(lower);
    const sleepMins = hrMatch
      ? Math.max(30, Math.min(12 * 60, Math.round(Number(hrMatch[1]) * 60)))
      : minMatch
        ? Math.max(15, Math.min(12 * 60, Math.round(Number(minMatch[1]))))
        : /\b(sleep|slumber)\b/i.test(lower)
          ? 360
          : 60;
    const isFullSleep = /\b(sleep|nap|doze|slumber)\b/i.test(lower) || sleepMins >= 120;
    const curNeeds = ensurePhysiologyNeeds(actor.needs);
    const fatDrop = Math.round(
      isFullSleep
        ? Math.min(curNeeds.fatigue, (sleepMins / 60) * 11)
        : Math.min(curNeeds.fatigue, (sleepMins / 60) * 4)
    );
    const exertDrop = Math.round(Math.min(curNeeds.exertion, (sleepMins / 60) * 45));
    actor = {
      ...actor,
      needs: {
        ...curNeeds,
        fatigue: Math.max(0, Math.round(curNeeds.fatigue - fatDrop)),
        exertion: Math.max(0, Math.round(curNeeds.exertion - exertDrop)),
      },
      energy: Math.min(100, Math.max(0, Math.round(100 - Math.max(0, curNeeds.exertion - exertDrop)))),
    };
    isSleepAction = isFullSleep;
    skipMicroEvent = true;
    blockObjectiveProgress = true;
    mutated = true;
    extraMinutes = Math.max(extraMinutes, sleepMins);
    const durLabel =
      sleepMins >= 60
        ? `${Number((sleepMins / 60).toFixed(1))}h`
        : `${sleepMins}m`;
    deltas.push({
      actorAccountId: actor.accountId,
      actorName: actor.name,
      summary: `${isFullSleep ? 'Slept' : 'Rested'} ${durLabel} (Tiredness -${fatDrop}%, Stamina ${actor.energy}/100).`,
    });
  }

  // 4. WEAR / REMOVE CLOTHING OR TOGGLE FLASHLIGHT ("I put on the fur jacket", "switch on flashlight")
  const wantsWear = /\b(put on|wear|equip|don|zip up|pull on|turn on|switch on|flick on|light my)\b/.test(lower);
  const wantsRemove = /\b(take off|remove|unequip|shed|strip off|turn off|switch off|extinguish)\b/.test(lower);
  if (wantsWear || wantsRemove) {
    const targetItem = matchOwnedItemInText(
      text,
      actor.gear,
      (g) => Boolean(g.clothing) || g.kind === 'light'
    );
    if (targetItem) {
      const shouldToggle =
        (wantsWear && !targetItem.equipped) || (wantsRemove && Boolean(targetItem.equipped));
      if (shouldToggle) {
        const res = toggleEquipItem(actor.gear, targetItem.id);
        if (res.toggledItem) {
          actor.gear = res.gear;
          actor.inventory = res.gear.map((g) => g.name);
          mutated = true;
          extraMinutes += 2;
          deltas.push({
            actorAccountId: actor.accountId,
            actorName: actor.name,
            summary: `${res.nowEquipped ? 'Equipped' : 'Removed'} ${res.toggledItem.name}`,
          });
        }
      }
    }
  }

  // 5. TEAR CLOTHING INTO RAGS ("I tear my hoodie into bandages")
  if (/\b(tear|rip|shred)\b/.test(lower) && /\b(rag|sheet|bandage|strip|cloth)\b/.test(lower)) {
    const garment = matchOwnedItemInText(
      text,
      actor.gear,
      (g) => Boolean(g.clothing && g.clothing.slot !== 'feet' && g.clothing.slot !== 'back')
    );
    if (garment) {
      const torn = tearClothingToRags(actor.gear, garment.id);
      if (torn.createdItem) {
        actor.gear = torn.gear;
        actor.inventory = torn.gear.map((g) => g.name);
        mutated = true;
        extraMinutes += 5;
        deltas.push({
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary: `Tore ${garment.name} into Ripped Sheets`,
          itemUsed: garment.name,
          itemGained: 'Ripped Sheets',
        });
      }
    }
  }

  // 6. CRAFT RECIPE ("I craft a splint", "make sterilized bandage", "boil water", "patch jacket", or scenario customRecipes)
  if (/\b(craft|make|build|fashion|assemble|sterilize|boil|patch|repair)\b/.test(lower)) {
    const matchedRecipe = getAllCraftRecipes(world.schema).find((r) => {
      if (lower.includes(r.name.toLowerCase())) return true;
      if (r.id === 'sterilized-bandage' && /\b(steril|alcohol)\b/.test(lower) && /\b(bandage|rag|sheet)\b/.test(lower)) return true;
      if (r.id === 'makeshift-splint' && /\bsplint\b/.test(lower)) return true;
      if (r.id === 'improvised-prybar' && /\b(prybar|crowbar)\b/.test(lower)) return true;
      if (r.id === 'improvised-torch' && /\btorch\b/.test(lower)) return true;
      if (r.id === 'clean-boiled-water' && /\bboil\b/.test(lower) && /\bwater\b/.test(lower)) return true;
      if (r.id === 'patch-clothing' && /\b(patch|repair|mend)\b/.test(lower) && /\b(jacket|coat|hoodie|jeans|pants|cloth|glove)\b/.test(lower)) return true;
      return false;
    });

    if (matchedRecipe) {
      const node = getPlayerNode(world.campaignMap, actor);
      const res = executeCraftRecipe({
        recipeId: matchedRecipe.id,
        gear: actor.gear,
        skills: actor.skills,
        room: node,
        schema: world.schema,
      });
      if (res.ok) {
        actor.gear = res.gear;
        actor.inventory = res.gear.map((g) => g.name);
        const xpRes = awardSkillXp(
          ensureCharacterSkills(actor.skills, actor.occupation),
          res.xpSkill,
          res.xpGained
        );
        actor.skills = xpRes.skills;
        mutated = true;
        extraMinutes += res.minutesSpent;
        deltas.push({
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary: res.summary,
          ...(res.craftedItem ? { itemGained: res.craftedItem.name } : {}),
        });
      } else if (res.error) {
        warnings.push(`Could not craft ${matchedRecipe.name}: ${res.error}`);
      }
    }
  }

  // 7. INSPECT ROOM / UNCOVER EXITS & PLANTED KEYS ("I inspect the desk", "search for exits", or Decision Model inspect_room)
  if (
    world.campaignMap &&
    (/\b(insp[ei]ct\w*|examin\w*|check the|look around|search the room|search for exits|look for a way out|inv[ei]st[ei]gat\w*)\b/.test(
      lower
    ) ||
      semanticActionIntent === 'inspect_room')
  ) {
    const map = ensureWorldGraph(world.campaignMap, world);
    const node = getPlayerNode(map, actor);
    const features = node?.features ?? [];
    const specific = features.find(
      (f) =>
        !f.inspected &&
        f.name
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .some((w) => w.length >= 4 && lower.includes(w))
    );
    const hasUnchecked = features.some((f) => !f.inspected);
    if (specific || hasUnchecked) {
      const res = inspectRoomFeature({ map, actor, featureId: specific?.id });
      world = { ...world, campaignMap: res.map };
      actor = res.actor;
      const xpRes = awardSkillXp(
        ensureCharacterSkills(actor.skills, actor.occupation),
        'perception',
        res.xpGained
      );
      actor.skills = xpRes.skills;
      mutated = true;
      extraMinutes += res.minutesSpent;
      deltas.push({
        actorAccountId: actor.accountId,
        actorName: actor.name,
        summary: res.summary,
        ...(res.foundKey ? { itemGained: res.foundKey.name } : {}),
      });
    }
  }

  // 7b. SCAVENGE / SEARCH SPECIFIC ROOM SPOT (unified with @search <Spot>, Room Inspector, natural text & Decision Model search_loot)
  if (
    world.campaignMap &&
    !world.combat?.active &&
    (/\b(scaveng\w*|loot\w*|forag\w*|rummag\w*|@search\b|search\s+(?:the\s+|this\s+|for\s+)?)/i.test(
      lower
    ) ||
      semanticActionIntent === 'search_loot')
  ) {
    const map = ensureWorldGraph(world.campaignMap, world);
    const node = getPlayerNode(map, actor);
    const spots = node?.spots ?? [];
    const matchedSpot = spots.find((sp) => {
      const spLow = sp.name.toLowerCase();
      if (lower.includes(spLow)) return true;
      return spLow
        .split(/[^a-z0-9]+/)
        .some((w) => w.length >= 4 && lower.includes(w));
    });
    const isExplicitScavenge =
      semanticActionIntent === 'search_loot' ||
      /\b(scaveng\w*|loot\w*|forag\w*|rummag\w*|@search\b|search.*suppl\w*)\b/i.test(lower);
    if (matchedSpot || isExplicitScavenge) {
      const wantsLuckSurge = /\B--luck\b/i.test(lower) && (actor.fateTokens ?? 0) > 0;
      if (wantsLuckSurge) {
        actor = { ...actor, fateTokens: Math.max(0, (actor.fateTokens ?? 1) - 1) };
      }
      const daylight = getDaylightPhase(world.clock);
      const res = scavengeCurrentRoom({
        map,
        actor,
        participants: params.participants,
        daylight,
        currentMinute: world.clock?.totalMinutes ?? 510,
        schema: world.schema,
        spotNameOrId: matchedSpot?.id,
        luckSurge: wantsLuckSurge,
      });
      const nextFacts = wantsLuckSurge
        ? [
            ...(world.worldFacts ?? []),
            `Day ${world.clock?.day ?? 1}: 🍀 ${actor.name} spent a Fate Token for a stroke of luck while searching ${matchedSpot?.name || 'the area'}.`,
          ].slice(-12)
        : world.worldFacts;
      world = { ...world, campaignMap: res.map, ...(nextFacts ? { worldFacts: nextFacts } : {}) };
      actor = res.actor;
      const xpRes = awardSkillXp(
        ensureCharacterSkills(actor.skills, actor.occupation),
        'scavenging',
        res.xpGained
      );
      actor.skills = xpRes.skills;
      mutated = true;
      extraMinutes += res.minutesSpent;
      deltas.push({
        actorAccountId: actor.accountId,
        actorName: actor.name,
        summary: res.summary,
        ...(res.foundItem ? { itemGained: res.foundItem.name } : {}),
      });
    }
  }

  // 8. UNLOCK SEALED DOOR / EXIT WITH PLANTED KEY ("I unlock the door with the key")
  if (world.campaignMap && /\b(unlock|open the sealed|use .*key|use .*keycard|override the door)\b/.test(lower)) {
    const map = ensureWorldGraph(world.campaignMap, world);
    const node = getPlayerNode(map, actor);
    const lockedExit = (node?.exits ?? []).find((e) => e.discovered && e.locked && !e.unlocked);
    if (lockedExit) {
      const res = unlockRoomExit({ map, actor, toNodeId: lockedExit.toNodeId });
      if (res.ok) {
        world = { ...world, campaignMap: res.map };
        mutated = true;
        extraMinutes += res.minutesSpent;
        deltas.push({
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary: res.summary,
        });
      } else if (res.error) {
        warnings.push(res.error);
      }
    }
  }

  // 9. GROUNDED NPC TRADING & FOLLOWER RECRUITING ("I buy the bandage from Mei", "I sell my crowbar to Carlos", "I hire Samira")
  if (world.npcs && world.npcs.length > 0) {
    const myNodeId = getPlayerNodeId(world.campaignMap, actor);
    const roomNpcs = getNpcsInRoom(world.npcs, myNodeId).filter((n) => n.alive);
    const mentionedNpc =
      roomNpcs.find((n) => {
        const first = n.name.split(/\s+/)[0];
        return (
          new RegExp(`\\b${escapeRx(n.name)}\\b`, 'i').test(text) ||
          (first.length >= 3 && new RegExp(`\\b${escapeRx(first)}\\b`, 'i').test(text))
        );
      }) ?? (roomNpcs.length === 1 ? roomNpcs[0] : undefined);

    if (mentionedNpc && /\b(buy|purchase|acquire)\b/.test(lower)) {
      const stockItem = (mentionedNpc.stock ?? []).find(
        (s) =>
          s.qty > 0 &&
          (lower.includes(s.item.name.toLowerCase()) ||
            s.item.name
              .toLowerCase()
              .split(/[^a-z0-9]+/)
              .some((w) => w.length >= 4 && lower.includes(w)))
      );
      if (stockItem) {
        const res = executeNpcTrade({
          actor,
          npcs: world.npcs,
          npcId: mentionedNpc.id,
          mode: 'buy',
          itemId: stockItem.item.id,
          currency: world.schema?.currency,
          playerNodeId: myNodeId,
        });
        if (res.ok) {
          actor = res.actor;
          world = { ...world, npcs: res.npcs };
          mutated = true;
          extraMinutes += 5;
          deltas.push({
            actorAccountId: actor.accountId,
            actorName: actor.name,
            summary: res.summary,
            itemGained: stockItem.item.name,
          });
        } else if (res.error) {
          warnings.push(res.error);
        }
      }
    } else if (
      mentionedNpc &&
      (/\b(sell|trade away)\b/.test(lower) || /\bpawn\s+(?:my|the|this|a|an)\b/.test(lower))
    ) {
      const owned = matchOwnedItemInText(text, actor.gear, (g) => g.kind !== 'key');
      if (owned) {
        const res = executeNpcTrade({
          actor,
          npcs: world.npcs,
          npcId: mentionedNpc.id,
          mode: 'sell',
          itemId: owned.id,
          currency: world.schema?.currency,
          playerNodeId: myNodeId,
        });
        if (res.ok) {
          actor = res.actor;
          world = { ...world, npcs: res.npcs };
          mutated = true;
          extraMinutes += 5;
          deltas.push({
            actorAccountId: actor.accountId,
            actorName: actor.name,
            summary: res.summary,
            itemUsed: owned.name,
          });
        } else if (res.error) {
          warnings.push(res.error);
        }
      }
    } else if (
      mentionedNpc &&
      /\b(recruit|hire|come with me|follow me|join us|team up with)\b/.test(lower)
    ) {
      const res = recruitOrDismissFollower({
        actor,
        npcs: world.npcs,
        npcId: mentionedNpc.id,
        currency: world.schema?.currency,
        playerNodeId: myNodeId,
      });
      if (res.ok) {
        actor = res.actor;
        world = { ...world, npcs: res.npcs };
        mutated = true;
        extraMinutes += 5;
        deltas.push({
          actorAccountId: actor.accountId,
          actorName: actor.name,
          summary: res.summary,
        });
      } else if (res.error) {
        warnings.push(res.error);
      }
    }
  }

  return {
    actor,
    updatedPeers,
    world,
    deltas,
    extraMinutes,
    mutated,
    warnings,
    ...(blockObjectiveProgress ? { blockObjectiveProgress } : {}),
    ...(consumedItemId ? { consumedItemId } : {}),
    ...(isSleepAction ? { isSleepAction } : {}),
    ...(skipMicroEvent ? { skipMicroEvent } : {}),
  };
}
