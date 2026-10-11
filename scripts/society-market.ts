/**
 * The markets realm on live data: a CEO, an analyst and a konkari (veteran) as real Pi agents watching Polymarket.
 *   LIVE_API_KEY=<gateway bearer> LIVE_BASE_URL=http://10.91.1.1:8788/v1 LIVE_MODEL=deepseek-v4-flash \
 *   JEV_API_KEY=<openrouter key> JEV_MODEL=typesafe/jev-1.13-20260917 node scripts/society-market.ts
 * Optional: WATCHLIST (default ~/chances/_work/putki/watchlist.json), STATE=data/society-market (kept between runs),
 * SNAPSHOTS (default STATE/snapshots), HUMAN_LINE, GAMMA_URL / CLOB_URL / JEV_ENDPOINT (tests).
 *
 * Each run fetches the watchlist's events the way ~/chances/_work/putki/collect.py does (Gamma events + CLOB best
 * bid/ask, no auth) and appends every open market to snapshots/YYYY-MM-DD.jsonl in collect.py's format. A market
 * seen for the first time is put to the Desk as NEW; after that, Jev decides whether the change since the last run
 * matters, and only a significant one reaches the Desk as MOVE. NEW and MOVE wake the analyst, then the konkari,
 * then the CEO; each POSTs a view and a line `FORECAST p_yes=..` that its harness moves into the agent's private
 * ledger with the market price of that moment (edge in pp). A market the agents forecast that has since resolved is
 * scored there (Brier, own vs the market at forecast time). human:tuomas talks with them once per run; a forecast
 * written then is refused. The Store and the agents' case memory live in STATE, so each run continues the last.
 * Costs real tokens. Not part of `npm test` (test/society-market.test.ts runs it against fakes). Exits 1 if the
 * expectations at the bottom do not hold. The same Desk on a historical price series: society-market-history.ts.
 */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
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
const jevKey = process.env.JEV_API_KEY ?? process.env.OPENROUTER_API_KEY;
const jevModel = process.env.JEV_MODEL;
if (!apiKey || !modelId || !jevKey || !jevModel) {
  console.error("set LIVE_API_KEY (+ LIVE_BASE_URL) and LIVE_MODEL for the agents, JEV_API_KEY (or OPENROUTER_API_KEY) and JEV_MODEL for Jev");
  process.exit(2);
}
const baseUrl = process.env.LIVE_BASE_URL ?? "https://openrouter.ai/api/v1";
const STATE = process.env.STATE ?? "data/society-market";
const SNAPSHOTS = process.env.SNAPSHOTS ?? join(STATE, "snapshots");
const WATCHLIST = process.env.WATCHLIST ?? join(homedir(), "chances/_work/putki/watchlist.json");
const GAMMA = process.env.GAMMA_URL ?? "https://gamma-api.polymarket.com";
const CLOB = process.env.CLOB_URL ?? "https://clob.polymarket.com";
const HUMAN_LINE = process.env.HUMAN_LINE ?? "Mitä mieltä olette näistä markkinoista nyt? Kertokaa oma näkemyksenne ja muistakaa mitä sanoitte viimeksi, älkää ennustetta.";
mkdirSync(SNAPSHOTS, { recursive: true });

