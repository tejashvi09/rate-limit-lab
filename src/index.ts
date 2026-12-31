/**
 * Rate-limit Lab — the four canonical rate-limiting algorithms behind one
 * interface, so a single request stream can be run through all of them and
 * compared. Imported unchanged by the browser lab, the CLI and the tests.
 */
export * from "./types.js";
export { FixedWindowLimiter } from "./fixedWindow.js";
export { SlidingWindowLimiter } from "./slidingWindow.js";
export { LeakyBucketLimiter } from "./leakyBucket.js";
export { TokenBucketLimiter } from "./tokenBucket.js";
export {
  createLimiter,
  simulate,
  compareAll,
  steady,
  constantRate,
  burst,
  merge,
  type SimResult,
} from "./simulate.js";
