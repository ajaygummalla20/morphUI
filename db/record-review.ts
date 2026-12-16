import {and,desc,eq,inArray,max} from 'drizzle-orm';
import {SignJWT,jwtVerify} from 'jose';
import {activeConnectorFor,getAppStateDb,type AppActor} from './app-state';
import {reviewEvents as events} from './app-state-schema';
import {SecurityError,assertRole} from '../lib/server/security';
import {demoMode} from '../lib/auth/session';
import {forms,type Command,type Entity,type Entry,type Receipt,type ReviewState} from '../lib/workspaces/review-actions';
import type {DynamicWorkspaceResponse} from '../lib/workspaces/dynamic';

const bytes=new TextEncoder();
function secret(){
  const key=demoMode()?'synthetic-only-record-review-demo':process.env.MORPH_REVIEW_SECRET;
  return key && key.length>=32 ? bytes.encode(key) : null;
}
const invalid=()=>new SecurityError(403,'review_unavailable','Refresh this workspace to check your record access.');
const stale=()=>new SecurityError(409,'review_changed','The review changed. Reload its history before continuing.');

export async function issueReceipts(actor:AppActor,connector:string,primary:string,response:DynamicWorkspaceResponse):Promise<Receipt[]|undefined>{
  const key=secret();
  const table=response.spec.blocks.find(block=>block.type==='table');
  if(!key || actor.role==='viewer' || !table || !table.rows.length || response.queryPlan.analysis ||
    response.presentation?.tableLayout!=='records' || !response.gateway || response.gateway.maskedFields.includes(primary))return;
  const ids=table.rows.map(row=>row[primary]);
  if(ids.some(id=>typeof id!=='string'||!id.trim())||new Set(ids).size!==ids.length)return;
  const entity=response.queryPlan.entity;
  const mac=await crypto.subtle.importKey('raw',key,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const keys=await Promise.all(ids.map(async id=>{
    const value=JSON.stringify(['record-v1',actor.organizationId,connector,entity,id]);
    return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',mac,bytes.encode(value))),v=>v.toString(16).padStart(2,'0')).join('');
  }));
  const current=new Map<string,ReviewState>();
  const db=getAppStateDb();
  for(let i=0;i<keys.length;i+=90){
    const rows=await db.select({key:events.recordKey,state:events.state,latest:max(events.revision)}).from(events)
      .where(and(eq(events.organizationId,actor.organizationId),inArray(events.recordKey,keys.slice(i,i+90))))
      .groupBy(events.recordKey);
    for(const row of rows)if(!current.has(row.key))current.set(row.key,row.state as ReviewState);
  }
  return Promise.all(keys.map(async recordKey=>({
    ...(demoMode() && process.env.NEXT_PUBLIC_TEMPORARY_DEMO==="true"
      ? {demoKey:"morph:sample-review:v1:"+recordKey} : {state:current.get(recordKey)}),
    token:await new SignJWT({recordKey,entity,connector,org:actor.organizationId})
      .setProtectedHeader({alg:'HS256'}).setSubject(actor.id).setAudience('morph-record-review')
      .setIssuedAt().setExpirationTime('10m').sign(key),
  })));
}

export async function review(actor:AppActor,input:Command){
  assertRole(actor.role,'member');
  const key=secret();
  if(!key)throw invalid();
  const {payload}=await jwtVerify(input.token,key,{algorithms:['HS256'],subject:actor.id,audience:'morph-record-review',requiredClaims:['exp']})
    .catch(()=>{throw invalid();});
  const {recordKey,org}=payload;
  const entity=payload.entity as Entity;
  const {connector,entities}=await activeConnectorFor(actor);
  if(org!==actor.organizationId || connector.id!==payload.connector || !entities.includes(entity) || typeof recordKey!=='string')throw invalid();
  const db=getAppStateDb();
  const load=()=>db.query.reviewEvents.findMany({where:and(eq(events.organizationId,org),eq(events.recordKey,recordKey)),
    orderBy:desc(events.revision),limit:30});
  let history=await load();
  if(input.action!=='history'){
    const last=history[0];
    if(input.revision!==(last?.revision??0))throw stale();
    const own=last?.requesterId===actor.id;
    const state=last?.state;
    const form=forms[entity];
    let next:ReviewState;
    if(input.action==='request'){
      if(state==='Pending'||state==='Approved')throw stale();
      if(!form.reasons.some(r=>r===input.reason))throw new SecurityError(400,'reason','Choose an available reason.');
      next='Pending';
    }else if(input.action==='withdraw' && own && state==='Pending')next='Withdrawn';
    else if(input.action==='complete' && own && state==='Approved')next='Completed';
    else if((input.action==='approve'||input.action==='return') && state==='Pending' && actor.role==='admin' && (!own||demoMode()))
      next=input.action==='approve'?'Approved':'Returned';
    else throw new SecurityError(403,'decision_denied','This step requires a different reviewer or review status.');
    const result=await db.insert(events).values({
      organizationId:org,recordKey,revision:input.revision+1,actorId:actor.id,
      requesterId:input.action==='request'?actor.id:last.requesterId,
      kind:form.kind,reason:input.action==='request'?input.reason:last.reason,due:input.action==='request'?input.due:last.due,
      state:next,createdAt:new Date().toISOString(),
    }).onConflictDoNothing().returning({revision:events.revision});
    if(!result.length)throw stale();
    history=await load();
  }
  const entries:Entry[]=history.map(({revision,actorId,requesterId,kind,reason,due,state,createdAt})=>({
    revision,kind,reason,due,state:state as ReviewState,createdAt,mine:actorId===actor.id,requester:requesterId===actor.id,
  }));
  return {entries,demo:demoMode(),admin:actor.role==='admin'};
}
