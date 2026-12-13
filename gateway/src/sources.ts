import {z} from 'zod';
import {gatewayAggregateRowSchema, type GatewayQueryPlan} from '../../lib/gateway/contract.js';
import {semanticEntityNameSchema} from '../../lib/catalog/semantic.js';
import {createQueryExecutor,type QueryExecutor} from './database.js';

const source = z.discriminatedUnion('kind',[
  z.strictObject({kind:z.literal('postgres'),url:z.url({protocol:/^postgres(ql)?$/})}),
  z.strictObject({kind:z.literal('api'),url:z.url({protocol:/^https$/}).refine(value=>{
    const url=new URL(value);
    return !url.username&&!url.password&&!url.search&&!url.hash;
  }),token:z.string().min(24).max(4096)}),
]);
const routes=z.partialRecord(semanticEntityNameSchema,source);
export type ReadContext={
  organizationId:string;subjectId:string;
} & ({kind:'probe';entity:GatewayQueryPlan['entity'];fields:string[]}|{kind:'read';plan:GatewayQueryPlan});

async function limitedBody(response:Response){
  if(!response.ok || !response.body)throw new Error('Source unavailable');
  const reader=response.body.getReader();
  const decoder=new TextDecoder();
  let text='',size=0;
  for(;;){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>2_000_000){await reader.cancel();throw new Error('Source response too large');}
    text+=decoder.decode(value,{stream:true});
  }
  return JSON.parse(text+decoder.decode());
}

export async function apiRead(config:Extract<z.infer<typeof source>,{kind:'api'}>,context:ReadContext){
  const response=await fetch(config.url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),
    headers:{authorization:'Bearer '+config.token,'content-type':'application/json'},
    body:JSON.stringify(context)});
  const body=await limitedBody(response);
  if(context.kind==='probe'){
    z.strictObject({ready:z.literal(true)}).parse(body);
    return [];
  }
  const {plan}=context;
  const cell=z.union([z.string().max(8192),z.number(),z.null()]);
  const row=plan.analysis?gatewayAggregateRowSchema:z.strictObject(Object.fromEntries(plan.fields.map(field=>[field,cell])));
  return z.strictObject({rows:z.array(row).max(plan.rowLimit)}).parse(body).rows;
}

// Deployment configuration is the sole source of routing. A failing route never
// falls back to another database. The API receives an authorized plan, never SQL.
export function createSources(primary:string,raw?:string,connect=createQueryExecutor){
  let config:z.infer<typeof routes>;
  try{config=routes.parse(raw===undefined?{}:JSON.parse(raw));}
  catch{throw new Error('Invalid Gateway source configuration');}
  const db=connect(primary);
  const pools=new Map<string,ReturnType<typeof connect>>();
  const execute:QueryExecutor=async(query,context)=>{
    if(!context)throw new Error('Missing source context');
    const entity=context.kind==='probe'?context.entity:context.plan.entity;
    const route=config[entity];
    if(!route)return db.execute(query);
    if(route.kind==='api')return apiRead(route,context);
    const pool=pools.get(entity)??connect(route.url);
    pools.set(entity,pool);
    return pool.execute(query);
  };
  return {execute,close:async()=>{await Promise.all([db,...pools.values()].map(pool=>pool.close()));}};
}
