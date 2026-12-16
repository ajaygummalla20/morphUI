import {z} from 'zod';
import {forms,states,type Entry,type Command,type Entity} from './review-actions';

// A device-local simulation for synthetic previews only. Never used as server evidence.
const historySchema=z.array(z.object({
  revision:z.number().int().positive(),kind:z.string().max(60),reason:z.string().max(60),
  due:z.iso.date(),state:z.enum(states),createdAt:z.iso.datetime(),mine:z.literal(true),requester:z.literal(true),
})).max(30);

export function readDemoHistory(storage:Pick<Storage,'getItem'>,key:string):Entry[]{
  const raw=storage.getItem(key);
  return raw===null?[]:historySchema.parse(JSON.parse(raw));
}

export function simulateReview(storage:Pick<Storage,'getItem'|'setItem'>,key:string,entity:Entity,input:Command){
  const entries=readDemoHistory(storage,key);
  const last=entries[0];
  if(input.action!=='history'){
    if(input.revision!==(last?.revision??0))throw new Error('Another tab changed this review. Reload history.');
    const form=forms[entity];
    const action=input.action;
    const state=action==='request' && !['Approved','Pending'].includes(last?.state) && form.reasons.some(r=>r===input.reason)
      ? 'Pending' : action==='complete' && last?.state==='Approved' ? 'Completed'
      : last?.state==='Pending' ? ({approve:'Approved',return:'Returned',withdraw:'Withdrawn'} as const)[action as 'approve'|'return'|'withdraw'] : undefined;
    if(!state)throw new Error('This step is unavailable. Reload history.');
    entries.unshift({revision:input.revision+1,kind:form.kind,reason:input.action==='request'?input.reason:last.reason,
      due:input.action==='request'?input.due:last.due,state,createdAt:new Date().toISOString(),mine:true,requester:true});
    entries.splice(30);
    storage.setItem(key,JSON.stringify(historySchema.parse(entries)));
  }
  return {entries,demo:true,admin:true};
}
