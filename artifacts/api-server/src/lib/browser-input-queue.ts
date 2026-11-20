/** Collapse consecutive motion/resize updates, never keystrokes or gesture boundaries. */
export class BrowserInputQueue {
  private pending: { key?: string; run: () => Promise<void> }[] = [];
  private running = false;
  constructor(private readonly onError: () => void) {}
  add(run: () => Promise<void>, key?: string): boolean {
    const tail = this.pending.at(-1);
    if (key && tail?.key === key) { tail.run = run; return true; }
    if (this.pending.length >= 128) return false;
    this.pending.push({ key, run });
    void this.drain();
    return true;
  }
  private async drain() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.pending.length) {
        const item = this.pending.shift()!;
        try { await item.run(); } catch { this.onError(); }
      }
    } finally { this.running = false; }
  }
}

export function browserMotionKey(data: Record<string, any>): string | undefined {
  if (data.type === "resize") return "resize";
  if (data.type === "pointer" && data.action === "move") return "pointer-move";
  if (data.type === "touch" && data.action === "move" && Array.isArray(data.points))
    return `touch-move:${data.points.map((point: any) => point.id).join(",")}`;
  return undefined;
}
