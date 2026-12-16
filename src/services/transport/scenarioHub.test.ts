import { beforeEach, describe, expect, it } from 'vitest';
import { WORLD_PRESETS, type WorldPreset } from '../../data/presets';
import {
  COMMUNITY_CACHE_MAX_ITEMS,
  clearCommunityScenarioCache,
  loadCommunityScenarioCache,
  recordTombstonedScenarioId,
  upsertCachedCommunityScenario,
} from '../storage/scenarioHubCache';
import {
  buildSignedScenarioManifest,
  preparePresetAsRemix,
  verifyAndSanitizeDownloadedPreset,
  verifyScenarioManifestSignature,
} from './scenarioHub';

function makeSamplePreset(overrides: Partial<WorldPreset> = {}): WorldPreset {
  const base = WORLD_PRESETS[0];
  return {
    ...base,
    id: 'custom-frost-outpost',
    scenarioId: 'scn-frost-outpost',
    label: 'Frost Outpost',
    tagline: 'A frozen relay station under siege by drifting frost-wraiths.',
    isCustom: true,
    sharing: 'public',
    version: 1,
    world: {
      ...base.world,
      title: 'Frost Outpost',
      location: 'Relay Deck',
      sceneThreat: 'Blizzard closing in',
      setting: 'Sub-zero polar observatory.',
      openingScene: 'Wind howls across the cracked observation dome.',
    },
    ...overrides,
  };
}

describe('Serverless Community Scenario Hub (crypto, tamper checks & LRU GC)', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, String(v));
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => {
          store.clear();
        },
      },
    });
  });

  it('signs a manifest with secp256k1 and rejects tampered metadata', async () => {
    const preset = makeSamplePreset();
    const { manifest } = await buildSignedScenarioManifest({
      preset,
      authorHandle: 'NovaCreator',
      anonymous: false,
    });

    expect(manifest.authorHandle).toBe('NovaCreator');
    expect(manifest.authorPubkey.length).toBeGreaterThanOrEqual(64);
    expect(manifest.signature.length).toBeGreaterThanOrEqual(128);
    expect(await verifyScenarioManifestSignature(manifest)).toBe(true);

    // Tampering with version or contentHash must invalidate the signature
    expect(
      await verifyScenarioManifestSignature({
        ...manifest,
        version: manifest.version + 1,
      })
    ).toBe(false);

    expect(
      await verifyScenarioManifestSignature({
        ...manifest,
        contentHash: '0'.repeat(64),
      })
    ).toBe(false);
  });

  it('verifies downloaded canonical JSON against contentHash and rejects 1-char tampering', async () => {
    const preset = makeSamplePreset();
    const { manifest, canonicalJson } = await buildSignedScenarioManifest({
      preset,
      authorHandle: 'NovaCreator',
      anonymous: false,
    });

    const verified = await verifyAndSanitizeDownloadedPreset(manifest, canonicalJson);
    expect(verified).not.toBeNull();
    expect(verified?.world.title).toBe('Frost Outpost');
    expect(verified?.contentHash).toBe(manifest.contentHash);
    expect(verified?.authorPubkey).toBe(manifest.authorPubkey);

    // 1-character tamper in the payload must fail SHA-256 verification
    const tampered = canonicalJson.replace('Frost Outpost', 'Frost OutposX');
    expect(await verifyAndSanitizeDownloadedPreset(manifest, tampered)).toBeNull();

    // Oversized payload (> 64KB) must be rejected
    const oversized = canonicalJson + ' '.repeat(70_000);
    expect(await verifyAndSanitizeDownloadedPreset(manifest, oversized)).toBeNull();
  });

  it('creates a clean remix with fresh scenarioId, version 1, and forkedFrom lineage', async () => {
    const preset = makeSamplePreset();
    const { manifest } = await buildSignedScenarioManifest({
      preset,
      authorHandle: 'OriginalAuthor',
      anonymous: false,
    });

    const signedOriginal: WorldPreset = {
      ...preset,
      scenarioId: manifest.scenarioId,
      contentHash: manifest.contentHash,
      authorPubkey: manifest.authorPubkey,
      authorHandle: manifest.authorHandle,
      signature: manifest.signature,
      version: 3,
    };

    const remix = preparePresetAsRemix(signedOriginal, {
      scenarioId: signedOriginal.scenarioId!,
      title: signedOriginal.world.title,
      authorHandle: signedOriginal.authorHandle!,
    });
    expect(remix.scenarioId).toBeUndefined();
    expect(remix.version).toBe(1);
    expect(remix.signature).toBeUndefined();
    expect(remix.authorPubkey).toBeUndefined();
    expect(remix.forkedFrom?.scenarioId).toBe(signedOriginal.scenarioId);
    expect(remix.forkedFrom?.title).toBe(signedOriginal.world.title);
    expect(remix.forkedFrom?.authorHandle).toBe('OriginalAuthor');
  });

  it('enforces bounded LRU cache eviction and immediate tombstone purging', async () => {
    const preset = makeSamplePreset();
    const { manifest } = await buildSignedScenarioManifest({
      preset,
      authorHandle: 'Seeder',
      anonymous: false,
    });

    upsertCachedCommunityScenario(manifest, preset);
    expect(loadCommunityScenarioCache().some((c) => c.manifest.scenarioId === manifest.scenarioId)).toBe(
      true
    );

    // Recording a tombstone immediately removes it from cache and blocks re-insert
    recordTombstonedScenarioId(manifest.scenarioId);
    expect(loadCommunityScenarioCache().some((c) => c.manifest.scenarioId === manifest.scenarioId)).toBe(
      false
    );

    // Fill cache beyond COMMUNITY_CACHE_MAX_ITEMS and verify LRU cap
    clearCommunityScenarioCache();
    for (let i = 0; i < COMMUNITY_CACHE_MAX_ITEMS + 5; i += 1) {
      const p = makeSamplePreset({
        id: `custom-lru-${i}`,
        scenarioId: `scn-lru-${i}`,
        label: `LRU World ${i}`,
      });
      upsertCachedCommunityScenario(
        {
          ...manifest,
          scenarioId: `scn-lru-${i}`,
          title: `LRU World ${i}`,
        },
        p
      );
    }

    const cached = loadCommunityScenarioCache();
    expect(cached.length).toBeLessThanOrEqual(COMMUNITY_CACHE_MAX_ITEMS);
  });
});
