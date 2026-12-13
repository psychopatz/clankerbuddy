import { describe, expect, it } from 'vitest';
import type { ComputePolicy, PeerCapabilities } from '../../types/rpg';
import { selectComputeCandidates } from './balancer';

function makeCap(
  overrides: Partial<PeerCapabilities> & { accountId: string; peerId: string }
): PeerCapabilities {
  return {
    shareCompute: true,
    volunteerServerManager: false,
    hasWebGpu: false,
    cpuCores: 4,
    llmProvider: 'horde',
    llmModelLabel: 'AI Horde (Auto)',
    hasCustomLlm: false,
    onnxLlmReady: false,
    hasHordeKey: false,
    imageProvider: 'horde',
    imageModelLabel: 'Auto Multi-Lane',
    hasCustomImage: false,
    ragProvider: 'bm25',
    ragModel: 'BM25',
    ragReady: false,
    textJobs: 0,
    imageJobs: 0,
    ragJobs: 0,
    recentFailures: 0,
    updatedAt: 1,
    ...overrides,
  };
}

describe('compute load balancer', () => {
  it('rotates jobs across equal peers in auto mode and avoids peers with recent failures', () => {
    const policy: ComputePolicy = {
      balancingMode: 'auto',
      pinnedLlmAccountId: null,
      pinnedImageAccountId: null,
      pinnedRagAccountId: null,
    };

    const caps: Record<string, PeerCapabilities> = {
      host: makeCap({ accountId: 'host', peerId: 'p-host', textJobs: 2 }),
      guestA: makeCap({ accountId: 'guestA', peerId: 'p-a', textJobs: 0 }),
      guestB: makeCap({ accountId: 'guestB', peerId: 'p-b', textJobs: 0, recentFailures: 2 }),
    };

    const ranked = selectComputeCandidates({
      role: 'llm',
      policy,
      capabilitiesMap: caps,
      onlineAccountIds: ['host', 'guestA', 'guestB'],
      hostAccountId: 'host',
      hostPeerId: 'p-host',
    });

    expect(ranked.map((r) => r.accountId)).toEqual(['guestA', 'host', 'guestB']);
  });

  it('prioritizes a volunteered Server Manager running local WebGPU ONNX LLM over Horde anon', () => {
    const policy: ComputePolicy = {
      balancingMode: 'auto',
      pinnedLlmAccountId: null,
      pinnedImageAccountId: null,
      pinnedRagAccountId: null,
    };

    const caps: Record<string, PeerCapabilities> = {
      host: makeCap({ accountId: 'host', peerId: 'p-host' }),
      powerPc: makeCap({
        accountId: 'powerPc',
        peerId: 'p-power',
        volunteerServerManager: true,
        hasWebGpu: true,
        cpuCores: 16,
        llmProvider: 'onnx',
        llmModelLabel: 'ONNX · Qwen2.5-1.5B-Instruct',
        onnxLlmReady: true,
      }),
    };

    const ranked = selectComputeCandidates({
      role: 'llm',
      policy,
      capabilitiesMap: caps,
      onlineAccountIds: ['host', 'powerPc'],
      hostAccountId: 'host',
      hostPeerId: 'p-host',
    });

    expect(ranked[0].accountId).toBe('powerPc');
    expect(ranked[0].reason).toContain('Server Mgr');
  });

  it('prefers stronger PC hosting ready ONNX RAG for the whole party', () => {
    const policy: ComputePolicy = {
      balancingMode: 'auto',
      pinnedLlmAccountId: null,
      pinnedImageAccountId: null,
      pinnedRagAccountId: null,
    };

    const caps: Record<string, PeerCapabilities> = {
      host: makeCap({ accountId: 'host', peerId: 'p-host', ragProvider: 'bm25', ragReady: false }),
      strongGuest: makeCap({
        accountId: 'strongGuest',
        peerId: 'p-strong',
        ragProvider: 'onnx',
        ragModel: 'Xenova/bge-small-en-v1.5',
        ragReady: true,
        hasWebGpu: true,
      }),
    };

    const ranked = selectComputeCandidates({
      role: 'rag',
      policy,
      capabilitiesMap: caps,
      onlineAccountIds: ['host', 'strongGuest'],
      hostAccountId: 'host',
      hostPeerId: 'p-host',
    });

    expect(ranked[0].accountId).toBe('strongGuest');
  });

  it('honors manual pin overrides and skips guests who disabled shareCompute in auto mode', () => {
    const caps: Record<string, PeerCapabilities> = {
      host: makeCap({ accountId: 'host', peerId: 'p-host' }),
      guestPrivate: makeCap({
        accountId: 'guestPrivate',
        peerId: 'p-priv',
        shareCompute: false,
        hasCustomLlm: true,
      }),
    };

    const autoRanked = selectComputeCandidates({
      role: 'llm',
      policy: {
        balancingMode: 'auto',
        pinnedLlmAccountId: null,
        pinnedImageAccountId: null,
        pinnedRagAccountId: null,
      },
      capabilitiesMap: caps,
      onlineAccountIds: ['host', 'guestPrivate'],
      hostAccountId: 'host',
      hostPeerId: 'p-host',
    });
    expect(autoRanked.map((c) => c.accountId)).toEqual(['host']);

    const manualPinned = selectComputeCandidates({
      role: 'llm',
      policy: {
        balancingMode: 'manual',
        pinnedLlmAccountId: 'guestPrivate',
        pinnedImageAccountId: null,
        pinnedRagAccountId: null,
      },
      capabilitiesMap: caps,
      onlineAccountIds: ['host', 'guestPrivate'],
      hostAccountId: 'host',
      hostPeerId: 'p-host',
    });
    expect(manualPinned[0].accountId).toBe('guestPrivate');
  });
});
