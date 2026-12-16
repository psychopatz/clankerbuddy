import { joinRoom, type Room } from 'trystero/nostr';
import { DEFAULT_GM_INSTRUCTIONS, type WorldPreset } from '../../data/presets';
import type {
  CommunityScenarioManifest,
  ScenarioForkMeta,
  ScenarioSharingMode,
} from '../../types/rpg';
import { evaluateScenarioDepth } from '../sim/scenarioGrader';
import { ensureWorldSchema } from '../sim/worldSchema';
import { loadCustomPresets } from '../storage/localStore';
import {
  loadCommunityHubPrivacy,
  loadCommunityScenarioCache,
  loadTombstonedScenarioIds,
  recordTombstonedScenarioId,
  signScenarioPayload,
  upsertCachedCommunityScenario,
  verifyScenarioSignature,
} from '../storage/scenarioHubCache';

const HUB_APP_ID = 'clankersrealm-scenario-hub-v1';
const HUB_ROOM_ID = 'catalog-v1';
const MAX_PAYLOAD_BYTES = 64 * 1024;
const MAX_MANIFESTS_PER_PEER = 20;

const NOSTR_RELAYS = [
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.snort.social',
  'wss://yabu.me/v2',
];

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Bytes(input: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(input);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', data);
    return new Uint8Array(buf);
  }
  // Deterministic fallback for non-subtle test runtimes
  const out = new Uint8Array(32);
  let h1 = 2166136261;
  for (let i = 0; i < data.length; i += 1) {
    h1 ^= data[i];
    h1 = Math.imul(h1, 16777619);
    out[i % 32] = (out[i % 32] ^ (h1 & 0xff)) & 0xff;
  }
  return out;
}

export async function sha256Hex(input: string): Promise<string> {
  return bytesToHex(await sha256Bytes(input));
}

/**
 * Deterministic canonical JSON payload for content-addressed SHA-256 hashing.
 */
export function serializeCanonicalPreset(preset: WorldPreset): string {
  const payload = {
    label: preset.label.trim().slice(0, 64),
    tagline: preset.tagline.trim().slice(0, 140),
    world: {
      title: preset.world.title.trim().slice(0, 64),
      location: preset.world.location.trim().slice(0, 80),
      sceneThreat: preset.world.sceneThreat.trim().slice(0, 140),
      setting: preset.world.setting.trim().slice(0, 800),
      openingScene: preset.world.openingScene.trim().slice(0, 1200),
      gmInstructions: (preset.world.gmInstructions || DEFAULT_GM_INSTRUCTIONS).slice(0, 2400),
      memoryNotes: (preset.world.memoryNotes || '').slice(0, 1200),
      ...(preset.world.ruleset ? { ruleset: preset.world.ruleset } : {}),
      schema: ensureWorldSchema(preset.world.schema),
    },
    openingChoices: {
      concrete: [
        String(preset.openingChoices?.concrete?.[0] || 'Explore the surroundings').slice(0, 120),
        String(preset.openingChoices?.concrete?.[1] || 'Assess immediate threats').slice(0, 120),
      ],
      openEndedHint: String(preset.openingChoices?.openEndedHint || 'Take a custom action').slice(0, 120),
    },
  };
  return JSON.stringify(payload);
}

export async function computeScenarioContentHash(preset: WorldPreset): Promise<string> {
  return sha256Hex(serializeCanonicalPreset(preset));
}

function buildManifestSignString(m: {
  scenarioId: string;
  version: number;
  contentHash: string;
  updatedAt: number;
}): string {
  return `clankersrealm:scenario:${m.scenarioId}:v${m.version}:${m.contentHash}:${m.updatedAt}`;
}

/**
 * Signs a scenario manifest with this browser's secp256k1 author key.
 */
