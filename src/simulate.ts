import { ALGOS, type Algo, type Decision, type Limiter, type LimiterConfig } from "./types.js";
import { FixedWindowLimiter } from "./fixedWindow.js";
import { SlidingWindowLimiter } from "./slidingWindow.js";
import { LeakyBucketLimiter } from "./leakyBucket.js";
import { TokenBucketLimiter } from "./tokenBucket.js";

/** Build a fresh limiter of the given kind. */
export function createLimiter(algo: Algo, config: LimiterConfig): Limiter {
  switch (algo) {
    case "fixed": return new FixedWindowLimiter(config);
    case "sliding": return new SlidingWindowLimiter(config);
    case "leaky": return new LeakyBucketLimiter(config);
    case "token": return new TokenBucketLimiter(config);
  }
}

export interface SimResult {
  algo: Algo;
  config: LimiterConfig;
  decisions: Decision[];
  allowed: number;
  denied: number;
}

/** Run a stream of request times (ms, ascending) through one limiter. */
export function simulate(limiter: Limiter, times: number[]): SimResult {
  const decisions: Decision[] = [];
  let allowed = 0;
  for (const t of times) {
    const d = limiter.tryAdmit(t);
    decisions.push(d);
    if (d.allowed) allowed++;
  }
  return { algo: limiter.algo, config: limiter.config, decisions, allowed, denied: times.length - allowed };
}

/** Run the same stream through all four algorithms, each with its own state. */
export function compareAll(config: LimiterConfig, times: number[]): Record<Algo, SimResult> {
  const out = {} as Record<Algo, SimResult>;
  for (const algo of ALGOS) out[algo] = simulate(createLimiter(algo, config), times);
  return out;
}

/** A steady stream: `count` requests spaced `gapMs` apart, starting at `startMs`. */
export function steady(count: number, gapMs: number, startMs = 0): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(startMs + i * gapMs);
  return out;
}

/** A constant arrival rate expressed as requests per second, over `durationMs`. */
export function constantRate(rps: number, durationMs: number, startMs = 0): number[] {
  if (rps <= 0) return [];
  const gap = 1000 / rps;
  const n = Math.floor(durationMs / gap) + 1;
  return steady(n, gap, startMs);
}

/** `count` requests all arriving at the same instant `atMs`. */
export function burst(count: number, atMs: number): number[] {
  return new Array(count).fill(atMs);
}

/** Merge several streams into one ascending timeline. */
export function merge(...streams: number[][]): number[] {
  return streams.flat().sort((a, b) => a - b);
}
