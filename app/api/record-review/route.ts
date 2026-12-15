import {ZodError} from 'zod';
import {guardRequest} from '@/lib/auth/session';
import {ensureAppActor} from '@/db/app-state';
import {command} from '@/lib/workspaces/review-actions';
import {review} from '@/db/record-review';
import {readJsonLimited,securityResponse} from '@/lib/server/security';

export async function POST(request:Request){
  try{
    await guardRequest(request,'record_review','member',40);
    const actor=await ensureAppActor(request);
    const input=command.parse(await readJsonLimited(request,4096));
    return Response.json(await review(actor,input),{headers:{'Cache-Control':'no-store'}});
  }catch(error){
    const denied=securityResponse(error);
    if(denied)return denied;
    const invalid=error instanceof ZodError||error instanceof SyntaxError;
    return Response.json({error:invalid?'Check the review form.':'Review service unavailable. Reload history before retrying.'},{status:invalid?400:503});
  }
}
