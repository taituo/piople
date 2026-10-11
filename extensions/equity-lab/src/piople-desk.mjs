import {answer} from './conversation.mjs';
import {PIOPLE_EQUITY_IDS} from './piople-sync.mjs';

/** Piople's Host delivery sends *other actors'* messages to the desk.
 * Scope replies to the human owner; the room has only owner+desk by default. */
export function makeDeskHarness({out,owner='human:me'}){
  return {
    async step(step){
      if(step.context!==PIOPLE_EQUITY_IDS.deskContext)return;
      for(const ev of step.events){
        if(ev.type!=='message.posted'||ev.actorId!==owner)continue;
        const question=typeof ev.data?.text==='string'?ev.data.text.trim():'';
        if(!question)continue;
        await step.run('post',{text:answer(question,out)});
      }
    }
  };
}
