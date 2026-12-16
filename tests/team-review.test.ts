import {test} from 'node:test';
import assert from 'node:assert/strict';
import {POST as generate} from '../app/api/workspaces/generate/route';
import {POST as submit} from '../app/api/record-review/route';
import {ensureAppActor,activeConnectorFor} from '../db/app-state';
import {review,issueReceipts} from '../db/record-review';
import type {DynamicWorkspaceResponse} from '../lib/workspaces/dynamic';
import {contextFromResponse} from '../lib/workspaces/context';

const req=(data:unknown)=>new Request('http://localhost/api/workspaces/generate',{method:'POST',
  headers:{'Content-Type':'application/json',Origin:'http://localhost'},body:JSON.stringify(data)});
async function records(){
  const response=await generate(req({prompt:'List individual active policy records in a table only'}));
  assert.equal(response.status,200);
  return await response.json() as DynamicWorkspaceResponse;
}

test('review receipts stay out of saved definitions and stale or forged decisions fail',async()=>{
  const data=await records();
  const token=data.receipts![0].token;
  assert.ok(!JSON.stringify(contextFromResponse(data)).includes(token));
  const decision={token,revision:0,action:'request',reason:'Renewal reminder',due:'2027-04-01'};
  assert.equal((await submit(req({...decision,reason:'other'}))).status,400);
  assert.equal((await submit(req({...decision,token:token+'xx'}))).status,403);
  assert.equal((await submit(req({...decision,record:'untrusted'}))).status,400);
  assert.equal((await submit(req(decision))).status,200);
  assert.equal((await submit(req(decision))).status,409);
  assert.equal((await submit(req({token,revision:1,action:'withdraw'}))).status,200);
  const next=await records();
  assert.equal(next.receipts![0].state,'Withdrawn');
  assert.equal(next.receipts![1].state,undefined);
});

test('production decisions require a separate admin and authorized record receipts',async t=>{
  const data=await records();
  const actor=await ensureAppActor(req({}));
  const {connector}=await activeConnectorFor(actor);
  const old={...process.env};
  t.after(()=>{process.env.MORPH_AUTH_MODE=old.MORPH_AUTH_MODE;delete process.env.MORPH_REVIEW_SECRET;});
  process.env.MORPH_AUTH_MODE='oidc';
  delete process.env.MORPH_REVIEW_SECRET;
  const get=(user:typeof actor)=>issueReceipts(user,connector.id,'policy_number',data);
  assert.equal(await get(actor),undefined);
  process.env.MORPH_REVIEW_SECRET=crypto.randomUUID();
  const peer={...actor,id:'other-admin'};
  const token=(await get(actor))![1].token;
  const second=(await get(peer))![1].token;
  const result=await review(actor,{action:'request',token,revision:0,reason:'Renewal reminder',due:'2027-03-01'});
  assert.equal(result.entries[0].state,'Pending');
  await assert.rejects(review(actor,{action:'approve',token,revision:1}));
  await assert.rejects(review(peer,{action:'approve',token,revision:1}));
  await assert.rejects(review({...peer,role:'member'},{action:'approve',token:second,revision:1}));
  await assert.rejects(review({...peer,organizationId:'other'},{action:'history',token:second}));
  await review(peer,{action:'approve',token:second,revision:1});
  const final=await review(actor,{action:'complete',token,revision:2});
  assert.deepEqual(final.entries.map(x=>x.state),['Completed','Approved','Pending']);
  data.gateway!.maskedFields=['policy_number'];
  assert.equal(await get(actor),undefined);
});

test('temporary preview restores simulated history on the same device without storing receipts or rows',async t=>{
  const previous=process.env.NEXT_PUBLIC_TEMPORARY_DEMO;
  process.env.NEXT_PUBLIC_TEMPORARY_DEMO='true';
  t.after(()=>{if(previous===undefined)delete process.env.NEXT_PUBLIC_TEMPORARY_DEMO;else process.env.NEXT_PUBLIC_TEMPORARY_DEMO=previous;});
  const {simulateReview,readDemoHistory}=await import('../lib/workspaces/demo-history');
  const data=await records();
  const {demoKey,token}=data.receipts![0];
  assert.ok(demoKey);
  const values=new Map<string,string>();
  const store={getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>{values.set(k,v);}};
  const request={token,revision:0,action:'request' as const,reason:'Renewal reminder',due:'2027-01-02'};
  simulateReview(store,demoKey,'policies',request);
  assert.throws(()=>simulateReview(store,demoKey,'policies',request));
  simulateReview(store,demoKey,'policies',{token,revision:1,action:'approve'});
  simulateReview(store,demoKey,'policies',{token,revision:2,action:'complete'});
  const reopened=await records();
  assert.equal(reopened.receipts![0].demoKey,demoKey);
  assert.deepEqual(readDemoHistory(store,reopened.receipts![0].demoKey!).map(e=>e.state),['Completed','Approved','Pending']);
  assert.deepEqual(readDemoHistory(store,reopened.receipts![1].demoKey!),[]);
  assert.ok(!values.get(demoKey)!.includes(token));
});

test('preview startup keeps only sample review keys and sign-out clears them',async t=>{
  const {clearLegacyCache}=await import('../app/components/session-gate');
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const previous=process.env.NEXT_PUBLIC_TEMPORARY_DEMO;
  const key='morph:sample-review:v1:'+'a'.repeat(64);
  const storage:Record<string,unknown>={[key]:'history','morph:sample-review:v1:invalid':'invalid',morphLegacy:'old',other:'keep'};
  Object.defineProperty(storage,'removeItem',{value:(name:string)=>{delete storage[name];}});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage});
  t.after(()=>{
    if(old)Object.defineProperty(globalThis,'localStorage',old);else Reflect.deleteProperty(globalThis,'localStorage');
    if(previous===undefined)delete process.env.NEXT_PUBLIC_TEMPORARY_DEMO;else process.env.NEXT_PUBLIC_TEMPORARY_DEMO=previous;
  });
  process.env.NEXT_PUBLIC_TEMPORARY_DEMO='true';
  clearLegacyCache(true);
  assert.deepEqual(Object.keys(storage),[key,'other']);
  clearLegacyCache();
  assert.deepEqual(Object.keys(storage),['other']);
  storage[key]='test';
  process.env.NEXT_PUBLIC_TEMPORARY_DEMO='false';
  clearLegacyCache(true);
  assert.deepEqual(Object.keys(storage),['other']);
});
