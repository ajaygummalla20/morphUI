import {and,eq,sql} from 'drizzle-orm';
import {personalFlows as flows,personalLayouts as layouts,savedWorkspaces as views} from './app-state-schema';
import {getAppStateDb,type AppActor} from './app-state';
import {SecurityError,assertRole} from '../lib/server/security';
import type {PersonalAction} from '../lib/workspaces/personal';

export async function applyPersonal(actor:AppActor,input:PersonalAction) {
  const db=getAppStateDb();
  const owner={organizationId:actor.organizationId,userId:actor.id};
  if(input.action==='layout'){
    await db.insert(layouts).values({...owner,entity:input.entity,layout:input.layout})
      .onConflictDoUpdate({target:[layouts.organizationId,layouts.userId,layouts.entity],set:{layout:input.layout}});
    return;
  }
  assertRole(actor.role,'member');
  if(input.action==='schedule'){
    const view=await db.query.savedWorkspaces.findFirst({where:and(eq(views.id,input.workspaceId),
      eq(views.organizationId,actor.organizationId),eq(views.ownerUserId,actor.id))});
    if(!view) throw new SecurityError(403,'private_view','Choose a saved workspace you own.');
    await db.insert(flows).values({...owner,id:crypto.randomUUID(),workspaceId:view.id,
      steps:input.steps,due:input.due,priority:input.priority});
    return;
  }
  const where=and(eq(flows.id,input.id),eq(flows.organizationId,actor.organizationId),
    eq(flows.userId,actor.id),eq(flows.version,input.version));
  const conflict=new SecurityError(409,'flow_changed','Reload your queue before making another change.');
  const flow=await db.query.personalFlows.findFirst({where});
  if(!flow) throw conflict;
  if(input.action==='progress' && input.move==='remove'){
    if(!(await db.delete(flows).where(where).returning({id:flows.id})).length)throw conflict;
    return;
  }
  const position=flow.position+(input.action==='reschedule'?0:input.move==='advance'?1:-1);
  if(position<0 || position>flow.steps.length)throw conflict;
  const result=await db.update(flows).set({position,version:sql`${flows.version}+1`,
    ...(input.action==='reschedule'?{due:input.due,priority:input.priority}:{})})
    .where(where).returning({id:flows.id});
  if(!result.length)throw conflict;
}