export async function buildSignedScenarioManifest(params: {
  preset: WorldPreset;
  authorHandle: string;
  anonymous?: boolean;
  existingVersion?: number;
}): Promise<{ manifest: CommunityScenarioManifest; canonicalJson: string }> {
  const canonicalJson = serializeCanonicalPreset(params.preset);
  const contentHash = await sha256Hex(canonicalJson);
  const scenarioId =
    params.preset.scenarioId ||
    `sc-${contentHash.slice(0, 16)}`;
  const version = Math.max(1, params.existingVersion ?? params.preset.version ?? 1);
  const updatedAt = Date.now();
  const signString = buildManifestSignString({ scenarioId, version, contentHash, updatedAt });
  const { signatureHex: signature, pubKeyHex } = await signScenarioPayload(signString);

  const schema = ensureWorldSchema(params.preset.world.schema);
  const grade = evaluateScenarioDepth(schema, {
    title: params.preset.world.title,
    location: params.preset.world.location,
    setting: params.preset.world.setting,
    openingScene: params.preset.world.openingScene,
  });
  const tags = Array.from(
    new Set([
      ...(schema.geography?.allowedPlaceTypes ?? []).slice(0, 3),
      schema.geography?.mapMode || 'expedition',
    ])
  ).slice(0, 5);

  const manifest: CommunityScenarioManifest = {
    scenarioId,
    version,
    contentHash,
    authorPubkey: pubKeyHex,
    signature,
    title: params.preset.world.title.trim().slice(0, 64),
    summary: (params.preset.tagline || params.preset.world.setting).trim().slice(0, 140),
    authorHandle: params.anonymous ? 'Anonymous' : params.authorHandle.trim().slice(0, 28) || 'Creator',
    genre: params.preset.world.ruleset?.genre,
    contentTone: schema.contentTone,
    mapMode: schema.geography?.mapMode,
    tags,
    gradeLetter: grade.grade,
    gradeScore: grade.total,
    sizeKb: Math.max(1, Math.round(new TextEncoder().encode(canonicalJson).length / 1024)),
    updatedAt,
    ...(params.preset.forkedFrom ? { forkedFrom: params.preset.forkedFrom } : {}),
  };

  return { manifest, canonicalJson };
}

/**
 * Cryptographically verifies a manifest's secp256k1 signature.
 */
export async function verifyScenarioManifestSignature(
  manifest: CommunityScenarioManifest
): Promise<boolean> {
  if (!manifest.scenarioId || !manifest.contentHash) return false;
  return verifyScenarioSignature(
    buildManifestSignString(manifest),
    manifest.signature,
    manifest.authorPubkey
  );
}

/**
 * Zero-trust sanitizer & content-hash verifier for downloaded community scenario payloads.
 * Rejects tampered payloads immediately (BitTorrent infohash integrity!).
 */
export async function verifyAndSanitizeDownloadedPreset(
  manifest: CommunityScenarioManifest,
  rawJson: string
): Promise<WorldPreset | null> {
  const bytes = new TextEncoder().encode(rawJson).length;
  if (bytes > MAX_PAYLOAD_BYTES) return null;

  const actualHash = await sha256Hex(rawJson);
  if (actualHash !== manifest.contentHash) {
    return null;
  }

  try {
    const parsed = JSON.parse(rawJson) as {
      label?: string;
      tagline?: string;
      world?: WorldPreset['world'];
      openingChoices?: WorldPreset['openingChoices'];
    };
    if (!parsed?.world?.title) return null;
    const cleanSchema = ensureWorldSchema(parsed.world.schema);
    return {
      id: `community-${manifest.scenarioId}`,
      label: String(parsed.label || parsed.world.title).trim().slice(0, 64),
      tagline: String(parsed.tagline || manifest.summary).trim().slice(0, 140),
      isCustom: true,
      createdAt: manifest.updatedAt,
      sharing: 'public',
      scenarioId: manifest.scenarioId,
      version: manifest.version,
      contentHash: manifest.contentHash,
      authorPubkey: manifest.authorPubkey,
      signature: manifest.signature,
      authorHandle: manifest.authorHandle,
      ...(manifest.forkedFrom ? { forkedFrom: manifest.forkedFrom } : {}),
      world: {
        title: String(parsed.world.title).trim().slice(0, 64),
        location: String(parsed.world.location || 'Arrival Point').trim().slice(0, 80),
        sceneThreat: String(parsed.world.sceneThreat || 'Unknown threats').trim().slice(0, 140),
        setting: String(parsed.world.setting || '').trim().slice(0, 800),
        openingScene: String(parsed.world.openingScene || '').trim().slice(0, 1200),
        gmInstructions: String(parsed.world.gmInstructions || DEFAULT_GM_INSTRUCTIONS).slice(0, 2400),
        memoryNotes: String(parsed.world.memoryNotes || '').slice(0, 1200),
        ...(parsed.world.ruleset ? { ruleset: parsed.world.ruleset } : {}),
        schema: cleanSchema,
      },
      openingChoices: {
        concrete: [
          String(parsed.openingChoices?.concrete?.[0] || 'Explore the surroundings').slice(0, 120),
          String(parsed.openingChoices?.concrete?.[1] || 'Assess immediate threats').slice(0, 120),
        ],
        openEndedHint: String(parsed.openingChoices?.openEndedHint || 'Take a custom action').slice(0, 120),
      },
    };
  } catch {
    return null;
  }
}

