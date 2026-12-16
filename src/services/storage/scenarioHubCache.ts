import type { WorldPreset } from '../../data/presets';
import type {
  CommunityHubPrivacySettings,
  CommunityScenarioManifest,
} from '../../types/rpg';

const PRIVACY_KEY = 'clankersrealm:community-hub-privacy:v1';
const SIGNING_KEY_STORAGE = 'clankersrealm:scenario-signing-key:v1';
const CACHE_KEY = 'clankersrealm:community-scenario-cache:v1';
const TOMBSTONE_KEY = 'clankersrealm:community-scenario-tombstones:v1';

export const COMMUNITY_CACHE_MAX_ITEMS = 30;
export const COMMUNITY_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export const DEFAULT_COMMUNITY_HUB_PRIVACY: CommunityHubPrivacySettings = {
  enabled: true,
  autoSeedImported: true,
  defaultSharing: 'public',
  anonymousPublish: false,
  hideMature: true,
};

export interface CachedCommunityScenario {
  manifest: CommunityScenarioManifest;
  preset: WorldPreset;
  cachedAt: number;
  lastAccessedAt: number;
}

export function loadCommunityHubPrivacy(): CommunityHubPrivacySettings {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_COMMUNITY_HUB_PRIVACY };
  try {
    const raw = localStorage.getItem(PRIVACY_KEY);
    if (!raw) return { ...DEFAULT_COMMUNITY_HUB_PRIVACY };
    const parsed = JSON.parse(raw) as Partial<CommunityHubPrivacySettings>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      autoSeedImported:
        typeof parsed.autoSeedImported === 'boolean' ? parsed.autoSeedImported : true,
      defaultSharing:
        parsed.defaultSharing === 'private' ||
        parsed.defaultSharing === 'p2p_only' ||
        parsed.defaultSharing === 'public'
          ? parsed.defaultSharing
          : 'public',
      anonymousPublish: Boolean(parsed.anonymousPublish),
      hideMature: typeof parsed.hideMature === 'boolean' ? parsed.hideMature : true,
    };
  } catch {
    return { ...DEFAULT_COMMUNITY_HUB_PRIVACY };
  }
}

export function saveCommunityHubPrivacy(settings: CommunityHubPrivacySettings): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(PRIVACY_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export interface ScenarioSigningIdentity {
  privateKey: CryptoKey;
  pubKeyHex: string;
}

let cachedSigningIdentity: ScenarioSigningIdentity | null = null;

/**
 * Returns this browser's persistent ECDSA P-256 author signing identity (Web Crypto API, zero external deps).
 * Used to cryptographically sign scenario manifests, verified v1 -> v2 updates, and tombstones.
 */
export async function getOrCreateScenarioSigningKey(): Promise<ScenarioSigningIdentity> {
  if (cachedSigningIdentity) return cachedSigningIdentity;

  const subtle = crypto.subtle;
  if (typeof localStorage !== 'undefined') {
    try {
      const saved = localStorage.getItem(SIGNING_KEY_STORAGE);
      if (saved) {
        const parsed = JSON.parse(saved) as { privJwk?: JsonWebKey; pubKeyHex?: string };
        if (parsed.privJwk && parsed.pubKeyHex && /^[0-9a-fA-F]{130}$/.test(parsed.pubKeyHex)) {
          const privateKey = await subtle.importKey(
            'jwk',
            parsed.privJwk,
            { name: 'ECDSA', namedCurve: 'P-256' },
            false,
            ['sign']
          );
          cachedSigningIdentity = { privateKey, pubKeyHex: parsed.pubKeyHex };
          return cachedSigningIdentity;
        }
      }
    } catch {
      // regenerate below
    }
  }

  const keyPair = await subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const rawPub = new Uint8Array(await subtle.exportKey('raw', keyPair.publicKey));
  const pubKeyHex = bytesToHex(rawPub);
  const privJwk = await subtle.exportKey('jwk', keyPair.privateKey);

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(SIGNING_KEY_STORAGE, JSON.stringify({ privJwk, pubKeyHex }));
    } catch {
      // ignore
    }
  }

  cachedSigningIdentity = { privateKey: keyPair.privateKey, pubKeyHex };
  return cachedSigningIdentity;
}

