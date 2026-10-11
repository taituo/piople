/* Ten fully deterministic research agents. Inputs contain only bars at or before the decision close. */
export const STRATEGIES=[
  {id:'momentum20',name:'Momentum 20',description:'Top-two 20-session price momentum'},
  {id:'momentum60',name:'Momentum 60',description:'Top-two 60-session price momentum'},
  {id:'reversion5',name:'Mean reversion 5',description:'Bottom-two 5-session returns'},
  {id:'breakout20',name:'Breakout 20',description:'New 20-session highs'},
  {id:'sma_cross',name:'SMA 20/60',description:'20-session average above 60-session average'},
  {id:'low_vol',name:'Low volatility',description:'Two symbols with lowest 20-day realized vol'},
  {id:'relative_strength',name:'Relative strength',description:'Top-three 40-session relative returns'},
  {id:'contrarian20',name:'Contrarian 20',description:'Bottom-two 20-session returns'},
  {id:'equal_weight',name:'Equal weight',description:'Fixed equally weighted index-style portfolio'},
  {id:'cash',name:'Cash benchmark',description:'Never buys; cash baseline'},
  {id:'llm_trader',name:'LLM trader (blind)',description:'A language model picks long-only weights each close from anonymised, rebased price series (tickers and dates hidden); it holds until the next decision'},
];

const mean=a=>a.reduce((x,y)=>x+y,0)/a.length;
const volatility=(xs)=>{if(xs.length<2)return Infinity;const m=mean(xs);return Math.sqrt(xs.reduce((s,x)=>s+(x-m)**2,0)/(xs.length-1));};
const pct=(arr,days)=>arr.length>days?arr.at(-1)/arr.at(-1-days)-1:null;
const ranked=(scores,count,desc=true)=>scores.filter(x=>Number.isFinite(x.value)).sort((a,b)=>desc?b.value-a.value||a.symbol.localeCompare(b.symbol):a.value-b.value||a.symbol.localeCompare(b.symbol)).slice(0,count).map(x=>x.symbol);
function allocate(symbols,capitalFraction=0.95){
  if(!symbols.length)return {};
  // Individual name cap of 40%; leave unused capital in cash.
  return Object.fromEntries(symbols.map(x=>[x,Math.min(0.4,capitalFraction/symbols.length)]));
}
/** Returns target weights, or null = "place no orders today" (hold what you have). `external` maps date -> weights decided
 * outside the engine (the LLM trader); a date with no decision is a hold. */
export function targetWeights(id,history,symbols,external={}){
  const latest=history.at(-1);
  if(!latest)throw new Error('Empty history');
  const hist=Object.fromEntries(symbols.map(s=>[s,history.map(b=>b.prices[s].close)]));
  const score=(days)=>symbols.map(symbol=>({symbol,value:pct(hist[symbol],days)}));
  let sel=[];
  switch(id){
    case 'momentum20':sel=ranked(score(20),2).filter(s=>pct(hist[s],20)>0);return allocate(sel);
    case 'momentum60':sel=ranked(score(60),2).filter(s=>pct(hist[s],60)>0);return allocate(sel);
    case 'reversion5':sel=ranked(score(5),2,false);return history.length<7?{}:allocate(sel);
    case 'breakout20': if(history.length<22)return {};sel=symbols.filter(s=>latest.prices[s].close>Math.max(...hist[s].slice(-21,-1)));return allocate(sel.slice(0,2));
    case 'sma_cross':if(history.length<60)return {};sel=symbols.filter(s=>mean(hist[s].slice(-20))>mean(hist[s].slice(-60)));return allocate(sel.slice(0,2));
    case 'low_vol':if(history.length<22)return {};sel=ranked(symbols.map(symbol=>({symbol,value:volatility(hist[symbol].slice(-21).slice(1).map((x,i)=>Math.log(x/hist[symbol].at(-21+i))))})),2,false);return allocate(sel);
    case 'relative_strength':sel=ranked(score(40),3).filter(s=>pct(hist[s],40)>0);return allocate(sel);
    case 'contrarian20':sel=ranked(score(20),2,false);return history.length<22?{}:allocate(sel);
    case 'equal_weight':return history.length===1||history.length%21===0?allocate(symbols,1):null;   // buy and hold, rebalance every 21 sessions
    case 'llm_trader':return external[latest.date]??null;
    case 'cash':return {};
    default:throw new Error('Unknown strategy '+id);
  }
}
