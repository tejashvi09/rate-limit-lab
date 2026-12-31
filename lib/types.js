/**
 * Shared types for the four rate-limiting algorithms.
 *
 * Every limiter is parameterised the same way — `limit` requests per `windowMs`
 * — so a single request stream can be run through all four and compared fairly.
 * They share a sustained throughput of `limit / windowMs`; what differs is how
 * each one treats a burst, which is the whole point of the lab.
 */
export const ALGOS = ["fixed", "sliding", "leaky", "token"];
export const ALGO_LABEL = {
    fixed: "Fixed window",
    sliding: "Sliding window",
    leaky: "Leaky bucket",
    token: "Token bucket",
};
export function assertConfig(config) {
    if (!(config.limit >= 1))
        throw new RangeError("limit must be >= 1");
    if (!(config.windowMs > 0))
        throw new RangeError("windowMs must be > 0");
}
