import React, { useState } from 'react';
import {
  Compass,
  Image as ImageIcon,
  Loader2,
  PackageOpen,
  Search,
  Send,
  Skull,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type { AiJobStatus, CampaignMapNode, GearItem, RoomCorpse } from '../../types/rpg';
import type { SpatialEntityMarker } from '../../services/sim/spatialWorld';
import { EntityMarkerSvg } from './sprites';

export type SceneVignetteState =
  | {
      kind: 'area_entry';
      node: CampaignMapNode;
      weatherLabel: string;
      tempC: number;
    }
  | {
      kind: 'object';
      entity: SpatialEntityMarker;
      vignette: string;
      revealVignette?: string;
      subRoomLabel?: string;
      alreadyDone: boolean;
      searchedNow?: boolean;
      foundItemNames?: string[];
      usableItem?: GearItem | null;
      equippableItem?: GearItem | null;
      /** Live transparent RPG % odds for scavenging this container. */
      oddsPct?: number;
      /** Summary pill of the last search check (e.g. "Clean Success (74%)"). */
      rollBadge?: string;
      /** Whether a 🍀 Fate Token Push-Luck reroll was already used on this card. */
      luckUsed?: boolean;
    }
  | {
      kind: 'wake_up';
      timeLabel: string;
      weatherLabel: string;
      tempC: number;
      summary: string;
    }
  | {
      kind: 'corpse';
      entity: SpatialEntityMarker;
      corpse: RoomCorpse;
      subRoomLabel?: string;
    };

interface SceneVignetteModalProps {
  scene: SceneVignetteState;
  imageStatus: AiJobStatus;
  biomeAccent?: string;
  onClose: () => void;
  onPaintScene?: (node: CampaignMapNode) => void;
  onExecuteObject?: (entity: SpatialEntityMarker) => void;
  onUseFoundItem?: (itemId: string) => void;
  onEquipFoundItem?: (itemId: string) => void;
  onLootCorpseItem?: (corpseId: string, itemId: string) => void;
  onCorpseAct?: (corpse: RoomCorpse, actionText: string) => void;
  fateTokens?: number;
  onPushLuckSearch?: (entity: SpatialEntityMarker) => void;
}

const SHELTER_BADGE: Record<string, string> = {
  indoor_sealed: 'Indoors',
  underground_cave: 'Underground',
  covered_open: 'Sheltered',
  camp_shelter: 'Camp',
  outdoor: 'Outdoors',
};

export const SceneVignetteModal: React.FC<SceneVignetteModalProps> = ({
  scene,
  imageStatus,
  biomeAccent = '#38bdf8',
  onClose,
  onPaintScene,
  onExecuteObject,
  onUseFoundItem,
  onEquipFoundItem,
  onLootCorpseItem,
  onCorpseAct,
  fateTokens = 0,
  onPushLuckSearch,
}) => {
  const [corpseActDraft, setCorpseActDraft] = useState('');
  const isPainting = imageStatus.state === 'queued' || imageStatus.state === 'generating';

  if (scene.kind === 'area_entry') {
    const { node, weatherLabel, tempC } = scene;
    const shelterLabel = SHELTER_BADGE[node.shelter || (node.indoor ? 'indoor_sealed' : 'outdoor')] || 'Area';
    const storyText = node.entryVignette || node.summary;

    return (
      <div
        className="absolute inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4"
        onClick={onClose}
      >
        <div
          className="w-full max-w-md rounded-2xl border border-amber-500/35 bg-[#0d111a]/96 shadow-2xl overflow-hidden text-slate-100"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Optional Room Artwork / Paint Scene Banner */}
          <div className="relative h-40 w-full bg-gradient-to-br from-slate-900 via-[#131926] to-slate-950 border-b border-slate-800/80 overflow-hidden flex items-center justify-center">
            {node.imageDataUrl ? (
              <img
                src={node.imageDataUrl}
                alt={node.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="flex flex-col items-center gap-2 text-slate-400 px-4 text-center">
                <Compass className="w-8 h-8 text-amber-400/70" />
                <span className="text-[11px] uppercase tracking-wider text-slate-400">
                  {shelterLabel} · {weatherLabel} · {Math.round(tempC)}°C
                </span>
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#0d111a] to-transparent pointer-events-none" />
            <div className="absolute top-2.5 left-3 flex items-center gap-1.5">
              <span className="rounded-full bg-amber-500/20 border border-amber-400/35 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-200">
                First Visit · {shelterLabel}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="absolute top-2.5 right-2.5 rounded-lg bg-slate-900/75 hover:bg-slate-800 p-1 text-slate-300 border border-slate-700/70"
              aria-label="Close scene card"
            >
              <X className="w-4 h-4" />
            </button>
            {!node.imageDataUrl && onPaintScene && (
              <button
                type="button"
                disabled={isPainting}
                onClick={() => onPaintScene(node)}
                className="absolute bottom-2.5 right-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-900/85 hover:bg-slate-800 disabled:opacity-60 border border-amber-500/35 px-2.5 py-1 text-[11px] font-medium text-amber-200 transition"
              >
                {isPainting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Painting...
                  </>
                ) : (
                  <>
                    <ImageIcon className="w-3.5 h-3.5" />
                    Paint Scene
                  </>
                )}
              </button>
            )}
          </div>

          <div className="p-4 space-y-3">
            <div>
              <h3 className="text-base font-bold text-amber-100 leading-tight">{node.title}</h3>
              <p className="mt-2 text-xs sm:text-[13px] leading-relaxed text-slate-200/95">
                {storyText}
              </p>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="text-[10px] text-slate-400">
                Press <kbd className="px-1 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">Enter</kbd> or walk to continue
              </span>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs px-3.5 py-1.5 transition"
              >
                Continue Exploring
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (scene.kind === 'wake_up') {
    return (
      <div
        className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4"
        onClick={onClose}
      >
        <div
          className="w-full max-w-sm rounded-2xl border border-indigo-400/35 bg-[#0d111a]/96 shadow-2xl p-4 space-y-3 text-slate-100"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="rounded-lg bg-indigo-500/20 border border-indigo-400/30 p-1.5 text-indigo-300">
                <Sun className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-indigo-100">Awake · {scene.timeLabel}</h3>
                <p className="text-[11px] text-slate-400">
                  {scene.weatherLabel} · {Math.round(scene.tempC)}°C
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:text-slate-200 hover:bg-slate-800/70"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs leading-relaxed text-slate-200/95">{scene.summary}</p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white font-semibold text-xs px-3.5 py-1.5 transition"
            >
              Continue
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (scene.kind === 'corpse') {
    const { entity, corpse, subRoomLabel } = scene;
    return (
      <div
        className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
        onClick={onClose}
      >
        <div
          className="w-full max-w-md rounded-2xl border border-slate-600/60 bg-[#0d111a]/96 shadow-2xl p-4 space-y-3 text-slate-100"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-slate-900/90 border border-slate-600/50 flex items-center justify-center shrink-0">
                <Skull className="w-5 h-5 text-slate-300" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-rose-300/90">
                    Fallen Remains
                  </span>
                  {subRoomLabel && (
                    <span className="text-[10px] text-slate-400 truncate">· {subRoomLabel}</span>
                  )}
                </div>
                <h3 className="text-sm font-bold text-slate-100 truncate">{corpse.characterName}</h3>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 shrink-0"
              aria-label="Close corpse card"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs leading-relaxed text-slate-300 bg-slate-900/65 border border-slate-800/80 rounded-xl p-3">
            {corpse.cause}. The fallen form lies still across the floor{subRoomLabel ? ` of the ${subRoomLabel}` : ''}.
          </p>

          {/* Unlooted Items */}
          <div className="rounded-xl border border-amber-500/25 bg-slate-900/50 p-2.5 space-y-1.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
              Carry / Loot ({corpse.loot.length})
            </div>
            {corpse.loot.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {corpse.loot.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onLootCorpseItem?.(corpse.id, item.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1 text-[11px] font-semibold text-amber-100 transition"
                  >
                    <PackageOpen className="w-3 h-3 text-amber-300" />
                    Take {item.name}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">No usable gear remains on the body.</p>
            )}
          </div>

          {/* Grounded Quick Actions + Freeform @act LLM Pipeline */}
          {onCorpseAct && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Inspect for Clues', text: `Inspect ${corpse.characterName} carefully for faction marks, notes, or clues` },
                  { label: 'Harvest / Salvage', text: `Salvage usable cloth or materials from ${corpse.characterName}` },
                  { label: 'Bury / Dispose', text: `Move and dispose of ${corpse.characterName} out of the room` },
                ].map((qa) => (
                  <button
                    key={qa.label}
                    type="button"
                    onClick={() => {
                      onCorpseAct(corpse, qa.text);
                      onClose();
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition"
                  >
                    {qa.label}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = corpseActDraft.trim();
                  if (!clean) return;
                  onCorpseAct(corpse, `${clean} (${entity.label})`);
                  setCorpseActDraft('');
                  onClose();
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={corpseActDraft}
                  onChange={(e) => setCorpseActDraft(e.target.value)}
                  placeholder="Describe any custom @act interaction..."
                  className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!corpseActDraft.trim()}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 px-2.5 py-1.5 text-xs font-semibold text-slate-950 transition"
                >
                  <Send className="w-3 h-3" />
                  Act
                </button>
              </form>
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <span className="text-[10px] text-slate-400">
              Walk away (<kbd className="px-1 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">WASD</kbd>) to leave
            </span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-xs px-3 py-1.5 border border-slate-700 transition"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  // mode === 'object' (Container / Feature Scene Card)
  const {
    entity,
    vignette,
    revealVignette,
    subRoomLabel,
    alreadyDone,
    searchedNow,
    foundItemNames,
    usableItem,
    equippableItem,
    oddsPct,
    rollBadge,
    luckUsed,
  } = scene;
  const isContainer = entity.kind === 'spot';
  const displayedText = searchedNow && revealVignette ? revealVignette : vignette;

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-amber-500/35 bg-[#0d111a]/96 shadow-2xl p-4 space-y-3 text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-slate-900/90 border border-amber-500/30 flex items-center justify-center shrink-0">
              <svg viewBox="0 0 36 36" className="w-8 h-8">
                <EntityMarkerSvg
                  entity={entity}
                  biomeAccent={biomeAccent}
                />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
                  {isContainer ? 'Container' : 'Feature'}
                </span>
                {subRoomLabel && (
                  <span className="text-[10px] text-slate-400 truncate">· {subRoomLabel}</span>
                )}
              </div>
              <h3 className="text-sm font-bold text-slate-100 truncate">{entity.label}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 shrink-0"
            aria-label="Close object card"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs leading-relaxed text-slate-200/95 bg-slate-900/65 border border-slate-800/80 rounded-xl p-3">
          {displayedText}
        </p>

        {searchedNow && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/35 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                <Sparkles className="w-3.5 h-3.5" />
                {foundItemNames && foundItemNames.length > 0 ? 'Found Supplies' : 'Search Complete'}
              </div>
              {rollBadge && (
                <span className="rounded bg-slate-900/90 border border-slate-700/80 px-1.5 py-0.5 font-mono text-[9.5px] text-amber-200">
                  {rollBadge}
                </span>
              )}
            </div>
            {foundItemNames && foundItemNames.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {foundItemNames.map((name, idx) => (
                  <span
                    key={`${name}-${idx}`}
                    className="rounded-md bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-[11px] font-medium text-emerald-100"
                  >
                    {name}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-slate-300">
                {isContainer ? 'Picked clean — nothing usable remains.' : 'Examined thoroughly.'}
              </p>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-[10px] text-slate-400 whitespace-nowrap">
            Walk away (<kbd className="px-1 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-300">WASD</kbd>) to cancel
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {searchedNow ? (
              <>
                {usableItem && onUseFoundItem && (
                  <button
                    type="button"
                    onClick={() => {
                      onUseFoundItem(usableItem.id);
                      onClose();
                    }}
                    className="whitespace-nowrap rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs px-3 py-1.5 transition"
                  >
                    Use {usableItem.name}
                  </button>
                )}
                {!usableItem && equippableItem && onEquipFoundItem && (
                  <button
                    type="button"
                    onClick={() => {
                      onEquipFoundItem(equippableItem.id);
                      onClose();
                    }}
                    className="whitespace-nowrap rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs px-3 py-1.5 transition"
                  >
                    Equip {equippableItem.name}
                  </button>
                )}
                {isContainer &&
                  (!foundItemNames || foundItemNames.length === 0) &&
                  !luckUsed &&
                  fateTokens > 0 &&
                  onPushLuckSearch && (
                    <button
                      type="button"
                      onClick={() => onPushLuckSearch(entity)}
                      className="whitespace-nowrap rounded-lg bg-emerald-500/90 hover:bg-emerald-400 text-slate-950 font-semibold text-xs px-3 py-1.5 transition"
                      title="Spend 1 Fate Token for +22% Luck Surge & reroll this container"
                    >
                      🍀 Push Luck ({fateTokens})
                    </button>
                  )}
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs px-3 py-1.5 transition"
                >
                  Take & Close
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-xs px-3 py-1.5 transition border border-slate-700"
                >
                  Leave
                </button>
                {onExecuteObject && (
                  <button
                    type="button"
                    disabled={alreadyDone}
                    onClick={() => onExecuteObject(entity)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs px-3.5 py-1.5 transition"
                  >
                    {isContainer ? (
                      <>
                        <PackageOpen className="w-3.5 h-3.5" />
                        {alreadyDone
                          ? 'Already Searched'
                          : `Scavenge${oddsPct !== undefined ? ` (${oddsPct}%)` : ''}`}
                      </>
                    ) : (
                      <>
                        <Search className="w-3.5 h-3.5" />
                        {alreadyDone ? 'Already Inspected' : 'Inspect'}
                      </>
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