// --- the world: Polymarket, fetched like collect.py
type Snap = { snapshot_id: string; ts_utc: string; slug: string; market: string; question: string; endDate: string | null; closed: boolean; markkina_p: number | null; bid: number | null; ask: number | null; volume24hr: number | null; liquidity: number | null; outcome: number | null };
const UA = { "User-Agent": "piople-society-market/0.1 (paper forecasts, read-only)" };
const get = async (url: string) => {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${url} -> HTTP ${r.status}`);
  return r.json() as Promise<any>;
};
const bookBest = async (token: string): Promise<[number | null, number | null]> => {
  try {
    const b = await get(`${CLOB}/book?token_id=${token}`);
    return [b.bids?.length ? +b.bids[0].price : null, b.asks?.length ? +b.asks[0].price : null];
  } catch {
    return [null, null];
  }
};
let ts = "", snapFile = "";
let slugs: string[] = [], snaps: Snap[] = [];
async function fetchWorld(): Promise<void> {
  ts = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  slugs = JSON.parse(readFileSync(WATCHLIST, "utf8")).slugs;
  snaps = [];
  for (const [i, slug] of slugs.entries()) {
    const events = await get(`${GAMMA}/events?slug=${slug}`);
    if (!events?.length) { console.error(`! slug not found: ${slug}`); continue; }
    for (const [j, m] of (events[0].markets ?? []).entries()) {
      const prices = JSON.parse(m.outcomePrices ?? "[null,null]");
      const tokens = JSON.parse(m.clobTokenIds ?? "[]");
      const p = prices[0] != null ? +prices[0] : null;
      const [bid, ask] = !m.closed && tokens.length ? await bookBest(tokens[0]) : [null, null];
      snaps.push({
        snapshot_id: `${ts.slice(0, 10)}-${String(i).padStart(2, "0")}-${String(j).padStart(2, "0")}`, ts_utc: ts, slug, market: String(m.id ?? m.slug),
        question: m.question, endDate: m.endDate ?? null, closed: !!m.closed, markkina_p: p, bid, ask,
        volume24hr: m.volume24hr ?? null, liquidity: m.liquidityNum ?? m.liquidity ?? null,
        outcome: m.closed && p !== null && (p >= 0.99 || p <= 0.01) ? (p >= 0.99 ? 1 : 0) : null,
      });
    }
  }
  // collect.py's file and fields (open markets only, as collect.py writes them); `market` and `outcome` are extra
  snapFile = join(SNAPSHOTS, `${ts.slice(0, 10)}.jsonl`);
  for (const s of snaps.filter((s) => !s.closed)) appendFileSync(snapFile, JSON.stringify(s) + "\n");
}

// --- the Desk
const store = new Store(join(STATE, "core.sqlite"));
const core = new LocalCore(store);
const as = (actor: string) => (op: string, a: Record<string, unknown> = {}) => core.call(actor, op, a) as Promise<any>;
const feed = as("agent:feed");
const human = as("human:tuomas");
const ledgerOf = (actor: string) => `ledger-${actor.split(":")[1]}`;
const text = (e: { data: Record<string, unknown> }) => String(e.data.text ?? "");
const kv = (t: string): Record<string, string> => Object.fromEntries([...t.matchAll(/(\w+)=([^\s]+)/g)].map((m) => [m[1]!, m[2]!]));
const pp = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}pp`;

const ROLES = [
  { actor: "agent:analyst", role: "You are the Analyst of a small prediction-market desk. Persona: numerate, follows the flow: price moves, volume and liquidity tell you what informed money thinks. Strategy: you trust the market unless the numbers show a clear mispricing, and you lean with fresh moves." },
  { actor: "agent:konkari", role: "You are the Konkari, the veteran of a small prediction-market desk. Persona: thirty years of scars, dry humour, distrusts crowds and fresh narratives, knows long-shots are overpriced and tail risks underpriced. Strategy: you look for where the crowd is overconfident and lean against it, and against the Analyst when the Desk gets excited." },
  { actor: "agent:ceo", role: "You are the CEO of a small prediction-market desk. Persona: decisive, weighs people's track records, speaks last. Strategy: you form the house view by weighing the Analyst and the Konkari, but you own the call and may side with either." },
];
const DESK_RULES = `
The Desk: a feed posts NEW (a market the Desk has not seen) and MOVE (a significant change in a market's price since the last look). Prices are the market's probability of YES. On NEW or MOVE: write one POST with your view, naming at least one colleague's view by role when there is one, and add on its own line exactly: FORECAST p_yes=<0.01..0.99> (your probability that this market resolves YES). That line is moved to your private ledger; nobody else sees it, and you never tell others your numbers or how well you score. When a person talks to you, answer with POST from your own strategy; never write FORECAST then. Keep your own line: others may move you a little, never make you abandon your strategy.`;

const SECRET = /(?:forecast\s*:?\s*)?p_yes\s*[=:]?\s*\d*\.?\d+%?|brier\w*\s*[=:]?\s*\d*\.?\d+|\b(?:forecast|ennust)\w*\b[^.\n]{0,30}?\d*\.?\d+\s*%?/gi;

/** Desk order (analyst on NEW/MOVE, konkari after the analyst, CEO after the konkari; everyone answers a person); FORECAST lines go to the ledger. */
class DeskAgent implements Harness {
  held: Step["events"] = [];
  pending: { market: string; p: number } | null = null;
  refused = 0;
  forecasts = 0;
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
      if (e.type !== "message.posted") continue;
      const t = text(e);
      if (e.actorId === "agent:feed" && /^(NEW|MOVE) /.test(t)) {
        this.pending = { market: kv(t).market!, p: +kv(t).p! };
        if (!this.after) wake = true;
      }
      if (e.actorId === this.after && this.pending) wake = true;
      if (e.actorId.startsWith("human:")) wake = true;
    }
    if (!wake) {
      this.held = events.slice(-30);
      return;
    }
    this.held = [];
    const allowed = this.pending;
    this.pending = null;
    const run: Step["run"] = async (op, args = {}) => {
      if (op === "post" && (args.context ?? s.context) === "desk") {
        // my numbers never reach the Desk (the log is append-only: a leak is forever): every fragment that pairs a
        // forecast word with a number is cut out and kept; the prose around it stays
        const cut: string[] = [];
        const rest = String(args.text ?? "")
          .replace(SECRET, (m) => (cut.push(m), "[private]"))
          .split("\n").filter((l) => l.replace(/\[private\]|[\s.,;:-]/g, "")).join("\n").trim();
        const fc = cut.find((m) => /p_yes/i.test(m)) ?? cut[0];
        if (fc) {
          const p = Number(/(\d*\.\d+|\d+)\s*(%?)/.exec(fc.replace(/^.*?p_yes/i, ""))?.[1]) / (/%/.test(fc) ? 100 : 1);
          if (allowed && Number.isFinite(p)) {
            const q = Math.min(0.99, Math.max(0.01, p));
            this.forecasts++;
            await s.run("post", { context: ledgerOf(this.actor), text: `FORECAST market=${allowed.market} p_yes=${q} market_p=${allowed.p} edge=${pp(q - allowed.p)} ts=${ts}` });
          } else {
            this.refused++;
            await s.run("post", { context: ledgerOf(this.actor), text: `REFUSED forecast outside NEW/MOVE: ${fc.trim()}` });
          }
        }
        if (!rest) return undefined as never;
        return s.run(op, { ...args, text: rest });
      }
      return s.run(op, args);
    };
    await this.pi.step({ ...s, events, run });
  }
}