export async function signScenarioPayload(
  message: string
): Promise<{ signatureHex: string; pubKeyHex: string }> {
  const { privateKey, pubKeyHex } = await getOrCreateScenarioSigningKey();
  const data = new TextEncoder().encode(message);
  const sigBuf = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    data
  );
  return { signatureHex: bytesToHex(new Uint8Array(sigBuf)), pubKeyHex };
}

export async function verifyScenarioSignature(
  message: string,
  signatureHex: string,
  pubKeyHex: string
): Promise<boolean> {
  try {
    if (!/^[0-9a-fA-F]{130}$/.test(pubKeyHex) || !/^[0-9a-fA-F]{128}$/.test(signatureHex)) {
      return false;
    }
    const pubBytes = hexToBytes(pubKeyHex);
    const sigBytes = hexToBytes(signatureHex);
    const publicKey = await crypto.subtle.importKey(
      'raw',
      pubBytes.buffer as ArrayBuffer,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const data = new TextEncoder().encode(message);
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      sigBytes.buffer as ArrayBuffer,
      data
    );
  } catch {
    return false;
  }
}

export function loadTombstonedScenarioIds(): Set<string> {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(TOMBSTONE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function recordTombstonedScenarioId(scenarioId: string): void {
  if (typeof localStorage === 'undefined') return;
  const set = loadTombstonedScenarioIds();
  set.add(scenarioId);
  const bounded = Array.from(set).slice(-120);
  try {
    localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(bounded));
  } catch {
    // ignore
  }
  removeCachedCommunityScenario(scenarioId);
}

/**
 * Loads the bounded LRU Community Scenario cache and immediately garbage-collects
 * expired (>7d), tombstoned, and overflow (>30) entries so zero dangling files remain.
 */
export function loadCommunityScenarioCache(now = Date.now()): CachedCommunityScenario[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const tombstones = loadTombstonedScenarioIds();
    const cleaned = (parsed as CachedCommunityScenario[])
      .filter(
        (entry) =>
          entry &&
          entry.manifest?.scenarioId &&
          entry.preset &&
          !tombstones.has(entry.manifest.scenarioId) &&
          now - (entry.lastAccessedAt || entry.cachedAt || 0) <= COMMUNITY_CACHE_TTL_MS
      )
      .sort((a, b) => (b.lastAccessedAt || b.cachedAt) - (a.lastAccessedAt || a.cachedAt))
      .slice(0, COMMUNITY_CACHE_MAX_ITEMS);
    if (cleaned.length !== parsed.length) {
      saveCommunityScenarioCache(cleaned);
    }
    return cleaned;
  } catch {
    return [];
  }
}

export function saveCommunityScenarioCache(items: CachedCommunityScenario[]): void {
  if (typeof localStorage === 'undefined') return;
  const bounded = [...items]
    .sort((a, b) => (b.lastAccessedAt || b.cachedAt) - (a.lastAccessedAt || a.cachedAt))
    .slice(0, COMMUNITY_CACHE_MAX_ITEMS);
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(bounded));
  } catch {
    // If quota is tight, evict half and retry
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(bounded.slice(0, 12)));
    } catch {
      // ignore
    }
  }
}

export function upsertCachedCommunityScenario(
  manifest: CommunityScenarioManifest,
  preset: WorldPreset,
  now = Date.now()
): CachedCommunityScenario[] {
  const existing = loadCommunityScenarioCache(now).filter(
    (c) => c.manifest.scenarioId !== manifest.scenarioId
  );
  const next: CachedCommunityScenario[] = [
    { manifest, preset, cachedAt: now, lastAccessedAt: now },
    ...existing,
  ].slice(0, COMMUNITY_CACHE_MAX_ITEMS);
  saveCommunityScenarioCache(next);
  return next;
}

export function removeCachedCommunityScenario(scenarioId: string): void {
  const existing = loadCommunityScenarioCache();
  const next = existing.filter((c) => c.manifest.scenarioId !== scenarioId);
  if (next.length !== existing.length) {
    saveCommunityScenarioCache(next);
  }
}

export function clearCommunityScenarioCache(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    // ignore
  }
}
