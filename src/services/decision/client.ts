import type {
  CharacterAbility,
  CharacterProfile,
  DebugDecisionExchange,
  DecisionProviderKind,
  DecisionSettings,
  DecisionWorkerStatus,
  DicePresetId,
  GearItem,
  MechanicalDelta,
  MissConsequenceKind,
  SceneBeatPhase,
  SubmitEntryKind,
  SuggestedChoice,
  WorldConfig,
} from '../../types/rpg';
import { recordDecisionExchange } from '../debug/debugMode';
import { inspectActionCapabilities } from '../rpg/loadout';
import { assessActionRisk, diceIdForCount, getDiceSpec } from '../rpg/mechanics';
import { resolveWorldRuleset } from '../rpg/ruleset';

export interface DecisionQuestionSpec {
  key: string;
  type: 'noul' | 'choice' | 'score';
  question: string;
  /** Semantic labels for `choice` / `score` (for `noul`, mapped to ['yes', 'no']). */
  options?: { value: string; label: string }[];
  hypothesisTemplate?: string;
}

export interface DecisionAnswer {
  value: string | number | boolean;
  confidence: number;
  probabilities?: Record<string, number>;
}

export interface PreRollJudgment {
  requiresRoll: boolean;
  category: string;
  diceCount: number;
  diceId: DicePresetId;
  missConsequence: MissConsequenceKind;
  claimsImpossible: boolean;
  reason: string;
  source: DecisionProviderKind;
  model: string;
  latencyMs: number;
}

export interface PostNarrationJudgment {
  contradictsLedger: boolean;
  contradictionConfidence: number;
  nodeCleared: boolean;
  suggestedPhase?: SceneBeatPhase;
  source: DecisionProviderKind;
  model: string;
  latencyMs: number;
}

interface PendingWorkerReq {
  resolve: (val: {
    results?: Record<string, { labels: string[]; scores: number[] }>;
    backend?: string;
  }) => void;
  reject: (err: Error) => void;
}

let decisionWorker: Worker | null = null;
let workerStatus: DecisionWorkerStatus = { state: 'idle' };
const pendingRequests = new Map<string, PendingWorkerReq>();
const statusListeners = new Set<(s: DecisionWorkerStatus) => void>();
let reqSeq = 0;

function emitStatus(next: DecisionWorkerStatus) {
  workerStatus = next;
  for (const fn of statusListeners) fn(next);
}

export function getDecisionWorkerStatus(): DecisionWorkerStatus {
  return workerStatus;
}

export function subscribeDecisionWorkerStatus(
  listener: (s: DecisionWorkerStatus) => void
): () => void {
  statusListeners.add(listener);
  listener(workerStatus);
  return () => statusListeners.delete(listener);
}

function getOrCreateWorker(): Worker | null {
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    return null;
  }
  if (decisionWorker) return decisionWorker;

  try {
    const worker = new Worker(new URL('../../workers/decision.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as
        | {
            type: 'STATUS';
            state: 'loading' | 'ready' | 'error';
            model: string;
            progress?: number;
            backend?: string;
            error?: string;
          }
        | {
            type: 'RESULT';
            id: string;
            ok: boolean;
            results?: Record<string, { labels: string[]; scores: number[] }>;
            backend?: string;
            error?: string;
          };

      if (!data) return;
      if (data.type === 'STATUS') {
        emitStatus({
          state: data.state,
          model: data.model,
          progress: data.progress,
          backend: data.backend,
          error: data.error,
        });
        return;
      }

      if (data.type === 'RESULT') {
        const pending = pendingRequests.get(data.id);
        if (!pending) return;
        pendingRequests.delete(data.id);
        if (data.ok) {
          pending.resolve({ results: data.results, backend: data.backend });
        } else {
          pending.reject(new Error(data.error || 'Decision worker failed.'));
        }
      }
    };

    worker.onerror = (err) => {
      const msg = err.message || 'ONNX decision worker crashed.';
      emitStatus({ state: 'error', error: msg });
      for (const pending of pendingRequests.values()) {
        pending.reject(new Error(msg));
      }
      pendingRequests.clear();
      decisionWorker = null;
    };

    decisionWorker = worker;
    return worker;
  } catch (err) {
    emitStatus({
      state: 'error',
      error: err instanceof Error ? err.message : 'Unable to start decision worker.',
    });
    return null;
  }
}

