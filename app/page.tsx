"use client";
import {WorkspaceEmblem,WorkspaceStarters} from './components/workspace-starters';
import {readDemoHistory} from '@/lib/workspaces/demo-history';
import {ReviewPanel} from './components/review-panel';
import {states,type Receipt,type ReviewState,type Entity} from '@/lib/workspaces/review-actions';
import {createContext, useContext, useCallback, useId} from 'react';
import {PersonalQueue} from './components/personal-queue';
import {RecordReview} from './components/record-review';
import {layoutKey, layouts, readLayout, requestedLayout, type Layout, type Stage} from '@/lib/workspaces/record-view';
import {interactionId} from '@/lib/workspaces/interaction-id';

import {createAgentInput,createReviewedAgentInput,consumeWorkspaceAgent,consumeWorkspaceStream} from '@/lib/workspaces/ag-ui-client';
import {stageLabels} from '@/lib/workspaces/ag-ui';

import {
  AnimatePresence,
  MotionConfig,
  motion,
  useReducedMotion,
} from "motion/react";
import {
  Activity,
  ArrowRight,
  Bell,
  Blocks,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleGauge,
  Clock3,
  Code2,
  Copy,
  Database,
  Download,
  FileClock,
  Filter,
  Fingerprint,
  KeyRound,
  Layers3,
  LoaderCircle,
  LockKeyhole,
  Mail,
  Menu,
  MoreHorizontal,
  Network,
  PanelLeftClose,
  ArrowUpRight,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  UsersRound,
  WandSparkles,
  X,
  Zap,
} from "lucide-react";
import { useEffect, useReducer, useRef, useState } from "react";
import type {
  DynamicWorkspaceResponse,
  TableCellFormat,
  WorkspaceSpec,
} from "@/lib/workspaces/dynamic";
import type {
  AccessRuleRecord,
  AppStateAction,
  AppStateBootstrap,
  AuditEventRecord,
  ConnectorRecord,
  SavedWorkspaceRecord,
} from "@/lib/app-state/types";
import type { GatewayCatalogResponse } from "@/lib/gateway/contract";
import type { SemanticCatalog } from "@/lib/catalog/semantic";
import { escapeCsv } from "@/lib/workspaces/export";
import { SessionGate, authenticatedFetch } from './components/session-gate';
import { SavedWorkspaces } from './components/saved-workspaces';
import { GenerationProgress } from './components/generation-progress';
import {WorkspaceConversation,RequestInterpretation} from './components/workspace-conversation';
import {contextFromResponse,type WorkspaceContext,type WorkspaceClarification,type WorkspaceReviewedDefinition} from '@/lib/workspaces/context';
import type {WorkspacePlanReview} from '@/lib/workspaces/plan-review';
import {initialReviewSession,reviewSessionReducer} from '@/lib/workspaces/plan-review-session';
import {startConversation,appendAssistantMessage,clarificationForReply,type ConversationMessage} from "@/lib/workspaces/conversation";
import { WorkspaceRequestError } from '@/lib/workspaces/client-error';

type SectionId = "workspaces" | "sources" | "rules" | "audit";
type GenerationPhase = "ready" | "understanding";
type GenerationOptions={review?:boolean;approved?:WorkspaceReviewedDefinition};
type AppOverlay = "search" | "notifications" | "profile" | "organization" | null;
type PersistenceMode = "connecting" | "cloud" | "device";
type SavedWorkspace = SavedWorkspaceRecord;
type AccessRule = AccessRuleRecord;
type GatewayCatalogPayload = GatewayCatalogResponse & {
  sourceMode: "client_gateway" | "secure_demo";
};

type WorkspaceBlock = WorkspaceSpec["blocks"][number];
type TableBlock = Extract<WorkspaceBlock, { type: "table" }>;

const navItems = [
  { id: "workspaces" as const, label: "Workspaces", icon: Blocks },
  { id: "sources" as const, label: "Data sources", icon: Database },
  { id: "rules" as const, label: "Access rules", icon: ShieldCheck },
  { id: "audit" as const, label: "Audit log", icon: FileClock },
];

const defaultConnector: ConnectorRecord = {
  id: "connector_production_postgresql",
  name: "No active connector",
  engine: "PostgreSQL",
  host: "customer-network",
  databaseName: "insurance_operations",
  region: "Mumbai",
  status: "draft",
  lastCheckedAt: null,
};

const initialWorkspaceSpec: WorkspaceSpec = {
  title: "Describe your workspace", description: "Build a view from your approved data.",
  source: "No response", generatedIn: "—", blocks: [],
};

const initialQueryPlan = "No validated plan yet.";

const spring = { type: "spring" as const, stiffness: 360, damping: 32 };

export default function Home() {return <SessionGate><WorkspaceApp /></SessionGate>;}

const RecordLayout = createContext<{entity:Entity;receipts?:Receipt[];key:string; requested?:Layout; synced?:Layout; sync:(layout:Layout)=>Promise<void>} | null>(null);