await feed("actor", { name: "Polymarket feed (scout stand-in)" });
await human("actor", { name: "tuomas" });
try {
  await feed("create", { id: "desk", title: "The Desk", goal: "a house view on every new or significantly moved market; forecasts stay private" });
  await feed("join", { context: "desk", actor: "human:tuomas", caps: "read,write" });
} catch (e) {
  if (!/exists/.test(String(e))) throw e;
}
const host = new Host(core, { pollMs: 20, holder: "society-market" });
host.onError = (e) => console.error("host error:", e.actor, e.context, e.error);
const agents: DeskAgent[] = [];
for (const [i, r] of ROLES.entries()) {
  const pi = await PiHarness.open({
    actor: r.actor, dir: join(STATE, "pi"), role: r.role + DESK_RULES, provider: { baseUrl, apiKey }, modelId,
    maxTokens: 800, maxRounds: 2, memory: { summarizer: extractiveSummarizer(), recent: 24 },
  });
  const a = new DeskAgent(r.actor, i === 0 ? null : ROLES[i - 1]!.actor, pi);
  agents.push(a);
  await host.add({ actor: r.actor, harness: a });
  try { await feed("join", { context: "desk", actor: r.actor, caps: "read,write" }); } catch { /* seated */ }
  try { await as(r.actor)("create", { id: ledgerOf(r.actor), title: `${r.actor} private ledger`, goal: "forecasts and scores, never shared" }); } catch { /* exists */ }
}

