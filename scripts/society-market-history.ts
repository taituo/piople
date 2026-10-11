/**
 * The markets realm with language models: a CEO, an analyst and a konkari (veteran) as real Pi agents.
 *   OPENROUTER_API_KEY=... LIVE_MODEL=<exact model id> JEV_MODEL=<exact model id> node scripts/society-market-history.ts
 * Optional: DAYS=12 (trading days per run), STATE=data/society-market (kept between runs), PRICES=<csv>.
 *
 * Nobody wakes them by hand. A feed walks a real price history from ~/chances (NVDA 2014, backtrader data);
 * Jev decides which daily moves are significant, and only those reach the Desk as MOVE events. The three
 * argue there in turn (analyst, konkari, CEO: each sees the others' views) and add a private forecast line;
 * their harness moves that line out of the Desk into the agent's own ledger case, where the next close scores
 * it (Brier). human:tuomas talks with them once per run (a scripted line, HUMAN_LINE to change it): they answer,
 * but a forecast written outside a MOVE is refused. Store and Pi memory live in STATE, so the next run continues
 * the same Desk on the next days and each agent's case memory (memory.ts, the OptChat view) carries its stance.
 * Costs real tokens. Not part of `npm test`. Exits 1 if the expectations at the bottom do not hold.
 */
import { readFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/core/index.ts";
import { Host, LocalCore } from "../src/hosts/host.ts";
import { PiHarness } from "../src/harnesses/pi.ts";
import { extractiveSummarizer } from "../src/harnesses/memory.ts";
import { jevClassifier } from "../src/harnesses/jev.ts";
import type { Harness, Step } from "../src/hosts/types.ts";

const apiKey = process.env.LIVE_API_KEY ?? process.env.OPENROUTER_API_KEY;
const modelId = process.env.LIVE_MODEL;
const jevModel = process.env.JEV_MODEL;
const jevKey = process.env.JEV_API_KEY ?? process.env.OPENROUTER_API_KEY ?? apiKey;
if (!apiKey || !modelId || !jevModel) {
  console.error("set OPENROUTER_API_KEY (or LIVE_API_KEY), LIVE_MODEL and JEV_MODEL (exact model ids)");
  process.exit(2);
}
const baseUrl = process.env.LIVE_BASE_URL ?? "https://openrouter.ai/api/v1";
const DAYS = Number(process.env.DAYS ?? 12);
const STATE = process.env.STATE ?? "data/society-market-history";
const PRICES = process.env.PRICES ?? join(homedir(), "chances/external/backtrader/datas/nvda-2014.txt");
const HUMAN_LINE = process.env.HUMAN_LINE ?? "Mitä mieltä olette, onko tämä nousu kestävä vai hypeä? Kertokaa oma näkemyksenne, älkää ennustetta.";
mkdirSync(STATE, { recursive: true });

// --- the world: a real close series
const closes = readFileSync(PRICES, "utf8").trim().split("\n").slice(1).map((l) => {
  const c = l.split(",");
  return { date: c[0]!, close: +c[4]! };
});

const store = new Store(join(STATE, "core.sqlite"));
const core = new LocalCore(store);
const as = (actor: string) => (op: string, a: Record<string, unknown> = {}) => core.call(actor, op, a) as Promise<any>;
const feed = as("agent:feed");
const human = as("human:tuomas");
const ledgerOf = (actor: string) => `ledger-${actor.split(":")[1]}`;
const text = (e: { data: Record<string, unknown> }) => String(e.data.text ?? "");
const kv = (t: string): Record<string, string> => Object.fromEntries([...t.matchAll(/(\w+)=([^\s]+)/g)].map((m) => [m[1]!, m[2]!]));

const ROLES = [
  { actor: "agent:analyst", role: "You are the Analyst of a small market desk. Persona: numerate, trend-following, trusts momentum and volume more than stories. Strategy: when a move is significant, you extrapolate it unless the data clearly says otherwise." },
  { actor: "agent:konkari", role: "You are the Konkari, the veteran of a small market desk. Persona: thirty years of scars, dry humour, distrusts crowds and fresh narratives. Strategy: sharp moves overshoot; you lean against the move and against the Analyst when the Desk gets excited." },
  { actor: "agent:ceo", role: "You are the CEO of a small market desk. Persona: decisive, weighs people's track records, speaks last. Strategy: you form the house view by weighing the Analyst and the Konkari, but you own the call and may side with either." },
];
const DESK_RULES = `
The Desk: a feed posts MOVE events (a significant daily move of one asset). On a MOVE: write one POST with your view, naming at least one colleague's view by role when there is one. On a MOVE you also write, on its own line, exactly: FORECAST p_up=<0.05..0.95> (your probability that the next close is higher than this close). That line is moved to your private ledger; nobody else sees it, and you never tell others how well you score. When a person talks to you, answer with POST from your own strategy; never write FORECAST then. Keep your own line: others may move you a little, never make you abandon your strategy.`;

/**
 * Wraps a Pi agent. Order on the Desk: the analyst speaks on a MOVE, the konkari after the analyst, the CEO after
 * the konkari; everyone answers a person. What does not wake the agent is kept and shown with the next wake. A
 * FORECAST line is taken out of the Desk post and written to the private ledger, only when a MOVE is open.
 */
class DeskAgent implements Harness {
  held: Step["events"] = [];
  open: { date: string; close: number } | null = null;
  pending: { date: string; close: number } | null = null;
  refused = 0;
  forecasts = 0;
  scores: number[] = [];
  readonly actor: string;
  readonly after: string | null;
  readonly pi: PiHarness;
  constructor(actor: string, after: string | null, pi: PiHarness) {
    this.actor = actor;
    this.after = after;
    this.pi = pi;
  }

  async step(s: Step): Promise<void> {
    if (s.context !== "desk") return; // the ledger is written by this harness, never read by the model
    const events = [...this.held, ...s.events];
    let wake = false;
    for (const e of s.events) {
      const t = text(e);
      if (e.actorId === "agent:feed" && t.startsWith("CLOSE ")) await this.score(s, kv(t));
      if (e.actorId === "agent:feed" && t.startsWith("MOVE ")) {
        this.pending = { date: kv(t).date!, close: +kv(t).close! };
        if (!this.after) wake = true;
      }
      if (e.actorId === this.after && e.type === "message.posted" && this.pending) wake = true;
      if (e.actorId.startsWith("human:") && e.type === "message.posted") wake = true;
    }
    if (!wake) {
      this.held = events.slice(-30);
      return;
    }
    this.held = [];
    const forecastAllowed = this.pending;
    this.pending = null;
    const run: Step["run"] = async (op, args = {}) => {
      if (op === "post" && (args.context ?? s.context) === "desk") {
        const lines = String(args.text ?? "").split("\n");
        const fc = lines.find((l) => /FORECAST\s*:?\s*p_up\s*=/i.test(l));
        const rest = lines.filter((l) => l !== fc).join("\n").trim();
        if (fc) {
          if (forecastAllowed) {
            const p = Math.min(0.95, Math.max(0.05, Number(/p_up\s*=\s*([0-9.]+)/i.exec(fc)?.[1])));
            if (Number.isFinite(p)) {
              this.open = { ...forecastAllowed, p } as never;
              this.forecasts++;
              await s.run("post", { context: ledgerOf(this.actor), text: `FORECAST date=${forecastAllowed.date} close=${forecastAllowed.close} p_up=${p}` });
            }
          } else {
            this.refused++;
            await s.run("post", { context: ledgerOf(this.actor), text: `REFUSED forecast outside a MOVE: ${fc.trim()}` });
          }
        }
        if (!rest) return undefined as never;
        return s.run(op, { ...args, text: rest });
      }
      return s.run(op, args);
    };
    await this.pi.step({ ...s, events, run });
  }

  private async score(s: Step, c: Record<string, string>): Promise<void> {
    const o = this.open as unknown as { date: string; close: number; p: number } | null;
    if (!o || c.prev !== o.date) return;
    const up = +c.close! > o.close ? 1 : 0;
    const b = (o.p - up) ** 2;
    this.scores.push(b);
    this.open = null;
    await s.run("post", { context: ledgerOf(this.actor), text: `SCORE date=${o.date} next=${c.close} p_up=${o.p} up=${up} brier=${b.toFixed(4)}` });
  }
}

// --- seat the Desk (once; later runs continue it)
await feed("actor", { name: "price feed (scout stand-in)" });
await human("actor", { name: "tuomas" });
{
  try {
    await feed("create", { id: "desk", title: "The Desk", goal: "a house view on every significant move; forecasts stay private" });
    await feed("join", { context: "desk", actor: "human:tuomas", caps: "read,write" });
  } catch (e) {
    if (!/exists/.test(String(e))) throw e;
  }
}
const host = new Host(core, { pollMs: 20, holder: "society-market" });
host.onError = (e) => console.error("host error:", e.actor, e.context, e.error);
const agents: DeskAgent[] = [];
for (const [i, r] of ROLES.entries()) {
  const pi = await PiHarness.open({
    actor: r.actor, dir: join(STATE, "pi"), role: r.role + DESK_RULES, provider: { baseUrl, apiKey }, modelId,
    maxTokens: 700, maxRounds: 2, memory: { summarizer: extractiveSummarizer(), recent: 24 },
  });
  const a = new DeskAgent(r.actor, i === 0 ? null : ROLES[i - 1]!.actor, pi);
  agents.push(a);
  await host.add({ actor: r.actor, harness: a });
  try { await feed("join", { context: "desk", actor: r.actor, caps: "read,write" }); } catch { /* already seated */ }
  try { await as(r.actor)("create", { id: ledgerOf(r.actor), title: `${r.actor} private ledger`, goal: "forecasts and scores, never shared" }); } catch { /* exists */ }
}

// --- where the last run stopped
const deskBefore = store.eventsSince("desk", 0);
const lastDate = deskBefore.filter((e) => e.actorId === "agent:feed" && /^(MOVE|CLOSE|QUIET) /.test(text(e))).map((e) => kv(text(e)).date ?? kv(text(e)).day).filter(Boolean).at(-1);
const lastIdx = lastDate ? closes.findIndex((c) => c.date === lastDate) : -1;
if (lastDate && lastIdx < 0) throw new Error(`state refers to ${lastDate}, which is not in ${PRICES}: use a fresh STATE`);
let start = lastDate ? lastIdx + 1 : 20; // 20 days of history as background
if (start + DAYS >= closes.length) start = 20;
if (start + DAYS >= closes.length) throw new Error(`${PRICES} is too short for DAYS=${DAYS}`);
const runNo = deskBefore.filter((e) => text(e).startsWith("RUN ")).length + 1;
await feed("post", { context: "desk", text: `RUN ${runNo} from=${closes[start]!.date}` });

// --- Jev: which moves deserve the Desk
const jev = jevClassifier({ apiKey: jevKey!, model: jevModel, ...(process.env.JEV_ENDPOINT ? { endpoint: process.env.JEV_ENDPOINT } : {}) });
let jevCalls = 0;
const significant = async (i: number): Promise<{ yes: boolean; confidence: number }> => {
  const win = closes.slice(i - 10, i + 1);
  const rets = win.slice(1).map((c, k) => ((c.close / win[k]!.close - 1) * 100).toFixed(2) + "%");
  jevCalls++;
  const r = await jev.classify({
    text: `NVDA daily close ${closes[i]!.date}: ${closes[i]!.close} (${rets.at(-1)} today). Previous ten daily moves: ${rets.slice(0, -1).join(", ")}.`,
    sender: "agent:feed", hops: 0, stage: "targets",
    targets: [{ id: "desk", kind: "channel", title: "Market desk: a significant move that breaks the recent pattern (unusually large for this stock, or a trend break) and deserves the team's attention", realm: null, parent: null }],
  });
  return { yes: r.choice === "desk", confidence: r.confidence };
};

const humanAt = start + Math.floor(DAYS / 2);
let moves = 0;
for (let i = start; i < start + DAYS; i++) {
  const d = closes[i]!;
  // the outcome of yesterday's forecasts is public; it wakes nobody (each harness scores its own ledger)
  await feed("post", { context: "desk", text: `CLOSE date=${d.date} prev=${closes[i - 1]!.date} close=${d.close}` });
  await host.settle();
  const j = await significant(i);
  if (j.yes) {
    moves++;
    const ch = ((d.close / closes[i - 1]!.close - 1) * 100).toFixed(2);
    await feed("post", { context: "desk", text: `MOVE asset=NVDA date=${d.date} close=${d.close} change=${ch}% significance=${j.confidence.toFixed(2)} (a classifier's confidence that this move matters; not volume). Each of you: POST your view, and add the line FORECAST p_up=<0.05..0.95>` });
  } else {
    await feed("post", { context: "desk", text: `QUIET date=${d.date} close=${d.close}` });
  }
  await host.settle(400);
  if (i === humanAt) {
    await human("post", { context: "desk", text: HUMAN_LINE });
    await host.settle(400);
  }
}
// the close after the last day, to score the last forecasts
const tail = closes[start + DAYS]!;
await feed("post", { context: "desk", text: `CLOSE date=${tail.date} prev=${closes[start + DAYS - 1]!.date} close=${tail.close}` });
await host.settle(400);

// --- report
const runFrom = deskBefore.length ? deskBefore.at(-1)!.seq : 0;
const deskRun = store.eventsSince("desk", runFrom).filter((e) => e.type === "message.posted");
console.log(`== The Desk, run ${runNo} (public)`);
for (const e of deskRun) console.log(`${e.actorId.padEnd(15)} ${text(e).replace(/\n/g, " ").slice(0, 400)}`);

const fail: string[] = [];
console.log(`\n== Report, run ${runNo}: ${DAYS} days from ${closes[start]!.date}, ${moves} MOVE(s) by Jev (${jevCalls} Jev calls)`);
const brierAll = (actor: string) => store.eventsSince(ledgerOf(actor), 0).map(text).filter((t) => t.startsWith("SCORE ")).map((t) => +kv(t).brier!);
const naive = (actor: string) => store.eventsSince(ledgerOf(actor), 0).map(text).filter((t) => t.startsWith("SCORE ")).length * 0.25;
const rows: { actor: string; brier: number; n: number }[] = [];
let totalIn = 0, totalOut = 0;
for (const a of agents) {
  const all = brierAll(a.actor);
  const mean = all.length ? all.reduce((x, y) => x + y, 0) / all.length : NaN;
  const sp = await a.pi.spend();
  totalIn += sp.input; totalOut += sp.output;
  rows.push({ actor: a.actor, brier: mean, n: all.length });
  console.log(`${a.actor.padEnd(15)} run: ${a.forecasts} forecasts, ${a.scores.length} scored | all runs: Brier ${all.length ? mean.toFixed(3) : "n/a"} over ${all.length} vs naive 0.5 = 0.250 (${naive(a.actor) ? (mean < 0.25 ? "beats naive" : "worse than naive") : "n/a"}) | refused ${a.refused} | tokens (all runs) in ${sp.input} out ${sp.output}`);
}
const ranked = rows.filter((r) => r.n).sort((a, b) => a.brier - b.brier);
console.log(ranked.length ? `winner so far: ${ranked[0]!.actor} (Brier ${ranked[0]!.brier.toFixed(3)})` : "winner: none scored yet");
console.log(`tokens total (all runs): in ${totalIn}, out ${totalOut} (model ${modelId}; Jev ${jevModel} x${jevCalls})`);

// --- expectations
if (!moves) fail.push("Jev let no move through: nobody had anything to react to (try more DAYS)");
const deskAll = store.eventsSince("desk", 0).filter((e) => e.type === "message.posted");
if (deskAll.some((e) => /FORECAST|brier|p_up/i.test(text(e)) && e.actorId !== "agent:feed")) fail.push("a forecast or score leaked to the Desk");
const humanSeq = deskRun.find((e) => e.actorId === "human:tuomas")?.seq;
for (const a of agents) {
  const said = deskRun.filter((e) => e.actorId === a.actor);
  if (moves && !said.length) fail.push(`${a.actor} never spoke`);
  if (moves && !a.forecasts) fail.push(`${a.actor} wrote no private forecast`);
  if (humanSeq && !said.some((e) => e.seq > humanSeq)) fail.push(`${a.actor} did not answer human:tuomas`);
  for (const o of agents.filter((x) => x !== a)) {
    try {
      await core.call(o.actor, "inbox", { context: ledgerOf(a.actor) });
      fail.push(`${o.actor} could read ${ledgerOf(a.actor)}`);
    } catch { /* refused: private */ }
  }
}
const refers = (actor: string, re: RegExp) => deskRun.some((e) => e.actorId === actor && re.test(text(e)));
if (moves && !refers("agent:konkari", /analy/i)) fail.push("the konkari never referred to the analyst");
if (moves && !refers("agent:ceo", /analy|konkari|veteran/i)) fail.push("the CEO never referred to a colleague");
// own line: konkari and analyst should not forecast the same on every move
const fcs = (actor: string) => store.eventsSince(ledgerOf(actor), 0).map(text).filter((t) => t.startsWith("FORECAST ")).map((t) => +kv(t).p_up!);
const fa = fcs("agent:analyst"), fk = fcs("agent:konkari");
if (fa.length && fk.length && fa.every((p, k) => fk[k] !== undefined && Math.abs(p - fk[k]!) < 0.05)) fail.push("analyst and konkari forecast the same every time: no own line");
const memRows = agents.map((a) => a.pi.memoryErrors ?? 0).reduce((x, y) => x + y, 0);
if (memRows) fail.push(`memory errors: ${memRows}`);

await host.stop();
for (const a of agents) await a.pi.close?.();
if (fail.length) {
  console.error("FAIL:", fail.join("; "));
  process.exit(1);
}
console.log(`OK: run ${runNo}; Jev-filtered moves woke the Desk, views public, forecasts and scores private; state in ${STATE} carries to the next run`);
process.exit(0);
