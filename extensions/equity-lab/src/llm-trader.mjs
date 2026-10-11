import fs from 'node:fs';
import path from 'node:path';
import {sha256,readBars} from './data.mjs';
import {readLedger} from './engine.mjs';
import {executePending} from './broker.mjs';

/** The LLM trader plays the same paper game as the rule-based strategies, through the same broker and ledger, but it
 * sees a BLIND market: tickers are replaced by S1..Sn, prices are rebased to 100 at the start of a 60-session window
 * and dates are hidden. A model trained on the real 2024-2026 tape therefore cannot recall what happens next (the
 * main way a language model "backtest" cheats). It decides once per new close; with no decision the account holds. */
const WINDOW=60,MAX_NAME=0.4,MAX_TOTAL=0.95;
const SYSTEM=`You manage a long-only paper portfolio of anonymous stocks S1..Sn. You see the last ${WINDOW} sessions of closing prices, each series rebased to 100 at the start of the window, and your current weights. Nothing else is known: do not guess which companies they are.
Choose target weights for the next session's open. Rules: long-only, each weight between 0 and ${MAX_NAME}, total at most ${MAX_TOTAL} (the rest stays cash). Trading costs 15 bps per trade side, so change positions only when you have a reason; an empty change means "keep".
Answer with JSON only: {"weights":{"S1":0.2,"S4":0.3},"rationale":"one or two sentences"}`;

export const blindName=(symbols)=>{
  const order=[...symbols].sort((a,b)=>sha256('blind:'+a).localeCompare(sha256('blind:'+b)));
  return Object.fromEntries(order.map((s,i)=>[s,`S${i+1}`]));
};

export function blindView({bars,symbols,account}){
  const names=blindName(symbols),window=bars.slice(-WINDOW),last=bars.at(-1);
  const series=Object.fromEntries(symbols.map(s=>[names[s],window.map(b=>Math.round(10000*b.prices[s].close/window[0].prices[s].close)/100)]));
  const navNow=account.cash+Object.entries(account.positions).reduce((x,[s,q])=>x+q*last.prices[s].close,0);
  const weights=Object.fromEntries(symbols.map(s=>[names[s],Math.round(10000*(account.positions[s]||0)*last.prices[s].close/navNow)/10000]));
  return {names,view:{sessions:window.length,closesRebasedTo100:series,currentWeights:weights,cashWeight:Math.round(10000*account.cash/navNow)/10000}};
}

/** Strict: anything that is not a clean answer is a hold, with the reason recorded. */
export function parseDecision(text,names){
  const inverse=Object.fromEntries(Object.entries(names).map(([s,n])=>[n,s]));
  let j;
  try{j=JSON.parse(text.slice(text.indexOf('{'),text.lastIndexOf('}')+1));}catch{return {weights:null,reason:'unparseable answer'};}
  const w=j?.weights;
  if(!w||typeof w!=='object'||Array.isArray(w))return {weights:null,reason:'no weights object'};
  const out={};let total=0;
  for(const [k,v] of Object.entries(w)){
    if(!inverse[k])return {weights:null,reason:`unknown name ${String(k).slice(0,20)}`};
    if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>MAX_NAME)return {weights:null,reason:`weight out of range for ${k}`};
    if(v>0){out[inverse[k]]=v;total+=v;}
  }
  if(total>MAX_TOTAL+1e-9)return {weights:null,reason:`total ${total.toFixed(3)} over ${MAX_TOTAL}`};
  return {weights:out,reason:typeof j.rationale==='string'?j.rationale.slice(0,600):''};
}

