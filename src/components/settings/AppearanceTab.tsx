import { useEffect, useState } from 'react';
import { Clock, Eye, Image as ImageIcon, Music, Play, Sparkles, Square, Swords, Volume2, VolumeX, Wand2 } from 'lucide-react';
import { unifiedAudio } from '../../services/audio/audioEngine';
import { useRpgStore } from '../../store/useRpgStore';

const VISIBILITY_PRESETS = [
  { label: 'Off', value: 0 },
  { label: 'Subtle', value: 25 },
  { label: 'Balanced', value: 68 },
  { label: 'Vivid', value: 88 },
  { label: 'Full 100%', value: 100 },
] as const;

export function AppearanceTab() {
  const uiSettings = useRpgStore((s) => s.uiSettings);
  const soundEnabled = useRpgStore((s) => s.soundEnabled);
  const worldGenre = useRpgStore((s) => s.world?.ruleset?.genre);
  const updateUiSettings = useRpgStore((s) => s.updateUiSettings);
  const toggleSound = useRpgStore((s) => s.toggleSound);
  const [previewingBattle, setPreviewingBattle] = useState(false);
  const [previewingMusic, setPreviewingMusic] = useState(false);

  const musicEnabled = uiSettings.musicEnabled ?? true;
  const musicVolume = uiSettings.musicVolume ?? 45;
  const battleMusicEnabled = uiSettings.battleMusicEnabled ?? true;
  const battleMusicVolume = uiSettings.battleMusicVolume ?? 55;
  const sfxVolume = uiSettings.sfxVolume ?? 80;

  useEffect(() => {
    return () => {
      if (previewingBattle) {
        unifiedAudio.setBattlePreview(false);
      }
      if (previewingMusic) {
        unifiedAudio.setMusicPreview(false);
      }
    };
  }, [previewingBattle, previewingMusic]);

  const toggleMusicPreview = () => {
    const next = !previewingMusic;
    if (next && previewingBattle) {
      setPreviewingBattle(false);
      unifiedAudio.setBattlePreview(false);
    }
    setPreviewingMusic(next);
    unifiedAudio.setMusicPreview(next, musicVolume, worldGenre);
  };

  const toggleBattlePreview = () => {
    const next = !previewingBattle;
    if (next && previewingMusic) {
      setPreviewingMusic(false);
      unifiedAudio.setMusicPreview(false);
    }
    setPreviewingBattle(next);
    unifiedAudio.setBattlePreview(next, battleMusicVolume, worldGenre);
  };

  return (
    <div className="space-y-5">
      {/* Unified Date & Time Format (12h AM/PM default vs 24h) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
        <div className="flex items-start gap-2.5">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">World Clock Format</h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              Applies uniformly across HUD, Story Log timestamps, Map Forecast &amp; Adventure Stage.
            </p>
          </div>
        </div>
        <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => updateUiSettings({ timeFormat: '12h' })}
            className={`rounded-md px-3 py-1 font-semibold transition ${
              (uiSettings.timeFormat ?? '12h') === '12h'
                ? 'bg-amber-500/20 text-amber-200'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            12h (AM/PM)
          </button>
          <button
            type="button"
            onClick={() => updateUiSettings({ timeFormat: '24h' })}
            className={`rounded-md px-3 py-1 font-semibold transition ${
              uiSettings.timeFormat === '24h'
                ? 'bg-amber-500/20 text-amber-200'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            24h
          </button>
        </div>
      </div>

      {/* Adventure Backdrop Visibility & Blur */}
      <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              <Eye className="h-3.5 w-3.5 text-amber-400" />
              Adventure Backdrop Visibility
            </h3>
            <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-400">
              Control how clearly generated scene illustrations shine behind the lobby, generation
              screens, and active rooms.
            </p>
          </div>
          <span className="rounded-md bg-zinc-950 px-2 py-1 font-mono text-xs font-bold text-amber-300">
            {uiSettings.backdropVisibility}%
          </span>
        </div>

        {/* Visibility Slider */}
        <div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={uiSettings.backdropVisibility}
            onChange={(e) => updateUiSettings({ backdropVisibility: Number(e.target.value) })}
            className="w-full accent-amber-500"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {VISIBILITY_PRESETS.map((preset) => {
              const active = uiSettings.backdropVisibility === preset.value;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => updateUiSettings({ backdropVisibility: preset.value })}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                    active
                      ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                      : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Soft Blur Slider */}
        <div className="border-t border-zinc-800/80 pt-3.5">
          <div className="mb-1.5 flex items-center justify-between text-xs text-zinc-300">
            <span>Backdrop Soft Blur</span>
            <span className="font-mono text-amber-300">
              {uiSettings.backdropBlurPx === 0 ? 'Sharp (0px)' : `${uiSettings.backdropBlurPx}px`}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={10}
            step={1}
            value={uiSettings.backdropBlurPx}
            onChange={(e) => updateUiSettings({ backdropBlurPx: Number(e.target.value) })}
            className="w-full accent-amber-500"
          />
          <p className="mt-1 text-[10px] text-zinc-500">
            0px displays crisp full artwork; 2–5px softens details behind chat text.
          </p>
        </div>

        {/* Adventure Gallery Slideshow Toggle */}
        <div className="flex items-start justify-between gap-4 border-t border-zinc-800/80 pt-3.5">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              <ImageIcon className="h-3.5 w-3.5 text-emerald-400" />
              Adventure Gallery Showcase
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-400">
              Automatically pan &amp; zoom across previously generated scene illustrations from all
              saved campaigns on the main UI and while generating.
            </p>
          </div>
          <button
            type="button"
            onClick={() => updateUiSettings({ backdropShowcase: !uiSettings.backdropShowcase })}
            className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              uiSettings.backdropShowcase
                ? 'border-emerald-400/60 bg-emerald-500 text-zinc-950'
                : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {uiSettings.backdropShowcase ? 'Showcase ON' : 'Showcase OFF'}
          </button>
        </div>

        {/* Auto-Illustrate New Rooms Toggle */}
        <div className="flex items-start justify-between gap-4 border-t border-zinc-800/80 pt-3.5">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              <Wand2 className="h-3.5 w-3.5 text-amber-400" />
              Auto-Illustrate New Rooms (Host)
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-400">
              Automatically paint a bespoke room backdrop in the background whenever the party enters
              an unillustrated FTL Sector Map node (stored in IndexedDB).
            </p>
          </div>
          <button
            type="button"
            onClick={() => updateUiSettings({ autoIllustrateRooms: !uiSettings.autoIllustrateRooms })}
            className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              uiSettings.autoIllustrateRooms
                ? 'border-amber-400/60 bg-amber-500 text-zinc-950'
                : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {uiSettings.autoIllustrateRooms ? 'Auto-Art ON' : 'Manual'}
          </button>
        </div>
      </div>

      {/* Audio, Tabletop SFX & Procedural Room Ambience */}
      <div className="space-y-3.5 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-sky-400" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-zinc-500" />
              )}
              Tabletop Sound Effects
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-400">
              Synthesized 3D dice clatter, crit chimes, turn alerts, peer join/leave cues, and scene
              render bells (pure Web Audio, zero downloads).
            </p>
          </div>
          <button
            type="button"
            onClick={toggleSound}
            className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
              soundEnabled
                ? 'border-sky-400/60 bg-sky-500 text-zinc-950'
                : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {soundEnabled ? 'Sound ON' : 'Muted'}
          </button>
        </div>

        <div className="space-y-2.5 border-t border-zinc-800/80 pt-3.5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                <Music className="h-3.5 w-3.5 text-violet-400" />
                Procedural Room Ambience
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                Dynamic Web Audio soundscapes that shift automatically between quiet camp shelters,
                eerie corridors, sci-fi hums, and boss confrontations.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                updateUiSettings({ ambientAudioEnabled: !uiSettings.ambientAudioEnabled })
              }
              className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                uiSettings.ambientAudioEnabled
                  ? 'border-violet-400/60 bg-violet-500 text-zinc-950'
                  : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {uiSettings.ambientAudioEnabled ? 'Ambience ON' : 'Ambience OFF'}
            </button>
          </div>

          {uiSettings.ambientAudioEnabled && (
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-300">
                <span>Ambience Volume</span>
                <span className="font-mono text-violet-300">{uiSettings.ambientVolume}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                step={5}
                value={uiSettings.ambientVolume}
                onChange={(e) => updateUiSettings({ ambientVolume: Number(e.target.value) })}
                className="w-full accent-violet-500"
              />
            </div>
          )}
        </div>

        {/* Procedural Soundtrack (Main Menu & Exploration) */}
        <div className="space-y-2.5 border-t border-zinc-800/80 pt-3.5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                <Music className="h-3.5 w-3.5 text-amber-400" />
                Menu &amp; Exploration Soundtrack
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                Warm procedural harp &amp; hearth score in the Main Menu, shifting to genre-tuned
                exploration motifs in-game and ducking cleanly during combat.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMusicPreview}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                  previewingMusic
                    ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                    : 'border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-amber-500/40 hover:text-amber-200'
                }`}
                title="Preview procedural menu soundtrack"
              >
                {previewingMusic ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {previewingMusic ? 'Stop' : 'Preview'}
              </button>
              <button
                type="button"
                onClick={() => updateUiSettings({ musicEnabled: !musicEnabled })}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  musicEnabled
                    ? 'border-amber-400/60 bg-amber-500 text-zinc-950'
                    : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {musicEnabled ? 'Music ON' : 'Music OFF'}
              </button>
            </div>
          </div>

          {musicEnabled && (
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-300">
                <span>Soundtrack Volume</span>
                <span className="font-mono text-amber-300">{musicVolume}%</span>
              </div>
              <input
                type="range"
                min={5}
                max={100}
                step={5}
                value={musicVolume}
                onChange={(e) => {
                  const vol = Number(e.target.value);
                  updateUiSettings({ musicVolume: vol });
                  if (previewingMusic) {
                    unifiedAudio.setMusicPreview(true, vol, worldGenre);
                  }
                }}
                className="w-full accent-amber-500"
              />
            </div>
          )}
        </div>

        {/* Dedicated JRPG Battle Music Bus & Preview */}
        <div className="space-y-2.5 border-t border-zinc-800/80 pt-3.5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                <Swords className="h-3.5 w-3.5 text-rose-400" />
                JRPG Combat Battle Music
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                Crossfades automatically into a driving procedural battle synth track when combat
                begins, then fades back to room ambience on victory or retreat.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={toggleBattlePreview}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                  previewingBattle
                    ? 'border-rose-400/70 bg-rose-500/20 text-rose-200'
                    : 'border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-rose-500/40 hover:text-rose-200'
                }`}
                title="Preview procedural battle track"
              >
                {previewingBattle ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                {previewingBattle ? 'Stop' : 'Preview'}
              </button>
              <button
                type="button"
                onClick={() => updateUiSettings({ battleMusicEnabled: !battleMusicEnabled })}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  battleMusicEnabled
                    ? 'border-rose-400/60 bg-rose-500 text-zinc-950'
                    : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {battleMusicEnabled ? 'Battle ON' : 'Battle OFF'}
              </button>
            </div>
          </div>

          {battleMusicEnabled && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-300">
                  <span>Battle Music Volume</span>
                  <span className="font-mono text-rose-300">{battleMusicVolume}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={battleMusicVolume}
                  onChange={(e) => {
                    const vol = Number(e.target.value);
                    updateUiSettings({ battleMusicVolume: vol });
                    if (previewingBattle) {
                      unifiedAudio.setBattlePreview(true, vol, worldGenre);
                    }
                  }}
                  className="w-full accent-rose-500"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] text-zinc-300">
                  <span>SFX Volume</span>
                  <span className="font-mono text-sky-300">{sfxVolume}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={sfxVolume}
                  onChange={(e) => updateUiSettings({ sfxVolume: Number(e.target.value) })}
                  className="w-full accent-sky-500"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-950/15 px-3.5 py-2.5 text-[11px] text-amber-200/90">
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
        <span>
          Tip: Move the Backdrop Visibility slider while this modal is open to preview the exact
          transparency live behind the UI.
        </span>
      </div>
    </div>
  );
}
