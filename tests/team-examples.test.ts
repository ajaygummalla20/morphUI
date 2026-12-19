import {test} from 'node:test';
import assert from 'node:assert/strict';
import {teamExamples} from '../lib/workspaces/team-examples';
import {contextFromResponse,type WorkspaceContext} from '../lib/workspaces/context';
import type {DynamicWorkspaceResponse} from '../lib/workspaces/dynamic';
import {POST} from '../app/api/workspaces/generate/route';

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
