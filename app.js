// Rate-limit Lab — the browser lab. The limiter engine is the exact same code
// that ships as the CLI and the npm package; here it just runs on a live clock.
import { createLimiter, ALGOS, ALGO_LABEL } from "./lib/index.js";

const BLURB = {
  fixed: "Counts per fixed window, resets at the edge. Cheap — but a burst can straddle two windows.",
  sliding: "Counts over a true trailing window. No edge burst; remembers recent hits.",
  leaky: "Queues and releases at a steady drip. Admits the burst, then smooths it with delay.",
  token: "A bucket of tokens that refills over time. Welcomes a burst, then throttles to the rate.",
};

const TICKS = 48; // how many recent decisions each timeline keeps

const el = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
};

const limitIn = document.getElementById("limit");
const windowIn = document.getElementById("window");
const rpsIn = document.getElementById("rps");
const limitOut = document.getElementById("limitOut");
const windowOut = document.getElementById("windowOut");
const rpsOut = document.getElementById("rpsOut");
const lanesWrap = document.getElementById("lanes");

let config = readConfig();
let lab = buildLab();

function readConfig() {
  return { limit: Number(limitIn.value), windowMs: Number(windowIn.value) };
}

// One lane per algorithm: its limiter, rolling counts, recent decisions, and DOM.
function buildLab() {
  lanesWrap.textContent = "";
  const lanes = ALGOS.map((algo) => {
    const node = el("div", "lane");
    node.innerHTML = `
      <div class="lane-head">
        <h3>${ALGO_LABEL[algo]}</h3>
        <span class="count" data-count>0 / 0</span>
      </div>
      <p class="blurb">${BLURB[algo]}</p>
      <div class="meter" title="how full the limiter is right now"><span data-fill></span></div>
      <div class="strip" data-strip aria-label="recent decisions"></div>
    `;
    lanesWrap.appendChild(node);
    return {
      algo,
      limiter: createLimiter(algo, config),
      allowed: 0,
      denied: 0,
      decisions: [],
      fillEl: node.querySelector("[data-fill]"),
      countEl: node.querySelector("[data-count]"),
      stripEl: node.querySelector("[data-strip]"),
    };
  });
  return { lanes };
}

function now() {
  return performance.now();
}

// Fire `n` requests at the same instant through every lane.
function fire(n = 1) {
  const t = now();
  for (const lane of lab.lanes) {
    for (let i = 0; i < n; i++) {
      const d = lane.limiter.tryAdmit(t);
      if (d.allowed) lane.allowed++; else lane.denied++;
      lane.decisions.push(d.allowed ? (d.delayMs > 0 ? "queued" : "ok") : "no");
    }
    if (lane.decisions.length > TICKS) lane.decisions.splice(0, lane.decisions.length - TICKS);
    renderLane(lane);
  }
  pulse();
}

function renderLane(lane) {
  const total = lane.allowed + lane.denied;
  const pct = total === 0 ? 0 : Math.round((lane.allowed / total) * 100);
  lane.countEl.textContent = `${lane.allowed} ✓ / ${lane.denied} ✗`;
  lane.countEl.dataset.pct = `${pct}% through`;
  const strip = lane.stripEl;
  strip.textContent = "";
  for (const kind of lane.decisions) strip.appendChild(el("i", `tick ${kind}`));
}

// Keep the fill meters live, so token/leaky visibly refill and drain over time.
function tickMeters() {
  const t = now();
  for (const lane of lab.lanes) {
    const fill = lane.limiter.peek(t).fill;
    lane.fillEl.style.transform = `scaleX(${Math.min(1, Math.max(0, fill))})`;
    lane.fillEl.classList.toggle("hot", fill > 0.85);
  }
  requestAnimationFrame(tickMeters);
}

let pulseTimer = null;
function pulse() {
  document.body.classList.add("firing");
  clearTimeout(pulseTimer);
  pulseTimer = setTimeout(() => document.body.classList.remove("firing"), 140);
}

// ---- controls ----
document.getElementById("send").addEventListener("click", () => fire(1));
document.getElementById("burst").addEventListener("click", () => fire(10));

const resetAll = () => {
  for (const lane of lab.lanes) {
    lane.limiter.reset();
    lane.allowed = 0;
    lane.denied = 0;
    lane.decisions = [];
    renderLane(lane);
  }
};
document.getElementById("reset").addEventListener("click", resetAll);

let steadyTimer = null;
const steadyBtn = document.getElementById("steady");
function stopSteady() {
  if (steadyTimer) { clearInterval(steadyTimer); steadyTimer = null; }
  steadyBtn.setAttribute("aria-pressed", "false");
  steadyBtn.textContent = "Steady stream";
}
function startSteady() {
  stopSteady();
  const gap = 1000 / Number(rpsIn.value);
  steadyTimer = setInterval(() => fire(1), gap);
  steadyBtn.setAttribute("aria-pressed", "true");
  steadyBtn.textContent = "Stop stream";
}
steadyBtn.addEventListener("click", () => {
  if (steadyTimer) stopSteady(); else startSteady();
});

function rebuild() {
  stopSteady();
  config = readConfig();
  lab = buildLab();
}
limitIn.addEventListener("input", () => { limitOut.textContent = limitIn.value; rebuild(); });
windowIn.addEventListener("input", () => { windowOut.textContent = `${windowIn.value}ms`; rebuild(); });
rpsIn.addEventListener("input", () => {
  rpsOut.textContent = `${rpsIn.value} req/s`;
  if (steadyTimer) startSteady(); // re-arm at the new rate
});

// Keyboard: space / enter sends one when not focused on a control.
document.addEventListener("keydown", (e) => {
  if (e.code === "Space" && e.target === document.body) { e.preventDefault(); fire(1); }
});

requestAnimationFrame(tickMeters);
// Seed a couple of lanes so the page isn't empty on first paint.
for (const lane of lab.lanes) renderLane(lane);
