import {z} from 'zod';

export const forms = {
  policies: {kind:'Renewal follow-up', reasons:['Renewal reminder','Coverage question','Callback requested']},
  claims: {kind:'Claim review', reasons:['Missing documents','Amount discrepancy','Check eligibility']},
  endorsements: {kind:'Endorsement review', reasons:['Verify details','Premium difference','Check effective date']},
} as const;

export type Entity=keyof typeof forms;
export const states=['Pending','Approved','Returned','Withdrawn','Completed'] as const;
export type ReviewState=typeof states[number];
export type Receipt={token:string;demoKey?:string;state?:ReviewState};
export type Entry={revision:number;kind:string;reason:string;due:string;state:ReviewState;createdAt:string;mine:boolean;requester:boolean};
const base={token:z.string().min(20).max(1800)};
const version={...base,revision:z.number().int().nonnegative()};
export const command=z.discriminatedUnion('action',[
  z.strictObject({...base,action:z.literal('history')}),
  z.strictObject({...version,action:z.literal('request'),reason:z.string().max(60),due:z.iso.date()}),
  z.strictObject({...version,action:z.enum(['approve','return','withdraw','complete'])}),
]);
export type Command=z.infer<typeof command>;
