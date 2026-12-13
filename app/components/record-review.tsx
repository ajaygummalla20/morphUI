import type {ReactNode} from 'react';
import {nextPending, stages, type Stage} from '@/lib/workspaces/record-view';

type Item = {id:number; fields:{key:string; label:string; value:ReactNode}[]};

export function RecordReview({items, focus, marks, selected, select, change, details}:{
  items:Item[];
  focus:boolean;
  marks:Record<number,Stage>;
  selected:number;
  select:(id:number)=>void;
  change:(marks:Record<number,Stage>)=>void;
  details:(id:number)=>void;
}) {
  const stageOf = (id:number) => marks[id] ?? stages[0];
  const position = Math.max(0, items.findIndex(item => item.id === selected));
  const reviewed = items.filter(item => stageOf(item.id) === 'Reviewed').length;

  function move(id:number, stage:Stage) {
    const updated = {...marks, [id]:stage};
    change(updated);
    if (focus && stage !== 'To review') {
      select(nextPending(items.map(item=>item.id),id,updated) ?? id);
    }
  }

  function card({id,fields}:Item) {
    const label = 'Record ' + (id+1);
    return <article className="review-item" key={id} aria-label={label}>
      <button className="review-link" onClick={()=>details(id)}>{label} ↗</button>
      <dl>{(focus ? fields : fields.slice(0,4)).map(field =>
        <div key={field.key}><dt>{field.label}</dt><dd>{field.value}</dd></div>)}</dl>
      <div className="review-actions">{stages.map(stage =>
        <button key={stage} aria-pressed={stageOf(id)===stage}
          onClick={()=>move(id,stage)}>{stage}</button>)}</div>
    </article>;
  }

  return <section className="record-review" aria-label="Personal review">
    <div className="review-summary">
      <strong role="status">{reviewed} of {items.length} matching rows reviewed</strong>
      <span>Personal marks clear when you leave or refresh. Source records stay unchanged.</span>
    </div>
    {!items.length ? <p>No matching rows to review.</p> : focus ?
      <div className="review-focus">
        <div className="table-pagination">
          <button disabled={!position} onClick={()=>select(items[position-1].id)}>Previous</button>
          <span>{position+1} / {items.length} · {stageOf(items[position].id)}</span>
          <button disabled={position===items.length-1} onClick={()=>select(items[position+1].id)}>Next</button>
        </div>
        {card(items[position])}
      </div> :
      <div className="review-lanes">{stages.map(stage=>{
        const lane = items.filter(item=>stageOf(item.id)===stage);
        return <section key={stage} aria-label={stage}>
          <h4>{stage} · {lane.length}</h4>
          {lane.length ? lane.map(card) : <p>No rows</p>}
        </section>;
      })}</div>}
  </section>;
}
