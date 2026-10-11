import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {synthCsv} from '../src/data.mjs';
import {simulate,readLedger,verify} from '../src/engine.mjs';
import {STRATEGIES} from '../src/strategies.mjs';
import {answer} from '../src/conversation.mjs';

const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'piople-equity-test-'));
const put=(dir,body)=>{const file=path.join(dir,'data.csv');fs.writeFileSync(file,body);return file;};

test('separate audited portfolios, consistent long-only accounting',()=>{
 const d=temp(),o=path.join(d,'results'),csv=put(d,synthCsv(100,1));
 const report=simulate({csv,out:o,sourceType:'synthetic_demo'});
 assert.equal(report.scoreboard.length,STRATEGIES.length);
 assert.deepEqual(new Set(report.scoreboard.map(x=>x.id)),new Set(STRATEGIES.map(x=>x.id)));
 const events=readLedger(path.join(o,'audit.jsonl'));
 assert.equal(events.length,101);
 for(const day of events.slice(1)){
   assert.equal(day.agents.length,STRATEGIES.length);
   for(const a of day.agents){
     assert.ok(a.account.cash>=-1e-6,`${a.id} cash`);
     assert.ok(Object.values(a.account.positions).every(x=>Number.isInteger(x)&&x>=0));
     assert.ok(Object.values(a.targetWeights||{}).reduce((s,x)=>s+x,0)<=1+1e-9);
     assert.ok(Object.values(a.targetWeights||{}).every(x=>x<=0.4));
     assert.ok(a.fills.every(f=>f.quantity>0 && Number.isInteger(f.quantity)));
   }
 }
 assert.equal(report.scoreboard.find(x=>x.id==='cash').returnPct,0);
 assert.ok(/paperisalkkujen/i.test(answer('mikä tuotto?',o)));
 assert.equal(verify({out:o,csv}).verifiedDays,100);
});

test('future close never changes current open fills',()=>{
 const d=temp(),src=synthCsv(75,10).trim().split('\n');
 const csvA=put(d,src.join('\n')+'\n');
 const a=simulate({csv:csvA,out:path.join(d,'A'),sourceType:'synthetic_demo'});
 const modified=[...src];const lastDate=modified.at(-1).split(',')[0];
 for(let i=modified.length-1;i>0&&modified[i].startsWith(lastDate+',');i--){
   const x=modified[i].split(',');if(x[1]!=='SYN_A')continue;
   x[5]=(Number(x[5])*1.07).toFixed(5);x[3]=(Math.max(Number(x[3]),Number(x[5]))*1.001).toFixed(5);modified[i]=x.join(',');
 }
 const csvB=path.join(d,'different.csv');fs.writeFileSync(csvB,modified.join('\n')+'\n');
 const b=simulate({csv:csvB,out:path.join(d,'B'),sourceType:'synthetic_demo'});
 const lastA=readLedger(path.join(d,'A','audit.jsonl')).at(-1);
 const lastB=readLedger(path.join(d,'B','audit.jsonl')).at(-1);
 assert.deepEqual(lastA.agents.map(x=>x.fills),lastB.agents.map(x=>x.fills));
 assert.notEqual(lastA.agents.find(x=>x.id==='equal_weight').nav,lastB.agents.find(x=>x.id==='equal_weight').nav);
});

test('append new dates without rewriting history; same final outcome as full run',()=>{
 const d=temp();const all=synthCsv(165,33).trimEnd().split('\n');
 const early=put(d,all.slice(0,1+100*5).join('\n')+'\n');
 const out=path.join(d,'resumed');simulate({csv:early,out,sourceType:'synthetic_demo'});
 const first100=fs.readFileSync(path.join(out,'audit.jsonl'),'utf8');
 const full=path.join(d,'full.csv');fs.writeFileSync(full,all.join('\n')+'\n');
 const resumed=simulate({csv:full,out,sourceType:'synthetic_demo'});
 assert.ok(fs.readFileSync(path.join(out,'audit.jsonl'),'utf8').startsWith(first100));
 const uninterrupted=simulate({csv:full,out:path.join(d,'fresh'),sourceType:'synthetic_demo'});
 assert.deepEqual(resumed.scoreboard,uninterrupted.scoreboard);
 assert.equal(resumed.ledgerTailHash,uninterrupted.ledgerTailHash);
 const before=fs.readFileSync(path.join(out,'audit.jsonl'),'utf8');
 simulate({csv:full,out,sourceType:'synthetic_demo'});
 assert.equal(before,fs.readFileSync(path.join(out,'audit.jsonl'),'utf8'));
});

test('detect tampering with an existing ledger line',()=>{
 const d=temp(),out=path.join(d,'results');simulate({csv:put(d,synthCsv(15)),out});
 const file=path.join(out,'audit.jsonl');const text=fs.readFileSync(file,'utf8');
 fs.writeFileSync(file,text.replace('"closingNav"','"CLOSINGnav"').replace('"cash"','"CASH"'));
 assert.throws(()=>readLedger(file),/integrity check/);
});

test('reject historical price edits on resume',()=>{
 const d=temp(),out=path.join(d,'results'),orig=synthCsv(15);
 const csv=put(d,orig);simulate({csv,out});
 const rows=orig.trim().split('\n');const row=rows[1].split(',');row[5]=(Number(row[5])*1.01).toFixed(5);row[3]=(Math.max(Number(row[3]),Number(row[5]))*1.001).toFixed(5);rows[1]=row.join(',');fs.writeFileSync(csv,rows.join('\n')+'\n');
 assert.throws(()=>simulate({csv,out}),/mismatch|changed/);
});
