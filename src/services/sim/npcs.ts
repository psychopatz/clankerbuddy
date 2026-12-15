import type {
  CampaignMap,
  CampaignNpc,
  CharacterProfile,
  GearItem,
  NpcPersonalityProfile,
  NpcStance,
  NpcStockItem,
  ScenarioCurrency,
  SkillId,
  WorldConfig,
  WorldSchema,
} from '../../types/rpg';
import { resolveWorldRuleset, toCoreGenreKey } from '../rpg/ruleset';
import { ensureCharacterSkills } from './skills';
import { estimateItemBaseValue } from './worldSchema';
import {
  getNpcDisplayNameForActor,
  getNpcMoodForActor,
  getNpcRelationshipForActor,
  getNpcTrustForActor,
  isNpcNameKnownByActor,
} from './socialFeelings';

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).slice(-4)}-${Math.floor(Math.random() * 9999).toString(36)}`;
}

export function trustToStance(trust: number): NpcStance {
  if (trust <= -35) return 'hostile';
  if (trust < 0) return 'wary';
  if (trust >= 30) return 'allied';
  return 'neutral';
}

export function getNpcTrust(npc: CampaignNpc): number {
  if (typeof npc.trust === 'number' && Number.isFinite(npc.trust)) {
    return clamp(Math.round(npc.trust), -100, 100);
  }
  if (npc.stance === 'hostile') return -55;
  if (npc.stance === 'wary') return -15;
  if (npc.stance === 'allied') return 45;
  return 10;
}

export function getNpcsInRoom(
  npcs: CampaignNpc[] | undefined,
  nodeId: string
): CampaignNpc[] {
  if (!npcs || !nodeId) return [];
  return npcs.filter((n) => (n.currentNodeId || n.homeNodeId || n.lastSeenNodeId) === nodeId);
}

export function getFollowersOfAccount(
  npcs: CampaignNpc[] | undefined,
  accountId: string
): CampaignNpc[] {
  if (!npcs || !accountId) return [];
  return npcs.filter((n) => n.alive && n.followingAccountId === accountId);
}

function buildDefaultTraderStock(
  archetype: 'medic' | 'quartermaster' | 'scout',
  schema?: WorldSchema
): NpcStockItem[] {
  const customItems = schema?.customItems ?? [];
  const stock: NpcStockItem[] = [];

  if (customItems.length > 0) {
    const startIdx = archetype === 'medic' ? 0 : archetype === 'quartermaster' ? 2 : 4;
    for (let i = 0; i < Math.min(3, customItems.length); i += 1) {
      const tpl = customItems[(startIdx + i) % customItems.length];
      const cloned: GearItem = {
        ...tpl,
        id: makeUid('npc-item'),
        equipped: false,
        tags: [...(tpl.tags ?? [])],
        ...(tpl.meterDeltas ? { meterDeltas: { ...tpl.meterDeltas } } : {}),
        ...(tpl.nutrition ? { nutrition: { ...tpl.nutrition } } : {}),
      };
      stock.push({
        item: cloned,
        basePrice: estimateItemBaseValue(cloned),
        qty: 2,
        maxQty: 2,
      });
    }
    return stock;
  }

  if (archetype === 'medic') {
    const items: GearItem[] = [
      {
        id: makeUid('shop-sband'),
        name: 'Sterilized Bandage',
        kind: 'medical',
        effect: 'heal',
        medicalAction: 'bandage',
        uses: 2,
        weightKg: 0.15,
        tags: ['medical', 'bandage', 'sterile', 'heal'],
      },
      {
        id: makeUid('shop-alc'),
        name: 'Antiseptic Bottle',
        kind: 'medical',
        effect: 'heal',
        medicalAction: 'disinfect',
        uses: 3,
        weightKg: 0.3,
        tags: ['medical', 'alcohol', 'disinfect', 'craft'],
      },
      {
        id: makeUid('shop-suture'),
        name: 'Suture Kit',
        kind: 'medical',
        effect: 'heal',
        medicalAction: 'stitch',
        uses: 2,
        weightKg: 0.1,
        tags: ['medical', 'stitch', 'suture'],
      },
      {
        id: makeUid('shop-water'),
        name: 'Clean Bottled Water',
        kind: 'water',
        effect: 'utility',
        uses: 2,
        weightKg: 0.5,
        nutrition: { hungerDelta: 0, thirstDelta: -42 },
        tags: ['water', 'drink'],
      },
    ];
    return items.map((item, idx) => ({
      item,
      basePrice: estimateItemBaseValue(item),
      qty: idx < 2 ? 3 : 2,
      maxQty: idx < 2 ? 3 : 2,
    }));
  }

  if (archetype === 'quartermaster') {
    const items: GearItem[] = [
      {
        id: makeUid('shop-fur'),
        name: 'Heavy Fur Jacket',
        kind: 'clothing',
        effect: 'utility',
        weightKg: 2.1,
        condition: 100,
        equipped: false,
        clothing: {
          slot: 'torso',
          covers: [
            'Neck',
            'Torso_Upper',
            'Torso_Lower',
            'UpperArm_L',
            'UpperArm_R',
            'ForeArm_L',
            'ForeArm_R',
          ],
          insulation: 88,
          waterproof: 58,
          protection: 42,
        },
        tags: ['clothing', 'jacket', 'fur', 'warm'],
      },
      {
        id: makeUid('shop-crow'),
        name: 'Steel Crowbar',
        kind: 'weapon',
        effect: 'boost',
        bonus: 1,
        weightKg: 2.0,
        condition: 100,
        tags: ['crowbar', 'pry', 'weapon', 'tool'],
      },
      {
        id: makeUid('shop-flash'),
        name: 'Duty Flashlight',
        kind: 'light',
        effect: 'utility',
        weightKg: 0.4,
        condition: 100,
        equipped: false,
        lightMinutes: 180,
        tags: ['flashlight', 'light', 'tool'],
      },
      {
        id: makeUid('shop-beans'),
        name: 'Canned Rations',
        kind: 'food',
        effect: 'utility',
        uses: 2,
        weightKg: 0.45,
        nutrition: { hungerDelta: -36, thirstDelta: -4 },
        tags: ['food', 'canned', 'rations'],
      },
    ];
    return items.map((item) => ({
      item,
      basePrice: estimateItemBaseValue(item),
      qty: item.kind === 'food' ? 3 : 1,
      maxQty: item.kind === 'food' ? 3 : 1,
    }));
  }

  // Scout / guide light barter pack
  const items: GearItem[] = [
    {
      id: makeUid('shop-jerky'),
      name: 'Trail Jerky',
      kind: 'food',
      effect: 'utility',
      uses: 2,
      weightKg: 0.2,
      nutrition: { hungerDelta: -28, thirstDelta: 6 },
      tags: ['food', 'jerky'],
    },
    {
      id: makeUid('shop-tape'),
      name: 'Duct Tape',
      kind: 'material',
      effect: 'utility',
      uses: 2,
      weightKg: 0.25,
      tags: ['tape', 'craft', 'material'],
    },
  ];
  return items.map((item) => ({
    item,
    basePrice: estimateItemBaseValue(item),
    qty: 2,
    maxQty: 2,
  }));
}

/**
 * Deterministically seeds 2-3 grounded, room-bound resident NPCs & traders onto non-boss rooms
 * when a campaign initializes, respecting world genre and `schema.customItems`.
 */
export function seedWorldNpcs(
  world: Pick<
    WorldConfig,
    'title' | 'setting' | 'location' | 'sceneThreat' | 'ruleset' | 'schema' | 'clock'
  >,
  map: CampaignMap,
  hostAccountId?: string
): CampaignNpc[] {
  if (!map || map.nodes.length === 0) return [];
  const coreGenre = toCoreGenreKey(resolveWorldRuleset(world).genre);
  const nowMin = world.clock?.totalMinutes ?? 510;
  const schema = world.schema;

  const startNode = map.nodes[0];
  const campNode =
    map.nodes.find((n) => n.kind === 'camp') ??
    map.nodes.find((n) => n.layer >= 2 && n.kind !== 'boss') ??
    map.nodes[Math.min(2, map.nodes.length - 1)];
  const midNode =
    map.nodes.find((n) => n.layer === 1 && n.kind === 'loot') ??
    map.nodes.find((n) => n.layer === 1) ??
    startNode;

  // Prefer scenario-authored friendly/neutral inhabitants (including starting companions like Wife/Partner/Bodyguard!)
  const schemaFriendlies = (schema?.inhabitants ?? []).filter(
    (inh) => inh.faction === 'friendly' || inh.faction === 'neutral'
  );
  if (schemaFriendlies.length > 0) {
    const nonBossNodes = map.nodes.filter((n) => n.kind !== 'boss');
    const placementNodes = nonBossNodes.length > 0 ? nonBossNodes : map.nodes;

    return schemaFriendlies.map((inh, idx) => {
      const startsWith = Boolean(inh.startsWithPlayer);
      const homeNode = startsWith
        ? startNode
        : placementNodes[(idx + 1) % placementNodes.length] ?? startNode;
      const rel = inh.initialRelationship;
      const baseTrust =
        rel === 'spouse'
          ? 85
          : rel === 'partner'
            ? 75
            : rel === 'friend'
              ? 55
              : rel === 'acquaintance'
                ? 30
                : inh.faction === 'friendly'
                  ? 22
                  : 10;
      const stage =
        rel === 'spouse'
          ? 'married'
          : rel === 'partner'
            ? 'partner'
            : rel === 'friend'
              ? 'friend'
              : rel === 'acquaintance'
                ? 'acquaintance'
                : 'stranger';
      const isMedic = /med|doc|nurse|heal|surg/i.test(`${inh.role} ${inh.description}`);
      const isTrader = /trad|pawn|shop|merch|vendor|quarter/i.test(`${inh.role} ${inh.description}`);
      const stockArchetype = isMedic ? 'medic' : isTrader ? 'quartermaster' : 'scout';

      return {
        id: inh.id || `npc-schema-${idx}`,
        name: inh.name,
        role: inh.relationLabel || inh.role || (inh.faction === 'friendly' ? 'Companion' : 'Survivor'),
        relationLabel: inh.relationLabel,
        personality: inh.description,
        stance: inh.faction === 'friendly' || startsWith ? 'allied' : 'neutral',
        trust: baseTrust,
        relationshipStage: stage,
        alive: true,
        homeNodeId: homeNode.id,
        currentNodeId: homeNode.id,
        lastSeenNodeId: homeNode.id,
        isTrader: isTrader || isMedic,
        wallet: isTrader ? 120 : 60,
        maxWallet: isTrader ? 120 : 60,
        wantedTags: inh.likes && inh.likes.length > 0 ? inh.likes : ['food', 'water', 'medical'],
        stock: isTrader || isMedic ? buildDefaultTraderStock(stockArchetype, schema) : [],
        lastRestockMinute: nowMin,
        followingAccountId: startsWith ? (hostAccountId || '__host__') : null,
        recruitCost: startsWith ? 0 : 30,
        health: 100,
        bleeding: false,
        pack: [],
        speed: inh.speed,
        schedule: inh.schedule,
        likes: inh.likes,
        dislikes: inh.dislikes,
        traits: inh.traits,
        flaw: inh.flaw,
        skills: inh.skills,
        capabilities: inh.capabilities,
        personalityProfile: inh.personalityProfile,
        ...(startsWith && hostAccountId
          ? {
              metByAccount: { [hostAccountId]: true },
              nameKnownByAccount: { [hostAccountId]: true },
              secretsKnownByAccount: rel === 'spouse' || rel === 'partner' ? { [hostAccountId]: true } : undefined,
              trustByAccount: { [hostAccountId]: baseTrust },
              relByAccount: {
                [hostAccountId]: {
                  trust: baseTrust,
                  warmth: rel === 'spouse' ? 90 : rel === 'partner' ? 82 : 60,
                  respect: rel === 'spouse' ? 80 : 65,
                  tension: 0,
                  phase: rel === 'spouse' || rel === 'partner' ? 'close_bond' : 'open_rapport',
                  interactionCount: 5,
                },
              },
            }
          : {}),
      };
    });
  }

  const rosters: Record<
    string,
    {
      medic: { name: string; role: string; gender: 'female' | 'male'; personality: string };
      quartermaster: { name: string; role: string; gender: 'female' | 'male'; personality: string };
      scout: { name: string; role: string; gender: 'female' | 'male'; personality: string };
    }
  > = {
    scifi: {
      medic: {
        name: 'Dr. Mei Lin',
        role: 'Field Bio-Tech',
        gender: 'female',
        personality: 'Precise, calm, trades med-stims for salvage.',
      },
      quartermaster: {
        name: 'Carlos Vega',
        role: 'Salvage Quartermaster',
        gender: 'male',
        personality: 'Blunt ex-dockworker who respects fair deals.',
      },
      scout: {
        name: 'Nadia Park',
        role: 'Transit Runner',
        gender: 'female',
        personality: 'Quick-witted local guide willing to team up.',
      },
    },
    fantasy: {
      medic: {
        name: 'Sister Maren',
        role: 'Wandering Apothecary',
        gender: 'female',
        personality: 'Quiet herbalist who trades salves and tonics.',
      },
      quartermaster: {
        name: 'Bramwell',
        role: 'Caravan Peddler',
        gender: 'male',
        personality: 'Weary tinker hauling cloaks, blades, and lanterns.',
      },
      scout: {
        name: 'Kestrel',
        role: 'Road Scout',
        gender: 'female',
        personality: 'Sharp-eyed tracker who knows the local alleys.',
      },
    },
    horror: {
      medic: {
        name: 'Nurse Clara',
        role: 'Clinic Caretaker',
        gender: 'female',
        personality: 'Guarded but compassionate toward injured strangers.',
      },
      quartermaster: {
        name: 'Arthur Hale',
        role: 'Watchman',
        gender: 'male',
        personality: 'Suspicious loner hoarding oil lamps and heavy coats.',
      },
      scout: {
        name: 'Jules Mercer',
        role: 'Night Courier',
        gender: 'male',
        personality: 'Nervous runner who prefers not to walk alone.',
      },
    },
    survival: {
      medic: {
        name: 'Mei Santos',
        role: 'Field Medic & Trader',
        gender: 'female',
        personality: 'Resourceful triage nurse trading bandages and clean water.',
      },
      quartermaster: {
        name: 'Carlos Reyes',
        role: 'Hardware Scavenger',
        gender: 'male',
        personality: 'Practical mechanic with coats, tools, and dry rations.',
      },
      scout: {
        name: 'Samira Cho',
        role: 'District Scout',
        gender: 'female',
        personality: 'Observant survivor looking for reliable partners.',
      },
    },
  };

  const pack = rosters[coreGenre] ?? rosters.survival;

  return [
    {
      id: 'npc-resident-medic',
      name: pack.medic.name,
      role: pack.medic.role,
      gender: pack.medic.gender,
      personality: pack.medic.personality,
      stance: 'neutral',
      trust: 12,
      alive: true,
      homeNodeId: campNode.id,
      currentNodeId: campNode.id,
      lastSeenNodeId: campNode.id,
      isTrader: true,
      wallet: 95,
      maxWallet: 95,
      wantedTags: ['food', 'water', 'material', 'alcohol'],
      stock: buildDefaultTraderStock('medic', schema),
      lastRestockMinute: nowMin,
      followingAccountId: null,
      recruitCost: 35,
      health: 100,
      bleeding: false,
      pack: [],
    },
    {
      id: 'npc-resident-quartermaster',
      name: pack.quartermaster.name,
      role: pack.quartermaster.role,
      gender: pack.quartermaster.gender,
      personality: pack.quartermaster.personality,
      stance: 'neutral',
      trust: 8,
      alive: true,
      homeNodeId: midNode.id,
      currentNodeId: midNode.id,
      lastSeenNodeId: midNode.id,
      isTrader: true,
      wallet: 120,
      maxWallet: 120,
      wantedTags: ['medical', 'tool', 'weapon', 'material'],
      stock: buildDefaultTraderStock('quartermaster', schema),
      lastRestockMinute: nowMin,
      followingAccountId: null,
      recruitCost: 45,
      health: 100,
      bleeding: false,
      pack: [],
    },
    {
      id: 'npc-resident-scout',
      name: pack.scout.name,
      role: pack.scout.role,
      gender: pack.scout.gender,
      personality: pack.scout.personality,
      stance: 'neutral',
      trust: 18,
      alive: true,
      homeNodeId: startNode.id,
      currentNodeId: startNode.id,
      lastSeenNodeId: startNode.id,
      isTrader: true,
      wallet: 55,
      maxWallet: 55,
      wantedTags: ['food', 'water', 'medical', 'light'],
      stock: buildDefaultTraderStock('scout', schema),
      lastRestockMinute: nowMin,
      followingAccountId: null,
      recruitCost: 25,
      health: 100,
      bleeding: false,
      pack: [],
    },
  ];
}

/**
 * Dynamic trust & Persuasion-scaled trade pricing (zero hallucination).
 * Buying gets cheaper at high trust/Persuasion; selling pays +25% bonus if item matches `wantedTags`.
 */
export function computeNpcTradePrice(params: {
  basePrice: number;
  trust: number;
  persuasionLevel: number;
  mode: 'buy' | 'sell';
  matchesWanted?: boolean;
}): number {
  const trustFactor = clamp(1 - params.trust / 250, 0.72, 1.35);
  const persDiscount = clamp(1 - params.persuasionLevel * 0.05, 0.75, 1.0);

  if (params.mode === 'buy') {
    return Math.max(1, Math.round(params.basePrice * trustFactor * persDiscount));
  }
  const wantedMult = params.matchesWanted ? 1.25 : 0.65;
  const sellTrustBonus = clamp(1 + params.trust / 300, 0.75, 1.25);
  const persBonus = 1 + params.persuasionLevel * 0.04;
  return Math.max(1, Math.round(params.basePrice * wantedMult * sellTrustBonus * persBonus));
}

export interface NpcTradeResult {
  ok: boolean;
  actor: CharacterProfile;
  npcs: CampaignNpc[];
  price: number;
  summary: string;
  error?: string;
}

export function executeNpcTrade(params: {
  actor: CharacterProfile;
  npcs: CampaignNpc[];
  npcId: string;
  mode: 'buy' | 'sell';
  itemId: string;
  currency?: ScenarioCurrency;
  playerNodeId: string;
}): NpcTradeResult {
  const sym = params.currency?.symbol || '$';
  const barterOnly = Boolean(params.currency?.barterOnly);
  const npcIdx = params.npcs.findIndex((n) => n.id === params.npcId);
  if (npcIdx < 0) {
    return { ok: false, actor: params.actor, npcs: params.npcs, price: 0, summary: '', error: 'NPC not found.' };
  }
  const npc = params.npcs[npcIdx];
  const npcNode = npc.currentNodeId || npc.homeNodeId || npc.lastSeenNodeId;
  if (!npc.alive || npcNode !== params.playerNodeId) {
    return {
      ok: false,
      actor: params.actor,
      npcs: params.npcs,
      price: 0,
      summary: '',
      error: `${npc.name} is not in your current room.`,
    };
  }
  if (npc.stance === 'hostile') {
    return {
      ok: false,
      actor: params.actor,
      npcs: params.npcs,
      price: 0,
      summary: '',
      error: `${npc.name} is hostile and refuses to trade.`,
    };
  }

  const trust = getNpcTrust(npc);
  const persLv = ensureCharacterSkills(params.actor.skills, params.actor.occupation).persuasion.level;
  const actorWallet = params.actor.wallet ?? (params.currency?.startingBalance ?? 40);
  const npcWallet = npc.wallet ?? 80;

  if (params.mode === 'buy') {
    const stockList = [...(npc.stock ?? [])];
    const sIdx = stockList.findIndex((s) => s.item.id === params.itemId && s.qty > 0);
    if (sIdx < 0) {
      return { ok: false, actor: params.actor, npcs: params.npcs, price: 0, summary: '', error: 'Item out of stock.' };
    }
    const entry = stockList[sIdx];
    if (entry.minTrust !== undefined && trust < entry.minTrust) {
      return {
        ok: false,
        actor: params.actor,
        npcs: params.npcs,
        price: 0,
        summary: '',
        error: `${npc.name} requires Trust ${entry.minTrust}+ for ${entry.item.name}.`,
      };
    }

    const price = barterOnly
      ? 0
      : computeNpcTradePrice({
          basePrice: entry.basePrice,
          trust,
          persuasionLevel: persLv,
          mode: 'buy',
        });

    if (!barterOnly && actorWallet < price) {
      return {
        ok: false,
        actor: params.actor,
        npcs: params.npcs,
        price,
        summary: '',
        error: `Not enough ${params.currency?.name || 'funds'} (need ${sym}${price}, have ${sym}${actorWallet}).`,
      };
    }

    const purchased: GearItem = {
      ...entry.item,
      id: makeUid('bought'),
      equipped: false,
      tags: [...(entry.item.tags ?? [])],
    };
    stockList[sIdx] = { ...entry, qty: entry.qty - 1 };

    const nextTrust = clamp(trust + 4, -100, 100);
    const updatedNpc: CampaignNpc = {
      ...npc,
      wallet: npcWallet + price,
      stock: stockList,
      trust: nextTrust,
      stance: trustToStance(nextTrust),
    };
    const nextGear = [...params.actor.gear, purchased];
    const updatedActor: CharacterProfile = {
      ...params.actor,
      wallet: actorWallet - price,
      gear: nextGear,
      inventory: nextGear.map((g) => g.name),
    };
    const nextNpcs = params.npcs.map((n, i) => (i === npcIdx ? updatedNpc : n));

    return {
      ok: true,
      actor: updatedActor,
      npcs: nextNpcs,
      price,
      summary: barterOnly
        ? `Traded with ${npc.name} for ${purchased.name}.`
        : `Bought ${purchased.name} from ${npc.name} for ${sym}${price}.`,
    };
  }

  // SELL mode
  const gIdx = params.actor.gear.findIndex((g) => g.id === params.itemId);
  if (gIdx < 0) {
    return { ok: false, actor: params.actor, npcs: params.npcs, price: 0, summary: '', error: 'Item not in pack.' };
  }
  const sold = params.actor.gear[gIdx];
  if (sold.kind === 'key') {
    return {
      ok: false,
      actor: params.actor,
      npcs: params.npcs,
      price: 0,
      summary: '',
      error: 'Cannot sell puzzle/access keys.',
    };
  }

  const wanted = npc.wantedTags ?? [];
  const matchesWanted = sold.tags.some((t) =>
    wanted.some((w) => t.toLowerCase().includes(w.toLowerCase()))
  );
  const baseVal = estimateItemBaseValue(sold);
  const price = barterOnly
    ? 0
    : computeNpcTradePrice({
        basePrice: baseVal,
        trust,
        persuasionLevel: persLv,
        mode: 'sell',
        matchesWanted,
      });

  if (!barterOnly && npcWallet < price) {
    return {
      ok: false,
      actor: params.actor,
      npcs: params.npcs,
      price,
      summary: '',
      error: `${npc.name} only has ${sym}${npcWallet} left on hand.`,
    };
  }

  const nextGear = params.actor.gear.filter((_, i) => i !== gIdx);
  const nextTrust = clamp(trust + (matchesWanted ? 6 : 3), -100, 100);
  const nextStock = [...(npc.stock ?? [])];
  const existingStockIdx = nextStock.findIndex(
    (s) => s.item.name.toLowerCase() === sold.name.toLowerCase()
  );
  if (existingStockIdx >= 0) {
    nextStock[existingStockIdx] = {
      ...nextStock[existingStockIdx],
      qty: nextStock[existingStockIdx].qty + 1,
    };
  } else {
    nextStock.push({
      item: { ...sold, equipped: false },
      basePrice: baseVal,
      qty: 1,
      maxQty: 1,
    });
  }

  const updatedNpc: CampaignNpc = {
    ...npc,
    wallet: Math.max(0, npcWallet - price),
    stock: nextStock,
    trust: nextTrust,
    stance: trustToStance(nextTrust),
  };
  const updatedActor: CharacterProfile = {
    ...params.actor,
    wallet: actorWallet + price,
    gear: nextGear,
    inventory: nextGear.map((g) => g.name),
  };
  const nextNpcs = params.npcs.map((n, i) => (i === npcIdx ? updatedNpc : n));

  return {
    ok: true,
    actor: updatedActor,
    npcs: nextNpcs,
    price,
    summary: barterOnly
      ? `Gave ${sold.name} to ${npc.name} (+Trust).`
      : `Sold ${sold.name} to ${npc.name} for ${sym}${price}${matchesWanted ? ' (wanted bonus!)' : ''}.`,
  };
}

export function recruitOrDismissFollower(params: {
  actor: CharacterProfile;
  npcs: CampaignNpc[];
  npcId: string;
  dismiss?: boolean;
  currency?: ScenarioCurrency;
  playerNodeId: string;
}): {
  ok: boolean;
  actor: CharacterProfile;
  npcs: CampaignNpc[];
  summary: string;
  error?: string;
} {
  const idx = params.npcs.findIndex((n) => n.id === params.npcId);
  if (idx < 0) {
    return { ok: false, actor: params.actor, npcs: params.npcs, summary: '', error: 'NPC not found.' };
  }
  const npc = params.npcs[idx];
  const npcNode = npc.currentNodeId || npc.homeNodeId || npc.lastSeenNodeId;
  if (!npc.alive || npcNode !== params.playerNodeId) {
    return {
      ok: false,
      actor: params.actor,
      npcs: params.npcs,
      summary: '',
      error: `${npc.name} is not in your room.`,
    };
  }

  if (params.dismiss || npc.followingAccountId === params.actor.accountId) {
    const nextNpcs = params.npcs.map((n, i) =>
      i === idx ? { ...n, followingAccountId: null } : n
    );
    return {
      ok: true,
      actor: params.actor,
      npcs: nextNpcs,
      summary: `${npc.name} parted ways and stayed at this location.`,
    };
  }

  if (npc.stance === 'hostile') {
    return {
      ok: false,
      actor: params.actor,
      npcs: params.npcs,
      summary: '',
      error: `${npc.name} is hostile and will not join you.`,
    };
  }

  const trust = getNpcTrust(npc);
  const sym = params.currency?.symbol || '$';
  const barterOnly = Boolean(params.currency?.barterOnly);
  const cost = trust >= 25 || barterOnly ? 0 : npc.recruitCost ?? 30;
  const wallet = params.actor.wallet ?? (params.currency?.startingBalance ?? 40);

  if (cost > 0 && wallet < cost) {
    return {
      ok: false,
      actor: params.actor,
      npcs: params.npcs,
      summary: '',
      error: `${npc.name} asks ${sym}${cost} (or Trust 25+) to travel with you.`,
    };
  }

  const nextTrust = clamp(trust + 10, -100, 100);
  const updatedNpc: CampaignNpc = {
    ...npc,
    followingAccountId: params.actor.accountId,
    wallet: (npc.wallet ?? 50) + cost,
    trust: nextTrust,
    stance: trustToStance(nextTrust),
  };
  const updatedActor: CharacterProfile = {
    ...params.actor,
    wallet: wallet - cost,
  };
  const nextNpcs = params.npcs.map((n, i) => (i === idx ? updatedNpc : n));

  return {
    ok: true,
    actor: updatedActor,
    npcs: nextNpcs,
    summary:
      cost > 0
        ? `Hired ${npc.name} (${sym}${cost}) — now following you (+1 Co-Op Flanking)!`
        : `${npc.name} joined your group — now following you (+1 Co-Op Flanking)!`,
  };
}

export function moveFollowersWithLeader(
  npcs: CampaignNpc[] | undefined,
  leaderAccountId: string,
  toNodeId: string
): CampaignNpc[] | undefined {
  if (!npcs || npcs.length === 0) return npcs;
  let changed = false;
  const next = npcs.map((n) => {
    if (n.alive && n.followingAccountId === leaderAccountId) {
      changed = true;
      return { ...n, currentNodeId: toNodeId, lastSeenNodeId: toNodeId };
    }
    return n;
  });
  return changed ? next : npcs;
}

export function healFollowerNpc(params: {
  actor: CharacterProfile;
  npcs: CampaignNpc[];
  npcId: string;
  playerNodeId: string;
}): {
  ok: boolean;
  actor: CharacterProfile;
  npcs: CampaignNpc[];
  summary: string;
  error?: string;
} {
  const idx = params.npcs.findIndex((n) => n.id === params.npcId);
  if (idx < 0) {
    return { ok: false, actor: params.actor, npcs: params.npcs, summary: '', error: 'NPC not found.' };
  }
  const npc = params.npcs[idx];
  const npcNode = npc.currentNodeId || npc.homeNodeId || npc.lastSeenNodeId;
  if (!npc.alive || npcNode !== params.playerNodeId) {
    return { ok: false, actor: params.actor, npcs: params.npcs, summary: '', error: `${npc.name} is not here.` };
  }
  if ((npc.health ?? 100) >= 95 && !npc.bleeding) {
    return { ok: false, actor: params.actor, npcs: params.npcs, summary: '', error: `${npc.name} is already healthy.` };
  }

  const bandage = params.actor.gear.find(
    (g) =>
      (g.uses === undefined || g.uses > 0) &&
      (g.medicalAction === 'bandage' || /\b(bandage|rag|sheet|gauze)\b/i.test(`${g.name} ${g.tags.join(' ')}`))
  );
  if (!bandage) {
    return { ok: false, actor: params.actor, npcs: params.npcs, summary: '', error: 'You need a bandage or ripped sheet.' };
  }

  const nextGear = params.actor.gear
    .map((g) => (g.id === bandage.id && g.uses !== undefined ? { ...g, uses: Math.max(0, g.uses - 1) } : g))
    .filter((g) => g.uses === undefined || g.uses > 0);
  const nextTrust = clamp(getNpcTrust(npc) + 14, -100, 100);
  const updatedNpc: CampaignNpc = {
    ...npc,
    health: Math.min(100, (npc.health ?? 60) + 35),
    bleeding: false,
    trust: nextTrust,
    stance: trustToStance(nextTrust),
  };
  const updatedActor: CharacterProfile = {
    ...params.actor,
    gear: nextGear,
    inventory: nextGear.map((g) => g.name),
  };

  return {
    ok: true,
    actor: updatedActor,
    npcs: params.npcs.map((n, i) => (i === idx ? updatedNpc : n)),
    summary: `Bandaged ${npc.name} using ${bandage.name} (+35% health, +14 Trust).`,
  };
}

/**
 * Slowly refreshes trader stock and wallets every 24 simulated hours (1440 min).
 */
export function restockNpcsOverMinutes(
  npcs: CampaignNpc[] | undefined,
  currentMinute: number
): CampaignNpc[] | undefined {
  if (!npcs || npcs.length === 0) return npcs;
  let changed = false;
  const next = npcs.map((n) => {
    if (!n.alive || !n.isTrader) return n;
    const last = n.lastRestockMinute ?? 0;
    if (currentMinute - last < 1440) return n;
    changed = true;
    const maxW = n.maxWallet ?? 90;
    const curWallet = n.wallet ?? 0;
    const nextWallet =
      curWallet >= maxW ? curWallet : Math.min(maxW, curWallet + Math.round(maxW * 0.5));
    const nextStock = (n.stock ?? []).map((s) => ({
      ...s,
      qty: Math.min(s.maxQty, s.qty + 1),
    }));
    return {
      ...n,
      wallet: nextWallet,
      stock: nextStock,
      lastRestockMinute: currentMinute,
    };
  });
  return changed ? next : npcs;
}

/**
 * Applies Engine-Law-clamped `NPC_TRUST: Name | +/-N | note` mutations from DIRECTOR:.
 * Automatically dismisses a follower if their trust drops below 0.
 */
export function appendNpcMemoryEntry(
  memory: string[] | undefined,
  entry: string,
  cap = 3
): string[] {
  const clean = entry.replace(/\s+/g, ' ').trim().slice(0, 64);
  if (!clean) return memory ?? [];
  const next = [...(memory ?? [])].filter(
    (m) => m.toLowerCase() !== clean.toLowerCase()
  );
  next.push(clean);
  return next.slice(-cap);
}

export function recordNpcMemory(
  npcs: CampaignNpc[] | undefined,
  npcNameOrId: string,
  entry: string
): CampaignNpc[] {
  if (!npcs || npcs.length === 0 || !npcNameOrId.trim() || !entry.trim()) {
    return npcs ?? [];
  }
  const key = npcNameOrId.trim().toLowerCase();
  return npcs.map((n) => {
    if (
      n.id.toLowerCase() === key ||
      n.name.trim().toLowerCase() === key ||
      n.name.trim().toLowerCase().includes(key)
    ) {
      return { ...n, memory: appendNpcMemoryEntry(n.memory, entry, 3) };
    }
    return n;
  });
}

export function adjustNpcTrustByName(
  npcs: CampaignNpc[] | undefined,
  npcName: string,
  delta: number,
  note?: string,
  activeNodeId?: string
): CampaignNpc[] {
  const list = [...(npcs ?? [])];
  const key = npcName.trim().toLowerCase();
  const idx = list.findIndex(
    (n) => n.name.trim().toLowerCase() === key || n.name.trim().toLowerCase().includes(key)
  );
  const clampedDelta = clamp(Math.round(delta), -30, 30);

  if (idx >= 0) {
    const prev = list[idx];
    const nextTrust = clamp(getNpcTrust(prev) + clampedDelta, -100, 100);
    const lostFollower = nextTrust < 0 && Boolean(prev.followingAccountId);
    const cleanNote = note
      ? note
          .replace(/\s*;\s*[a-z][a-z0-9_]*\s*:\s*-?\d+(?:\.\d+)?(?:\/\d+)?/gi, '')
          .replace(/\s+/g, ' ')
          .trim()
      : undefined;
    list[idx] = {
      ...prev,
      trust: nextTrust,
      stance: trustToStance(nextTrust),
      ...(lostFollower ? { followingAccountId: null } : {}),
      ...(cleanNote ? { note: cleanNote, memory: appendNpcMemoryEntry(prev.memory, cleanNote, 3) } : {}),
      ...(activeNodeId ? { lastSeenNodeId: activeNodeId } : {}),
    };
    return list;
  }

  return list;
}

/**
 * Ultra-compact 1-line-per-present-NPC summary for `LIVE WORLD TRUTH` (~25 tokens each).
 * Unvisited NPCs in other rooms cost 0 tokens!
 */
export function formatRoomNpcsForPrompt(
  npcs: CampaignNpc[] | undefined,
  nodeId: string,
  currency?: ScenarioCurrency,
  roomPlayers?: CharacterProfile[]
): string[] {
  const here = getNpcsInRoom(npcs, nodeId).filter((n) => n.alive);
  if (here.length === 0) return [];
  const sym = currency?.symbol || '$';
  const primaryAccountId = roomPlayers?.[0]?.accountId;
  return here.map((n) => {
    const trust = getNpcTrust(n);
    const nameKnown = primaryAccountId ? isNpcNameKnownByActor(n, primaryAccountId) : true;
    const displayName = primaryAccountId ? getNpcDisplayNameForActor(n, primaryAccountId) : n.name;
    const rel = getNpcRelationshipForActor(n, primaryAccountId);
    const relTag = ` | ${rel.phase.replace('_', ' ')} W:${rel.warmth} R:${rel.respect} Ten:${rel.tension}`;
    const hiddenNameHint = !nameKnown
      ? ' [NAME NOT YET SHARED — refer by role/appearance, NOT by name unless asked]'
      : '';
    const genderTag = n.gender === 'female' ? 'F, ' : n.gender === 'male' ? 'M, ' : n.gender === 'nonbinary' ? 'NB, ' : '';
    const followTag = n.followingAccountId ? ' [FOLLOWER]' : '';
    const moodTag =
      n.mood && n.mood.mood !== 'calm'
        ? `, Mood: ${n.mood.mood.toUpperCase()}${n.mood.reason ? ` (${n.mood.reason})` : ''}`
        : '';
    const perPlayerTag =
      roomPlayers && roomPlayers.length >= 2 && n.trustByAccount
        ? ` | toward players: ${roomPlayers
            .map((p) => {
              const pt = n.trustByAccount?.[p.accountId] ?? trust;
              const pm = n.moodByAccount?.[p.accountId]?.mood;
              return `${p.name}=${pt >= 0 ? `+${pt}` : pt}${pm && pm !== 'calm' ? `/${pm}` : ''}`;
            })
            .join(', ')}`
        : '';
    const stockSummary = (n.stock ?? [])
      .filter((s) => s.qty > 0)
      .slice(0, 3)
      .map((s) => `${s.item.name}(${currency?.barterOnly ? 'barter' : `${sym}${s.basePrice}`})`)
      .join(', ');
    const wanted = (n.wantedTags ?? []).slice(0, 3).join('/');
    const memSummary = (n.memory ?? []).slice(-3).join('; ');
    const prof = resolveNpcProfile(n);
    const topSkills = Object.entries(prof.skills)
      .filter(([, lv]) => (lv ?? 0) >= 2)
      .slice(0, 2)
      .map(([sk, lv]) => `${sk} Lv${lv}`)
      .join(', ');
    const voiceTag = ` | Voice: ${prof.personalityProfile.temperament}, ${prof.personalityProfile.speechStyle}`;
    const traitTag =
      prof.traits.length > 0 ? ` | Traits: ${prof.traits.slice(0, 2).join(', ')}` : '';
    const skillTag = topSkills ? ` | Skills: ${topSkills}` : '';
    const visibleWares = (n.stock ?? [])
      .filter((s) => s.qty > 0)
      .slice(0, 3)
      .map((s) => s.item.name.toLowerCase())
      .join(', ');
    const visibleBits = [
      n.note ? n.note.toLowerCase() : '',
      visibleWares ? `carrying ${visibleWares}` : '',
      n.mood && n.mood.mood !== 'calm' ? `looking ${n.mood.mood}` : '',
    ].filter(Boolean);
    const visibleCue = visibleBits.length > 0 ? ` | Visible: ${visibleBits.join('; ')}` : '';
    const driveTag = ` | Drive: ${prof.personalityProfile.motivation} (Line: ${prof.personalityProfile.moralLine})`;
    return `  NPC: ${displayName}${hiddenNameHint} (${genderTag}${n.role}${followTag}, ${n.stance.toUpperCase()} ${trust >= 0 ? `+${trust}` : trust}${moodTag}${
      !currency?.barterOnly && n.wallet !== undefined ? `, ${sym}${n.wallet}` : ''
    })${relTag}${visibleCue}${voiceTag}${traitTag}${skillTag}${driveTag}${perPlayerTag}${stockSummary ? ` sells: ${stockSummary}` : ''}${wanted ? ` | buys: ${wanted}` : ''}${
      memSummary ? ` | remembers: ${memSummary}` : ''
    }`;
  });
}

export interface ResolvedNpcProfile {
  traits: string[];
  flaw: string;
  skills: Partial<Record<SkillId, number>>;
  capabilities: string[];
  personalityProfile: NpcPersonalityProfile;
}

/**
 * Resolves explicit scenario-authored NPC depth fields OR derives grounded role-based defaults
 * so every NPC (authored or procedural) has coherent traits, capabilities, skills, and voice.
 */
export function resolveNpcProfile(npc: CampaignNpc): ResolvedNpcProfile {
  const hay = `${npc.role} ${npc.personality ?? ''}`.toLowerCase();
  const isMedic = /\b(medic|doctor|nurse|apothecary|healer|surgeon|bio-?tech|herbalist)\b/.test(hay);
  const isMechanic = /\b(mechanic|quartermaster|tinker|peddler|engineer|smith|hardware|trader|pawn)\b/.test(hay);
  const isGuard = /\b(guard|deputy|cop|soldier|mercenary|security|hunter|ranger)\b/.test(hay);

  const defaultSkills: Partial<Record<SkillId, number>> = isMedic
    ? { firstAid: 3, perception: 2 }
    : isMechanic
      ? { mechanics: 3, persuasion: 2 }
      : isGuard
        ? { combat: 3, endurance: 2 }
        : { stealth: 2, scouting: 2, scavenging: 2 };

  const defaultCaps = isMedic
    ? ['Field Surgery', 'Triage']
    : isMechanic
      ? ['Gear Repair', 'Barter']
      : isGuard
        ? ['Perimeter Watch', 'Close Combat']
        : ['Scouting', 'Pathfinding'];

  const defaultTraits = isMedic
    ? ['Steady Nerves', 'Empathetic']
    : isMechanic
      ? ['Handy', 'Pragmatic']
      : isGuard
        ? ['Observant', 'Resilient']
        : ['Quiet Feet', 'Resourceful'];

  const defaultFlaw = isMedic
    ? 'Overworked'
    : isMechanic
      ? 'Suspicious'
      : isGuard
        ? 'Hot-Tempered'
        : 'Anxious';

  const defaultPersonality: NpcPersonalityProfile = isMedic
    ? {
        temperament: 'calm',
        speechStyle: 'measured, practical, clinical',
        moralLine: 'refuses to abandon the wounded',
        motivation: 'keep their supplies stocked and people alive',
      }
    : isMechanic
      ? {
          temperament: 'guarded',
          speechStyle: 'blunt, dry, no-nonsense',
          moralLine: 'never tolerates thieves or broken deals',
          motivation: 'hold their post and keep essential gear running',
        }
      : isGuard
        ? {
            temperament: 'stoic',
            speechStyle: 'clipped, watchful, direct',
            moralLine: 'won’t cross innocent bystanders',
            motivation: 'keep order and watch for incoming threats',
          }
        : {
            temperament: 'wary',
            speechStyle: 'quick, observant, street-smart',
            moralLine: 'won’t walk into a suicide trap',
            motivation: 'find a safe route and trustworthy allies',
          };

  return {
    traits: npc.traits && npc.traits.length > 0 ? npc.traits : defaultTraits,
    flaw: npc.flaw?.trim() || defaultFlaw,
    skills: npc.skills && Object.keys(npc.skills).length > 0 ? npc.skills : defaultSkills,
    capabilities:
      npc.capabilities && npc.capabilities.length > 0 ? npc.capabilities : defaultCaps,
    personalityProfile: npc.personalityProfile ?? defaultPersonality,
  };
}

export interface FollowerSkillAssistResult {
  /** Balanced strict cap: -1 (flaw backfire), 0 (no assist), or +1 (matching Lv2+ follower). */
  modifier: -1 | 0 | 1;
  helperName?: string;
  note?: string;
}

/**
 * Balanced Follower Skill Assist:
 * - Capped at +1 max across all followers (no stacking).
 * - Requires follower alive, in same room, health > 30, matching skill >= 2,
 *   and NOT furious/offended/afraid/high-tension (>= 55).
 * - Checks flaw backfire (e.g. Clumsy on stealth -> -1).
 */
export function computeFollowerSkillAssist(params: {
  npcs: CampaignNpc[] | undefined;
  actor: CharacterProfile;
  nodeId: string;
  skillId?: SkillId | null;
}): FollowerSkillAssistResult {
  const { npcs, actor, nodeId, skillId } = params;
  if (!npcs || !skillId) return { modifier: 0 };

  const followersHere = npcs.filter(
    (n) =>
      n.alive &&
      n.followingAccountId === actor.accountId &&
      n.currentNodeId === nodeId &&
      (n.health ?? 100) > 30
  );
  if (followersHere.length === 0) return { modifier: 0 };

  // 1. Check flaw backfire first (e.g. Clumsy follower during stealth)
  for (const f of followersHere) {
    const prof = resolveNpcProfile(f);
    if (skillId === 'stealth' && /\bclumsy\b/i.test(`${prof.flaw} ${prof.traits.join(' ')}`)) {
      return {
        modifier: -1,
        helperName: f.name,
        note: `${f.name} (Clumsy) made noise (-1)`,
      };
    }
  }

  // 2. Find first willing follower with matching skill Lv 2+
  for (const f of followersHere) {
    const mood = getNpcMoodForActor(f, actor.accountId).mood;
    const rel = getNpcRelationshipForActor(f, actor.accountId);
    if (mood === 'furious' || mood === 'offended' || mood === 'afraid' || rel.tension >= 55) {
      continue;
    }
    const prof = resolveNpcProfile(f);
    const lv = prof.skills[skillId] ?? 0;
    if (lv >= 2) {
      return {
        modifier: 1,
        helperName: f.name,
        note: `${f.name} assisted (${skillId} Lv${lv}, +1)`,
      };
    }
  }

  return { modifier: 0 };
}

export type NpcRoomServiceKind = 'medical' | 'repair';

export const NPC_SERVICE_COOLDOWN_MINUTES = 240; // 4 simulated hours

export function getNpcServiceQuote(params: {
  npc: CampaignNpc;
  actor: CharacterProfile;
  serviceKind: NpcRoomServiceKind;
  clockTotalMinutes: number;
  currency?: ScenarioCurrency;
}): {
  available: boolean;
  reason?: string;
  price: number;
  minutesSpent: number;
  noiseAdded: number;
  usesPlayerSupply?: string;
  cooldownRemainingMin: number;
} {
  const { npc, actor, serviceKind, clockTotalMinutes, currency } = params;
  const prof = resolveNpcProfile(npc);
  const reqSkill: SkillId = serviceKind === 'medical' ? 'firstAid' : 'mechanics';
  const minutesSpent = serviceKind === 'medical' ? 25 : 35;
  const noiseAdded = serviceKind === 'repair' ? 18 : 2;
  const cooldownRemainingMin = Math.max(
    0,
    (npc.serviceCooldownUntilMinute ?? 0) - clockTotalMinutes
  );

  if (!npc.alive) {
    return { available: false, reason: 'NPC is deceased.', price: 0, minutesSpent, noiseAdded, cooldownRemainingMin };
  }
  if ((prof.skills[reqSkill] ?? 0) < 2) {
    return {
      available: false,
      reason: `Requires ${reqSkill} Lv2+.`,
      price: 0,
      minutesSpent,
      noiseAdded,
      cooldownRemainingMin,
    };
  }

  const trust = getNpcTrustForActor(npc, actor.accountId);
  const mood = getNpcMoodForActor(npc, actor.accountId).mood;
  if (trust < -10 || mood === 'furious' || mood === 'offended') {
    return {
      available: false,
      reason: `${npc.name} refuses to help right now (${mood}).`,
      price: 0,
      minutesSpent,
      noiseAdded,
      cooldownRemainingMin,
    };
  }
  if (cooldownRemainingMin > 0) {
    const hrs = Math.ceil(cooldownRemainingMin / 60);
    return {
      available: false,
      reason: `Resting/resupplying (${hrs}h cooldown).`,
      price: 0,
      minutesSpent,
      noiseAdded,
      cooldownRemainingMin,
    };
  }

  const isClose = trust >= 45 || npc.followingAccountId === actor.accountId;
  const supplyItem =
    serviceKind === 'medical'
      ? (actor.gear ?? []).find(
          (g) =>
            (g.uses === undefined || g.uses > 0) &&
            (g.kind === 'medical' || g.tags.some((t) => /bandage|disinfect|med/i.test(t)))
        )
      : (actor.gear ?? []).find(
          (g) =>
            (g.uses === undefined || g.uses > 0) &&
            g.tags.some((t) => /scrap|material|tape|tool/i.test(t))
        );

  if (isClose && supplyItem) {
    return {
      available: true,
      price: 0,
      minutesSpent,
      noiseAdded,
      usesPlayerSupply: supplyItem.name,
      cooldownRemainingMin: 0,
    };
  }

  const base = 24;
  const persuasionLv = ensureCharacterSkills(actor.skills, actor.occupation).persuasion.level;
  const rawPrice = currency?.barterOnly
    ? 0
    : computeNpcTradePrice({ basePrice: base, trust, persuasionLevel: persuasionLv, mode: 'buy' });
  const price = isClose ? Math.max(0, Math.round(rawPrice * 0.5)) : rawPrice;

  return {
    available: true,
    price,
    minutesSpent,
    noiseAdded,
    cooldownRemainingMin: 0,
  };
}

/**
 * Executes a balanced NPC room service (Field Medical Treatment or Gear Repair):
 * enforces trust/mood gates, 4-hour cooldown, currency or supplied-material payment,
 * and returns updated actor, NPC, time cost, and noise delta.
 */
export function executeNpcRoomService(params: {
  actor: CharacterProfile;
  npcs: CampaignNpc[];
  npcId: string;
  serviceKind: NpcRoomServiceKind;
  playerNodeId: string;
  clockTotalMinutes: number;
  currency?: ScenarioCurrency;
}): {
  ok: boolean;
  actor: CharacterProfile;
  npcs: CampaignNpc[];
  minutesSpent: number;
  noiseAdded: number;
  summary: string;
  error?: string;
} {
  const { actor, npcs, npcId, serviceKind, playerNodeId, clockTotalMinutes, currency } = params;
  const idx = npcs.findIndex((n) => n.id === npcId);
  if (idx < 0) {
    return { ok: false, actor, npcs, minutesSpent: 0, noiseAdded: 0, summary: '', error: 'NPC not found.' };
  }
  const npc = npcs[idx];
  if (npc.currentNodeId !== playerNodeId) {
    return {
      ok: false,
      actor,
      npcs,
      minutesSpent: 0,
      noiseAdded: 0,
      summary: '',
      error: 'You must be in the same room.',
    };
  }

  const quote = getNpcServiceQuote({ npc, actor, serviceKind, clockTotalMinutes, currency });
  if (!quote.available) {
    return {
      ok: false,
      actor,
      npcs,
      minutesSpent: 0,
      noiseAdded: 0,
      summary: '',
      error: quote.reason || 'Service unavailable.',
    };
  }

  const wallet = actor.wallet ?? currency?.startingBalance ?? 40;
  if (quote.price > 0 && wallet < quote.price) {
    const sym = currency?.symbol || '$';
    return {
      ok: false,
      actor,
      npcs,
      minutesSpent: 0,
      noiseAdded: 0,
      summary: '',
      error: `Needs ${sym}${quote.price} (you have ${sym}${wallet}).`,
    };
  }

  let nextGear = (actor.gear ?? []).map((g) => ({ ...g }));
  let nextBody = actor.body;
  let nextHp = actor.hp;
  let detailText = '';

  if (serviceKind === 'medical') {
    let treatedCount = 0;
    if (nextBody) {
      const nextParts = { ...nextBody.parts };
      for (const partId of Object.keys(nextParts) as Array<keyof typeof nextParts>) {
        const part = nextParts[partId];
        if (!part.wounds || part.wounds.length === 0) continue;
        nextParts[partId] = {
          ...part,
          health: Math.min(100, part.health + 18),
          wounds: part.wounds.map((w) => {
            treatedCount += 1;
            return {
              ...w,
              bandaged: true,
              bandageDirty: false,
              bandageHours: 0,
              disinfected: true,
              stitched: w.severity >= 3 ? true : w.stitched,
              splinted: w.baseType === 'fracture' ? true : w.splinted,
              bleedingRate: 0,
              infectionLevel: Math.max(0, w.infectionLevel - 25),
            };
          }),
        };
      }
      nextBody = {
        ...nextBody,
        parts: nextParts,
        overallHealth: Math.min(100, nextBody.overallHealth + 15),
        bleedingRate: 0,
      };
    }
    nextHp = Math.min(actor.maxHp, actor.hp + Math.max(12, Math.round(actor.maxHp * 0.18)));
    detailText =
      treatedCount > 0
        ? `treated & dressed ${treatedCount} wound${treatedCount === 1 ? '' : 's'} (+HP)`
        : 'administered field triage (+HP)';
  } else {
    let repairedCount = 0;
    nextGear = nextGear.map((g) => {
      if (typeof g.condition === 'number' && g.condition < 95) {
        repairedCount += 1;
        return { ...g, condition: 100 };
      }
      return g;
    });
    if (repairedCount === 0) {
      return {
        ok: false,
        actor,
        npcs,
        minutesSpent: 0,
        noiseAdded: 0,
        summary: '',
        error: 'All your gear is already in good condition.',
      };
    }
    detailText = `repaired ${repairedCount} damaged item${repairedCount === 1 ? '' : 's'} to 100%`;
  }

  // Consume 1 charge of supplied material if free-with-supplies was used
  if (quote.usesPlayerSupply) {
    const sIdx = nextGear.findIndex((g) => g.name === quote.usesPlayerSupply);
    if (sIdx >= 0 && nextGear[sIdx].uses !== undefined) {
      const rem = Math.max(0, (nextGear[sIdx].uses ?? 1) - 1);
      if (rem <= 0) nextGear.splice(sIdx, 1);
      else nextGear[sIdx] = { ...nextGear[sIdx], uses: rem };
    }
  }

  const updatedActor: CharacterProfile = {
    ...actor,
    hp: nextHp,
    ...(nextBody ? { body: nextBody } : {}),
    wallet: Math.max(0, wallet - quote.price),
    gear: nextGear,
    inventory: nextGear.map((g) => g.name),
  };

  const nextNpcs = [...npcs];
  nextNpcs[idx] = {
    ...npc,
    wallet: (npc.wallet ?? 0) + quote.price,
    serviceCooldownUntilMinute: clockTotalMinutes + NPC_SERVICE_COOLDOWN_MINUTES,
    memory: appendNpcMemoryEntry(
      npc.memory,
      `Provided ${serviceKind} service for ${actor.name}`,
      3
    ),
  };

  const sym = currency?.symbol || '$';
  const costNote = quote.usesPlayerSupply
    ? `using ${quote.usesPlayerSupply}`
    : quote.price > 0
      ? `for ${sym}${quote.price}`
      : 'as a favor';

  return {
    ok: true,
    actor: updatedActor,
    npcs: nextNpcs,
    minutesSpent: quote.minutesSpent,
    noiseAdded: quote.noiseAdded,
    summary: `${npc.name} ${detailText} ${costNote} (${quote.minutesSpent}m).`,
  };
}

/**
 * Unified NPC & Companion Lifecycle tick:
 * - Companions/Followers gently tick hunger, thirst, fatigue & stamina alongside the party.
 * - Resident/Trader NPCs autonomously self-care on schedule (eating/resting) so they stay alive
 *   without requiring babysitting, while still carrying real HP/Stamina/Needs state.
 */
export function tickNpcLifecycle(
  npcs: CampaignNpc[] | undefined,
  minutes: number,
  currentHour: number
): { npcs: CampaignNpc[]; careCues: Array<{ npcId: string; npcName: string; cue: string }> } {
  if (!npcs || npcs.length === 0 || minutes <= 0) {
    return { npcs: npcs ?? [], careCues: [] };
  }
  const hrs = minutes / 60;
  const careCues: Array<{ npcId: string; npcName: string; cue: string }> = [];

  const nextNpcs = npcs.map((n) => {
    if (!n.alive) return n;
    const baseHp = n.hp ?? 100;
    const baseMaxHp = n.maxHp ?? 100;
    const baseStamina = n.stamina ?? 100;
    const curNeeds = n.needs ?? { hunger: 12, thirst: 12, fatigue: 10 };

    const isFollower = Boolean(n.followingAccountId);
    // Followers tick gently with the party; resident NPCs self-care on meal/sleep hours
    let hunger = Math.min(100, Math.round(curNeeds.hunger + hrs * (isFollower ? 3.5 : 2)));
    let thirst = Math.min(100, Math.round(curNeeds.thirst + hrs * (isFollower ? 4.5 : 2.5)));
    let fatigue = Math.min(100, Math.round(curNeeds.fatigue + hrs * (isFollower ? 3.0 : 2)));
    let stamina = Math.min(100, Math.max(0, Math.round(baseStamina + hrs * 14)));
    let hp = baseHp;

    if (!isFollower) {
      if (currentHour === 8 || currentHour === 13 || currentHour === 19) {
        hunger = Math.max(5, hunger - 30);
        thirst = Math.max(5, thirst - 35);
      }
      if (currentHour >= 23 || currentHour <= 5) {
        fatigue = Math.max(5, fatigue - 35);
        stamina = 100;
      }
    } else {
      if (thirst >= 70) {
        careCues.push({ npcId: n.id, npcName: n.name, cue: 'Got any water to spare?' });
      } else if (hunger >= 72) {
        careCues.push({ npcId: n.id, npcName: n.name, cue: 'Could really use a bite to eat.' });
      } else if (hp <= 55) {
        careCues.push({ npcId: n.id, npcName: n.name, cue: "I'm hurt — need a bandage soon." });
      }
      if (hunger >= 95 || thirst >= 95) {
        hp = Math.max(15, hp - Math.round(hrs * 4));
      }
    }

    return {
      ...n,
      hp,
      maxHp: baseMaxHp,
      stamina,
      needs: { hunger, thirst, fatigue },
    };
  });

  return { npcs: nextNpcs, careCues };
}
