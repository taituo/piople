import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {loadReport,readLedger} from './engine.mjs';

/** The lab knows what it cannot do. Each gap is a question the code itself cannot answer (licences, corporate actions,
 * fundamentals, costs, how long a live record must be before it means anything). `needs` lists the open ones, in the order
 * they would change the results most, with a brief ready to paste into a Deep Research tool; `research-ingest` files the
 * finished report under <out>/research/<gap>.md, which closes the gap and makes it visible to the Desk. */
export const universeOf=(symbols)=>symbols.every(s=>s.endsWith('.HE'))?'fi':symbols.every(s=>s.endsWith('-USD'))?'crypto':'us';
const U={
  fi:{name:'Nasdaq Helsinki (Finnish large caps, EUR)',venue:'Nasdaq Helsinki',ccy:'EUR',tax:'Finnish retail investor (osakesäästötili and regular account)'},
  us:{name:'US large caps (NYSE/Nasdaq, USD)',venue:'NYSE/Nasdaq',ccy:'USD',tax:'a Finnish resident buying US shares'},
  crypto:{name:'major crypto assets (24/7, USD pairs)',venue:'centralised exchanges',ccy:'USD',tax:'a Finnish resident (Vero.fi virtual currency guidance)'},
};
const FORMAT=`Format of the answer (it will be filed and read by a program and a person):
1. "Summary": at most 10 lines with the decision-relevant conclusion.
2. "Sources": a table: name | URL | licence/terms (can it be used for a personal automated research project? redistribution?) | update frequency | cost | last checked date.
3. "Numbers": every figure with its source and date; mark estimates as estimates.
4. "Uncertainties and conflicts between sources".
5. "Recommendation": the concrete choice for a small open-source paper-trading lab, and what to do first.
6. A final fenced JSON block with the machine-readable core of the answer.
Cite primary sources (exchange, regulator, data vendor terms) over blogs. Do not give investment advice.`;
export const GAPS=[
  {id:'data-licence',weight:100,title:'Price data sources and their licences',why:'All prices come from an unofficial Yahoo endpoint. Its terms may forbid automated or wider use, and its quality is unaudited.',
    ask:(u)=>`Which data sources can legally and practically supply daily OHLCV for ${U[u].name} to a small open-source paper-trading project that runs automatically and may publish results? Compare official sources (${U[u].venue} / exchange data, regulators), free APIs and low-cost vendors on licence terms, history depth, adjustments (splits, dividends), delisted securities, latency, rate limits and price. State clearly whether the unofficial Yahoo chart endpoint is acceptable and what the realistic alternatives are.`},
  {id:'corporate-actions',weight:90,title:'Dividends, splits and delisted companies',why:'The engine uses split-adjusted prices without dividends and only companies that exist today (survivorship), which inflates every backtest.',
    ask:(u)=>`For ${U[u].name}, how large is the distortion from ignoring dividends and from survivorship bias (only today\'s constituents) over 2015-2026? Give published estimates, and describe the cheapest correct way to include total return and delisted securities (data fields, vendors, point-in-time constituent lists) for this universe.`},
  {id:'costs-and-frictions',weight:80,title:'Realistic trading costs and frictions',why:'Fees are a flat 10 bps plus 5 bps slippage and a 1% volume cap for every market; real costs differ by venue, size and asset.',
    ask:(u)=>`What are realistic all-in trading costs for a small retail account in ${U[u].name}: broker commissions (name the real brokers a Finnish resident can use and their price lists), spreads, market impact for position sizes of 1,000-50,000 ${U[u].ccy}, financial transaction taxes or stamp duties, FX costs, and how they vary with liquidity. Give ranges in basis points per side, with sources, and a recommended default for a simulator.`},
  {id:'calendar-and-hours',weight:60,title:'Trading calendar, holidays and sessions',why:'Bars are aligned only by date; the lab does not know holidays, half days, auctions or the exact time a close is final.',
    ask:(u)=>`For ${U[u].name}: trading hours, opening/closing auctions, holidays and half-days for 2025-2027, when the official closing price is final, and how to build a correct calendar programmatically from an authoritative source.`},
  {id:'evaluation-method',weight:95,title:'How long a live record must be to mean anything',why:'The LLM trader and the rules are compared on a handful of live days; there is no stated sample size or significance method.',
    ask:()=>`What is the proper statistical method to decide whether a trading strategy (including an LLM-driven one) has real skill versus an equal-weight benchmark, given daily returns? Cover required track-record length for a given Sharpe difference, deflated Sharpe ratio, multiple-testing correction when ten or more strategies are compared, bootstrap tests, walk-forward and combinatorial purged cross-validation. Give formulas, worked numbers for a 1.0 vs 1.5 Sharpe difference, and a minimal checklist implementable in about 200 lines of JavaScript.`},
  {id:'llm-contamination',weight:85,title:'Language-model leakage in market backtests',why:'A model trained on the real tape can recall outcomes. The trader sees anonymised, rebased series; is that enough?',
    ask:()=>`What does the research literature (2023-2026) say about look-ahead bias and memorisation when language models are used for trading or forecasting, and which mitigations are proven: anonymisation, rebasing, date shifting, post-cutoff-only evaluation, synthetic series? How strong is the evidence that anonymising tickers and dates prevents recall, and what residual risks remain? Give papers with links.`},
  {id:'fundamentals-news',weight:55,title:'Fundamentals, news and disclosures as inputs',why:'No agent sees earnings, news or exchange releases; every decision rests on prices alone.',
    ask:(u)=>`For ${U[u].name}, which sources provide point-in-time fundamentals, company announcements/exchange releases and news with usable licences and APIs, and what is the evidence that adding them to model-driven strategies improves out-of-sample results? Include how to avoid look-ahead (restated financials, publication timestamps).`},
  {id:'benchmarks',weight:50,title:'Proper benchmarks and reference portfolios',why:'The benchmark is an equal-weight basket of the same ten names; it is not an investable index.',
    ask:(u)=>`For ${U[u].name}, which investable benchmarks (indices, ETFs, total-return versions) should a paper strategy be compared against, how do they differ in construction and cost, and where can their daily history be obtained under what terms?`},
  {id:'regulation-tax',weight:40,title:'Regulation and tax boundaries',why:'Today everything is paper and no advice is given; the boundary to publishing results or later using real money is undefined.',
    ask:(u)=>`For ${U[u].tax}: when does publishing model-generated portfolio results or letting people follow them become regulated investment advice or a financial service in Finland/EU (MiFID II, FIN-FSA guidance)? Summarise the tax treatment of gains for the asset type and what records are needed. Mark what is not legal advice and what requires a lawyer.`},
  {id:'nft-market-model',weight:20,only:['crypto'],title:'A realistic NFT paper-trading model',why:'NFTs have floor prices, not OHLCV; liquidity, wash trading and fees break the current broker.',
    ask:()=>`How should a paper-trading simulator model NFT markets realistically? Cover data sources (Reservoir, OpenSea, Blur, others: terms, rate limits, cost), floor vs. trait-adjusted prices, listing/offer mechanics, marketplace fees and creator royalties, wash-trading detection, liquidity measures, the time and price to actually exit a position, and academic or industry evidence on return and risk of NFT collections. Recommend a minimal broker model with parameters.`},
];

