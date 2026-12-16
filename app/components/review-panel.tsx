'use client';
import {useEffect,useState} from 'react';
import {authenticatedFetch} from './session-gate';
import {forms,type Command,type Entry,type Entity,type ReviewState} from '@/lib/workspaces/review-actions';
import {simulateReview} from '@/lib/workspaces/demo-history';
import {localDay} from '@/lib/workspaces/personal';

type History={entries:Entry[];admin:boolean;demo:boolean};
export function ReviewPanel({token,entity,changed,demoKey}:{token:string;demoKey?:string;entity:Entity;changed:(state:ReviewState)=>void}){
  const [history,setHistory]=useState<History>();
  const [pending,setPending]=useState<Command>();
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const form=forms[entity];
  const latest=history?.entries[0];
  const revision=latest?.revision??0;

  async function submit(input:Command){
    setBusy(true);setError("");
    try{
      const result=await fetchHistory(input,entity,demoKey);
      setHistory(result);
      if(result.entries.length)changed(result.entries[0].state);
    }catch(e){
      setError(e instanceof Error?e.message:'Reload history to check the latest status.');
    }finally{
      setBusy(false);setPending(undefined);
    }
  }
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    void fetchHistory({token,action:'history'},entity,demoKey,signal).then(result=>{
      if(signal.aborted)return;
      setHistory(result);
      if(result.entries.length)changed(result.entries[0].state);
    }).catch(e=>{
      if(!signal.aborted)setError(e instanceof Error?e.message:'Could not load review.');
    }).finally(()=>{if(!signal.aborted)setBusy(false);});
    return ()=>controller.abort();
  },[token,changed,entity,demoKey]);

  return <section className="review-panel" aria-label="Team review">
    <h3>{form.kind}</h3>
    <p>{demoKey?'Simulation saved in this browser only. ':history?.demo?'Demo · Simulate both roles. ':''}Approvals apply only to this internal task. Source records stay unchanged.</p>
    {latest && <div className="review-current"><strong>{latest.state}</strong> · {latest.reason}<br/>Due {latest.due}</div>}
    {busy?<p role="status">Updating review…</p>:error?<p role="alert">{error}</p>:pending?
      <div><p>Confirm {pending.action}{pending.action==='request'?' · '+pending.reason+' · '+pending.due:''}?</p>
        <button className="primary-review" onClick={()=>submit(pending)}>Confirm {pending.action}</button>
        <button onClick={()=>setPending(undefined)}>Cancel</button></div>:
      latest?.state==='Pending'?<>
        {latest.requester && <button onClick={()=>setPending({token,revision,action:'withdraw'})}>Withdraw</button>}
        {history?.admin && (!latest.requester||history.demo) ? <>
          <button className="primary-review" onClick={()=>setPending({token,revision,action:'approve'})}>Approve</button>
          <button onClick={()=>setPending({token,revision,action:'return'})}>Return</button>
        </>:<p>Waiting for another administrator.</p>}
      </>:latest?.state==='Approved'?
        latest.requester?<button className="primary-review" onClick={()=>setPending({token,revision,action:'complete'})}>Mark complete</button>:<p>Waiting for the requester to complete this task.</p>
      :<form onSubmit={event=>{
          event.preventDefault();
          const data=new FormData(event.currentTarget);
          setPending({token,revision,action:'request',reason:String(data.get('reason')),due:String(data.get('due'))});
        }}>
        <label>Reason<select name="reason">{form.reasons.map(reason=><option key={reason}>{reason}</option>)}</select></label>
        <label>Due date<input required name="due" type="date" defaultValue={localDay(new Date())}/></label>
        <button className="primary-review">Request review</button>
      </form>}
    <button disabled={busy} onClick={()=>submit({token,action:'history'})}>Reload history</button>
    {history && history.entries.length>0 && <details><summary>Recent history ({history.entries.length})</summary>
      {history.entries.map(entry=><p key={entry.revision}><strong>{entry.state}</strong> · {entry.mine?'You':'Team member'}<br/>
        {entry.reason} · {new Date(entry.createdAt).toLocaleString()}</p>)}</details>}
  </section>;
}

async function fetchHistory(input:Command,entity:Entity,demoKey?:string,signal?:AbortSignal){
  if(process.env.NEXT_PUBLIC_TEMPORARY_DEMO==="true" && demoKey?.startsWith("morph:sample-review:v1:")){
    return simulateReview(localStorage,demoKey,entity,input);
  }
  const response=await authenticatedFetch('/api/record-review',{method:'POST',signal,
    headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
  const result=await response.json() as History & {error?:string};
  if(!response.ok)throw new Error(result.error || 'Review unavailable');
  return result;
}
