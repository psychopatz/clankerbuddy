import { useEffect, useState } from 'react';
import {
  Activity,
  Brain,
  Bug,
  Copy,
  Cpu,
  FileCode2,
  Gauge,
  HardDrive,
  Network,
  Radio,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import { detectLocalHardware } from '../services/compute/hardware';
import {
  clearDecisionExchanges,
  clearLlmExchanges,
  clearWireEvents,
  getDecisionExchanges,
  getLlmExchanges,
  getWireEvents,
  isDebugModeEnabled,
  setDebugModeEnabled,
  subscribeDecisionExchanges,
  subscribeLlmExchanges,
  subscribeWireEvents,
} from '../services/debug/debugMode';
import { clearRuleTraceLog, getRuleTraceLog } from '../services/sim/rulesEngine';
import {
  runSimulationLifecycleBenchmark,
  type SimBenchmarkReport,
} from '../services/sim/simBenchmark';
import { getStorageBreakdown } from '../services/storage/localStore';
import {
  getActiveAccount,
  getTransportDebugSnapshot,
  useRpgStore,
} from '../store/useRpgStore';
import type {
  DebugDecisionExchange,
  DebugLlmExchange,
  DebugWireEvent,
  PeerNetworkStats,
  RelaySocketDetail,
} from '../types/rpg';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatClock(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function DebugPanel() {
  const [enabled, setEnabled] = useState<boolean>(() => isDebugModeEnabled());
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<
    'overview' | 'payload' | 'decisions' | 'rules' | 'network' | 'wire' | 'benchmark'
  >('overview');
  const [benchReport, setBenchReport] = useState<SimBenchmarkReport | null>(null);
  const [ruleTraces, setRuleTraces] = useState(() => getRuleTraceLog());
  const [relays, setRelays] = useState<RelaySocketDetail[]>([]);
  const [peerStats, setPeerStats] = useState<PeerNetworkStats[]>([]);
  const [wireEvents, setWireEvents] = useState<DebugWireEvent[]>(() => getWireEvents());
  const [llmExchanges, setLlmExchanges] = useState<DebugLlmExchange[]>(() => getLlmExchanges());
  const [decisionExchanges, setDecisionExchanges] = useState<DebugDecisionExchange[]>(() =>
    getDecisionExchanges()
  );
  const [selectedExchangeId, setSelectedExchangeId] = useState<string | null>(null);
  const [selectedDecisionId, setSelectedDecisionId] = useState<string | null>(null);
  const [payloadSubTab, setPayloadSubTab] = useState<
    'prompt' | 'messages' | 'thinking' | 'response' | 'parsed'
  >('prompt');
  const [copiedDump, setCopiedDump] = useState(false);
  const [copiedPayload, setCopiedPayload] = useState(false);

  const roomId = useRpgStore((s) => s.roomId);
  const world = useRpgStore((s) => s.world);
  const llmSettings = useRpgStore((s) => s.llmSettings);
  const role = useRpgStore((s) => s.role);
  const selfPeerId = useRpgStore((s) => s.selfPeerId);
  const hostPeerId = useRpgStore((s) => s.hostPeerId);
  const connectionState = useRpgStore((s) => s.connectionState);
  const synced = useRpgStore((s) => s.synced);
  const participants = useRpgStore((s) => s.participants);
  const onlineAccountIds = useRpgStore((s) => s.onlineAccountIds);
  const peerCapabilities = useRpgStore((s) => s.peerCapabilities);
  const computePolicy = useRpgStore((s) => s.computePolicy);
  const aiStatus = useRpgStore((s) => s.aiStatus);
  const imageStatus = useRpgStore((s) => s.imageStatus);
  const lastLlmTelemetry = useRpgStore((s) => s.lastLlmTelemetry);
  const lastImageTelemetry = useRpgStore((s) => s.lastImageTelemetry);
  const lastRagMeta = useRpgStore((s) => s.lastRagMeta);
  const ragWorkerStatus = useRpgStore((s) => s.ragWorkerStatus);
  const decisionSettings = useRpgStore((s) => s.decisionSettings);
  const decisionWorkerStatus = useRpgStore((s) => s.decisionWorkerStatus);
  const onnxLlmStatus = useRpgStore((s) => s.onnxLlmStatus);
  const activeAccount = useRpgStore(getActiveAccount);

  // Watch localStorage('debug') so toggling it in DevTools activates immediately without reload
  useEffect(() => {
    const check = () => {
      const next = isDebugModeEnabled();
      setEnabled(next);
      if (!next) setOpen(false);
    };
    window.addEventListener('storage', check);
    window.addEventListener('cr:debug-mode-changed', check);
    const id = window.setInterval(check, 2000);
    return () => {
      window.removeEventListener('storage', check);
      window.removeEventListener('cr:debug-mode-changed', check);
      window.clearInterval(id);
    };
  }, []);

  // Poll WebRTC RTCPeerConnection.getStats() & Nostr relay states while panel is open
  useEffect(() => {
    if (!enabled || !open) return;
    let cancelled = false;

    const refresh = async () => {
      const snap = await getTransportDebugSnapshot();
      if (!cancelled) {
        setRelays(snap.relays);
        setPeerStats(snap.peers);
        setRuleTraces(getRuleTraceLog());
      }
    };

    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    const unsubWire = subscribeWireEvents(() => setWireEvents([...getWireEvents()]));
    const unsubLlm = subscribeLlmExchanges(() => setLlmExchanges([...getLlmExchanges()]));
    const unsubDec = subscribeDecisionExchanges(() =>
      setDecisionExchanges([...getDecisionExchanges()])
    );
    setLlmExchanges([...getLlmExchanges()]);
    setDecisionExchanges([...getDecisionExchanges()]);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      unsubWire();
      unsubLlm();
      unsubDec();
    };
  }, [enabled, open]);

  if (!enabled) return null;

  const hw = detectLocalHardware();
  const storageRows = getStorageBreakdown();
  const totalStorageBytes = storageRows.reduce((acc, r) => acc + r.bytes, 0);

  const peerStatsByPeerId = new Map(peerStats.map((s) => [s.peerId, s]));
  const onlineSet = new Set(onlineAccountIds);

  const handleCopyDump = async () => {
    const dump = {
      capturedAt: new Date().toISOString(),
      session: { roomId, role, selfPeerId, hostPeerId, connectionState, synced },
      localHardware: hw,
      computePolicy,
      aiStatus,
      imageStatus,
      lastLlmTelemetry,
      lastImageTelemetry,
      lastRagMeta,
      ragWorkerStatus,
      decisionWorkerStatus,
      onnxLlmStatus,
      peerCapabilities,
      peerNetworkStats: peerStats,
      relays,
      llmExchanges,
      decisionExchanges,
      storageBreakdown: storageRows,
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(dump, null, 2));
      setCopiedDump(true);
      setTimeout(() => setCopiedDump(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-[60] inline-flex items-center gap-1.5 rounded-full border border-emerald-500/45 bg-zinc-950/90 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-300 shadow-lg backdrop-blur-md transition hover:border-emerald-400 hover:bg-emerald-950/85"
        title="Open Hidden Debug Inspector (enabled via localStorage debug=true)"
      >
        <Bug className="h-3.5 w-3.5 text-emerald-400" />
        DEBUG
        {aiStatus.state !== 'idle' && (
          <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
        )}
      </button>
    );
  }

  return (
    <div className="fixed bottom-4 left-4 z-[60] flex max-h-[78vh] w-[540px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-emerald-500/40 bg-zinc-950/95 font-mono text-[11px] text-zinc-200 shadow-2xl backdrop-blur-md">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-emerald-950/25 px-3.5 py-2">
        <div className="flex items-center gap-2">
          <Bug className="h-4 w-4 text-emerald-400" />
          <span className="font-semibold text-emerald-200">ClankersRealm Debug Inspector</span>
          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
            debug=true
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void handleCopyDump()}
            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-300 hover:border-emerald-500/50 hover:text-emerald-200"
            title="Copy full diagnostics JSON (no API keys included)"
          >
            <Copy className="h-3 w-3" />
            {copiedDump ? 'Copied!' : 'Copy JSON'}
          </button>
          <button
            type="button"
            onClick={() => {
              setDebugModeEnabled(false);
              setEnabled(false);
              setOpen(false);
            }}
            className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-rose-300 hover:border-rose-500/50"
            title="Remove localStorage debug flag and hide inspector"
          >
            Disable
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-zinc-800 bg-zinc-900/50 px-3 py-1.5">
        <button
          type="button"
          onClick={() => setTab('overview')}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
            tab === 'overview'
              ? 'bg-emerald-500/20 text-emerald-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Cpu className="h-3 w-3" />
          Compute
        </button>
        <button
          type="button"
          onClick={() => setTab('payload')}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
            tab === 'payload'
              ? 'bg-amber-500/20 text-amber-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <FileCode2 className="h-3 w-3" />
          Prompt ({llmExchanges.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('decisions')}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
            tab === 'decisions'
              ? 'bg-sky-500/20 text-sky-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Gauge className="h-3 w-3" />
          Decisions ({decisionExchanges.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setRuleTraces(getRuleTraceLog());
            setTab('rules');
          }}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
            tab === 'rules'
              ? 'bg-violet-500/20 text-violet-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Brain className="h-3 w-3" />
          Rules ({ruleTraces.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('network')}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
            tab === 'network'
              ? 'bg-emerald-500/20 text-emerald-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Network className="h-3 w-3" />
          Peers ({peerStats.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('wire')}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
            tab === 'wire'
              ? 'bg-emerald-500/20 text-emerald-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Activity className="h-3 w-3" />
          Wire ({wireEvents.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('benchmark');
            if (!benchReport) {
              setBenchReport(runSimulationLifecycleBenchmark(world));
            }
          }}
          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
            tab === 'benchmark'
              ? 'bg-emerald-500/25 text-emerald-200'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Gauge className="h-3 w-3" />
          Benchmark
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {tab === 'benchmark' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-2.5">
              <div>
                <div className="text-xs font-semibold text-emerald-200">
                  Pure Engine Lifecycle Benchmark (0ms · No LLM)
                </div>
                <div className="text-[10px] text-zinc-400">
                  Tests the exact production modules end-to-end against{' '}
                  <span className="text-zinc-200">{world?.title || 'Default Sandbox'}</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    useRpgStore
                      .getState()
                      .updateLlmSettings({
                        provider:
                          useRpgStore.getState().llmSettings.provider === 'engine-only'
                            ? 'horde'
                            : 'engine-only',
                      })
                  }
                  className="rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25"
                >
                  {llmSettings.provider === 'engine-only'
                    ? 'Engine Only: ON'
                    : 'Enable Engine-Only Mode'}
                </button>
                <button
                  type="button"
                  onClick={() => setBenchReport(runSimulationLifecycleBenchmark(world))}
                  className="rounded-md border border-amber-500/45 bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30"
                >
                  Run Benchmark
                </button>
              </div>
            </div>

            {benchReport && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2 font-mono text-[11px]">
                  <span
                    className={
                      benchReport.passedCount === benchReport.totalCount
                        ? 'font-bold text-emerald-300'
                        : 'font-bold text-rose-300'
                    }
                  >
                    {benchReport.passedCount}/{benchReport.totalCount} INVARIANTS PASSED
                  </span>
                  <span className="text-zinc-400">
                    Total {benchReport.totalDurationMs}ms · Prompt ~{benchReport.estimatedPromptTokens}{' '}
                    tok
                  </span>
                </div>
                <div className="space-y-1.5">
                  {benchReport.checks.map((chk) => (
                    <div
                      key={chk.id}
                      className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                        chk.passed
                          ? 'border-emerald-500/25 bg-emerald-950/15'
                          : 'border-rose-500/40 bg-rose-950/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-100">
                          {chk.passed ? '✅' : '❌'} {chk.label}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-400">
                          {chk.durationMs}ms
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-zinc-300/90">
                        {chk.detail}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        {tab === 'overview' && (
          <>
            {/* Session & Local Node */}
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-400">
                <span>Local Node &amp; Session</span>
                <span className="text-emerald-300">
                  {hw.hasWebGpu ? 'WebGPU' : 'WASM'} · {hw.cpuCores} cores
                  {hw.deviceMemoryGb ? ` · ${hw.deviceMemoryGb}GB RAM` : ''}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                <div>
                  <span className="text-zinc-500">Room:</span> {roomId || '(lobby)'}
                </div>
                <div>
                  <span className="text-zinc-500">Role:</span> {role || 'none'} ({connectionState})
                </div>
                <div className="truncate">
                  <span className="text-zinc-500">Self Peer:</span> {selfPeerId || '-'}
                </div>
                <div className="truncate">
                  <span className="text-zinc-500">Account:</span> {activeAccount?.characterName} (@
                  {activeAccount?.handle})
                </div>
                <div>
                  <span className="text-zinc-500">ONNX LLM:</span>{' '}
                  <span className="text-amber-300">
                    {onnxLlmStatus.state}
                    {onnxLlmStatus.backend ? ` (${onnxLlmStatus.backend})` : ''}
                  </span>
                </div>
                <div>
                  <span className="text-zinc-500">ONNX RAG:</span>{' '}
                  <span className="text-violet-300">
                    {ragWorkerStatus.state}
                    {ragWorkerStatus.backend ? ` (${ragWorkerStatus.backend})` : ''}
                  </span>
                </div>
                <div className="col-span-2 truncate">
                  <span className="text-zinc-500">Decision Judge:</span>{' '}
                  <span className="text-sky-300">
                    {decisionSettings.provider === 'onnx'
                      ? `ONNX ${decisionWorkerStatus.state}${
                          decisionWorkerStatus.backend ? ` (${decisionWorkerStatus.backend})` : ''
                        } · ${decisionSettings.onnxModel}`
                      : decisionSettings.provider === 'systemone-api'
                        ? `API · ${decisionSettings.apiModel}`
                        : 'Heuristic (0 MB)'}
                  </span>
                </div>
              </div>
            </div>

            {/* Active / Last Generation Stats */}
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5 space-y-2">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                Active &amp; Last Generation Host
              </div>

              {/* Text LLM */}
              <div className="rounded border border-zinc-800/80 bg-zinc-950/70 p-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-300">Text GM Generation</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      aiStatus.state === 'idle'
                        ? 'bg-zinc-800 text-zinc-400'
                        : aiStatus.state === 'error'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-amber-500/20 text-amber-200'
                    }`}
                  >
                    {aiStatus.state.toUpperCase()}
                  </span>
                </div>
                {aiStatus.state !== 'idle' ? (
                  <div className="mt-1 space-y-0.5 text-zinc-300">
                    <div>
                      <span className="text-zinc-500">Hosted By:</span>{' '}
                      <strong className="text-zinc-100">{aiStatus.runnerName || 'Host'}</strong>{' '}
                      {aiStatus.provider ? `[${aiStatus.provider}]` : ''}
                    </div>
                    <div className="truncate">
                      <span className="text-zinc-500">Model:</span> {aiStatus.model || 'Auto'}
                    </div>
                    {aiStatus.queuePosition !== undefined && (
                      <div>
                        <span className="text-zinc-500">Queue:</span> #{aiStatus.queuePosition} ·
                        ETA ~{aiStatus.waitTime ?? '?'}s
                      </div>
                    )}
                    {aiStatus.error && <div className="text-rose-300">{aiStatus.error}</div>}
                  </div>
                ) : lastLlmTelemetry ? (
                  <div className="mt-1 space-y-0.5 text-zinc-300">
                    <div>
                      <span className="text-zinc-500">Last Host:</span>{' '}
                      <strong className="text-zinc-100">{lastLlmTelemetry.runnerName}</strong> [
                      {lastLlmTelemetry.provider}]
                    </div>
                    <div className="truncate">
                      <span className="text-zinc-500">Model:</span> {lastLlmTelemetry.model}
                    </div>
                    <div>
                      <span className="text-zinc-500">Latency:</span>{' '}
                      {formatDuration(lastLlmTelemetry.durationMs)}
                      {lastLlmTelemetry.estimatedTokens
                        ? ` · ~${lastLlmTelemetry.estimatedTokens} tok`
                        : ''}
                      {lastLlmTelemetry.recalledCount !== undefined
                        ? ` · ${lastLlmTelemetry.recalledCount} RAG`
                        : ''}
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 text-zinc-500">No text turns completed yet.</div>
                )}
              </div>

              {/* Image Gen */}
              <div className="rounded border border-zinc-800/80 bg-zinc-950/70 p-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-emerald-300">Image Generation</span>
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                    {imageStatus.state.toUpperCase()}
                  </span>
                </div>
                {imageStatus.state !== 'idle' ? (
                  <div className="mt-1 space-y-0.5 text-zinc-300">
                    <div>
                      <span className="text-zinc-500">Hosted By:</span>{' '}
                      <strong className="text-zinc-100">{imageStatus.runnerName || 'Host'}</strong>{' '}
                      {imageStatus.provider ? `[${imageStatus.provider}]` : ''}
                    </div>
                    <div className="truncate">
                      <span className="text-zinc-500">Lane/Model:</span> {imageStatus.model || '-'}
                    </div>
                  </div>
                ) : lastImageTelemetry ? (
                  <div className="mt-1 space-y-0.5 text-zinc-300">
                    <div>
                      <span className="text-zinc-500">Last Host:</span>{' '}
                      <strong className="text-zinc-100">{lastImageTelemetry.runnerName}</strong> [
                      {lastImageTelemetry.provider}] ·{' '}
                      {formatDuration(lastImageTelemetry.durationMs)}
                    </div>
                    <div className="truncate">
                      <span className="text-zinc-500">Model:</span> {lastImageTelemetry.model}
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 text-zinc-500">No scene illustrations rendered yet.</div>
                )}
              </div>

              {/* RAG */}
              {lastRagMeta && (
                <div className="rounded border border-zinc-800/80 bg-zinc-950/70 p-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 font-semibold text-violet-300">
                      <Brain className="h-3 w-3" />
                      Last RAG Retrieval
                    </span>
                    <span className="text-[10px] text-violet-300">{lastRagMeta.method}</span>
                  </div>
                  <div className="mt-1 text-zinc-300">
                    Host: <strong>{lastRagMeta.runnerName}</strong> · Model: {lastRagMeta.model} ·{' '}
                    {lastRagMeta.recalledCount}/{lastRagMeta.poolSize} beats
                  </div>
                </div>
              )}
            </div>

            {/* Storage Breakdown */}
            <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-wider text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <HardDrive className="h-3 w-3" />
                  localStorage Breakdown
                </span>
                <span className="text-zinc-200">{formatBytes(totalStorageBytes)} / ~5.0 MB</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                {storageRows.map((row) => (
                  <div
                    key={row.key}
                    className="flex items-center justify-between rounded bg-zinc-950/70 px-2 py-1"
                  >
                    <span className="text-zinc-400">{row.key}</span>
                    <span className="text-zinc-200">{formatBytes(row.bytes)}</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {tab === 'payload' && (() => {
          const newestFirst = [...llmExchanges].reverse();
          const activeEx =
            newestFirst.find((e) => e.id === selectedExchangeId) ?? newestFirst[0] ?? null;

          const copyActiveView = async () => {
            if (!activeEx) return;
            const text =
              payloadSubTab === 'prompt'
                ? activeEx.requestPayload.prompt
                : payloadSubTab === 'messages'
                  ? JSON.stringify(
                      {
                        params: activeEx.requestPayload.params,
                        stopSequences: activeEx.requestPayload.stopSequences,
                        messages: activeEx.requestPayload.messages,
                      },
                      null,
                      2
                    )
                  : payloadSubTab === 'thinking'
                    ? activeEx.reasoning || '(No <think> / reasoning trace emitted by this model.)'
                    : payloadSubTab === 'response'
                      ? activeEx.rawResponse ?? activeEx.error ?? '(pending...)'
                      : JSON.stringify(activeEx.parsedResult ?? null, null, 2);
            try {
              await navigator.clipboard.writeText(text);
              setCopiedPayload(true);
              setTimeout(() => setCopiedPayload(false), 1600);
            } catch {
              // ignore
            }
          };

          return (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wider text-amber-300">
                  LLM Prompt Payloads &amp; Raw Responses
                </span>
                <div className="flex items-center gap-1">
                  {activeEx && (
                    <button
                      type="button"
                      onClick={() => void copyActiveView()}
                      className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-200 hover:border-amber-500/50 hover:text-amber-200"
                    >
                      <Copy className="h-2.5 w-2.5" />
                      {copiedPayload ? 'Copied!' : 'Copy View'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      clearLlmExchanges();
                      setSelectedExchangeId(null);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-400 hover:text-rose-300"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                    Clear
                  </button>
                </div>
              </div>

              {newestFirst.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-800 p-5 text-center text-zinc-500">
                  Run a GM turn to inspect the exact outgoing prompt, chat messages payload, raw
                  LLM output, and parsed DIRECTOR/CHOICES schema here.
                </div>
              ) : (
                <>
                  {/* Exchange Picker */}
                  <div className="flex gap-1 overflow-x-auto pb-1">
                    {newestFirst.map((ex, i) => {
                      const isSel = activeEx?.id === ex.id;
                      return (
                        <button
                          key={ex.id}
                          type="button"
                          onClick={() => setSelectedExchangeId(ex.id)}
                          className={`shrink-0 rounded-md border px-2 py-1 text-left text-[10px] transition ${
                            isSel
                              ? 'border-amber-400/70 bg-amber-500/15 text-amber-100'
                              : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          <div className="font-semibold">
                            #{newestFirst.length - i} {ex.mode} · {formatClock(ex.timestamp)}
                          </div>
                          <div className="text-[9px] opacity-80">
                            ~{ex.estimatedTokens}t · {ex.provider}
                            {ex.error ? ' · ERR' : ex.rawResponse ? ' · OK' : ' · ...'}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {activeEx && (
                    <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-zinc-300">
                        <span className="truncate font-semibold text-zinc-100">
                          {activeEx.model} [{activeEx.provider}]
                        </span>
                        <span className="text-zinc-400">
                          ~{activeEx.estimatedTokens} tok · {activeEx.includedEntries} turns ·{' '}
                          {activeEx.recalledCount} RAG
                          {activeEx.compactMode ? ' · COMPACT' : ''}
                          {activeEx.durationMs ? ` · ${formatDuration(activeEx.durationMs)}` : ''}
                        </span>
                      </div>

                      {/* Sub-tabs */}
                      <div className="grid grid-cols-5 gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[10px]">
                        {(
                          [
                            ['prompt', 'Prompt'],
                            ['messages', 'JSON'],
                            ['thinking', activeEx.reasoning ? 'Think ●' : 'Think'],
                            ['response', 'Output'],
                            ['parsed', 'Parsed'],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setPayloadSubTab(id)}
                            className={`rounded py-1 font-semibold transition ${
                              payloadSubTab === id
                                ? id === 'thinking'
                                  ? 'bg-violet-500/25 text-violet-200'
                                  : 'bg-amber-500/20 text-amber-200'
                                : 'text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      {activeEx.error && (
                        <div className="rounded border border-rose-500/40 bg-rose-950/40 px-2 py-1 text-[10px] text-rose-200">
                          Error: {activeEx.error}
                        </div>
                      )}

                      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-zinc-800/90 bg-zinc-950 p-2.5 text-[10px] leading-relaxed text-zinc-200">
                        {payloadSubTab === 'prompt'
                          ? activeEx.requestPayload.prompt
                          : payloadSubTab === 'messages'
                            ? JSON.stringify(
                                {
                                  params: activeEx.requestPayload.params,
                                  stopSequences: activeEx.requestPayload.stopSequences,
                                  messages: activeEx.requestPayload.messages,
                                },
                                null,
                                2
                              )
                            : payloadSubTab === 'thinking'
                              ? activeEx.reasoning ||
                                '(No <think> / reasoning_content trace emitted by this model.)'
                              : payloadSubTab === 'response'
                                ? activeEx.rawResponse ?? '(Waiting for LLM response...)'
                                : JSON.stringify(
                                    activeEx.parsedResult ?? { status: 'Not parsed yet' },
                                    null,
                                    2
                                  )}
                      </pre>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })()}

        {tab === 'decisions' && (() => {
          const newestFirst = [...decisionExchanges].reverse();
          const activeDec =
            newestFirst.find((d) => d.id === selectedDecisionId) ?? newestFirst[0] ?? null;

          const copyActiveDecision = async () => {
            if (!activeDec) return;
            try {
              await navigator.clipboard.writeText(JSON.stringify(activeDec, null, 2));
              setCopiedPayload(true);
              setTimeout(() => setCopiedPayload(false), 1600);
            } catch {
              // ignore
            }
          };

          return (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wider text-sky-300">
                  Decision Engine Passes (ONNX NLI / Jev-Kev / Heuristic)
                </span>
                <div className="flex items-center gap-1">
                  {activeDec && (
                    <button
                      type="button"
                      onClick={() => void copyActiveDecision()}
                      className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-200 hover:border-sky-500/50 hover:text-sky-200"
                    >
                      <Copy className="h-2.5 w-2.5" />
                      {copiedPayload ? 'Copied!' : 'Copy JSON'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      clearDecisionExchanges();
                      setSelectedDecisionId(null);
                    }}
                    className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-400 hover:text-rose-300"
                  >
                    <Trash2 className="h-2.5 w-2.5" />
                    Clear
                  </button>
                </div>
              </div>

              {newestFirst.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-800 p-5 text-center text-zinc-500">
                  Submit an action or resolve a GM turn to inspect Pre-Roll Difficulty/Consequence
                  and Post-Narration Drift decisions here.
                </div>
              ) : (
                <>
                  <div className="flex gap-1 overflow-x-auto pb-1">
                    {newestFirst.map((dec, i) => {
                      const isSel = activeDec?.id === dec.id;
                      return (
                        <button
                          key={dec.id}
                          type="button"
                          onClick={() => setSelectedDecisionId(dec.id)}
                          className={`shrink-0 rounded-md border px-2 py-1 text-left text-[10px] transition ${
                            isSel
                              ? 'border-sky-400/70 bg-sky-500/15 text-sky-100'
                              : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          <div className="font-semibold">
                            #{newestFirst.length - i}{' '}
                            {dec.stage === 'pre_roll' ? 'PRE-ROLL' : 'DRIFT'} ·{' '}
                            {formatClock(dec.timestamp)}
                          </div>
                          <div className="text-[9px] opacity-80">
                            {dec.provider} · {formatDuration(dec.latencyMs)}
                            {dec.fallbackUsed ? ' · FB' : ''}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {activeDec && (
                    <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                        <span className="truncate font-semibold text-zinc-100">
                          {activeDec.model} [{activeDec.provider}]
                        </span>
                        <span className="text-zinc-400">
                          {formatDuration(activeDec.latencyMs)}
                          {activeDec.fallbackUsed ? ' · fallback' : ''}
                        </span>
                      </div>

                      {activeDec.error && (
                        <div className="rounded border border-rose-500/40 bg-rose-950/40 px-2 py-1 text-[10px] text-rose-200">
                          Error: {activeDec.error}
                        </div>
                      )}

                      <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-zinc-800/90 bg-zinc-950 p-2.5 text-[10px] leading-relaxed text-zinc-200">
                        {JSON.stringify(
                          {
                            verdict: activeDec.verdict,
                            answers: activeDec.answers,
                            stateSummary: activeDec.stateSummary,
                          },
                          null,
                          2
                        )}
                      </pre>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })()}

        {tab === 'network' && (
          <>
            {/* Participants + WebRTC IPs + Hardware + Compute Pool */}
            <div className="space-y-2">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                Participants, WebRTC IPs &amp; Compute Capabilities
              </div>

              {Object.values(participants).length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-800 p-4 text-center text-zinc-500">
                  Join or host a room to inspect live WebRTC peer IPs and RTT.
                </div>
              ) : (
                Object.values(participants).map((p) => {
                  const cap = peerCapabilities[p.accountId];
                  const net = peerStatsByPeerId.get(p.peerId);
                  const isSelf = p.peerId === selfPeerId;
                  const online = onlineSet.has(p.accountId) || isSelf;

                  return (
                    <div
                      key={p.accountId}
                      className="space-y-1.5 rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1">
                        <span className="font-semibold text-zinc-100">
                          {p.name} <span className="text-zinc-500">@{p.handle}</span>{' '}
                          {isSelf && <span className="text-amber-300">(self)</span>}
                        </span>
                        <div className="flex items-center gap-1">
                          {cap?.volunteerServerManager && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                              <Server className="h-2.5 w-2.5" />
                              Server Mgr
                            </span>
                          )}
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] ${
                              online
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-zinc-800 text-zinc-500'
                            }`}
                          >
                            {online ? 'ONLINE' : 'OFFLINE'}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[10px] text-zinc-300">
                        <div className="truncate">
                          <span className="text-zinc-500">PeerID:</span> {p.peerId}
                        </div>
                        <div>
                          <span className="text-zinc-500">HW:</span>{' '}
                          {cap
                            ? `${cap.hasWebGpu ? 'WebGPU' : 'WASM'} · ${cap.cpuCores}c${
                                cap.deviceMemoryGb ? ` · ${cap.deviceMemoryGb}GB` : ''
                              }`
                            : 'unknown'}
                        </div>
                        <div className="truncate">
                          <span className="text-zinc-500">LLM:</span>{' '}
                          {cap ? `${cap.llmProvider} (${cap.llmModelLabel})` : '-'}
                        </div>
                        <div>
                          <span className="text-zinc-500">Jobs:</span>{' '}
                          {cap
                            ? `T:${cap.textJobs} I:${cap.imageJobs} R:${cap.ragJobs} Err:${cap.recentFailures}`
                            : '-'}
                        </div>
                      </div>

                      {!isSelf && (
                        <div className="rounded border border-zinc-800/90 bg-zinc-950/80 p-2 text-[10px]">
                          {net ? (
                            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
                              <div>
                                <span className="text-zinc-500">Remote IP:</span>{' '}
                                <span className="font-semibold text-sky-300">
                                  {net.remoteIp
                                    ? `${net.remoteIp}:${net.remotePort ?? '?'}`
                                    : '(mDNS / hidden)'}
                                </span>
                              </div>
                              <div>
                                <span className="text-zinc-500">ICE:</span> {net.iceConnectionState}{' '}
                                ({net.remoteCandidateType || '?'}/{net.protocol || '?'})
                              </div>
                              <div>
                                <span className="text-zinc-500">Local IP:</span>{' '}
                                {net.localIp ? `${net.localIp}:${net.localPort ?? '?'}` : '-'} (
                                {net.localCandidateType || '?'})
                              </div>
                              <div>
                                <span className="text-zinc-500">RTT / Traffic:</span>{' '}
                                {net.rttMs !== undefined ? `${net.rttMs}ms` : '-'} · &uarr;
                                {formatBytes(net.bytesSent)} &darr;{formatBytes(net.bytesReceived)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-zinc-500">
                              No active RTCPeerConnection stats for this peer.
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Nostr Signaling Relays */}
            <div className="space-y-1.5">
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-zinc-400">
                <Radio className="h-3 w-3" />
                Nostr Signaling Relays ({relays.length})
              </div>
              <div className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-900/60 p-2">
                {relays.length === 0 ? (
                  <div className="text-center text-zinc-500">No active relay sockets.</div>
                ) : (
                  relays.map((r) => (
                    <div key={r.url} className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="truncate text-zinc-300">{r.url}</span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-semibold ${
                          r.state === 'OPEN'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : r.state === 'CONNECTING'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-rose-500/20 text-rose-300'
                        }`}
                      >
                        {r.state}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </>
        )}

        {tab === 'wire' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider text-zinc-400">
                Recent WebRTC Wire Packets (Newest First)
              </span>
              <button
                type="button"
                onClick={() => clearWireEvents()}
                className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-400 hover:text-rose-300"
              >
                <Trash2 className="h-2.5 w-2.5" />
                Clear
              </button>
            </div>
            <div className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-900/50 p-2">
              {wireEvents.length === 0 ? (
                <div className="py-4 text-center text-zinc-500">No packets logged yet.</div>
              ) : (
                [...wireEvents].reverse().map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between gap-2 rounded bg-zinc-950/70 px-2 py-1 text-[10px]"
                  >
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="text-zinc-500">{formatClock(ev.timestamp)}</span>
                      <span
                        className={`rounded px-1 font-bold ${
                          ev.direction === 'in'
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {ev.direction === 'in' ? 'IN ' : 'OUT'}
                      </span>
                      <span className="truncate font-semibold text-zinc-200">{ev.type}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-zinc-500">
                      <span className="max-w-[90px] truncate">{ev.peerId || '-'}</span>
                      <span className="text-zinc-300">{formatBytes(ev.bytes)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'rules' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider text-violet-300">
                WorldSchema Rule Block Trace (Newest First)
              </span>
              <button
                type="button"
                onClick={() => {
                  clearRuleTraceLog();
                  setRuleTraces([]);
                }}
                className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] text-zinc-400 hover:text-rose-300"
              >
                <Trash2 className="h-2.5 w-2.5" />
                Clear
              </button>
            </div>
            <div className="space-y-1 rounded-lg border border-zinc-800 bg-zinc-900/50 p-2">
              {ruleTraces.length === 0 ? (
                <div className="py-4 text-center text-zinc-500">No WorldRuleBlocks fired yet.</div>
              ) : (
                [...ruleTraces].reverse().map((rt, idx) => (
                  <div
                    key={`${rt.ruleId}-${rt.timestamp}-${idx}`}
                    className="space-y-0.5 rounded bg-zinc-950/80 px-2 py-1.5 text-[10px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-violet-200">{rt.ruleName}</span>
                      <span className="text-zinc-500">
                        {formatClock(rt.timestamp)} · {rt.trigger}
                      </span>
                    </div>
                    <div className="text-zinc-300">
                      <span className="text-amber-300">{rt.actorName}:</span> {rt.summary}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