function WorkspaceApp() {
  const [demoReplay,setDemoReplay]=useState(false);
  const [flows,setFlows]=useState<AppStateBootstrap["flows"]>([]);
  const [defaults,setDefaults]=useState<AppStateBootstrap["layouts"]>({});
  function applyPersonalState(state:AppStateBootstrap){
    setDemoReplay(Boolean(state.demoReplay));setFlows(state.flows);setDefaults(state.layouts);setSavedWorkspaces(state.savedWorkspaces);
  }
  const [organizationId,setOrganizationId] = useState("");
  const [section, setSection] = useState<SectionId>("workspaces");
  const [phase, setPhase] = useState<GenerationPhase>("ready");
  const [progressStage,setProgressStage]=useState("connecting");
  const threadId=useRef(interactionId());
  const [prompt, setPrompt] = useState(
    "",
  );
  const [saved, setSaved] = useState(false);
  const [conversation,setConversation]=useState<ConversationMessage[]>([]);
  const [chatOpen,setChatOpen]=useState(false);
  const [reviewSession,dispatchReview]=useReducer(reviewSessionReducer,initialReviewSession);
  const {review:planReview,enabled:reviewBeforeRun}=reviewSession;
  const retryOptions=useRef<GenerationOptions>({});
  const [inspector, setInspector] = useState<"safety" | "query">("safety");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<AppOverlay>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [savedWorkspaces, setSavedWorkspaces] = useState<SavedWorkspace[]>([]);
  const [accessRules, setAccessRules] = useState<AccessRule[]>([]);
  const [connectors, setConnectors] = useState<ConnectorRecord[]>([]);
  const [approvedTables, setApprovedTables] = useState<string[]>([]);
  const [auditRecords, setAuditRecords] = useState<AuditEventRecord[]>([]);
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [activeUser, setActiveUser] = useState<AppStateBootstrap["user"]>({
    id: "local-user",
    email: "kiran@atlas.example",
    fullName: "Kiran S.",
    role: "admin",
  });
  const [persistenceMode, setPersistenceMode] =
    useState<PersistenceMode>("connecting");
  const [organizationName,setOrganizationName]=useState("Your organization");
  const [workspaceData, setWorkspaceData] =
    useState<DynamicWorkspaceResponse | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [needsClarification,setNeedsClarification]=useState(false);
  const [resultPrompt,setResultPrompt]=useState("");
  const [retryContext,setRetryContext]=useState<WorkspaceContext|undefined>();
  const [retryPrompt,setRetryPrompt]=useState<string|undefined>();
  const [retryClarification,setRetryClarification]=useState<WorkspaceClarification|undefined>();
  const requestSequence=useRef(0);
  const requestController=useRef<AbortController|null>(null);
  const reduceMotion = useReducedMotion();

  const workspaceSpec = workspaceData?.spec ?? initialWorkspaceSpec;
  const queryPlan = workspaceData
    ? JSON.stringify(workspaceData.queryPlan, null, 2)
    : initialQueryPlan;

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT";

      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOverlay("search");
      } else if (event.key === "/" && !isTyping) {
        event.preventDefault();
        setOverlay("search");
      } else if (event.key === "Escape") {
        setOverlay(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    let cancelled = false;

    requestAppStateBootstrap()
      .then((state) => {
        if (cancelled) return;
        applyPersonalState(state);
        setAccessRules(state.accessRules);
        setConnectors(state.connectors);
        setApprovedTables(state.approvedTables);
        setAuditRecords(state.auditEvents);
        setUnreadNotifications(state.auditEvents.length);
        setEmailAlerts(state.preferences.emailSafetyAlerts);
        setActiveUser(state.user);
        setOrganizationName(state.organization.name);
        setOrganizationId(state.organization.id);
        setPersistenceMode("cloud");
      })
      .catch(() => {
        if (!cancelled) setPersistenceMode("device");
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => () => { requestSequence.current++; requestController.current?.abort(); }, []);

  const persistAction = async (
    action: AppStateAction,
  ) => {
    try {
      await requestAppStateMutation(action);
      setPersistenceMode("cloud");
      return true;
    } catch {
      setToast("Change not saved. Check your connection or permissions and retry.");
      setPersistenceMode("device");
      try {
        const state=await requestAppStateBootstrap();
        setSavedWorkspaces(state.savedWorkspaces);setAccessRules(state.accessRules);setConnectors(state.connectors);setApprovedTables(state.approvedTables);setEmailAlerts(state.preferences.emailSafetyAlerts);
      } catch { /* The displayed failure remains explicit until retry. */ }
      return false;
    }
  };

  const generateWorkspace = async (followup?: string, context?: WorkspaceContext, displayPrompt?:string, clarification?:WorkspaceClarification, options?:GenerationOptions) => {
    if (phase !== "ready") return;
    const requestPrompt=followup ?? prompt;
    const reviewRequested=options?.review??reviewBeforeRun;
    retryOptions.current={review:reviewRequested,approved:options?.approved};
    if(!options?.approved)dispatchReview({type:'start',review:reviewRequested});
    setRetryContext(context);setRetryPrompt(requestPrompt);setRetryClarification(clarification);
    if(followup)setPrompt(displayPrompt??followup);
    setSaved(false);
    setWorkspaceError(null);
    setNeedsClarification(false);
    setWorkspaceLoading(true);
    setConversation(messages=>startConversation(messages,options?.approved?'Run this plan':requestPrompt,!!context||!!clarification||!!options?.approved));
    setPhase("understanding");setProgressStage("connecting");
    requestController.current?.abort();
    const sequence=++requestSequence.current;
    const controller=new AbortController();requestController.current=controller;
    try {
      const input=options?.approved
        ? await createReviewedAgentInput(requestPrompt,options.approved,threadId.current)
        : await createAgentInput(requestPrompt,context,clarification,threadId.current,{review:reviewRequested});
      const stream=await authenticatedFetch('/api/workspaces/agent',{method:'POST',headers:{'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify(input),signal:controller.signal});
      const outcome=await consumeWorkspaceAgent(stream,input,stage=>{if(sequence===requestSequence.current)setProgressStage(stage);},controller.signal);
      if(sequence!==requestSequence.current)return;
      if(outcome.type==='plan_review'){
        dispatchReview({type:'ready',review:outcome.review});setChatOpen(true);setRetryContext(outcome.review.definition.context);setRetryClarification(undefined);
        setConversation(messages=>appendAssistantMessage(messages,'Your plan is ready. Check the details below, run it, or ask for a change. No result records have been fetched.'));
        setPhase('ready');return;
      }
      const response=outcome.response;
      dispatchReview({type:'executed'});
      setWorkspaceData(response);setChatOpen(true);setRetryClarification(undefined);
      setConversation(messages=>appendAssistantMessage(messages,`${response.interpretation} ${context ? "The workspace has been updated." : "Your workspace is ready. Ask me to change the format, filters or grouping."}`));
      setResultPrompt(displayPrompt??requestPrompt);
      setRetryContext(context ? contextFromResponse(response) : undefined);
      setPhase("ready");
      setToast(
        response.sourceMode === "client_gateway"
          ? "Workspace rebuilt through the client Gateway"
          : "Workspace built from sample insurance data",
      );
      return response;
    } catch (error) {
      if(sequence!==requestSequence.current)return;
      const message =
        error instanceof Error
          ? error.message
          : "We could not answer this request. Please retry.";
      setPhase("ready");
      setWorkspaceError(message);
      setNeedsClarification(error instanceof WorkspaceRequestError && error.needsClarification);
      if(error instanceof WorkspaceRequestError && error.needsClarification)setChatOpen(true);
      setConversation(messages=>appendAssistantMessage(messages,message,error instanceof WorkspaceRequestError&&error.needsClarification?"response":"error"));
      setToast(error instanceof WorkspaceRequestError&&error.needsClarification?"Morph has a question — reply in chat":"Request needs attention — see the message above");
    } finally {
      if(sequence===requestSequence.current)setWorkspaceLoading(false);
    }
  };

  const chooseSection = (id: SectionId) => {
    setSection(id);
    setSidebarOpen(false);
    setOverlay(null);
  };

  const updatePrompt = (value: string, preserveContext=false) => {
    requestSequence.current++; requestController.current?.abort();
    setPrompt(value); setSaved(false); setWorkspaceData(null);setConversation([]);setChatOpen(false);dispatchReview({type:'reset'});retryOptions.current={};setRetryClarification(undefined); setRetryPrompt(undefined);if(!preserveContext)setRetryContext(undefined);
    setPhase("ready"); setWorkspaceLoading(false); setWorkspaceError(null); setNeedsClarification(false);
  };

  const saveCurrentWorkspace = async () => {
    if (!workspaceData || planReview || workspaceLoading || phase !== "ready" || resultPrompt!==prompt) return;
    const saveSequence=requestSequence.current;
    const existing = savedWorkspaces.find((item) => item.prompt === prompt && JSON.stringify(item.definition) === JSON.stringify(workspaceData ? contextFromResponse(workspaceData) : undefined));
    if (existing) {
      setSaved(true);
      setToast("This workspace is already saved");
      return;
    }

    const item: SavedWorkspace = {
      id: interactionId(),
      title: workspaceSpec.title,
      definition:contextFromResponse(workspaceData),
      prompt,
      savedAt: new Date().toISOString(),
      data: null,
      pinned: false,
    };
    const next = [item, ...savedWorkspaces].slice(0, 12);

    const cloudSaved = await persistAction(
      { action: "save_workspace", workspace: item },
    );
    if (cloudSaved) {setSavedWorkspaces(next);if(saveSequence===requestSequence.current)setSaved(true);}
    setToast(
      cloudSaved
        ? "Workspace saved to Morph cloud"
        : "Workspace was not saved. Please retry.",
    );
  };

  const updateAccessRules = (next: AccessRule[]) => {
    void persistAction(
      { action: "replace_rules", rules: next },
    ).then(saved=>{if(saved)setAccessRules(next);});
  };

  const saveApprovedTables = async (
    tables: string[],
    connectorId?: string,
  ) => {
    const primaryConnector =
      selectPrimaryConnector(connectors) ??
      defaultConnector;
    const cloudSaved = await persistAction(
      {
        action: "set_connector_permissions",
        connectorId: connectorId ?? primaryConnector.id,
        tables,
      },
    );
    if(cloudSaved)setApprovedTables(tables);
    setToast(
      cloudSaved
        ? `Table access request saved · client Gateway approval required`
        : `Dataset selection was not saved. Please retry.`,
    );
  };

  const activateSemanticConnector = async (
    connector: ConnectorRecord,
    catalog: SemanticCatalog,
    selectedEntities: string[],
    policyVersion: string,
  ) => {
    const next = [...connectors.filter((item) => item.id !== connector.id), connector];
    const cloudSaved = await persistAction(
      {
        action: "activate_connector",
        connector,
        catalog,
        selectedEntities,
        policyVersion,
      },
    );
    if(cloudSaved){setConnectors(next);setApprovedTables(selectedEntities);}
    else throw new Error('Connector activation was not saved. Please retry.');
    setToast(
      cloudSaved
        ? `Semantic catalogue ${catalog.catalogVersion} activated`
        : "Connector activation was not saved. Please retry.",
    );
  };

  const saveProfilePreferences = async (nextEmailAlerts: boolean) => {
    const cloudSaved = await persistAction(
      {
        action: "save_preferences",
        emailSafetyAlerts: nextEmailAlerts,
        defaultSection: section,
      },
    );
    if(cloudSaved)setEmailAlerts(nextEmailAlerts);
    setToast(
      cloudSaved
        ? "Preferences saved to Morph cloud"
        : "Preferences were not saved. Please retry.",
    );
  };

  const cancelWorkspace = () => {
    requestSequence.current++; requestController.current?.abort();
    dispatchReview({type:'reset'});retryOptions.current={};setPhase("ready"); setSaved(false); setWorkspaceLoading(false); setWorkspaceError(workspaceData?null:retryClarification?.question??null); setNeedsClarification(!workspaceData&&!!retryClarification);
    if(workspaceData){setPrompt(resultPrompt);setRetryContext(contextFromResponse(workspaceData));setRetryPrompt(undefined);setRetryClarification(undefined);}
    setConversation(messages=>appendAssistantMessage(messages,workspaceData ? "Cancelled. Your last successful workspace is unchanged." : "Generation cancelled. You can try again.","cancelled"));
    setToast("Generation cancelled");
  };

  const openSavedWorkspace = (item: SavedWorkspace) => {
    dispatchReview({type:'reset'});retryOptions.current={};
    requestController.current?.abort();
    const sequence=++requestSequence.current;
    const controller=new AbortController();requestController.current=controller;
    setPhase('understanding');setProgressStage('connecting');setWorkspaceError(null);setNeedsClarification(false);
    setChatOpen(false);setRetryClarification(undefined);
    setConversation(startConversation([],item.prompt,false));
    setPrompt(item.prompt);setRetryContext(item.definition);setRetryPrompt(item.definition ? "Refresh this workspace without changing its query or display." : item.prompt);
    setWorkspaceData(null);
    setWorkspaceLoading(true);
    void requestDynamicWorkspace(item.definition && !demoReplay ? 'Refresh this workspace without changing its query or display.' : item.prompt,controller.signal,item.definition,undefined,threadId.current,stage=>{if(sequence===requestSequence.current)setProgressStage(stage);}).then(data=>{if(sequence===requestSequence.current){setWorkspaceData(data);setChatOpen(true);setResultPrompt(item.prompt);setWorkspaceError(null);setConversation(messages=>appendAssistantMessage(messages,`${data.interpretation} Reopened with freshly authorized data.`));}}).catch(error=>{if(sequence===requestSequence.current){setWorkspaceError(error instanceof Error?error.message:'Could not reopen workspace.');setConversation(messages=>appendAssistantMessage(messages,error instanceof Error?error.message:'Could not reopen workspace.',"error"));setNeedsClarification(error instanceof WorkspaceRequestError && error.needsClarification);if(error instanceof WorkspaceRequestError && error.needsClarification)setChatOpen(true);}}).finally(()=>{if(sequence===requestSequence.current){setWorkspaceLoading(false);setPhase("ready");}});
    setSaved(true);
    chooseSection("workspaces");
    setToast(`Fetching fresh data for ${item.title}`);
  };


  return (
    <MotionConfig reducedMotion="user"><main className="app-shell">
      <div className="ambient ambient-one" />
      <div className="ambient ambient-two" />

      <AnimatePresence>
        {sidebarOpen && (
          <motion.button
            className="mobile-scrim"
            aria-label="Close navigation"
            onClick={() => setSidebarOpen(false)}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
        )}
      </AnimatePresence>

      <aside className={`sidebar ${sidebarOpen ? "sidebar-open" : ""}`}>
        <div className="brand-row">
          <button
            className="brand"
            aria-label="Go to workspaces"
            onClick={() => chooseSection("workspaces")}
          >
            <MorphMark />
            <span>Morph</span>
          </button>
          <button
            className="icon-button sidebar-close"
            aria-label="Close navigation"
            onClick={() => setSidebarOpen(false)}
          >
            <PanelLeftClose size={17} />
          </button>
        </div>

        <button
          className="org-switcher"
          onClick={() => setOverlay("organization")}
          aria-label="Switch workspace"
        >
          <div className="org-avatar">AI</div>
          <div>
            <span className="eyebrow">Workspace</span>
            <strong>{organizationName}</strong>
          </div>
          <ChevronDown size={15} />
        </button>

        <nav className="primary-nav" aria-label="Primary navigation">
          <p className="nav-label">Build</p>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                aria-current={section===item.id?"page":undefined}
                className={`nav-item ${section === item.id ? "active" : ""}`}
                onClick={() => chooseSection(item.id)}
              >
                <Icon size={17} strokeWidth={1.8} />
                <span>{item.label}</span>
                {item.id === "sources" && <i className="status-dot" />}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-source">
          <div className="source-heading">
            <span className="source-icon">
              <Database size={15} />
            </span>
            <div>
              <strong>Data access</strong>
              <span>Checked per request</span>
            </div>
            <CheckCircle2 size={16} />
          </div>
          <div className="source-meta">
            <span><i /> Read only</span>
            <span>Gateway enforced</span>
          </div>
        </div>

        <button className="profile-row" onClick={() => setOverlay("profile")}>
          <div className="profile-avatar">{initials(activeUser.fullName)}</div>
          <div>
            <strong>{activeUser.fullName}</strong>
            <span>Workspace {activeUser.role}</span>
          </div>
          <MoreHorizontal size={17} />
        </button>
      </aside>

      <section className="main-frame">
        <header className="topbar">
          <div className="topbar-left">
            <button
              className="icon-button menu-button"
              aria-label="Open navigation"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={19} />
            </button>
            <div>
              <span className="eyebrow">{organizationName} / {activeUser.role}</span>
              <h1>{navItems.find((item) => item.id === section)?.label}</h1>
            </div>
          </div>
          <div className="topbar-actions">
            <div className={`persistence-pill ${persistenceMode}`}>
              {persistenceMode === "cloud" ? (
                <><CheckCircle2 size={13} /> {process.env.NEXT_PUBLIC_TEMPORARY_DEMO === 'true' ? 'Temporary session' : 'Cloud saved'}</>
              ) : persistenceMode === "device" ? (
                <><Database size={13} /> Not saved</>
              ) : (
                <><LoaderCircle size={13} className="spin" /> Connecting</>
              )}
            </div>
            <div className="safe-pill"><LockKeyhole size={13} /> Safe mode</div>
            <button className="icon-button" aria-label="Search" onClick={() => setOverlay("search")}>
              <Search size={17} />
            </button>
            <button className="icon-button notification-button" aria-label="Notifications" onClick={() => setOverlay("notifications")}>
              <Bell size={17} />
              {unreadNotifications > 0 && <i />}
            </button>
            <button className="top-avatar" aria-label="Open profile" onClick={() => setOverlay("profile")}>{initials(activeUser.fullName)}</button>
          </div>
        </header>

        <AnimatePresence mode="wait">
          <motion.div
            key={section}
            className="page-content"
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.24 }}
          >
            {section==='workspaces' && <div className="workspace-tools">
            {section === 'workspaces' && activeUser.role!=='viewer' && organizationId && <PersonalQueue
              items={savedWorkspaces} flows={flows} open={openSavedWorkspace} busy={workspaceLoading}
              refresh={async()=>applyPersonalState(await requestAppStateBootstrap())}
              mutate={requestAppStateMutation}/>}
            {section === 'workspaces' && <SavedWorkspaces items={savedWorkspaces} onOpen={openSavedWorkspace} onRefresh={async()=>applyPersonalState(await requestAppStateBootstrap())} />}
            </div>}
            {section === "workspaces" && (
              <RecordLayout.Provider value={workspaceData?.presentation?.tableLayout === "records" && !workspaceData.queryPlan.analysis
                ? {entity:workspaceData.queryPlan.entity,receipts:workspaceData.receipts,key:organizationId ? layoutKey(organizationId,activeUser.id,workspaceData.queryPlan.entity) : "", requested:requestedLayout(resultPrompt),
                  synced:layouts.find(l=>l===defaults[workspaceData.queryPlan.entity]),
                  sync:async layout=>{
                    const entity=workspaceData.queryPlan.entity;
                    if(await persistAction({action:"layout",entity,layout})){
                      setDefaults(old=>({...old,[entity]:layout}));
                      setToast(layout+" saved for this dataset across devices");
                    }
                  }}
                : null}>
              <WorkspaceView
                chatOpen={chatOpen}
                conversation={conversation}
                planReview={planReview}
                reviewBeforeRun={reviewBeforeRun}
                onReviewBeforeRunChange={enabled=>dispatchReview({type:'toggle',enabled})}
                onReviewPlan={()=>{void generateWorkspace(undefined,undefined,undefined,undefined,{review:true});}}
                onRunReview={()=>{if(planReview)void generateWorkspace(prompt,undefined,prompt,undefined,{approved:planReview.definition});}}
                onDismissReview={()=>{if(!workspaceData){updatePrompt(prompt);return;}dispatchReview({type:'reset'});retryOptions.current={};setPrompt(resultPrompt);setWorkspaceError(null);setRetryContext(contextFromResponse(workspaceData));setRetryClarification(undefined);setConversation(messages=>appendAssistantMessage(messages,'Plan discarded. Your last successful workspace is unchanged.'));}}
                onRetry={()=>{void generateWorkspace(retryPrompt,retryOptions.current.approved?undefined:retryContext,prompt,retryOptions.current.approved?undefined:retryClarification,retryOptions.current);}}
                prompt={prompt}
                setPrompt={value=>updatePrompt(value,true)}
                onNewPrompt={updatePrompt}
                phase={phase}
                progressStage={progressStage}
                generateWorkspace={()=>{void generateWorkspace(workspaceData ? "Refresh this workspace without changing its query or display." : retryPrompt,workspaceData ? contextFromResponse(workspaceData) : retryContext,workspaceData ? resultPrompt : prompt,workspaceData ? undefined : retryClarification,{review:workspaceData?reviewBeforeRun:false});}}
                onFollowup={(value,reply=true)=>{if(workspaceData||chatOpen)void generateWorkspace(value,reviewSession.context??(workspaceData?contextFromResponse(workspaceData):retryContext),undefined,reply ? clarificationForReply(retryClarification,retryPrompt,needsClarification?workspaceError:null) : undefined);}}
                cancelWorkspace={cancelWorkspace}
                needsClarification={needsClarification}
                inspector={inspector}
                setInspector={setInspector}
                saved={saved}
                onSave={saveCurrentWorkspace}
                setToast={setToast}
                reduceMotion={Boolean(reduceMotion)}
                workspaceSpec={workspaceSpec}
                workspaceData={workspaceData}
                queryPlan={queryPlan}
                workspaceError={workspaceError}
                workspaceLoading={workspaceLoading}
                onOpenSources={() => chooseSection("sources")}
              />
              </RecordLayout.Provider>
            )}
            {section === "sources" && (
              <SourcesView
                setToast={setToast}
                connectors={connectors}
                approvedTables={approvedTables}
                onSaveApprovedTables={saveApprovedTables}
                onActivateConnector={activateSemanticConnector}
                persistenceMode={persistenceMode}
              />
            )}
            {section === "rules" && (
              <RulesView
                setToast={setToast}
                rules={accessRules}
                setRules={updateAccessRules}
              />
            )}
            {section === "audit" && (
              <AuditView setToast={setToast} events={auditRecords} />
            )}
          </motion.div>
        </AnimatePresence>
      </section>

      <AnimatePresence>
        {toast && (
          <motion.div
            className="toast"
            role="status"
            initial={{ opacity: 0, y: 18, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={spring}
          >
            <span><Check size={14} strokeWidth={2.5} /></span>
            {toast}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {overlay && (
          <GlobalOverlay
            overlay={overlay}
            onClose={() => setOverlay(null)}
            onNavigate={chooseSection}
            onSelectPrompt={(value) => {
              updatePrompt(value);
              chooseSection("workspaces");
            }}
            savedWorkspaces={savedWorkspaces}
            onOpenSaved={openSavedWorkspace}
            unreadNotifications={unreadNotifications}
            persistenceMode={persistenceMode}
            activeUser={activeUser}
            organizationName={organizationName}
            auditRecords={auditRecords}
            emailAlerts={emailAlerts}
            onSavePreferences={saveProfilePreferences}
            onMarkNotificationsRead={() => {
              setUnreadNotifications(0);
              setToast("Notifications marked as read");
            }}
            setToast={setToast}
          />
        )}
      </AnimatePresence>
    </main></MotionConfig>
  );
}

function WorkspaceView({
  chatOpen,
  conversation,
  planReview,
  reviewBeforeRun,
  onReviewBeforeRunChange,
  onReviewPlan,
  onRunReview,
  onDismissReview,
  onRetry,
  prompt,
  setPrompt,
  onNewPrompt,
  phase,
  progressStage,
  generateWorkspace,
  onFollowup,
  cancelWorkspace,
  needsClarification,
  inspector,
  setInspector,
  saved,
  onSave,
  setToast,
  reduceMotion,
  workspaceSpec,
  workspaceData,
  queryPlan,
  workspaceError,
  workspaceLoading,
  onOpenSources,
}: {
  chatOpen: boolean;
  conversation: ConversationMessage[];
  planReview: WorkspacePlanReview|null;
  reviewBeforeRun: boolean;
  onReviewBeforeRunChange:(value:boolean)=>void;
  onReviewPlan:()=>void;
  onRunReview:()=>void;
  onDismissReview:()=>void;
  onRetry: ()=>void;
  prompt: string;
  setPrompt: (value: string) => void;
  onNewPrompt: (value: string) => void;
  phase: GenerationPhase;
  progressStage: string;
  generateWorkspace: () => void;
  onFollowup: (value:string,reply?:boolean)=>void;
  cancelWorkspace: () => void;
  needsClarification: boolean;
  inspector: "safety" | "query";
  setInspector: (value: "safety" | "query") => void;
  saved: boolean;
  onSave: () => void;
  setToast: (value: string) => void;
  reduceMotion: boolean;
  workspaceSpec: WorkspaceSpec;
  workspaceData: DynamicWorkspaceResponse | null;
  queryPlan: string;
  workspaceError: string | null;
  workspaceLoading: boolean;
  onOpenSources: () => void;
}) {
  const isGenerating = phase !== "ready" || workspaceLoading;
  const [detailsOpen,setDetailsOpen]=useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const workspaceMenuRef = useOutsideClick<HTMLDivElement>(
    workspaceMenuOpen,
    () => setWorkspaceMenuOpen(false),
  );

  return (
    <div className={`workspace-page ${workspaceData ? "workspace-built" : chatOpen ? "workspace-chat-only" : "workspace-start"}`}>
      <section className="workspace-intro">
        <div>
          {!workspaceData && !chatOpen ? <WorkspaceEmblem/> : <div className="intro-kicker"><Sparkles size={14}/> Your workspace</div>}
          <h2>{workspaceData ? workspaceSpec.title : planReview ? 'Check your plan before running it' : chatOpen ? "Let’s shape your workspace" : <>What would you like to <em>explore?</em></>}</h2>
          <p>{workspaceData ? "Explore your data here. Refine the view in the conversation alongside it." : planReview ? 'Check the interpretation, then run it or ask for a change in chat.' : chatOpen ? "Continue your request in the conversation below." : "Describe a task to create a workspace with your data."}</p>
        </div>
        {(workspaceData||chatOpen) && <div className="workspace-heading-actions"><button className="secondary-button" onClick={()=>onNewPrompt("")}>New workspace</button>
        {workspaceData && <button
          className={`secondary-button ${saved ? "saved" : ""}`}
          onClick={onSave}
          disabled={!workspaceData || isGenerating || !!workspaceError || !!planReview}
        >
          {saved ? <Check size={15} /> : <Save size={15} />}
          {saved ? "Saved" : "Save workspace"}
        </button>}</div>}
      </section>

      {!workspaceData && !chatOpen && <section className="prompt-card">
        <div className="prompt-orb"><WandSparkles size={19} /></div>
        <div className="prompt-main">
          <label htmlFor="workspace-prompt">Describe your workspace</label>
          <textarea
            id="workspace-prompt"
            disabled={isGenerating}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={event=>{
              if((event.metaKey||event.ctrlKey)&&event.key==="Enter"&&!event.nativeEvent.isComposing&&!event.repeat&&!isGenerating&&prompt.trim().length>=8){
                event.preventDefault();generateWorkspace();
              }
            }}
            placeholder="Show policies up for renewal this month, grouped by manager…"
            maxLength={500}
            rows={3}
          />
          <div className="prompt-footer">
            <div className="prompt-context">
              <button onClick={onOpenSources} title="Open data sources">
                <Database size={13} />
                Data sources
                <ChevronDown size={12} />
              </button>
              <span><ShieldCheck size={13} /> Read-only access</span>
            </div>
            <div className="prompt-build-actions"><button className="secondary-button" disabled={isGenerating||prompt.trim().length<8} onClick={onReviewPlan}>Review plan</button><button
              className="generate-button" aria-keyshortcuts="Control+Enter Meta+Enter" title="Ctrl or ⌘ + Enter"
              disabled={isGenerating || prompt.trim().length<8}
              onClick={generateWorkspace}
            >
              {isGenerating ? "Building" : "Build workspace"}
              {isGenerating ? <LoaderCircle className="spin" size={16} /> : <ArrowUpRight size={16}/>}
            </button></div>
            {isGenerating && <button className="secondary-button" onClick={cancelWorkspace}>Cancel generation</button>}
          </div>
        </div>
      </section>}

      {!workspaceData && !chatOpen && <WorkspaceStarters choose={onNewPrompt} disabled={isGenerating}/>}

      {workspaceData?.planner?.mode === "deterministic_fallback" && (
        <p className="planner-notice" role="status">
          {process.env.NEXT_PUBLIC_TEMPORARY_DEMO==="true" ? <>Sample data · Rule-based planning. Check filters before using the results. Reviews are simulated on this device.</> : <>
          <strong>Basic planner used.</strong>{" "}
          {workspaceData.planner.message ?? (workspaceData.planner.reason === "ai_not_configured"
            ? "AI planning is not configured for this connection."
            : "AI planning was unavailable or its answer could not be validated.")}{" "}
          Check the interpreted request and filters, or select Build workspace to try again.</>}
        </p>
      )}

      {workspaceError && !workspaceData && !chatOpen && (
        <div className="workspace-alert" role="alert">
          <Database size={14} />
          <div><strong>{needsClarification ? "Let’s clarify your request" : "Generation needs attention"}</strong><p>{workspaceError}</p>{needsClarification && <p>Edit the request above and select Build workspace.</p>}</div>
          {!needsClarification && <button onClick={generateWorkspace}>Retry</button>}
        </div>
      )}

      {(workspaceData || isGenerating || chatOpen) && <div className={`workspace-grid ${workspaceData ? "" : "single-column"}`}>
        {(workspaceData || (!chatOpen && isGenerating)) && <section className="result-panel">
          <div className="result-toolbar">
            <div className="result-title">
              <span className="live-dot" />
              <div>
                <strong>{workspaceSpec.title}</strong>
                <span>{workspaceSpec.description}</span>
              </div>
            </div>
            <div className="result-actions">
              <span className={`source-mode-tag ${workspaceData?.sourceMode ?? "loading"}`}>
                {workspaceLoading ? <LoaderCircle className="spin" size={11} /> : <Database size={11} />}
                {workspaceLoading
                  ? "Updating"
                  : workspaceData?.sourceMode === "client_gateway"
                    ? "Client Gateway"
                    : workspaceData ? "Demo Gateway" : "No response"}
              </span>
              {workspaceData && <button className="secondary-button" onClick={()=>setDetailsOpen(true)}><ShieldCheck size={13}/> Details</button>}
              <span className="generated-tag"><Zap size={12} /> Generated in {workspaceSpec.generatedIn}</span>
              <button
                className={`icon-button compact ${filterOpen ? "active-control" : ""}`}
                aria-label="Filter workspace"
                aria-expanded={filterOpen}
                onClick={() => setFilterOpen((value) => !value)}
              >
                <Filter size={15} />
              </button>
              <div className="menu-anchor" ref={workspaceMenuRef}>
                <button
                  className={`icon-button compact ${workspaceMenuOpen ? "active-control" : ""}`}
                  aria-label="More workspace options"
                  aria-expanded={workspaceMenuOpen}
                  onClick={() => setWorkspaceMenuOpen((value) => !value)}
                >
                  <MoreHorizontal size={16} />
                </button>
                {workspaceMenuOpen && (
                  <div className="action-menu workspace-action-menu">
                    <button onClick={() => {
                      void copyText(queryPlan);
                      setToast("Query plan copied");
                      setWorkspaceMenuOpen(false);
                    }}><Copy size={14} /> Copy query plan</button>
                    <button onClick={() => {
                      downloadWorkspaceCsv(workspaceSpec);
                      setToast("Workspace rows exported as CSV");
                      setWorkspaceMenuOpen(false);
                    }}><Download size={14} /> Export CSV</button>
                    <button onClick={() => {
                      setWorkspaceMenuOpen(false);
                      generateWorkspace();
                    }}><RefreshCw size={14} /> Refresh data</button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {filterOpen && (
            <div className="workspace-filter-bar">
              <Search size={14} />
              <input
                value={filterText}
                onChange={(event) => setFilterText(event.target.value)}
                placeholder="Filter visible rows by policy, customer, manager, status…"
                autoFocus
              />
              {filterText && (
                <button aria-label="Clear filter" onClick={() => setFilterText("")}>
                  <X size={13} />
                </button>
              )}
            </div>
          )}

          <div className="result-body">
            <AnimatePresence mode="wait">
              {isGenerating && !workspaceData ? (
                <motion.div
                  key="generation"
                  className="generation-stage"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, scale: 0.99 }}
                >
                  <GenerationProgress stage={progressStage} />
                </motion.div>
              ) : (
                <motion.div
                  key="workspace"
                  className="rendered-workspace"
                  initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.38 }}
                >
                  {!workspaceData && !workspaceError && <div className="build-sequence"><h2>Build your first workspace</h2><p>Describe the data, filters and format you need, or choose a suggestion above. Generation starts when you select Build workspace.</p></div>}
                  {workspaceSpec.blocks.map((block, index) => (
                    <WorkspaceBlockRenderer
                      key={`${workspaceData?.gateway?.decisionId ?? workspaceSpec.generatedIn}-${block.type}-${index}`}
                      block={block}
                      filterText={filterText}
                      setToast={setToast}
                      onDrilldown={!isGenerating && workspaceData?.queryPlan.groupBy && !workspaceData.queryPlan.analysis?.time ? (value)=>onFollowup(`List individual records where ${workspaceData.queryPlan.groupBy} equals ${JSON.stringify(value)}, keeping all other filters. Table only, without totals.`,false) : undefined}
                    />
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </section>}

        {chatOpen && <WorkspaceConversation response={workspaceData} messages={conversation} onFollowup={onFollowup} busy={isGenerating} onCancel={cancelWorkspace} onRetry={onRetry} error={workspaceError} needsClarification={needsClarification} review={planReview} onRunReview={onRunReview} onDismissReview={onDismissReview} reviewBeforeRun={reviewBeforeRun} onReviewBeforeRunChange={onReviewBeforeRunChange} progressLabel={stageLabels[progressStage]??"Working on your request"}/>}
      </div>}
      {workspaceData && detailsOpen && <Modal title="Workspace details" subtitle="Interpretation, data access and approved query" onClose={()=>setDetailsOpen(false)} variant="panel"><RequestInterpretation response={workspaceData}/><aside className="inspector-panel">
          <div className="inspector-tabs">
            <button className={inspector === "safety" ? "active" : ""} onClick={() => setInspector("safety")}>
              Safety
            </button>
            <button className={inspector === "query" ? "active" : ""} onClick={() => setInspector("query")}>
              Query plan
            </button>
          </div>

          <AnimatePresence mode="wait">
            {inspector === "safety" ? (
              <motion.div
                key="safety"
                className="inspector-content"
                initial={{ opacity: 0, x: -5 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 5 }}
              >
                <div className="safety-score">
                  <div className="shield-ring"><ShieldCheck size={22} /></div>
                  <div>
                    <span>Safety envelope</span>
                    <strong>All checks passed</strong>
                  </div>
                </div>
                <div className="rule-list">
                  <SafetyRule
                    icon={Sparkles}
                    label="Workspace planner"
                    value={workspaceData?.planner?.mode === "ai" ? "AI plan · validated" : workspaceData?.planner?.mode==='reviewed_plan'?'Reviewed plan · revalidated':"Deterministic fallback"}
                  />
                  <SafetyRule
                    icon={Fingerprint}
                    label="Policy authority"
                    value={workspaceData?.gateway?.enforcedBy === "client_gateway" ? "Client Gateway" : "Demo Gateway"}
                  />
                  <SafetyRule
                    icon={LockKeyhole}
                    label="User identity"
                    value={workspaceData?.gateway?.identityProvider === "oidc" ? "Signed OIDC · verified" : "Secure demo identity"}
                  />
                  <SafetyRule icon={Database} label="Access mode" value="Read only" />
                  <SafetyRule
                    icon={Layers3}
                    label="Fields accessed"
                    value={`${workspaceData?.safety.fieldsAccessed ?? 6} of ${workspaceData?.safety.permittedFields ?? 8}`}
                  />
                  <SafetyRule icon={UsersRound} label="Sensitive data" value="Masked" />
                  <SafetyRule
                    icon={ShieldCheck}
                    label="Policy version"
                    value={workspaceData?.gateway?.policyVersion ?? "Waiting for Gateway"}
                  />
                  <SafetyRule
                    icon={Network}
                    label="Catalogue version"
                    value={workspaceData?.gateway?.catalogVersion ?? "Waiting for Gateway"}
                  />
                  <SafetyRule
                    icon={CircleGauge}
                    label="Rows returned"
                    value={`${workspaceData?.safety.returnedRows ?? 24} of ${workspaceData?.safety.maximumRows ?? 200}`}
                  />
                </div>
                <div className="trust-note">
                  <Fingerprint size={16} />
                  <p><strong>The Gateway made the decision.</strong> Morph sent a read-only plan and received only masked, approved results—never database credentials.</p>
                </div>
                <button className="text-button" onClick={() => setInspector("query")}>
                  Inspect query plan <ArrowRight size={14} />
                </button>
              </motion.div>
            ) : (
              <motion.div
                key="query"
                className="inspector-content query-content"
                initial={{ opacity: 0, x: 5 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -5 }}
              >
                <div className="query-heading">
                  <span><Code2 size={14} /> Validated JSON</span>
                  <i>v1.3</i>
                </div>
                <pre>{queryPlan}</pre>
                <div className="query-valid"><CheckCircle2 size={14} /> Identity verified · Gateway approved · no raw SQL</div>
              </motion.div>
            )}
          </AnimatePresence>
        </aside></Modal>}
    </div>
  );
}

function WorkspaceBlockRenderer({
  block,
  filterText,
  setToast,
  onDrilldown,
}: {
  onDrilldown?: (value:string)=>void;
  block: WorkspaceBlock;
  filterText: string;
  setToast: (message: string) => void;
}) {
  if (block.type === "metrics") {
    return (
      <div className="metric-grid">
        {block.items.map((metric, index) => (
          <motion.article
            key={metric.label}
            className="metric-card"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.055, duration: 0.3 }}
          >
            <div className={`metric-accent ${metric.tone}`} />
            <span>{metric.label}</span>
            <strong>{metric.value}</strong>
            <small>{metric.delta}</small>
          </motion.article>
        ))}
      </div>
    );
  }

  if (block.type === "filters") {
    return (
      <div className="applied-filter-bar" aria-label="Applied query filters">
        <span><Filter size={14} /> Applied filters</span>
        {block.items.map((item) => (
          <div key={`${item.label}-${item.value}`}>
            <strong>{item.label}</strong>
            <small>{item.value}</small>
          </div>
        ))}
      </div>
    );
  }

  if (block.type === "chart") {
    const maximum = Math.max(...block.items.map((item) => item.value ?? 0), 0);
    const minimum = Math.min(...block.items.map((item) => item.value ?? 0), 0);
    const range = Math.max(maximum - minimum, 1);
    const lineY = (value: number) => 48 - ((value - minimum) / range) * 44;
    const total = block.items.reduce((sum, item) => sum + (item.value ?? 0), 0);
    const palette = ["#19745c", "#a2db60", "#5189bb", "#e7a760", "#9180ca", "#97baba"];
    const donutGradient = block.items.map((item, index) => {
      const startValue = block.items
        .slice(0, index)
        .reduce((sum, candidate) => sum + (candidate.value ?? 0), 0);
      const start = total ? (startValue / total) * 100 : 0;
      const end = total ? ((startValue + (item.value ?? 0)) / total) * 100 : 0;
      return `${palette[index % palette.length]} ${start}% ${end}%`;
    }).join(", ");
    const formatter = new Intl.NumberFormat("en-IN", {
      ...(block.valueFormat === "currency"
        ? { style: "currency", currency: "INR", notation: "compact" as const }
        : { notation: "compact" as const }),
      maximumFractionDigits: 1,
    });
    const formatChartValue = (value: number | null) => value === null ? "Not available" : `${formatter.format(value)}${block.valueFormat === "percentage" ? "%" : ""}`;
    return (
      <article className="chart-card catalog-chart">
        <div className="card-heading">
          <div><strong>{block.title}</strong><span>{block.subtitle}</span></div>
          <span className="chart-kind">{block.variant}</span>
        </div>
        {!block.items.length ? <p className="empty-table-cell" role="status">No matching data for this request.</p> : !block.items.some(item=>item.value!==null) ? <p className="empty-table-cell" role="status">No measure values are available for this request.</p> : block.variant === "donut" ? (
          <div className="catalog-donut-wrap">
            <div className="catalog-donut" style={{ background: `conic-gradient(${donutGradient || "#e8ebe3 0 100%"})` }}><span>{formatter.format(total)}</span></div>
            <div className="catalog-donut-legend">{block.items.map((item, index) => <div key={`${item.label}-${index}`}><i style={{ background: palette[index % palette.length] }} /><span>{item.label}</span><strong>{formatChartValue(item.value)}</strong>{onDrilldown&&<button aria-label={`View records for ${item.label}`} onClick={()=>onDrilldown(item.drilldownValue??item.label)}>View records</button>}</div>)}</div>
          </div>
        ) : block.variant === "line" ? (
          <div className="catalog-line-wrap">
            <svg viewBox="0 0 100 50" preserveAspectRatio="none" role="img" aria-label={block.title}>
              <title>{block.title}: {block.items.map(item=>`${item.label}: ${formatChartValue(item.value)}`).join("; ")}</title>
              {block.items.reduce<string[][]>((segments,item,index)=>{
                if(item.value===null){if(segments.at(-1)?.length)segments.push([]);return segments;}
                segments.at(-1)!.push(`${2+(index / Math.max(1,block.items.length-1))*96},${lineY(item.value)}`);return segments;
              },[[]]).filter(segment=>segment.length).map((segment,index)=><polyline key={index} points={segment.join(" ")} />)}
              {block.items.map((item,index)=>item.value===null?null:<circle key={item.label} cx={2+(index / Math.max(1,block.items.length-1))*96} cy={lineY(item.value)} r="0.8" fill="#79a93a"><title>{item.label}: {formatChartValue(item.value)}</title></circle>)}
            </svg>
            <div>{block.items.map((item) => <span key={item.label}>{item.label}<br/><strong>{formatChartValue(item.value)}</strong></span>)}</div>
          </div>
        ) : (
          <div className="catalog-chart-grid bar">
            {block.items.map((item, index) => (
              <div className="catalog-chart-item" key={`${item.label}-${index}`}>
                {onDrilldown ? <button className="chart-drilldown" aria-label={`View records for ${item.label}`} onClick={()=>onDrilldown(item.drilldownValue??item.label)}>{item.label} →</button> : <span>{item.label}</span>}
                <div aria-label={`${item.label}: ${formatChartValue(item.value)}`}>
                  <i style={{ marginLeft: `${(item.value ?? 0) >= 0 ? (-minimum / range) * 100 : (((item.value ?? 0)-minimum)/range)*100}%`, width: `${(Math.abs(item.value ?? 0) / range) * 100}%` }} />
                </div>
                <strong>{formatChartValue(item.value)}</strong>
              </div>
            ))}
          </div>
        )}
      </article>
    );
  }

  if (block.type === "trend") {
    const divisor = Math.max(1, block.values.length - 1);
    const points = block.values
      .map((value, index) => `${(index / divisor) * 100},${98 - value}`)
      .join(" ");
    return (
      <article className="chart-card">
        <div className="card-heading">
          <div>
            <strong>{block.title}</strong>
            <span>{block.subtitle}</span>
          </div>
          <div className="chart-total"><span>Total value</span><strong>{block.total}</strong></div>
        </div>
        <div className="chart-wrap">
          <div className="chart-y-axis">{block.axisLabels.map((label) => <span key={label}>{label}</span>)}</div>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Renewal value rises across the next fifteen days">
            <defs>
              <linearGradient id="area-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="#b9f858" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#b9f858" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path className="area-path" d={`M ${points.replaceAll(" ", " L ")} L 100 100 L 0 100 Z`} />
            <polyline className="line-path" points={points} />
          </svg>
          <div className="chart-labels">
            {block.labels.map((label, index) => <span key={`${label}-${index}`}>{label}</span>)}
          </div>
        </div>
      </article>
    );
  }

  return <WorkspaceTable block={block} filterText={filterText} setToast={setToast} />;
}

function WorkspaceTable({
  block,
  filterText,
  setToast,
}: {
  block: TableBlock;
  filterText: string;
  setToast: (message: string) => void;
}) {
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [visibleKeys, setVisibleKeys] = useState<string[]>(() =>
    block.columns.map((column) => column.key),
  );
  const [sort, setSort] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(0);
  const [detailRow, setDetailRow] = useState<Record<string, string | number | null> | null>(null);
  const layoutId=useId();
  const preference = useContext(RecordLayout);
  const [layout,setLayout] = useState<Layout>(()=>preference?.requested ?? preference?.synced ?? readLayout(preference?.key ?? ""));
  const [marks,setMarks] = useState<Record<number,Stage>>({});
  const [selected,select] = useState(0);
  const pageSize = 8;
  const columnsMenuRef = useOutsideClick<HTMLDivElement>(
    columnsOpen,
    () => setColumnsOpen(false),
  );

  const normalizedFilter = filterText.trim().toLowerCase();
  const visibleColumns = block.columns.filter((column) =>
    visibleKeys.includes(column.key),
  );
  const [statusFilter,setStatusFilter]=useState('');
  const [updates,setUpdates]=useState<Record<number,ReviewState>>(()=>{
    const initial:Record<number,ReviewState>={};
    if(process.env.NEXT_PUBLIC_TEMPORARY_DEMO==="true")preference?.receipts?.forEach(({demoKey},index)=>{
      if(!demoKey?.startsWith("morph:sample-review:v1:"))return;
      try{
        const latest=readDemoHistory(localStorage,demoKey)[0];
        if(latest)initial[index]=latest.state;
      }catch{ /* The details panel reports inaccessible browser storage. */ }
    });
    return initial;
  });
  const detailIndex=detailRow?block.rows.indexOf(detailRow):-1;
  const receipt=preference?.receipts?.[detailIndex];
  const updateStatus=useCallback((value:ReviewState)=>{
    setUpdates(old=>({...old,[detailIndex]:value}));
  },[detailIndex]);
  const statusAt=(index:number)=>updates[index]??preference?.receipts?.[index]?.state;
  const waiting=preference?.receipts?.filter((_,index)=>statusAt(index)==="Pending").length??0;
  const matchingRows=statusFilter?block.rows.filter((_,i)=>statusAt(i)===statusFilter):block.rows;
  const filteredRows = normalizedFilter
    ? matchingRows.filter((row) =>
        Object.values(row).some((value) =>
          String(value ?? "").toLowerCase().includes(normalizedFilter),
        ),
      )
    : matchingRows;
  const sortedRows = sort
    ? [...filteredRows].sort((first, second) => {
        const firstValue = first[sort.key];
        const secondValue = second[sort.key];
        const order = typeof firstValue === "number" && typeof secondValue === "number"
          ? firstValue - secondValue
          : String(firstValue ?? "").localeCompare(String(secondValue ?? ""));
        return sort.direction === "asc" ? order : -order;
      })
    : filteredRows;
  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const visiblePage = Math.min(page, totalPages - 1);
  const visibleRows = sortedRows.slice(visiblePage * pageSize, (visiblePage + 1) * pageSize);

  const toggleColumn = (key: string) => {
    if (visibleKeys.includes(key)) {
      if (visibleKeys.length === 1) {
        setToast("Keep at least one column visible");
        return;
      }
      setVisibleKeys((current) => current.filter((value) => value !== key));
    } else {
      setVisibleKeys((current) => [...current, key]);
    }
  };

  return (
    <article className="table-card">
      <div className="card-heading table-heading">
        <div>
          <strong>{block.title}</strong>
          <span>{sortedRows.length} of {block.totalRows} shown</span>
        </div>
        <div className="menu-anchor" ref={columnsMenuRef}>
          <button
            aria-expanded={columnsOpen}
            onClick={() => setColumnsOpen((value) => !value)}
          >
            <SlidersHorizontal size={13} /> Columns
          </button>
          {columnsOpen && (
            <div className="action-menu columns-menu">
              <strong>Visible columns</strong>
              {block.columns.map((column) => (
                <label key={column.key}>
                  <input
                    type="checkbox"
                    checked={visibleKeys.includes(column.key)}
                    onChange={() => toggleColumn(column.key)}
                  />
                  <span>{column.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
      {preference !== null && <div className="layout-picker" role="group" aria-label="Record layout">
        {layouts.map(mode=><button key={mode} aria-pressed={mode===layout}
          onClick={()=>{setDetailRow(null);setLayout(mode);}}>{mode===layout && <motion.span layoutId={layoutId} className="selected-layout" transition={{type:"spring",stiffness:410,damping:35}}/>}<span>{mode}</span></button>)}
        {waiting>0 && <button onClick={()=>{setStatusFilter(statusFilter==="Pending"?"":"Pending");setPage(0);setDetailRow(null);}}>{statusFilter==="Pending"?"Clear pending filter":waiting+" awaiting review"}</button>}
        {preference.receipts && <label className="review-selector">Team review
          <select value={statusFilter} onChange={e=>{setPage(0);setStatusFilter(e.target.value);}}>
            <option value="">All records</option>
            {states.map(state=><option key={state} value={state}>{state} ({block.rows.filter((_,i)=>statusAt(i)===state).length})</option>)}
          </select></label>}
        {preference?.key && <button className="layout-save" onClick={()=>void preference.sync(layout)}>Save across devices</button>}
        {preference?.key && !preference.synced && <button onClick={()=>{
          try {
            if(layout==='Table') localStorage.removeItem(preference.key);
            else localStorage.setItem(preference.key,layout);
            setToast(layout+' is your default for this dataset on this device');
          } catch { setToast('Device storage unavailable. Layout applies to this view only.'); }
        }}>Set default on device</button>}
      </div>}
      {layout !== 'Table' && preference !== null ?
        <RecordReview focus={layout==='Focus'} marks={marks} change={setMarks}
          selected={selected} select={select} details={id=>setDetailRow(block.rows[id])}
          items={sortedRows.map(row=>({
            id:block.rows.indexOf(row),
            fields:visibleColumns.map(column=>({key:column.key,label:column.label,
              value:renderTableCell(row[column.key],column.format)}))
          }))} /> : <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>{preference?.receipts && <th>Team review</th>}{visibleColumns.map((column) => (
              <th key={column.key}>
                <button
                  className="table-sort"
                  onClick={() => setSort((current) =>
                    current?.key === column.key
                      ? { key: column.key, direction: current.direction === "asc" ? "desc" : "asc" }
                      : { key: column.key, direction: "asc" },
                  )}
                >
                  {column.label}
                  {sort?.key === column.key ? (sort.direction === "asc" ? " ↑" : " ↓") : ""}
                </button>
              </th>
            ))}</tr>
          </thead>
          <tbody>
            {visibleRows.length ? visibleRows.map((row, rowIndex) => (
              <tr key={`${String(row[visibleColumns[0].key])}-${rowIndex}`} onClick={() => setDetailRow(row)} tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter") setDetailRow(row); }}>
                {preference?.receipts && <td><button className="open-review" onClick={()=>setDetailRow(row)}>{statusAt(block.rows.indexOf(row))??'Review'}</button></td>}
                {visibleColumns.map((column) => (
                  <td key={column.key}>{renderTableCell(row[column.key], column.format)}</td>
                ))}
              </tr>
            )) : (
              <tr>
                <td className="empty-table-cell" colSpan={visibleColumns.length+(preference?.receipts?1:0)}>
                  {normalizedFilter
                    ? `No visible rows contain “${filterText.trim()}”.`
                    : statusFilter ? "No records match this review status." : block.emptyMessage}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="table-pagination">
        <span>Page {visiblePage + 1} of {totalPages}</span>
        <div>
          <button disabled={visiblePage === 0} onClick={() => setPage(Math.max(0, visiblePage - 1))}>Previous</button>
          <button disabled={visiblePage + 1 >= totalPages} onClick={() => setPage(Math.min(totalPages - 1, visiblePage + 1))}>Next</button>
        </div>
      </div>
      </>}
      <AnimatePresence>
        {detailRow && (
          <motion.div className="record-detail" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
            <div><strong>Record details</strong><button aria-label="Close record details" onClick={() => setDetailRow(null)}><X size={15} /></button></div>
            {receipt && preference && <ReviewPanel key={receipt.token} token={receipt.token} demoKey={receipt.demoKey} entity={preference.entity} changed={updateStatus}/>}
            {block.columns.map((column) => (
              <dl key={column.key}><dt>{column.label}</dt><dd>{renderTableCell(detailRow[column.key], column.format)}</dd></dl>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}

function renderTableCell(
  value: string | number | null,
  format: TableCellFormat = "text",
) {
  if (value === null || value === "") return <span className="empty-value">—</span>;
  const text = String(value);

  if (format === "percentage") return `${Number(value).toFixed(2)}%`;
  if (format === "id") return <strong>{text}</strong>;
  if (format === "currency") {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(Number(value));
  }
  if (format === "date") {
    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(text));
  }
  if (format === "person") {
    const initials = text
      .split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 2);
    return <span className="person-cell"><i>{initials}</i>{text}</span>;
  }
  if (format === "badge") {
    const className = text.toLowerCase().replaceAll(" ", "-");
    return <span className={`priority ${className}`}>{text}</span>;
  }
  return text;
}

async function requestDynamicWorkspace(
  prompt:string,signal?:AbortSignal,context?:WorkspaceContext,clarification?:WorkspaceClarification,
  threadId?:string,onStage?:(stage:string)=>void,
):Promise<DynamicWorkspaceResponse>{
 const input=context && !context.plan.analysis && context.presentation.mode==="table_only" && !context.plan.groupBy
   ? await createReviewedAgentInput(prompt,{context,intent:context.plan.entity,title:"Saved "+context.plan.entity,interpretation:"Saved "+context.plan.entity+" records",metricIds:[]},threadId)
   : await createAgentInput(prompt,context,clarification,threadId);
 const response=await authenticatedFetch("/api/workspaces/agent",{method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream"},body:JSON.stringify(input),signal});
 return consumeWorkspaceStream(response,input,onStage,signal);
}

async function requestAppStateBootstrap(): Promise<AppStateBootstrap> {
  const response = await authenticatedFetch("/api/app-state", {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error("Persistent application state is unavailable.");
  }
  return response.json() as Promise<AppStateBootstrap>;
}

async function requestAppStateMutation(action: AppStateAction) {
  const response = await authenticatedFetch("/api/app-state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(action),
  });
  if (!response.ok) {
    throw new Error("The change could not be saved to Morph cloud.");
  }
}

async function requestGatewayHealth() {
  const response = await authenticatedFetch("/api/gateway/health", {
    headers: { Accept: "application/json" },
    cache: "no-store",
  });
  const result = (await response.json()) as {
    mode?: "client_gateway" | "secure_demo";
    status?: string;
    policyVersion?: string;
    error?: string;
  };
  if (!response.ok || result.status !== "healthy") {
    throw new Error(result.error ?? "Gateway health check failed.");
  }
  return result;
}

async function requestGatewayCatalog(): Promise<GatewayCatalogPayload> {
  const response = await authenticatedFetch("/api/gateway/catalog", {
    method: "POST",
    headers: { Accept: "application/json" },
  });
  const result = (await response.json()) as
    | GatewayCatalogPayload
    | { error?: string };
  if (!response.ok || !("entities" in result)) {
    throw new Error(
      "error" in result && result.error
        ? result.error
        : "Gateway catalog discovery failed.",
    );
  }
  return result;
}

function selectPrimaryConnector(connectors: ConnectorRecord[]) {
  return connectors
    .filter((connector) => connector.status === "healthy")
    .reduce<ConnectorRecord | undefined>((latest, connector) => {
      if (!latest) return connector;
      const latestTime = Date.parse(latest.lastCheckedAt ?? "") || 0;
      const connectorTime = Date.parse(connector.lastCheckedAt ?? "") || 0;
      return connectorTime >= latestTime ? connector : latest;
    }, undefined);
}

function auditIcon(action: string) {
  const normalized = action.toLowerCase();
  if (normalized.includes("workspace")) return WandSparkles;
  if (normalized.includes("connector") || normalized.includes("source")) return Database;
  if (normalized.includes("rule") || normalized.includes("permission")) return KeyRound;
  return ShieldCheck;
}

function formatAuditTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const seconds = Math.max(0, Math.round((Date.now() - date.getTime()) / 1000));
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} hr ago`;
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function capitalize(value: string) {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}

function initials(value: string) {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function SafetyRule({ icon: Icon, label, value }: { icon: typeof Database; label: string; value: string }) {
  return (
    <div className="safety-rule">
      <span><Icon size={14} /></span>
      <div><small>{label}</small><strong>{value}</strong></div>
      <Check size={13} />
    </div>
  );
}

function SourcesView({
  setToast,
  connectors,
  approvedTables,
  onSaveApprovedTables,
  onActivateConnector,
  persistenceMode,
}: {
  setToast: (message: string) => void;
  connectors: ConnectorRecord[];
  approvedTables: string[];
  onSaveApprovedTables: (
    tables: string[],
    connectorId?: string,
  ) => Promise<void>;
  onActivateConnector: (
    connector: ConnectorRecord,
    catalog: SemanticCatalog,
    selectedEntities: string[],
    policyVersion: string,
  ) => Promise<void>;
  persistenceMode: PersistenceMode;
}) {
  const [wizardOpen, setWizardOpen] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [sourceMenuOpen, setSourceMenuOpen] = useState(false);
  const sourceMenuRef = useOutsideClick<HTMLDivElement>(
    sourceMenuOpen,
    () => setSourceMenuOpen(false),
  );
  const [checking, setChecking] = useState(false);
  const [lastChecked, setLastChecked] = useState("32 sec ago");
  const [permissionDraft, setPermissionDraft] = useState(approvedTables);
  const primarySource =
    selectPrimaryConnector(connectors) ??
    defaultConnector;
  const draftSources = connectors.filter((source) => source.status === "draft");

  const runHealthCheck = async () => {
    setSourceMenuOpen(false);
    setChecking(true);
    try {
      const health = await requestGatewayHealth();
      setLastChecked("Just now");
      setToast(
        `${health.mode === "client_gateway" ? "Client Gateway" : "Demo Gateway"} healthy · policy ${health.policyVersion}`,
      );
    } catch (error) {
      setToast(
        error instanceof Error
          ? error.message
          : "Gateway health check failed",
      );
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="secondary-page">
      <section className="section-hero">
        <div>
          <span className="page-kicker"><Database size={14} /> Secure connectors</span>
          <h2>Connect data. Keep control.</h2>
          <p>Morph reads only the schema and fields you approve through a gateway in your environment.</p>
        </div>
        <button className="primary-button" onClick={() => setWizardOpen(true)}> <Plus size={16} /> Add data source</button>
      </section>
      <div className="source-layout">
        <article className="connected-source-card">
          <div className="postgres-logo"><Database size={23} /></div>
          <div className="connected-source-main">
            <div className="connected-source-title">
              <div><strong>{primarySource.name}</strong><span>{primarySource.databaseName}</span></div>
              <span className="healthy-badge"><i /> {checking ? "Checking" : "Healthy"}</span>
            </div>
            <div className="source-stats">
              <div><span>Mode</span><strong>Read only</strong></div>
              <div><span>Approved datasets</span><strong>{approvedTables.length} active</strong></div>
              <div><span>Last checked</span><strong>{lastChecked}</strong></div>
              <div><span>Region</span><strong>{primarySource.region}</strong></div>
            </div>
          </div>
          <div className="menu-anchor" ref={sourceMenuRef}>
            <button
              className="icon-button"
              aria-label="PostgreSQL source actions"
              aria-expanded={sourceMenuOpen}
              onClick={() => setSourceMenuOpen((value) => !value)}
            ><MoreHorizontal size={17} /></button>
            {sourceMenuOpen && (
              <div className="action-menu source-action-menu">
                <button onClick={() => void runHealthCheck()}><RefreshCw size={14} /> Test connection</button>
                <button onClick={() => {
                  setSourceMenuOpen(false);
                  setPermissionDraft(approvedTables);
                  setPermissionsOpen(true);
                }}><Settings size={14} /> Request table access</button>
              </div>
            )}
          </div>
        </article>
        <article className="gateway-card">
          <div className="card-heading"><div><strong>Your data never moves</strong><span>Installable Docker Gateway · client operated</span></div><Network size={18} /></div>
          <div className="gateway-flow">
            <div><Database size={19} /><span>Your database</span><small>Private network</small></div>
            <span className="flow-line"><i /></span>
            <div className="gateway-node"><ShieldCheck size={19} /><span>Morph Gateway</span><small>Identity + policy verified</small></div>
            <span className="flow-line"><i /></span>
            <div><Blocks size={19} /><span>Workspace</span><small>Approved results</small></div>
          </div>
          <div className="gateway-note"><LockKeyhole size={14} /> Signed identity is checked before any database access.</div>
        </article>
      </div>

      {draftSources.length > 0 && (
        <section className="draft-connectors">
          <div className="subsection-heading"><div><strong>Connector drafts</strong><span>{persistenceMode === "cloud" ? "Metadata saved to Morph cloud" : "Metadata saved on this device"}</span></div></div>
          <div className="draft-connector-grid">
            {draftSources.map((source) => (
              <article key={source.id}>
                <Database size={17} />
                <div><strong>{source.name}</strong><span>{source.engine} · {source.host}</span></div>
                <span>Setup pending</span>
              </article>
            ))}
          </div>
        </section>
      )}

      {wizardOpen && (
        <ConnectorOnboardingWizard
          onClose={() => setWizardOpen(false)}
          onComplete={async (connector, catalog, selectedEntities) => {
            await onActivateConnector(
              connector,
              {
                catalogVersion: catalog.catalogVersion,
                entities: catalog.entities,
                relationships: catalog.relationships,
              },
              selectedEntities,
              catalog.policyVersion,
            );
            setLastChecked("Just now");
            setWizardOpen(false);
          }}
          setToast={setToast}
        />
      )}

      {permissionsOpen && (
        <Modal title="Request table access" subtitle="Morph stores this request. The client Gateway remains the final authority." onClose={() => setPermissionsOpen(false)}>
          <div className="permission-list">
            {["policies", "claims", "renewals", "endorsements", "customers"].map((table) => (
              <label key={table}>
                <input
                  type="checkbox"
                  checked={permissionDraft.includes(table)}
                  onChange={() => setPermissionDraft((current) => current.includes(table) ? current.filter((value) => value !== table) : [...current, table])}
                />
                <div><strong>{table}</strong><span>Requested read-only access · Gateway approval required</span></div>
              </label>
            ))}
          </div>
          <div className="modal-actions"><button onClick={() => setPermissionsOpen(false)}>Cancel</button><button className="primary-button" onClick={() => {
            void onSaveApprovedTables(permissionDraft, primarySource.id);
            setPermissionsOpen(false);
          }}>Save request</button></div>
        </Modal>
      )}
    </div>
  );
}

const connectorSteps = [
  "Connection",
  "Gateway",
  "Discover",
  "Access",
  "Activate",
] as const;

function ConnectorOnboardingWizard({
  onClose,
  onComplete,
  setToast,
}: {
  onClose: () => void;
  onComplete: (
    connector: ConnectorRecord,
    catalog: GatewayCatalogPayload,
    selectedEntities: string[],
  ) => Promise<void>;
  setToast: (message: string) => void;
}) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState({
    name: "Claims & policy warehouse",
    host: "db.internal.example",
    databaseName: "insurance_operations",
    region: "Mumbai",
  });
  const [gatewayHealth, setGatewayHealth] = useState<{
    mode: "client_gateway" | "secure_demo";
    policyVersion: string;
  } | null>(null);
  const [catalog, setCatalog] = useState<GatewayCatalogPayload | null>(null);
  const [selectedEntities, setSelectedEntities] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [activating, setActivating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const testGateway = async () => {
    setChecking(true);
    setError(null);
    try {
      const health = await requestGatewayHealth();
      setGatewayHealth({
        mode: health.mode ?? "secure_demo",
        policyVersion: health.policyVersion ?? "verified-policy",
      });
      setToast("Gateway handshake completed");
    } catch (healthError) {
      setError(
        healthError instanceof Error
          ? healthError.message
          : "Gateway handshake failed.",
      );
    } finally {
      setChecking(false);
    }
  };

  const discoverCatalog = async () => {
    setDiscovering(true);
    setError(null);
    try {
      const result = await requestGatewayCatalog();
      setCatalog(result);
      setSelectedEntities(result.entities.map((entity) => entity.entity));
      setToast(`${result.entities.length} approved datasets discovered`);
    } catch (catalogError) {
      setError(
        catalogError instanceof Error
          ? catalogError.message
          : "Approved schema discovery failed.",
      );
    } finally {
      setDiscovering(false);
    }
  };

  const activate = async () => {
    if (!catalog || !selectedEntities.length) return;
    setActivating(true);
    setError(null);
    try {
      await onComplete(
        {
          id: interactionId(),
          name: draft.name.trim(),
          engine: "PostgreSQL",
          host: draft.host.trim(),
          databaseName: draft.databaseName.trim(),
          region: draft.region,
          status: "healthy",
          lastCheckedAt: new Date().toISOString(),
        },
        catalog,
        selectedEntities,
      );
      setToast("PostgreSQL connector activated · read only");
    } catch (activationError) {
      setError(
        activationError instanceof Error
          ? activationError.message
          : "Connector activation failed.",
      );
      setActivating(false);
    }
  };

  const connectionComplete = Boolean(
    draft.name.trim() &&
      draft.host.trim() &&
      draft.databaseName.trim() &&
      draft.region,
  );
  const canContinue =
    (step === 0 && connectionComplete) ||
    (step === 1 && Boolean(gatewayHealth)) ||
    (step === 2 && Boolean(catalog)) ||
    (step === 3 && selectedEntities.length > 0);

  return (
    <Modal
      title="Connect PostgreSQL"
      subtitle="A guided setup that keeps credentials and customer data inside your Gateway."
      onClose={onClose}
      variant="wide"
    >
      <div className="connector-wizard">
        <ol className="connector-stepper" aria-label="Connector setup progress">
          {connectorSteps.map((label, index) => (
            <li
              key={label}
              className={`${index === step ? "active" : ""} ${index < step ? "complete" : ""}`}
            >
              <span>{index < step ? <Check size={12} /> : index + 1}</span>
              <small>{label}</small>
            </li>
          ))}
        </ol>

        <AnimatePresence mode="wait">
          <motion.section
            key={step}
            className="connector-stage"
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -8 }}
            transition={{ duration: 0.18 }}
          >
            {step === 0 && (
              <>
                <div className="wizard-heading">
                  <span><Database size={16} /></span>
                  <div><strong>Describe the connection</strong><p>Only operational metadata is saved in MorphUI.</p></div>
                </div>
                <div className="wizard-engine"><div className="postgres-logo"><Database size={19} /></div><div><strong>PostgreSQL</strong><span>First production adapter</span></div><CheckCircle2 size={17} /></div>
                <div className="modal-form">
                  <label>Connection name<input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Claims warehouse" /></label>
                  <div className="form-row">
                    <label>Private hostname<input value={draft.host} onChange={(event) => setDraft((current) => ({ ...current, host: event.target.value }))} placeholder="db.internal.example" /></label>
                    <label>Database name<input value={draft.databaseName} onChange={(event) => setDraft((current) => ({ ...current, databaseName: event.target.value }))} placeholder="insurance_operations" /></label>
                  </div>
                  <label>Data region<select value={draft.region} onChange={(event) => setDraft((current) => ({ ...current, region: event.target.value }))}><option>Mumbai</option><option>Hyderabad</option><option>Bengaluru</option><option>Client private cloud</option></select></label>
                </div>
                <div className="secure-form-note"><LockKeyhole size={14} /> Do not enter a username or password here. The PostgreSQL URL exists only in the client-operated Gateway.</div>
              </>
            )}

            {step === 1 && (
              <>
                <div className="wizard-heading">
                  <span><Network size={16} /></span>
                  <div><strong>Verify the client Gateway</strong><p>Confirm the secure service boundary before schema access.</p></div>
                </div>
                <div className="gateway-checklist">
                  <div><span>1</span><p><strong>Gateway installed</strong><small>Docker service runs inside the client network.</small></p></div>
                  <div><span>2</span><p><strong>Read-only role</strong><small>Database credentials remain client-side.</small></p></div>
                  <div><span>3</span><p><strong>OIDC configured</strong><small>Signed identity is required for catalog discovery.</small></p></div>
                </div>
                <div className={`wizard-status ${gatewayHealth ? "success" : ""}`}>
                  <div>{gatewayHealth ? <CheckCircle2 size={18} /> : <RefreshCw size={18} />}</div>
                  <p><strong>{gatewayHealth ? "Gateway handshake verified" : "Ready to test the Gateway"}</strong><small>{gatewayHealth ? `${gatewayHealth.mode === "client_gateway" ? "Client Gateway" : "Secure demo Gateway"} · policy ${gatewayHealth.policyVersion}` : "This check never requests database credentials."}</small></p>
                  <button onClick={() => void testGateway()} disabled={checking}>{checking ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />} {checking ? "Testing" : gatewayHealth ? "Test again" : "Test Gateway"}</button>
                </div>
              </>
            )}

            {step === 2 && (
              <>
                <div className="wizard-heading">
                  <span><Layers3 size={16} /></span>
                  <div><strong>Discover the approved catalog</strong><p>The Gateway performs zero-row schema probes and returns no customer records.</p></div>
                </div>
                {!catalog ? (
                  <button className="catalog-discovery" onClick={() => void discoverCatalog()} disabled={discovering}>
                    <span>{discovering ? <LoaderCircle className="spin" size={19} /> : <Database size={19} />}</span>
                    <div><strong>{discovering ? "Verifying approved joins…" : "Run safe discovery"}</strong><small>Identity → policy → PostgreSQL schema · LIMIT 0</small></div>
                    <ArrowRight size={16} />
                  </button>
                ) : (
                  <div className="catalog-results">
                    <div className="catalog-summary"><CheckCircle2 size={16} /><div><strong>{catalog.entities.length} datasets verified</strong><span>{catalog.sourceMode === "client_gateway" ? "Client Gateway" : "Secure demo Gateway"} · {catalog.databaseEngine}</span></div></div>
                    <div className="catalog-grid">
                      {catalog.entities.map((entity) => (
                        <article key={entity.entity}><Database size={15} /><div><strong>{formatCatalogName(entity.entity)}</strong><span>{entity.fields.length} fields · {entity.accessMode.replace("_", " ")}</span></div><Check size={13} /></article>
                      ))}
                    </div>
                  </div>
                )}
                <div className="secure-form-note"><ShieldCheck size={14} /> MorphUI receives logical dataset names, permitted fields and masking metadata—not passwords, raw SQL or unrestricted database metadata.</div>
              </>
            )}

            {step === 3 && catalog && (
              <>
                <div className="wizard-heading">
                  <span><ShieldCheck size={16} /></span>
                  <div><strong>Choose approved datasets</strong><p>The client Gateway remains the final authority for every selection.</p></div>
                </div>
                <div className="catalog-permissions">
                  {catalog.entities.map((entity) => {
                    const selected = selectedEntities.includes(entity.entity);
                    return (
                      <label key={entity.entity} className={selected ? "selected" : ""}>
                        <input type="checkbox" checked={selected} onChange={() => setSelectedEntities((current) => selected ? current.filter((value) => value !== entity.entity) : [...current, entity.entity])} />
                        <div><strong>{entity.label}</strong><span>{entity.fields.length} permitted fields · maximum {entity.maximumRows} rows</span><small>{entity.fields.slice(0, 5).map((field) => field.label).join(" · ")}{entity.fields.length > 5 ? " · …" : ""}</small></div>
                        <aside><span>Read only</span>{entity.fields.some((field) => field.masked) && <small>{entity.fields.filter((field) => field.masked).length} masked</small>}</aside>
                      </label>
                    );
                  })}
                </div>
              </>
            )}

            {step === 4 && catalog && (
              <>
                <div className="wizard-heading">
                  <span><CheckCircle2 size={16} /></span>
                  <div><strong>Review and activate</strong><p>Nothing can write to the client database.</p></div>
                </div>
                <div className="activation-review">
                  <div><span>Connection</span><strong>{draft.name}</strong><small>{draft.databaseName} · {draft.region}</small></div>
                  <div><span>Gateway</span><strong>Identity verified</strong><small>{gatewayHealth?.mode === "client_gateway" ? "Client operated" : "Secure demonstration"}</small></div>
                  <div><span>Datasets</span><strong>{selectedEntities.length} approved</strong><small>{selectedEntities.map(formatCatalogName).join(", ")}</small></div>
                  <div><span>Database mode</span><strong>Read only</strong><small>Parameterized plans · zero raw SQL</small></div>
                </div>
                <div className="activation-seal"><ShieldCheck size={20} /><div><strong>Ready for safe activation</strong><p>Morph stores connector metadata and requested datasets. Credentials, signing keys and customer records remain in the client&apos;s infrastructure.</p></div></div>
              </>
            )}
          </motion.section>
        </AnimatePresence>

        {error && <div className="wizard-error"><ShieldCheck size={14} /> {error}</div>}

        <div className="modal-actions wizard-actions">
          <button onClick={step === 0 ? onClose : () => { setError(null); setStep((current) => current - 1); }} disabled={activating}>{step === 0 ? "Cancel" : "Back"}</button>
          {step < 4 ? (
            <button className="primary-button" disabled={!canContinue} onClick={() => { setError(null); setStep((current) => current + 1); }}>Continue <ArrowRight size={14} /></button>
          ) : (
            <button className="primary-button" disabled={activating || !selectedEntities.length} onClick={() => void activate()}>{activating ? <LoaderCircle className="spin" size={14} /> : <CheckCircle2 size={14} />} {activating ? "Activating" : "Activate connector"}</button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function formatCatalogName(value: string) {
  return value
    .split("_")
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

function RulesView({
  setToast,
  rules,
  setRules,
}: {
  setToast: (message: string) => void;
  rules: AccessRule[];
  setRules: (rules: AccessRule[]) => void;
}) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<AccessRule | null>(null);
  const [ruleMenu, setRuleMenu] = useState<string | null>(null);
  const ruleMenuRef = useOutsideClick<HTMLDivElement>(
    Boolean(ruleMenu),
    () => setRuleMenu(null),
  );
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [simulatorTeam, setSimulatorTeam] = useState("Operations team");
  const [simulatorScope, setSimulatorScope] = useState("motor_policies");
  const matchingRule = rules.find(
    (rule) =>
      rule.enabled &&
      rule.users === simulatorTeam &&
      rule.scope === simulatorScope,
  );

  const openRuleEditor = (rule: AccessRule | null) => {
    setRuleMenu(null);
    setEditingRule(rule);
    setEditorOpen(true);
  };

  return (
    <div className="secondary-page">
      <section className="section-hero">
        <div>
          <span className="page-kicker"><ShieldCheck size={14} /> Client policy mirror</span>
          <h2>Permissions before prompts.</h2>
          <p>Review the latest policy summary here. The client-hosted Gateway independently verifies and enforces every request.</p>
        </div>
        <button className="primary-button" onClick={() => openRuleEditor(null)}><Plus size={16} /> Draft policy request</button>
      </section>
      <article className="rules-card">
        <div className="rules-header"><span>Rule</span><span>Scope</span><span>Fields</span><span>Mode</span><span>Who can use it</span><span /></div>
        {rules.map((rule) => (
          <div className="rule-row" key={rule.name}>
            <div><span className="rule-icon"><LockKeyhole size={14} /></span><strong>{rule.name}</strong></div>
            <code>{rule.scope}</code>
            <span>{rule.fields}</span>
            <span className={`read-badge ${rule.enabled ? "" : "disabled"}`}>{rule.enabled ? rule.mode : "Disabled"}</span>
            <span>{rule.users}</span>
            <div className="menu-anchor" ref={ruleMenu === rule.id ? ruleMenuRef : undefined}>
              <button
                className="icon-button compact"
                aria-label={`${rule.name} actions`}
                aria-expanded={ruleMenu === rule.id}
                onClick={() => setRuleMenu((current) => current === rule.id ? null : rule.id)}
              ><MoreHorizontal size={15} /></button>
              {ruleMenu === rule.id && (
                <div className="action-menu rule-action-menu">
                  <button onClick={() => openRuleEditor(rule)}><Settings size={14} /> Edit draft</button>
                  <button onClick={() => {
                    setRules(rules.map((item) => item.id === rule.id ? { ...item, enabled: !item.enabled } : item));
                    setRuleMenu(null);
                    setToast(`${rule.name} change drafted · Gateway approval required`);
                  }}><ShieldCheck size={14} /> Propose {rule.enabled ? "disable" : "enable"}</button>
                </div>
              )}
            </div>
          </div>
        ))}
      </article>
      <div className="policy-callout">
        <div className="callout-orb"><Fingerprint size={21} /></div>
        <div><strong>The client Gateway is the final authority.</strong><p>Morph can display and draft policy changes, but only the Gateway can grant data access.</p></div>
        <button onClick={() => setSimulatorOpen(true)}>Open policy simulator <ArrowRight size={14} /></button>
      </div>

      {editorOpen && (
        <Modal
          title={editingRule ? "Edit policy request" : "Draft policy request"}
          subtitle="Saving this draft does not grant access. A client administrator must publish it in the Gateway."
          onClose={() => setEditorOpen(false)}
        >
          <form
            className="modal-form"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const nextRule: AccessRule = {
                id: editingRule?.id ?? interactionId(),
                name: String(form.get("name") ?? "").trim(),
                scope: String(form.get("scope") ?? "").trim(),
                fields: `${String(form.get("fields") ?? "8")} fields`,
                mode: "Read only",
                users: String(form.get("users") ?? "Operations team"),
                enabled: editingRule?.enabled ?? true,
              };
              setRules(editingRule ? rules.map((rule) => rule.id === editingRule.id ? nextRule : rule) : [...rules, nextRule]);
              setEditorOpen(false);
              setToast("Policy request saved · Gateway approval required");
            }}
          >
            <label>Rule name<input name="name" required defaultValue={editingRule?.name ?? ""} placeholder="Renewal operations" /></label>
            <label>Dataset scope<input name="scope" required defaultValue={editingRule?.scope ?? ""} placeholder="renewals_summary" pattern="[a-z0-9_]+" /></label>
            <div className="form-row">
              <label>Permitted fields<input name="fields" type="number" min="1" max="30" defaultValue={editingRule?.fields.split(" ")[0] ?? "8"} /></label>
              <label>Team<select name="users" defaultValue={editingRule?.users ?? "Operations team"}><option>Operations team</option><option>Claims managers</option><option>Support leads</option><option>Workspace admins</option></select></label>
            </div>
            <div className="secure-form-note"><ShieldCheck size={14} /> This is a non-authoritative request. The client Gateway validates identity, fields and row limits.</div>
            <div className="modal-actions"><button type="button" onClick={() => setEditorOpen(false)}>Cancel</button><button className="primary-button" type="submit">Save request</button></div>
          </form>
        </Modal>
      )}

      {simulatorOpen && (
        <Modal title="Policy mirror simulator" subtitle="Pre-check against the latest synchronized summary. The Gateway makes the real decision." onClose={() => setSimulatorOpen(false)}>
          <div className="simulator-controls form-row">
            <label>Team<select value={simulatorTeam} onChange={(event) => setSimulatorTeam(event.target.value)}><option>Operations team</option><option>Claims managers</option><option>Support leads</option><option>Workspace admins</option></select></label>
            <label>Dataset<select value={simulatorScope} onChange={(event) => setSimulatorScope(event.target.value)}>{Array.from(new Set(rules.map((rule) => rule.scope))).map((scope) => <option key={scope}>{scope}</option>)}</select></label>
          </div>
          <div className={`simulation-result ${matchingRule ? "allowed" : "denied"}`}>
            {matchingRule ? <CheckCircle2 size={21} /> : <LockKeyhole size={21} />}
            <div><span>Expected result</span><strong>{matchingRule ? "Likely allowed" : "Likely denied"}</strong><p>{matchingRule ? `${matchingRule.fields} appear available through ${matchingRule.name}; the Gateway will verify this.` : "The current mirror has no enabled rule for this team and dataset."}</p></div>
          </div>
          <div className="modal-actions"><button onClick={() => setSimulatorOpen(false)}>Close</button><button className="primary-button" onClick={() => setToast("Simulation recorded as a non-authoritative pre-check")}>Record pre-check</button></div>
        </Modal>
      )}
    </div>
  );
}

type AuditDisplayEvent = {
  id: string;
  action: string;
  actor: string;
  target: string;
  time: string;
  icon: typeof Database;
  outcome: "success" | "denied" | "failure";
  requestId: string;
  details: Record<string, unknown>;
};

function AuditView({
  setToast,
  events,
}: {
  setToast: (message: string) => void;
  events: AuditEventRecord[];
}) {
  const [range, setRange] = useState("Last 7 days");
  const [rangeOpen, setRangeOpen] = useState(false);
  const rangeMenuRef = useOutsideClick<HTMLDivElement>(
    rangeOpen,
    () => setRangeOpen(false),
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [actor, setActor] = useState("All actors");
  const displayEvents: AuditDisplayEvent[] = events.map((event) => ({
        ...event,
        time: formatAuditTime(event.createdAt),
        icon: auditIcon(event.action),
      }));
  const [selectedEvent, setSelectedEvent] = useState<AuditDisplayEvent | null>(null);
  const visibleEvents = actor === "All actors"
    ? displayEvents
    : displayEvents.filter((event) => event.actor === actor);

  return (
    <div className="secondary-page">
      <section className="section-hero">
        <div>
          <span className="page-kicker"><Activity size={14} /> Complete traceability</span>
          <h2>Every action, accounted for.</h2>
          <p>See the prompt, validated plan, policy decision, and result metadata for each request.</p>
        </div>
        <div className="menu-anchor" ref={rangeMenuRef}>
          <button className="outline-button" onClick={() => setRangeOpen((value) => !value)} aria-expanded={rangeOpen}><Clock3 size={15} /> {range} <ChevronDown size={13} /></button>
          {rangeOpen && (
            <div className="action-menu range-menu">
              {["Last 24 hours", "Last 7 days", "Last 30 days"].map((option) => (
                <button key={option} onClick={() => {
                  setRange(option);
                  setRangeOpen(false);
                  setToast(`Audit range changed to ${option.toLowerCase()}`);
                }}>{range === option ? <Check size={14} /> : <Clock3 size={14} />}{option}</button>
              ))}
            </div>
          )}
        </div>
      </section>
      <article className="audit-card">
        <div className="audit-toolbar"><div><strong>Recent activity</strong><span>{visibleEvents.length} events · {range.toLowerCase()}</span></div><button className={filtersOpen ? "active-control" : ""} onClick={() => setFiltersOpen((value) => !value)}><Filter size={14} /> Filter</button></div>
        {filtersOpen && (
          <div className="audit-filters">
            <label>Actor<select value={actor} onChange={(event) => setActor(event.target.value)}><option>All actors</option>{Array.from(new Set(displayEvents.map((event) => event.actor))).map((value) => <option key={value}>{value}</option>)}</select></label>
            <span>{visibleEvents.length} matching events</span>
            {actor !== "All actors" && <button onClick={() => setActor("All actors")}><X size={12} /> Clear</button>}
          </div>
        )}
        <div className="audit-list">
          {visibleEvents.map((event) => {
            const Icon = event.icon;
            return (
              <div className="audit-row" key={event.id}>
                <span className="audit-icon"><Icon size={16} /></span>
                <div><strong>{event.action}</strong><span>{event.actor}</span></div>
                <code>{event.target}</code>
                <time>{event.time}</time>
                <button className="icon-button compact" aria-label={`View ${event.action} details`} onClick={() => setSelectedEvent(event)}><ArrowRight size={14} /></button>
              </div>
            );
          })}
        </div>
      </article>
      {selectedEvent && (
        <Modal title={selectedEvent.action} subtitle="Immutable audit event details" onClose={() => setSelectedEvent(null)}>
          <dl className="event-details">
            <div><dt>Actor</dt><dd>{selectedEvent.actor}</dd></div>
            <div><dt>Target</dt><dd>{selectedEvent.target}</dd></div>
            <div><dt>Time</dt><dd>{selectedEvent.time}</dd></div>
            <div><dt>Outcome</dt><dd><span className="healthy-badge"><i /> {capitalize(selectedEvent.outcome)}</span></dd></div>
            <div><dt>Request ID</dt><dd><code>{selectedEvent.requestId}</code></dd></div>
          </dl>
          <div className="modal-actions"><button onClick={() => setSelectedEvent(null)}>Close</button><button className="primary-button" onClick={() => {
            void copyText(JSON.stringify(selectedEvent, null, 2));
            setToast("Audit event copied as JSON");
          }}><Copy size={14} /> Copy JSON</button></div>
        </Modal>
      )}
    </div>
  );
}

function GlobalOverlay({
  overlay,
  onClose,
  onNavigate,
  onSelectPrompt,
  savedWorkspaces,
  onOpenSaved,
  unreadNotifications,
  persistenceMode,
  activeUser,
  organizationName,
  auditRecords,
  emailAlerts,
  onSavePreferences,
  onMarkNotificationsRead,
  setToast,
}: {
  overlay: Exclude<AppOverlay, null>;
  onClose: () => void;
  onNavigate: (section: SectionId) => void;
  onSelectPrompt: (prompt: string) => void;
  savedWorkspaces: SavedWorkspace[];
  onOpenSaved: (workspace: SavedWorkspace) => void;
  unreadNotifications: number;
  persistenceMode: PersistenceMode;
  activeUser: AppStateBootstrap["user"];
  organizationName:string;
  auditRecords:AuditEventRecord[];
  emailAlerts: boolean;
  onSavePreferences: (emailAlerts: boolean) => Promise<void>;
  onMarkNotificationsRead: () => void;
  setToast: (message: string) => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [emailAlertsDraft, setEmailAlertsDraft] = useState(emailAlerts);
  const promptCommands = [
    ["Upcoming renewals", "Show motor policies expiring in the next 15 days above ₹20,000."],
    ["High-value claims", "Show high-value claims reported this month by branch."],
    ["Pending endorsements", "Show pending endorsements grouped by type."],
    ["Policy portfolio", "Show the active policy portfolio by product."],
  ] as const;

  if (overlay === "search") {
    const normalized = searchQuery.trim().toLowerCase();
    const matchingNav = navItems.filter((item) => item.label.toLowerCase().includes(normalized));
    const matchingPrompts = promptCommands.filter(([label, prompt]) => `${label} ${prompt}`.toLowerCase().includes(normalized));
    const matchingSaved = savedWorkspaces.filter((item) => `${item.title} ${item.prompt}`.toLowerCase().includes(normalized));

    return (
      <Modal title="Search MorphUI" subtitle="Navigate or start a workspace request." onClose={onClose} variant="command">
        <div className="command-search"><Search size={17} /><input autoFocus value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search pages, requests, and saved workspaces" /><kbd>Esc</kbd></div>
        <div className="command-results">
          {matchingNav.length > 0 && <p>Navigate</p>}
          {matchingNav.map((item) => {
            const Icon = item.icon;
            return <button key={item.id} onClick={() => onNavigate(item.id)}><span><Icon size={15} /></span><div><strong>{item.label}</strong><small>Open product section</small></div><ChevronRight size={14} /></button>;
          })}
          {matchingPrompts.length > 0 && <p>Workspace prompts</p>}
          {matchingPrompts.map(([label, prompt]) => <button key={label} onClick={() => onSelectPrompt(prompt)}><span><WandSparkles size={15} /></span><div><strong>{label}</strong><small>{prompt}</small></div><ChevronRight size={14} /></button>)}
          {matchingSaved.length > 0 && <p>{persistenceMode === "cloud" ? "Saved in Morph cloud" : "Saved on this device"}</p>}
          {matchingSaved.map((item) => <button key={item.id} onClick={() => onOpenSaved(item)}><span><Save size={15} /></span><div><strong>{item.title}</strong><small>{item.prompt}</small></div><ChevronRight size={14} /></button>)}
          {!matchingNav.length && !matchingPrompts.length && !matchingSaved.length && <div className="command-empty"><Search size={20} /><strong>No matching actions</strong><span>Try “claims”, “rules”, or “renewals”.</span></div>}
        </div>
        <div className="command-footer"><span><kbd>Ctrl</kbd><kbd>K</kbd> open search</span><span><kbd>/</kbd> quick open</span></div>
      </Modal>
    );
  }

  if (overlay === "notifications") {
    return (
      <Modal title="Notifications" subtitle={`${unreadNotifications} unread updates`} onClose={onClose} variant="panel">
        <div className="notification-list">
          {auditRecords.length ? auditRecords.slice(0,5).map(event=><article key={event.id}><span><ShieldCheck size={15}/></span><div><strong>{event.action}</strong><p>{event.outcome} · {event.target}</p><time>{formatAuditTime(event.createdAt)}</time></div></article>) : <p>No recorded notifications yet.</p>}
        </div>
        <div className="modal-actions"><button onClick={onClose}>Close</button><button className="primary-button" onClick={onMarkNotificationsRead}><CheckCheck size={14} /> Mark all read</button></div>
      </Modal>
    );
  }

  if (overlay === "profile") {
    return (
      <Modal title="Profile & preferences" subtitle={`Organization ${activeUser.role}`} onClose={onClose} variant="panel">
        <div className="profile-summary"><div className="profile-avatar large">{initials(activeUser.fullName)}</div><div><strong>{activeUser.fullName}</strong><span>{activeUser.email}</span></div></div>
        <div className="preference-list">
          <label><span><Mail size={15} /><div><strong>Email safety alerts</strong><small>Send a summary when a request is denied.</small></div></span><input type="checkbox" checked={emailAlertsDraft} onChange={(event) => setEmailAlertsDraft(event.target.checked)} /></label>
          <button onClick={() => {
            onNavigate("rules");
            setToast("Opened access rules");
          }}><span><ShieldCheck size={15} /><div><strong>Manage access rules</strong><small>Review team permissions.</small></div></span><ChevronRight size={14} /></button>
          <button onClick={() => {
            void copyText(activeUser.email);
            setToast("Account email copied");
          }}><span><Copy size={15} /><div><strong>Copy account email</strong><small>{activeUser.email}</small></div></span><ChevronRight size={14} /></button>
        </div>
        <div className="modal-actions"><button className="primary-button" onClick={() => {
          void onSavePreferences(emailAlertsDraft);
          onClose();
        }}>Save preferences</button></div>
      </Modal>
    );
  }

  return (
    <Modal title="Choose workspace" subtitle="Your available organization environments" onClose={onClose} variant="panel">
      <div className="organization-list">
        <button className="active" onClick={() => {
          onClose();
          setToast(`${organizationName} is already active`);
        }}><span className="org-avatar">AI</span><div><strong>{organizationName}</strong><small>Signed-in organization</small></div><CheckCircle2 size={16} /></button>
      </div>
      <div className="workspace-meta"><div><span>Role</span><strong>{activeUser.role}</strong></div><div><span>Environment</span><strong>Organization workspace</strong></div></div>
      <div className="secure-form-note"><LockKeyhole size={14} /> Switching workspaces never changes the underlying access policy.</div>
      <div className="modal-actions"><button onClick={onClose}>Close</button><button className="primary-button" onClick={() => onNavigate("sources")}><Database size={14} /> Manage sources</button></div>
    </Modal>
  );
}

function Modal({
  title,
  subtitle,
  onClose,
  children,
  variant = "default",
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  variant?: "default" | "command" | "panel" | "wide";
}) {
  const dialogRef=useRef<HTMLElement>(null);
  useEffect(() => {
    const previous=document.activeElement as HTMLElement|null;
    const elements=()=>Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]')??[]);
    elements()[0]?.focus();
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if(event.key==='Tab') {
        const focusable=elements(),first=focusable[0],last=focusable.at(-1);
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => {window.removeEventListener("keydown", handleEscape);previous?.focus();};
  }, [onClose]);

  return (
    <motion.div className="modal-backdrop" role="presentation" onMouseDown={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.section ref={dialogRef} className={`modal-card ${variant}`}  role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => event.stopPropagation()} initial={{ opacity: 0, y: 18, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.99 }} transition={spring}>
        <header><div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div><button className="icon-button compact" aria-label="Close dialog" onClick={onClose}><X size={15} /></button></header>
        <div className="modal-body">{children}</div>
      </motion.section>
    </motion.div>
  );
}

function useOutsideClick<T extends HTMLElement>(
  open: boolean,
  onDismiss: () => void,
) {
  const ref = useRef<T>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) onDismiss();
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open, onDismiss]);

  return ref;
}

async function copyText(value: string) {
  if (navigator.clipboard) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const input = document.createElement("textarea");
  input.value = value;
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.appendChild(input);
  input.select();
  document.execCommand("copy");
  input.remove();
}

function downloadWorkspaceCsv(spec: WorkspaceSpec) {
  const table = spec.blocks.find((block): block is TableBlock => block.type === "table");
  if (!table) return;
  const header = table.columns.map((column) => escapeCsv(column.label)).join(",");
  const rows = table.rows.map((row) => table.columns.map((column) => escapeCsv(row[column.key])).join(","));
  const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${spec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") || "morph-workspace"}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function MorphMark() {
  return (
    <span className="morph-mark" aria-hidden="true">
      <i /><i /><i /><i />
    </span>
  );
}
