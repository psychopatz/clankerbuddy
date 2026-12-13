import { describe, expect, it, vi } from 'vitest';
import type { RoomRecord } from '../../types/rpg';
import {
  exportRoomToJson,
  normalizeWorldConfig,
  purgeImagesFromRoomRecord,
} from '../storage/localStore';
import { findAutoResumeRoomId } from './helpers';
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
    const decReject = vi.fn();
    rt.pendingRemoteDecisionJobs.set('dec-1', {
      resolve: vi.fn(),
      reject: decReject,
      timer: 0,
    });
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
    expect(decReject).toHaveBeenCalledTimes(1);
    expect(rt.pendingRemoteDecisionJobs.size).toBe(0);
    expect(rt.guestHadSynced).toBe(false);
    expect(rt.guestLostHost).toBe(false);
  });

  it('auto-resumes locally hosted #room=... URLs, strips passphrases on JSON export, and purges scene images cleanly', () => {
    const world = normalizeWorldConfig({
      title: 'The Receding Tide',
      location: 'Blackrock Lighthouse',
      sceneThreat: 'Void-leech beneath the gallery',
    });
    if (world.campaignMap) {
      world.campaignMap.nodes[0].imageDataUrl = 'data:image/webp;base64,NODE_IMG_DATA';
    }

    const hostRoom: RoomRecord = {
      roomId: 'velvet-relic-tuif',
      role: 'host',
      passphrase: 'secret-key',
      createdAt: 1000,
      updatedAt: 2000,
      world,
      participants: {},
      entries: [
        {
          id: 'e1',
          seq: 1,
          kind: 'gm',
          authorPeerId: 'gm',
          authorName: 'Game Master',
          content: 'Rain lashes the gallery glass.',
          timestamp: 1500,
          imageDataUrl: 'data:image/webp;base64,ENTRY_IMG_DATA',
        },
      ],
      lastSeq: 1,
    };

    expect(
      findAutoResumeRoomId(
        { roomId: 'velvet-relic-tuif', passphrase: '', requiresPassphrase: true },
        { 'velvet-relic-tuif': hostRoom }
      )
    ).toBe('velvet-relic-tuif');

    expect(
      findAutoResumeRoomId(
        { roomId: 'other-room-1234', passphrase: '', requiresPassphrase: false },
        { 'velvet-relic-tuif': hostRoom }
      )
    ).toBeNull();

    const exported = exportRoomToJson(hostRoom);
    expect(exported).not.toContain('secret-key');

    const purged = purgeImagesFromRoomRecord(hostRoom);
    expect(purged.purgedCount).toBe(2);
    expect(purged.freedBytes).toBeGreaterThan(0);
    expect(purged.record.entries[0].imageDataUrl).toBeUndefined();
    expect(purged.record.entries[0].content).toBe('Rain lashes the gallery glass.');
    expect(purged.record.world.campaignMap?.nodes[0].imageDataUrl).toBeUndefined();
  });
});
