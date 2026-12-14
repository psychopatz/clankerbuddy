import { getRelaySockets, joinRoom, selfId } from 'trystero/nostr';
import type { ActionSender, Room } from 'trystero';
import type { WireEnvelope, WireMessage } from '../../types/protocol';
import type { PeerNetworkStats, RelayHealth, RelaySocketDetail } from '../../types/rpg';
import { recordWireEvent } from '../debug/debugMode';
import type { TransportAdapter, TransportCallbacks, TransportConnectOptions } from './adapter';
import { ChunkReassembler, encodeForTransport } from './chunker';

const APP_ID = 'clankersrealm-rpg-v1';

const STUN_RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

// Live-verified public Nostr relays that accept Trystero ephemeral signaling events (kind 20000-29999).
const NOSTR_RELAYS = [
  'wss://nos.lol',
  'wss://relay.snort.social',
  'wss://nostr.sathoarder.com',
  'wss://relay.mostro.network',
  'wss://yabu.me/v2',
  'wss://relay.primal.net',
  'wss://nostr.data.haus',
];

function readyStateLabel(readyState: number): RelaySocketDetail['state'] {
  switch (readyState) {
    case 0:
      return 'CONNECTING';
    case 1:
      return 'OPEN';
    case 2:
      return 'CLOSING';
    default:
      return 'CLOSED';
  }
}

interface RawRtcCandidateStat {
  id: string;
  type: string;
  address?: string;
  ip?: string;
  port?: number;
  candidateType?: string;
  protocol?: string;
}

interface RawRtcPairStat {
  type: string;
  state?: string;
  nominated?: boolean;
  selected?: boolean;
  localCandidateId?: string;
  remoteCandidateId?: string;
  currentRoundTripTime?: number;
  bytesSent?: number;
  bytesReceived?: number;
}

export class TrysteroAdapter implements TransportAdapter {
  readonly kind = 'trystero-webrtc' as const;

  private room: Room | null = null;
  private sendPacket: ActionSender<string> | null = null;
  private reassembler = new ChunkReassembler();
  private connectedPeers = new Set<string>();

  connect(options: TransportConnectOptions, callbacks: TransportCallbacks): void {
    this.cleanupLocal();

    const cleanPassphrase = options.passphrase?.trim();
    let room: Room;
    try {
      room = joinRoom(
        {
          appId: APP_ID,
          ...(cleanPassphrase ? { password: cleanPassphrase } : {}),
          rtcConfig: STUN_RTC_CONFIG,
          relayUrls: NOSTR_RELAYS,
          relayRedundancy: 4,
        },
        options.roomId
      );
    } catch (err) {
      callbacks.onError(
        err instanceof Error
          ? err.message
          : 'Failed to join signaling room. Check passphrase or relay access.'
      );
      return;
    }

    this.room = room;

    const [sendPacket, onPacket] = room.makeAction<string>('rpgmsg');
    this.sendPacket = sendPacket;

    onPacket((raw, peerId) => {
      try {
        const envelope = JSON.parse(raw) as WireEnvelope;
        const assembled = this.reassembler.accept(peerId, envelope);
        if (assembled) {
          recordWireEvent({
            direction: 'in',
            type: assembled.type,
            peerId,
            bytes: raw.length,
          });
          callbacks.onMessage(assembled, peerId);
        }
      } catch {
        // Ignore malformed frames
      }
    });

    room.onPeerJoin((peerId) => {
      this.connectedPeers.add(peerId);
      callbacks.onPeerJoin(peerId);
    });

    room.onPeerLeave((peerId) => {
      this.connectedPeers.delete(peerId);
      callbacks.onPeerLeave(peerId);
    });
  }

  async disconnect(): Promise<void> {
    const activeRoom = this.room;
    this.cleanupLocal();
    if (activeRoom) {
      await activeRoom.leave();
    }
  }

