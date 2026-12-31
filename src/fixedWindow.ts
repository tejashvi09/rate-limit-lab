import { assertConfig, type Decision, type Limiter, type LimiterConfig, type Snapshot } from "./types.js";

/**
 * Fixed-window counter.
 *
 * Time is chopped into fixed `windowMs` slots aligned to the epoch. Each slot
 * admits up to `limit` requests, then the counter resets at the boundary. It is
 * the simplest limiter and the cheapest to run — one counter, one timestamp —
 * but it has a famous flaw: a client can send `limit` requests at the very end
 * of one window and `limit` more at the start of the next, landing 2×limit in a
 * span shorter than a single window. The lab shows exactly that spike.
 */
export class FixedWindowLimiter implements Limiter {
  readonly algo = "fixed" as const;
  readonly config: LimiterConfig;
  private windowStart = -Infinity;
  private count = 0;

  constructor(config: LimiterConfig) {
    assertConfig(config);
    this.config = config;
  }

  private roll(now: number): void {
    const { windowMs } = this.config;
    const start = Math.floor(now / windowMs) * windowMs;
    if (start !== this.windowStart) {
      this.windowStart = start;
      this.count = 0;
    }
  }

  tryAdmit(now: number): Decision {
    this.roll(now);
    const { limit, windowMs } = this.config;
    if (this.count < limit) {
      this.count++;
      return {
        allowed: true,
        now,
        remaining: limit - this.count,
        retryAfterMs: 0,
        delayMs: 0,
        fill: this.count / limit,
        capacity: limit,
      };
    }
    return {
      allowed: false,
      now,
      remaining: 0,
      retryAfterMs: this.windowStart + windowMs - now,
      delayMs: 0,
      fill: 1,
      capacity: limit,
    };
  }

  peek(now: number): Snapshot {
    this.roll(now);
    const { limit } = this.config;
    return { now, remaining: Math.max(0, limit - this.count), fill: this.count / limit, capacity: limit };
  }

  reset(): void {
    this.windowStart = -Infinity;
    this.count = 0;
  }
}
