#!/usr/bin/env node
/**
 * Rate-limit Lab on the command line — fire a request stream through one of the
 * four algorithms (or all four at once) and see what gets through.
 *
 *   rate-limit-lab --algo token --limit 5 --window 1000 --rps 10 --for 2000
 *   rate-limit-lab --compare --limit 5 --window 1000 --burst 12
 *   cat times.txt | rate-limit-lab --algo sliding --limit 5 --window 1000 -
 *
 * A request stream is built from --rps/--for, --burst, and/or timestamps read
 * from a file or stdin (milliseconds, one per line); they combine and sort.
 *
 * Exit codes: 0 = ran, 2 = usage or input error. Nothing leaves the machine.
 */

import { readFileSync } from "node:fs";

import {
  ALGOS,
  ALGO_LABEL,
  compareAll,
  createLimiter,
  merge,
  simulate,
  type Algo,
  type LimiterConfig,
  type SimResult,
} from "./src/index.js";

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code: string, s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = (s: string) => paint("1", s);
const dim = (s: string) => paint("2", s);
const green = (s: string) => paint("32", s);
const red = (s: string) => paint("31", s);

interface Args {
  algo: Algo;
  limit: number;
  windowMs: number;
  compare: boolean;
  rps?: number;
  forMs?: number;
  bursts: { count: number; at: number }[];
  files: string[];
  fromStdin: boolean;
  json: boolean;
  quiet: boolean;
  help: boolean;
}

const ALGO_SET = new Set<string>(ALGOS);

function fail(msg: string): never {
  console.error(msg);
  console.error("See --help.");
  process.exit(2);
}

function num(label: string, raw: string | undefined): number {
  const n = Number(raw);
  if (raw === undefined || !Number.isFinite(n)) fail(`--${label} needs a number.`);
  return n;
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    algo: "token", limit: 5, windowMs: 1000, compare: false,
    bursts: [], files: [], fromStdin: false, json: false, quiet: false, help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--algo") {
      const v = argv[++i];
      if (!v || !ALGO_SET.has(v)) fail(`--algo must be one of: ${ALGOS.join(", ")}.`);
      args.algo = v as Algo;
    } else if (a === "--limit") args.limit = num("limit", argv[++i]);
    else if (a === "--window") args.windowMs = num("window", argv[++i]);
    else if (a === "--rps") args.rps = num("rps", argv[++i]);
    else if (a === "--for") args.forMs = num("for", argv[++i]);
    else if (a === "--burst") {
      const [c, at] = (argv[++i] ?? "").split("@");
      const count = Number(c);
      if (!Number.isFinite(count) || count < 1) fail("--burst needs a count, e.g. --burst 12 or --burst 12@500.");
      args.bursts.push({ count: Math.floor(count), at: at === undefined ? 0 : num("burst", at) });
    } else if (a === "--compare") args.compare = true;
    else if (a === "--json") args.json = true;
    else if (a === "--quiet") args.quiet = true;
    else if (a === "--help" || a === "-h") args.help = true;
    else if (a === "-") args.fromStdin = true;
    else if (!a.startsWith("-")) args.files.push(a);
    else fail(`Unknown option: ${a}`);
  }
  return args;
}

const HELP = `rate-limit-lab — simulate the four classic rate-limiting algorithms

Usage:
  rate-limit-lab --algo token --limit 5 --window 1000 --rps 10 --for 2000
  rate-limit-lab --compare --limit 5 --window 1000 --burst 12
  cat times.txt | rate-limit-lab --algo sliding --limit 5 --window 1000 -

Request stream (combine any of these):
  --rps <n> --for <ms>   a steady stream of n requests/second for ms milliseconds
  --burst <n>[@<ms>]     n requests all at the same instant (default at 0ms)
  <file>                 timestamps in ms, one per line
  -                      read those timestamps from stdin

Limiter:
  --algo <a>    fixed | sliding | leaky | token   (default: token)
  --limit <n>   requests per window / bucket capacity   (default: 5)
  --window <ms> window / refill / leak period in ms   (default: 1000)
  --compare     run all four algorithms on the same stream

Output:
  --json        machine-readable result
  --quiet       counts only, no per-request timeline
  -h, --help    show this help

Exit codes: 0 = ran, 2 = usage or input error. Everything runs locally.`;