/**
 * Prepares a clean Remix/Fork when a player edits someone else's community scenario:
 * mints a fresh scenarioId & stamps `forkedFrom` so the original stays 100% untouched.
 */
export function preparePresetAsRemix(
  edited: WorldPreset,
  original: { scenarioId: string; title: string; authorHandle: string },
  sharing: ScenarioSharingMode = 'public'
): WorldPreset {
  const forkedFrom: ScenarioForkMeta = {
    scenarioId: original.scenarioId,
    title: original.title,
    authorHandle: original.authorHandle,
  };
  return {
    ...edited,
    id: `custom-${Date.now().toString(36)}`,
    scenarioId: undefined,
    version: 1,
    contentHash: undefined,
    authorPubkey: undefined,
    signature: undefined,
    sharing,
    forkedFrom,
    createdAt: Date.now(),
  };
}

// ---------------------------------------------------------------------------
// Live P2P Swarm Directory + On-Demand Lazy Fetch (reusing trystero/nostr)
// ---------------------------------------------------------------------------

interface SwarmEntry {
  manifest: CommunityScenarioManifest;
  peerIds: Set<string>;
}

type CatalogListener = (items: CommunityScenarioManifest[]) => void;

let hubRoom: Room | null = null;
let sendManifestBatch: ((payload: string, peerId?: string) => void) | null = null;
let sendFetchReq: ((payload: string, peerId?: string) => void) | null = null;
let sendFetchRes: ((payload: string, peerId?: string) => void) | null = null;
let sendTombstone: ((payload: string, peerId?: string) => void) | null = null;

const swarmCatalog = new Map<string, SwarmEntry>();
const localSeedPayloads = new Map<string, { manifest: CommunityScenarioManifest; json: string }>();
const pendingFetches = new Map<
  string,
  { resolve: (preset: WorldPreset | null) => void; timer: ReturnType<typeof setTimeout> }
>();
const listeners = new Set<CatalogListener>();

function emitCatalog(): void {
  const privacy = loadCommunityHubPrivacy();
  const tombstones = loadTombstonedScenarioIds();
  const list: CommunityScenarioManifest[] = [];
  for (const [id, entry] of swarmCatalog.entries()) {
    if (tombstones.has(id)) continue;
    if (privacy.hideMature && entry.manifest.contentTone === 'mature_18') continue;
    list.push({
      ...entry.manifest,
      seederCount: Math.max(1, entry.peerIds.size),
    });
  }
  list.sort((a, b) => (b.seederCount ?? 1) - (a.seederCount ?? 1) || b.updatedAt - a.updatedAt);
  for (const fn of listeners) {
    try {
      fn(list);
    } catch {
      // ignore listener errors
    }
  }
}

async function rebuildLocalSeedPool(authorHandle: string): Promise<void> {
  localSeedPayloads.clear();
  const privacy = loadCommunityHubPrivacy();
  if (!privacy.enabled) return;

  // 1. User's own non-private custom molds
  const ownPresets = loadCustomPresets().filter((p) => (p.sharing ?? privacy.defaultSharing) !== 'private');
  for (const p of ownPresets.slice(0, MAX_MANIFESTS_PER_PEER)) {
    const { manifest, canonicalJson } = await buildSignedScenarioManifest({
      preset: p,
      authorHandle,
      anonymous: privacy.anonymousPublish,
    });
    localSeedPayloads.set(manifest.scenarioId, { manifest, json: canonicalJson });
    const existing = swarmCatalog.get(manifest.scenarioId);
    if (!existing || manifest.version >= existing.manifest.version) {
      const peers = existing?.peerIds ?? new Set<string>();
      peers.add('self');
      swarmCatalog.set(manifest.scenarioId, {
        manifest: { ...manifest, source: 'p2p' },
        peerIds: peers,
      });
    }
  }

  // 2. Co-seed imported public community scenarios (if opted in!)
  if (privacy.autoSeedImported) {
    const cached = loadCommunityScenarioCache();
    for (const c of cached) {
      if (localSeedPayloads.size >= MAX_MANIFESTS_PER_PEER) break;
      if (localSeedPayloads.has(c.manifest.scenarioId)) continue;
      const json = serializeCanonicalPreset(c.preset);
      localSeedPayloads.set(c.manifest.scenarioId, { manifest: c.manifest, json });
      const existing = swarmCatalog.get(c.manifest.scenarioId);
      const peers = existing?.peerIds ?? new Set<string>();
      peers.add('self');
      swarmCatalog.set(c.manifest.scenarioId, {
        manifest: { ...c.manifest, source: c.manifest.source ?? 'p2p' },
        peerIds: peers,
      });
    }
  }
}

