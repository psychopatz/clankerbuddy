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
  Upload,
  Users,
} from 'lucide-react';
import { generateImage } from '../../services/image/client';
import { createHealthyBody } from '../../services/sim/body';
import { createInitialNeeds } from '../../services/sim/physiology';
import {
  buildExternalAiPromptKit,
  evaluateWorldRules,
  formatRuleActionDsl,
  formatRuleConditionDsl,
  formatWorldRuleDsl,
  mergeWorldSchemaPatch,
  parseAndLintSchemaPaste,
  parseWorldRuleDsl,
} from '../../services/sim/rules';
import { sanitizeInlineSvg } from '../../services/sim/svgSanitize';
import {
  ensureCharacterMeters,
  guessMeterStyleLocal,
  sanitizeInhabitantDef,
  slugifyMeterId,
} from '../../services/sim/worldSchema';
import { useRpgStore } from '../../store/useRpgStore';
import type {
  GearItem,
  InhabitantFaction,
  MeterBoundaryBehavior,
  ScenarioMeterDef,
  ScenarioWeatherDef,
  WorldConfig,
  WorldSchema,
} from '../../types/rpg';
import { SchemaIcon } from '../SchemaIcon';

type MoldSubTab = 'story' | 'meters' | 'rules' | 'map' | 'weather' | 'kit';

