import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {simulate} from '../src/engine.mjs';
import {synthCsv} from '../src/data.mjs';
import {STRATEGIES} from '../src/strategies.mjs';
import {provisionPiople,syncPiople,PIOPLE_EQUITY_IDS} from '../src/piople-sync.mjs';
import {makeDeskHarness} from '../src/piople-desk.mjs';
import {installDomain} from '../src/install.mjs';

function temp(){return fs.mkdtempSync(path.join(os.tmpdir(),'piople-eq-integration-'));}
function runLocal(days=12){const dir=temp(),csv=path.join(dir,'synthetic.csv'),out=path.join(dir,'run');fs.writeFileSync(csv,synthCsv(days,5522));simulate({csv,out,sourceType:'synthetic_demo'});return out;}

/** Contract double that enforces the subset of Piople Store's documented protocol
 * used by this extension; NOT a substitute for an actual Piople-Core test run. */
class ContractCore{
  actors=new Map();contexts=new Map(); members=new Map();events=[];keys=new Map();
  caps(ctx,actor){return this.members.get(ctx)?.get(actor)||[];}
  can(ctx,actor,cap){const c=this.contexts.get(ctx);const caps=this.caps(ctx,actor);return caps.includes(cap)&&(!c?.realm||this.caps(c.realm,actor).includes(cap));}
  async call(as,op,a={}){
    if(op==='actor'){this.actors.set(as,a.name||as);return {id:as};}
    if(op==='targets')return [...this.contexts.values()].filter(c=>this.can(c.id,as,'write')).map(c=>({id:c.id,kind:c.kind,realm:c.realm||null,capabilities:this.caps(c.id,as)}));
    if(op==='create'){
      if(this.contexts.has(a.id))throw Error('id-in-use');
      if(a.realm&&!this.can(a.realm,as,'write'))throw Error('forbidden');
      this.contexts.set(a.id,{id:a.id,kind:a.kind||'case',realm:a.realm||null});
      this.members.set(a.id,new Map([[as,a.realm?this.caps(a.realm,as):['read','write','decide']]]));
      return {id:a.id};
    }
    if(op==='join'){
      if(!this.can(a.context,as,'decide'))throw Error('forbidden');
      const realm=this.contexts.get(a.context)?.realm;
      if(realm&&!this.caps(realm,a.actor).includes('read'))throw Error('not-in-realm');
      if(!this.actors.has(a.actor))throw Error('unknown-actor');
      const caps=(a.caps||'read,write').split(',');
      const ms=this.members.get(a.context);if(!ms)throw Error('unknown-context');
      if(ms.has(a.actor)){assert.deepEqual(ms.get(a.actor),caps);return {alreadyMember:true};}
      ms.set(a.actor,caps);return {joined:true};
    }
    if(op==='post'){
      if(!this.can(a.context,as,'write'))throw Error('forbidden');
      const key=a.context+'|'+a.key;
      const msg={context:a.context,actorId:as,type:'message.posted',key:a.key,data:{text:a.text}};
      if(this.keys.has(key)){
        const old=this.keys.get(key);if(old.actorId!==as||old.data.text!==a.text)throw Error('key-conflict');
        return old;
      }
      this.keys.set(key,msg);this.events.push(msg);return msg;
    }
    if(op==='events'){
      if(!this.can(a.context,as,'read'))throw Error('forbidden');
      return this.events.filter(e=>e.context===a.context);
    }
    throw new Error('Unimplemented contract op '+op);
  }
}

test('provision creates isolated agent cases, evaluator case and conversation channel',async()=>{
  const core=new ContractCore();
  const res=await provisionPiople({client:core});
  assert.equal(res.strategies,STRATEGIES.length);
  assert.equal(core.contexts.size,STRATEGIES.length+3); // realm + 10 private cases + evaluator + desk
  for(const s of STRATEGIES){
    const ctx=`equity-private-${s.id}`;
    assert.deepEqual([...core.members.get(ctx).keys()].sort(),['human:me',`agent:equity-${s.id}`].sort());
  }
  assert.deepEqual([...core.members.get(PIOPLE_EQUITY_IDS.assessmentContext).keys()].sort(),['human:me','agent:equity-assessor'].sort());
  assert.deepEqual([...core.members.get(PIOPLE_EQUITY_IDS.deskContext).keys()].sort(),['human:me','agent:equity-desk'].sort());
  await provisionPiople({client:core});
  assert.equal(core.contexts.size,STRATEGIES.length+3,'idempotent installation');
  await assert.rejects(core.call('agent:equity-momentum20','events',{context:'equity-private-reversion5'}),/forbidden/);
  await assert.rejects(core.call('agent:equity-reversion5','post',{context:PIOPLE_EQUITY_IDS.assessmentContext,key:'x',text:'faked'}),/forbidden/);
});

