import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakeModel, lastUser } from "./fake-model.ts";
import { fakeJev, answerFor } from "./fake-jev.ts";

/**
 * The plumbing of scripts/society-market-history.ts, against a fake model and a fake Jev: who wakes, where forecasts go,
 * that a person is answered but cannot trigger a forecast, and that a second run continues the Desk with memory.
 */
const run = (env: Record<string, string>) =>
  new Promise<{ code: number; out: string }>((resolve) => {
    const p = spawn(process.execPath, ["scripts/society-market-history.ts"], { env: { ...process.env, ...env } });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ code: code ?? 1, out }));
  });

test("society-market: Jev-filtered moves wake the Desk in order, forecasts stay private, the state carries over", async () => {
  const dir = mkdtempSync(join(tmpdir(), "piople-market-"));
  const prices = join(dir, "prices.csv");
  const rows = ["Date,Open,High,Low,Close,Adj Close,Volume"];
  for (let i = 0; i < 60; i++) rows.push(`2014-01-${String(i + 1).padStart(2, "0")},0,0,0,${(100 + 5 * Math.sin(i)).toFixed(2)},0,0`);
  writeFileSync(prices, rows.join("\n"));
  const model = await fakeModel((m) => {
    const sys = JSON.stringify(m[0]?.content ?? "");
    const who = sys.includes("Konkari, the veteran") ? "konkari" : sys.includes("CEO of") ? "ceo" : "analyst";
    const posts = lastUser(m).split("\n").filter((l) => l.includes("message.posted"));
    const u = posts.filter((l) => /human:tuomas|MOVE /.test(l)).at(-1) ?? "";
    if (u.includes("human:tuomas")) return `POST: ${who} here, answering tuomas from my strategy.\nFORECAST p_up=0.9`;
    if (!u.includes("MOVE ")) return "NOOP";
    const view = who === "analyst" ? "momentum says up" : who === "konkari" ? "the analyst is too excited, I fade it" : "weighing the analyst and the konkari, house view is neutral";
    const p = who === "analyst" ? 0.7 : who === "konkari" ? 0.35 : 0.5;
    return `POST: ${view}\nFORECAST p_up=${p}`;
  });
  // every third day is significant
  const jev = await fakeJev((body, n) => answerFor(body, n % 3 === 0 ? "desk" : "__none__"));
  const env = { OPENROUTER_API_KEY: "k", LIVE_MODEL: "fake", JEV_MODEL: "fake-jev", LIVE_BASE_URL: model.baseUrl, JEV_ENDPOINT: jev.url, STATE: join(dir, "state"), PRICES: prices, DAYS: "9" };
  try {
    const first = await run(env);
    assert.equal(first.code, 0, first.out);
    assert.match(first.out, /OK: run 1/);
    assert.match(first.out, /refused 1/, "the forecast written to the human was refused");
    assert.match(first.out, /winner so far: agent:/);
    const seen = model.requests.length;
    const second = await run(env);
    assert.equal(second.code, 0, second.out);
    assert.match(second.out, /OK: run 2/);
    assert.match(second.out, /== The Desk, run 2[\s\S]*RUN 2 from=2014-01-31/, "the second run continued after the first");
    const later = model.requests.slice(seen).map((m) => JSON.stringify(m)).join("\n");
    assert.match(later, /Case memory[\s\S]*RUN 1/, "the second run's prompts carry the first run through case memory");
  } finally {
    await model.close();
    await jev.close();
  }
});
