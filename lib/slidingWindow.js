import { assertConfig } from "./types.js";
/**
 * Sliding-window log.
 *
 * Keeps the timestamp of every admitted request and, for each new one, counts
 * how many fall inside the trailing `windowMs`. If that count is below `limit`,
 * the request is admitted and its timestamp recorded. This is the exact version
 * of a sliding window — it has no edge-of-window spike like the fixed counter —
 * at the cost of remembering up to `limit` timestamps per client. The oldest
 * recorded hit is also what tells a denied caller how long to wait.
 */
export class SlidingWindowLimiter {
    algo = "sliding";
    config;
    hits = [];
    constructor(config) {
        assertConfig(config);
        this.config = config;
    }
    evict(now) {
        const cutoff = now - this.config.windowMs;
        // Hits are pushed in time order, so drop from the front while they're stale.
        let i = 0;
        while (i < this.hits.length && this.hits[i] <= cutoff)
            i++;
        if (i > 0)
            this.hits.splice(0, i);
    }
    tryAdmit(now) {
        this.evict(now);
        const { limit, windowMs } = this.config;
        if (this.hits.length < limit) {
            this.hits.push(now);
            return {
                allowed: true,
                now,
                remaining: limit - this.hits.length,
                retryAfterMs: 0,
                delayMs: 0,
                fill: this.hits.length / limit,
                capacity: limit,
            };
        }
        const oldest = this.hits[0];
        return {
            allowed: false,
            now,
            remaining: 0,
            retryAfterMs: oldest + windowMs - now,
            delayMs: 0,
            fill: 1,
            capacity: limit,
        };
    }
    peek(now) {
        this.evict(now);
        const { limit } = this.config;
        return { now, remaining: Math.max(0, limit - this.hits.length), fill: this.hits.length / limit, capacity: limit };
    }
    reset() {
        this.hits = [];
    }
}
