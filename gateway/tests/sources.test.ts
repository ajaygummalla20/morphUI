import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSources,type ReadContext} from '../src/sources.js';
const context:ReadContext={organizationId:'a',subjectId:'b',kind:'read',plan:{
  operation:'select',entity:'claims',catalogVersion:'test',fields:['status'],source:'claims',filters:[],orderBy:[],rowLimit:1,
}};
const query={text:'placeholder',values:[]};

test('database selection follows authorized entity, including probes',async()=>{
  const calls:string[]=[];
  const sources=createSources('primary',JSON.stringify({claims:{kind:'postgres',url:'postgres://replica/db'}}),
    url=>({execute:async()=>{calls.push(url);return [];},close:async()=>{}}));
  await sources.execute(query,context);
  await sources.execute(query,{kind:'probe',entity:'policies',fields:['status'],organizationId:'a',subjectId:'b'});
  assert.deepEqual(calls,['postgres://replica/db','primary']);
  await assert.rejects(sources.execute(query));
  await sources.close();
});

test('HTTPS route sends a structured plan and rejects unexpected fields or overflow',async t=>{
  const sources=createSources('primary',JSON.stringify({claims:{kind:'api',url:'https://example.org/query',token:'a'.repeat(25)}}),
    ()=>({execute:async()=>assert.fail('no fallback'),close:async()=>{}}));
  let rows:unknown=[{status:'open'}];
  t.mock.method(globalThis,'fetch',async(_url:string,init:RequestInit)=>{
    assert.equal(init.redirect,'error');
    assert.deepEqual(JSON.parse(String(init.body)),context);
    return Response.json({rows});
  });
  assert.deepEqual(await sources.execute(query,context),rows);
  rows=[{status:'open',extra:1}];
  await assert.rejects(sources.execute(query,context));
  rows=[{status:'open'},{status:'closed'}];
  await assert.rejects(sources.execute(query,context));
  await sources.close();
});