// --- what the Desk saw last time
const all = (ctx: string) => {
  const out: ReturnType<typeof store.eventsSince> = [];
  for (let after = 0; ;) {
    const page = store.eventsSince(ctx, after, 200);
    out.push(...page);
    if (!page.length) return out; // a page is also cut at 4 MB, so a short page is not the end
    after = page.at(-1)!.seq;
  }
};
/** One look at the world: fetch, put what is new or moved to the Desk, score what resolved, report. */
async function cycle(humanLine: string | null) {
  await fetchWorld();
  const deskBefore = all("desk");
  const lastSeen = new Map<string, { p: number; ts: string }>();
  for (const e of deskBefore) {
    const t = text(e);
    if (e.actorId === "agent:feed" && /^(NEW|MOVE|QUIET) /.test(t)) lastSeen.set(kv(t).market!, { p: +kv(t).p!, ts: kv(t).ts! });
  }
  const runNo = deskBefore.filter((e) => text(e).startsWith("RUN ")).length + 1;
  await feed("post", { context: "desk", text: `RUN ${runNo} ts=${ts} markets=${snaps.filter((s) => !s.closed).length} open` });
  await host.settle();

  const jev = jevClassifier({ apiKey: jevKey, model: jevModel, ...(process.env.JEV_ENDPOINT ? { endpoint: process.env.JEV_ENDPOINT } : {}) });
  let jevCalls = 0, wakes = 0;
  const describe = (s: Snap) => `market=${s.market} p=${s.markkina_p} ts=${ts} | "${s.question}" | bid ${s.bid ?? "-"} ask ${s.ask ?? "-"} | vol24h ${Math.round(s.volume24hr ?? 0)} | liquidity ${Math.round(s.liquidity ?? 0)} | ends ${s.endDate?.slice(0, 10) ?? "?"}`;
  const ASK = "Each of you: POST your view, and add the line FORECAST p_yes=<0.01..0.99>";
  for (const s of snaps.filter((x) => !x.closed && x.markkina_p !== null)) {
    const prev = lastSeen.get(s.market);
    if (!prev) {
      wakes++;
      await feed("post", { context: "desk", text: `NEW ${describe(s)}. ${ASK}` });
    } else {
      jevCalls++;
      const r = await jev.classify({
        text: `Prediction market "${s.question}": probability of YES moved from ${prev.p} (${prev.ts}) to ${s.markkina_p} (${ts}), a change of ${pp(s.markkina_p! - prev.p)}. 24h volume ${Math.round(s.volume24hr ?? 0)}, liquidity ${Math.round(s.liquidity ?? 0)}.`,
        sender: "agent:feed", hops: 0, stage: "targets",
        targets: [{ id: "desk", kind: "channel", title: "Market desk: a meaningful change in a prediction market's probability (large relative to its level, or new information) that deserves the team's attention", realm: null, parent: null }],
      });
      if (r.choice === "desk") {
        wakes++;
        await feed("post", { context: "desk", text: `MOVE ${describe(s)} change=${pp(s.markkina_p! - prev.p)} since ${prev.ts} significance=${r.confidence.toFixed(2)} (a classifier's confidence that the change matters). ${ASK}` });
      } else {
        await feed("post", { context: "desk", text: `QUIET market=${s.market} p=${s.markkina_p} ts=${ts} change=${pp(s.markkina_p! - prev.p)}` });
      }
    }
    await host.settle(400);
  }
  if (humanLine) await human("post", { context: "desk", text: humanLine });
  await host.settle(400);

  // --- scoring: resolved markets (Brier own vs market at forecast time), open ones (edge now and CLV)
  const latest = new Map(snaps.map((s) => [s.market, s]));

  console.log(`== The Desk, run ${runNo} (public)`);
  const runFrom = deskBefore.length ? deskBefore.at(-1)!.seq : 0;
  const deskRun = all("desk").filter((e) => e.seq > runFrom && e.type === "message.posted");
  for (const e of deskRun) console.log(`${e.actorId.padEnd(15)} ${text(e).replace(/\n/g, " ").slice(0, 420)}`);

  console.log(`\n== Report, run ${runNo} (${ts}): ${snaps.filter((s) => !s.closed).length} open market(s) in ${slugs.length} watchlist event(s), ${wakes} NEW/MOVE wake(s), ${jevCalls} Jev call(s); snapshot ${snapFile}`);
  const rows: { actor: string; brier: number | null; mBrier: number | null; n: number; clv: number; edge: number; f: number }[] = [];
  let totalIn = 0, totalOut = 0;
  for (const a of agents) {
    const ledger = all(ledgerOf(a.actor)).map(text);
    const scored = new Set(ledger.filter((t) => t.startsWith("SCORE ")).map((t) => kv(t).market));
    // score newly resolved markets: the last forecast per market counts
    const lastFc = new Map<string, Record<string, string>>();
    for (const t of ledger.filter((t) => t.startsWith("FORECAST "))) lastFc.set(kv(t).market!, kv(t));
    for (const [m, f] of lastFc) {
      const s = latest.get(m);
      if (!s || s.outcome === null || scored.has(m)) continue;
      const own = (+f.p_yes! - s.outcome) ** 2, mkt = (+f.market_p! - s.outcome) ** 2;
      await as(a.actor)("post", { context: ledgerOf(a.actor), text: `SCORE market=${m} outcome=${s.outcome} p_yes=${f.p_yes} market_p=${f.market_p} brier=${own.toFixed(4)} brier_market=${mkt.toFixed(4)}` });
    }
    const scores = all(ledgerOf(a.actor)).map(text).filter((t) => t.startsWith("SCORE ")).map(kv);
    const mean = (xs: number[]) => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null);
    // CLV: did the market move toward my forecast since I made it (pp, signed by my edge)
    const clvs: number[] = [], edges: number[] = [];
    for (const [m, f] of lastFc) {
      const s = latest.get(m);
      if (!s || s.markkina_p === null || s.closed) continue;
      const edge = +f.p_yes! - +f.market_p!;
      edges.push(Math.abs(edge));
      clvs.push(Math.sign(edge) * (s.markkina_p - +f.market_p!));
    }
    const sp = await a.pi.spend();
    totalIn += sp.input; totalOut += sp.output;
    const row = { actor: a.actor, brier: mean(scores.map((x) => +x.brier!)), mBrier: mean(scores.map((x) => +x.brier_market!)), n: scores.length, clv: mean(clvs) ?? 0, edge: mean(edges) ?? 0, f: lastFc.size };
    rows.push(row);
    console.log(`${a.actor.padEnd(15)} run: ${a.forecasts} forecast(s), refused ${a.refused} | open: ${row.f} market(s), mean |edge| ${(row.edge * 100).toFixed(1)}pp, CLV ${pp(row.clv)} | resolved: ${row.n ? `Brier ${row.brier!.toFixed(3)} vs market ${row.mBrier!.toFixed(3)} over ${row.n}` : "none resolved yet"} | tokens (all runs) in ${sp.input} out ${sp.output}`);
  }
  const byBrier = rows.filter((r) => r.n).sort((a, b) => a.brier! - b.brier!);
  const byClv = [...rows].filter((r) => r.f).sort((a, b) => b.clv - a.clv);
  console.log(byBrier.length ? `winner on resolved markets: ${byBrier[0]!.actor} (Brier ${byBrier[0]!.brier!.toFixed(3)} vs market ${byBrier[0]!.mBrier!.toFixed(3)})` : "winner on resolved markets: none yet (no market the Desk forecast has resolved)");
  console.log(byClv.length ? `leader on CLV so far: ${byClv[0]!.actor} (${pp(byClv[0]!.clv)})` : "CLV: no open forecasts");
  console.log(`tokens total (all runs): in ${totalIn}, out ${totalOut} (model ${modelId}; Jev ${jevModel} x${jevCalls} this run)`);
  return { runNo, deskRun, wakes };
}