export async function warmupDecisionModel(modelId: string): Promise<void> {
  const worker = getOrCreateWorker();
  if (!worker) throw new Error('Web Workers are unavailable in this browser.');
  const id = `dec-load-${++reqSeq}`;
  await new Promise<void>((resolve, reject) => {
    pendingRequests.set(id, {
      resolve: () => resolve(),
      reject,
    });
    worker.postMessage({ type: 'LOAD', id, modelId });
  });
}

async function runOnnxClassify(
  modelId: string,
  premise: string,
  questions: DecisionQuestionSpec[],
  timeoutMs = 7500
): Promise<Record<string, DecisionAnswer>> {
  const worker = getOrCreateWorker();
  if (!worker) throw new Error('Web Worker unavailable');

  const tasks = questions.map((q) => {
    if (q.type === 'noul') {
      return {
        key: q.key,
        premise,
        labels: [q.question, `Not: ${q.question}`],
        multiLabel: false,
        hypothesisTemplate: q.hypothesisTemplate || 'In this RPG turn, {}.',
      };
    }
    return {
      key: q.key,
      premise,
      labels: (q.options || []).map((o) => o.label),
      multiLabel: false,
      hypothesisTemplate: q.hypothesisTemplate || 'This RPG turn involves {}.',
    };
  });

  const id = `dec-cls-${++reqSeq}`;
  const raw = await new Promise<Record<string, { labels: string[]; scores: number[] }>>(
    (resolve, reject) => {
      const timer = window.setTimeout(() => {
        pendingRequests.delete(id);
        reject(new Error('ONNX decision model timed out'));
      }, timeoutMs);

      pendingRequests.set(id, {
        resolve: (val) => {
          window.clearTimeout(timer);
          resolve(val.results || {});
        },
        reject: (err) => {
          window.clearTimeout(timer);
          reject(err);
        },
      });
      worker.postMessage({ type: 'CLASSIFY', id, modelId, tasks });
    }
  );

  const answers: Record<string, DecisionAnswer> = {};
  for (const q of questions) {
    const out = raw[q.key];
    if (!out || out.labels.length === 0) continue;

    if (q.type === 'noul') {
      const yesIdx = out.labels.findIndex((l) => l === q.question);
      const yesProb = yesIdx >= 0 ? out.scores[yesIdx] ?? 0.5 : 0.5;
      answers[q.key] = {
        value: yesProb >= 0.5,
        confidence: Number(yesProb.toFixed(3)),
        probabilities: { yes: Number(yesProb.toFixed(3)), no: Number((1 - yesProb).toFixed(3)) },
      };
    } else if (q.options && q.options.length > 0) {
      const probMap: Record<string, number> = {};
      let bestVal = q.options[0].value;
      let bestScore = -1;
      for (const opt of q.options) {
        const idx = out.labels.indexOf(opt.label);
        const score = idx >= 0 ? out.scores[idx] ?? 0 : 0;
        probMap[opt.value] = Number(score.toFixed(3));
        if (score > bestScore) {
          bestScore = score;
          bestVal = opt.value;
        }
      }
      answers[q.key] = {
        value: q.type === 'score' ? Number(bestVal) : bestVal,
        confidence: Number(Math.max(0, bestScore).toFixed(3)),
        probabilities: probMap,
      };
    }
  }

  return answers;
}

