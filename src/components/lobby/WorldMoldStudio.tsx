import { useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CloudRain,
  Code2,
  Coins,
  Copy,
  Download,
  Gauge,
  Heart,
  Image as ImageIcon,
  Loader2,
  Map as MapIcon,
  Palette,
  Play,
  Plus,
  Save,
  Sliders,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { generateImage } from '../../services/image/client';
import { createHealthyBody } from '../../services/sim/body';
import { createInitialNeeds } from '../../services/sim/physiology';
import { evaluateWorldRules } from '../../services/sim/rulesEngine';
import {
  formatRuleActionDsl,
  formatRuleConditionDsl,
  formatWorldRuleDsl,
  parseWorldRuleDsl,
} from '../../services/sim/ruleDsl';
import { mergeWorldSchemaPatch } from '../../services/sim/schemaPatch';
import { buildScoreUpgradePrompt, evaluateScenarioDepth } from '../../services/sim/scenarioGrader';
import { sanitizeGoalDef } from '../../services/sim/goals';
import { sanitizeInlineSvg } from '../../services/sim/svgSanitize';
import {
  DEFAULT_FATE_TOKEN,
  ensureCharacterMeters,
  GM_PERSONA_PRESETS,
  NARRATOR_VOICE_PRESETS,
  guessMeterStyleLocal,
  sanitizeInhabitantDef,
  slugifyMeterId,
} from '../../services/sim/worldSchema';
import { useRpgStore } from '../../store/useRpgStore';
import type {
  GearItem,
  InhabitantFaction,
  MeterBoundaryBehavior,
  RuleTriggerKind,
  ScenarioMeterDef,
  ScenarioWeatherDef,
  WorldConfig,
  WorldContentTone,
  WorldSchema,
} from '../../types/rpg';
import { SchemaIcon } from '../SchemaIcon';

type MoldSubTab = 'story' | 'meters' | 'rules' | 'cast' | 'kits' | 'map' | 'weather';

interface WorldMoldStudioProps {
  schema: WorldSchema;
  worldTitle: string;
  worldSetting: string;
  worldOpeningScene?: string;
  /** When provided, unifies Campaign Story & World Mold into one seamless non-fragmented Scenario Studio. */
  storyTabContent?: ReactNode;
  onChange: (next: WorldSchema) => void;
  onApplyWorldTextPatch?: (
    patch: Partial<
      Pick<WorldConfig, 'title' | 'location' | 'sceneThreat' | 'setting' | 'openingScene' | 'memoryNotes'>
    >
  ) => void;
  onSaveAsCustomPreset?: () => void;
  onSaveAsNewPreset?: () => void;
  isUpdatingExistingPreset?: boolean;
}

const BOUNDARY_OPTIONS: { value: MeterBoundaryBehavior; label: string }[] = [
  { value: 'drain_hp', label: 'Drain HP Buffer (-16/hr)' },
  { value: 'none', label: 'None (Visual Only)' },
  { value: 'incapacitate', label: 'Incapacitate' },
  { value: 'inflict_wound', label: 'Inflict Wound' },
  { value: 'spawn_enemy', label: 'Spawn Encounter' },
  { value: 'peak_reset', label: 'Peak Reset' },
];

export function WorldMoldStudio({
  schema,
  worldTitle,
  worldSetting,
  worldOpeningScene,
  storyTabContent,
  onChange,
  onSaveAsCustomPreset,
  onSaveAsNewPreset,
  isUpdatingExistingPreset = false,
}: WorldMoldStudioProps) {
  const isUnified = Boolean(storyTabContent);
  const [open, setOpen] = useState(isUnified);
  const [subTab, setSubTab] = useState<MoldSubTab>(isUnified ? 'story' : 'meters');
  const [showScoreDetails, setShowScoreDetails] = useState(false);

  const [copiedBadge, setCopiedBadge] = useState<string | null>(null);

  // Quick-add inputs
  const [newMeterName, setNewMeterName] = useState('');
  const [dslInput, setDslInput] = useState('');
  const [dryRunResult, setDryRunResult] = useState<string | null>(null);
  const [heartInput, setHeartInput] = useState(() =>
    schema.uiTheme.heartIcon?.kind === 'emoji'
      ? schema.uiTheme.heartIcon.value
      : schema.uiTheme.heartIcon?.kind === 'svg'
        ? schema.uiTheme.heartIcon.svg
        : ''
  );
  const [newWeatherName, setNewWeatherName] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [newItemMeterId, setNewItemMeterId] = useState('');
  const [newItemMeterDelta, setNewItemMeterDelta] = useState('25');

  // Visual Rule Composer state
  const [visRuleName, setVisRuleName] = useState('');
  const [visTrigger, setVisTrigger] = useState<RuleTriggerKind>('on_tick');
  const [visCond, setVisCond] = useState('room.dark');
  const [visAction, setVisAction] = useState('toast("Something stirs in the dark!", warning)');
  const [visHint, setVisHint] = useState('');

  // Inhabitants / Bestiary & Drops state
  const [newInhName, setNewInhName] = useState('');
  const [newInhFaction, setNewInhFaction] = useState<InhabitantFaction>('enemy');
  const [newInhRole, setNewInhRole] = useState('');
  const [newInhEmoji, setNewInhEmoji] = useState('👹');
  const [spriteBusyId, setSpriteBusyId] = useState<string | null>(null);
  const [dropDraftById, setDropDraftById] = useState<
    Record<string, { itemName: string; chance: string; moneyMax: string }>
  >({});

  // Kits & Traits quick-add state
  const [newTraitKind, setNewTraitKind] = useState<'strength' | 'flaw'>('strength');
  const [newTraitName, setNewTraitName] = useState('');
  const [newStarterName, setNewStarterName] = useState('');
  const [newStarterTier, setNewStarterTier] = useState<'common' | 'uncommon' | 'rare'>('common');

  // Manual Goals & Contracts composer state
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [newGoalCondKind, setNewGoalCondKind] = useState<
    'survive_days' | 'reach_location' | 'collect_items' | 'defeat_target' | 'npc_survive_days' | 'npc_relation' | 'has_flag' | 'reach_currency'
  >('survive_days');
  const [newGoalTarget, setNewGoalTarget] = useState('');
  const [newGoalCount, setNewGoalCount] = useState('7');
  const [newGoalScope, setNewGoalScope] = useState<'party' | 'personal'>('party');
  const imageSettings = useRpgStore((s) => s.imageSettings);
  const hordeApiKey = useRpgStore((s) => s.llmSettings.hordeApiKey);
  const pushToast = useRpgStore((s) => s.pushToast);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBadge(label);
      setTimeout(() => setCopiedBadge(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleAddMeter = () => {
    const clean = newMeterName.trim();
    if (!clean || schema.meters.length >= 6) return;
    const guessed = guessMeterStyleLocal(clean);
    if (schema.meters.some((m) => m.id === guessed.id)) return;
    onChange({ ...schema, meters: [...schema.meters, guessed] });
    setNewMeterName('');
  };

  const updateMeter = (id: string, patch: Partial<ScenarioMeterDef>) => {
    onChange({
      ...schema,
      meters: schema.meters.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    });
  };

  const handleApplyHeartInput = (raw: string) => {
    setHeartInput(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      const nextTheme = { ...schema.uiTheme };
      delete nextTheme.heartIcon;
      onChange({ ...schema, uiTheme: nextTheme });
      return;
    }
    if (trimmed.startsWith('<svg')) {
      const safe = sanitizeInlineSvg(trimmed);
      if (safe) {
        onChange({
          ...schema,
          uiTheme: { ...schema.uiTheme, heartIcon: { kind: 'svg', svg: safe } },
        });
      }
      return;
    }
    onChange({
      ...schema,
      uiTheme: { ...schema.uiTheme, heartIcon: { kind: 'emoji', value: trimmed.slice(0, 8) } },
    });
  };

  const handleParseDslRules = () => {
    const parsed = parseWorldRuleDsl(dslInput);
    if (parsed.rules.length === 0) {
      setDryRunResult(
        parsed.warnings.join(' ') || 'No valid RULE: lines found. Use: RULE: Name | ON: on_tick | IF: ... | DO: ...'
      );
      return;
    }
    const merged = mergeWorldSchemaPatch(schema, { rules: parsed.rules }, 'merge');
    onChange(merged);
    setDslInput('');
    setDryRunResult(
      `Added ${parsed.rules.length} rule block${parsed.rules.length === 1 ? '' : 's'}${
        parsed.warnings.length > 0 ? ` (${parsed.warnings.length} warnings)` : ''
      }.`
    );
  };

  const handleDryRunRules = () => {
    const mockMeters = ensureCharacterMeters(undefined, schema);
    // Simulate a stressed dark-room state so creators immediately see which rules fire
    for (const m of schema.meters) {
      mockMeters[m.id] = m.polarity === 'higher_good' ? m.min : m.max;
    }
    const mockActor = {
      accountId: 'dry-run',
      peerId: 'dry-run',
      handle: 'tester',
      name: 'Test Survivor',
      persona: 'Dry-run simulation',
      role: 'host' as const,
      color: '#38bdf8',
      hp: 100,
      maxHp: 100,
      energy: 100,
      maxEnergy: 100,
      condition: 'Healthy',
      body: createHealthyBody(),
      needs: createInitialNeeds(),
      bodyTempC: 37.0,
      customMeters: mockMeters,
      inventory: [],
      gear: [],
      abilities: [],
    };
    const res = evaluateWorldRules({
      trigger: 'on_tick',
      actor: mockActor,
      schema,
      room: {
        id: 'mock-room',
        layer: 1,
        lane: 0,
        nextNodeIds: [],
        kind: 'incident',
        title: 'Dark Room',
        summary: '',
        objectiveLabel: '',
        threatLabel: '',
        entities: [],
        progressMax: 2,
        visited: true,
        cleared: false,
        indoor: false,
        lightLevel: 'dark',
      },
      clock: { totalMinutes: 1380, day: 1, hour: 23, minute: 0 },
      weather: schema.weathers[0]
        ? {
            kind: 'overcast',
            customId: schema.weathers[0].id,
            customLabel: schema.weathers[0].label,
            baseTempC: 10,
            ambientTempC: 10 + schema.weathers[0].tempOffsetC,
            wind: schema.weathers[0].wind,
          }
        : undefined,
      aloneInRoom: true,
      isDarkRoom: true,
      minutesElapsed: 60,
    });
    if (res.firedRuleNames.length === 0) {
      setDryRunResult('Dry-run (night, dark outdoors, alone, extreme meters): 0 on_tick rules fired.');
    } else {
      setDryRunResult(
        `Dry-run fired ${res.firedRuleNames.length}: ${res.firedRuleNames.join(', ')} -> ${res.events.join(' | ') || 'mutated meters'}`
      );
    }
  };

  const handleAddWeather = () => {
    const label = newWeatherName.trim();
    if (!label || schema.weathers.length >= 8) return;
    const id = slugifyMeterId(label);
    if (!id || schema.weathers.some((w) => w.id === id)) return;
    const created: ScenarioWeatherDef = {
      id,
      label: label.slice(0, 32),
      description: `${label} conditions outdoors.`,
      accentHex: '#38bdf8',
      icon: { kind: 'emoji', value: '🌩️' },
      tempOffsetC: -4,
      wind: 35,
      wetnessPerHour: 15,
      ambienceStyle: 'wind',
    };
    onChange({ ...schema, weathers: [...schema.weathers, created] });
    setNewWeatherName('');
  };

  const handleAddCustomItem = () => {
    const name = newItemName.trim();
    if (!name || schema.customItems.length >= 32) return;
    const deltaNum = Number(newItemMeterDelta);
    const created: GearItem = {
      id: `cust-${slugifyMeterId(name)}-${Date.now().toString(36).slice(-3)}`,
      name: name.slice(0, 36),
      kind: 'consumable',
      effect: 'utility',
      uses: 2,
      weightKg: 0.3,
      ...(newItemMeterId && Number.isFinite(deltaNum) && deltaNum !== 0
        ? { meterDeltas: { [newItemMeterId]: deltaNum } }
        : {}),
      tags: name
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3)
        .slice(0, 4),
    };
    onChange({ ...schema, customItems: [...schema.customItems, created] });
    setNewItemName('');
  };

  const handleAddInhabitant = () => {
    const clean = newInhName.trim();
    if (!clean) return;
    const list = schema.inhabitants ?? [];
    if (list.length >= 24) return;
    const item = sanitizeInhabitantDef({
      name: clean,
      faction: newInhFaction,
      role: newInhRole.trim() || (newInhFaction === 'friendly' ? 'Local ally' : newInhFaction === 'boss' ? 'Area boss' : 'Local hostile'),
      icon: { kind: 'emoji', value: newInhEmoji.trim().slice(0, 6) || (newInhFaction === 'friendly' ? '🧭' : newInhFaction === 'boss' ? '💀' : '👹') },
      vitality: newInhFaction === 'boss' ? 5 : newInhFaction === 'enemy' ? 3 : undefined,
      threatLevel: newInhFaction === 'boss' ? 3 : newInhFaction === 'enemy' ? 2 : undefined,
    });
    if (!item) return;
    onChange({ ...schema, inhabitants: [...list, item] });
    setNewInhName('');
    setNewInhRole('');
  };

  const handleGenerateInhabitantSprite = async (inhId: string) => {
    const target = (schema.inhabitants ?? []).find((i) => i.id === inhId);
    if (!target || spriteBusyId) return;
    setSpriteBusyId(inhId);
    try {
      const prompt = `JRPG character sprite portrait, centered bust on dark moody vignette background, crisp painterly tabletop RPG token art, ${target.name} (${target.role || target.faction})${target.description ? `, ${target.description}` : ''}, setting: ${worldSetting.slice(0, 120)}`;
      const res = await generateImage({
        prompt,
        aspect: 'avatar',
        imageSettings,
        hordeApiKey,
        onStatus: () => {},
      });
      onChange({
        ...schema,
        inhabitants: (schema.inhabitants ?? []).map((x) =>
          x.id === inhId ? { ...x, spriteDataUrl: res.imageDataUrl } : x
        ),
      });
      pushToast({
        variant: 'success',
        title: `Sprite ready for ${target.name}`,
        description: `Generated via ${res.model}.`,
      });
    } catch (err) {
      pushToast({
        variant: 'error',
        title: 'Sprite generation failed',
        description: err instanceof Error ? err.message : 'Check Image Gen settings.',
      });
    } finally {
      setSpriteBusyId(null);
    }
  };

  const summaryBits = [
    `${schema.meters.length} meter${schema.meters.length === 1 ? '' : 's'}`,
    `${schema.rules.length} rule${schema.rules.length === 1 ? '' : 's'}`,
    (schema.goals?.length ?? 0) > 0
      ? `${schema.goals?.length} goal${schema.goals?.length === 1 ? '' : 's'}`
      : '',
    `${schema.geography.mapRoomCount}R ${schema.geography.mapMode}`,
    (schema.inhabitants?.length ?? 0) > 0 ? `${schema.inhabitants?.length} cast` : '',
    schema.weathers.length > 0 ? `${schema.weathers.length} weather` : '',
  ].filter(Boolean);

  const depthReport = evaluateScenarioDepth(schema, {
    title: worldTitle,
    setting: worldSetting,
    openingScene: worldOpeningScene,
  });

  const gradeTone =
    depthReport.grade === 'S' || depthReport.grade === 'A'
      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
      : depthReport.grade === 'B'
        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
        : 'border-rose-500/50 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25';

  return (
    <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/55 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {isUnified ? (
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-200">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              World Builder
            </div>
            <div
              className="mt-0.5 truncate font-mono text-[10px] text-zinc-400"
              title={schema.geography.regionAnchor || undefined}
            >
              {summaryBits.join(' · ')}
              {schema.geography.regionAnchor ? ` · ${schema.geography.regionAnchor}` : ''}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            {open ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-violet-300" />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-violet-300" />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-violet-200">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-400" />
                World Mold Studio
              </div>
              <div
                className="mt-0.5 truncate font-mono text-[10px] text-zinc-400"
                title={schema.geography.regionAnchor || undefined}
              >
                {summaryBits.join(' · ')}
                {schema.geography.regionAnchor ? ` · ${schema.geography.regionAnchor}` : ''}
              </div>
            </div>
          </button>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowScoreDetails((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[11px] font-bold transition ${gradeTone}`}
            title="Click to inspect Scenario Capability Score & copy a targeted AI upgrade prompt"
          >
            <Gauge className="h-3 w-3" />
            <span>
              {depthReport.total}/100 · {depthReport.grade}
            </span>
          </button>
          <button
            type="button"
            onClick={() =>
              void copyText(
                JSON.stringify({ title: worldTitle, setting: worldSetting, schema }, null, 2),
                'json'
              )
            }
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-amber-400 hover:text-zinc-100"
            title="Copy this World Mold as JSON to share or back up"
          >
            {copiedBadge === 'json' ? <Check className="h-3 w-3 text-emerald-400" /> : <Download className="h-3 w-3" />}
            {copiedBadge === 'json' ? 'Copied' : 'Export JSON'}
          </button>
          {onSaveAsCustomPreset && (
            <button
              type="button"
              onClick={onSaveAsCustomPreset}
              className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2.5 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25"
              title={
                isUpdatingExistingPreset
                  ? 'Update this existing saved scenario preset'
                  : 'Save this full campaign + Stat Modules as a reusable Quick Preset'
              }
            >
              <Save className="h-3 w-3" />
              {isUpdatingExistingPreset ? 'Update Preset' : 'Save Mold Preset'}
            </button>
          )}
          {onSaveAsNewPreset && (
            <button
              type="button"
              onClick={onSaveAsNewPreset}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
              title="Save a separate copy as a brand-new Quick Preset without overwriting the current one"
            >
              <Plus className="h-3 w-3" />
              Save as New
            </button>
          )}
        </div>
      </div>

      {/* Expandable 8-Pillar Scenario Depth Score Breakdown */}
      {showScoreDetails && (
        <div className="mt-3 space-y-2.5 rounded-xl border border-zinc-800 bg-zinc-950/90 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold text-zinc-100">
                Scenario Capability Utilization — {depthReport.total}/100 (Rank {depthReport.grade})
              </div>
              <div className="text-[10px] text-zinc-400">
                Measures how deeply this scenario leverages meters, living rules, cast, character creation, weather, and loot.
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                void copyText(buildScoreUpgradePrompt(depthReport, worldTitle), 'upgrade-prompt')
              }
              className="inline-flex items-center gap-1 rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
              title="Copy a focused follow-up prompt for ChatGPT, Claude, or Gemini targeting only the missing depth"
            >
              {copiedBadge === 'upgrade-prompt' ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              {copiedBadge === 'upgrade-prompt' ? 'Upgrade Prompt Copied!' : 'Copy Upgrade Prompt'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {depthReport.pillars.map((p) => {
              const pct = Math.round((p.score / Math.max(1, p.max)) * 100);
              const barColor =
                p.status === 'rich'
                  ? 'bg-emerald-400'
                  : p.status === 'partial'
                    ? 'bg-amber-400'
                    : 'bg-rose-400';
              return (
                <div
                  key={p.id}
                  className="rounded-lg border border-zinc-800/80 bg-zinc-900/70 px-2.5 py-1.5"
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-semibold text-zinc-200">{p.label}</span>
                    <span className="font-mono text-zinc-400">
                      {p.score}/{p.max}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-zinc-800">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          {depthReport.topGaps.length > 0 && (
            <div className="space-y-0.5 border-t border-zinc-800/80 pt-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Suggested Depth Upgrades
              </div>
              {depthReport.topGaps.map((gap, idx) => (
                <div key={`studio-gap-${idx}`} className="text-[10px] text-amber-200/90">
                  • {gap}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Interactive Live World Summary Bar (click any pill to jump straight to its editor tab) */}
      {(isUnified || open) && (
        <div className="mt-3 space-y-3 border-t border-zinc-800/80 pt-3">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950/85 px-3 py-2">
            <button
              type="button"
              onClick={() => setSubTab('meters')}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/45 bg-rose-950/50 px-2 py-0.5 text-[10px] font-semibold text-rose-100 transition hover:border-rose-400"
              title="Base HP Primitive (0–100) — click to edit Stat Modules"
            >
              {schema.uiTheme.heartIcon ? (
                <SchemaIcon icon={schema.uiTheme.heartIcon} sizePx={12} />
              ) : (
                <Heart className="h-3 w-3 text-rose-400" />
              )}
              HP 100
            </button>

            {schema.meters.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSubTab('meters')}
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold text-zinc-100 transition hover:brightness-125"
                style={{
                  borderColor: `${m.colorHex}80`,
                  backgroundColor: `${m.colorHex}20`,
                }}
                title={`${m.label} (${m.initial}/${m.max}) — click to edit Stat Modules`}
              >
                {m.icon && <SchemaIcon icon={m.icon} sizePx={12} />}
                {m.label} {m.initial}/{m.max}
              </button>
            ))}

            {schema.weathers.length > 0 ? (
              schema.weathers.map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => setSubTab('weather')}
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold transition hover:brightness-125"
                  style={{
                    borderColor: `${w.accentHex}70`,
                    color: w.accentHex,
                  }}
                  title={`${w.label} (${w.tempOffsetC >= 0 ? `+${w.tempOffsetC}` : w.tempOffsetC}°C) — click to edit Weather`}
                >
                  {w.icon && <SchemaIcon icon={w.icon} sizePx={12} />}
                  {w.label}
                </button>
              ))
            ) : (
              <button
                type="button"
                onClick={() => setSubTab('weather')}
                className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-400 hover:border-sky-500/40 hover:text-sky-200"
                title="Click to add custom weather"
              >
                🌤️ Standard Weather
              </button>
            )}

            {(schema.inhabitants?.length ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => setSubTab('cast')}
                className="inline-flex items-center gap-1 rounded-full border border-violet-500/40 bg-violet-950/40 px-2 py-0.5 text-[10px] font-semibold text-violet-200 transition hover:border-violet-400"
                title="Click to edit Cast, Enemy Drops, Pursuit & Respawn"
              >
                <Users className="h-3 w-3" />
                {schema.inhabitants?.length} Cast
              </button>
            )}

            <button
              type="button"
              onClick={() => setSubTab('map')}
              className="ml-auto inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-950/35 px-2 py-0.5 font-mono text-[10px] text-amber-300 transition hover:border-amber-400"
              title="Click to edit Currency & Wallet"
            >
              {schema.currency.barterOnly ? (
                '🤝 Barter Only'
              ) : (
                <>
                  {schema.currency.icon && <SchemaIcon icon={schema.currency.icon} sizePx={12} />}
                  {`${schema.currency.startingBalance} ${schema.currency.name}`}
                </>
              )}
            </button>
          </div>

          {/* Complete 7-Tab World Builder Bar (every schema setting exposed in its own dedicated tab) */}
          <div className="flex flex-wrap gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1 text-[10px]">
            {(
              [
                ...(isUnified ? ([['story', 'Story', BookOpen]] as const) : []),
                ['meters', 'Modules', Palette],
                ['rules', `Rules (${schema.rules.length})`, Code2],
                ['cast', `Cast & Drops (${schema.inhabitants?.length ?? 0})`, Users],
                ['kits', 'Kits & Traits', Sparkles],
                ['map', 'Map & Goals', MapIcon],
                ['weather', 'Weather & Loot', CloudRain],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`inline-flex flex-1 min-w-[92px] items-center justify-center gap-1 rounded-lg px-2 py-1.5 font-semibold transition ${
                  subTab === id
                    ? 'bg-amber-500/20 text-amber-100'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3 w-3 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>

          {/* TAB 0: UNIFIED STORY & LORE + GM STORYTELLER PERSONA */}
          {isUnified && subTab === 'story' && (
            <div className="space-y-3">
              {/* RimWorld-style GM Storyteller & Content Tone */}
              <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/65 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                    GM Storyteller Persona (Event Pacing &amp; Voice)
                  </span>
                  <select
                    value={schema.contentTone || 'grounded'}
                    onChange={(e) =>
                      onChange({
                        ...schema,
                        contentTone: e.target.value as WorldContentTone,
                      })
                    }
                    className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] font-semibold text-zinc-200"
                    title="Content tone boundary for GM & custom verbs"
                  >
                    <option value="grounded">Tone: Grounded</option>
                    <option value="gritty">Tone: Gritty Survival</option>
                    <option value="cozy">Tone: Cozy / Light</option>
                    <option value="mature_18">Tone: Mature 18+ Sandbox</option>
                  </select>
                </div>
                {schema.gmPersona &&
                  !GM_PERSONA_PRESETS.some(
                    (p) => p.name.toLowerCase() === schema.gmPersona!.name.toLowerCase()
                  ) && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-400/60 bg-amber-500/15 px-2.5 py-1.5 text-[11px] text-amber-100">
                      <div className="flex min-w-0 items-center gap-1.5 font-semibold">
                        {schema.gmPersona.icon && <SchemaIcon icon={schema.gmPersona.icon} sizePx={14} />}
                        <span className="truncate">{schema.gmPersona.name}</span>
                        <span className="rounded bg-amber-500/25 px-1.5 py-0.5 text-[9px] uppercase text-amber-200">
                          Custom · {schema.gmPersona.style}
                        </span>
                      </div>
                      <span className="shrink-0 text-[10px] text-amber-300/80">Active</span>
                    </div>
                  )}
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  {GM_PERSONA_PRESETS.map((p) => {
                    const isCustomActive = Boolean(
                      schema.gmPersona &&
                        !GM_PERSONA_PRESETS.some(
                          (x) => x.name.toLowerCase() === schema.gmPersona!.name.toLowerCase()
                        )
                    );
                    const active = !isCustomActive && (schema.gmPersona?.style || 'balanced') === p.style;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onChange({ ...schema, gmPersona: { ...p } })}
                        className={`rounded-lg border px-2 py-1.5 text-left transition ${
                          active
                            ? 'border-amber-400/70 bg-amber-500/15 text-amber-100'
                            : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                        }`}
                        title={p.demeanor}
                      >
                        <div className="flex items-center gap-1 text-[11px] font-semibold">
                          {p.icon && <SchemaIcon icon={p.icon} sizePx={13} />}
                          <span className="truncate">{p.name}</span>
                        </div>
                        <div className="truncate text-[9px] uppercase text-zinc-400">{p.style}</div>
                      </button>
                    );
                  })}
                </div>
                <input
                  type="text"
                  value={schema.gmPersona?.demeanor || GM_PERSONA_PRESETS[0].demeanor}
                  onChange={(e) =>
                    onChange({
                      ...schema,
                      gmPersona: {
                        ...(schema.gmPersona ?? GM_PERSONA_PRESETS[0]),
                        demeanor: e.target.value,
                      },
                    })
                  }
                  placeholder="Custom GM demeanor & storytelling style..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-200 focus:border-amber-500 focus:outline-none"
                />

                {/* Dedicated Narrator Voice / Persona Slot (Strict 3rd-Person, Anti-Cliché Prose Style) */}
                <div className="space-y-1.5 border-t border-zinc-800/80 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                      Narrator Voice &amp; Prose Style (Strict 3rd-Person)
                    </span>
                    <span className="text-[9px] text-zinc-500">Eliminates nerdy RPG prose</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                    {NARRATOR_VOICE_PRESETS.map((v) => {
                      const active = (schema.narratorVoice?.presetId ?? 'dry_camera') === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() =>
                            onChange({
                              ...schema,
                              narratorVoice: {
                                presetId: v.id,
                                ...(schema.narratorVoice?.customPrompt
                                  ? { customPrompt: schema.narratorVoice.customPrompt }
                                  : {}),
                              },
                            })
                          }
                          title={v.tagline}
                          className={`rounded-lg border px-2 py-1 text-left text-[10px] font-semibold transition ${
                            active
                              ? 'border-sky-400/70 bg-sky-500/15 text-sky-100'
                              : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                          }`}
                        >
                          <div className="truncate">{v.label}</div>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          ...schema,
                          narratorVoice: {
                            presetId: 'custom',
                            customPrompt:
                              schema.narratorVoice?.customPrompt ||
                              'Write blunt, grounded 3rd-person modern fiction with zero RPG clichés.',
                          },
                        })
                      }
                      className={`rounded-lg border px-2 py-1 text-left text-[10px] font-semibold transition ${
                        schema.narratorVoice?.presetId === 'custom'
                          ? 'border-violet-400/70 bg-violet-500/15 text-violet-100'
                          : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      ✏️ Custom
                    </button>
                  </div>
                  {schema.narratorVoice?.presetId === 'custom' && (
                    <input
                      type="text"
                      value={schema.narratorVoice.customPrompt || ''}
                      onChange={(e) =>
                        onChange({
                          ...schema,
                          narratorVoice: { presetId: 'custom', customPrompt: e.target.value },
                        })
                      }
                      placeholder="Describe exact narrator voice (e.g. 'Blunt Cormac McCarthy realism, short sentences, 3rd-person')..."
                      className="w-full rounded-lg border border-violet-500/40 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-200 focus:border-violet-400 focus:outline-none"
                    />
                  )}
                </div>
              </div>

              {storyTabContent}
            </div>
          )}

          {/* TAB 2: CUSTOM METERS, CORE NEEDS & UI THEME */}
          {subTab === 'meters' && (
            <div className="space-y-3">
              {/* Core Survival Toggles */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Core Survival Rules
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['hunger', 'Stomach & Nutrients'],
                      ['thirst', 'Hydration'],
                      ['fatigue', 'Fatigue'],
                      ['boredom', 'Boredom'],
                      ['temperature', 'Temp / Wet'],
                      ['lethalMode', 'Lethal Permadeath'],
                    ] as const
                  ).map(([key, label]) => {
                    const active = schema.coreNeeds[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() =>
                          onChange({
                            ...schema,
                            coreNeeds: { ...schema.coreNeeds, [key]: !active },
                          })
                        }
                        className={`rounded-lg border px-2.5 py-1 text-[10px] font-semibold transition ${
                          active
                            ? key === 'lethalMode'
                              ? 'border-rose-500/50 bg-rose-500/20 text-rose-200'
                              : 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        {active ? '✓ ' : ''}
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Locked Base HP Primitive + Theme Icon */}
              <div className="grid grid-cols-1 gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5 sm:grid-cols-2">
                <div className="rounded-lg border border-rose-500/35 bg-rose-950/25 px-2.5 py-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-200">
                    <Heart className="h-3 w-3 text-rose-400" />
                    Base Primitive: Overall Health (HP)
                  </div>
                  <p className="mt-0.5 text-[10px] leading-snug text-zinc-400">
                    Locked as your core life buffer (0–100). Empty lethal modules drain HP over time instead of replacing it.
                  </p>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-zinc-400">
                    Heart Icon (Emoji or &lt;svg&gt;...&lt;/svg&gt;)
                  </label>
                  <input
                    type="text"
                    value={heartInput}
                    onChange={(e) => handleApplyHeartInput(e.target.value)}
                    placeholder="❤️  ☢️  💦  or paste 24x24 <svg>"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-mono text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-zinc-400">
                    Incapacitated Label
                  </label>
                  <input
                    type="text"
                    value={schema.uiTheme.incapacitatedLabel || ''}
                    onChange={(e) =>
                      onChange({
                        ...schema,
                        uiTheme: {
                          ...schema.uiTheme,
                          incapacitatedLabel: e.target.value || undefined,
                        },
                      })
                    }
                    placeholder="Incapacitated (or Exhausted, Spent...)"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-zinc-400">
                    Terminal / Death Label
                  </label>
                  <input
                    type="text"
                    value={schema.uiTheme.terminalLabel || ''}
                    onChange={(e) =>
                      onChange({
                        ...schema,
                        uiTheme: { ...schema.uiTheme, terminalLabel: e.target.value || undefined },
                      })
                    }
                    placeholder="Deceased (or Passed Out, Overwhelmed...)"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Dynamic Custom Meters */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newMeterName}
                    onChange={(e) => setNewMeterName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddMeter();
                      }
                    }}
                    placeholder="Add custom meter (e.g. Mana, Rizz, Fame, Radiation, Light)..."
                    className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-violet-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!newMeterName.trim() || schema.meters.length >= 6}
                    onClick={handleAddMeter}
                    className="inline-flex items-center gap-1 rounded-lg bg-violet-500 px-2.5 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-violet-400 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Auto-Style
                  </button>
                </div>

                {schema.meters.map((m) => (
                  <div
                    key={m.id}
                    className="space-y-2 rounded-xl border border-zinc-800/90 bg-zinc-950/75 p-2.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="color"
                        value={m.colorHex}
                        onChange={(e) => updateMeter(m.id, { colorHex: e.target.value })}
                        className="h-6 w-6 cursor-pointer rounded border border-zinc-700 bg-transparent"
                        title="Bar Color"
                      />
                      <input
                        type="text"
                        value={m.icon?.kind === 'emoji' ? m.icon.value : ''}
                        onChange={(e) =>
                          updateMeter(m.id, {
                            icon: e.target.value.trim()
                              ? { kind: 'emoji', value: e.target.value.trim().slice(0, 6) }
                              : undefined,
                          })
                        }
                        placeholder="✨"
                        className="w-10 rounded border border-zinc-800 bg-zinc-900 px-1 py-0.5 text-center text-xs"
                        title="Meter Emoji"
                      />
                      <input
                        type="text"
                        value={m.label}
                        onChange={(e) => updateMeter(m.id, { label: e.target.value })}
                        className="min-w-[100px] flex-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-xs font-semibold text-zinc-100"
                      />
                      <span className="font-mono text-[10px] text-zinc-500">id: {m.id}</span>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...schema,
                            meters: schema.meters.filter((x) => x.id !== m.id),
                          })
                        }
                        className="rounded p-1 text-zinc-500 hover:text-rose-300"
                        title="Delete meter"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 text-[10px] sm:grid-cols-4">
                      <label className="space-y-0.5">
                        <span className="text-zinc-500">Start / Max</span>
                        <input
                          type="number"
                          value={m.initial}
                          onChange={(e) => updateMeter(m.id, { initial: Number(e.target.value) })}
                          className="w-full rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-zinc-200"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-zinc-500">Drift / hr</span>
                        <input
                          type="number"
                          value={m.driftPerHour}
                          onChange={(e) =>
                            updateMeter(m.id, { driftPerHour: Number(e.target.value) })
                          }
                          className="w-full rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-zinc-200"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-zinc-500">When 0 (Min)</span>
                        <select
                          value={m.onZero || 'none'}
                          onChange={(e) =>
                            updateMeter(m.id, {
                              onZero: e.target.value as MeterBoundaryBehavior,
                            })
                          }
                          className="w-full rounded border border-zinc-800 bg-zinc-900 px-1 py-0.5 text-zinc-200"
                        >
                          {BOUNDARY_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-zinc-500">When Max</span>
                        <select
                          value={m.onMax || 'none'}
                          onChange={(e) =>
                            updateMeter(m.id, {
                              onMax: e.target.value as MeterBoundaryBehavior,
                            })
                          }
                          className="w-full rounded border border-zinc-800 bg-zinc-900 px-1 py-0.5 text-zinc-200"
                        >
                          {BOUNDARY_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-[10px] text-zinc-400">
                      <input
                        type="checkbox"
                        checked={Boolean(m.hiddenUntilTriggered)}
                        onChange={(e) =>
                          updateMeter(m.id, { hiddenUntilTriggered: e.target.checked || undefined })
                        }
                        className="accent-violet-500"
                      />
                      Dormant until triggered (hidden from HUD/LLM until activated by a rule or attack — e.g. Infection countdown)
                    </label>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: DECLARATIVE CODEBLOCKS RULE FORGE */}
          {subTab === 'rules' && (
            <div className="space-y-2.5">
              <div className="space-y-1.5">
                {schema.rules.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-zinc-800 p-3 text-center text-[11px] text-zinc-500">
                    No logic blocks yet. Use the Visual Rule Composer below, pick a template, or
                    paste AI-generated rules from the AI Scenario Builder above.
                  </div>
                ) : (
                  schema.rules.map((r) => (
                    <div
                      key={r.id}
                      className="space-y-1 rounded-xl border border-zinc-800/90 bg-zinc-950/80 p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-1.5 font-semibold text-zinc-100">
                          <input
                            type="checkbox"
                            checked={r.enabled}
                            onChange={() =>
                              onChange({
                                ...schema,
                                rules: schema.rules.map((x) =>
                                  x.id === r.id ? { ...x, enabled: !x.enabled } : x
                                ),
                              })
                            }
                            className="accent-violet-500"
                          />
                          {r.name}
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...schema,
                              rules: schema.rules.filter((x) => x.id !== r.id),
                            })
                          }
                          className="text-zinc-500 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-1 font-mono text-[10px]">
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-200">
                          ON: {r.trigger}
                        </span>
                        {r.conditions.length > 0 && (
                          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-sky-200">
                            IF: {r.conditions.map(formatRuleConditionDsl).join(` ${r.logic} `)}
                          </span>
                        )}
                        <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-200">
                          DO: {r.actions.map(formatRuleActionDsl).join(', ')}
                        </span>
                      </div>
                      {(() => {
                        const knownIds = new Set(schema.meters.map((m) => m.id));
                        const missing: string[] = [];
                        for (const c of r.conditions) {
                          if (c.kind === 'meter' && c.meterId && !knownIds.has(c.meterId)) {
                            missing.push(c.meterId);
                          }
                        }
                        for (const a of r.actions) {
                          if ((a.kind === 'adjust_meter' || a.kind === 'set_meter') && a.meterId && !knownIds.has(a.meterId)) {
                            missing.push(a.meterId);
                          }
                        }
                        if (missing.length === 0) return null;
                        return (
                          <div className="flex items-center gap-1 text-[10px] text-amber-300">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            References undefined meter: {Array.from(new Set(missing)).join(', ')}
                          </div>
                        );
                      })()}
                    </div>
                  ))
                )}
              </div>

              {/* Visual Rule Composer */}
              <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-violet-300">
                  Visual Rule Composer (No Syntax Needed)
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-4">
                  <input
                    type="text"
                    value={visRuleName}
                    onChange={(e) => setVisRuleName(e.target.value)}
                    placeholder="Rule Name (e.g. Day 3 Blackout)"
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100"
                  />
                  <select
                    value={visTrigger}
                    onChange={(e) => setVisTrigger(e.target.value as RuleTriggerKind)}
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-amber-200"
                  >
                    <option value="on_tick">ON: Time Tick</option>
                    <option value="on_turn_end">ON: Turn End</option>
                    <option value="on_combat_start">ON: Combat Start</option>
                    <option value="on_combat_round">ON: Combat Round</option>
                    <option value="on_wound_inflicted">ON: Wound Inflicted</option>
                    <option value="on_weather_change">ON: Weather Change</option>
                    <option value="on_scavenge">ON: Scavenge</option>
                    <option value="on_enter_room">ON: Enter Room</option>
                  </select>
                  <input
                    type="text"
                    value={visCond}
                    onChange={(e) => setVisCond(e.target.value)}
                    placeholder="IF: day >= 3 AND NOT has_flag(blackout)"
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-[10px] text-sky-200"
                  />
                  <input
                    type="text"
                    value={visAction}
                    onChange={(e) => setVisAction(e.target.value)}
                    placeholder='DO: set_flag(blackout), toast("Power out!", warning)'
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-[10px] text-rose-200"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={visHint}
                    onChange={(e) => setVisHint(e.target.value)}
                    placeholder="Optional GM narrative hint when fired (e.g. Emergency lights flicker out across the block)"
                    className="min-w-[180px] flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const cleanName = visRuleName.trim() || `World Law ${schema.rules.length + 1}`;
                      const line = `RULE: ${cleanName} | ON: ${visTrigger}${visCond.trim() ? ` | IF: ${visCond.trim()}` : ''} | DO: ${visAction.trim()}`;
                      const parsed = parseWorldRuleDsl(line);
                      if (parsed.rules.length > 0) {
                        const withHint = parsed.rules.map((r) =>
                          visHint.trim() ? { ...r, narrativeHint: visHint.trim().slice(0, 140) } : r
                        );
                        onChange(mergeWorldSchemaPatch(schema, { rules: withHint }, 'merge'));
                        setVisRuleName('');
                        setVisHint('');
                        setDryRunResult(`Added visual rule "${cleanName}".`);
                      } else {
                        setDryRunResult(parsed.warnings[0] || 'Check IF / DO syntax.');
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-violet-500 px-2.5 py-1 text-[11px] font-bold text-zinc-950 hover:bg-violet-400"
                  >
                    <Plus className="h-3 w-3" />
                    Add Visual Rule
                  </button>
                </div>
              </div>

              {/* 1-Click Rule Templates */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  Quick Templates:
                </span>
                {[
                  {
                    label: 'Darkness Drain',
                    dsl: `RULE: Darkness Drain | ON: on_tick | IF: room.dark | DO: add_meter(${schema.meters[0]?.id || 'sanity'}, -4)`,
                  },
                  {
                    label: 'Outdoor Exposure',
                    dsl: `RULE: Outdoor Exposure | ON: on_tick | IF: room.outdoor | DO: add_meter(${schema.meters[0]?.id || 'light'}, -6)`,
                  },
                  {
                    label: 'High Noise Ambush',
                    dsl: 'RULE: Loud Noise Ambush | ON: on_turn_end | IF: room.noise >= 70 | DO: spawn_enemy("Alerted Stalker", 3)',
                  },
                  {
                    label: 'Low HP Warning UI',
                    dsl: 'RULE: Critical Pulse UI | ON: on_tick | IF: hp <= 30 | DO: set_accent("#f43f5e")',
                  },
                ].map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => setDslInput(tpl.dsl)}
                    className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10px] text-zinc-300 hover:border-amber-500/45 hover:text-amber-200"
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>

              <textarea
                rows={3}
                value={dslInput}
                onChange={(e) => setDslInput(e.target.value)}
                placeholder='RULE: Pitch-Black Death | ON: on_tick | IF: meter.light <= 0 AND room.dark | DO: trigger_terminal("Swallowed by darkness", lethal)'
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500 focus:outline-none"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!dslInput.trim()}
                  onClick={handleParseDslRules}
                  className="inline-flex items-center gap-1 rounded-lg bg-violet-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-violet-400 disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Rule Block
                </button>
                <button
                  type="button"
                  disabled={schema.rules.length === 0}
                  onClick={handleDryRunRules}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/45 bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                >
                  <Play className="h-3 w-3" />
                  Dry-Run Test
                </button>
                {schema.rules.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void copyText(formatWorldRuleDsl(schema.rules), 'dsl')}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:border-amber-400"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedBadge === 'dsl' ? 'Copied DSL!' : 'Copy DSL'}
                  </button>
                )}
              </div>

              {dryRunResult && (
                <div className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-[10px] text-emerald-200">
                  {dryRunResult}
                </div>
              )}
            </div>
          )}

          {/* TAB: CAST, ENEMY DROPS, PURSUIT & RESPAWN */}
          {subTab === 'cast' && (
            <div className="space-y-3">
              <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                    <Users className="h-3.5 w-3.5 text-amber-400" />
                    Cast, Bestiary, Loot Drops &amp; Pursuit ({schema.inhabitants?.length ?? 0})
                  </div>
                  <span className="text-[10px] text-zinc-500">
                    Configure drops, chase speed, respawn &amp; flags
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={newInhEmoji}
                    onChange={(e) => setNewInhEmoji(e.target.value)}
                    placeholder="👹"
                    className="w-10 rounded-lg border border-zinc-800 bg-zinc-900 px-1 py-1 text-center text-xs"
                    title="Inhabitant Emoji"
                  />
                  <input
                    type="text"
                    value={newInhName}
                    onChange={(e) => setNewInhName(e.target.value)}
                    placeholder="Name (e.g. Shambler Horde, Nurse Dana)..."
                    className="min-w-[140px] flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
                  />
                  <select
                    value={newInhFaction}
                    onChange={(e) => {
                      const v = e.target.value as InhabitantFaction;
                      setNewInhFaction(v);
                      if (v === 'friendly') setNewInhEmoji('🧭');
                      else if (v === 'neutral') setNewInhEmoji('👤');
                      else if (v === 'boss') setNewInhEmoji('💀');
                      else setNewInhEmoji('👹');
                    }}
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200"
                  >
                    <option value="friendly">Friendly</option>
                    <option value="neutral">Neutral</option>
                    <option value="enemy">Enemy</option>
                    <option value="boss">Boss</option>
                  </select>
                  <input
                    type="text"
                    value={newInhRole}
                    onChange={(e) => setNewInhRole(e.target.value)}
                    placeholder="Role (optional)"
                    className="w-28 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
                  />
                  <button
                    type="button"
                    disabled={!newInhName.trim()}
                    onClick={handleAddInhabitant}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" />
                    Add
                  </button>
                </div>

                {(schema.inhabitants?.length ?? 0) === 0 ? (
                  <p className="py-3 text-center text-[11px] text-zinc-500">
                    No inhabitants yet — add friendlies, traders, or hostile enemies above.
                  </p>
                ) : (
                  <div className="space-y-2.5 pt-1">
                    {(schema.inhabitants ?? []).map((inh) => {
                      const isHostile = inh.faction === 'enemy' || inh.faction === 'boss';
                      const draft = dropDraftById[inh.id] ?? { itemName: '', chance: '50', moneyMax: '0' };
                      const updateInh = (patch: Partial<typeof inh>) =>
                        onChange({
                          ...schema,
                          inhabitants: (schema.inhabitants ?? []).map((x) =>
                            x.id === inh.id ? { ...x, ...patch } : x
                          ),
                        });
                      return (
                        <div
                          key={inh.id}
                          className="space-y-2 rounded-xl border border-zinc-800/90 bg-zinc-900/75 p-2.5"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            {inh.spriteDataUrl ? (
                              <img
                                src={inh.spriteDataUrl}
                                alt={inh.name}
                                className="h-8 w-8 rounded-lg border border-zinc-700 object-cover"
                              />
                            ) : (
                              <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-base">
                                {inh.icon ? <SchemaIcon icon={inh.icon} sizePx={18} /> : '👤'}
                              </span>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-xs font-semibold text-zinc-100">{inh.name}</span>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                    inh.faction === 'boss'
                                      ? 'bg-rose-500/20 text-rose-200'
                                      : inh.faction === 'enemy'
                                        ? 'bg-amber-500/20 text-amber-200'
                                        : inh.faction === 'friendly'
                                          ? 'bg-emerald-500/20 text-emerald-200'
                                          : 'bg-zinc-800 text-zinc-300'
                                  }`}
                                >
                                  {inh.faction}
                                </span>
                                <span className="font-mono text-[9px] text-zinc-500">id: {inh.id}</span>
                              </div>
                              {inh.role && (
                                <div className="truncate text-[10px] text-zinc-400">
                                  {inh.relationLabel ? `${inh.relationLabel} · ` : ''}
                                  {inh.role}
                                </div>
                              )}
                            </div>
                            {(inh.faction === 'friendly' || inh.faction === 'neutral') && (
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-emerald-500/35 bg-emerald-950/30 px-2 py-0.5 text-emerald-200">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(inh.startsWithPlayer)}
                                    onChange={(e) =>
                                      onChange({
                                        ...schema,
                                        inhabitants: (schema.inhabitants ?? []).map((x) =>
                                          x.id === inh.id
                                            ? { ...x, startsWithPlayer: e.target.checked }
                                            : x
                                        ),
                                      })
                                    }
                                    className="accent-emerald-500"
                                  />
                                  Starts With You
                                </label>
                                {inh.startsWithPlayer && (
                                  <>
                                    <select
                                      value={inh.initialRelationship || 'friend'}
                                      onChange={(e) =>
                                        onChange({
                                          ...schema,
                                          inhabitants: (schema.inhabitants ?? []).map((x) =>
                                            x.id === inh.id
                                              ? {
                                                  ...x,
                                                  initialRelationship: e.target.value as
                                                    | 'stranger'
                                                    | 'acquaintance'
                                                    | 'friend'
                                                    | 'partner'
                                                    | 'spouse',
                                                }
                                              : x
                                          ),
                                        })
                                      }
                                      className="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-200"
                                    >
                                      <option value="acquaintance">Acquaintance</option>
                                      <option value="friend">Friend</option>
                                      <option value="partner">Partner</option>
                                      <option value="spouse">Spouse</option>
                                    </select>
                                    <input
                                      type="text"
                                      value={inh.relationLabel || ''}
                                      onChange={(e) =>
                                        onChange({
                                          ...schema,
                                          inhabitants: (schema.inhabitants ?? []).map((x) =>
                                            x.id === inh.id
                                              ? { ...x, relationLabel: e.target.value.slice(0, 32) }
                                              : x
                                          ),
                                        })
                                      }
                                      placeholder="Label (e.g. Wife)"
                                      className="w-24 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-[10px] text-zinc-200"
                                    />
                                  </>
                                )}
                              </div>
                            )}
                            <button
                              type="button"
                              disabled={spriteBusyId !== null}
                              onClick={() => void handleGenerateInhabitantSprite(inh.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-violet-500/40 bg-violet-500/15 px-2 py-1 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40"
                            >
                              {spriteBusyId === inh.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <ImageIcon className="h-3 w-3" />
                              )}
                              {inh.spriteDataUrl ? 'Redo Sprite' : 'Sprite'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onChange({
                                  ...schema,
                                  inhabitants: (schema.inhabitants ?? []).filter((x) => x.id !== inh.id),
                                })
                              }
                              className="text-zinc-500 hover:text-rose-300"
                              title="Remove inhabitant"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          {isHostile ? (
                            <div className="space-y-2 border-t border-zinc-800/80 pt-2 text-[10px]">
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                <label className="space-y-0.5">
                                  <span className="text-zinc-400">Vitality (1–8)</span>
                                  <input
                                    type="number"
                                    min={1}
                                    max={8}
                                    value={inh.vitality ?? 3}
                                    onChange={(e) =>
                                      updateInh({ vitality: Math.max(1, Math.min(8, Number(e.target.value) || 2)) })
                                    }
                                    className="w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-zinc-100"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-zinc-400">Chase Speed (min/hop)</span>
                                  <input
                                    type="number"
                                    min={5}
                                    max={120}
                                    value={inh.pursuitSpeedMinutes ?? 20}
                                    onChange={(e) =>
                                      updateInh({
                                        pursuitSpeedMinutes: Math.max(5, Math.min(120, Number(e.target.value) || 20)),
                                      })
                                    }
                                    className="w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-zinc-100"
                                  />
                                </label>
                                <label className="space-y-0.5">
                                  <span className="text-zinc-400">Requires Flag</span>
                                  <input
                                    type="text"
                                    value={inh.requiresFlag ?? ''}
                                    onChange={(e) =>
                                      updateInh({ requiresFlag: e.target.value.trim() || undefined })
                                    }
                                    placeholder="optional flag"
                                    className="w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-zinc-100"
                                  />
                                </label>
                                <label className="flex items-center gap-1.5 self-end pb-1 text-zinc-200">
                                  <input
                                    type="checkbox"
                                    checked={inh.respawnable !== false}
                                    onChange={(e) => updateInh({ respawnable: e.target.checked })}
                                    className="accent-amber-500"
                                  />
                                  Respawnable
                                </label>
                              </div>

                              <div className="space-y-1.5 rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-2">
                                <div className="font-semibold text-amber-200">
                                  🎁 Defeat Loot Drops ({inh.drops?.length ?? 0})
                                </div>
                                {(inh.drops ?? []).length > 0 && (
                                  <div className="flex flex-wrap gap-1.5">
                                    {(inh.drops ?? []).map((d, di) => (
                                      <span
                                        key={`${inh.id}-drop-${di}`}
                                        className="inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-950/35 px-2 py-0.5 font-mono text-[10px] text-emerald-200"
                                      >
                                        {d.itemName || 'Currency'} ({d.chancePercent}%
                                        {d.moneyMax ? ` · +${d.moneyMin ?? 0}-${d.moneyMax}` : ''})
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateInh({
                                              drops: (inh.drops ?? []).filter((_, idx) => idx !== di),
                                            })
                                          }
                                          className="text-zinc-400 hover:text-rose-300"
                                        >
                                          ×
                                        </button>
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={draft.itemName}
                                    onChange={(e) =>
                                      setDropDraftById((prev) => ({
                                        ...prev,
                                        [inh.id]: { ...draft, itemName: e.target.value },
                                      }))
                                    }
                                    placeholder="Drop item (e.g. Bandage, Scrap)..."
                                    className="min-w-[130px] flex-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-zinc-100"
                                  />
                                  <input
                                    type="number"
                                    min={1}
                                    max={100}
                                    value={draft.chance}
                                    onChange={(e) =>
                                      setDropDraftById((prev) => ({
                                        ...prev,
                                        [inh.id]: { ...draft, chance: e.target.value },
                                      }))
                                    }
                                    className="w-16 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1 font-mono text-zinc-100"
                                    title="Drop chance %"
                                  />
                                  <input
                                    type="number"
                                    min={0}
                                    max={500}
                                    value={draft.moneyMax}
                                    onChange={(e) =>
                                      setDropDraftById((prev) => ({
                                        ...prev,
                                        [inh.id]: { ...draft, moneyMax: e.target.value },
                                      }))
                                    }
                                    className="w-16 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-1 font-mono text-zinc-100"
                                    title="Max currency drop"
                                    placeholder="$"
                                  />
                                  <button
                                    type="button"
                                    disabled={!draft.itemName.trim() && (Number(draft.moneyMax) || 0) <= 0}
                                    onClick={() => {
                                      const chancePercent = Math.max(1, Math.min(100, Number(draft.chance) || 50));
                                      const moneyMax = Math.max(0, Number(draft.moneyMax) || 0);
                                      updateInh({
                                        drops: [
                                          ...(inh.drops ?? []),
                                          {
                                            itemName: draft.itemName.trim(),
                                            chancePercent,
                                            ...(moneyMax > 0 ? { moneyMin: Math.floor(moneyMax / 2), moneyMax } : {}),
                                          },
                                        ],
                                      });
                                      setDropDraftById((prev) => ({
                                        ...prev,
                                        [inh.id]: { itemName: '', chance: '50', moneyMax: '0' },
                                      }));
                                    }}
                                    className="rounded border border-emerald-500/45 bg-emerald-500/15 px-2 py-1 font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                                  >
                                    + Drop
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/80 pt-1.5 text-[10px] text-zinc-400">
                              <span>
                                📅 Schedule: {inh.schedule?.length ?? 0} slot{(inh.schedule?.length ?? 0) === 1 ? '' : 's'}
                              </span>
                              {inh.likes && inh.likes.length > 0 && (
                                <span className="text-pink-200/80">
                                  🎁 Likes: {inh.likes.join(', ')}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: KITS, TRAITS, STARTERS, CUSTOM ACTIONS & RECIPES */}
          {subTab === 'kits' && (
            <div className="space-y-3 text-xs">
              <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                    Character Creation &amp; Free Primitive Points
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] text-zinc-300">
                    <input
                      type="checkbox"
                      checked={schema.characterCreation?.allowPrimitiveGamble !== false}
                      onChange={(e) =>
                        onChange({
                          ...schema,
                          characterCreation: {
                            startingPrimitivePoints: schema.characterCreation?.startingPrimitivePoints ?? 4,
                            maxPrimitiveAtStart: schema.characterCreation?.maxPrimitiveAtStart ?? 4,
                            allowPrimitiveGamble: e.target.checked,
                          },
                        })
                      }
                      className="accent-amber-500"
                    />
                    Allow 3D Dice Gamble (+1/+2/+3 pts)
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-[10px] text-zinc-400">
                    <span>
                      Base Free Primitive Points ({schema.characterCreation?.startingPrimitivePoints ?? 4})
                    </span>
                    <input
                      type="range"
                      min={2}
                      max={12}
                      value={schema.characterCreation?.startingPrimitivePoints ?? 4}
                      onChange={(e) =>
                        onChange({
                          ...schema,
                          characterCreation: {
                            startingPrimitivePoints: Number(e.target.value),
                            maxPrimitiveAtStart: schema.characterCreation?.maxPrimitiveAtStart ?? 4,
                            allowPrimitiveGamble: schema.characterCreation?.allowPrimitiveGamble !== false,
                          },
                        })
                      }
                      className="w-full accent-emerald-500"
                    />
                  </label>
                  <label className="space-y-1 text-[10px] text-zinc-400">
                    <span>
                      Max Per Primitive at Start ({schema.characterCreation?.maxPrimitiveAtStart ?? 4})
                    </span>
                    <input
                      type="range"
                      min={3}
                      max={5}
                      value={schema.characterCreation?.maxPrimitiveAtStart ?? 4}
                      onChange={(e) =>
                        onChange({
                          ...schema,
                          characterCreation: {
                            startingPrimitivePoints: schema.characterCreation?.startingPrimitivePoints ?? 4,
                            maxPrimitiveAtStart: Number(e.target.value),
                            allowPrimitiveGamble: schema.characterCreation?.allowPrimitiveGamble !== false,
                          },
                        })
                      }
                      className="w-full accent-amber-500"
                    />
                  </label>
                </div>
              </div>
              <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-200">
                  Trait Pool ({schema.traitPool?.strengths?.length ?? 0} Strengths · {schema.traitPool?.flaws?.length ?? 0} Flaws)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <select
                    value={newTraitKind}
                    onChange={(e) => setNewTraitKind(e.target.value as 'strength' | 'flaw')}
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200"
                  >
                    <option value="strength">Strength</option>
                    <option value="flaw">Flaw</option>
                  </select>
                  <input
                    type="text"
                    value={newTraitName}
                    onChange={(e) => setNewTraitName(e.target.value)}
                    placeholder="Add trait (e.g. Steady Nerves, Insomniac)..."
                    className="min-w-[140px] flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
                  />
                  <button
                    type="button"
                    disabled={!newTraitName.trim()}
                    onClick={() => {
                      const clean = newTraitName.trim();
                      const opt = {
                        id: slugifyMeterId(clean) || `trait-${Date.now()}`,
                        name: clean,
                        description: clean,
                        icon: { kind: 'emoji' as const, value: newTraitKind === 'strength' ? '✨' : '⚠️' },
                      };
                      onChange({
                        ...schema,
                        traitPool: {
                          strengths:
                            newTraitKind === 'strength'
                              ? [...(schema.traitPool?.strengths ?? []), opt]
                              : schema.traitPool?.strengths ?? [],
                          flaws:
                            newTraitKind === 'flaw'
                              ? [...(schema.traitPool?.flaws ?? []), opt]
                              : schema.traitPool?.flaws ?? [],
                        },
                      });
                      setNewTraitName('');
                    }}
                    className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-zinc-950 disabled:opacity-40"
                  >
                    + Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(schema.traitPool?.strengths ?? []).map((t) => (
                    <span
                      key={`str-${t.id}`}
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-950/35 px-2 py-0.5 text-[10px] text-emerald-200"
                    >
                      {t.icon && <SchemaIcon icon={t.icon} sizePx={11} />}
                      {t.name}
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...schema,
                            traitPool: {
                              strengths: (schema.traitPool?.strengths ?? []).filter((x) => x.id !== t.id),
                              flaws: schema.traitPool?.flaws ?? [],
                            },
                          })
                        }
                        className="text-zinc-400 hover:text-rose-300"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {(schema.traitPool?.flaws ?? []).map((t) => (
                    <span
                      key={`flw-${t.id}`}
                      className="inline-flex items-center gap-1 rounded-full border border-rose-500/35 bg-rose-950/35 px-2 py-0.5 text-[10px] text-rose-200"
                    >
                      {t.icon && <SchemaIcon icon={t.icon} sizePx={11} />}
                      {t.name}
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...schema,
                            traitPool: {
                              strengths: schema.traitPool?.strengths ?? [],
                              flaws: (schema.traitPool?.flaws ?? []).filter((x) => x.id !== t.id),
                            },
                          })
                        }
                        className="text-zinc-400 hover:text-rose-300"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-sky-200">
                  Starter Item Pool ({schema.starterItemPool?.length ?? 0})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <input
                    type="text"
                    value={newStarterName}
                    onChange={(e) => setNewStarterName(e.target.value)}
                    placeholder="Add starter item (e.g. Crowbar, Medkit)..."
                    className="min-w-[140px] flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
                  />
                  <select
                    value={newStarterTier}
                    onChange={(e) => setNewStarterTier(e.target.value as 'common' | 'uncommon' | 'rare')}
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200"
                  >
                    <option value="common">Common</option>
                    <option value="uncommon">Uncommon</option>
                    <option value="rare">Rare</option>
                  </select>
                  <button
                    type="button"
                    disabled={!newStarterName.trim()}
                    onClick={() => {
                      const clean = newStarterName.trim();
                      onChange({
                        ...schema,
                        starterItemPool: [
                          ...(schema.starterItemPool ?? []),
                          {
                            id: slugifyMeterId(clean) || `starter-${Date.now()}`,
                            name: clean,
                            tier: newStarterTier,
                            icon: { kind: 'emoji', value: '🎒' },
                          },
                        ],
                      });
                      setNewStarterName('');
                    }}
                    className="rounded-lg bg-sky-500 px-2.5 py-1 text-[11px] font-bold text-zinc-950 disabled:opacity-40"
                  >
                    + Add
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(schema.starterItemPool ?? []).map((it) => (
                    <span
                      key={it.id}
                      className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-200"
                    >
                      {it.icon && <SchemaIcon icon={it.icon} sizePx={11} />}
                      {it.name} <span className="font-mono text-[9px] text-zinc-400">({it.tier})</span>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...schema,
                            starterItemPool: (schema.starterItemPool ?? []).filter((x) => x.id !== it.id),
                          })
                        }
                        className="text-zinc-400 hover:text-rose-300"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="space-y-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-300">
                    Occupations ({schema.occupations?.length ?? 0})
                  </div>
                  {(schema.occupations ?? []).map((o) => (
                    <div key={o.id} className="flex items-center justify-between rounded bg-zinc-900/80 px-2 py-1 text-[10px]">
                      <span className="truncate font-semibold text-zinc-100">{o.label}</span>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...schema,
                            occupations: (schema.occupations ?? []).filter((x) => x.id !== o.id),
                          })
                        }
                        className="text-zinc-500 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="space-y-1.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-300">
                    Custom Verbs ({schema.customActions?.length ?? 0}) &amp; Recipes ({schema.customRecipes.length})
                  </div>
                  {(schema.customActions ?? []).map((a) => (
                    <div key={a.id} className="flex items-center justify-between rounded bg-zinc-900/80 px-2 py-1 text-[10px]">
                      <span className="truncate text-amber-200">⚡ {a.label} ({a.difficultyDice === 1 ? '1 Die' : `${a.difficultyDice} Dice`})</span>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...schema,
                            customActions: (schema.customActions ?? []).filter((x) => x.id !== a.id),
                          })
                        }
                        className="text-zinc-500 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  {schema.customRecipes.map((r) => (
                    <div key={r.id} className="flex items-center justify-between rounded bg-zinc-900/80 px-2 py-1 text-[10px]">
                      <span className="truncate text-emerald-200">🔨 {r.name} ({r.minutesSpent}m)</span>
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...schema,
                            customRecipes: schema.customRecipes.filter((x) => x.id !== r.id),
                          })
                        }
                        className="text-zinc-500 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: GEOGRAPHY, WORLD GOALS, CURRENCY & EDITABLE ODDS */}
          {subTab === 'map' && (
            <div className="space-y-3">
              {/* Goals & Contracts Editor (Add / Remove Main, Side & Personal Goals) */}
              <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/65 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                    World Goals &amp; Contracts ({schema.goals?.length ?? 0}/12)
                  </span>
                  <span className="text-[10px] text-zinc-500">
                    Evaluated deterministically every turn
                  </span>
                </div>

                {(schema.goals?.length ?? 0) > 0 && (
                  <div className="space-y-1">
                    {(schema.goals ?? []).map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                            <span>{g.icon?.kind === 'emoji' ? g.icon.value : '🎯'}</span>
                            <span className="truncate">{g.title}</span>
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] uppercase text-zinc-300">
                              {g.scope === 'personal' ? 'Personal' : g.kind}
                            </span>
                          </div>
                          <div className="truncate text-[10px] text-zinc-400">{g.description}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...schema,
                              goals: (schema.goals ?? []).filter((x) => x.id !== g.id),
                            })
                          }
                          className="shrink-0 rounded p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300"
                          title="Remove goal"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-12">
                  <input
                    type="text"
                    value={newGoalTitle}
                    onChange={(e) => setNewGoalTitle(e.target.value)}
                    placeholder="Goal title (e.g., Marry Veronica, Survive 10 Days)..."
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none sm:col-span-4"
                  />
                  <select
                    value={newGoalCondKind}
                    onChange={(e) => setNewGoalCondKind(e.target.value as typeof newGoalCondKind)}
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-200 sm:col-span-3"
                  >
                    <option value="survive_days">Survive X Days</option>
                    <option value="reach_location">Reach Location</option>
                    <option value="collect_items">Collect Items</option>
                    <option value="defeat_target">Defeat Target</option>
                    <option value="npc_survive_days">Keep NPC Alive</option>
                    <option value="npc_relation">NPC Romance / Bond</option>
                    <option value="reach_currency">Earn Currency</option>
                    <option value="has_flag">Custom Milestone Flag</option>
                  </select>
                  <input
                    type="text"
                    value={newGoalTarget}
                    onChange={(e) => setNewGoalTarget(e.target.value)}
                    placeholder={
                      newGoalCondKind === 'survive_days' || newGoalCondKind === 'reach_currency'
                        ? '(optional note)'
                        : newGoalCondKind === 'npc_relation'
                          ? 'NPC name (e.g. Veronica)'
                          : 'Target / Location / Item'
                    }
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none sm:col-span-2"
                  />
                  <input
                    type="number"
                    min={1}
                    max={9999}
                    value={newGoalCount}
                    onChange={(e) => setNewGoalCount(e.target.value)}
                    title="Days / Count / Amount"
                    className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 font-mono text-[11px] text-zinc-100 sm:col-span-1"
                  />
                  <button
                    type="button"
                    disabled={!newGoalTitle.trim() || (schema.goals?.length ?? 0) >= 12}
                    onClick={() => {
                      const num = Math.max(1, Math.round(Number(newGoalCount) || 1));
                      const tgt = newGoalTarget.trim() || newGoalTitle.trim();
                      const created = sanitizeGoalDef({
                        title: newGoalTitle.trim(),
                        description: newGoalTitle.trim(),
                        kind: newGoalScope === 'personal' ? 'personal' : 'side',
                        scope: newGoalScope,
                        status: 'active',
                        conditions: [
                          {
                            kind: newGoalCondKind,
                            location: tgt,
                            npcName: tgt,
                            itemNameOrTag: tgt,
                            targetName: tgt,
                            flag: tgt,
                            days: num,
                            count: num,
                            amount: num,
                            ...(newGoalCondKind === 'npc_relation' ? { stage: 'married' } : {}),
                          },
                        ],
                      });
                      if (!created) return;
                      onChange({ ...schema, goals: [...(schema.goals ?? []), created] });
                      setNewGoalTitle('');
                      setNewGoalTarget('');
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-40 sm:col-span-2"
                  >
                    <Plus className="h-3 w-3" />
                    Add Goal
                  </button>
                </div>
                <div className="flex items-center gap-2 text-[10px] text-zinc-400">
                  <span>Scope:</span>
                  <button
                    type="button"
                    onClick={() => setNewGoalScope('party')}
                    className={`rounded px-2 py-0.5 font-semibold ${
                      newGoalScope === 'party'
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Party-Shared
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewGoalScope('personal')}
                    className={`rounded px-2 py-0.5 font-semibold ${
                      newGoalScope === 'personal'
                        ? 'bg-violet-500/20 text-violet-200'
                        : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Personal (Private in Co-Op)
                  </button>
                </div>
              </div>

              {/* Anti-Drift Geography */}
              <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                  Anti-Drift Geography &amp; Map Size
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-zinc-400">
                      Region Anchor (strict biome boundary)
                    </label>
                    <input
                      type="text"
                      value={schema.geography.regionAnchor}
                      onChange={(e) =>
                        onChange({
                          ...schema,
                          geography: { ...schema.geography, regionAnchor: e.target.value },
                        })
                      }
                      placeholder="e.g. San Francisco — Foggy Coastal City"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-zinc-400">
                      Map Mode &amp; Room Count ({schema.geography.mapRoomCount} rooms)
                    </label>
                    <div className="flex items-center gap-2">
                      <select
                        value={schema.geography.mapMode}
                        onChange={(e) =>
                          onChange({
                            ...schema,
                            geography: {
                              ...schema.geography,
                              mapMode: e.target.value === 'sandbox' ? 'sandbox' : 'expedition',
                            },
                          })
                        }
                        className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100"
                      >
                        <option value="expedition">Expedition (Goal)</option>
                        <option value="sandbox">Open Living Sandbox</option>
                      </select>
                      <input
                        type="range"
                        min={5}
                        max={24}
                        step={1}
                        value={schema.geography.mapRoomCount}
                        onChange={(e) =>
                          onChange({
                            ...schema,
                            geography: {
                              ...schema.geography,
                              mapRoomCount: Number(e.target.value),
                            },
                          })
                        }
                        className="flex-1 accent-amber-500"
                      />
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[10px] text-zinc-400">
                      Allowed Place Types (comma-separated)
                    </label>
                    <input
                      type="text"
                      value={schema.geography.allowedPlaceTypes.join(', ')}
                      onChange={(e) =>
                        onChange({
                          ...schema,
                          geography: {
                            ...schema.geography,
                            allowedPlaceTypes: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          },
                        })
                      }
                      placeholder="BART tunnels, Chinatown alleys, corner bodegas..."
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] text-zinc-400">
                      Forbidden Motifs (prevent drift)
                    </label>
                    <input
                      type="text"
                      value={schema.geography.forbiddenMotifs.join(', ')}
                      onChange={(e) =>
                        onChange({
                          ...schema,
                          geography: {
                            ...schema.geography,
                            forbiddenMotifs: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          },
                        })
                      }
                      placeholder="No Mt. Everest, no deserts, no dungeons..."
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-100"
                    />
                  </div>
                </div>
              </div>

              {/* World Currency (with Emoji Override) */}
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5 sm:grid-cols-5">
                <div>
                  <label className="mb-1 flex items-center gap-1 text-[10px] text-zinc-400">
                    <Coins className="h-3 w-3 text-amber-400" />
                    Currency Name
                  </label>
                  <input
                    type="text"
                    value={schema.currency.name}
                    onChange={(e) =>
                      onChange({
                        ...schema,
                        currency: { ...schema.currency, name: e.target.value },
                      })
                    }
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-zinc-400">Icon Emoji</label>
                  <input
                    type="text"
                    value={schema.currency.icon?.kind === 'emoji' ? schema.currency.icon.value : ''}
                    onChange={(e) =>
                      onChange({
                        ...schema,
                        currency: {
                          ...schema.currency,
                          icon: e.target.value.trim()
                            ? { kind: 'emoji', value: e.target.value.trim().slice(0, 6) }
                            : undefined,
                        },
                      })
                    }
                    placeholder="🪙"
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-center text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-zinc-400">Symbol</label>
                  <input
                    type="text"
                    value={schema.currency.symbol}
                    onChange={(e) =>
                      onChange({
                        ...schema,
                        currency: { ...schema.currency, symbol: e.target.value.slice(0, 4) },
                      })
                    }
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-zinc-400">Start Wallet</label>
                  <input
                    type="number"
                    min={0}
                    value={schema.currency.startingBalance}
                    onChange={(e) =>
                      onChange({
                        ...schema,
                        currency: {
                          ...schema.currency,
                          startingBalance: Math.max(0, Number(e.target.value) || 0),
                        },
                      })
                    }
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-100"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...schema,
                        currency: {
                          ...schema.currency,
                          barterOnly: !schema.currency.barterOnly,
                        },
                      })
                    }
                    className={`w-full rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                      schema.currency.barterOnly
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-400'
                    }`}
                  >
                    {schema.currency.barterOnly ? 'Barter Only ON' : 'Use Money'}
                  </button>
                </div>
              </div>

              {/* Editable Simulation Odds Sliders */}
              <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  <Sliders className="h-3 w-3 text-sky-400" />
                  Simulation Odds &amp; Difficulty Scaling
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[
                    {
                      label: `Needs Pace (${schema.odds.needsPace.toFixed(2)}×)`,
                      min: 0.25,
                      max: 2.5,
                      step: 0.25,
                      val: schema.odds.needsPace,
                      set: (v: number) => onChange({ ...schema, odds: { ...schema.odds, needsPace: v } }),
                    },
                    {
                      label: `Scavenge Find Chance (${schema.odds.scavengeFindChance}%)`,
                      min: 10,
                      max: 95,
                      step: 5,
                      val: schema.odds.scavengeFindChance,
                      set: (v: number) =>
                        onChange({ ...schema, odds: { ...schema.odds, scavengeFindChance: v } }),
                    },
                    {
                      label: `Scavenge Wound Risk (${schema.odds.scavengeWoundChance}%)`,
                      min: 0,
                      max: 100,
                      step: 5,
                      val: schema.odds.scavengeWoundChance,
                      set: (v: number) =>
                        onChange({ ...schema, odds: { ...schema.odds, scavengeWoundChance: v } }),
                    },
                    {
                      label: `Random Encounter Odds (${schema.odds.encounterChance}%)`,
                      min: 0,
                      max: 100,
                      step: 5,
                      val: schema.odds.encounterChance,
                      set: (v: number) =>
                        onChange({ ...schema, odds: { ...schema.odds, encounterChance: v } }),
                    },
                  ].map((s) => (
                    <label key={s.label} className="space-y-0.5 text-[10px] text-zinc-300">
                      <div className="flex justify-between">{s.label}</div>
                      <input
                        type="range"
                        min={s.min}
                        max={s.max}
                        step={s.step}
                        value={s.val}
                        onChange={(e) => s.set(Number(e.target.value))}
                        className="w-full accent-sky-500"
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: CUSTOM WEATHER & CUSTOM LOOT ITEMS */}
          {subTab === 'weather' && (
            <div className="space-y-3">
              {/* Custom Weather */}
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newWeatherName}
                    onChange={(e) => setNewWeatherName(e.target.value)}
                    placeholder="Add weather (e.g. Nuclear Winter, Mana Drain Fog, Acid Rain)..."
                    className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100"
                  />
                  <button
                    type="button"
                    disabled={!newWeatherName.trim()}
                    onClick={handleAddWeather}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-sky-400 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Weather
                  </button>
                </div>

                {schema.weathers.map((w) => (
                  <div
                    key={w.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/75 px-2.5 py-1.5"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={w.accentHex}
                        onChange={(e) =>
                          onChange({
                            ...schema,
                            weathers: schema.weathers.map((x) =>
                              x.id === w.id ? { ...x, accentHex: e.target.value } : x
                            ),
                          })
                        }
                        className="h-5 w-5 cursor-pointer rounded border border-zinc-700 bg-transparent"
                      />
                      <input
                        type="text"
                        value={w.icon?.kind === 'emoji' ? w.icon.value : ''}
                        onChange={(e) =>
                          onChange({
                            ...schema,
                            weathers: schema.weathers.map((x) =>
                              x.id === w.id
                                ? {
                                    ...x,
                                    icon: e.target.value.trim()
                                      ? { kind: 'emoji', value: e.target.value.trim().slice(0, 6) }
                                      : undefined,
                                  }
                                : x
                            ),
                          })
                        }
                        placeholder="🌤️"
                        className="w-9 rounded border border-zinc-800 bg-zinc-900 px-1 py-0.5 text-center text-xs"
                        title="Weather Emoji"
                      />
                      <span className="font-semibold text-zinc-100">{w.label}</span>
                      <span className="font-mono text-[10px] text-zinc-400">
                        {w.tempOffsetC >= 0 ? `+${w.tempOffsetC}` : w.tempOffsetC}°C · Wet {w.wetnessPerHour}/h
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          ...schema,
                          weathers: schema.weathers.filter((x) => x.id !== w.id),
                        })
                      }
                      className="text-zinc-500 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {/* Item & Loot Palette (Prevents Emergent Item Drift!) */}
              <div className="space-y-1.5 border-t border-zinc-800/80 pt-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                  World Item &amp; Loot Palette (Guides Emergent Finds)
                </div>
                <textarea
                  rows={2}
                  value={schema.lootLore || ''}
                  onChange={(e) =>
                    onChange({
                      ...schema,
                      lootLore: e.target.value.trim() ? e.target.value : undefined,
                    })
                  }
                  placeholder="Describe the era & materials found here (e.g., 1993 rural Kentucky hardware, canned goods, crowbars, radios. NO sci-fi tech or medieval swords)..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                />
              </div>

              {/* Fate Token Reroll Config */}
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5">
                <div>
                  <label className="mb-1 block text-[10px] text-zinc-400">Reroll Token Name</label>
                  <input
                    type="text"
                    value={schema.fateToken?.name ?? DEFAULT_FATE_TOKEN.name}
                    onChange={(e) =>
                      onChange({
                        ...schema,
                        fateToken: {
                          ...(schema.fateToken ?? DEFAULT_FATE_TOKEN),
                          name: e.target.value || DEFAULT_FATE_TOKEN.name,
                        },
                      })
                    }
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-zinc-400">Token Emoji</label>
                  <input
                    type="text"
                    value={
                      schema.fateToken?.icon?.kind === 'emoji'
                        ? schema.fateToken.icon.value
                        : '🍀'
                    }
                    onChange={(e) =>
                      onChange({
                        ...schema,
                        fateToken: {
                          ...(schema.fateToken ?? DEFAULT_FATE_TOKEN),
                          icon: { kind: 'emoji', value: e.target.value.trim().slice(0, 6) || '🍀' },
                        },
                      })
                    }
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-center text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] text-zinc-400">Starting Spare</label>
                  <input
                    type="number"
                    min={0}
                    max={5}
                    value={schema.fateToken?.startingCount ?? 3}
                    onChange={(e) =>
                      onChange({
                        ...schema,
                        fateToken: {
                          ...(schema.fateToken ?? DEFAULT_FATE_TOKEN),
                          startingCount: Math.max(0, Math.min(5, Number(e.target.value) || 0)),
                        },
                      })
                    }
                    className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-100"
                  />
                </div>
              </div>

              {/* Custom Scenario Scavenge/Shop Items */}
              <div className="space-y-1.5 border-t border-zinc-800/80 pt-2.5">
                <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  <Gauge className="h-3 w-3 text-amber-400" />
                  Custom Scavenge &amp; Trader Items ({schema.customItems.length})
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={newItemName}
                    onChange={(e) => setNewItemName(e.target.value)}
                    placeholder="Item name (e.g. Mana Tonic, Rad-Away)..."
                    className="min-w-[140px] flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-100"
                  />
                  {schema.meters.length > 0 && (
                    <>
                      <select
                        value={newItemMeterId}
                        onChange={(e) => setNewItemMeterId(e.target.value)}
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200"
                      >
                        <option value="">No meter effect</option>
                        {schema.meters.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                      {newItemMeterId && (
                        <input
                          type="number"
                          value={newItemMeterDelta}
                          onChange={(e) => setNewItemMeterDelta(e.target.value)}
                          className="w-16 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-xs text-zinc-100"
                          title="Meter change on use"
                        />
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    disabled={!newItemName.trim()}
                    onClick={handleAddCustomItem}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Item
                  </button>
                </div>

                {schema.customItems.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {schema.customItems.map((it) => (
                      <span
                        key={it.id}
                        className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[10px] text-zinc-200"
                      >
                        <span>{it.name}</span>
                        {it.meterDeltas && (
                          <span className="font-mono text-[9px] text-amber-300">
                            (
                            {Object.entries(it.meterDeltas)
                              .map(([k, v]) => `${v > 0 ? '+' : ''}${v} ${k}`)
                              .join(', ')}
                            )
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...schema,
                              customItems: schema.customItems.filter((x) => x.id !== it.id),
                            })
                          }
                          className="text-zinc-500 hover:text-rose-300"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
