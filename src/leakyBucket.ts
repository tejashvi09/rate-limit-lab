import { assertConfig, type Decision, type Limiter, type LimiterConfig, type Snapshot } from "./types.js";

/**
 * Leaky bucket (as a queue).
 *
 * Water pours in from the top and leaks out of a hole at the bottom at a steady
 * `limit / windowMs` requests per millisecond. Admitted requests don't rush
 * straight through — they join the queue and leave one drip at a time, so the
 * *output* is perfectly smooth no matter how bursty the input was. A request is
 * admitted only while the queue has room (it would wait no longer than one full
 * window); otherwise it overflows and is dropped.
 *
 * This is the one thing a plain "meter" leaky bucket misses: measured only by
 * what it admits, a leaky bucket is identical to a token bucket. The difference
 * that matters is the delay it adds to smooth the stream — so this models the
 * queue, and every admitted request carries the `delayMs` it waited.
 *
 * Implemented as the Generic Cell Rate Algorithm: a single "theoretical arrival
 * time" that walks forward by one drain interval per admitted request.
 */
export class LeakyBucketLimiter implements Limiter {
  readonly algo = "leaky" as const;
  readonly config: LimiterConfig;
  /** Time between departures — the steady drip interval. */
  private readonly drainMs: number;
  /** Longest an admitted request may be made to wait (the queue depth in time). */
  private readonly maxWaitMs: number;
  /** Theoretical time the next drip is free to leave. */
  private nextFreeAt = -Infinity;

  constructor(config: LimiterConfig) {
    assertConfig(config);
    this.config = config;
    this.drainMs = config.windowMs / config.limit;
    this.maxWaitMs = (config.limit - 1) * this.drainMs; // a full queue holds `limit` in flight
  }

  private snapshot(now: number, waitMs: number): Snapshot {
    const { limit } = this.config;
    const admittableNow = Math.max(0, Math.floor((this.maxWaitMs - waitMs) / this.drainMs + 1e-9));
    return {
      now,
      remaining: admittableNow,
      fill: this.maxWaitMs === 0 ? (waitMs > 0 ? 1 : 0) : Math.min(1, Math.max(0, waitMs / this.maxWaitMs)),
      capacity: limit,
    };
  }

  tryAdmit(now: number): Decision {
    const earliest = Math.max(now, this.nextFreeAt === -Infinity ? now : this.nextFreeAt);
    const wait = earliest - now;
    if (wait <= this.maxWaitMs + 1e-9) {
      this.nextFreeAt = earliest + this.drainMs;
      return { allowed: true, retryAfterMs: 0, delayMs: wait, ...this.snapshot(now, wait) };
    }
    return {
      allowed: false,
      retryAfterMs: Math.ceil(wait - this.maxWaitMs),
      delayMs: 0,
      ...this.snapshot(now, this.maxWaitMs),
      remaining: 0,
      fill: 1,
    };
  }

  peek(now: number): Snapshot {
    const earliest = Math.max(now, this.nextFreeAt === -Infinity ? now : this.nextFreeAt);
    return this.snapshot(now, earliest - now);
  }

  reset(): void {
    this.nextFreeAt = -Infinity;
  }
}