/**
 * Calls the System One / OpenRouter Decisions API (Jev 1.14 / Kev-4B / self-hosted Kev).
 * Normalizes both OpenRouter Alpha Decisions and standard `/v1/systemone` response formats.
 */
async function runSystemOneApi(
  settings: DecisionSettings,
  state: Record<string, unknown>,
  questions: DecisionQuestionSpec[],
  timeoutMs = 6000
): Promise<Record<string, DecisionAnswer>> {
  const url = settings.apiBaseUrl.trim();
  if (!url) throw new Error('Decision API URL is blank.');

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  const apiQuestions = questions.map((q) => {
    if (q.type === 'noul') {
      return { id: q.key, type: 'noul', question: q.question };
    }
    if (q.type === 'score') {
      return {
        id: q.key,
        type: 'score',
        question: q.question,
        options: (q.options || []).map((o) => o.label),
      };
    }
    return {
      id: q.key,
      type: 'choice',
      question: q.question,
      options: (q.options || []).map((o) => o.value),
    };
  });

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (settings.apiKey.trim()) {
      headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model: settings.apiModel.trim() || 'jaredpalmer/kev-4b',
        state,
        questions: apiQuestions,
      }),
    });

    if (!res.ok) {
      throw new Error(`Decision API HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      answers?: Array<{
        id?: string;
        key?: string;
        value?: unknown;
        answer?: unknown;
        confidence?: number;
        probability?: number;
        probabilities?: Record<string, number>;
      }>;
      results?: Record<string, { value?: unknown; confidence?: number; probabilities?: Record<string, number> }>;
    };

    const answers: Record<string, DecisionAnswer> = {};
    if (Array.isArray(json.answers)) {
      for (const a of json.answers) {
        const key = a.id || a.key;
        if (!key) continue;
        const rawVal = a.value ?? a.answer;
        const conf = typeof a.confidence === 'number' ? a.confidence : a.probability ?? 0.7;
        answers[key] = {
          value: rawVal as string | number | boolean,
          confidence: Number(conf.toFixed(3)),
          ...(a.probabilities ? { probabilities: a.probabilities } : {}),
        };
      }
    } else if (json.results && typeof json.results === 'object') {
      for (const [key, item] of Object.entries(json.results)) {
        answers[key] = {
          value: item.value as string | number | boolean,
          confidence: Number((item.confidence ?? 0.7).toFixed(3)),
          ...(item.probabilities ? { probabilities: item.probabilities } : {}),
        };
      }
    }

    return answers;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Clean D&D Context-Aware Miss Consequence mapper.
 * Ensures failed Stealth, Social, Scavenge/Tech, or non-combat Arcane checks produce logical
 * tabletop consequences instead of blind HP subtraction!
 */
export function inferDefaultMissConsequence(
  category: string | null | undefined,
  actionText: string,
  scenePhase?: SceneBeatPhase
): MissConsequenceKind {
  if (scenePhase === 'loot_round') return 'threat_spike';
  const cat = (category || '').toLowerCase();
  const text = actionText.toLowerCase();

  // 1. Trust explicit category first so "Social Risk: bluff the guard" never misclassifies as combat
  if (cat.includes('combat')) return 'hp_damage';
  if (cat.includes('stealth')) return 'threat_spike';
  if (cat.includes('social')) return 'social_fallout';
  if (cat.includes('arcane')) return 'resource_drain';
  if (
    cat.includes('breach') ||
    cat.includes('tech') ||
    cat.includes('scavenge') ||
    cat.includes('survival') ||
    cat.includes('craft')
  ) {
    return /\b(live wire|electric|cable|bomb|mine|acid|fire|trap)\b/.test(text)
      ? 'hp_damage'
      : 'threat_spike';
  }
  if (cat.includes('athletics')) return 'condition_only';

  // 2. Fall back to action verbs in free text
  if (/\b(attack|strike|slash|stab|shoot|punch|kick|tackle|fight|duel|ambush|charge|parry)\b/.test(text)) {
    return 'hp_damage';
  }
  if (/\b(sneak|hide|creep|steal|pickpocket|slip past|quiet|shadow)\b/.test(text)) {
    return 'threat_spike';
  }
  if (/\b(persuade|convince|bluff|lie|intimidate|bribe|haggle|charm|interrogate|negotiate|talk)\b/.test(text)) {
    return 'social_fallout';
  }
  if (/\b(cast|spell|ritual|channel|enchant|ward|magic)\b/.test(text)) {
    return 'resource_drain';
  }
  if (/\b(hack|lockpick|pry|search|scavenge|repair|fix|wire|decrypt|bypass|loot)\b/.test(text)) {
    return /\b(live wire|electric|cable|bomb|mine|acid|fire|trap)\b/.test(text)
      ? 'hp_damage'
      : 'threat_spike';
  }
  if (/\b(climb|leap|jump|vault|sprint|dodge|balance)\b/.test(text)) {
    return 'condition_only';
  }
  return 'threat_spike';
}

function mapCategorySlugToLabel(slug: string): string {
  const s = slug.toLowerCase();
  if (s === 'combat') return 'Combat';
  if (s === 'stealth') return 'Stealth';
  if (s === 'social') return 'Social Risk';
  if (s === 'scavenge_tech') return 'Breach & Tech';
  if (s === 'arcane') return 'Arcane';
  if (s === 'athletics') return 'Athletics';
  return 'Check';
}

function computeHeuristicDifficulty(params: {
  world: WorldConfig;
  category: string;
  content: string;
  hasCapabilityIssue: boolean;
}): number {
  const baseCount = getDiceSpec(params.world.dicePreset || '2d6').count;
  let count = baseCount;
  const threat = params.world.scene?.threatProgress ?? 0;
  const phase = params.world.scene?.phase ?? 'standard';
  const lower = params.content.toLowerCase();

  if (phase === 'climax' || phase === 'ambush' || threat >= 4) {
    count += 1;
  }
  if (params.hasCapabilityIssue) {
    count += 1;
  }
  if (/\b(impossible|desperate|armored|massive|boss|vault|blindfolded|single-handed)\b/.test(lower)) {
    count += 1;
  }
  if (phase === 'breather' || /\b(simple|careful|basic|small|nearby)\b/.test(lower)) {
    count -= 1;
  }
  return Math.max(1, Math.min(6, count));
}

const PRE_ROLL_QUESTIONS: DecisionQuestionSpec[] = [
  {
    key: 'requires_roll',
    type: 'noul',
    question: 'a risky, contested, or uncertain action that requires a dice roll',
    hypothesisTemplate: 'This player move is {}.',
  },
  {
    key: 'action_category',
    type: 'choice',
    question: 'Primary tabletop RPG check category',
    options: [
      { value: 'combat', label: 'physical fighting, melee combat, or shooting enemies' },
      { value: 'stealth', label: 'sneaking, hiding, creeping quietly, or stealing unseen' },
      { value: 'social', label: 'persuading, bluffing, intimidating, or negotiating with people' },
      { value: 'scavenge_tech', label: 'hacking, lockpicking, repairing, crafting, or scavenging supplies' },
      { value: 'athletics', label: 'climbing, jumping, sprinting, dodging, or physical acrobatics' },
      { value: 'arcane', label: 'casting magic spells, rituals, or supernatural powers' },
    ],
  },
  {
    key: 'difficulty_dice',
    type: 'score',
    question: 'Challenge difficulty tier from Easy (1d6) to Extreme (5d6)',
    options: [
      { value: '1', label: 'an easy routine task with little opposition' },
      { value: '2', label: 'a standard risky tabletop action' },
      { value: '3', label: 'a hard high-stakes action under active danger' },
      { value: '4', label: 'a brutal desperate stunt against overwhelming odds' },
      { value: '5', label: 'a near-impossible extreme feat against lethal opposition' },
    ],
  },
  {
    key: 'miss_consequence',
    type: 'choice',
    question: 'Most logical tabletop consequence if this action fails',
    options: [
      { value: 'hp_damage', label: 'physical injury or losing health from combat or a deadly trap' },
      { value: 'threat_spike', label: 'making noise, blowing cover, alerting enemies, or raising threat' },
      { value: 'social_fallout', label: 'social rejection, losing trust, or angering an NPC without physical injury' },
      { value: 'resource_drain', label: 'wasting stamina, mana, charge, or effort without physical injury' },
      { value: 'condition_only', label: 'tripping, getting pinned, or losing footing without severe injury' },
    ],
  },
];

/**
 * Unified Pre-Roll Action Judge.
 * Runs Browser ONNX NLI (~25MB MobileBERT default), System One API (Jev/Kev), or instant Heuristic,
 * while strictly keeping Engine Law (Downed, magicAllowed, ownership, explicit GM choice tags) authoritative!
 */
export async function judgePreRollAction(params: {
  world: WorldConfig;
  player?: CharacterProfile | null;
  kind: SubmitEntryKind;
  content: string;
  forceRoll?: boolean;
  selectedChoice?: SuggestedChoice | null;
  linkedItem?: GearItem | null;
  linkedAbility?: CharacterAbility | null;
  settings: DecisionSettings;
}): Promise<PreRollJudgment> {
  const startedAt = performance.now();
  const { world, player, kind, content, forceRoll, selectedChoice, settings } = params;
  const clean = content.trim();

  // OOC, Pass, or empty bypasses decision model completely
  if (kind === 'ooc' || kind === 'pass' || !clean) {
    return {
      requiresRoll: false,
      category: 'Safe',
      diceCount: getDiceSpec(world.dicePreset || '2d6').count,
      diceId: world.dicePreset || '2d6',
      missConsequence: 'threat_spike',
      claimsImpossible: false,
      reason: 'No roll needed',
      source: 'heuristic',
      model: 'engine-law',
      latencyMs: 0,
    };
  }

  const ruleset = resolveWorldRuleset(world);
  const localRisk = assessActionRisk(kind, clean, { forceRoll });
  const capability = player
    ? inspectActionCapabilities({
        content: clean,
        player,
        world,
        usedItemId: params.linkedItem?.id,
        usedAbilityId: params.linkedAbility?.id,
      })
    : null;
  const hasCapabilityIssue =
    capability?.status === 'no_magic' || capability?.status === 'unowned_improvised';

  const choiceDirected = Boolean(
    selectedChoice && !selectedChoice.openEnded && selectedChoice.llmDirected && kind === 'action'
  );

  // Build baseline heuristic judgment (always ready in 0ms as safety floor & fallback)
  let requiresRoll =
    hasCapabilityIssue ||
    Boolean(forceRoll) ||
    (choiceDirected ? Boolean(selectedChoice?.autoRoll) : localRisk.requiresRoll);
  let category =
    selectedChoice?.rollCategory ||
    localRisk.category ||
    params.linkedAbility?.category ||
    'Check';
  let diceCount =
    selectedChoice?.diceCount ??
    computeHeuristicDifficulty({ world, category, content: clean, hasCapabilityIssue });
  let missConsequence = inferDefaultMissConsequence(category, clean, world.scene?.phase);
  let source: DecisionProviderKind = 'heuristic';
  let modelLabel = 'local-heuristic';
  let answers: Record<string, DecisionAnswer> = {};
  let fallbackUsed = false;
  let errorMsg: string | undefined;

  const statePayload = {
    location: world.location,
    threat: world.scene?.threatLabel || world.sceneThreat,
    threatClock: world.scene ? `${world.scene.threatProgress}/${world.scene.threatMax}` : '0/6',
    phase: world.scene?.phase || 'standard',
    genre: ruleset.genre,
    magicAllowed: ruleset.magicAllowed,
    kind,
    playerAction: clean,
    ownedGear: player?.gear.map((g) => g.name) ?? [],
  };

  // Run ONNX NLI only when already loaded OR explicitly chosen as active provider (skip dialogue unless forced)
  const shouldQueryModel =
    settings.provider !== 'heuristic' && (kind === 'action' || Boolean(forceRoll));

  if (shouldQueryModel) {
    const premise = `Scene: ${world.location}. Active threat: ${
      world.scene?.threatLabel || world.sceneThreat || 'moderate danger'
    }. Player attempts: "${clean}"`;

    try {
      if (settings.provider === 'onnx') {
        // Non-blocking behavior: if ONNX worker isn't loaded yet, trigger background warmup and use instant heuristic on this turn so gameplay never stalls on first click!
        if (workerStatus.state === 'ready' && workerStatus.model === settings.onnxModel.trim()) {
          answers = await runOnnxClassify(settings.onnxModel, premise, PRE_ROLL_QUESTIONS);
          source = 'onnx';
          modelLabel = `${settings.onnxModel} (${workerStatus.backend || 'wasm'})`;
        } else {
          if (workerStatus.state === 'idle') {
            void warmupDecisionModel(settings.onnxModel).catch(() => {});
          }
          fallbackUsed = true;
        }
      } else if (settings.provider === 'systemone-api') {
        answers = await runSystemOneApi(settings, statePayload, PRE_ROLL_QUESTIONS);
        source = 'systemone-api';
        modelLabel = settings.apiModel || 'systemone-api';
      }
    } catch (err) {
      fallbackUsed = true;
      errorMsg = err instanceof Error ? err.message : 'Decision backend failed';
    }
  }

  // Merge high-confidence decision model answers while keeping Engine Law & explicit LLM choice tags authoritative
  if (source !== 'heuristic' && Object.keys(answers).length > 0) {
    const rollAns = answers.requires_roll;
    if (!forceRoll && !hasCapabilityIssue && !choiceDirected && rollAns) {
      if (rollAns.confidence >= 0.66) requiresRoll = true;
      else if (rollAns.confidence <= 0.34 && !localRisk.requiresRoll) requiresRoll = false;
    }

    const catAns = answers.action_category;
    if (!selectedChoice?.rollCategory && catAns && catAns.confidence >= 0.36 && typeof catAns.value === 'string') {
      category = mapCategorySlugToLabel(catAns.value);
    }

    const diffAns = answers.difficulty_dice;
    if (!selectedChoice?.diceCount && diffAns && diffAns.confidence >= 0.28) {
      const parsedCount = Number(diffAns.value);
      if (Number.isFinite(parsedCount) && parsedCount >= 1 && parsedCount <= 6) {
        diceCount = Math.max(1, Math.min(6, Math.round(parsedCount)));
        if (hasCapabilityIssue) diceCount = Math.min(6, diceCount + 1);
      }
    }

    const missAns = answers.miss_consequence;
    if (
      missAns &&
      missAns.confidence >= 0.32 &&
      typeof missAns.value === 'string' &&
      ['hp_damage', 'threat_spike', 'condition_only', 'resource_drain', 'social_fallout'].includes(
        missAns.value
      )
    ) {
      missConsequence = missAns.value as MissConsequenceKind;
    }
  }

  // Hard D&D fairness guard: spoken dialogue or loot rounds never default to blind HP damage
  if (kind === 'dialogue' && missConsequence === 'hp_damage') {
    missConsequence = 'social_fallout';
  }
  if (world.scene?.phase === 'loot_round' && missConsequence === 'hp_damage') {
    missConsequence = 'threat_spike';
  }

  const diceId = diceIdForCount(diceCount);
  const spec = getDiceSpec(diceId);
  const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
  const reason = requiresRoll
    ? `${spec.id} (${spec.difficultyLabel}) · ${category}`
    : localRisk.reason || 'Safe move (no roll)';

  const verdict = {
    requiresRoll,
    category,
    diceId,
    diceCount,
    difficulty: spec.difficultyLabel,
    missConsequence,
    claimsImpossible: hasCapabilityIssue,
  };

  recordDecisionExchange({
    id: `dec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    stage: 'pre_roll',
    provider: source,
    model: modelLabel,
    latencyMs,
    stateSummary: statePayload,
    questions: PRE_ROLL_QUESTIONS.map((q) => ({
      key: q.key,
      type: q.type,
      question: q.question,
      options: q.options?.map((o) => `${o.value}: ${o.label}`),
    })),
    answers,
    verdict,
    ...(fallbackUsed ? { fallbackUsed: true } : {}),
    ...(errorMsg ? { error: errorMsg } : {}),
  });

  return {
    requiresRoll,
    category,
    diceCount,
    diceId,
    missConsequence,
    claimsImpossible: hasCapabilityIssue,
    reason,
    source,
    model: modelLabel,
    latencyMs,
  };
}

