// Usage stats are on unless turned off in Settings; the background
// reads the same key (docs/specs/2026-12-19-usage-stats.md). Turning them off
// makes the background delete the day it kept.
const KEY = "usageStatsEnabled";

interface Storage {
  get(key: string): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}

export async function getUsageStatsEnabled(storage: Storage): Promise<boolean> {
  const stored = await storage.get(KEY);
  return stored[KEY] !== false;
}

export async function setUsageStatsEnabled(storage: Storage, enabled: boolean): Promise<void> {
  if (enabled) await storage.remove(KEY);
  else await storage.set({ [KEY]: false });
}
