import { readFileSync } from "node:fs";
import { totalmem } from "node:os";

export function remoteBrowserCapacity(memoryBytes: number): number {
  // Reserve API/engine memory and budget conservatively for each isolated visitor.
  return Math.max(1, Math.floor((memoryBytes / 1024 ** 2 - 1536) / 1024));
}

export function cgroupMemoryHeadroom(limit: string, usage: string): number | null {
  const maximum = Number(limit.trim()), current = Number(usage.trim());
  if (!Number.isSafeInteger(maximum) || maximum <= 0 || !Number.isSafeInteger(current) || current < 0) return null;
  return Math.max(0, maximum - current);
}

export function availableBrowserMemory(): number {
  // Node's availableMemory can disagree with the actual container budget on hosted Linux.
  for (const [limit, usage] of [
    ["/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory.current"],
    ["/sys/fs/cgroup/memory/memory.limit_in_bytes", "/sys/fs/cgroup/memory/memory.usage_in_bytes"],
  ]) {
    try {
      const headroom = cgroupMemoryHeadroom(readFileSync(limit, "utf8"), readFileSync(usage, "utf8"));
      if (headroom !== null) return headroom;
    } catch { /* Fall through for hosts without this cgroup layout. */ }
  }
  return process.availableMemory();
}

export const REMOTE_BROWSER_MAX_CONCURRENT_SESSIONS =
  remoteBrowserCapacity(Math.min(process.constrainedMemory() || totalmem(), totalmem()));