function parseTimes(text: string, source: string): number[] {
  const out: number[] = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    const s = line.trim();
    if (s === "" || s.startsWith("#")) continue;
    const n = Number(s);
    if (!Number.isFinite(n)) fail(`${source}: line ${i + 1} is not a number: ${JSON.stringify(s)}`);
    out.push(n);
  }
  return out;
}

function readStdin(): string {
  try {
    return readFileSync(0, "utf-8");
  } catch {
    return "";
  }
}

function buildStream(args: Args): number[] {
  const streams: number[][] = [];
  if (args.rps !== undefined || args.forMs !== undefined) {
    if (args.rps === undefined || args.forMs === undefined) fail("--rps and --for go together.");
    if (args.rps <= 0) fail("--rps must be > 0.");
    const gap = 1000 / args.rps;
    const n = Math.floor(args.forMs / gap) + 1;
    streams.push(Array.from({ length: n }, (_, i) => Math.round(i * gap)));
  }
  for (const b of args.bursts) streams.push(new Array(b.count).fill(b.at));
  for (const f of args.files) {
    let text: string;
    try { text = readFileSync(f, "utf-8"); } catch { fail(`Could not read ${f}.`); }
    streams.push(parseTimes(text, f));
  }
  if (args.fromStdin) streams.push(parseTimes(readStdin(), "stdin"));
  return merge(...streams);
}

function sparkline(res: SimResult, width = 60): string {
  const d = res.decisions;
  const symbols = d.map((x) => (x.allowed ? green("|") : red("·")));
  if (symbols.length <= width) return symbols.join("");
  // Too many to show one-per-request: bucket them and show the dominant verdict.
  const out: string[] = [];
  const per = d.length / width;
  for (let i = 0; i < width; i++) {
    const slice = d.slice(Math.floor(i * per), Math.floor((i + 1) * per));
    const ok = slice.filter((x) => x.allowed).length;
    out.push(ok * 2 >= slice.length ? green("|") : red("·"));
  }
  return out.join("");
}

function pct(res: SimResult): string {
  const total = res.allowed + res.denied;
  return total === 0 ? "0%" : `${Math.round((res.allowed / total) * 100)}%`;
}

function main(): number {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) { console.log(HELP); return 0; }

  const config: LimiterConfig = { limit: args.limit, windowMs: args.windowMs };
  if (!(config.limit >= 1)) fail("--limit must be >= 1.");
  if (!(config.windowMs > 0)) fail("--window must be > 0.");

  const times = buildStream(args);
  if (times.length === 0) fail("No requests to simulate. Add --rps/--for, --burst, a file, or pipe to -.");

  const results = args.compare
    ? ALGOS.map((algo) => compareAll(config, times)[algo])
    : [simulate(createLimiter(args.algo, config), times)];

  if (args.json) {
    const payload = {
      config,
      requests: times.length,
      results: results.map((r) => ({
        algo: r.algo,
        allowed: r.allowed,
        denied: r.denied,
        decisions: r.decisions.map((d) => ({ t: d.now, allowed: d.allowed, remaining: d.remaining, retryAfterMs: d.retryAfterMs, delayMs: d.delayMs })),
      })),
    };
    console.log(JSON.stringify(payload, null, 2));
    return 0;
  }

  const rate = `${config.limit} per ${config.windowMs}ms`;
  console.log(bold(`\nRate-limit Lab`) + dim(`  ·  ${rate}  ·  ${times.length} request${times.length === 1 ? "" : "s"}\n`));
  for (const r of results) {
    const admitted = r.decisions.filter((d) => d.allowed);
    const delayed = admitted.filter((d) => d.delayMs > 0);
    let note = "";
    if (delayed.length > 0) {
      const maxDelay = Math.max(...delayed.map((d) => d.delayMs));
      note = dim(`  (${delayed.length} queued, up to ${Math.round(maxDelay)}ms to smooth the stream)`);
    }
    console.log(`  ${bold(ALGO_LABEL[r.algo].padEnd(15))} ${green(`${r.allowed} allowed`)}  ${r.denied > 0 ? red(`${r.denied} denied`) : dim("0 denied")}  ${dim(`(${pct(r)} through)`)}${note}`);
    if (!args.quiet) console.log(`  ${dim("timeline")}  ${sparkline(r)}`);
    console.log();
  }
  if (!args.quiet) console.log(dim(`  ${green("|")} admitted   ${red("·")} rejected\n`));
  return 0;
}

try {
  process.exitCode = main();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 2;
}
