#!/usr/bin/env node
/* Real daily bars -> the pack's CSV (date,symbol,open,high,low,close,volume).
 *   node scripts/fetch-yahoo.mjs --out prices.csv [--symbols AAPL,MSFT,...] [--range 2y]
 * Yahoo's chart API: OHLC are split-adjusted, NOT dividend-adjusted, so a finished day is never rewritten by a
 * dividend (the ledger refuses history that changes). Only dates where every symbol has a bar are kept, and
 * today's unfinished bar is dropped. Unofficial endpoint, personal research use; check Yahoo's terms for more. */
import fs from 'node:fs';
const argv = process.argv.slice(2), a = {};
for (let i = 0; i < argv.length; i += 2) a[argv[i].slice(2)] = argv[i + 1];
// Universes are separate paper worlds: one calendar, one currency each (the ledger needs every symbol on every date).
const PRESETS = {
  us: 'AAPL,MSFT,NVDA,AMZN,GOOGL,META,JPM,XOM,JNJ,KO',
  fi: 'NOKIA.HE,SAMPO.HE,KNEBV.HE,NESTE.HE,UPM.HE,FORTUM.HE,ELISA.HE,STERV.HE,WRT1V.HE,NDA-FI.HE',   // Nasdaq Helsinki, EUR
  crypto: 'BTC-USD,ETH-USD,SOL-USD,XRP-USD,ADA-USD,DOGE-USD,LINK-USD,AVAX-USD',                      // 7 days a week: run with --periods-per-year 365
};
const symbols = (a.symbols ?? PRESETS[a.preset ?? 'us'] ?? (() => { throw new Error('preset: ' + Object.keys(PRESETS)) })()).split(',');
const range = a.range ?? '2y', out = a.out;
if (!out) { console.error('usage: fetch-yahoo.mjs --out prices.csv [--preset us|fi|crypto] [--symbols A,B] [--range 2y]'); process.exit(2); }
const today = new Date().toISOString().slice(0, 10);
const bySymbol = {};
for (const s of symbols) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(s)}?range=${range}&interval=1d`, { headers: { 'user-agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${s}: HTTP ${r.status}`);
  const res = (await r.json()).chart?.result?.[0];
  if (!res) throw new Error(`${s}: no chart result`);
  const q = res.indicators.quote[0], m = new Map();
  res.timestamp.forEach((t, i) => {
    const date = new Date(t * 1000).toISOString().slice(0, 10);   // US session opens 13:30 UTC: the UTC date is the session date
    const row = [q.open[i], q.high[i], q.low[i], q.close[i], q.volume[i]];
    if (date < today && row.every((x) => Number.isFinite(x) && x >= 0) && row[0] > 0 && row[2] > 0 && row[3] > 0)
      m.set(date, [row[0], Math.max(...row.slice(0, 4)), Math.min(row[0], row[1], row[2], row[3]), row[3], Math.round(row[4])].map((x, k) => k === 4 ? x : +x.toFixed(4)));
  });
  bySymbol[s] = m;
}
const dates = [...bySymbol[symbols[0]].keys()].filter((d) => symbols.every((s) => bySymbol[s].has(d))).sort();
const lines = ['date,symbol,open,high,low,close,volume'];
for (const d of dates) for (const s of [...symbols].sort()) lines.push([d, s, ...bySymbol[s].get(d)].join(','));
const tmp = out + '.tmp';
fs.writeFileSync(tmp, lines.join('\n') + '\n'); fs.renameSync(tmp, out);
console.log(`${dates.length} days ${dates[0]}..${dates.at(-1)}, ${symbols.length} symbols -> ${out}`);
