export const DEFAULT_SETTINGS=Object.freeze({initialCash:100000,feeBps:10,slippageBps:5,volumeCap:0.01,periodsPerYear:252});
export function newAccount(initialCash){return {cash:initialCash,positions:{},pending:{},initialCash};}
export function nav(account,prices,point='close'){
  return account.cash+Object.entries(account.positions).reduce((s,[symbol,qty])=>s+qty*prices[symbol][point],0);
}
export function executePending(account,prices,settings){
  const fills=[];let paidFees=0,slippageCost=0,turnover=0;
  if(account.pending===null)return {fills:[],fees:0,slippageCost:0,turnover:0,equityAtOpen:nav(account,prices,'open')};   // hold: no orders
  const targets=account.pending||{};
  const equityAtOpen=nav(account,prices,'open');
  const symbols=Object.keys(prices).sort();
  const planned=symbols.map(symbol=>{
    const price=prices[symbol].open;
    return {symbol,targetQty:Math.floor((targets[symbol]||0)*equityAtOpen/price),currentQty:account.positions[symbol]||0,price,limit:Math.floor(prices[symbol].volume*settings.volumeCap)};
  });
  // Sell before buying; no short selling. This can leave cash uninvested on an illiquid day.
  for(const side of ['sell','buy']){
    for(const p of planned){
      const delta=p.targetQty-(account.positions[p.symbol]||0);
      if((side==='sell'&&delta>=0)||(side==='buy'&&delta<=0))continue;
      let qty=Math.min(Math.abs(delta),p.limit);
      if(!qty)continue;
      const direction=side==='buy'?1:-1;
      const executedPrice=p.price*(1+direction*settings.slippageBps/10000);
      // Effective transaction fee on traded notional.
      const unitCost=executedPrice*(1+settings.feeBps/10000);
      if(side==='buy')qty=Math.min(qty,Math.floor((account.cash+1e-9)/unitCost));
      if(!qty)continue;
      const notional=qty*executedPrice;
      const fee=notional*settings.feeBps/10000;
      if(side==='sell')account.cash+=notional-fee;
      else account.cash-=notional+fee;
      account.positions[p.symbol]=(account.positions[p.symbol]||0)+direction*qty;
      if(account.positions[p.symbol]===0)delete account.positions[p.symbol];
      if(account.cash<0 && account.cash>-1e-7)account.cash=0;
      if(account.cash<-1e-7)throw new Error('cash went negative');
      paidFees+=fee;slippageCost+=qty*Math.abs(executedPrice-p.price);turnover+=notional;
      fills.push({symbol:p.symbol,side,quantity:qty,referenceOpen:p.price,executedPrice,notional,fee,slippageCost:qty*Math.abs(executedPrice-p.price)});
    }
  }
  return {fills,fees:paidFees,slippageCost,turnover,equityAtOpen};
}
