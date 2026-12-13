import type { LocalHardwareInfo } from '../../types/rpg';

let cachedHardware: LocalHardwareInfo | null = null;

export function detectLocalHardware(): LocalHardwareInfo {
  if (cachedHardware) return cachedHardware;
  if (typeof navigator === 'undefined') {
    return { hasWebGpu: false, cpuCores: 4 };
  }

  const nav = navigator as Navigator & { gpu?: unknown; deviceMemory?: number };
  cachedHardware = {
    hasWebGpu: Boolean(nav.gpu),
    cpuCores: typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0
      ? nav.hardwareConcurrency
      : 4,
    deviceMemoryGb:
      typeof nav.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)
        ? nav.deviceMemory
        : undefined,
  };
  return cachedHardware;
}
