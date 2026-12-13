import { useRef, useState } from 'react';
import {
  Brain,
  ChevronDown,
  ChevronRight,
  Cpu,
  Heart,
  Image as ImageIcon,
  Loader2,
  Lock,
  Minus,
  PenLine,
  Plus,
  RefreshCw,
  Server,
  Sparkles,
  Unlock,
  UserX,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { PLAYER_COLORS } from '../../data/presets';
import { generateCharacterBioFromIdea } from '../../services/llm/autoFill';
import { resolveWorldRuleset } from '../../services/rpg/ruleset';
import { confirmAction } from '../../store/useConfirmStore';
import { getActiveAccount, useRpgStore } from '../../store/useRpgStore';
import { AvatarBadge } from '../AvatarBadge';
import { AvatarGeneratorControl } from '../AvatarGeneratorControl';

export function PartyTab() {
  const role = useRpgStore((s) => s.role);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const onlineAccountIds = useRpgStore((s) => s.onlineAccountIds);
  const activeAccount = useRpgStore(getActiveAccount);
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);
  const typingPeers = useRpgStore((s) => s.typingPeers);
  const computePolicy = useRpgStore((s) => s.computePolicy);
  const peerCapabilities = useRpgStore((s) => s.peerCapabilities);
  const llmSettings = useRpgStore((s) => s.llmSettings);

  const updateSelfSessionProfile = useRpgStore((s) => s.updateSelfSessionProfile);
  const updateWorld = useRpgStore((s) => s.updateWorld);
  const pinComputeRole = useRpgStore((s) => s.pinComputeRole);
  const kickParticipant = useRpgStore((s) => s.kickParticipant);
  const updateCharacterSheet = useRpgStore((s) => s.updateCharacterSheet);
  const pushToast = useRpgStore((s) => s.pushToast);

  const [editSelfOpen, setEditSelfOpen] = useState(false);
  const [itemDrafts, setItemDrafts] = useState<Record<string, string>>({});
  const [bioBusy, setBioBusy] = useState(false);
  const [bioTakes, setBioTakes] = useState(0);
  const bioAbortRef = useRef<AbortController | null>(null);

  if (!world || !role) return null;

  const isHost = role === 'host';
  const myAccountId = activeAccount?.id || selfPeerId;
  const myProfile = myAccountId ? participants[myAccountId] : undefined;
  const onlineSet = new Set(onlineAccountIds);
  const ruleset = resolveWorldRuleset(world);

  const handleAutoFillBio = async () => {
    if (!myProfile || bioBusy) return;
    const ctrl = new AbortController();
    bioAbortRef.current = ctrl;
    setBioBusy(true);
    const nextTake = bioTakes + 1;
    try {
      const res = await generateCharacterBioFromIdea({
        characterName: myProfile.name || myProfile.handle,
        idea: myProfile.persona || '',
        settings: llmSettings,
        variationSeed: nextTake,
        signal: ctrl.signal,
      });
      updateSelfSessionProfile({ persona: res.bio });
      setBioTakes(nextTake);
      pushToast({
        variant: 'success',
        title: 'Character bio updated',
        description: `Generated via ${res.model} and synced to the party.`,
        durationMs: 2600,
      });
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        pushToast({
          variant: 'error',
          title: 'Bio auto-fill failed',
          description: err instanceof Error ? err.message : 'Try again.',
        });
      }
    } finally {
      setBioBusy(false);
      if (bioAbortRef.current === ctrl) bioAbortRef.current = null;
    }
  };

  const handleAddItem = (accountId: string, currentItems: string[]) => {
    const draft = (itemDrafts[accountId] || '').trim();
    if (!draft || currentItems.length >= 6) return;
    updateCharacterSheet(accountId, { inventory: [...currentItems, draft] });
    setItemDrafts((prev) => ({ ...prev, [accountId]: '' }));
  };

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
          Roster ({Object.keys(participants).length})
        </h2>
        {isHost && (
          <button
            type="button"
            onClick={() => updateWorld({ roomLocked: !world.roomLocked })}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
              world.roomLocked
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {world.roomLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
            {world.roomLocked ? 'Room Locked' : 'Room Open'}
          </button>
        )}
      </div>

      {/* Roster Cards */}
      <div className="space-y-2.5">
        {Object.values(participants).map((p) => {
          const online = onlineSet.has(p.accountId) || p.accountId === myAccountId;
          const isSelf = p.accountId === myAccountId;
          const typingInfo = typingPeers[p.accountId];
          const cap = peerCapabilities[p.accountId];

          const pinnedLlm =
            computePolicy.balancingMode === 'manual' &&
            computePolicy.pinnedLlmAccountId === p.accountId;
          const pinnedImg =
            computePolicy.balancingMode === 'manual' &&
            computePolicy.pinnedImageAccountId === p.accountId;
          const pinnedRag =
            computePolicy.balancingMode === 'manual' &&
            computePolicy.pinnedRagAccountId === p.accountId;

          return (
            <div
              key={p.accountId}
              className={`space-y-2 rounded-xl border p-3 text-xs ${
                pinnedLlm || pinnedImg || pinnedRag
                  ? 'border-emerald-500/35 bg-emerald-950/15'
                  : 'border-zinc-800/90 bg-zinc-900/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2 font-semibold text-zinc-100">
                  <AvatarBadge
                    name={p.name}
                    color={p.color}
                    avatarDataUrl={p.avatarDataUrl}
                    size="sm"
                  />
                  <span className="truncate">{p.name}</span>
                  {p.handle && (
                    <span className="truncate font-mono text-[10px] font-normal text-zinc-500">
                      @{p.handle}
                    </span>
                  )}
                  {isSelf && <span className="text-[10px] text-amber-400/80">(you)</span>}
                </span>
                {typingInfo ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                    <PenLine className="h-2.5 w-2.5 animate-pulse" />
                    {typingInfo.channel === 'ooc' ? 'OOC...' : 'writing...'}
                  </span>
                ) : (
                  <span className={online ? 'text-emerald-400' : 'text-zinc-500'}>
                    {online ? 'online' : 'offline'}
                  </span>
                )}
              </div>

              {p.persona && <p className="text-[11px] leading-snug text-zinc-400">{p.persona}</p>}

              {/* Stats & Traits Badges */}
              {(p.stats || (p.traits && p.traits.length > 0)) && (
                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                  {p.stats && (
                    <>
                      <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-zinc-300">
                        {ruleset.statLabels.body} {p.stats.body >= 0 ? `+${p.stats.body}` : p.stats.body}
                      </span>
                      <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-zinc-300">
                        {ruleset.statLabels.mind} {p.stats.mind >= 0 ? `+${p.stats.mind}` : p.stats.mind}
                      </span>
                      <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-zinc-300">
                        {ruleset.statLabels.craft} {p.stats.craft >= 0 ? `+${p.stats.craft}` : p.stats.craft}
                      </span>
                    </>
                  )}
                  {p.traits?.map((tr) => (
                    <span
                      key={tr.id}
                      title={tr.description}
                      className={`rounded px-1.5 py-0.5 font-medium ${
                        tr.kind === 'strength'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-rose-500/15 text-rose-300'
                      }`}
                    >
                      {tr.kind === 'strength' ? '+' : '−'} {tr.name}
                    </span>
                  ))}
                </div>
              )}

              {/* Character Sheet (HP / Energy / Condition / Gear / Abilities) */}
              <div className="space-y-1.5 rounded-lg border border-zinc-800/80 bg-zinc-950/65 p-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-300">
                      <Heart className="h-3 w-3" />
                      HP {p.hp}/{p.maxHp}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-sky-300">
                      <Zap className="h-3 w-3" />
                      {ruleset.resourceLabel} {p.energy ?? 4}/{p.maxEnergy ?? 4}
                    </span>
                  </div>
                  {isHost ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateCharacterSheet(p.accountId, { hp: p.hp - 1 })}
                        className="rounded border border-zinc-800 bg-zinc-900 p-0.5 text-zinc-300 hover:bg-zinc-800"
                        title="Decrease HP"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateCharacterSheet(p.accountId, { hp: p.hp + 1 })}
                        className="rounded border border-zinc-800 bg-zinc-900 p-0.5 text-zinc-300 hover:bg-zinc-800"
                        title="Increase HP"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                      <input
                        type="text"
                        value={p.condition}
                        onChange={(e) =>
                          updateCharacterSheet(p.accountId, { condition: e.target.value })
                        }
                        placeholder="Condition"
                        className="w-20 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-200 focus:border-amber-500 focus:outline-none"
                      />
                    </div>
                  ) : (
                    <span
                      className={`text-[10px] font-medium ${
                        p.condition.toLowerCase() === 'downed'
                          ? 'text-rose-400'
                          : p.condition.toLowerCase() === 'healthy'
                            ? 'text-emerald-400'
                            : 'text-amber-300'
                      }`}
                    >
                      {p.condition}
                    </span>
                  )}
                </div>

                {/* Owned Gear */}
                <div className="flex flex-wrap items-center gap-1">
                  {p.gear && p.gear.length > 0
                    ? p.gear.map((item) => (
                        <span
                          key={item.id}
                          className="inline-flex items-center gap-1 rounded bg-zinc-800/90 px-1.5 py-0.5 text-[10px] text-zinc-200"
                        >
                          <span>{item.name}</span>
                          {item.uses !== undefined && (
                            <span className="font-mono text-[9px] text-amber-300">
                              ×{item.uses}
                            </span>
                          )}
                          {isHost && (
                            <button
                              type="button"
                              onClick={() =>
                                updateCharacterSheet(p.accountId, {
                                  gear: p.gear.filter((g) => g.id !== item.id),
                                })
                              }
                              className="text-zinc-500 hover:text-rose-300"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </span>
                      ))
                    : p.inventory.map((item, idx) => (
                        <span
                          key={`${item}-${idx}`}
                          className="inline-flex items-center gap-1 rounded bg-zinc-800/90 px-1.5 py-0.5 text-[10px] text-zinc-200"
                        >
                          {item}
                          {isHost && (
                            <button
                              type="button"
                              onClick={() =>
                                updateCharacterSheet(p.accountId, {
                                  inventory: p.inventory.filter((_, i) => i !== idx),
                                })
                              }
                              className="text-zinc-500 hover:text-rose-300"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </span>
                      ))}
                  {isHost && p.inventory.length < 6 && (
                    <input
                      type="text"
                      value={itemDrafts[p.accountId] || ''}
                      onChange={(e) =>
                        setItemDrafts((prev) => ({ ...prev, [p.accountId]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddItem(p.accountId, p.inventory);
                        }
                      }}
                      placeholder="+ Add item (Enter)"
                      className="mt-1 w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-200 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                    />
                  )}
                </div>

                {/* Owned Skills / Spells */}
                {p.abilities && p.abilities.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 border-t border-zinc-800/70 pt-1.5">
                    {p.abilities.map((ab) => (
                      <span
                        key={ab.id}
                        className="inline-flex items-center gap-1 rounded border border-violet-500/25 bg-violet-950/35 px-1.5 py-0.5 text-[10px] text-violet-200"
                        title={`${ab.category} (+${ab.bonus}) · Costs ${ab.cost} ${ruleset.resourceLabel}`}
                      >
                        <Sparkles className="h-2.5 w-2.5 text-violet-400" />
                        {ab.name}
                        {ab.cost > 0 && (
                          <span className="font-mono text-[9px] text-sky-300">
                            {ab.cost}
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Compact Compute Badges */}
              {cap && (
                <div className="flex flex-wrap items-center gap-1 text-[10px]">
                  {cap.volunteerServerManager && (
                    <span className="inline-flex items-center gap-0.5 rounded bg-violet-500/20 px-1.5 py-0.5 font-semibold text-violet-200">
                      <Server className="h-2.5 w-2.5" />
                      Server Mgr
                    </span>
                  )}
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono ${
                      cap.hasCustomLlm
                        ? 'bg-sky-500/15 text-sky-300'
                        : cap.llmProvider === 'onnx'
                          ? 'bg-violet-500/20 text-violet-200'
                          : cap.hasHordeKey
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {cap.hasCustomLlm
                      ? 'Custom LLM'
                      : cap.llmProvider === 'onnx'
                        ? 'ONNX LLM'
                        : cap.hasHordeKey
                          ? 'Horde Key'
                          : 'Horde 00000'}
                  </span>
                  {(cap.textJobs > 0 || cap.imageJobs > 0 || cap.ragJobs > 0) && (
                    <span className="ml-auto font-mono text-zinc-500">
                      T:{cap.textJobs} I:{cap.imageJobs} R:{cap.ragJobs}
                    </span>
                  )}
                </div>
              )}

              {/* Host Pin & Kick Controls */}
              {isHost && online && (
                <div className="flex flex-wrap items-center justify-between gap-1 border-t border-zinc-800/70 pt-2">
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => pinComputeRole('llm', pinnedLlm ? null : p.accountId)}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                        pinnedLlm
                          ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Cpu className="h-2.5 w-2.5" />
                      Text
                    </button>
                    <button
                      type="button"
                      onClick={() => pinComputeRole('image', pinnedImg ? null : p.accountId)}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                        pinnedImg
                          ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <ImageIcon className="h-2.5 w-2.5" />
                      Img
                    </button>
                    <button
                      type="button"
                      onClick={() => pinComputeRole('rag', pinnedRag ? null : p.accountId)}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                        pinnedRag
                          ? 'border-violet-400/60 bg-violet-500/20 text-violet-200'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Brain className="h-2.5 w-2.5" />
                      RAG
                    </button>
                  </div>

                  {!isSelf && (
                    <button
                      type="button"
                      onClick={() => {
                        void confirmAction({
                          title: `Kick ${p.name}?`,
                          message: `Remove ${p.name} (@${p.handle}) from this room and block them from rejoining this session?`,
                          confirmLabel: 'Kick Player',
                          cancelLabel: 'Cancel',
                          tone: 'danger',
                        }).then((ok) => {
                          if (ok) kickParticipant(p.accountId);
                        });
                      }}
                      className="rounded-md border border-zinc-800 bg-zinc-950 p-1 text-zinc-500 hover:border-rose-500/40 hover:text-rose-300"
                      title={`Kick ${p.name}`}
                    >
                      <UserX className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Collapsible Edit Your Session Character Card */}
      {myProfile && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
          <button
            type="button"
            onClick={() => setEditSelfOpen((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-medium text-zinc-200"
          >
            <span className="inline-flex items-center gap-1.5">
              {editSelfOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
              )}
              Edit Session Character &amp; Avatar
            </span>
            <span className="font-mono text-[10px] text-zinc-500">@{myProfile.handle}</span>
          </button>

          {editSelfOpen && (
            <div className="mt-3 space-y-2.5">
              <input
                type="text"
                value={myProfile.name}
                onChange={(e) => updateSelfSessionProfile({ name: e.target.value })}
                placeholder="Character name (for this session)"
                className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
              <div className="flex justify-end">
                {bioBusy ? (
                  <button
                    type="button"
                    onClick={() => bioAbortRef.current?.abort()}
                    className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] text-amber-200"
                  >
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleAutoFillBio()}
                    className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/20"
                  >
                    {bioTakes > 0 ? (
                      <RefreshCw className="h-2.5 w-2.5" />
                    ) : (
                      <Wand2 className="h-2.5 w-2.5" />
                    )}
                    {bioTakes > 0 ? 'Regenerate Bio' : 'AI Auto-Fill Bio'}
                  </button>
                )}
              </div>
              <textarea
                value={myProfile.persona}
                onChange={(e) => updateSelfSessionProfile({ persona: e.target.value })}
                rows={2}
                placeholder="Short bio, class, traits (read by AI GM)"
                className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
              <AvatarGeneratorControl
                name={myProfile.name || myProfile.handle}
                persona={myProfile.persona || ''}
                color={myProfile.color}
                avatarDataUrl={myProfile.avatarDataUrl}
                onChange={(avatarDataUrl) => updateSelfSessionProfile({ avatarDataUrl })}
                compact
              />
              <div className="flex items-center gap-1.5">
                {PLAYER_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => updateSelfSessionProfile({ color })}
                    className={`h-5 w-5 rounded-full transition ${
                      myProfile.color === color
                        ? 'ring-2 ring-white ring-offset-2 ring-offset-zinc-950'
                        : ''
                    }`}
                    style={{ backgroundColor: color }}
                    aria-label={`Select color ${color}`}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