const POST_NARRATION_QUESTIONS: DecisionQuestionSpec[] = [
  {
    key: 'contradicts_ledger',
    type: 'noul',
    question: 'the narration contradicts the dice failure or teleports away from the current location',
    hypothesisTemplate: 'In this tabletop RPG response, {}.',
  },
  {
    key: 'node_cleared',
    type: 'noul',
    question: 'the party has clearly overcome the room hazard or completed the scene objective',
    hypothesisTemplate: 'In this tabletop RPG response, {}.',
  },
  {
    key: 'next_beat_phase',
    type: 'choice',
    question: 'Best tabletop pacing beat for the next round',
    options: [
      { value: 'standard', label: 'ongoing tension and tactical exploration' },
      { value: 'loot_round', label: 'a loot round with unlocked supplies, salvage, or treasure' },
      { value: 'bonus_round', label: 'a bonus momentum round where the party has a clear upper hand' },
      { value: 'breather', label: 'a quiet safe breather to regroup and catch breath' },
      { value: 'ambush', label: 'a sudden ambush, trap, or dangerous enemy strike' },
      { value: 'climax', label: 'a climactic showdown or final high-stakes confrontation' },
    ],
  },
];

/**
 * Post-Narration Drift & Beat Gatekeeper.
 * Audits GM prose against the resolved turn ledger before committing it to the chronicle.
 */