interface WorldMoldStudioProps {
  schema: WorldSchema;
  worldTitle: string;
  worldSetting: string;
  /** When provided, unifies Campaign Story & World Mold into one seamless non-fragmented Scenario Studio. */
  storyTabContent?: ReactNode;
  onChange: (next: WorldSchema) => void;
  onApplyWorldTextPatch?: (
    patch: Partial<
      Pick<WorldConfig, 'title' | 'location' | 'sceneThreat' | 'setting' | 'openingScene' | 'memoryNotes'>
    >
  ) => void;
  onSaveAsCustomPreset?: () => void;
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
  storyTabContent,
  onChange,
  onApplyWorldTextPatch,
  onSaveAsCustomPreset,
}: WorldMoldStudioProps) {
  const isUnified = Boolean(storyTabContent);
  const [open, setOpen] = useState(isUnified);
  const [subTab, setSubTab] = useState<MoldSubTab>(isUnified ? 'story' : 'meters');

  // External AI Copy/Paste state
  const [pasteInput, setPasteInput] = useState('');
  const [pasteFeedback, setPasteFeedback] = useState<{
    ok: boolean;
    message: string;
    repairs: string[];
    warnings: string[];
  } | null>(null);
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

  // Simplified AI Kit mode (default: New World From Scratch so Frostfall never hijacks the chat!)
  const [kitStartFresh, setKitStartFresh] = useState(true);

  // Inhabitants / Bestiary state
  const [newInhName, setNewInhName] = useState('');
  const [newInhFaction, setNewInhFaction] = useState<InhabitantFaction>('enemy');
  const [newInhRole, setNewInhRole] = useState('');
  const [newInhEmoji, setNewInhEmoji] = useState('👹');
  const [spriteBusyId, setSpriteBusyId] = useState<string | null>(null);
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

  const handleSmartPaste = (mode: 'merge' | 'replace') => {
    const res = parseAndLintSchemaPaste(pasteInput, schema);
    if (!res.ok) {
      setPasteFeedback({
        ok: false,
        message: res.error || 'Import failed.',
        repairs: res.repairs,
        warnings: res.warnings,
      });
      return;
    }
    const nextSchema = mergeWorldSchemaPatch(schema, res.schemaPatch, mode);
    onChange(nextSchema);
    if (res.worldTextPatch && onApplyWorldTextPatch) {
      onApplyWorldTextPatch(res.worldTextPatch);
    }
    setPasteFeedback({
      ok: true,
      message:
        mode === 'replace'
          ? 'Replaced World Mold from pasted recipe!'
          : 'Merged pasted recipe into current World Mold!',
      repairs: res.repairs,
      warnings: res.warnings,
    });
    setPasteInput('');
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
    `${schema.geography.mapRoomCount}R ${schema.geography.mapMode}`,
    (schema.inhabitants?.length ?? 0) > 0 ? `${schema.inhabitants?.length} cast` : '',
    schema.weathers.length > 0 ? `${schema.weathers.length} weather` : '',
  ].filter(Boolean);

  const previewWeather = schema.weathers[0];
  const previewMeter = schema.meters[0];

  return (
    <section className="rounded-2xl border border-zinc-800/90 bg-zinc-900/55 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {isUnified ? (
          <div>
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-200">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              Unified Scenario Studio
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
              {summaryBits.join(' · ')}
              {schema.geography.regionAnchor ? ` · ${schema.geography.regionAnchor.slice(0, 32)}` : ''}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex items-center gap-2 text-left"
          >
            {open ? (
              <ChevronDown className="h-4 w-4 text-violet-300" />
            ) : (
              <ChevronRight className="h-4 w-4 text-violet-300" />
            )}
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-violet-200">
                <Sparkles className="h-3.5 w-3.5 text-violet-400" />
                World Mold Studio
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                {summaryBits.join(' · ')}
                {schema.geography.regionAnchor ? ` · ${schema.geography.regionAnchor.slice(0, 32)}` : ''}
              </div>
            </div>
          </button>
        )}

        <div className="flex items-center gap-1.5">
          {onSaveAsCustomPreset && (
            <button
              type="button"
              onClick={onSaveAsCustomPreset}
              className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2.5 py-1 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25"
              title="Save this full campaign + Stat Modules as a reusable Quick Preset"
            >
              <Save className="h-3 w-3" />
              Save Mold Preset
            </button>
          )}
        </div>
      </div>

      {/* Compact Live UI Preview Strip (always visible in unified mode or when open) */}
      {(isUnified || open) && (
        <div className="mt-3 space-y-3 border-t border-zinc-800/80 pt-3">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/85 px-3 py-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Live Preview:
            </span>
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/45 bg-rose-950/50 px-2 py-0.5 text-[11px] font-semibold text-rose-100"
              title="Base HP Primitive (non-overridable life buffer for all vital modules)"
            >
              <Heart className="h-3 w-3 text-rose-400" />
              HP Base (0–100)
            </span>
            {previewMeter && (
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold text-zinc-100"
                style={{
                  borderColor: `${previewMeter.colorHex}80`,
                  backgroundColor: `${previewMeter.colorHex}20`,
                }}
              >
                {previewMeter.icon && <SchemaIcon icon={previewMeter.icon} sizePx={13} />}
                {previewMeter.label} {previewMeter.initial}/{previewMeter.max}
              </span>
            )}
            {previewWeather && (
              <span
                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold"
                style={{
                  borderColor: `${previewWeather.accentHex}70`,
                  color: previewWeather.accentHex,
                }}
              >
                {previewWeather.icon && <SchemaIcon icon={previewWeather.icon} sizePx={13} />}
                {previewWeather.label}
              </span>
            )}
            <span className="ml-auto inline-flex items-center gap-1 font-mono text-[10px] text-amber-300">
              {schema.currency.barterOnly ? (
                'Barter Only'
              ) : (
                <>
                  {schema.currency.icon && <SchemaIcon icon={schema.currency.icon} sizePx={13} />}
                  {`${schema.currency.startingBalance} ${schema.currency.name}`}
                </>
              )}
            </span>
          </div>

          {/* Unified Sub-Tab Bar */}
          <div className={`grid gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1 text-[10px] ${isUnified ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-5'}`}>
            {(
              [
                ...(isUnified ? ([['story', 'Story & Lore', BookOpen]] as const) : []),
                ['meters', 'Stat Modules', Palette],
                ['rules', `Rules (${schema.rules.length})`, Code2],
                ['map', 'Map & Cast', MapIcon],
                ['weather', 'Weather & Loot', CloudRain],
                ['kit', 'AI Kit', Upload],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 font-semibold transition ${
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

          {/* TAB 0: UNIFIED STORY & LORE */}
          {isUnified && subTab === 'story' && (
            <div className="space-y-3">{storyTabContent}</div>
          )}

          {/* TAB 1: SIMPLIFIED EXTERNAL AI CO-DESIGNER KIT */}
          {subTab === 'kit' && (
            <div className="space-y-2.5">
              <p className="text-[11px] leading-relaxed text-zinc-400">
                Paste the prompt below into <strong>ChatGPT, Gemini, or Claude</strong> — it will
                interview you step-by-step and output one clean JSON block (world, cast, occupations,
                stat profiles &amp; rules) to import right back here.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setKitStartFresh(true)}
                    className={`rounded-md px-2.5 py-1 font-semibold transition ${
                      kitStartFresh
                        ? 'bg-amber-500/20 text-amber-200'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    New World From Scratch
                  </button>
                  <button
                    type="button"
                    onClick={() => setKitStartFresh(false)}
                    className={`rounded-md px-2.5 py-1 font-semibold transition ${
                      !kitStartFresh
                        ? 'bg-violet-500/20 text-violet-200'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Refine Current World
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      buildExternalAiPromptKit({
                        scope: 'full',
                        mode: 'guided',
                        startFresh: kitStartFresh,
                        worldTitle,
                        worldSetting,
                        existingSchema: schema,
                      }),
                      'guided'
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/55 bg-amber-500/20 px-3 py-1.5 text-[11px] font-bold text-amber-100 hover:bg-amber-500/30"
                >
                  {copiedBadge === 'guided' ? <Check className="h-3.5 w-3.5" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {copiedBadge === 'guided' ? 'Copied Prompt!' : 'Copy AI Co-Designer Prompt'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      JSON.stringify({ title: worldTitle, setting: worldSetting, schema }, null, 2),
                      'json'
                    )
                  }
                  className="ml-auto inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-300 hover:border-violet-400 hover:text-zinc-100"
                  title="Export current world + mold as JSON"
                >
                  {copiedBadge === 'json' ? <Check className="h-3 w-3" /> : <Download className="h-3 w-3" />}
                  {copiedBadge === 'json' ? 'Exported!' : 'Export JSON'}
                </button>
              </div>

              <textarea
                rows={5}
                value={pasteInput}
                onChange={(e) => setPasteInput(e.target.value)}
                placeholder='Paste JSON recipe (full or partial) OR plain RULE: lines from Gemini / ChatGPT / Claude here...'
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500 focus:outline-none"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!pasteInput.trim()}
                  onClick={() => handleSmartPaste('merge')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-violet-400 disabled:opacity-40"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Merge Into Current Mold
                </button>
                <button
                  type="button"
                  disabled={!pasteInput.trim()}
                  onClick={() => handleSmartPaste('replace')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/15 px-3 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
                >
                  Replace Entire Mold
                </button>
              </div>

              {pasteFeedback && (
                <div
                  className={`space-y-1 rounded-lg border p-2.5 text-[11px] ${
                    pasteFeedback.ok
                      ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
                      : 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                  }`}
                >
                  <div className="font-semibold">{pasteFeedback.message}</div>
                  {pasteFeedback.repairs.map((r, i) => (
                    <div key={`rep-${i}`} className="text-[10px] text-amber-200">
                      Auto-repair: {r}
                    </div>
                  ))}
                  {pasteFeedback.warnings.map((w, i) => (
                    <div key={`warn-${i}`} className="text-[10px] text-zinc-300">
                      Note: {w}
                    </div>
                  ))}
                </div>
              )}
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
                      ['hunger', 'Hunger'],
                      ['thirst', 'Thirst'],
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
                    No logic blocks yet. Write a <code className="text-amber-300">RULE:</code> line
                    below or paste AI-generated rules from the AI Kit tab.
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

          {/* TAB 4: GEOGRAPHY, MAP SIZE (5-24), CURRENCY & EDITABLE ODDS */}
          {subTab === 'map' && (
            <div className="space-y-3">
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

              {/* Regional Inhabitants & Bestiary (Friendlies, Enemies, Bosses + Sprites) */}
              <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                    <Users className="h-3 w-3 text-amber-400" />
                    Inhabitants &amp; Bestiary ({schema.inhabitants?.length ?? 0})
                  </div>
                  <span className="text-[10px] text-zinc-500">
                    Guides LLM cast &amp; combat spawns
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
                    placeholder="Name (e.g. Frostbite Wolf, Innkeeper Bram)..."
                    className="min-w-[130px] flex-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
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

                {(schema.inhabitants?.length ?? 0) > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {(schema.inhabitants ?? []).map((inh) => (
                      <div
                        key={inh.id}
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/75 px-2.5 py-1.5"
                      >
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
                            <span className="truncate font-semibold text-zinc-100">{inh.name}</span>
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
                          </div>
                          {inh.role && (
                            <div className="truncate text-[10px] text-zinc-400">{inh.role}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={spriteBusyId !== null}
                          onClick={() => void handleGenerateInhabitantSprite(inh.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-violet-500/40 bg-violet-500/15 px-2 py-1 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40"
                          title="Generate JRPG portrait sprite using your active Image Gen engine"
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
                    ))}
                  </div>
                )}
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