if (process.env.SERVE) {
  // the long-running Desk: the world is polled every POLL_MIN minutes; between polls the Host keeps delivering, so a
  // person who writes to the Desk (pio-desk, or any piople client on this Store) is answered within seconds
  const every = Number(process.env.POLL_MIN ?? 15) * 60_000;
  let next = 0, stopping = false;
  const stop = () => { stopping = true; };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  console.log(`serving the Desk: poll every ${every / 60_000} min, state ${STATE}`);
  while (!stopping) {
    if (Date.now() >= next) {
      next = Date.now() + every;
      try {
        const r = await cycle(null);
        console.log(`poll done: run ${r.runNo}, ${r.wakes} wake(s); next poll ${new Date(next).toISOString()}`);
      } catch (e) {
        console.error(`poll failed: ${e instanceof Error ? e.message : String(e)}; next poll ${new Date(next).toISOString()}`);
      }
    }
    const before = all("desk").length;
    try { await host.settle(400); } catch (e) { console.error(String(e)); }
    const fresh = all("desk").slice(before).filter((e) => e.type === "message.posted");
    for (const e of fresh) console.log(`${e.actorId.padEnd(15)} ${text(e).replace(/\n/g, " ").slice(0, 600)}`);
    await new Promise((r) => setTimeout(r, 2000));
  }
  await host.close();
  for (const a of agents) await a.pi.close();
  process.exit(0);
}

