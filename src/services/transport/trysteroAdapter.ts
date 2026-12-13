import { getRelaySockets, joinRoom, selfId } from 'trystero/nostr';
import type { ActionSender, Room } from 'trystero';
import type { WireEnvelope, WireMessage } from '../../types/protocol';
import type { RelayHealth } from '../../types/rpg';
import type { TransportAdapter, TransportCallbacks, TransportConnectOptions } from './adapter';
import { ChunkReassembler, encodeForTransport } from './chunker';

const APP_ID = 'clankerbuddy-rpg-v1';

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
    for (const frame of frames) {
      await this.sendPacket(JSON.stringify(frame), targetPeerId ?? null);
    }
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

  private cleanupLocal(): void {
    this.room = null;
    this.sendPacket = null;
    this.connectedPeers.clear();
    this.reassembler.clear();
  }
}