export async function judgePostNarration(params: {
  world: WorldConfig;
  recentDeltas: MechanicalDelta[];
  gmProse: string;
  parsedPhase?: SceneBeatPhase;
  settings: DecisionSettings;
}): Promise<PostNarrationJudgment> {
  const startedAt = performance.now();
  const { world, recentDeltas, gmProse, parsedPhase, settings } = params;

  if (!settings.driftGateEnabled || settings.provider === 'heuristic') {
    return {
      contradictsLedger: false,
      contradictionConfidence: 0,
      nodeCleared: false,
      suggestedPhase: parsedPhase,
      source: 'heuristic',
      model: 'local-heuristic',
      latencyMs: 0,
    };
  }

  const ledgerSummary =
    recentDeltas.length > 0
      ? recentDeltas.map((d) => `${d.actorName}: ${d.summary}`).join(' | ')
      : 'No roll failures this round.';
  const compactProse = gmProse.trim().slice(0, 650);
  const statePayload = {
    location: world.location,
    objective: world.scene?.objectiveLabel || world.title,
    resolvedLedger: ledgerSummary,
    gmProse: compactProse,
  };

  let source: DecisionProviderKind = 'heuristic';
  let modelLabel = 'local-heuristic';
  let answers: Record<string, DecisionAnswer> = {};
  let fallbackUsed = false;
  let errorMsg: string | undefined;

  try {
    if (settings.provider === 'onnx') {
      if (workerStatus.state === 'ready' && workerStatus.model === settings.onnxModel.trim()) {
        const premise = `Location: ${world.location}. Resolved outcome: ${ledgerSummary}. GM wrote: "${compactProse}"`;
        answers = await runOnnxClassify(settings.onnxModel, premise, POST_NARRATION_QUESTIONS, 6000);
        source = 'onnx';
        modelLabel = `${settings.onnxModel} (${workerStatus.backend || 'wasm'})`;
      } else {
        fallbackUsed = true;
      }
    } else if (settings.provider === 'systemone-api') {
      answers = await runSystemOneApi(settings, statePayload, POST_NARRATION_QUESTIONS, 5500);
      source = 'systemone-api';
      modelLabel = settings.apiModel || 'systemone-api';
    }
  } catch (err) {
    fallbackUsed = true;
    errorMsg = err instanceof Error ? err.message : 'Post-narration decision check failed';
  }

  const hadFailureInLedger = recentDeltas.some(
    (d) => (d.hpDelta && d.hpDelta < 0) || /miss|backfire|bleed|downed|exposed/i.test(d.summary)
  );
  const contraAns = answers.contradicts_ledger;
  const contradictionConfidence = contraAns ? contraAns.confidence : 0;
  // Require high confidence (>= 0.84) AND an actual failure/location anchor before triggering a retry
  const contradictsLedger = Boolean(
    source !== 'heuristic' &&
      hadFailureInLedger &&
      contraAns &&
      contraAns.value === true &&
      contradictionConfidence >= 0.84
  );

  const clearAns = answers.node_cleared;
  const nodeCleared = Boolean(
    source !== 'heuristic' && clearAns && clearAns.value === true && clearAns.confidence >= 0.78
  );

  let suggestedPhase = parsedPhase;
  const phaseAns = answers.next_beat_phase;
  const activeNodeKind = world.campaignMap?.nodes.find(
    (n) => n.id === world.campaignMap?.activeNodeId
  )?.kind;
  const highThreat = (world.scene?.threatProgress ?? 0) >= 3;

  // Require high confidence (>= 0.78) so tiny NLI models never hallucinate LOOT ROUND during an ambush!
  if (
    !suggestedPhase &&
    source !== 'heuristic' &&
    phaseAns &&
    phaseAns.confidence >= 0.78 &&
    typeof phaseAns.value === 'string' &&
    ['standard', 'loot_round', 'bonus_round', 'breather', 'ambush', 'climax'].includes(
      phaseAns.value
    )
  ) {
    const candidate = phaseAns.value as SceneBeatPhase;
    const blockedCalmPhase =
      (candidate === 'loot_round' || candidate === 'breather') &&
      (highThreat || activeNodeKind === 'monster' || activeNodeKind === 'boss');
    if (!blockedCalmPhase) {
      suggestedPhase = candidate;
    }
  }

  const latencyMs = Math.max(0, Math.round(performance.now() - startedAt));
  const verdict = {
    contradictsLedger,
    contradictionConfidence,
    nodeCleared,
    suggestedPhase: suggestedPhase || 'standard',
  };

  if (source !== 'heuristic' || errorMsg) {
    recordDecisionExchange({
      id: `dec-post-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      stage: 'post_narration',
      provider: source,
      model: modelLabel,
      latencyMs,
      stateSummary: statePayload,
      questions: POST_NARRATION_QUESTIONS.map((q) => ({
        key: q.key,
        type: q.type,
        question: q.question,
        options: q.options?.map((o) => `${o.value}: ${o.label}`),
      })),
      answers,
      verdict,
      ...(fallbackUsed ? { fallbackUsed: true } : {}),
      ...(errorMsg ? { error: errorMsg } : {}),
    });
  }

  return {
    contradictsLedger,
    contradictionConfidence,
    nodeCleared,
    suggestedPhase,
    source,
    model: modelLabel,
    latencyMs,
  };
}

export type { DebugDecisionExchange };
