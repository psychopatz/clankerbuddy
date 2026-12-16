import type { WorldSchema } from '../../types/rpg';

// ---------------------------------------------------------------------------
// External AI Prompt Kit & Forgiving Smart Paste Importer (Merge / Replace)
// ---------------------------------------------------------------------------

export type PromptKitScope = 'full' | 'rules' | 'meters' | 'weather' | 'items';

export function buildExternalAiPromptKit(params: {
  scope: PromptKitScope;
  /** 'guided' (default) instructs ChatGPT/Claude/Gemini to interview & guide the user first before outputting JSON. */
  mode?: 'guided' | 'instant';
  /** When true, omits current world context so the AI helps design a brand-new world from scratch! */
  startFresh?: boolean;
  /** Optional premise (for New World) or revision directive (for Refine Current World). */
  seedIdea?: string;
  /** Kept for backward compatibility; always routes through the single unified prompt pipeline. */
  urlCompact?: boolean;
  worldTitle?: string;
  worldSetting?: string;
  existingSchema?: WorldSchema;
}): string {
  const isFresh = Boolean(params.startFresh);
  const cleanSeed = params.seedIdea?.trim().slice(0, 260) || '';
  const ctxHeader =
    !isFresh && params.worldTitle
      ? `Current World to Refine: "${params.worldTitle}"\nCurrent Setting: ${params.worldSetting || '(custom)'}\n`
      : '';
  const seedHeader = cleanSeed
    ? isFresh
      ? `Player's Chosen Premise (Q1 already answered — build directly on this): "${cleanSeed}"\n`
      : `Player's Requested Changes / Premise Focus for Refinement: "${cleanSeed}"\n`
    : '';
  const existingMeters =
    !isFresh && params.existingSchema?.meters?.length
      ? `Existing stat modules: ${params.existingSchema.meters.map((m) => `${m.id} (${m.label})`).join(', ')}\n`
      : '';

  if (params.scope === 'rules') {
    return `You are designing declarative World Logic Blocks for ClankersRealm RPG.
${ctxHeader}${seedHeader}${existingMeters}
First, ask me 2 quick questions about the house rules I want (or generate immediately if I already pasted my idea below).
When ready, output ONLY valid \`RULE:\` lines (or a fenced \`\`\`json\`\`\` block with {"rules":[...]}).
Valid ON triggers: on_tick, on_turn_end, on_roll_miss, on_roll_crit, on_enter_room, on_scavenge, on_item_used
Valid IF conditions (join with AND or OR, prefix NOT):
  meter.<id> <op> <num>, body.health <op> <num>, body.tempC <op> <num>, needs.hunger/thirst/fatigue/boredom <op> <num>,
  room.dark, room.indoor, room.heated, room.noise <op> <num>, weather.id == <id>, clock.isNight, party.alone,
  has_item_tag(<tag>), wearing_tag(<tag>), chance(<1..100>%)
Valid DO actions:
  adjust_meter(<id>, +/-N/hr), set_meter(<id>, N), trigger_terminal("cause", lethal|nonlethal),
  incapacitate("reason"), inflict_wound(scratch|laceration|deep_wound|bite|fracture|burn|embedded|projectile|blunt, 1..4, "Label"),
  roll_difficulty_mod(-1|+1, "Category"), spawn_enemy("Name", 2), shift_weather(<weatherId>),
  adjust_money(+/-N), set_ui_icon(heart, "❤️" or "svg:<svg viewBox='0 0 24 24'>...</svg>"), set_accent(#hex), log_event("msg")

Example:
RULE: Pitch-Black Terror | ON: on_tick | IF: meter.light <= 0 AND room.dark | DO: adjust_meter(sanity, -15/hr), log_event("Darkness closes in!")

IDEA: `;
  }

  const isGuided = params.mode !== 'instant';
  const q1Step = cleanSeed
    ? isFresh
      ? `- Q1: Acknowledge the player's premise ("${cleanSeed}") in 1 sentence and confirm the starting room & tone — then ask Q2 right away!`
      : `- Q1: Acknowledge the current world ("${params.worldTitle || 'Current World'}") and the requested refinement ("${cleanSeed}"), confirm what to keep vs. change, and ask Q2!`
    : `- Q1: World genre, vibe & starting room (e.g. Arctic survival, dark fantasy dungeon, cyberpunk heist, cozy town life-sim, zombie outbreak)`;

  const headerInstructions = isGuided
    ? `You are a friendly, interactive World Co-Designer for ClankersRealm RPG.
${ctxHeader}${seedHeader}${existingMeters}
IMPORTANT INTERACTION WORKFLOW (DO NOT SKIP):
1. **DO NOT output JSON on your first reply** (unless the user explicitly says "skip questions" or already pasted a complete spec).
2. First, greet the user warmly with emojis and guide them through **6 short, easy questions — strictly ONE question per turn** so the flow stays effortless and reliable:
   - **If your chat UI supports native clickable choice buttons / quick-reply widgets, use them for that ONE question ONLY** with 4–6 concise options plus an **\`✏️ Custom / Add More (I'll type in chat)\`** option. **NEVER bundle multiple questions into one widget and NEVER render embedded textboxes/forms without a submit button** — if the user picks Custom or wants to add extra items/goals/modules, they will just type it in normal chat!
   - If your UI does not support native clickable buttons, present crisp emoji-labeled **A / B / C / D + Custom** Markdown options (still 1 short question at a time).
   ${q1Step}
   - Q2: Which Stat Modules to enable? (Explain that **Overall Health / HP is always the fixed base life buffer**, and empty critical modules like Hunger, Thirst, Freezing, Oxygen, Radiation, or Lantern Fuel drain HP over time instead of instant-kill — AND let them add any custom modules they want!)
   - Q3: Difficulty, GM pacing style & content tone (relaxed story vs. gritty survival vs. mature 18+ sandbox, magic enabled or grounded?)
   - Q4: Map style & region anchor (5–24 rooms, linear Expedition to a Final Goal vs. Open Living Sandbox)
   - Q5: **Goals, Contracts & Living Ecosystem** — What main/side/personal goals should the game track (e.g. survive X days, reach a location, collect/deliver items, hunt a target, keep an NPC alive, befriend/romance/marry an NPC, earn wealth)? Should NPCs have daily schedules & gift tastes, plus repeatable jobs and recurring rent/upkeep bills?
   - Q6: Any signature custom weather, items, recipes, or special house rules?
3. After the user answers, summarize the world in 5–6 plain-English bullets and ask: *"Want to add or tweak anything (extra modules, goals, NPCs, jobs, or rules), or should I generate your ClankersRealm JSON now?"*
4. Once confirmed, output **ONLY** a single fenced \`\`\`json\`\`\` block matching the exact contract below so the user can 1-click paste it into ClankersRealm!

SCHEMA RULES TO FOLLOW WHEN GENERATING JSON (AIM FOR 95+/100 DEPTH SCORE):
- **Populate EVERY Section:** Include \`memoryNotes\` (2–3 concise lorebook bullets), \`gmPersona\`, \`contentTone\`, \`lootLore\`, \`fateToken\`, \`geography\` (with 5+ \`allowedPlaceTypes\`), \`meters\` (2–4 setting-specific meters with \`thresholds\` & \`onZero\`/\`onMax\` — NEVER create a redundant \`Health\` or \`HP\` meter!), \`weathers\` (3–5), \`skills\` (3–8 scenario-tailored custom skills linked to the 4 universal primitives \`vitality | speed | charisma | perception\` with \`keywords[]\` & optional \`synergyWith[]\`), \`inhabitants\` (3–6: at least 2 \`"faction": "enemy"\` with \`speed\` (1–5 for turn-order initiative!), \`attackEffects\`, \`drops[]\` (\`{ itemName, chancePercent, moneyMin, moneyMax }\`), \`respawnable\`, optional \`requiresFlag\`, and \`pursuitSpeedMinutes\` (10–30 min/hop for chasing players!) + 1+ \`"friendly"\`/\`"neutral"\` with optional \`schedule[]\` & \`likes[]\`/\`dislikes[]\`), \`occupations\` (3–6 with skill map \`{ firstAid: 2 }\`), \`statProfiles\` (3–4), \`traitPool\` (4+ strengths & 4+ flaws), \`starterItemPool\` (8–12 common/uncommon/rare), \`customItems\` (3–6 with \`meterDeltas\`), \`customRecipes\` (2–4), \`customActions\` (2–5), \`goals\` (2–5 main/side/personal goals using the Goals API below!), optional \`jobs\` & \`recurringBills\` for living-ecosystem worlds, and \`rules\` (3–6 across 2+ triggers!).
- **Exact Rule Keys:** Use \`trigger\`: \`"on_tick" | "on_turn_end" | "on_enter_room" | "on_wound_inflicted" | "on_combat_round"\`; condition objects use \`"kind"\` (NOT \`"type"\`), action objects use \`"kind"\`, \`"meterId"\`, \`"delta"\`, \`"text"\` (NOT \`"type"\`/\`"meter"\`/\`"amount"\`/\`"message"\`).
- **Food & Nutrition Balance:** ClankersRealm uses a DinoSystem-style **Stomach, Hydration, Calories, Protein, and Vitamin C** metabolism system (overeating or spoiled food causes vomiting; low Vitamin C causes scurvy). Whenever \`coreNeeds.hunger\` / \`thirst\` are ON, include balanced food/drink items across \`customItems[]\` / \`starterItemPool[]\` / \`customRecipes[]\` covering **Hydration** (water/broth), **Calories** (rations/grains), **Protein** (jerky/beans/meat/eggs), and **Vitamin C** (citrus/berries/greens/multivitamins)!
- **Custom Inline SVGs Preferred:** Prefer compact, crisp 24×24 inline SVG icons (\`{"kind":"svg","svg":"<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8'>...</svg>"}\`) over plain emojis on meters, weathers, inhabitants, facilities, and signature items so they render as sharp color-tinted vector sprites on both the HUD and the 2D Adventure Stage (emoji fallback is still accepted).
- **5-Tier Shelter Variants & Non-House Starting Areas**: Locations support \`"shelter": "indoor_sealed" | "underground_cave" | "covered_open" | "camp_shelter" | "outdoor"\` and playful \`"unexploredHint"\` silhouette names (e.g. \`"Mossy Cave Mouth"\`, \`"Smoldering Campfire"\`, \`"Boarded-Up Shack"\`). Your starting location does NOT have to be a house — wilderness runs can start at a \`camp_shelter\` campfire clearing, dungeon/caving runs in an \`underground_cave\`, or road trips at an \`outdoor\` crash site!
- **Custom Combat Moves, Spells & Tech (\`customActions\` / \`abilities\`)**: In fantasy, sci-fi, martial-arts, or supernatural scenarios, define signature combat spells/techniques with \`meterId\` + \`meterCost\` (linking directly to your custom \`meters[]\` like \`mana\`, \`ki\`, \`battery\`, or \`sanity\`), \`combatEffectKind\` (\`"damage" | "heavy" | "stagger" | "aoe" | "drain" | "guard_buff"\`), and optional \`woundType\` (\`"burn" | "laceration" | "fracture" | "bruise"\`) so the Battle Arena Attack Deck automatically displays them!
- **Natural Overworld Boundary (\`geography.worldBorder\`)**: Define what physically surrounds the playable Overworld chunks (\`"kind": "ocean_island" | "mountain_ring" | "quarantine_wall" | "canyon_chasm" | "wasteland_storm" | "dense_wilderness"\`, \`"label"\`, \`"radiusChunks": 2\`, and \`"impassableReason"\`) so the seeded Overworld ends organically with coastlines, peaks, walls, or storms instead of invisible borders.
- **Lighting & Darkness Strictness:** Set \`"darknessMode": "forgiving" | "standard" | "hardcore"\` on the schema (\`hardcore\` makes unlit rooms & new-moon nights pitch-black unless players carry a light source). You may also set \`"lightSource": "lit" | "unlit" | "none"\` on specific locations so unpowered bunkers stay genuinely dark without procedurally spawning fake lights.
- **Overall Health (HP, 0-100) & Stamina (0-100)** are non-overridable built-in primitives — NEVER add a custom \`Health\`, \`HP\`, or \`Stamina\` meter.
- **Narrator Voice & Persona (\`narratorVoice\`)**: You can inject a custom narrator persona right in the JSON via \`"narratorVoice": { "presetId": "custom", "customPrompt": "..." }\` (up to 500 chars) alongside \`"contentTone": "mature_18" | "gritty" | "grounded" | "cozy"\` to tailor prose style (e.g., sensual 18+ romantic/erotic adventure, grim survival, noir thriller).
- **Starting Companions**: On any friendly \`inhabitants[]\` entry, set \`"startsWithPlayer": true\`, \`"initialRelationship": "spouse" | "partner" | "friend"\`, and \`"relationLabel": "Wife" | "Bodyguard" | "Partner"\` to spawn them directly in the starting room already bonded, following, and fighting alongside the player from Turn 1!
- For lethal/critical stat modules (Oxygen, Radiation, Infection, Lantern Fuel, etc.), use \`"onZero": "drain_hp"\` (or \`"onMax": "drain_hp"\`) with \`"hpDrainPerHour": 15..25\` (or \`"hiddenUntilTriggered": true\` for dormant countdown bars like infection/curses).`
    : `You are a World Mold Architect for ClankersRealm RPG.
${ctxHeader}${seedHeader}${existingMeters}
Generate a single fenced \`\`\`json\`\`\` block matching this exact WorldSchema contract (respond with ONLY the JSON block, no extra prose).
- **Overall Health (HP, 0-100)** is a non-overridable base primitive (never rename or replace it).
- For lethal/critical stat modules, use \`"onZero": "drain_hp"\` (or \`"onMax": "drain_hp"\`) with \`"hpDrainPerHour": 15..25\` so empty modules drain HP as a real life buffer.
- Prefer compact, crisp 24×24 inline SVGs (\`{"kind":"svg","svg":"<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.8'>...</svg>"}\`) over plain emojis for icons so they render cleanly on the 2D Adventure Stage and HUD.
- You may set \`"darknessMode": "forgiving" | "standard" | "hardcore"\` to tune how strictly players require a light source in dark rooms and new-moon nights.`;

  const closingCta = isGuided
    ? cleanSeed
      ? `Now greet me warmly, build directly on my premise above, and ask your next single question! (Do NOT output JSON yet.)`
      : `Now greet me warmly and ask Question 1! (Do NOT output JSON yet.)`
    : `Now build a complete, cohesive World Mold for my idea below:\nIDEA: ${cleanSeed}`;

  return `${headerInstructions}

Schema structure (include any or all keys):
\`\`\`json
{
  "title": "Optional Campaign Title",
  "location": "Optional Starting Room",
  "sceneThreat": "Optional Opening Stakes",
  "setting": "Optional 2-sentence world premise",
  "openingScene": "Optional 3-sentence opening scene",
  "memoryNotes": "- Key world fact 1\\n- Key world fact 2",
  "schema": {
    "schemaVersion": 1,
    "contentTone": "grounded",
    "narratorVoice": {
      "presetId": "custom",
      "customPrompt": "Write vivid, grounded 3rd-person prose tailored to this scenario's tone (for mature_18 romance/erotica or gritty horror, match the requested intimacy, sensory detail, and emotional tension directly without robotic disclaimers)."
    },
    "gmPersona": {
      "id": "chronicler",
      "name": "The Chronicler",
      "icon": { "kind": "emoji", "value": "🕯️" },
      "style": "balanced",
      "demeanor": "Grounded, observant, fair — escalates tension naturally with zero plot armor."
    },
    "lootLore": "Scarce, location-appropriate supplies only — kitchens hold food, clinics hold medicine, workshops hold tools.",
    "fateToken": { "name": "Fate Token", "icon": { "kind": "emoji", "value": "🍀" }, "startingCount": 3, "maxCount": 5 },
    "characterCreation": {
      "startingPrimitivePoints": 4,
      "maxPrimitiveAtStart": 4,
      "allowPrimitiveGamble": true
    },
    "forecastAccess": {
      "label": "Genre-appropriate forecast device/spell (e.g. Emergency Weather Radio, Clairvoyance, Orbital Met-Sat)",
      "horizonHours": 24,
      "requiredItemTag": "radio",
      "requiredFacilityId": "ham_radio",
      "lockedHint": "Requires a Weather Radio or Safehouse Ham Radio to read upcoming forecasts."
    },
    "coreNeeds": { "hunger": true, "thirst": true, "fatigue": true, "boredom": true, "temperature": true, "lethalMode": true },
    "odds": { "needsPace": 1.0, "scavengeFindChance": 65, "scavengeWoundChance": 55, "encounterChance": 45, "clothingProtectionScale": 1.0, "weatherShiftChance": 35 },
    "uiTheme": {
      "accentHex": "#f59e0b",
      "heartIcon": { "kind": "emoji", "value": "❤️" },
      "incapacitatedLabel": "Incapacitated",
      "terminalLabel": "Deceased"
    },
    "afflictions": { "toneHint": "clinical trauma", "archetypeLabels": { "laceration": "Jagged Cut" } },
    "geography": {
      "regionAnchor": "Exact city/region anchor to prevent biome drift",
      "allowedPlaceTypes": ["Type 1", "Type 2", "Type 3"],
      "forbiddenMotifs": ["No unrelated biomes"],
      "mapRoomCount": 12,
      "mapMode": "expedition",
      "worldBorder": {
        "kind": "ocean_island | mountain_ring | quarantine_wall | canyon_chasm | wasteland_storm | dense_wilderness",
        "label": "Natural boundary name (e.g. Blackwater Reef, Containment Perimeter)",
        "radiusChunks": 2,
        "impassableReason": "Short flavor reason why players cannot cross this perimeter."
      },
      "interiorTheme": {
        "wallStyle": "brick | stone | wood | metal | cave | bamboo",
        "wallColor": "#3f4652",
        "wallAccentColor": "#64748b",
        "floorColor": "#22262e",
        "floorAltColor": "#282d36"
      },
      "startingShelter": "outdoor | camp_shelter | underground_cave | covered_open | indoor_sealed",
      "npcNamePool": ["Setting-Authentic Name 1", "Setting-Authentic Name 2", "Setting-Authentic Name 3"],
      "diurnalSwingC": 8,
      "sleepComfortRangeC": [14, 27]
    },
    "currency": { "name": "Gold", "symbol": "G", "startingBalance": 40, "icon": { "kind": "emoji", "value": "🪙" }, "barterOnly": false },
    "occupations": [
      {
        "id": "ember_apothecary",
        "label": "Ember Apothecary",
        "tagline": "Field healer brewing salves and tonics under pressure.",
        "icon": { "kind": "emoji", "value": "⚗️" },
        "startingSkills": { "firstAid": 2, "perception": 1, "scavenging": 1 },
        "starterGearNames": ["Healing Salve", "Herb Satchel"]
      }
    ],
    "statProfiles": [
      { "id": "spellblade", "label": "Spellblade (+2/+1/0)", "stats": { "body": 2, "mind": 1, "craft": 0 } },
      { "id": "archmage", "label": "Archmage (-1/+3/+1)", "stats": { "body": -1, "mind": 3, "craft": 1 } }
    ],
    "traitPool": {
      "strengths": [
        { "id": "steady_hands", "name": "Steady Hands", "description": "Calm under pressure when treating wounds or picking locks.", "icon": { "kind": "emoji", "value": "🩺" } }
      ],
      "flaws": [
        { "id": "light_headed", "name": "Anxious", "description": "Stress spikes faster in darkness or isolation.", "icon": { "kind": "emoji", "value": "😰" } }
      ]
    },
    "starterItemPool": [
      { "id": "water_flask", "name": "Water Flask", "tier": "common", "kind": "consumable", "icon": { "kind": "emoji", "value": "💧" }, "tags": ["water"] },
      { "id": "field_knife", "name": "Field Knife", "tier": "uncommon", "kind": "weapon", "icon": { "kind": "emoji", "value": "🔪" }, "tags": ["blade"] },
      { "id": "med_kit", "name": "Trauma Kit", "tier": "rare", "kind": "medical", "icon": { "kind": "emoji", "value": "🧰" }, "tags": ["medical"] }
    ],
    "inhabitants": [
      {
        "id": "local_trader",
        "name": "Quartermaster Mara",
        "faction": "friendly",
        "role": "Supply Trader",
        "description": "Weathered local quartermaster trading fuel and remedies.",
        "icon": { "kind": "emoji", "value": "🧑‍🔧" },
        "schedule": [
          { "startHour": 8, "endHour": 18, "locationHint": "Supply Post", "activity": "Trading rations behind the counter" },
          { "startHour": 18, "endHour": 24, "locationHint": "Back Quarters", "activity": "Inventorying crates by lantern" }
        ],
        "likes": ["coffee", "fuel", "medical"],
        "dislikes": ["junk"],
        "traits": ["Handy", "Pragmatic"],
        "flaw": "Suspicious",
        "skills": { "mechanics": 3, "persuasion": 2 },
        "capabilities": ["Gear Repair", "Barter"],
        "personalityProfile": {
          "temperament": "guarded",
          "speechStyle": "blunt, dry, no-nonsense",
          "moralLine": "never tolerates thieves",
          "motivation": "keep the outpost generator running through winter"
        }
      },
      {
        "id": "apex_stalker",
        "name": "Frostbite Wolf Pack",
        "faction": "enemy",
        "role": "Pack Hunter",
        "description": "Pale frost-rimmed wolves stalking dark corridors.",
        "icon": { "kind": "emoji", "value": "🐺" },
        "vitality": 3,
        "threatLevel": 2,
        "speed": 4,
        "respawnable": true,
        "pursuitSpeedMinutes": 14,
        "signatureMoves": ["Lunging Bite · Heavy", "Circling Flank · Quick"],
        "attackEffects": [
          { "kind": "adjust_meter", "meterId": "mana", "delta": -10, "chance": 60 },
          { "kind": "set_flag", "flag": "frostbitten", "chance": 40 }
        ],
        "drops": [
          { "itemName": "Wolf Pelt", "kind": "material", "chancePercent": 65, "moneyMin": 0, "moneyMax": 12 }
        ]
      }
    ],
    "skills": [
      {
        "id": "field_triage",
        "label": "Field Triage",
        "shortLabel": "Triage",
        "icon": { "kind": "emoji", "value": "🩺" },
        "description": "Stabilizing trauma, stitching wounds, and improvising clean dressings under fire.",
        "linkedPrimitive": "perception",
        "keywords": ["bandage", "stitch", "triage", "wound", "splint", "disinfect"],
        "synergyWith": ["firstAid"]
      },
      {
        "id": "hotwiring",
        "label": "Hotwiring & Salvage",
        "shortLabel": "Hotwire",
        "icon": { "kind": "emoji", "value": "🔧" },
        "description": "Bypassing locks, wiring generators, and stripping salvage quickly.",
        "linkedPrimitive": "speed",
        "keywords": ["hotwire", "wire", "generator", "lockpick", "bypass", "salvage"],
        "synergyWith": ["mechanics"]
      }
    ],
    "meters": [
      {
        "id": "mana",
        "label": "Mana",
        "description": "Arcane fuel (higher is better; hurts at 0)",
        "colorHex": "#818cf8",
        "icon": { "kind": "emoji", "value": "🔮" },
        "min": 0, "max": 100, "initial": 80,
        "polarity": "higher_good",
        "driftPerHour": 8,
        "thresholds": [{ "at": 20, "label": "Low Mana", "rollMod": -1 }],
        "onZero": "drain_hp", "hpDrainPerHour": 15, "onMax": "none"
      },
      {
        "id": "corruption",
        "label": "Frost Blight",
        "description": "Hidden affliction (higher is worse; drains HP at 100)",
        "colorHex": "#65a30d",
        "icon": { "kind": "emoji", "value": "🦠" },
        "min": 0, "max": 100, "initial": 0,
        "polarity": "lower_good",
        "driftPerHour": 0,
        "thresholds": [{ "at": 50, "label": "Feverish", "rollMod": -1 }],
        "onZero": "none", "onMax": "drain_hp", "hpDrainPerHour": 20,
        "hiddenUntilTriggered": true
      }
    ],
    "weathers": [
      {
        "id": "mana_drain",
        "label": "Mana Drain Fog",
        "description": "Violet mist siphoning spellcasters outdoors.",
        "accentHex": "#a78bfa",
        "icon": { "kind": "emoji", "value": "🌫️" },
        "tempOffsetC": -3, "wind": 25, "wetnessPerHour": 10,
        "ambienceStyle": "eerie",
        "meterEffects": [{ "meterId": "mana", "deltaPerHour": -16 }]
      }
    ],
    "customItems": [
      {
        "id": "item-tonic",
        "name": "Mana Tonic",
        "kind": "consumable",
        "effect": "utility",
        "uses": 2,
        "weightKg": 0.3,
        "meterDeltas": { "mana": 40 },
        "baseValue": 18,
        "tags": ["mana", "potion", "drink"]
      }
    ],
    "customRecipes": [
      {
        "id": "recipe-salve",
        "name": "Field Poultice",
        "description": "Improvised medical dressing crafted from cloth and herbs.",
        "minutesSpent": 15,
        "ingredientTags": ["cloth", "herb"],
        "outputItem": { "id": "field-poultice", "name": "Field Poultice", "kind": "consumable", "effect": "heal", "uses": 1, "tags": ["medical"] }
      }
    ],
    "customActions": [
      {
        "id": "barricade",
        "label": "Barricade Entry",
        "icon": { "kind": "emoji", "value": "🪚" },
        "keywords": ["barricade", "board", "fortify"],
        "skill": "mechanics",
        "difficultyDice": 2,
        "onSuccessMeters": { "stress": -5 },
        "onFailMeters": { "stress": 8 },
        "narrativeHint": "Requires tools/planks and makes noise while hammering."
      }
    ],
    "goals": [
      {
        "id": "goal-survive-week",
        "title": "Survive the First Week",
        "description": "Stay alive through Day 7 while the county collapses.",
        "icon": { "kind": "emoji", "value": "🗓️" },
        "kind": "main",
        "scope": "party",
        "status": "active",
        "endsCampaign": false,
        "logic": "ALL",
        "conditions": [{ "kind": "survive_days", "days": 7 }],
        "rewards": { "fateTokens": 1, "setFlag": "week_one_survived", "toast": "You endured the first seven days!" }
      }
    ],
    "rules": [
      {
        "id": "rule-exposure",
        "name": "Unprotected Storm Exposure",
        "enabled": true,
        "trigger": "on_tick",
        "logic": "ALL",
        "conditions": [
          {
            "kind": "group",
            "logic": "ANY",
            "conditions": [
              { "kind": "room_shelter", "shelter": "outdoor" },
              { "kind": "room_windows_broken", "value": true }
            ]
          },
          { "kind": "weather", "weatherId": "mana_drain" }
        ],
        "actions": [
          { "kind": "adjust_meter", "meterId": "mana", "delta": -12, "perHour": true },
          { "kind": "toast", "text": "The mist seeps in through the exposure!", "tone": "warning" }
        ],
        "narrativeHint": "Only sealed shelter with intact windows blocks the mist."
      }
    ]
  }
}
\`\`\`

GOALS API REFERENCE (populate 2–5 goals for rich sandbox/expedition play):
Supported \`conditions[].kind\` values (all evaluated deterministically by the engine):
- \`{ "kind": "reach_location", "location": "Radio Tower", "requireCleared": false }\`
- \`{ "kind": "survive_days", "days": 7 }\`
- \`{ "kind": "npc_survive_days", "npcName": "Dr. Evelyn", "days": 5 }\` (auto-fails if NPC dies!)
- \`{ "kind": "collect_items", "itemNameOrTag": "Antibiotics", "count": 2 }\`
- \`{ "kind": "npc_has_item", "npcName": "Dr. Evelyn", "itemNameOrTag": "medical", "count": 1 }\`
- \`{ "kind": "defeat_target", "targetName": "Raider", "count": 3 }\`
- \`{ "kind": "npc_relation", "npcName": "Dr. Evelyn", "stance": "allied"|"intimate", "stage": "friend"|"dating"|"partner"|"married", "minTrust": 60, "flag": "optional_bond_flag" }\` (works for alliances, romance, marriage, 18+ encounters, betrayals!)
- \`{ "kind": "has_flag", "flag": "custom_milestone_flag" }\` (any bespoke narrative/roleplay milestone!)
- \`{ "kind": "reach_meter", "meterId": "reputation", "op": ">=", "value": 80 }\`
- \`{ "kind": "reach_currency", "amount": 250 }\`
- \`{ "kind": "explore_nodes", "count": 4 }\` (Adventure Mode landmarks visited!)
- \`{ "kind": "clear_nodes", "count": 3 }\` (Adventure Mode landmarks cleared!)
Set \`"requiresFlag": "prev_flag"\` + \`"status": "locked"\` for multi-stage quest chains, \`"scope": "personal"\` for individual co-op goals, and \`"endsCampaign": false\` for open sandboxes!
You can also set \`geography.lootRegen\`: \`{ "mode": "none" | "renewable_only" | "all_rooms", "regenPerDay": 16, "spotRespawnCost": 25, "cooldownHours": 8 }\` to control whether searched containers stay permanently empty (\`"none"\`), replenish in natural/renewable areas (\`"renewable_only"\`), or gradually accumulate fresh salvage everywhere (\`"all_rooms"\`).

LIVING ECOSYSTEM & SAFEHOUSE MOD API (optional — ideal for survival bases, town sims, or deep sandboxes):
- On any \`inhabitants[]\` NPC, add \`"schedule": [{ "startHour": 8, "endHour": 17, "locationHint": "Bakery", "activity": "Working the counter" }]\`, \`"likes": ["coffee", "flowers", "ring"]\`, and \`"dislikes": ["junk"]\` so NPCs move across locations by time-of-day and react to gifts/proposals!
- Add \`"jobs": [{ "id": "barista", "title": "Café Shift", "icon": "☕", "locationHint": "Café", "payPerShift": 45, "hoursSpent": 4, "skill": "persuasion", "fatigueCost": 18 }]\` for repeatable day-to-day work shifts.
- Add \`"recurringBills": [{ "id": "rent", "label": "Apartment Rent", "icon": "🏠", "amount": 200, "everyNDays": 7, "onUnpaidFlag": "rent_overdue" }]\` for recurring rent, guild dues, or generator upkeep.
- Add \`"facilities": [{ "id": "auto_turret", "name": "Perimeter Turret", "icon": {"kind":"emoji","value":"🎯"}, "category": "defense", "maxLevel": 3, "buildCostMoney": 90, "buildIngredientTags": ["metal","wire"], "upgradeParts": [{ "level": 2, "itemName": "Targeting Sensor", "searchHint": "Police stations or armories", "placeTag": "police" }], "modifiers": { "encounterChanceMod": -25, "barricadeDefenseBonus": 1, "grantsFlag": "perimeter_armed" } }]\` to create custom buildable/upgradeable safehouse stations with planted exploration MacGuffins!
- **Mod-Script Rules & Custom Statuses:** You can define custom scenario ailments/buffs/curses/moods in \`customStatuses[]\` (\`{ "id": "blighted", "name": "Blighted", "category": "ailment"|"buff"|"debuff"|"mental"|"social", "durationMinutes": 240, "skillCheckDelta": -12, "hpDeltaPerHour": -3, "curesWithTags": ["antidote","medical"], "narrativeCue": "Dark veins pulse beneath the skin." }\`), trigger them via enemy \`attackEffects[].applyStatusId\` or \`rules[]\` actions \`apply_status\` / \`clear_status\`, and customize interior floor textures & ambient clutter via \`geography.interiorTheme\` (\`floorStyle\`: \`"wood_planks"|"stone_slab"|"concrete"|"ceramic_tile"|"metal_grate"|"cave_earth"\`, \`floorColor\`, \`floorAltColor\`, \`ambientProps\`: \`["moss","cracks","clutter","puddles","ash","cobwebs","rugs"]\`, \`ambientColor\`)!
- **Mod-Script Rules:** You can code custom base & world behaviors in \`rules[]\` using triggers \`"on_sleep" | "on_barricade_hit" | "on_facility_built" | "on_tick"\`, conditions \`room_is_safehouse\`, \`room_has_facility(facilityId, minLevel)\`, \`room_barricade\`, \`room_condition\`, \`hour\`, \`chance\`, and actions \`consume_item\`, \`damage_pursuer\`, \`adjust_barricade\`, \`adjust_room_condition\`, \`adjust_room_noise\`, \`adjust_money\`, \`grant_item\`, \`unlock_goal\`, \`complete_goal\`, \`fail_goal\`, \`apply_status\`, \`clear_status\`!

${closingCta}`;
}

