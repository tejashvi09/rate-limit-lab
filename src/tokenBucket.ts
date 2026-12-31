import { assertConfig, type Decision, type Limiter, type LimiterConfig, type Snapshot } from "./types.js";

/**
 * Token bucket.
 *
 * A bucket holds up to `limit` tokens and refills continuously at
 * `limit / windowMs` tokens per millisecond. Each request spends one token; if
 * the bucket is empty the request is denied. Because a full bucket can be spent
 * all at once, it permits a burst as large as `limit` and then throttles down to
 * the steady refill rate — which is why it is the limiter most APIs actually
 * ship: friendly to bursty-but-well-behaved clients, firm on sustained abuse.
 */
export class TokenBucketLimiter implements Limiter {
  readonly algo = "token" as const;
  readonly config: LimiterConfig;
  private readonly refillPerMs: number;
  private tokens: number;
  private last = -Infinity;

  constructor(config: LimiterConfig) {
    assertConfig(config);
    this.config = config;
    this.refillPerMs = config.limit / config.windowMs;
    this.tokens = config.limit; // a fresh bucket starts full
  }

  private refill(now: number): void {
    if (this.last === -Infinity) {
      this.last = now;
      return;
    }
    if (now > this.last) {
      this.tokens = Math.min(this.config.limit, this.tokens + (now - this.last) * this.refillPerMs);
      this.last = now;
    }
  }

  private snapshot(now: number): Snapshot {
    const { limit } = this.config;
    return {
      now,
      remaining: Math.floor(this.tokens + 1e-9),
      fill: (limit - this.tokens) / limit,
      capacity: limit,
    };
  }

  tryAdmit(now: number): Decision {
    this.refill(now);
    const { limit } = this.config;
    if (this.tokens >= 1 - 1e-9) {
      this.tokens -= 1;
      return { allowed: true, retryAfterMs: 0, delayMs: 0, ...this.snapshot(now) };
    }
    return {
      allowed: false,
      retryAfterMs: Math.ceil((1 - this.tokens) / this.refillPerMs),
      delayMs: 0,
      ...this.snapshot(now),
      remaining: 0,
      fill: 1,
    };
  }

  peek(now: number): Snapshot {
    this.refill(now);
    return this.snapshot(now);
  }

  reset(): void {
    this.tokens = this.config.limit;
    this.last = -Infinity;
  }
}