test('event sync is replay-safe and assessor is distinct from trading actors',async()=>{
  const core=new ContractCore(),out=runLocal(18);
  const first=await syncPiople({client:core,out,last:0});
  assert.equal(first.daysInWindow,18);
  assert.equal(core.events.length,18*STRATEGIES.length+1);
  assert.equal(core.events.filter(x=>x.actorId==='agent:equity-assessor').length,1);
  const firstEvents=core.events.length;
  await syncPiople({client:core,out,last:0});
  assert.equal(core.events.length,firstEvents,'idempotent re-sync');
  assert.equal(core.events.filter(e=>e.context===PIOPLE_EQUITY_IDS.assessmentContext).length,1);
});

test('new market day appends exactly one decision per strategy and one assessor snapshot',async()=>{
  const dir=temp(),out=path.join(dir,'results'),csv=path.join(dir,'prices.csv');
  const all=synthCsv(20).trimEnd().split('\n');
  fs.writeFileSync(csv,all.slice(0,1+12*5).join('\n')+'\n');simulate({csv,out});
  const core=new ContractCore();await syncPiople({client:core,out});
  const before=core.events.length;assert.equal(before,12*STRATEGIES.length+1);
  fs.writeFileSync(csv,all.join('\n')+'\n');simulate({csv,out});
  await syncPiople({client:core,out});
  assert.equal(core.events.length,before+8*STRATEGIES.length+1);
});

test('host desk only responds to the human owner, not other actors or itself',async()=>{
  const out=runLocal(10);
  const harness=makeDeskHarness({out,owner:'human:me'}),answers=[];
  const step={context:PIOPLE_EQUITY_IDS.deskContext,actor:'agent:equity-desk',events:[
    {type:'message.posted',actorId:'agent:equity-desk',data:{text:'kuka on paras?'}},
    {type:'message.posted',actorId:'agent:equity-momentum20',data:{text:'kuka on paras?'}},
    {type:'message.posted',actorId:'human:me',data:{text:'kuka on paras?'}}
  ],run:async (op,args)=>{answers.push({op,args});}};
  await harness.step(step);
  assert.equal(answers.length,1);
  assert.equal(answers[0].op,'post');
  assert.match(answers[0].args.text,/Paperisalkkujen tuotot/);
});

test('single-pack installer copies only extension files without touching Core',()=>{
  const root=temp();fs.mkdirSync(path.join(root,'src','core'),{recursive:true});
  fs.writeFileSync(path.join(root,'src','ops.ts'),'unchanged ops');
  fs.writeFileSync(path.join(root,'src','core','store.ts'),'unchanged store');
  const to=installDomain({piopleRoot:root});
  assert.ok(fs.existsSync(path.join(to,'domain.json')));
  assert.ok(fs.existsSync(path.join(to,'src','piople-native.mjs')));
  assert.equal(fs.readFileSync(path.join(root,'src','ops.ts'),'utf8'),'unchanged ops');
  assert.throws(()=>installDomain({piopleRoot:root}),/Extension exists/);
  fs.mkdirSync(path.join(to,'results'),{recursive:true});fs.writeFileSync(path.join(to,'results','KEEP.txt'),'do not delete');
  installDomain({piopleRoot:root,force:true});
  assert.equal(fs.readFileSync(path.join(to,'results','KEEP.txt'),'utf8'),'do not delete');
});

test('domain manifest validates strategy count and strictly disables real trading',async()=>{
  const {validateEquityManifest}=await import('../src/domain-contract.mjs');
  const x=validateEquityManifest();
  assert.equal(x.domainId,'equity-research');
  assert.equal(x.risk.allowLiveTrading,false);
  const dir=temp(),file=path.join(dir,'bad-domain.json');
  fs.writeFileSync(file,JSON.stringify({...x,risk:{...x.risk,allowLiveTrading:true}}));
  assert.throws(()=>validateEquityManifest(file),/paper-only/);
});

test('domain scaffolder creates research-first skeleton rather than falsely completed domain',async()=>{
  const {scaffoldDomain}=await import('../src/scaffold.mjs');
  const dest=path.join(temp(),'climate-research');
  scaffoldDomain({id:'climate-research',name:'Climate Research',out:dest});
  const manifest=JSON.parse(fs.readFileSync(path.join(dest,'domain.json'),'utf8'));
  assert.equal(manifest.domainId,'climate-research');
  assert.equal(manifest.agents.length,0);
  assert.ok(fs.existsSync(path.join(dest,'research','deep-research.md')));
  assert.throws(()=>scaffoldDomain({id:'climate-research',name:'Climate Research',out:dest}),/not empty/);
});

test('read-only doctor proves expected contexts and cross-strategy denial',async()=>{
  const {doctor}=await import('../src/piople-doctor.mjs');
  const core=new ContractCore();await provisionPiople({client:core});
  const result=await doctor({client:core});
  assert.equal(result.check,'PASS');
  assert.equal(result.strategiesWithPrivateRead,STRATEGIES.length);
  assert.equal(result.foreignPrivateReadDenied,true);
});
