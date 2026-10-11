#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {synthCsv} from './data.mjs';
import {simulate,loadReport,verify} from './engine.mjs';
import {syncPiople,provisionPiople,PIOPLE_EQUITY_IDS} from './piople-sync.mjs';
import {openPiople} from './piople-native.mjs';
import {makeDeskHarness} from './piople-desk.mjs';
import {makeLlmDeskHarness} from './llm-desk.mjs';
import {ensureDecision,loadDecisions,GATE_TARGET} from './llm-trader.mjs';
import {needsMarkdown,ingest,openGaps} from './research-needs.mjs';
import {installDomain} from './install.mjs';
import {scaffoldDomain} from './scaffold.mjs';
import {validateEquityManifest} from './domain-contract.mjs';
import {doctor} from './piople-doctor.mjs';
import {answer} from './conversation.mjs';
import {createInterface} from 'node:readline/promises';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
function help(){console.log(`Piople Equity Research DOMAIN PACK v0.2 — paper only

ONE-PACK INSTALL (Piople checkout + Node >=22.19 required):
  node src/cli.mjs install --piople-root /path/to/piople --db /path/to/piople/data/p.sqlite --owner human:me
  node src/cli.mjs start --piople-root /path/to/piople --db /path/to/piople/data/p.sqlite --owner human:me --out /path/to/piople/extensions/equity-lab/results/demo

STANDALONE LAB:
  node src/cli.mjs demo [--out results/demo]
  node src/cli.mjs run --csv prices.csv --out results/my-lab [--cash 100000] [--fee-bps 10] [--slippage-bps 5] [--volume-cap 0.01]
  node src/cli.mjs watch --csv prices.csv --out results/my-lab [--interval-sec 60]
  node src/cli.mjs ask --out results/demo --question 'kuka on paras?'
  node src/cli.mjs chat --out results/demo
  node src/cli.mjs report --out results/demo
  node src/cli.mjs verify --out results/demo [--csv prices.csv]

RESEARCH (what the lab cannot know itself):
  node src/cli.mjs needs --out results/my-lab [--write needs.md]      open Deep Research needs + ready briefs
  node src/cli.mjs research-ingest --out results/my-lab --id <need> --file answer.md

PIOPLE COMMANDS:
  node src/cli.mjs doctor --piople-root /path/to/piople --db /path/to/piople/data/p.sqlite
  node src/cli.mjs setup --piople-root /path/to/piople --db /path/to/piople/data/p.sqlite [--owner human:me] [--realm realm-equity-lab]
  node src/cli.mjs sync-piople --out results/demo --piople-root /path/to/piople --db /path/to/piople/data/p.sqlite [--last 0]
  node src/cli.mjs start --out results/demo --piople-root /path/to/piople --db /path/to/piople/data/p.sqlite [--csv live-prices.csv] [--interval-sec 60]

CSV header: date,symbol,open,high,low,close,volume; next-day-open paper fills.
No broker integration; no live orders; no built-in real-time data provider.
`);}
function parse(argv){const out={};for(let i=0;i<argv.length;i+=2){if(!argv[i]?.startsWith('--')||argv[i+1]===undefined)throw new Error('Options must be --name value pairs');out[argv[i].slice(2)]=argv[i+1];}return out;}
function table(report){
 console.log(`\n${report.sourceType==='synthetic_demo'?'SYNTHETIC DEMO — NOT REAL MARKET DATA':'USER CSV — PAPER SIMULATION'} | ${report.dates?.first||'-'} → ${report.dates?.last||'-'} | ${report.agentCount} strategies`);
 console.log('Rank  Strategy                 Return     Sharpe   Max DD   Trades');
 console.log('----  ----------------------- ---------- -------- -------- ------');
 report.scoreboard.forEach((s,i)=>console.log(`${String(i+1).padStart(4)}  ${s.id.padEnd(23)} ${s.returnPct.toFixed(2).padStart(8)} % ${s.sharpe==null?'   n/a':s.sharpe.toFixed(2).padStart(7)} ${s.maxDrawdownPct.toFixed(2).padStart(7)} % ${String(s.tradeCount).padStart(6)}`));
 console.log('\nReturns are illustrative paper results, NOT evidence of investment edge.');
}
const settingsFor=a=>({initialCash:a.cash==null?100000:Number(a.cash),feeBps:a['fee-bps']==null?10:Number(a['fee-bps']),slippageBps:a['slippage-bps']==null?5:Number(a['slippage-bps']),volumeCap:a['volume-cap']==null?0.01:Number(a['volume-cap']),periodsPerYear:a['periods-per-year']==null?252:Number(a['periods-per-year'])});
const intSecs=a=>{const n=a['interval-sec']==null?60:Number(a['interval-sec']);if(!Number.isInteger(n)||n<5)throw new Error('--interval-sec must be >=5 integer');return n;};
const options=a=>({piopleRoot:a['piople-root']?path.resolve(a['piople-root']):undefined,db:a.db?path.resolve(a.db):undefined,owner:a.owner||'human:me',realm:a.realm||'realm-equity-lab'});
function ensureDemo(out){const csv=path.join(out,'synthetic-prices.csv');fs.mkdirSync(out,{recursive:true});if(!fs.existsSync(csv))fs.writeFileSync(csv,synthCsv());return simulate({csv,out,sourceType:'synthetic_demo'});}
/** The model's reasons go to the trader's own private case (idempotent per date), next to its paper days. */
async function postDecisions(client,dir){
  if(!fs.existsSync(dir))return;
  for(const f of fs.readdirSync(dir).filter(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()){
    const d=JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));
    await client.call('agent:equity-llm_trader','post',{context:'equity-private-llm_trader',key:`equity-llm:${d.date}`,text:JSON.stringify({date:d.date,kind:'llm-decision',model:d.model,promptHash:d.promptHash,weights:d.weights,rationale:d.reason})});
  }
}
async function withCore(a,fn){const native=await openPiople(options(a));try{return await fn(native);}finally{native.close();}}
async function main(){
 const [cmd,...argv]=process.argv.slice(2);
 if(!cmd||cmd==='help'||cmd==='--help'){help();return;}
 const a=parse(argv),out=path.resolve(a.out||path.join(root,'results/demo'));
 if(cmd==='demo'){const r=ensureDemo(out);table(r);console.log(`\nFiles: ${out}`);return;}
 if(cmd==='run'||cmd==='watch'){
   if(!a.csv)throw new Error('Missing --csv');
   const csv=path.resolve(a.csv),settings=settingsFor(a);
   const tick=()=>simulate({csv,out,settings});
   let report=tick();table(report);console.log(`\nFiles: ${out}`);
   if(cmd==='watch'){
     const seconds=intSecs(a);console.log(`Watching ${csv} every ${seconds}s. Stop with Ctrl+C.`);
     let last=report.dates?.last;
     const timer=setInterval(()=>{try{const next=tick();if(next.dates?.last!==last){last=next.dates?.last;console.log(`New paper day: ${last}`);table(next);}}catch(e){console.error('WATCH ERROR:',e.message);}},seconds*1000);
     const stop=()=>{clearInterval(timer);process.exit(0);};process.on('SIGINT',stop);process.on('SIGTERM',stop);
   }return;
 }
 if(cmd==='report'){table(loadReport(out));return;}
 if(cmd==='verify'){console.log(JSON.stringify(verify({out,csv:a.csv?path.resolve(a.csv):undefined}),null,2));return;}
 if(cmd==='ask'){if(!a.question)throw new Error('Missing --question');console.log(answer(a.question,out));return;}
 if(cmd==='chat'){
   const rl=createInterface({input:process.stdin,output:process.stdout});console.log('Piople Equity Research — kysy paperisalkuista. Lopeta: poistu');
   try{while(true){let q;try{q=await rl.question('Sinä > ');}catch{break;}if(['poistu','exit','quit'].includes(q.toLocaleLowerCase('fi-FI').trim()))break;console.log('Piople > '+answer(q,out)+'\n');}}finally{rl.close();}return;
 }
 if(cmd==='needs'){const md=needsMarkdown(out);if(a.write)fs.writeFileSync(a.write,md);else console.log(md);return;}
 if(cmd==='research-ingest'){if(!a.id||!a.file)throw new Error('Missing --id or --file');console.log('Filed: '+ingest({out,id:a.id,file:path.resolve(a.file)}));return;}
 if(cmd==='new-domain'){console.log('Created research-first domain skeleton: '+scaffoldDomain({id:a.id,name:a.name,out:a.out}));return;}
 if(cmd==='doctor'){const result=await withCore(a,core=>doctor({client:core.client,...options(a)}));console.log(JSON.stringify(result,null,2));return;}
 if(cmd==='setup'){const result=await withCore(a,core=>provisionPiople({client:core.client,...options(a)}));console.log(JSON.stringify(result,null,2));return;}
 if(cmd==='sync-piople'){
   const last=a.last===undefined?0:Number(a.last);
   const result=await withCore(a,core=>syncPiople({client:core.client,out,...options(a),last,progress:msg=>console.error(msg)}));
   console.log(JSON.stringify(result,null,2));return;
 }
 if(cmd==='install'){
   validateEquityManifest();
   const opts=options(a);if(!opts.db)throw new Error('Install needs --db');
   const parts=process.versions.node.split('.').map(Number);
   if(parts[0]<22||(parts[0]===22&&parts[1]<19))throw new Error('Piople requires Node >=22.19.0; detected '+process.version);
   const target=installDomain({piopleRoot:opts.piopleRoot,force:a.force==='true'});
   const demoOut=path.join(target,'results','demo');const report=ensureDemo(demoOut);
   const result=await withCore(a,core=>syncPiople({client:core.client,out:demoOut,...opts,last:0,progress:msg=>console.error(msg)}));
   console.log(JSON.stringify({installedAt:target,paperDays:report.scoreboard[0].days,piople:result,startCommand:`node ${path.join(target,'src','cli.mjs')} start --piople-root ${opts.piopleRoot} --db ${opts.db} --owner ${opts.owner} --out ${demoOut}`},null,2));return;
 }
 if(cmd==='start'){
   const opts=options(a);const seconds=intSecs(a);const llm=process.env.LLM_MODEL&&process.env.LLM_API_KEY?{baseUrl:process.env.LLM_BASE_URL??'https://openrouter.ai/api/v1',apiKey:process.env.LLM_API_KEY,model:process.env.TRADER_MODEL??process.env.LLM_MODEL,effort:process.env.TRADER_EFFORT}:null;   // the trader may use another model (and a reasoning effort) than the Desk
   const decisionsDir=path.join(out,'decisions');
   // Jev (Piople's own classifier harness) as the gate in front of the expensive model, when a key and exact model id are set.
   let gate;
   if(process.env.JEV_API_KEY&&process.env.JEV_MODEL){
     const {jevClassifier}=await import(pathToFileURL(path.join(opts.piopleRoot,'src','harnesses','jev.ts')).href);
     const jev=jevClassifier({apiKey:process.env.JEV_API_KEY,model:process.env.JEV_MODEL});
     gate=async({text})=>{const r=await jev.classify({text,sender:'agent:equity-llm_trader',hops:0,stage:'targets',targets:[GATE_TARGET]});return {consult:r.choice==='desk',reason:`jev ${process.env.JEV_MODEL} choice=${r.choice??'none'} confidence=${r.confidence.toFixed(2)}`};};
     console.log('Jev gate on:',process.env.JEV_MODEL);
   }
   // The blind LLM trader decides once per new close, before the day is simulated; a failed call is a hold, never a block.
   const decideThenSim=async(csv,settings)=>{
     if(llm){try{const d=await ensureDecision({csv,out,dir:decisionsDir,llm,settings,gate});if(d)console.log(`LLM trader ${d.date}: ${d.weights?JSON.stringify(d.weights):'hold ('+d.reason+')'}`);}catch(e){console.error('LLM trader decision failed (hold):',e.message);}}
     return simulate({csv,out,settings,external:loadDecisions(decisionsDir)});
   };
   if(!fs.existsSync(path.join(out,'audit.jsonl'))){if(a.csv)await decideThenSim(path.resolve(a.csv),settingsFor(a));else ensureDemo(out);}
   const core=await openPiople(opts);let closed=false,timer;let active=false;
   try{
     await syncPiople({client:core.client,out,...opts,last:0,progress:msg=>console.error(msg)});
     await postDecisions(core.client,decisionsDir);
     const host=new core.Host(new core.LocalCore(core.store),{pollMs:250,holder:'equity-desk-host'});
     host.onError=(e)=>console.error('Piople desk error:',e.error instanceof Error?e.error.message:String(e.error));
     await host.add({actor:PIOPLE_EQUITY_IDS.deskActor,name:'Equity Research Desk',harness:process.env.LLM_MODEL&&process.env.LLM_API_KEY?makeLlmDeskHarness({out,owner:opts.owner,baseUrl:process.env.LLM_BASE_URL??'https://openrouter.ai/api/v1',apiKey:process.env.LLM_API_KEY,model:process.env.LLM_MODEL}):makeDeskHarness({out,owner:opts.owner})});
     host.start();
     console.log(`Equity research is running. Write as ${opts.owner} to ${PIOPLE_EQUITY_IDS.deskContext}. Stop with Ctrl+C.`);
     if(a.csv){
       const csv=path.resolve(a.csv),settings=settingsFor(a);
       timer=setInterval(async()=>{
         if(active||closed)return;active=true;
         try{const before=loadReport(out).dates?.last;const r=await decideThenSim(csv,settings);if(r.dates?.last!==before){await syncPiople({client:core.client,out,...opts,last:0});await postDecisions(core.client,decisionsDir);console.log('New paper trading day:',r.dates.last);}}
         catch(e){console.error('Feed/sync error, will retry:',e.message);}finally{active=false;}
       },seconds*1000);
     }
     await new Promise(resolve=>{const exit=()=>{closed=true;resolve();};process.once('SIGINT',exit);process.once('SIGTERM',exit);});
     if(timer)clearInterval(timer);
     await host.close();
   }finally{closed=true;if(timer)clearInterval(timer);core.close();}
   return;
 }
 throw new Error(`Unknown command ${cmd}`);
}
main().catch(e=>{console.error('ERROR:',e.message);process.exitCode=1;});
