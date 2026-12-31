/**
 * Shared types for the four rate-limiting algorithms.
 *
 * Every limiter is parameterised the same way — `limit` requests per `windowMs`
 * — so a single request stream can be run through all four and compared fairly.
 * They share a sustained throughput of `limit / windowMs`; what differs is how
 * each one treats a burst, which is the whole point of the lab.
 */

export type Algo = "fixed" | "sliding" | "leaky" | "token";

export const ALGOS: Algo[] = ["fixed", "sliding", "leaky", "token"];

export const ALGO_LABEL: Record<Algo, string> = {
  fixed: "Fixed window",
  sliding: "Sliding window",
  leaky: "Leaky bucket",
  token: "Token bucket",
};

export interface LimiterConfig {
  /** Max requests admitted per window — also the burst capacity of the buckets. */
  limit: number;
  /** Window / refill / leak period, in milliseconds. */
  windowMs: number;
}

export interface Decision {
  /** Whether this request was admitted. */
  allowed: boolean;
  /** The timestamp (ms) the request was evaluated at. */
  now: number;
  /** Whole requests that could still be admitted at this instant. */
  remaining: number;
  /** If denied, ms until one more request would be admitted; 0 when allowed. */
  retryAfterMs: number;
  /**
   * For an admitted request, how long it is held before being served. Every
   * limiter here answers immediately (0) except the leaky bucket, which queues
   * admitted requests and releases them at a steady rate — so its output is
   * smooth even when the input is bursty.
   */
  delayMs: number;
  /** How full/constrained the limiter is right now, 0..1 — drives the meter. */
  fill: number;
  /** The configured capacity (`limit`). */
  capacity: number;
}

/** A read-only snapshot: a Decision without the per-request verdict fields. */
export type Snapshot = Omit<Decision, "allowed" | "retryAfterMs" | "delayMs">;

export interface Limiter {
  readonly algo: Algo;
  readonly config: LimiterConfig;
  /** Attempt to admit one request at `now` (ms since some epoch). Mutates state. */
  tryAdmit(now: number): Decision;
  /** Look at the limiter's state at `now` without admitting anything. */
  peek(now: number): Snapshot;
  /** Forget all history. */
  reset(): void;
}

export function assertConfig(config: LimiterConfig): void {
  if (!(config.limit >= 1)) throw new RangeError("limit must be >= 1");
  if (!(config.windowMs > 0)) throw new RangeError("windowMs must be > 0");
}
