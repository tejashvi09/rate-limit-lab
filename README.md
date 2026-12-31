# Rate-limit Lab

[![tests](https://github.com/tejashvi09/rate-limit-lab/actions/workflows/test.yml/badge.svg)](https://github.com/tejashvi09/rate-limit-lab/actions/workflows/test.yml)

The four classic rate-limiting algorithms — **fixed window, sliding window, leaky bucket, token bucket** — behind one small interface, so you can run the *same* request stream through all four and see exactly where they disagree.

**▶ Live lab: https://tejashvi09.github.io/rate-limit-lab/** — fire requests and watch all four throttle the same traffic in real time.

Runs in the browser, on the command line, and as a dependency-free library. Build #004 of [100 Builds](https://tejashvitiwari.com/builds/).

## The four algorithms

| Algorithm | How it decides | The catch |
|---|---|---|
| **Fixed window** | A counter per aligned `windowMs` slot; resets at the edge. | A burst at the window boundary lets ~2× the limit through in a short span. |
| **Sliding window** | Counts requests in the *trailing* `windowMs`. | Exact and fair — at the cost of remembering recent timestamps. |
| **Token bucket** | A bucket of `limit` tokens, refilled continuously. | Welcomes a burst up to the bucket size, then throttles to the refill rate. |
| **Leaky bucket** | A queue that drains at a steady rate. | Admits the same count as the token bucket, but **delays** requests to smooth the output. |

All four are parameterised the same way (`limit` requests per `windowMs`), so they share one sustained throughput — what differs is how each treats a *burst*.

## CLI

```bash
# Compare all four on a 12-request burst
npx rate-limit-lab --compare --limit 5 --window 1000 --burst 12

# A steady 10 req/s for two seconds through the token bucket
npx rate-limit-lab --algo token --limit 5 --window 1000 --rps 10 --for 2000

# Replay your own request timestamps (ms, one per line)
cat times.txt | rate-limit-lab --algo sliding --limit 5 --window 1000 -
```

```
Rate-limit Lab  ·  5 per 1000ms  ·  12 requests

  Fixed window    5 allowed  7 denied  (42% through)
  timeline  |||||·······

  Leaky bucket    5 allowed  7 denied  (42% through)  (4 queued, up to 800ms to smooth the stream)
  timeline  |||||·······
```

Add `--json` for machine-readable output, `--quiet` for counts only. Exit code is `0` on a successful run, `2` on a usage error.

## Library

```ts
import { createLimiter, compareAll, burst } from "rate-limit-lab";

const rl = createLimiter("token", { limit: 5, windowMs: 1000 });
rl.tryAdmit(Date.now()).allowed;   // true until the bucket is empty

// Or run every algorithm over one stream:
const results = compareAll({ limit: 5, windowMs: 1000 }, burst(12, 0));
results.fixed.allowed;   // how many the fixed window let through
```

Every limiter implements the same interface:

```ts
interface Limiter {
  tryAdmit(now: number): Decision;  // admit one request at time `now` (ms)
  peek(now: number): Snapshot;      // read state without admitting
  reset(): void;
}
```

A `Decision` tells you `allowed`, how many requests `remaining`, the `retryAfterMs` if denied, and — for the leaky bucket — the `delayMs` an admitted request waits before it is served.

## How it works

Each algorithm keeps the minimum state it needs: a counter and a window start (fixed), a short list of timestamps (sliding), a fractional token count that refills on read (token), and a single "next free" time that walks forward one drip per request (leaky, modelled as the [Generic Cell Rate Algorithm](https://en.wikipedia.org/wiki/Generic_cell_rate_algorithm)). The leaky bucket is deliberately modelled as a *queue*, not a meter: measured only by what it admits, a leaky bucket is identical to a token bucket — the difference that matters is the delay it adds to smooth the stream.

## Develop

```bash
npm install
npm test          # type-check + 21 unit tests
npm run build:web # compile the engine to lib/ for the browser demo
```

## License

MIT © Tejashvi Tiwari
