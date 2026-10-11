import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {STRATEGIES} from './strategies.mjs';
const here=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export function validateEquityManifest(file=path.join(here,'domain.json')){
  const x=JSON.parse(fs.readFileSync(file,'utf8'));
  if(x.schemaVersion!==1||x.domainId!=='equity-research'||x.engine!=='piople-core')throw Error('Unsupported domain.json schema / domainId / engine');
  if(x.risk?.allowLiveTrading!==false||x.risk?.realBrokerConnector!==false)throw Error('This domain must remain paper-only');
  const actual=STRATEGIES.map(s=>s.id).sort();
  const strategyAgents=(x.agents||[]).filter(a=>a.role==='strategy'||a.role==='benchmark').map(a=>a.id).sort();
  if(JSON.stringify(actual)!==JSON.stringify(strategyAgents))throw Error('domain.json agent roles do not match implemented strategies');
  if((x.agents||[]).filter(a=>a.id==='assessor').length!==1||(x.agents||[]).filter(a=>a.id==='desk').length!==1)throw Error('domain.json needs assessor and desk actors');
  return x;
}
