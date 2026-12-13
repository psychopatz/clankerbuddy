import type { WireMessage } from '../../types/protocol';
import type { PeerNetworkStats, RelayHealth, RelaySocketDetail } from '../../types/rpg';

export interface TransportCallbacks {
  onMessage: (message: WireMessage, peerId: string) => void;
  onPeerJoin: (peerId: string) => void;
  onPeerLeave: (peerId: string) => void;
  onError: (error: string) => void;
}

export interface TransportConnectOptions {
  roomId: string;
  passphrase?: string;
}

export interface TransportAdapter {
  readonly kind: 'trystero-webrtc' | 'websocket';
  connect(options: TransportConnectOptions, callbacks: TransportCallbacks): void;
  disconnect(): Promise<void>;
  send(message: WireMessage, targetPeerId?: string): Promise<void>;
  getSelfId(): string;
  getConnectedPeers(): string[];
  getRelayHealth(): RelayHealth;
  getRelayDetails(): RelaySocketDetail[];
  getPeerNetworkStats(): Promise<PeerNetworkStats[]>;
}
