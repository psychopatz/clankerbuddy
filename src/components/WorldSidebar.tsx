import { useState } from 'react';
import {
  BookMarked,
  Brain,
  Cpu,
  Download,
  HardDrive,
  Heart,
  Image as ImageIcon,
  Lock,
  Minus,
  PenLine,
  Plus,
  ScrollText,
  Server,
  Sparkles,
  Unlock,
  UserX,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { PLAYER_COLORS } from '../data/presets';
import { exportRoomToJson, getStorageUsageBytes } from '../services/storage/localStore';
import { getActiveAccount, useRpgStore } from '../store/useRpgStore';
import type { GameMode, GmTriggerMode, RoomRecord } from '../types/rpg';
import { AvatarBadge } from './AvatarBadge';
import { AvatarGeneratorControl } from './AvatarGeneratorControl';

export function WorldSidebar() {
  const roomId = useRpgStore((s) => s.roomId);
  const role = useRpgStore((s) => s.role);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const onlineAccountIds = useRpgStore((s) => s.onlineAccountIds);
  const activeAccount = useRpgStore(getActiveAccount);
  const world = useRpgStore((s) => s.world);
  const participants = useRpgStore((s) => s.participants);
  const typingPeers = useRpgStore((s) => s.typingPeers);
  const computePolicy = useRpgStore((s) => s.computePolicy);
  const peerCapabilities = useRpgStore((s) => s.peerCapabilities);
  const lastRagMeta = useRpgStore((s) => s.lastRagMeta);
  const roundState = useRpgStore((s) => s.roundState);
  const entries = useRpgStore((s) => s.entries);
  const lastSeq = useRpgStore((s) => s.lastSeq);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const roomCreatedAt = useRpgStore((s) => s.roomCreatedAt);

  const updateActiveAccount = useRpgStore((s) => s.updateActiveAccount);
  const updateWorld = useRpgStore((s) => s.updateWorld);
  const setBalancingMode = useRpgStore((s) => s.setBalancingMode);
  const pinComputeRole = useRpgStore((s) => s.pinComputeRole);
  const kickParticipant = useRpgStore((s) => s.kickParticipant);
  const updateCharacterSheet = useRpgStore((s) => s.updateCharacterSheet);
  const summarizeStoryToMemory = useRpgStore((s) => s.summarizeStoryToMemory);

  const [itemDrafts, setItemDrafts] = useState<Record<string, string>>({});

  if (!roomId || !world || !role) return null;

  const isHost = role === 'host';
  const myAccountId = activeAccount?.id || selfPeerId;
  const onlineSet = new Set(onlineAccountIds);
  const storageKb = Math.round(getStorageUsageBytes() / 1024);
  const aiBusy = aiStatus.state === 'queued' || aiStatus.state === 'generating';

  const handleExport = () => {
    const record: RoomRecord = {
      roomId,
      role,
      createdAt: roomCreatedAt || Date.now(),
      updatedAt: Date.now(),
      world,
      participants,
      entries,
      lastSeq,
      roundState,
    };
    const blob = new Blob([exportRoomToJson(record)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `clankerbuddy-${roomId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddItem = (accountId: string, currentItems: string[]) => {
    const draft = (itemDrafts[accountId] || '').trim();
    if (!draft || currentItems.length >= 6) return;
    updateCharacterSheet(accountId, { inventory: [...currentItems, draft] });
    setItemDrafts((prev) => ({ ...prev, [accountId]: '' }));
  };

  return (
    <aside className="flex h-full w-full flex-col overflow-y-auto border-l border-zinc-800 bg-zinc-950 p-4 md:w-80 lg:w-96">
      {/* Party, Character Sheets & Distributed Compute Balancing */}
      <section className="mb-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <Users className="h-3.5 w-3.5 text-amber-400" />
            Party &amp; Compute Pool ({Object.keys(participants).length})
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
              title={
                world.roomLocked
                  ? 'Room is locked to new players (seated players can still reconnect)'
                  : 'Lock room to prevent strangers from joining'
              }
            >
              {world.roomLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
              {world.roomLocked ? 'Locked' : 'Open'}
            </button>
          )}
        </div>

        {/* Dynamic Load Balancing Switcher */}
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-2.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-semibold text-zinc-300">
              <Zap className="h-3 w-3 text-emerald-400" />
              Compute Balancing
            </span>
            {isHost ? (
              <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-950 p-0.5">
                <button
                  type="button"
                  onClick={() => setBalancingMode('auto')}
                  className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                    computePolicy.balancingMode === 'auto'
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Auto
                </button>
                <button
                  type="button"
                  onClick={() => setBalancingMode('manual')}
                  className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                    computePolicy.balancingMode === 'manual'
                      ? 'bg-amber-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Pin
                </button>
              </div>
            ) : (
              <span className="text-[10px] font-medium text-emerald-300">
                {computePolicy.balancingMode === 'auto' ? 'Auto-Balanced' : 'Host Pinned'}
              </span>
            )}
          </div>
          <p className="mt-1 leading-snug text-zinc-500">
            {computePolicy.balancingMode === 'auto'
              ? 'Dynamically spreads Text, Image & ONNX RAG jobs across players sharing compute with automatic failover.'
              : 'Pin Text LLM, Image Gen, or ONNX RAG to specific online players below.'}
          </p>
        </div>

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
                className={`space-y-2 rounded-lg border p-2.5 text-xs ${
                  pinnedLlm || pinnedImg || pinnedRag
                    ? 'border-emerald-500/35 bg-emerald-950/15'
                    : 'border-zinc-800 bg-zinc-900/70'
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

                {p.persona && <p className="text-[11px] text-zinc-400">{p.persona}</p>}

                {/* Safe Compute Capability & Job Counter Pills */}
                {cap && (
                  <div className="flex flex-wrap items-center gap-1 text-[10px]">
                    {cap.volunteerServerManager && (
                      <span
                        className="inline-flex items-center gap-0.5 rounded bg-violet-500/20 px-1.5 py-0.5 font-semibold text-violet-200"
                        title={`Volunteered Server Manager (${cap.hasWebGpu ? 'WebGPU' : 'WASM'}, ${cap.cpuCores} cores)`}
                      >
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
                      title={`Text backend: ${cap.llmModelLabel}`}
                    >
                      {cap.hasCustomLlm
                        ? 'Custom LLM'
                        : cap.llmProvider === 'onnx'
                          ? cap.onnxLlmReady
                            ? 'ONNX LLM'
                            : 'ONNX (idle)'
                          : cap.hasHordeKey
                            ? `Horde${cap.hordeKudos !== undefined ? ` ${cap.hordeKudos}` : ' Key'}`
                            : 'Horde 00000'}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono ${
                        cap.ragProvider === 'onnx' && cap.ragReady
                          ? 'bg-violet-500/20 text-violet-200'
                          : cap.ragProvider === 'openai-compat'
                            ? 'bg-sky-500/15 text-sky-300'
                            : 'bg-zinc-800 text-zinc-400'
                      }`}
                      title={`RAG: ${cap.ragProvider} (${cap.ragModel})`}
                    >
                      {cap.ragProvider === 'onnx'
                        ? cap.ragReady
                          ? 'ONNX RAG'
                          : 'RAG'
                        : cap.ragProvider === 'openai-compat'
                          ? 'Embed API'
                          : 'BM25'}
                    </span>
                    {!cap.shareCompute && !cap.volunteerServerManager && p.role !== 'host' && (
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-500">
                        Not sharing
                      </span>
                    )}
                    {(cap.textJobs > 0 || cap.imageJobs > 0 || cap.ragJobs > 0) && (
                      <span className="ml-auto font-mono text-zinc-500">
                        T:{cap.textJobs} I:{cap.imageJobs} R:{cap.ragJobs}
                      </span>
                    )}
                  </div>
                )}

                {/* Compact Authoritative Character Sheet */}
                <div className="space-y-1.5 rounded-md border border-zinc-800/80 bg-zinc-950/60 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-300">
                      <Heart className="h-3 w-3" />
                      HP {p.hp}/{p.maxHp}
                    </span>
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
                          className="w-24 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-200 focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                    ) : (
                      <span className="text-[10px] text-zinc-400">{p.condition}</span>
                    )}
                  </div>

                  {/* Inventory tags */}
                  <div className="flex flex-wrap items-center gap-1">
                    {p.inventory.map((item, idx) => (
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
                      <div className="mt-1 flex w-full items-center gap-1">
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
                          className="flex-1 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-200 placeholder:text-zinc-600 focus:border-amber-500 focus:outline-none"
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* Role Pins (Host can pin Text, Image, or RAG to any online PC) + Kick */}
                {isHost && online && (
                  <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => pinComputeRole('llm', pinnedLlm ? null : p.accountId)}
                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                          pinnedLlm
                            ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                        }`}
                        title={`Pin Text GM generation to ${p.name}`}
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
                        title={`Pin Image generation to ${p.name}`}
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
                        title={`Pin Semantic ONNX RAG hosting to ${p.name}`}
                      >
                        <Brain className="h-2.5 w-2.5" />
                        RAG
                      </button>
                    </div>

                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`Kick ${p.name} (@${p.handle}) from this room?`)) {
                            kickParticipant(p.accountId);
                          }
                        }}
                        className="rounded-md border border-zinc-800 bg-zinc-900 p-1 text-zinc-500 hover:border-rose-500/40 hover:text-rose-300"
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

        {activeAccount && (
          <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
            <div className="flex items-center justify-between text-[11px] font-medium text-zinc-400">
              <span>Edit Your Character</span>
              <span className="font-mono text-zinc-500">@{activeAccount.handle}</span>
            </div>
            <input
              type="text"
              value={activeAccount.characterName}
              onChange={(e) => updateActiveAccount({ characterName: e.target.value })}
              placeholder="Character name"
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
            <textarea
              value={activeAccount.persona}
              onChange={(e) => updateActiveAccount({ persona: e.target.value })}
              rows={2}
              placeholder="Short bio, class, traits (read by AI GM)"
              className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
            <AvatarGeneratorControl
              name={activeAccount.characterName}
              persona={activeAccount.persona}
              color={activeAccount.color}
              avatarDataUrl={activeAccount.avatarDataUrl}
              onChange={(avatarDataUrl) => updateActiveAccount({ avatarDataUrl })}
              compact
            />
            <div className="flex items-center gap-1.5">
              {PLAYER_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => updateActiveAccount({ color })}
                  className={`h-5 w-5 rounded-full transition ${
                    activeAccount.color === color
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
      </section>

      {/* Semantic RAG Context Inspector */}
      {lastRagMeta && (
        <section className="mb-5 space-y-2 border-t border-zinc-800 pt-4">
          <h2 className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <Brain className="h-3.5 w-3.5 text-violet-400" />
              RAG Context Inspector
            </span>
            <span className="font-mono text-[10px] font-normal text-violet-300">
              {lastRagMeta.method}
            </span>
          </h2>
          <div className="space-y-1.5 rounded-lg border border-zinc-800 bg-zinc-900/50 p-2.5 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-1 text-zinc-300">
              <span>Host: {lastRagMeta.runnerName}</span>
              <span className="font-mono text-amber-300">
                ~{lastRagMeta.estimatedTokens} tok
              </span>
            </div>
            <div className="truncate font-mono text-[10px] text-zinc-500">
              Model: {lastRagMeta.model} · Recalled {lastRagMeta.recalledCount}/{lastRagMeta.poolSize}{' '}
              beats
            </div>
            {lastRagMeta.recalledExcerpts.length > 0 && (
              <div className="mt-1.5 space-y-1 border-t border-zinc-800/80 pt-1.5">
                {lastRagMeta.recalledExcerpts.map((ex, i) => (
                  <div
                    key={i}
                    className="rounded bg-zinc-950/70 px-2 py-1 text-[10px] leading-snug text-zinc-400"
                  >
                    {ex.roundNumber !== undefined && (
                      <span className="mr-1 font-semibold text-violet-300">
                        R{ex.roundNumber}:
                      </span>
                    )}
                    {ex.preview}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <section className="mb-5 space-y-3 border-t border-zinc-800 pt-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <BookMarked className="h-3.5 w-3.5 text-amber-400" />
            Story Memory (Lorebook)
          </h2>
          {isHost && (
            <button
              type="button"
              disabled={aiBusy || entries.length < 3}
              onClick={() => void summarizeStoryToMemory()}
              className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-40"
              title="Use active AI pool to summarize recent turns into Story Memory"
            >
              <Sparkles className="h-2.5 w-2.5" />
              Summarize
            </button>
          )}
        </div>
        <textarea
          value={world.memoryNotes}
          disabled={!isHost}
          onChange={(e) => updateWorld({ memoryNotes: e.target.value })}
          rows={5}
          placeholder="- Key items, NPC names, active quests..."
          className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
        />
      </section>

      <section className="mb-5 space-y-3 border-t border-zinc-800 pt-4">
        <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <ScrollText className="h-3.5 w-3.5 text-amber-400" />
          Game Mode &amp; Scene State
        </h2>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">Game Mode</label>
          <select
            value={world.gameMode}
            disabled={!isHost}
            onChange={(e) => updateWorld({ gameMode: e.target.value as GameMode })}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
          >
            <option value="round_robin">Round-Robin RPG (Turn Queue + Anti-Grief)</option>
            <option value="freeform">Freeform Classic (Open Chat Pacing)</option>
          </select>
        </div>

        {world.gameMode === 'round_robin' ? (
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Turn Timer</label>
              <select
                value={world.turnTimerSec}
                disabled={!isHost}
                onChange={(e) => updateWorld({ turnTimerSec: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
              >
                <option value={0}>Off</option>
                <option value={60}>60 sec</option>
                <option value={90}>90 sec</option>
                <option value={120}>120 sec</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] text-zinc-400">Turn Char Cap</label>
              <select
                value={world.maxTurnChars}
                disabled={!isHost}
                onChange={(e) => updateWorld({ maxTurnChars: Number(e.target.value) })}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
              >
                <option value={250}>250 chars</option>
                <option value={350}>350 chars</option>
                <option value={600}>600 chars</option>
                <option value={0}>Unlimited</option>
              </select>
            </div>
          </div>
        ) : (
          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">Freeform GM Trigger</label>
            <select
              value={world.triggerMode}
              disabled={!isHost}
              onChange={(e) => updateWorld({ triggerMode: e.target.value as GmTriggerMode })}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
            >
              <option value="all_acted">Auto after all online players act</option>
              <option value="manual">Manual only (Ask GM button or /gm)</option>
              <option value="every_turn">Auto after every in-character turn</option>
            </select>
          </div>
        )}

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">Current Location</label>
          <input
            type="text"
            value={world.location}
            disabled={!isHost}
            onChange={(e) => updateWorld({ location: e.target.value })}
            placeholder="e.g., Crossroads Tavern"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">Active Threat / Stakes</label>
          <input
            type="text"
            value={world.sceneThreat}
            disabled={!isHost}
            onChange={(e) => updateWorld({ sceneThreat: e.target.value })}
            placeholder="e.g., Guards patrolling outside"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">World Setting</label>
          <textarea
            value={world.setting}
            disabled={!isHost}
            onChange={(e) => updateWorld({ setting: e.target.value })}
            rows={3}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] text-zinc-400">GM System Instructions</label>
          <textarea
            value={world.gmInstructions}
            disabled={!isHost}
            onChange={(e) => updateWorld({ gmInstructions: e.target.value })}
            rows={4}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-60"
          />
        </div>
      </section>

      <section className="mt-auto space-y-2 border-t border-zinc-800 pt-4">
        <div className="flex items-center justify-between text-[11px] text-zinc-500">
          <span className="inline-flex items-center gap-1">
            <HardDrive className="h-3 w-3" />
            localStorage used
          </span>
          <span>{storageKb} KB / ~5120 KB</span>
        </div>
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
        >
          <Download className="h-3.5 w-3.5" />
          Export Campaign JSON
        </button>
      </section>
    </aside>
  );
}