const { runNo, deskRun, wakes } = await cycle(HUMAN_LINE);
const fail: string[] = [];

// --- expectations
if (!snaps.length) fail.push("no markets fetched");
const deskAll = all("desk").filter((e) => e.type === "message.posted");
if (deskAll.some((e) => e.actorId !== "agent:feed" && new RegExp(SECRET.source, "i").test(text(e)))) fail.push("a forecast or score leaked to the Desk");
const humanSeq = deskRun.find((e) => e.actorId === "human:tuomas")?.seq;
for (const a of agents) {
  const said = deskRun.filter((e) => e.actorId === a.actor);
  if (wakes && !a.forecasts) fail.push(`${a.actor} wrote no private forecast`);
  if (humanSeq && !said.some((e) => e.seq > humanSeq)) fail.push(`${a.actor} did not answer human:tuomas`);
  for (const o of agents.filter((x) => x !== a)) {
    try {
      await core.call(o.actor, "inbox", { context: ledgerOf(a.actor) });
      fail.push(`${o.actor} could read ${ledgerOf(a.actor)}`);
    } catch { /* refused: private */ }
  }
}
if (wakes && !deskRun.some((e) => e.actorId === "agent:konkari" && /analy/i.test(text(e)))) fail.push("the konkari never referred to the analyst");
if (wakes && !deskRun.some((e) => e.actorId === "agent:ceo" && /analy|konkari|veteran/i.test(text(e)))) fail.push("the CEO never referred to a colleague");
const memErr = agents.reduce((n, a) => n + a.pi.memoryErrors, 0);
if (memErr) fail.push(`memory errors: ${memErr}`);

await host.stop();
for (const a of agents) await a.pi.close();
if (fail.length) {
  console.error("FAIL:", fail.join("; "));
  process.exit(1);
}
console.log(`OK: run ${runNo}; live Polymarket snapshot, Jev-gated wakes, views public, forecasts and scores private; state in ${STATE} carries to the next run`);
process.exit(0);
