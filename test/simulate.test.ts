import { test } from "node:test";
import assert from "node:assert/strict";

import {
  compareAll,
  steady,
  constantRate,
  burst,
  merge,
  ALGOS,
  type LimiterConfig,
} from "../src/index.js";

const cfg: LimiterConfig = { limit: 5, windowMs: 1000 };

test("steady spaces requests evenly", () => {
  assert.deepEqual(steady(5, 100, 0), [0, 100, 200, 300, 400]);
});

test("constantRate turns a rate into a timeline", () => {
  const t = constantRate(10, 2000); // 10/sec → every 100ms, inclusive of the endpoint
  assert.equal(t.length, 21);
  assert.equal(t[0], 0);
  assert.equal(t[1], 100);
  assert.equal(t[t.length - 1], 2000);
});

test("burst stacks requests at one instant; merge sorts streams together", () => {
  assert.deepEqual(burst(3, 5), [5, 5, 5]);
  assert.deepEqual(merge([3, 1], [2]), [1, 2, 3]);
});

test("compareAll runs every algorithm on the same stream", () => {
  const out = compareAll(cfg, burst(6, 0));
  assert.deepEqual(Object.keys(out).sort(), [...ALGOS].sort());
  for (const algo of ALGOS) assert.equal(out[algo].decisions.length, 6);
});

test("on the edge-of-window burst, only fixed window overshoots", () => {
  const stream = merge(burst(5, 999), burst(5, 1000));
  const out = compareAll(cfg, stream);
  assert.equal(out.fixed.allowed, 10); // the 2x flaw
  assert.equal(out.sliding.allowed, 5);
  assert.equal(out.token.allowed, 5);
  assert.equal(out.leaky.allowed, 5);
});

test("a stream exactly at the sustained rate passes through every algorithm", () => {
  const stream = constantRate(5, 2000); // 5/sec == the limit of 5 per 1000ms
  const out = compareAll(cfg, stream);
  for (const algo of ALGOS) {
    assert.equal(out[algo].denied, 0, `${algo} should admit an at-rate stream`);
  }
});

test("allowed + denied always equals the request count", () => {
  const stream = merge(burst(20, 0), constantRate(50, 1000));
  const out = compareAll(cfg, stream);
  for (const algo of ALGOS) {
    assert.equal(out[algo].allowed + out[algo].denied, stream.length, algo);
  }
});
