import path from 'node:path';
import {readLedger,loadReport} from './engine.mjs';
import {answer} from './conversation.mjs';
import {PIOPLE_EQUITY_IDS} from './piople-sync.mjs';
import {openGaps} from './research-needs.mjs';

/** The desk with a real model behind it. The model only talks: every number it may use is in FACTS, which is
 * computed from the verified ledger on each question, so it cannot change the scoreboard (the evaluator stays
 * deterministic) and it has no tool that writes anything but a Desk reply. */
const SYSTEM=`Olet Piople Equity Research Deskin keskusteluagentti. Vastaa suomeksi, ytimekkäästi (enintään noin 150 sanaa).
Säännöt:
- Käytä lukuja VAIN kohdasta FACTS. Jos tieto ei ole siellä, sano ettei tietoa ole. Älä keksi hintoja, uutisia tai ennusteita.
- Tämä on paperisimulaatio, ei sijoitusneuvontaa. Jos käyttäjä kysyy kannattaako oikeasti ostaa tai myydä jotain, kieltäydy kohteliaasti ja kerro mitä simulaatio näyttää.
- Strategiat ovat sääntöpohjaisia algoritmeja, eivät kielimalleja. Älä väitä niiden "ajattelevan".
- Muista, että tuotto on yhden jakson tulos ja korkea tuotto ei todista ylituottoa. Mainitse tarvittaessa lähdetyyppi (sourceType).
- Jos kysytään mitä tutkimusta tai dataa tarvitset, listaa FACTS.researchNeeds avoimet kohdat tärkeysjärjestyksessä (filed=false) ja kerro, että valmiit Deep Research -toimeksiannot saa komennolla needs.
- Voit selittää miksi strategia on voinut menestyä tai epäonnistua, mutta merkitse selitys arvaukseksi (hypoteesi), ei faktaksi.`;

export function facts(out){
  const report=loadReport(out),latest=readLedger(path.join(out,'audit.jsonl')).at(-1);
  const r=x=>typeof x==='number'?Math.round(x*100)/100:x;
  return JSON.stringify({
    sourceType:report.sourceType,period:report.dates,tradeTiming:report.tradeTiming,settings:report.settings,
    scoreboard:report.scoreboard.map(s=>({id:s.id,description:s.description,returnPct:r(s.returnPct),versusEqualWeightPct:r(s.versusEqualWeightPct),sharpe:r(s.sharpe),maxDrawdownPct:r(s.maxDrawdownPct),volatilityPct:r(s.volatilityPct),tradeCount:s.tradeCount,fees:r(s.fees),finalNav:r(s.finalNav)})),
    researchNeeds:openGaps(out).gaps.map(g=>({id:g.id,title:g.title,why:g.why,filed:g.done})),
    latestDay:{date:latest.date,agents:latest.agents.map(a=>({id:a.id,cash:r(a.account.cash),positions:a.account.positions,targetWeights:a.targetWeights,fills:a.fills.map(f=>`${f.side} ${f.quantity} ${f.symbol} @${r(f.executedPrice)}`)}))},
  });
}

/** Numbers in the answer that no figure in FACTS is within 1% of (dates and list numbers are ignored). The model may
 * round, but it may not invent: the Desk appends a visible warning instead of silently trusting it. */
export function ungrounded(text,factsJson){
  const num=t=>Number(t.replace(/\s/g,'').replace(',','.'));
  const raw=(factsJson.match(/-?\d+(?:\.\d+)?/g)||[]).map(Number),known=[...raw,...raw.filter(k=>Math.abs(k)<=1).map(k=>k*100)];   // a weight 0.25 may be said as 25 %
  const body=text.replace(/\d{4}-\d{2}-\d{2}/g,' ').replace(/^\s*\d+[.)]\s/gm,' ').replace(/\b(?:S|SYN_|momentum|sma_|reversion|breakout|contrarian|relative_strength|low_vol)\w*/gi,' ');
  const bad=[];
  for(const m of body.matchAll(/\d[\d\s]*(?:[.,]\d+)?/g)){
    const x=Math.abs(num(m[0]));
    if(!Number.isFinite(x)||x<10)continue;
    if(!known.some(k=>Math.abs(Math.abs(k)-x)<=Math.max(0.01,0.01*x)))bad.push(m[0].trim());
  }
  return [...new Set(bad)];
}

export async function ask({baseUrl,apiKey,model,question,history,out,fetchImpl=fetch}){
  const res=await fetchImpl(`${baseUrl.replace(/\/$/,'')}/chat/completions`,{
    method:'POST',headers:{authorization:`Bearer ${apiKey}`,'content-type':'application/json'},signal:AbortSignal.timeout(300000),
    body:JSON.stringify({model,temperature:0.2,max_tokens:8000,messages:[{role:'system',content:SYSTEM+'\n\nFACTS (JSON):\n'+facts(out)},...history,{role:'user',content:question}]}),
  });
  if(!res.ok){const e=new Error(`model HTTP ${res.status}`);e.status=res.status;throw e;}
  const text=(await res.json()).choices?.[0]?.message?.content;
  if(typeof text!=='string'||!text.trim())throw new Error('model returned no text');
  const bad=ungrounded(text,facts(out));
  return bad.length?`${text.trim()}\n⚠ Näitä lukuja ei löydy laskennan tiedoista, tarkista: ${bad.join(', ')}`:text.trim();
}

/** Trouble (network, 5xx, 429) is thrown so the Host retries the step; a refusal (other 4xx, e.g. a bad key) answers
 * from the deterministic templates instead of retrying for ever. */
export function makeLlmDeskHarness({out,owner='human:me',baseUrl,apiKey,model,fetchImpl}){
  const history=[];
  return {
    async step(step){
      if(step.context!==PIOPLE_EQUITY_IDS.deskContext)return;
      for(const ev of step.events){
        if(ev.type!=='message.posted'||ev.actorId!==owner)continue;
        const question=typeof ev.data?.text==='string'?ev.data.text.trim():'';
        if(!question)continue;
        let text;
        try{text=await ask({baseUrl,apiKey,model,question,history:history.slice(-6),out,fetchImpl});}
        catch(e){
          if(e.status&&e.status<500&&e.status!==429)text=answer(question,out)+'\n(Kielimalli ei vastannut: '+e.message+'; vastaus on mallipohjasta.)';
          else throw e;
        }
        history.push({role:'user',content:question},{role:'assistant',content:text});
        await step.run('post',{text});
      }
    },
  };
}