export function startScenarioHub(authorHandle: string, onUpdate: CatalogListener): () => void {
  listeners.add(onUpdate);
  const privacy = loadCommunityHubPrivacy();
  if (!privacy.enabled) {
    onUpdate([]);
    return () => {
      listeners.delete(onUpdate);
    };
  }

  void rebuildLocalSeedPool(authorHandle).then(() => {
    emitCatalog();
    if (sendManifestBatch && localSeedPayloads.size > 0) {
      const batch = Array.from(localSeedPayloads.values()).map((v) => v.manifest);
      try {
        sendManifestBatch(JSON.stringify(batch));
      } catch {
        // ignore transient send error
      }
    }
  });

  if (!hubRoom) {
    try {
      hubRoom = joinRoom({ appId: HUB_APP_ID, relayUrls: NOSTR_RELAYS }, HUB_ROOM_ID);
      const [sendBatch, onBatch] = hubRoom.makeAction<string>('sc_batch');
      const [sendReq, onReq] = hubRoom.makeAction<string>('sc_req');
      const [sendRes, onRes] = hubRoom.makeAction<string>('sc_res');
      const [sendTomb, onTomb] = hubRoom.makeAction<string>('sc_tomb');
      sendManifestBatch = sendBatch;
      sendFetchReq = sendReq;
      sendFetchRes = sendRes;
      sendTombstone = sendTomb;

      hubRoom.onPeerJoin((peerId) => {
        if (sendManifestBatch && localSeedPayloads.size > 0) {
          const batch = Array.from(localSeedPayloads.values()).map((v) => v.manifest);
          try {
            sendManifestBatch(JSON.stringify(batch), peerId);
          } catch {
            // ignore
          }
        }
      });

      hubRoom.onPeerLeave((peerId) => {
        let changed = false;
        for (const [id, entry] of swarmCatalog.entries()) {
          if (entry.peerIds.delete(peerId)) {
            changed = true;
            if (entry.peerIds.size === 0 && entry.manifest.source === 'p2p') {
              swarmCatalog.delete(id);
            }
          }
        }
        if (changed) emitCatalog();
      });

      onBatch((raw, peerId) => {
        void (async () => {
          try {
            const arr = JSON.parse(raw);
            if (!Array.isArray(arr)) return;
            const tombstones = loadTombstonedScenarioIds();
            let changed = false;
            for (const item of arr.slice(0, MAX_MANIFESTS_PER_PEER)) {
              const m = item as CommunityScenarioManifest;
              if (!m?.scenarioId || tombstones.has(m.scenarioId)) continue;
              const valid = await verifyScenarioManifestSignature(m);
              if (!valid) continue;
              const existing = swarmCatalog.get(m.scenarioId);
              if (existing) {
                // Reject spoofed updates from a different authorPubkey!
                if (existing.manifest.authorPubkey !== m.authorPubkey) continue;
                existing.peerIds.add(peerId);
                if (m.version > existing.manifest.version) {
                  existing.manifest = { ...m, source: existing.manifest.source === 'nostr' ? 'both' : 'p2p' };
                }
                changed = true;
              } else {
                swarmCatalog.set(m.scenarioId, {
                  manifest: { ...m, source: 'p2p' },
                  peerIds: new Set([peerId]),
                });
                changed = true;
              }
            }
            if (changed) emitCatalog();
          } catch {
            // ignore malformed peer packet
          }
        })();
      });

      onReq((raw, peerId) => {
        try {
          const { scenarioId } = JSON.parse(raw) as { scenarioId?: string };
          if (!scenarioId) return;
          const seed = localSeedPayloads.get(scenarioId);
          if (seed && sendFetchRes) {
            sendFetchRes(JSON.stringify({ scenarioId, json: seed.json }), peerId);
          }
        } catch {
          // ignore
        }
      });

      onRes((raw) => {
        void (async () => {
          try {
            const { scenarioId, json } = JSON.parse(raw) as { scenarioId?: string; json?: string };
            if (!scenarioId || typeof json !== 'string') return;
            const pending = pendingFetches.get(scenarioId);
            const entry = swarmCatalog.get(scenarioId);
            if (!pending || !entry) return;
            const verified = await verifyAndSanitizeDownloadedPreset(entry.manifest, json);
            if (!verified) {
              // Tampered payload! Ignore this peer's response and keep waiting for an honest peer
              return;
            }
            clearTimeout(pending.timer);
            pendingFetches.delete(scenarioId);
            upsertCachedCommunityScenario(entry.manifest, verified);
            pending.resolve(verified);
          } catch {
            // ignore
          }
        })();
      });

      onTomb((raw) => {
        void (async () => {
          try {
            const { scenarioId, authorPubkey, signature } = JSON.parse(raw) as {
              scenarioId?: string;
              authorPubkey?: string;
              signature?: string;
            };
            if (!scenarioId || !authorPubkey || !signature) return;
            const entry = swarmCatalog.get(scenarioId);
            if (entry && entry.manifest.authorPubkey !== authorPubkey) return;
            const ok = await verifyScenarioSignature(
              `clankersrealm:tombstone:${scenarioId}`,
              signature,
              authorPubkey
            );
            if (!ok) return;
            recordTombstonedScenarioId(scenarioId);
            swarmCatalog.delete(scenarioId);
            localSeedPayloads.delete(scenarioId);
            emitCatalog();
          } catch {
            // ignore
          }
        })();
      });
    } catch {
      // Non-fatal offline fallback
    }
  }

  emitCatalog();
  return () => {
    listeners.delete(onUpdate);
    if (listeners.size === 0 && hubRoom) {
      try {
        hubRoom.leave();
      } catch {
        // ignore
      }
      hubRoom = null;
      sendManifestBatch = null;
      sendFetchReq = null;
      sendFetchRes = null;
      sendTombstone = null;
    }
  };
}

