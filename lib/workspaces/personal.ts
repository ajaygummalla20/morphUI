import {z} from 'zod';
import {layouts} from './record-view';

export const steps=['Review','Call','Follow up','Reconcile','Verify','Prepare report'] as const;
export const priorities=['Normal','High'] as const;
const scheduling={due:z.iso.date(),priority:z.enum(priorities)};
const versioned={id:z.uuid(),version:z.number().int().positive()};
export const personalActions=[
  z.strictObject({action:z.literal('layout'),entity:z.enum(['policies','claims','endorsements']),layout:z.enum(layouts)}),
  z.strictObject({action:z.literal('schedule'),workspaceId:z.uuid(),steps:z.array(z.enum(steps)).min(1).max(6),...scheduling}),
  z.strictObject({action:z.literal('reschedule'),...versioned,...scheduling}),
  z.strictObject({action:z.literal('progress'),...versioned,move:z.enum(['advance','undo','remove'])}),
] as const;
export type PersonalAction=z.infer<typeof personalActions[number]>;
export type Flow={id:string;workspaceId:string;version:number;due:string;priority:string;steps:string[];position:number};

// The preview is a checklist of human actions. Unrecognized instructions never execute.
export function planSteps(description:string) {
  const parts=description.toLowerCase().trim().replace(/[.!]$/,'').split(/\s*(?:,\s*(?:then\s+)?|\b(?:and then|then|and)\b|→)\s*/);
  const rules=[
    /^(review|check|inspect)( (the )?(records|claims|policies|endorsements|rows))?$/,
    /^(call|contact)( (the )?(customers?|clients?))?$/,
    /^follow[ -]?up( with (the )?(customers?|clients?))?$/,
    /^reconcile( (the )?payments)?$/,
    /^verify( (the )?(details|records))?$/,
    /^(prepare|write) (a |the )?report$/,
  ];
  const plan=parts.map(part=>steps[rules.findIndex(rule=>rule.test(part))]);
  return plan.length<=6 && plan.every(Boolean) ? plan : [];
}

export function localDay(date:Date) {
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,10);
}

export function orderFlows(flows:Flow[]) {
  return [...flows].sort((a,b)=>Number(a.position===a.steps.length)-Number(b.position===b.steps.length)
    || a.due.localeCompare(b.due) || a.priority.localeCompare(b.priority));
}