const exists=(out,id)=>fs.existsSync(path.join(out,'research',`${id}.md`));
export function openGaps(out){
  const ledger=readLedger(path.join(out,'audit.jsonl')),symbols=ledger[0].symbols,u=universeOf(symbols),report=loadReport(out);
  return {universe:u,symbols,period:report.dates,sourceType:report.sourceType,
    gaps:GAPS.filter(g=>!g.only||g.only.includes(u)).map(g=>({id:g.id,title:g.title,why:g.why,weight:g.weight,done:exists(out,g.id)})).sort((a,b)=>b.weight-a.weight)};
}
export function brief(id,universe){
  const g=GAPS.find(x=>x.id===id);if(!g)throw new Error(`Unknown research need ${id}`);
  return `# Deep Research brief: ${g.title}\nContext: an open-source paper-trading lab (rule-based strategies plus a language-model trader, real daily prices, no live orders) for ${U[universe]?.name}.\nWhy this matters: ${g.why}\n\nQuestion:\n${g.ask(universe)}\n\n${FORMAT}\n`;
}
export function needsMarkdown(out){
  const {universe,symbols,period,sourceType,gaps}=openGaps(out),open=gaps.filter(g=>!g.done);
  return `# Research needs: ${universe} (${symbols.length} symbols, ${period?.first}…${period?.last}, ${sourceType})\n\n${open.length} open, ${gaps.length-open.length} filed. Highest impact first. Paste each brief into a Deep Research tool, then file the answer:\n\`node src/cli.mjs research-ingest --out <out> --id <id> --file answer.md\`\n\n${gaps.map((g,i)=>`${i+1}. [${g.done?'x':' '}] **${g.id}**: ${g.title}. ${g.why}`).join('\n')}\n\n---\n\n${open.map(g=>brief(g.id,universe)).join('\n---\n\n')}`;
}
/** File a finished research report. Size-capped, id checked against the catalogue, never overwrites. */
export function ingest({out,id,file}){
  const {universe,gaps}=openGaps(out);
  if(!gaps.some(g=>g.id===id))throw new Error(`Unknown research need ${id}; known: ${gaps.map(g=>g.id).join(', ')}`);
  const body=fs.readFileSync(file,'utf8');
  if(!body.trim())throw new Error('Research file is empty');
  if(Buffer.byteLength(body)>300_000)throw new Error('Research file over 300 kB; file a summary');
  const dir=path.join(out,'research'),dest=path.join(dir,`${id}.md`);
  if(fs.existsSync(dest))throw new Error(`${id} is already filed; use a new id or remove ${dest} on purpose`);
  fs.mkdirSync(dir,{recursive:true});
  const head=`<!-- research:${id} universe:${universe} filed:${new Date().toISOString()} sha256:${createHash('sha256').update(body).digest('hex')} -->\n`;
  fs.writeFileSync(dest,head+body,{flag:'wx'});
  return dest;
}
