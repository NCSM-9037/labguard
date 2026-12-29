import type { ComputerRecord } from './kioskTypes';

interface CacheEntry<T> {
  value: T;
  expiresAtMs: number;
}

const DEFAULT_TTL_MS = 60_000;
const computerAuthCache = new Map<string, CacheEntry<ComputerRecord>>();
const blocklistHashCache = new Map<string, CacheEntry<string>>();
const schedulesHashCache = new Map<string, CacheEntry<string>>();

export function getCachedComputerByTokenHash(tokenHash: string): ComputerRecord | null {
  const entry = computerAuthCache.get(tokenHash);
  if (!entry) return null;
  if (Date.now() > entry.expiresAtMs) {
    computerAuthCache.delete(tokenHash);
    return null;
  }
  return entry.value;
}

export function setCachedComputerByTokenHash(
  tokenHash: string,
  computer: ComputerRecord,
  ttlMs = DEFAULT_TTL_MS
): void {
  computerAuthCache.set(tokenHash, { value: computer, expiresAtMs: Date.now() + ttlMs });
}

export function getCachedBlocklistHash(computerId: string): string | null {
  const entry = blocklistHashCache.get(computerId);
  if (!entry) return null;
  if (Date.now() > entry.expiresAtMs) {
    blocklistHashCache.delete(computerId);
    return null;
  }
  return entry.value;
}

export function setCachedBlocklistHash(
  computerId: string,
  hash: string,
  ttlMs = DEFAULT_TTL_MS
): void {
  blocklistHashCache.set(computerId, { value: hash, expiresAtMs: Date.now() + ttlMs });
}

export function clearBlocklistHashCache(): void {
  blocklistHashCache.clear();
}

export function getCachedSchedulesHash(computerId: string): string | null {
  const entry = schedulesHashCache.get(computerId);
  if (!entry) return null;
  if (Date.now() > entry.expiresAtMs) {
    schedulesHashCache.delete(computerId);
    return null;
  }
  return entry.value;
}

export function setCachedSchedulesHash(
  computerId: string,
  hash: string,
  ttlMs = DEFAULT_TTL_MS
): void {
  schedulesHashCache.set(computerId, { value: hash, expiresAtMs: Date.now() + ttlMs });
}

export function clearSchedulesHashCache(): void {
  schedulesHashCache.clear();
}