/**
 * Lazy on-demand scenario fetch: checks local seed pool & LRU cache first (0ms),
 * otherwise requests from online P2P swarm peers with SHA-256 tamper verification.
 */
export async function fetchCommunityScenarioPreset(
  scenarioId: string
): Promise<WorldPreset | null> {
  const localSeed = localSeedPayloads.get(scenarioId);
  if (localSeed) {
    return verifyAndSanitizeDownloadedPreset(localSeed.manifest, localSeed.json);
  }
  const cached = loadCommunityScenarioCache().find((c) => c.manifest.scenarioId === scenarioId);
  if (cached) return cached.preset;

  const entry = swarmCatalog.get(scenarioId);
  if (!entry || !sendFetchReq) return null;

  const remotePeers = Array.from(entry.peerIds).filter((p) => p !== 'self');
  if (remotePeers.length === 0) return null;

  return new Promise<WorldPreset | null>((resolve) => {
    const timer = setTimeout(() => {
      pendingFetches.delete(scenarioId);
      resolve(null);
    }, 6500);
    pendingFetches.set(scenarioId, { resolve, timer });
    for (const peerId of remotePeers.slice(0, 3)) {
      try {
        sendFetchReq?.(JSON.stringify({ scenarioId }), peerId);
      } catch {
        // ignore
      }
    }
  });
}

/**
 * Broadcasts a cryptographically signed tombstone when an author deletes or sets a mold to Private,
 * instructing online co-seeders to immediately purge it from their LRU caches.
 */
export async function tombstonePublishedScenario(scenarioId: string): Promise<void> {
  recordTombstonedScenarioId(scenarioId);
  swarmCatalog.delete(scenarioId);
  localSeedPayloads.delete(scenarioId);
  emitCatalog();

  if (!sendTombstone) return;
  try {
    const { signatureHex: sig, pubKeyHex } = await signScenarioPayload(
      `clankersrealm:tombstone:${scenarioId}`
    );
    sendTombstone(JSON.stringify({ scenarioId, authorPubkey: pubKeyHex, signature: sig }));
  } catch {
    // ignore
  }
}
