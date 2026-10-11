export function evaluate(daily,initialCash,periodsPerYear=252){
  if(!daily.length)return {days:0,returnPct:0,cagrPct:null,sharpe:null,maxDrawdownPct:0,volatilityPct:null,tradeCount:0,fees:0,turnover:0};
  const navs=daily.map(x=>x.nav);
  const ret=navs.at(-1)/initialCash-1;
  const changes=navs.map((p,i)=>i===0?p/initialCash-1:p/navs[i-1]-1);
  const avg=changes.reduce((s,x)=>s+x,0)/changes.length;
  const sd=changes.length>1?Math.sqrt(changes.reduce((s,x)=>s+(x-avg)**2,0)/(changes.length-1)):0;
  let peak=initialCash,dd=0;
  for(const v of navs){peak=Math.max(v,peak);dd=Math.min(dd,v/peak-1);}
  const days=(Date.parse(daily.at(-1).date)-Date.parse(daily[0].date))/86400000;
  return {days:daily.length,returnPct:100*ret,cagrPct:days>=28&&navs.at(-1)>0?100*(Math.pow(navs.at(-1)/initialCash,365.25/Math.max(1,days))-1):null,sharpe:sd>1e-12?Math.sqrt(periodsPerYear)*avg/sd:null,maxDrawdownPct:100*dd,volatilityPct:sd>1e-12?sd*Math.sqrt(periodsPerYear)*100:0,tradeCount:daily.reduce((s,x)=>s+x.fills.length,0),fees:daily.reduce((s,x)=>s+x.fees,0),turnover:daily.reduce((s,x)=>s+x.turnover,0)};
}
