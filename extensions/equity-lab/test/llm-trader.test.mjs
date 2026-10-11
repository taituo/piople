import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {simulate,readLedger} from '../src/engine.mjs';
import {readBars,synthCsv} from '../src/data.mjs';
import {blindView,blindName,parseDecision,ensureDecision,loadDecisions} from '../src/llm-trader.mjs';
import {ungrounded} from '../src/llm-desk.mjs';

const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'eq-trader-'));
const csvIn=(d,n=80)=>{const f=path.join(d,'p.csv');fs.writeFileSync(f,synthCsv(n,7));return f;};

test('the blind view hides tickers and dates and rebases to 100',()=>{
  const {bars,symbols}=readBars(csvIn(temp()));
  const {view,names}=blindView({bars,symbols,account:{cash:100000,positions:{},pending:{}}});
  const s=JSON.stringify(view);
  assert.ok(!/SYN_|20\d\d-/.test(s));
  assert.equal(Object.keys(view.closesRebasedTo100).length,symbols.length);
  for(const v of Object.values(view.closesRebasedTo100)){assert.equal(v[0],100);assert.equal(v.length,60);}
  assert.equal(view.cashWeight,1);assert.deepEqual(Object.keys(names).sort(),[...symbols].sort());
});
test('parseDecision is strict: bad shape, unknown name, over a cap, over the total -> hold with a reason',()=>{
  const names=blindName(['A','B','C','D']),[a,b,c]=['A','B','C'].map(s=>names[s]);
  assert.deepEqual(parseDecision(`ok {"weights":{"${a}":0.3,"${b}":0.2},"rationale":"x"}`,names).weights,{A:0.3,B:0.2});
  for(const bad of ['nonsense','{"weights":[1]}','{"weights":{"S99":0.1}}',`{"weights":{"${a}":0.5}}`,`{"weights":{"${a}":-0.1}}`,`{"weights":{"${a}":0.4,"${b}":0.4,"${c}":0.4}}`,`{"weights":{"${a}":"0.2"}}`]){
    const r=parseDecision(bad,names);assert.equal(r.weights,null,bad);assert.ok(r.reason);
  }
});
test('no decision = hold; a decision executes at the next open through the same broker; benchmark no longer churns',()=>{
  const d=temp(),csv=csvIn(d),{bars}=readBars(csv),dec=bars.at(-3).date;
  const rep=simulate({csv,out:path.join(d,'o'),sourceType:'synthetic_demo',external:{[dec]:{SYN_A:0.3,SYN_B:0.3}}});
  const days=readLedger(path.join(d,'o','audit.jsonl')).slice(1);
  const mine=days.map(x=>x.agents.find(a=>a.id==='llm_trader'));
  assert.ok(mine.slice(0,-3).every(a=>a.fills.length===0&&a.targetWeights===null&&a.account.cash===100000));
  assert.deepEqual(mine.at(-3).targetWeights,{SYN_A:0.3,SYN_B:0.3});
  assert.equal(mine.at(-3).fills.length,0,'decided after the close, no fill the same day');
  assert.ok(mine.at(-2).fills.length>=2&&mine.at(-2).fills.every(f=>f.side==='buy'));
  assert.equal(mine.at(-1).fills.length,0,'held: no orders without a new decision');
  const ew=rep.scoreboard.find(x=>x.id==='equal_weight');assert.ok(ew.tradeCount<40,`equal_weight traded ${ew.tradeCount} times`);
});
test('ensureDecision asks once per close, writes once, and a model refusal is a recorded hold',async()=>{
  const d=temp(),csv=csvIn(d),dir=path.join(d,'dec');let calls=0;
  const fetchImpl=async()=>{calls++;return {ok:true,status:200,json:async()=>({choices:[{message:{content:'{"weights":{"S1":0.9},"rationale":"all in"}'}}]})};};
  const llm={baseUrl:'http://x',apiKey:'k',model:'m'};
  const r=await ensureDecision({csv,out:path.join(d,'o'),dir,llm,fetchImpl});
  assert.equal(r.weights,null);assert.match(r.reason,/out of range/);
  assert.equal(await ensureDecision({csv,out:path.join(d,'o'),dir,llm,fetchImpl}),null);assert.equal(calls,1);
  assert.deepEqual(loadDecisions(dir),{});
  await assert.rejects(ensureDecision({csv,out:path.join(d,'o'),dir:path.join(d,'dec2'),llm,fetchImpl:async()=>({ok:false,status:503})}),/503/);
});
test('ungrounded numbers in the Desk answer are found; rounded and listed ones are not',()=>{
  const f=JSON.stringify({returnPct:56.84,fees:806.1,period:'2024-10-10'});
  assert.deepEqual(ungrounded('Tuotto 56,84 % (noin 57), kulut 806 $, 1. sija, 2024-10-10',f),[]);
  assert.deepEqual(ungrounded('Tuotto oli 71,2 % ja kulut 9 999 $',f),['71,2','9 999']);
});

test('Jev gate: the first decision is always made; a quiet session is a recorded hold without a model call; a gate that fails asks',async()=>{
  const d=temp(),csv=csvIn(d),dir=path.join(d,'dec');let calls=0;
  const fetchImpl=async()=>{calls++;return {ok:true,status:200,json:async()=>({choices:[{message:{content:'{"weights":{"S1":0.2},"rationale":"r"}'}}]})};};
  const llm={baseUrl:'http://x',apiKey:'k',model:'m'};let gateCalls=0;
  const quiet=async({text})=>{gateCalls++;assert.match(text,/anonymous stocks/);assert.ok(!/SYN_/.test(text));return {consult:false,reason:'jev choice=none'};};
  const first=await ensureDecision({csv,out:path.join(d,'o'),dir,llm,fetchImpl,gate:quiet});
  assert.ok(first.weights&&calls===1&&gateCalls===0,'first decision is never gated');
  // a later close: new CSV with one more day
  fs.writeFileSync(csv,synthCsv(81,7));
  const held=await ensureDecision({csv,out:path.join(d,'o'),dir,llm,fetchImpl,gate:quiet});
  assert.equal(held.weights,null);assert.match(held.reason,/quiet session/);assert.equal(calls,1);assert.equal(gateCalls,1);
  fs.writeFileSync(csv,synthCsv(82,7));
  const asked=await ensureDecision({csv,out:path.join(d,'o'),dir,llm,fetchImpl,gate:async()=>{throw new Error('down');}});
  assert.ok(asked.weights&&calls===2&&/gate failed/.test(asked.gate.reason));
});

test('a weight in FACTS as 0.25 may be said as 25 %',()=>{
  assert.deepEqual(ungrounded('Painot: 25 % ja 40 %','{"w":{"a":0.25,"b":0.4}}'),[]);
});
