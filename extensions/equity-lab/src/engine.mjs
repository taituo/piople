import fs from 'node:fs';
import path from 'node:path';
import {sha256,readBars} from './data.mjs';
import {STRATEGIES,targetWeights} from './strategies.mjs';
import {DEFAULT_SETTINGS,newAccount,executePending,nav} from './broker.mjs';
import {evaluate} from './metrics.mjs';

const ENGINE_VERSION='0.2.0';
function validateSettings(x){
  if(!Number.isFinite(x.initialCash)||x.initialCash<=0||!Number.isFinite(x.feeBps)||x.feeBps<0||!Number.isFinite(x.slippageBps)||x.slippageBps<0||!(x.periodsPerYear>=1)||!Number.isFinite(x.volumeCap)||x.volumeCap<=0||x.volumeCap>1)throw new Error('Invalid settings');
}
function recordLine(payload,prev){
  return {...payload,prevHash:prev,hash:sha256(`${prev}\n${JSON.stringify(payload)}`)};
}
export function readLedger(file){
  if(!fs.existsSync(file))throw new Error(`No ledger at ${file}`);
  const body=fs.readFileSync(file,'utf8');
  if(!body.endsWith('\n'))throw new Error('Ledger has incomplete trailing line; do not silently repair an audit trail');
  const lines=body.trimEnd().split('\n');let prev='0'.repeat(64);
  const events=lines.map((line,i)=>{
    let e;
    try{e=JSON.parse(line);}catch{throw new Error(`Malformed ledger JSON at line ${i+1}`);}
    const {prevHash,hash,...payload}=e;
    if(prevHash!==prev||sha256(`${prev}\n${JSON.stringify(payload)}`)!==hash)throw new Error(`Ledger integrity check failed at line ${i+1}`);
    prev=hash;
    return e;
  });
  if(events[0]?.kind!=='genesis')throw new Error('Ledger missing genesis');
  const days=events.slice(1);
  if(days.some((e,i)=>e.kind!=='day'||e.dayIndex!==i))throw new Error('Missing or reordered day events');
  return events;
}
function appendEvent(file,payload,prev){
  const e=recordLine(payload,prev);
  const fd=fs.openSync(file,'a');
  try{fs.writeSync(fd,JSON.stringify(e)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  return e;
}
function files(out){return {ledger:path.join(out,'audit.jsonl'),summary:path.join(out,'summary.json'),scoreboard:path.join(out,'scoreboard.csv'),equity:path.join(out,'equity.csv'),trades:path.join(out,'trades.csv')};}
function csvRow(vals){return vals.map(x=>{const s=String(x??'');return /[,\n"]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;}).join(',');}
const r6=x=>Math.round(x*1e6)/1e6;
function compileReport(events){
  const genesis=events[0], days=events.slice(1);
  const strategies=STRATEGIES.map(s=>{
    const trajectory=days.map(d=>d.agents.find(a=>a.id===s.id));
    const {initialCash}=genesis.settings;
    const metrics=evaluate(trajectory,initialCash,genesis.settings.periodsPerYear??252);
    const latest=trajectory.at(-1);
    return {id:s.id,name:s.name,description:s.description,...metrics,finalNav:latest?.nav??initialCash,finalCash:latest?.account.cash??initialCash,positions:latest?.account.positions??{}};
  });
  const benchmark=strategies.find(s=>s.id==='equal_weight')?.returnPct??0;
  const rows=strategies.map(x=>({...x,versusEqualWeightPct:x.returnPct-benchmark})).sort((a,b)=>b.returnPct-a.returnPct);
  return {engineVersion:genesis.version,sourceType:genesis.sourceType,simulation:true,financialAdvice:false,dates:days.length?{first:days[0].date,last:days.at(-1).date}:null,tradeTiming:'decisions after date T close, orders executed on date T+1 open',settings:genesis.settings,agentCount:STRATEGIES.length,scoreboard:rows,ledgerTailHash:events.at(-1).hash};
}
export function exportReport(out){
  const f=files(out),events=readLedger(f.ledger),report=compileReport(events);
  fs.writeFileSync(f.summary,JSON.stringify(report,null,2)+'\n');
  const columns=['rank','id','finalNav','returnPct','versusEqualWeightPct','cagrPct','sharpe','maxDrawdownPct','volatilityPct','tradeCount','fees','turnover'];
  fs.writeFileSync(f.scoreboard,[csvRow(columns),...report.scoreboard.map((a,i)=>csvRow([i+1,...columns.slice(1).map(k=>typeof a[k]==='number'?r6(a[k]):a[k])]))].join('\n')+'\n');
  const equity=['date,agent,nav,cash,exposure,numberOfPositions'];
  const trades=['date,agent,side,symbol,quantity,referenceOpen,executedPrice,fee,slippageCost'];
  for(const day of events.slice(1)){
    for(const agent of day.agents){
      equity.push(csvRow([day.date,agent.id,r6(agent.nav),r6(agent.account.cash),r6(agent.exposure),Object.keys(agent.account.positions).length]));
      for(const fill of agent.fills)trades.push(csvRow([day.date,agent.id,fill.side,fill.symbol,fill.quantity,r6(fill.referenceOpen),r6(fill.executedPrice),r6(fill.fee),r6(fill.slippageCost)]));
    }
  }
  fs.writeFileSync(f.equity,equity.join('\n')+'\n');
  fs.writeFileSync(f.trades,trades.join('\n')+'\n');
  return report;
}
export function simulate({csv,out,settings=DEFAULT_SETTINGS,sourceType='user_csv',external={}}){
  settings={...DEFAULT_SETTINGS,...settings};validateSettings(settings);
  const {bars,symbols}=readBars(csv);
  fs.mkdirSync(out,{recursive:true});
  const f=files(out);
  let events=[];
  if(fs.existsSync(f.ledger)){
    events=readLedger(f.ledger);
    const genesis=events[0];
    if(genesis.version!==ENGINE_VERSION||JSON.stringify(genesis.settings)!==JSON.stringify(settings)||JSON.stringify(genesis.symbols)!==JSON.stringify(symbols)||genesis.sourceType!==sourceType)throw new Error('Ledger config mismatch; use a new --out directory');
    if(events.length-1>bars.length)throw new Error('CSV is shorter than the recorded ledger');
    for(const d of events.slice(1)){
      if(bars[d.dayIndex].date!==d.date||sha256(bars[d.dayIndex])!==d.inputHash)throw new Error(`Historic price data changed on ${d.date}; refusing to rewrite paper-trading history`);
    }
  } else {
    const genesis=appendEvent(f.ledger,{kind:'genesis',version:ENGINE_VERSION,sourceType,settings,symbols,agentIds:STRATEGIES.map(x=>x.id)},'0'.repeat(64));
    events=[genesis];
  }
  const previous=events.at(-1);
  let accounts=previous.kind==='genesis'?Object.fromEntries(STRATEGIES.map(s=>[s.id,newAccount(settings.initialCash)])):Object.fromEntries(previous.agents.map(a=>[a.id,a.account]));
  const start=events.length-1;
  let prevHash=events.at(-1).hash;
  for(let i=start;i<bars.length;i++){
    const today=bars[i];const history=bars.slice(0,i+1);
    const agents=STRATEGIES.map(s=>{
      const account=accounts[s.id];
      // At today's OPEN, fills only yesterday's CLOSE decisions. No future data enters targetWeights.
      const {fills,fees,slippageCost,turnover,equityAtOpen}=executePending(account,today.prices,settings);
      const closeNav=nav(account,today.prices,'close');
      if(!Number.isFinite(closeNav)||closeNav<=0)throw new Error('Invalid NAV');
      const decidedTargets=targetWeights(s.id,history,symbols,s.id==='llm_trader'?external:{});
      account.pending=decidedTargets;
      const exposure=(closeNav-account.cash)/closeNav;
      return {id:s.id,date:today.date,nav:closeNav,equityAtOpen,exposure,account:structuredClone(account),targetWeights:decidedTargets,decisionAsOfClose:today.date,fills,fees,slippageCost,turnover};
    });
    const e=appendEvent(f.ledger,{kind:'day',dayIndex:i,date:today.date,inputHash:sha256(today),agents},prevHash);
    prevHash=e.hash;
  }
  return exportReport(out);
}
export function verify({out,csv}){
  const events=readLedger(files(out).ledger);
  if(csv){const {bars}=readBars(csv);if(events.length-1>bars.length)throw new Error('Ledger longer than supplied bars');for(const d of events.slice(1)){if(bars[d.dayIndex]?.date!==d.date||sha256(bars[d.dayIndex])!==d.inputHash)throw new Error(`Input mismatch ${d.date}`);}}
  return {verifiedEvents:events.length,verifiedDays:events.length-1,tailHash:events.at(-1).hash};
}
export function loadReport(out){return compileReport(readLedger(files(out).ledger));}
