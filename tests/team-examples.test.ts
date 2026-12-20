import {test,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {teamExamples,teamRequest} from '../lib/workspaces/team-examples';
import {contextFromResponse,type WorkspaceContext} from '../lib/workspaces/context';
import type {DynamicWorkspaceResponse} from '../lib/workspaces/dynamic';
import {POST} from '../app/api/workspaces/generate/route';

beforeEach(async()=>{
  const {env}=await import('cloudflare:workers');
  await (env as unknown as {DB:{prepare:(sql:string)=>{run:()=>Promise<unknown>}}}).DB.prepare('DELETE FROM request_limits').run();
});

async function generate(prompt:string,context?:WorkspaceContext){
  const response=await POST(new Request('http://localhost/api/workspaces/generate',{
    method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost'},
    body:JSON.stringify({prompt,context})
  }));
  const result=await response.json();
  assert.equal(response.status,200,JSON.stringify(result.error));
  return result as DynamicWorkspaceResponse;
}

test('four teams see the same active policies with the requested measures',async()=>{
  for(const [team,,prompt] of teamExamples){
    const result=await generate(prompt);
    const plan=result.queryPlan;
    assert.equal(plan.entity,'policies');
    assert.deepEqual(plan.filters,[{field:'status',operator:'equals',value:'active'}]);
    assert.equal(result.spec.blocks.length,1);
    const block=result.spec.blocks[0];
    if(team==='Finance'||team==='Operations'){
      assert.ok(block.type==='table');
      assert.equal(block.rows.length,team==='Finance'?4:20);
      if(team==='Finance'){
        assert.equal(plan.groupBy,'branch');
        assert.equal(block.rows.reduce((sum,row)=>sum+Number(row.total_value),0),1229000);
      }
      continue;
    }
    assert.ok(block.type==='chart');
    assert.equal(block.variant,team==='Leadership'?'bar':'donut');
    assert.equal(plan.groupBy,team==='Leadership'?'product':'relationship_manager');
    assert.equal(block.valueFormat,'number');
    assert.equal(block.items.reduce((sum,item)=>sum+item.value,0),20);
    const table=await generate('Table only',contextFromResponse(result));
    assert.deepEqual(table.queryPlan,plan);
    assert.equal(table.spec.blocks[0].type,'table');
  }
});



test('switching teams retains a restricted portfolio through aggregate and record views',async()=>{
  let result=await generate('List individual active policies above ₹50,000 as a table only.');
  const filters=result.queryPlan.filters;
  assert.equal(filters.length,2);
  for(const team of ['Leadership','Sales','Finance','Operations'] as const){
    result=await generate(teamRequest(team),contextFromResponse(result));
    assert.deepEqual(result.queryPlan.filters,filters);
    assert.equal(result.queryPlan.analysis?.metricId,team==='Operations'?undefined:team==='Finance'?'written_premium':'policy_count');
    assert.equal(result.spec.blocks[0].type,['Finance','Operations'].includes(team)?'table':'chart');
  }
});

test('reviewing a team change runs the same filtered definition',async t=>{
  const previous=process.env.MORPH_AI_PLANNER_ENABLED;
  process.env.MORPH_AI_PLANNER_ENABLED='false';
  t.after(()=>{if(previous===undefined)delete process.env.MORPH_AI_PLANNER_ENABLED;else process.env.MORPH_AI_PLANNER_ENABLED=previous;});
  const call=async(input:unknown)=>{
    const response=await POST(new Request('http://localhost/api/workspaces/generate',{
      method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost'},body:JSON.stringify(input)
    }));
    const payload=await response.json();
    assert.equal(response.status,200,JSON.stringify(payload.error));
    return payload;
  };
  const start=await generate('List individual active policies above ₹50,000 as a table only.');
  for(const [team] of teamExamples){
    const prompt=teamRequest(team);
    const review=await call({prompt,context:contextFromResponse(start),action:'review'});
    assert.equal(review.spec,undefined);
    assert.deepEqual(review.definition.context.plan.filters,start.queryPlan.filters);
    const result=await call({prompt,action:'run_reviewed',reviewedPlan:review.definition});
    assert.deepEqual(result.queryPlan,review.definition.context.plan);
  }
});
