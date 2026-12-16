import {issueReceipts} from '@/db/record-review';
import {validateWorkspaceContext} from "@/lib/workspaces/context";
import { ZodError } from "zod";
import {
  GatewayDeniedError,
  GatewayIdentityRequiredError,
  GatewayProtocolError,
  discoverGatewayCatalog,
  executeWorkspaceGateway,
} from "@/lib/gateway/client";
import {
  applyGatewayDecision,
  buildCatalogDrivenWorkspace,
  createWorkspaceQueryPlan,
  dynamicWorkspaceRequestSchema,
  UnsupportedWorkspaceRequestError,
} from "@/lib/workspaces/dynamic";
import { planWorkspaceRequestWithAi, WorkspacePlannerUnavailableError } from "@/lib/workspaces/ai-planner";
import { guardRequest, demoMode } from '@/lib/auth/session';
import { gatewayIdentityFor } from '@/lib/auth/gateway';
import { activeConnectorFor, ensureAppActor, recordWorkspaceRun } from '@/db/app-state';
import { SecurityError, securityResponse, readJsonLimited, logOperation } from '@/lib/server/security';
import {createPlanReview,validateReviewedPlan} from './reviewed-plan';

export async function generateWorkspaceResponse(request: Request, onStage: (stage: string) => void = () => {}, authorized?: Awaited<ReturnType<typeof guardRequest>>, suppliedInput?: unknown) {
  const startedAt = performance.now();
  const requestId = crypto.randomUUID();

  try {
    request.signal.throwIfAborted();
    const session = authorized ?? await guardRequest(request,'generate','viewer',12);
    const actor = demoMode()?await ensureAppActor(request):session;
    const input = dynamicWorkspaceRequestSchema.parse(suppliedInput ?? await readJsonLimited(request));
    const {connector,entities} = await activeConnectorFor(actor);
    const identity = gatewayIdentityFor(session);
    onStage("catalogue");
    const discovery = await discoverGatewayCatalog({ identity,connectorId:demoMode()?undefined:process.env.MORPH_GATEWAY_CONNECTOR_ID??connector.id,purpose:'runtime' });
    discovery.catalog.entities = discovery.catalog.entities.filter(entity=>entities.includes(entity.entity));
    discovery.catalog.relationships = discovery.catalog.relationships.filter(r=>entities.includes(r.fromEntity)&&entities.includes(r.toEntity));
    if (!discovery.catalog.entities.length) throw new SecurityError(403,'datasets_disabled','No datasets are enabled for this connector.');
    if(input.context){
      try{validateWorkspaceContext(input.context,discovery.catalog);}
      catch{throw new SecurityError(400,"invalid_workspace_context","The saved workspace no longer matches the approved catalogue. Start a new workspace.");}
    }
    const offlineDemo = demoMode() && process.env.MORPH_ALLOW_RULE_BASED_PLANNER==="true" && process.env.MORPH_AI_PLANNER_ENABLED==="false";
    let plannerResult;
    if(input.action==='run_reviewed'){
      try{
        if(offlineDemo && !input.reviewedPlan!.context.plan.analysis){
          // Reconstruct offline sample plans and compare the entire definition before authorization.
          const definition=input.reviewedPlan!;
          const candidate=await planWorkspaceRequestWithAi(input.prompt,discovery.catalog,input.limit,{
            requestId,allowFallback:true,context:definition.context,abortSignal:request.signal,
          });
          const expected=createPlanReview(candidate.plan,discovery.catalog,discovery.sourceMode);
          if(JSON.stringify(expected.definition)!==JSON.stringify(definition)) throw new Error("Changed demo definition");
          plannerResult=candidate;
        }else plannerResult={plan:validateReviewedPlan(input.reviewedPlan!,discovery.catalog),planner:{mode:'reviewed_plan' as const,model:null,validated:true as const,reason:'reviewed_definition' as const}};
      }catch{throw new SecurityError(400,'invalid_reviewed_plan','This plan no longer matches the available data or permissions. Ask Morph to review it again.');}
    }else{
    onStage("planning");
    plannerResult = await planWorkspaceRequestWithAi(
      input.prompt,
      discovery.catalog,
      input.limit,
      { requestId,clarification:input.clarification, context: input.context, abortSignal: request.signal, requireAi:input.action==='review' && !offlineDemo,allowFallback: demoMode() && process.env.MORPH_ALLOW_RULE_BASED_PLANNER === "true" },
    );
    }
    const plan = plannerResult.plan;
    request.signal.throwIfAborted();
    if(input.action==='review'){
      const review=createPlanReview(plan,discovery.catalog,discovery.sourceMode);
      logOperation('generate',requestId,'plan_review',startedAt);
      return Response.json(review,{headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
    }
    const queryPlan = createWorkspaceQueryPlan(plan);
    const catalogEntity = discovery.catalog.entities.find(
      (entity) => entity.entity === plan.entity,
    );
    if (!catalogEntity) {
      throw new GatewayProtocolError(
        "The requested entity is unavailable in the approved Gateway catalogue.",
      );
    }
    onStage("authorization");
    const execution = await executeWorkspaceGateway({
      plan,
      queryPlan,
      identity,
      catalogEntity,
      connectorId:demoMode()?undefined:process.env.MORPH_GATEWAY_CONNECTOR_ID??connector.id,
    });
    request.signal.throwIfAborted();
    onStage("rendering");
    const response = {
      ...applyGatewayDecision(
        buildCatalogDrivenWorkspace({
          plan,
          entity: catalogEntity,
          records: execution.records,
          sourceMode: execution.sourceMode,
          generatedInMs: performance.now() - startedAt,
        }),
        execution.decision,
        execution.sourceMode,
      ),
      planner: plannerResult.planner,
      chartValue: plan.chartValue,
    };

    await recordWorkspaceRun(actor,{prompt:input.prompt,response,status:'succeeded',durationMs:Math.round(performance.now()-startedAt)});
    logOperation('generate',requestId,plannerResult.planner.mode,startedAt);
    const receipts=await issueReceipts(actor,connector.id,catalogEntity.primaryKey,response);
    return Response.json({...response,receipts}, {
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Morph-Data-Mode": execution.sourceMode,
        "X-Morph-Policy-Version": execution.decision.policyVersion,
        "X-Morph-Decision-Id": execution.decision.decisionId,
        "X-Morph-Planner-Mode": plannerResult.planner.mode,
      },
    });
  } catch (error) {
    if (request.signal.aborted) {
      logOperation('generate',requestId,'cancelled',startedAt);
      return Response.json({error:'Workspace generation was cancelled.',code:'workspace_cancelled'}, {status:499,headers:{'Cache-Control':'no-store'}});
    }
    logOperation('generate',requestId,error instanceof SecurityError?error.code:error instanceof WorkspacePlannerUnavailableError?`ai_planner_${error.failureCode}`:'failed',startedAt);
    const denied=securityResponse(error); if (denied) return denied;
    if (error instanceof WorkspacePlannerUnavailableError) {
      console.error(JSON.stringify({type:"morph_planner_error",requestId,entryPoint:new URL(request.url).pathname,code:`ai_planner_${error.failureCode}`,durationMs:Math.round(performance.now()-startedAt)}));
      return Response.json({ error: error.message, code: `ai_planner_${error.failureCode}`,requestId }, { status: 503, headers: { "Cache-Control": "no-store","X-Morph-Request-Id":requestId } });
    }
    if (error instanceof GatewayIdentityRequiredError) {
      return Response.json(
        {
          error: error.message,
          code: "client_identity_required",
        },
        {
          status: 401,
          headers: { "Cache-Control": "no-store" },
        },
      );
    }
    if (error instanceof GatewayDeniedError) {
      return Response.json(
        {
          error: error.message,
          code: error.reasonCode,
          decisionId: error.decisionId,
          policyVersion: error.policyVersion,
        },
        {
          status: 403,
          headers: {
            "Cache-Control": "no-store",
            "X-Morph-Decision-Id": error.decisionId,
          },
        },
      );
    }
    if (error instanceof UnsupportedWorkspaceRequestError) {
      return Response.json(
        {
          error: error.message,
          code: "unsupported_workspace_request",
          suggestions: error.suggestions,
        },
        { status: 422 },
      );
    }
    if (error instanceof ZodError || error instanceof SyntaxError) {
      return Response.json(
        {
          error: "The workspace request is invalid.",
          code: "invalid_workspace_request",
        },
        { status: 400 },
      );
    }
    if (error instanceof GatewayProtocolError) {
      return Response.json(
        {
          error:
            "The client Gateway returned an invalid response. No data was displayed.",
          code: "gateway_protocol_error",
        },
        { status: 502 },
      );
    }

    return Response.json(
      {
        error:
          "The client Gateway is temporarily unavailable. No partial data was returned.",
        code: "gateway_unavailable",
      },
      { status: 503 },
    );
  }
}