export async function decide({bars,symbols,account,baseUrl,apiKey,model,effort,fetchImpl=fetch}){
  const {names,view}=blindView({bars,symbols,account});
  const res=await fetchImpl(`${baseUrl.replace(/\/$/,'')}/chat/completions`,{method:'POST',headers:{authorization:`Bearer ${apiKey}`,'content-type':'application/json'},signal:AbortSignal.timeout(420000),
    body:JSON.stringify({model,temperature:0,max_tokens:12000,...(effort?{reasoning_effort:effort}:{}),messages:[{role:'system',content:SYSTEM},{role:'user',content:JSON.stringify(view)}]})});
  if(!res.ok){const e=new Error(`model HTTP ${res.status}`);e.status=res.status;throw e;}
  const text=(await res.json()).choices?.[0]?.message?.content;
  if(typeof text!=='string')throw new Error('model returned no text');
  return {...parseDecision(text,names),model,promptHash:sha256(SYSTEM+JSON.stringify(view)),names};
}

/** decisions/<date>.json = what the model chose after that close (or why it held). Written once, never overwritten. */
export function loadDecisions(dir){
  const m={};
  if(!fs.existsSync(dir))return m;
  for(const f of fs.readdirSync(dir))if(/^\d{4}-\d{2}-\d{2}\.json$/.test(f)){const d=JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));if(d.weights)m[f.slice(0,10)]=d.weights;}
  return m;
}
/** What the gate (Jev) is asked about: today's move of the anonymous basket, in numbers only. */
export function dayBrief({bars,symbols}){
  const n=bars.length,pct=(k)=>symbols.map(s=>bars[n-1].prices[s].close/bars[n-1-k].prices[s].close-1);
  const f=x=>(100*x).toFixed(1)+'%',mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
  const d1=pct(1),d5=pct(Math.min(5,n-1)),d20=pct(Math.min(20,n-1));
  return `Basket of ${symbols.length} anonymous stocks, latest session: average move ${f(mean(d1))}, largest rise ${f(Math.max(...d1))}, largest fall ${f(Math.min(...d1))}. Over 5 sessions the average move is ${f(mean(d5))}, over 20 sessions ${f(mean(d20))}.`;
}
export const GATE_TARGET={id:'desk',kind:'channel',title:'Portfolio desk: a session unusual enough (a market-wide move, a sharp reversal, one stock far from the rest) that a portfolio manager should look at the positions again',realm:null,parent:null};

export async function ensureDecision({csv,out,dir,llm,fetchImpl,settings={initialCash:100000},gate}){
  const {bars,symbols}=readBars(csv),date=bars.at(-1).date,file=path.join(dir,`${date}.json`);
  if(fs.existsSync(file))return null;
  const ledger=path.join(out,'audit.jsonl');
  let account={cash:settings.initialCash,positions:{},pending:{}};
  if(fs.existsSync(ledger)){
    const events=readLedger(ledger),a=events.at(-1).agents?.find(x=>x.id==='llm_trader');
    // The ledger ends at the previous close; today's open has not been simulated yet, so apply it to a copy.
    if(a&&events.at(-1).date<date){account=structuredClone(a.account);executePending(account,bars.at(-1).prices,events[0].settings);}
    else if(a)account=a.account;
  }
  // A cheap classifier decides whether this close is worth the expensive model; the first decision is always made,
  // and a gate that is down means "ask" (the cost of a needless call is small, a missed regime change is not).
  let gated=null;
  if(gate&&fs.existsSync(dir)&&fs.readdirSync(dir).some(f=>/^\d{4}-\d{2}-\d{2}\.json$/.test(f))){
    try{gated=await gate({text:dayBrief({bars,symbols})});}catch(e){gated={consult:true,reason:`gate failed: ${e.message}`};}
    if(!gated.consult){
      fs.mkdirSync(dir,{recursive:true});
      const rec={date,weights:null,reason:`quiet session, not consulted (${gated.reason})`,gate:gated};
      fs.writeFileSync(file,JSON.stringify(rec,null,2)+'\n',{flag:'wx'});return rec;
    }
  }
  const d=await decide({bars,symbols,account,...llm,fetchImpl});
  if(gated)d.gate=gated;
  fs.mkdirSync(dir,{recursive:true});
  const rec={date,...d};fs.writeFileSync(file+'.tmp',JSON.stringify(rec,null,2)+'\n',{flag:'wx'});fs.renameSync(file+'.tmp',file);
  return rec;
}
