import {STRATEGIES} from './strategies.mjs';
import {PIOPLE_EQUITY_IDS} from './piople-sync.mjs';

/** Read-only conformance checks against a REAL Piople Core instance. */
export async function doctor({client,owner='human:me',realm='realm-equity-lab'}) {
  const targets=await client.call(owner,'targets');
  if(!Array.isArray(targets))throw Error('Piople targets did not return an array');
  const ids=new Set(targets.map(x=>x.id));
  for(const id of [realm,PIOPLE_EQUITY_IDS.deskContext,PIOPLE_EQUITY_IDS.assessmentContext,...STRATEGIES.map(x=>`equity-private-${x.id}`)]){
    if(!ids.has(id))throw Error(`Missing domain context or owner access: ${id}`);
  }
  for(const s of STRATEGIES){
    const agent=`agent:equity-${s.id}`;
    await client.call(agent,'events',{context:`equity-private-${s.id}`,limit:1});
  }
  await client.call('agent:equity-assessor','events',{context:PIOPLE_EQUITY_IDS.assessmentContext,limit:1});
  await client.call('agent:equity-desk','events',{context:PIOPLE_EQUITY_IDS.deskContext,limit:1});
  let correctlyDenied=false;
  try{await client.call('agent:equity-momentum20','events',{context:'equity-private-reversion5',limit:1});}
  catch(e){if(/forbidden|not-a-member|not-in-realm/.test(String(e)))correctlyDenied=true;else throw e;}
  if(!correctlyDenied)throw Error('Privacy FAILURE: one strategy can read another strategy private case');
  return {piopleReachable:true,domainContexts:ids.size,strategiesWithPrivateRead:STRATEGIES.length,assessorRead:true,deskRead:true,foreignPrivateReadDenied:correctlyDenied,check:'PASS'};
}