  async send(message: WireMessage, targetPeerId?: string): Promise<void> {
    if (!this.sendPacket) {
      return;
    }

    const frames = encodeForTransport(message);
    let totalBytes = 0;
    for (const frame of frames) {
      const serialized = JSON.stringify(frame);
      totalBytes += serialized.length;
      await this.sendPacket(serialized, targetPeerId ?? null);
    }
    recordWireEvent({
      direction: 'out',
      type: message.type,
      peerId: targetPeerId || 'broadcast',
      bytes: totalBytes,
    });
  }

  getSelfId(): string {
    return selfId;
  }

  getConnectedPeers(): string[] {
    return Array.from(this.connectedPeers);
  }

  getRelayHealth(): RelayHealth {
    try {
      const sockets = Object.values(getRelaySockets());
      const connected = sockets.filter((ws) => ws && ws.readyState === WebSocket.OPEN).length;
      return {
        connected,
        total: sockets.length,
      };
    } catch {
      return { connected: 0, total: 0 };
    }
  }

  getRelayDetails(): RelaySocketDetail[] {
    try {
      const map = getRelaySockets();
      return Object.entries(map).map(([url, ws]) => ({
        url,
        state: ws ? readyStateLabel(ws.readyState) : 'CLOSED',
      }));
    } catch {
      return [];
    }
  }

  async getPeerNetworkStats(): Promise<PeerNetworkStats[]> {
    if (!this.room) return [];
    let peersMap: Record<string, RTCPeerConnection>;
    try {
      peersMap = this.room.getPeers();
    } catch {
      return [];
    }

    const results = await Promise.all(
      Object.entries(peersMap).map(async ([peerId, pc]) => {
        const base: PeerNetworkStats = {
          peerId,
          connectionState: pc.connectionState || 'unknown',
          iceConnectionState: pc.iceConnectionState || 'unknown',
          bytesSent: 0,
          bytesReceived: 0,
        };

        try {
          const report = await pc.getStats();
          const localCandidates = new Map<string, RawRtcCandidateStat>();
          const remoteCandidates = new Map<string, RawRtcCandidateStat>();
          let selectedPair: RawRtcPairStat | null = null;
          let fallbackPair: RawRtcPairStat | null = null;

          for (const stat of report.values()) {
            const raw = stat as unknown as RawRtcCandidateStat & RawRtcPairStat;
            if (raw.type === 'local-candidate') {
              localCandidates.set(raw.id, raw);
            } else if (raw.type === 'remote-candidate') {
              remoteCandidates.set(raw.id, raw);
            } else if (raw.type === 'candidate-pair') {
              if (raw.state === 'succeeded' && (raw.nominated || raw.selected)) {
                selectedPair = raw;
              } else if (raw.state === 'succeeded' && !fallbackPair) {
                fallbackPair = raw;
              }
            }
          }

          const pair = selectedPair ?? fallbackPair;
          if (pair) {
            const local = pair.localCandidateId
              ? localCandidates.get(pair.localCandidateId)
              : undefined;
            const remote = pair.remoteCandidateId
              ? remoteCandidates.get(pair.remoteCandidateId)
              : undefined;

            base.remoteIp = remote?.address || remote?.ip;
            base.remotePort = remote?.port;
            base.remoteCandidateType = remote?.candidateType;
            base.localIp = local?.address || local?.ip;
            base.localPort = local?.port;
            base.localCandidateType = local?.candidateType;
            base.protocol = (remote?.protocol || local?.protocol)?.toUpperCase();
            if (typeof pair.currentRoundTripTime === 'number') {
              base.rttMs = Math.round(pair.currentRoundTripTime * 1000);
            }
            base.bytesSent = typeof pair.bytesSent === 'number' ? pair.bytesSent : 0;
            base.bytesReceived = typeof pair.bytesReceived === 'number' ? pair.bytesReceived : 0;
          }
        } catch {
          // Some browsers restrict getStats during transient state transitions
        }

        return base;
      })
    );

    return results;
  }

  private cleanupLocal(): void {
    this.room = null;
    this.sendPacket = null;
    this.connectedPeers.clear();
    this.reassembler.clear();
  }
}
