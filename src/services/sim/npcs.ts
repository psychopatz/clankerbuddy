import type {
  CampaignMap,
  CampaignNpc,
  CharacterProfile,
  GearItem,
  NpcStance,
  NpcStockItem,
  ScenarioCurrency,
  WorldConfig,
  WorldSchema,
} from '../../types/rpg';
import { resolveWorldRuleset, toCoreGenreKey } from '../rpg/ruleset';
import { ensureCharacterSkills } from './skills';
import { estimateItemBaseValue } from './worldSchema';
import {
  getNpcDisplayNameForActor,
  getNpcRelationshipForActor,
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
  map: CampaignMap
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
    const nextWallet = Math.min(maxW, (n.wallet ?? 0) + Math.round(maxW * 0.5));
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
    list[idx] = {
      ...prev,
      trust: nextTrust,
      stance: trustToStance(nextTrust),
      ...(lostFollower ? { followingAccountId: null } : {}),
      ...(note ? { note, memory: appendNpcMemoryEntry(prev.memory, note, 3) } : {}),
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
    return `  NPC: ${displayName}${hiddenNameHint} (${genderTag}${n.role}${followTag}, ${n.stance.toUpperCase()} ${trust >= 0 ? `+${trust}` : trust}${moodTag}${
      !currency?.barterOnly && n.wallet !== undefined ? `, ${sym}${n.wallet}` : ''
    })${relTag}${perPlayerTag}${stockSummary ? ` sells: ${stockSummary}` : ''}${wanted ? ` | buys: ${wanted}` : ''}${
      memSummary ? ` | remembers: ${memSummary}` : ''
    }`;
  });
}
