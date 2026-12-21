/** Fixed one-minute window counter per key. limit <= 0 turns it off. */
export class RateLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();
  constructor(
    private readonly limitPerMinute: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Returns true when the call is allowed. */
  allow(key: string): boolean {
    if (this.limitPerMinute <= 0) return true;
    const t = this.now();
    const w = this.windows.get(key);
    if (!w || t - w.start >= 60_000) {
      this.windows.set(key, { start: t, count: 1 });
      this.prune(t);
      return true;
    }
    w.count += 1;
    return w.count <= this.limitPerMinute;
  }

  private prune(t: number): void {
    if (this.windows.size < 5000) return;
    for (const [k, w] of this.windows) if (t - w.start >= 60_000) this.windows.delete(k);
  }
}
