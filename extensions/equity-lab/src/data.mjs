import fs from 'node:fs';
import { createHash } from 'node:crypto';

export const sha256 = (v) => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex');

/** Deliberately strict CSV for a reproducible v0; quotes/embedded commas are not supported. */
export function readBars(file) {
  const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  if (lines[0] !== 'date,symbol,open,high,low,close,volume') throw new Error('CSV header must be date,symbol,open,high,low,close,volume');
  const byDate = new Map(); const seen = new Set();
  for (const [n, line] of lines.slice(1).entries()) {
    const v = line.split(',');
    if (v.length !== 7) throw new Error(`CSV row ${n+2}: expected 7 columns`);
    const [date,symbol,...numeric] = v;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date+'T00:00:00Z')) || new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date) throw new Error(`CSV row ${n+2}: invalid date`);
    if (!/^[A-Za-z0-9_.-]{1,30}$/.test(symbol)) throw new Error(`CSV row ${n+2}: invalid symbol`);
    const [open,high,low,close,volume] = numeric.map(Number);
    if (![open,high,low,close,volume].every(Number.isFinite) || open<=0 || low<=0 || close<=0 || high<Math.max(open,close,low) || low>Math.min(open,close) || volume<0 || !Number.isInteger(volume)) throw new Error(`CSV row ${n+2}: bad OHLCV`);
    const k = `${date}/${symbol}`;
    if (seen.has(k)) throw new Error(`CSV duplicate ${k}`);
    seen.add(k);
    if (!byDate.has(date)) byDate.set(date,{});
    byDate.get(date)[symbol]={open,high,low,close,volume};
  }
  const dates=[...byDate.keys()].sort();
  if (!dates.length) throw new Error('CSV has no data');
  const symbols=Object.keys(byDate.get(dates[0])).sort();
  if (symbols.length<2) throw new Error('Need at least two symbols');
  const bars=dates.map(date=>{
    const p=byDate.get(date), s=Object.keys(p).sort();
    if (JSON.stringify(s)!==JSON.stringify(symbols)) throw new Error(`Missing/extra symbols on ${date}; v0 requires synchronized bars`);
    return {date, prices:Object.fromEntries(symbols.map(k=>[k,p[k]]))};
  });
  return {bars, symbols};
}

// Stable seeded RNG, *only* for synthetic demo data; no dependence on prices beyond date t.
export function synthCsv(n=300,seed=4242){
  let state=seed>>>0;const rand=()=>((state=(1664525*state+1013904223)>>>0)/4294967296);
  const syms=['SYN_A','SYN_B','SYN_C','SYN_D','SYN_E'];
  const px=[100,70,125,80,55];
  const lines=['date,symbol,open,high,low,close,volume'];
  let day=new Date('2024-01-02T00:00:00Z');
  for(let t=0;t<n;){
    const dayNum=day.getUTCDay();
    if(dayNum!==0&&dayNum!==6){
      const date=day.toISOString().slice(0,10);
      const common=(rand()-0.5)*0.022;
      for(let j=0;j<syms.length;j++){
        const regime=t<100?0.0015:t<195?-0.0009:0.0007;
        const drift=[0.0006,0.0003,-0.0001,0.0001,0.0002][j]+regime*(j===3?-0.5:1);
        const cyc=j===2?0.007*Math.sin(t/7):j===3?-0.006*Math.sin(t/16):0;
        const overnight=(rand()-0.5)*0.012;
        const open=px[j]*Math.exp(overnight);
        const close=Math.max(1,open*Math.exp(drift+common*(0.5+j*0.12)+cyc+(rand()-0.5)*0.035));
        const high=Math.max(open,close)*(1+rand()*0.009);
        const low=Math.min(open,close)*(1-rand()*0.009);
        const vol=100000+Math.floor(rand()*75000);
        lines.push(`${date},${syms[j]},${open.toFixed(5)},${high.toFixed(5)},${low.toFixed(5)},${close.toFixed(5)},${vol}`);
        px[j]=close;
      }
      t++;
    }
    day.setUTCDate(day.getUTCDate()+1);
  }
  return lines.join('\n')+'\n';
}
