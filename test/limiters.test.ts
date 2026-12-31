import { test } from "node:test";
import assert from "node:assert/strict";

import {
  FixedWindowLimiter,
  SlidingWindowLimiter,
  LeakyBucketLimiter,
  TokenBucketLimiter,
  createLimiter,
  simulate,
  burst,
  merge,
  type LimiterConfig,
} from "../src/index.js";

const cfg: LimiterConfig = { limit: 5, windowMs: 1000 };

test("config is validated", () => {
  assert.throws(() => new FixedWindowLimiter({ limit: 0, windowMs: 1000 }), RangeError);
  assert.throws(() => new TokenBucketLimiter({ limit: 5, windowMs: 0 }), RangeError);
});

test("fixed window: admits up to the limit, then resets at the boundary", () => {
  const l = new FixedWindowLimiter(cfg);
  for (let i = 0; i < 5; i++) assert.equal(l.tryAdmit(0).allowed, true, `req ${i}`);
  const denied = l.tryAdmit(0);
  assert.equal(denied.allowed, false);
  assert.equal(denied.retryAfterMs, 1000); // wait for the window edge at t=1000
  assert.equal(denied.remaining, 0);
  assert.equal(l.tryAdmit(1000).allowed, true); // new window
});

test("fixed window: the edge-of-window burst lets 2x through", () => {
  // Five at the end of one window and five at the start of the next — 10 in ~1ms.
  const stream = merge(burst(5, 999), burst(5, 1000));
  const res = simulate(new FixedWindowLimiter(cfg), stream);
  assert.equal(res.allowed, 10);
  assert.equal(res.denied, 0);
});

test("sliding window: a true trailing window has no edge burst", () => {
  const sliding = simulate(new SlidingWindowLimiter(cfg), merge(burst(5, 999), burst(5, 1000)));
  assert.equal(sliding.allowed, 5); // the second five are inside the trailing 1000ms
});

test("sliding window: oldest hit expiring frees a slot", () => {
  const l = new SlidingWindowLimiter(cfg);
  for (let i = 0; i < 5; i++) l.tryAdmit(0);
  const denied = l.tryAdmit(0);
  assert.equal(denied.allowed, false);
  assert.equal(denied.retryAfterMs, 1000); // oldest (t=0) leaves the window at t=1000
  assert.equal(l.tryAdmit(1000).allowed, true);
});

test("token bucket: starts full, allows a burst, then throttles to the refill rate", () => {
  const l = new TokenBucketLimiter(cfg); // 5 tokens, +1 every 200ms
  const b = simulate(l, burst(6, 0));
  assert.equal(b.allowed, 5);
  assert.equal(b.denied, 1);
  const sixth = b.decisions[5]!;
  assert.equal(sixth.retryAfterMs, 200);
  assert.equal(l.tryAdmit(200).allowed, true); // one token refilled
});

test("token bucket: idle time does not bank more than the capacity", () => {
  const l = new TokenBucketLimiter(cfg);
  simulate(l, burst(5, 0)); // empty it
  const after = simulate(l, burst(6, 100_000)); // long idle, then a burst
  assert.equal(after.allowed, 5); // capped at capacity, not 100000*rate
});

test("token bucket: never adds delay (it answers immediately)", () => {
  const res = simulate(new TokenBucketLimiter(cfg), burst(6, 0));
  assert.ok(res.decisions.every((d) => d.delayMs === 0));
});

test("leaky bucket: admits a burst but spreads it out with delay", () => {
  const res = simulate(new LeakyBucketLimiter(cfg), burst(6, 0));
  assert.equal(res.allowed, 5);
  assert.equal(res.denied, 1);
  const delays = res.decisions.filter((d) => d.allowed).map((d) => d.delayMs);
  assert.deepEqual(delays, [0, 200, 400, 600, 800]); // one drip every 200ms
  assert.equal(res.decisions[5]!.retryAfterMs, 200);
});

test("leaky bucket smooths where the token bucket lets the burst through at once", () => {
  const leaky = simulate(new LeakyBucketLimiter(cfg), burst(5, 0));
  const token = simulate(new TokenBucketLimiter(cfg), burst(5, 0));
  assert.equal(leaky.allowed, token.allowed); // same number admitted
  assert.ok(Math.max(...leaky.decisions.map((d) => d.delayMs)) > 0); // but leaky delays them
  assert.equal(Math.max(...token.decisions.map((d) => d.delayMs)), 0); // token does not
});

test("leaky bucket: the queue drains, so a later request waits again from zero", () => {
  const l = new LeakyBucketLimiter(cfg);
  simulate(l, burst(5, 0));
  assert.equal(l.tryAdmit(1000).delayMs, 0); // drained by t=1000
});

test("reset() forgets all history", () => {
  const l = new TokenBucketLimiter(cfg);
  simulate(l, burst(5, 0));
  l.reset();
  assert.equal(l.tryAdmit(0).allowed, true);
});

test("createLimiter returns the right kind", () => {
  assert.equal(createLimiter("fixed", cfg).algo, "fixed");
  assert.equal(createLimiter("sliding", cfg).algo, "sliding");
  assert.equal(createLimiter("leaky", cfg).algo, "leaky");
  assert.equal(createLimiter("token", cfg).algo, "token");
});

test("peek reports state without admitting", () => {
  const l = new TokenBucketLimiter(cfg);
  l.tryAdmit(0);
  const before = l.peek(0).remaining;
  const again = l.peek(0).remaining;
  assert.equal(before, again); // peeking twice changes nothing
  assert.equal(before, 4);
});
