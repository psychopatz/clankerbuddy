import { describe, expect, it, vi } from 'vitest';
import { RoomSessionRuntime } from './runtime';

describe('RoomSessionRuntime isolation', () => {
  it('deterministically aborts active jobs, disconnects transport, and clears all room maps on resetSession()', async () => {
    const rt = new RoomSessionRuntime();
    const disconnect = vi.fn().mockResolvedValue(undefined);
    const llmCtrl = new AbortController();
    const imgCtrl = new AbortController();

    rt.transport = {
      kind: 'trystero-webrtc',
      connect: vi.fn(),
      disconnect,
      send: vi.fn(),
      getSelfId: () => 'self',
      getConnectedPeers: () => [],
      getRelayHealth: () => ({ connected: 1, total: 1 }),
      getRelayDetails: () => [],
      getPeerNetworkStats: async () => [],
    };
    rt.llmAbortController = llmCtrl;
    rt.imageAbortController = imgCtrl;
    rt.localLlmJobId = 'job-1';
    rt.stickyHordeModel = 'Qwen/Qwen2.5-14B-Instruct';
    rt.excludedHordeModels.add('bad-1b-model');
    rt.peerToAccountMap.set('peer-1', 'acct-1');
    rt.kickedAccountIds.add('acct-bad');
    rt.processedClientMsgIds.add('msg-1');
    rt.guestHadSynced = true;
    rt.guestLostHost = true;

    await rt.resetSession();

    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(llmCtrl.signal.aborted).toBe(true);
    expect(imgCtrl.signal.aborted).toBe(true);
    expect(rt.transport).toBeNull();
    expect(rt.localLlmJobId).toBeNull();
    expect(rt.stickyHordeModel).toBeNull();
    expect(rt.excludedHordeModels.size).toBe(0);
    expect(rt.peerToAccountMap.size).toBe(0);
    expect(rt.kickedAccountIds.size).toBe(0);
    expect(rt.processedClientMsgIds.size).toBe(0);
    expect(rt.guestHadSynced).toBe(false);
    expect(rt.guestLostHost).toBe(false);
  });
});
