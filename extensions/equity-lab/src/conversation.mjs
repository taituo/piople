import {STRATEGIES} from './strategies.mjs';
import {readLedger,loadReport} from './engine.mjs';
import path from 'node:path';
const eur=n=>`${n.toLocaleString('fi-FI',{maximumFractionDigits:2,minimumFractionDigits:2})} €`;
const pct=n=>`${n.toLocaleString('fi-FI',{maximumFractionDigits:2,minimumFractionDigits:2})} %`;

/** Read-only Finnish text companion: deterministic templates, NO model or market predictions. */
export function answer(question,out){
  const q=question.toLocaleLowerCase('fi-FI').trim();
  const report=loadReport(out),score=report.scoreboard;
  if(!report.dates)return 'Paperisalkuissa ei ole vielä yhtään käsiteltyä markkinapäivää.';
  const all=readLedger(path.join(out,'audit.jsonl'));
  const latest=all.at(-1);
  const hit=STRATEGIES.find(s=>q.includes(s.id.replaceAll('_',' '))||q.includes(s.id)||q.includes(s.name.toLocaleLowerCase('fi-FI')));
  if(hit){
    const row=score.find(s=>s.id===hit.id),a=latest.agents.find(a=>a.id===hit.id);
    const holdings=Object.entries(a.account.positions).map(([k,v])=>`${k}: ${v} kpl`).join(', ')||'ei omistuksia';
    return `${hit.name}: ${hit.description}.\nViimeisin päivä: ${latest.date}. Salkku ${eur(row.finalNav)}, kokonaistuotto ${pct(row.returnPct)}, maksimitappio ${pct(row.maxDrawdownPct)}, kauppoja ${row.tradeCount}.\nOmistukset: ${holdings}. Käteinen: ${eur(a.account.cash)}.\nHuom: strategia on sääntöpohjainen, ei tekoälyn oma arvio. Päivän päätös koskee seuraavan päivän avauskauppoja.`;
  }
  if(/kaup|osti|myy|trade|fill/.test(q)){
    const most=latest.agents.flatMap(a=>a.fills.map(f=>({agent:a.id,...f})));
    const shown=most.slice(0,8).map(f=>`${f.agent}: ${f.side==='buy'?'osti':'myi'} ${f.quantity} × ${f.symbol} hintaan ${f.executedPrice.toFixed(2)}`).join('\n');
    return `Viimeisimmät paperikaupat (${latest.date}): ${most.length} toteutusta.\n${shown||'Ei kauppoja.'}${most.length>8?`\nLisäksi ${most.length-8} muuta kauppaa; täydet tiedot trades.csv-tiedostossa.`:''}`;
  }
  if(/paras|voitt|ranking|vertail|leader|tulos|tuotto/.test(q)){
    return `Paperisalkkujen tuotot (${report.dates.first}–${report.dates.last}):\n${score.map((s,i)=>`${i+1}. ${s.name}: ${pct(s.returnPct)}, max drawdown ${pct(s.maxDrawdownPct)}`).join('\n')}\n\nNämä ovat ${report.sourceType==='synthetic_demo'?'keinotekoista':'ladattua'} aineistoa käyttävän paperisimulaation tuloksia, eivät todiste ylituotosta.`;
  }
  return `Piople Equity Lab: ${report.agentCount} strategia-agenttia, ${latest.date} asti ${score[0].days} markkinapäivää.\nParas paperituotto: ${score[0].name} (${pct(score[0].returnPct)}). Heikoin: ${score.at(-1).name} (${pct(score.at(-1).returnPct)}).\nVoit kysyä esimerkiksi: "kuka on paras?", "mitä kauppoja tänään?" tai "kerro momentum20-agentista".\nTieto perustuu tallennettuun simulaatioon, ei reaaliaikaiseen markkinaan.`;
}
