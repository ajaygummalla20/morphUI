'use client';
import {ListChecks,ChevronDown} from 'lucide-react';
import {useState} from 'react';
import type {SavedWorkspaceRecord} from '@/lib/app-state/types';
import {localDay,orderFlows,planSteps,priorities,type Flow,type PersonalAction} from '@/lib/workspaces/personal';

export function PersonalQueue({items,flows,open,busy,refresh,mutate}:{
  items:SavedWorkspaceRecord[];flows:Flow[];open:(item:SavedWorkspaceRecord)=>void;busy:boolean;
  refresh:()=>Promise<void>;mutate:(action:PersonalAction)=>Promise<void>;
}){
  const [pending,setPending]=useState(false);
  const [message,report]=useState('');
  const [description,describe]=useState('Review records, then call customers, then follow up');
  const [editing,edit]=useState('');
  const [removing,remove]=useState('');
  const today=localDay(new Date());
  const plan=planSteps(description);
  const owned=items.filter(item=>item.canEdit!==false);
  const sorted=orderFlows(flows);
  const next=sorted.find(flow=>flow.position<flow.steps.length);
  const byId=(id:string)=>items.find(item=>item.id===id);
  const suggested=next && byId(next.workspaceId);
  const pinned=items.find(item=>item.pinned);

  async function commit(action?:PersonalAction){
    if(pending)return;
    setPending(true);report('');
    let written=false;
    try{
      if(action){await mutate(action); written=true;edit('');remove('');}
      await refresh();
      report(action?'Queue updated':'Queue refreshed');
    }catch{
      report(written?'Saved. Refresh the list to see changes.':'Could not confirm changes. Refresh before retrying.');
    }finally{setPending(false);}
  }

  function schedule(flow?:Flow){
    return <form onSubmit={event=>{
      event.preventDefault();
      const data=new FormData(event.currentTarget);
      const fields={due:String(data.get('due')),priority:data.get('priority')==='High'?'High' as const:'Normal' as const};
      if(flow)void commit({action:'reschedule',id:flow.id,version:flow.version,...fields});
      else if(plan.length)void commit({action:'schedule',workspaceId:String(data.get('workspace')),steps:plan,...fields});
    }}>
      {!flow && <>
        <label>My saved workspace<select name="workspace" required>{owned.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <label className="flow-description">Describe the steps<input maxLength={220} value={description} onChange={e=>describe(e.target.value)} required/></label>
      </>}
      <label>Due date<input type="date" name="due" required defaultValue={flow?.due??today}/></label>
      <label>Priority<select name="priority" defaultValue={flow?.priority}>{priorities.map(p=><option key={p}>{p}</option>)}</select></label>
      {!flow && <p aria-live="polite">{plan.length?plan.join(' → '):'Use up to six steps separated by “then”. Try review, call, follow up, reconcile, verify or prepare a report.'}</p>}
      <button className="flow-primary" disabled={pending||(!flow&&!plan.length)}>{flow?'Save changes':'Add checklist'}</button>
      {flow && <button type="button" onClick={()=>edit('')}>Cancel</button>}
    </form>;
  }

  return <section className="personal-queue" aria-label="Personal queue">
    {suggested && next ? <button disabled={busy} onClick={()=>open(suggested)}>
      {next.due<today?'Overdue':next.due===today?'Today':next.due} · {next.steps[next.position]} · {suggested.title} ↗
    </button> : pinned && <button disabled={busy} onClick={()=>open(pinned)}>Resume pinned workspace · {pinned.title} ↗</button>}
    <details>
      <summary><ListChecks size={16}/> My work <b>{flows.filter(f=>f.position<f.steps.length).length}</b><ChevronDown size={14}/></summary>
      <p>Private checklists sync across devices. You carry out each step yourself. Opening a workspace checks permissions again.</p>
      <button disabled={pending} onClick={()=>void commit()}>Refresh queue</button>
      <span role="status">{message}</span>
      {owned.length ? schedule() : <p>Save a workspace to start a checklist.</p>}
      {sorted.length>0 && <div className="flow-grid"><table>
        <thead><tr>{['Workspace','Next step','Due','Priority','Actions'].map(label=><th key={label}>{label}</th>)}</tr></thead>
        <tbody>{sorted.map(flow=>{
          const view=byId(flow.workspaceId);
          const done=flow.position===flow.steps.length;
          const move=(move:'advance'|'undo'|'remove')=>void commit({action:'progress',id:flow.id,version:flow.version,move});
          return <tr key={flow.id}>{editing===flow.id ? <td colSpan={5}>{schedule(flow)}</td> : <>
            <td><button disabled={!view||busy} onClick={()=>view&&open(view)}>{view?.title??'Unavailable'} ↗</button></td>
            <td><details><summary>{done?'Completed':flow.steps[flow.position]} · {flow.position}/{flow.steps.length}</summary>
              {flow.steps.map((step,index)=><p key={index}>{index<flow.position?'✓':index+1} {step}</p>)}</details></td>
            <td>{!done && flow.due<today && <strong>Overdue </strong>}{flow.due}</td><td>{flow.priority}</td>
            <td>{removing===flow.id ? <>
              <button disabled={pending} onClick={()=>move('remove')}>Confirm removal</button>
              <button onClick={()=>remove('')}>Cancel</button></> : <>
              {!done && <button className="flow-primary" disabled={pending} onClick={()=>move('advance')}>Complete step</button>}
              {flow.position>0 && <button disabled={pending} onClick={()=>move('undo')}>Undo</button>}
              <button onClick={()=>edit(flow.id)}>Edit</button>
              <button onClick={()=>remove(flow.id)}>Remove</button>
            </>}</td>
          </>}</tr>;
        })}</tbody>
      </table></div>}
    </details>
  </section>;
}
