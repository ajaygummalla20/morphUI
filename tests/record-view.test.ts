import {test} from 'node:test';
import assert from 'node:assert/strict';
import {layoutKey, readLayout, requestedLayout, nextPending} from '../lib/workspaces/record-view';

test('device defaults are isolated by organization, user and dataset', t=>{
  const key=layoutKey('a','b','claims');
  const data=new Map([[key,'Focus']]);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(id:string)=>data.get(id)}});
  t.after(()=>Reflect.deleteProperty(globalThis,'localStorage'));
  assert.equal(readLayout(key),'Focus');
  for(const other of [layoutKey('c','b','claims'),layoutKey('a','d','claims'),layoutKey('a','b','policies')]){
    assert.equal(readLayout(other),'Table');
  }
  data.set(key,'invalid');
  assert.equal(readLayout(key),'Table');
});

test('focus advances through matching rows, wraps and stops when done',()=>{
  assert.equal(nextPending([4,1,2],1,{1:'Reviewed',2:'Flagged'}),4);
  assert.equal(nextPending([4,1,2],4,{4:'Reviewed',1:'To review'}),1);
  assert.equal(nextPending([4,1],4,{4:'Reviewed',1:'Flagged'}),undefined);
  assert.equal(nextPending([],4,{}),undefined);
});

test('requested record layouts override defaults only when specified',()=>{
  assert.equal(requestedLayout('List policies in a table'),'Table');
  assert.equal(requestedLayout('Show a review board'),'Board');
  assert.equal(requestedLayout('Show one record at a time'),'Focus');
  assert.equal(requestedLayout('List active policies'),undefined);
});
