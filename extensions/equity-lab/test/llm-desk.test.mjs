import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {simulate} from '../src/engine.mjs';
import {synthCsv} from '../src/data.mjs';
import {facts,makeLlmDeskHarness} from '../src/llm-desk.mjs';
import {PIOPLE_EQUITY_IDS} from '../src/piople-sync.mjs';

function run(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'eq-llm-')),csv=path.join(dir,'p.csv'),out=path.join(dir,'o');fs.writeFileSync(csv,synthCsv(40,9));simulate({csv,out,sourceType:'synthetic_demo'});return out;}
const step=(text,posted)=>({context:PIOPLE_EQUITY_IDS.deskContext,events:[{type:'message.posted',actorId:'human:me',data:{text}}],run:async(op,a)=>posted.push(a.text)});
const reply=(status,body)=>async()=>({ok:status<400,status,json:async()=>body});
const mk=(out,fetchImpl)=>makeLlmDeskHarness({out,baseUrl:'http://x/v1',apiKey:'k',model:'m',fetchImpl});

test('facts carry the scoreboard and the latest day, nothing else',()=>{
  const f=JSON.parse(facts(run()));
  assert.equal(f.sourceType,'synthetic_demo');assert.equal(f.scoreboard.length,11);assert.equal(f.latestDay.agents.length,11);
});
test('the model answer is posted; the prompt carries the facts and the question',async()=>{
  const out=run(),posted=[],seen=[];
  const h=mk(out,async(url,init)=>{seen.push(JSON.parse(init.body));return reply(200,{choices:[{message:{content:'Paras on equal_weight.'}}]})();});
  await h.step(step('kuka on paras?',posted));
  assert.deepEqual(posted,['Paras on equal_weight.']);
  assert.match(seen[0].messages[0].content,/FACTS/);assert.equal(seen[0].messages.at(-1).content,'kuka on paras?');
});
test('trouble is thrown (the Host retries); a refusal answers from the templates',async()=>{
  const out=run(),posted=[];
  await assert.rejects(mk(out,reply(503,{})).step(step('moi',posted)),/503/);
  await assert.rejects(mk(out,reply(429,{})).step(step('moi',posted)),/429/);
  assert.deepEqual(posted,[]);
  await mk(out,reply(401,{})).step(step('kuka on paras?',posted));
  assert.match(posted[0],/Paperisalkkujen tuotot[\s\S]*mallipohjasta/);
});
test('other actors and empty text are ignored',async()=>{
  const out=run(),posted=[];let calls=0;
  const h=mk(out,async()=>{calls++;return reply(200,{choices:[{message:{content:'x'}}]})();});
  const s=step('  ',posted);s.events.push({type:'message.posted',actorId:'agent:other',data:{text:'hei'}});
  await h.step(s);assert.equal(calls,0);assert.deepEqual(posted,[]);
});
