import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeModel, lastUser } from "./fake-model.ts";
import { fakeJev, answerFor } from "./fake-jev.ts";

/**
 * The plumbing of scripts/society-market.ts against a fake Polymarket (Gamma + CLOB), a fake model and a fake Jev:
 * NEW wakes the Desk, a resolved market is scored privately, a move only reaches the Desk through Jev, a person is
 * answered but cannot trigger a forecast, forecasts that do not follow the format still never reach the Desk, and the
 * second run continues the first (snapshots, Desk, case memory).
 */
const run = (env: Record<string, string>) =>
  new Promise<{ code: number; out: string }>((resolve) => {
    const p = spawn(process.execPath, ["scripts/society-market.ts"], { env: { ...process.env, ...env } });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ code: code ?? 1, out }));
  });

test("society-market: live-shaped Polymarket data wakes the Desk; forecasts private; scored on resolution; state carries over", async () => {
  const dir = mkdtempSync(join(tmpdir(), "piople-pm-"));
  const watchlist = join(dir, "watchlist.json");
  writeFileSync(watchlist, JSON.stringify({ slugs: ["xi-out", "btc-day"] }));
  // world state per run: run 1 both open; run 2 xi moved, btc resolved YES
  let phase = 1;
  const market = (id: string, q: string, p: number, closed = false) => ({ id, question: q, outcomePrices: JSON.stringify([String(p), String(1 - p)]), clobTokenIds: JSON.stringify([`tok-${id}`]), closed, endDate: "2027-01-01T00:00:00Z", volume24hr: 1000, liquidityNum: 5000 });
  const pm = http.createServer((req, res) => {
    const u = new URL(req.url!, "http://x");
    res.writeHead(200, { "content-type": "application/json" });
    if (u.pathname === "/book") return void res.end(JSON.stringify({ bids: [{ price: "0.02" }], asks: [{ price: "0.04" }] }));
    const slug = u.searchParams.get("slug");
    if (slug === "xi-out") return void res.end(JSON.stringify([{ markets: [market("m-xi", "Xi out before 2027?", phase === 1 ? 0.03 : 0.12)] }]));
    if (slug === "btc-day") return void res.end(JSON.stringify([{ markets: [phase === 1 ? market("m-btc", "BTC above 60k on Oct 12?", 0.6) : market("m-btc", "BTC above 60k on Oct 12?", 1, true)] }]));
    res.end("[]");
  });
  await new Promise<void>((r) => pm.listen(0, "127.0.0.1", r));
  const pmUrl = `http://127.0.0.1:${(pm.address() as { port: number }).port}`;

  const model = await fakeModel((m) => {
    const sys = JSON.stringify(m[0]?.content ?? "");
    const who = sys.includes("Konkari, the veteran") ? "konkari" : sys.includes("CEO of") ? "ceo" : "analyst";
    const posts = lastUser(m).split("\n").filter((l) => l.includes("message.posted"));
    const u = posts.filter((l) => /human:tuomas|NEW |MOVE /.test(l)).at(-1) ?? "";
    if (u.includes("human:tuomas")) return `POST: ${who} here, answering tuomas from my strategy.\nI will not give a forecast now.\nFORECAST p_yes=0.9`;
    if (!/NEW |MOVE /.test(u)) return "NOOP";
    const view = who === "analyst" ? "flow says the market is right" : who === "konkari" ? "the analyst trusts the crowd too much" : "weighing the analyst and the konkari";
    const p = who === "analyst" ? 0.5 : who === "konkari" ? 0.2 : 0.35;
    // the CEO writes its number sloppily: it must still never reach the Desk
    return who === "ceo" ? `POST: ${view}\nmy forecast, p_yes: ${p}` : `POST: ${view}\nFORECAST p_yes=${p}`;
  });
  const jev = await fakeJev((body) => answerFor(body, /0\.12/.test(body.state.message) ? "desk" : "__none__"));
  const env = { LIVE_API_KEY: "k", LIVE_MODEL: "fake", JEV_API_KEY: "j", JEV_MODEL: "fake-jev", LIVE_BASE_URL: model.baseUrl, JEV_ENDPOINT: jev.url, GAMMA_URL: pmUrl, CLOB_URL: pmUrl, WATCHLIST: watchlist, STATE: join(dir, "state") };
  try {
    const first = await run(env);
    assert.equal(first.code, 0, first.out);
    assert.match(first.out, /OK: run 1/);
    assert.match(first.out, /2 NEW\/MOVE wake\(s\), 0 Jev call/);
    assert.match(first.out, /agent:ceo +run: 2 forecast\(s\)/, "the CEO's sloppy forecast lines still reached its ledger");
    assert.match(first.out, /refused 1/);
    assert.match(first.out, /I will not give a forecast now/, "a line that only mentions forecasting stays on the Desk");
    phase = 2;
    const seen = model.requests.length;
    const second = await run(env);
    assert.equal(second.code, 0, second.out);
    assert.match(second.out, /OK: run 2/);
    assert.match(second.out, /MOVE market=m-xi p=0\.12/);
    assert.match(second.out, /agent:konkari .*Brier 0\.640 vs market 0\.160 over 1/, "btc resolved YES: konkari 0.2 vs market 0.6");
    assert.match(second.out, /winner on resolved markets: agent:analyst/);
    const later = model.requests.slice(seen).map((x) => JSON.stringify(x)).join("\n");
    assert.match(later, /Case memory[\s\S]*RUN 1/, "the second run's prompts carry the first run through case memory");
    const snapDir = join(dir, "state", "snapshots");
    const lines = readdirSync(snapDir).flatMap((f) => readFileSync(join(snapDir, f), "utf8").trim().split("\n"));
    assert.equal(lines.length, 3, "two open markets in run 1, one in run 2");
    assert.deepEqual(Object.keys(JSON.parse(lines[0]!)).slice(0, 4), ["snapshot_id", "ts_utc", "slug", "market"]);
  } finally {
    await model.close();
    await jev.close();
    await new Promise((r) => pm.close(r));
  }
});
