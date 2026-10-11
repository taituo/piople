import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {simulate} from '../src/engine.mjs';
import {synthCsv} from '../src/data.mjs';
import {openGaps,needsMarkdown,ingest,brief,universeOf,GAPS} from '../src/research-needs.mjs';
import {facts} from '../src/llm-desk.mjs';

function run(){const d=fs.mkdtempSync(path.join(os.tmpdir(),'eq-needs-')),csv=path.join(d,'p.csv'),out=path.join(d,'o');fs.writeFileSync(csv,synthCsv(30,3));simulate({csv,out,sourceType:'synthetic_demo'});return {d,out};}

test('the universe is read from the symbols; gaps are ordered by impact; every gap has a brief with the answer format',()=>{
  assert.equal(universeOf(['A.HE','B.HE']),'fi');assert.equal(universeOf(['BTC-USD','ETH-USD']),'crypto');assert.equal(universeOf(['AAPL','MSFT']),'us');
  const {out}=run(),g=openGaps(out);
  assert.equal(g.universe,'us');assert.deepEqual(g.gaps.map(x=>x.weight),[...g.gaps.map(x=>x.weight)].sort((a,b)=>b-a));
  assert.ok(!g.gaps.some(x=>x.id==='nft-market-model'),'NFT only for the crypto universe');
  for(const x of GAPS){const b=brief(x.id,'fi');assert.match(b,/Question:/);assert.match(b,/fenced JSON block/);}
  assert.match(needsMarkdown(out),/research-ingest/);
});
test('ingest files a report once, closes the gap, shows it to the Desk, and refuses unknown ids, empty and repeated files',()=>{
  const {d,out}=run(),f=path.join(d,'a.md');fs.writeFileSync(f,'# Answer\nuse X');
  assert.throws(()=>ingest({out,id:'nope',file:f}),/Unknown research need/);
  const dest=ingest({out,id:'data-licence',file:f});assert.match(fs.readFileSync(dest,'utf8'),/^<!-- research:data-licence .*sha256:/);
  assert.ok(openGaps(out).gaps.find(x=>x.id==='data-licence').done);
  assert.throws(()=>ingest({out,id:'data-licence',file:f}),/already filed/);
  fs.writeFileSync(f,'  ');assert.throws(()=>ingest({out,id:'benchmarks',file:f}),/empty/);
  const fa=JSON.parse(facts(out)).researchNeeds;assert.equal(fa.find(x=>x.id==='data-licence').filed,true);assert.equal(fa.find(x=>x.id==='benchmarks').filed,false);
});
