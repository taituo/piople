import path from 'node:path';
import {readLedger,loadReport} from './engine.mjs';
import {STRATEGIES} from './strategies.mjs';

const AGENT_PREFIX='agent:equity-';
const agentId=id=>`${AGENT_PREFIX}${id}`;
const paperContext=id=>`equity-private-${id}`;
const assessmentContext='equity-private-assessment';
const deskContext='equity-research-desk';
const assessor='agent:equity-assessor';
const deskActor='agent:equity-desk';
export const PIOPLE_EQUITY_IDS=Object.freeze({assessmentContext,deskContext,assessor,deskActor});

function validateNames(owner,realm){
  if (!/^human:[^\s]+$/.test(owner)) throw new Error('Owner must be a human:<name> Piople identity');
  if (!/^[A-Za-z0-9_.:-]{1,100}$/.test(realm)) throw new Error('Realm must use letters, numbers, _, ., :, or -');
}

/** Install as ordinary Piople actors/contexts via runOp. One private case per
 * strategy, a private evaluator case, and a private conversational channel. */
export async function provisionPiople({client,owner='human:me',realm='realm-equity-lab'}){
  validateNames(owner,realm);
  const call=(as,op,args={})=>client.call(as,op,args);
  await call(owner,'actor',{name:'Equity Research Owner'});
  let targets=await call(owner,'targets');
  const owned = id => targets.find(x=>x.id===id);
  async function make(kind,id,title,goal){
    const t=owned(id);
    if(t){
      if(t.kind!==kind || (kind!=='realm' && t.realm!==realm))throw new Error(`Piople context collision: ${id} is not this domain's ${kind}`);
    }else{
      await call(owner,'create',{kind,id,title,goal,...(kind==='realm'?{}:{realm})});
      targets=await call(owner,'targets');
    }
  }
  await make('realm',realm,'Equity Research','Paper-only equities research; never live orders');
  for(const {actor,name} of [{actor:assessor,name:'Independent Equity Scorekeeper'},{actor:deskActor,name:'Equity Research Desk'},...STRATEGIES.map(s=>({actor:agentId(s.id),name:s.name}))]){
    await call(actor,'actor',{name});
    await call(owner,'join',{context:realm,actor,caps:'read,write'});
  }
  for(const s of STRATEGIES){
    const ctx=paperContext(s.id);
    await make('case',ctx,`Private Paper Ledger: ${s.name}`,`Restricted paper activity for ${s.id}`);
    await call(owner,'join',{context:ctx,actor:agentId(s.id),caps:'read,write'});
  }
  await make('case',assessmentContext,'Independent Assessment','Scoreboard computed by independent evaluator');
  await call(owner,'join',{context:assessmentContext,actor:assessor,caps:'read,write'});
  await make('channel',deskContext,'Research Desk','Text conversations with Piople Equity Lab');
  await call(owner,'join',{context:deskContext,actor:deskActor,caps:'read,write'});
  return {realm,owner,strategies:STRATEGIES.length,privateCases:STRATEGIES.length+1,deskContext,assessor};
}

/** Sync already-verified journal day events to Piople's append-only event log.
 * Stable idempotency keys make retries safe. The assessment is independently
 * computed from the journal, and cannot be edited by strategy actors. */
export async function syncPiople({client,out,owner='human:me',realm='realm-equity-lab',last=0,progress=()=>{}}){
  if(!Number.isSafeInteger(last)||last<0)throw new Error('--last must be >=0; 0 means all days');
  const manifest=await provisionPiople({client,owner,realm});
  const days=readLedger(path.join(out,'audit.jsonl')).slice(1);
  const selected=last===0?days:days.slice(-last);
  const report=loadReport(out);
  let processed=0;
  for(const day of selected){
    for(const a of day.agents){
      await client.call(agentId(a.id),'post',{context:paperContext(a.id),key:`equity-paper:${day.date}:${a.id}`,text:JSON.stringify({date:day.date,kind:'paper-day',decidedAtClose:day.date,targetWeights:a.targetWeights,openFills:a.fills,closeNav:a.nav,cash:a.account.cash,positions:a.account.positions,externalLedgerHash:day.hash,sourceType:report.sourceType})});
      processed++;
    }
    if(processed%200===0)progress(`Synced ${processed} strategy-day events`);
  }
  // Reposting the same assessment date will replay the existing message.
  // This is deliberate: scoreboards are an as-of snapshot, not retrospectively edited.
  if(report.dates?.last){
    await client.call(assessor,'post',{context:assessmentContext,key:`equity-assessment:${report.dates.last}`,text:JSON.stringify({date:report.dates.last,sourceType:report.sourceType,scoreboard:report.scoreboard.map(({id,returnPct,sharpe,maxDrawdownPct,tradeCount})=>({id,returnPct,sharpe,maxDrawdownPct,tradeCount})),ledgerTailHash:report.ledgerTailHash})});
    processed++;
  }
  return {...manifest,daysInWindow:selected.length,submittedCalls:processed,ledgerTailHash:report.ledgerTailHash};
}
