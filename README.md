# MorphUI

MorphUI turns plain-language business requests into safe, task-specific
workspaces. It separates the Morph control plane from customer data through a
client-hosted Morph Gateway.

## Prerequisites

- Node.js 22.13 or newer
- Docker Desktop with Docker Compose
- npm

## Start the web app

```bash
npm ci --ignore-scripts
cp .env.example .env
npm run app:db:migrate:local
npm run dev
```

The terminal prints the local address for the application.

Current pilot setup, authentication, Gateway identity bridge, GitHub deployment
and remaining activation requirements are documented in
[docs/pilot-setup.md](docs/pilot-setup.md). Run `npm run check` before pushing.
Saved views store definitions only and reopen through fresh permission checks.
See [docs/dependency-audit.md](docs/dependency-audit.md) for the scoped tooling
audit exception and its expiry.

## Create the reference PostgreSQL database

Copy `.env.example` to `.env`, then run:

```bash
npm run db:setup
npm run db:verify
```

`db:setup` starts PostgreSQL, waits for it to become healthy, applies the
versioned Drizzle migration and loads deterministic synthetic insurance data.
The database listens on port `5434` so it is less likely to conflict with an
existing PostgreSQL installation.

Database connection:

```text
postgresql://morphui:morphui_dev@localhost:5434/morphui
```

Useful commands:

```bash
npm run db:up       # Start PostgreSQL
npm run db:down     # Stop PostgreSQL without deleting its volume
npm run db:logs     # Follow PostgreSQL logs
npm run db:migrate  # Apply pending migrations
npm run db:seed     # Seed only when the database is empty
npm run db:verify   # Run representative read-only insurance queries
npm run db:studio   # Explore data through Drizzle Studio
```

To intentionally replace existing local synthetic data:

```bash
RESET_SEED=true npm run db:seed
```

The seeder refuses non-local targets and will not replace existing data unless
`RESET_SEED=true` is supplied.

## Insurance model

This synthetic model is used to develop and test a client-side Gateway. The
MorphUI workspace API does not connect to it directly. The model contains:

- customers, branches and relationship managers
- motor insurance products, policies and insured vehicles
- claims and settlement information
- renewal pipelines and follow-up information
- policy endorsements and premium changes

The default seed produces approximately 3,000 customers, 8,000 policies, 1,400
claims, 2,500 renewals and 900 endorsements. Set `SEED_SCALE=0.1` in `.env` for
a smaller dataset.

All generated identities and contact details are synthetic. Emails use reserved
testing domains, and the data must not be treated as real customer information.

## Project structure

```text
app/                  MorphUI React application
app/api/workspaces/   Validated dynamic workspace APIs
app/api/gateway/      Gateway health surface
db/schema.ts          PostgreSQL schema, constraints and indexes
db/app-state-schema.ts Morph control-plane persistence model
db/migrations/        Versioned SQL migrations
db/seed.ts            Deterministic synthetic insurance data generator
db/queries.ts         Read-only queries for dynamic workspaces
db/verify.ts          Database smoke test and sample output
docker-compose.yml    Local PostgreSQL 16 service
lib/workspaces/       Prompt planner and safe UI-spec builders
lib/gateway/          Versioned Gateway contract, client and demo enforcement
docs/gateway-protocol.md Client Gateway trust boundary and endpoint contract
```

## Dynamic workspace API

The main interface sends a natural-language request to
`POST /api/workspaces/generate`. MorphUI converts it into an allowlisted,
read-only JSON query plan and sends that plan to the client-hosted Gateway. The
Gateway verifies the user, enforces authoritative entities and fields, compiles
parameterized SQL internally, masks sensitive fields and returns only approved
results. Raw SQL and database credentials never enter MorphUI.

The Data sources page includes a five-step PostgreSQL onboarding flow. It
checks Gateway health, verifies an administrator identity, performs `LIMIT 0`
probes against policy-approved joins, lets the administrator request datasets,
and stores only connector metadata and permissions in Morph's control plane.

The current planner supports policies, claims, renewals and endorsements. Set
`MORPH_GATEWAY_URL` and the scoped `MORPH_GATEWAY_SERVICE_TOKEN` to use a real
client Gateway. When no Gateway URL is configured, local and hosted prototypes
use a deterministic demonstration Gateway with the same strict policy checks.
A configured Gateway failure never falls back to demo data and no partial
results are displayed.

Morph's D1 application database stores control-plane state such as users,
workspace definitions, connector metadata, preferences and audit identifiers.
Table and rule edits in MorphUI are non-authoritative policy requests. Only the
client Gateway can grant data access. Database credentials, customer data,
client policy files and identity-provider credentials remain client-side.

Run the planner/API and PostgreSQL contract tests with:

```bash
npm run test:workspace
npm run test:gateway
npm run test:app-state
npm run test:db
```

See `docs/gateway-protocol.md` for the Gateway v1.3 endpoint and trust model.

The v1.3 workspace engine is catalogue-driven. Gateway discovery returns the
approved business vocabulary. A structured AI planner interprets each request
into a typed data-and-presentation plan, and a deterministic validator rejects
any entity, field, value, filter, grouping, metric or UI block outside that
catalogue before the Gateway is called. The model receives the prompt and
sanitized catalogue only; it never receives database credentials or customer
result rows. When the model provider is unavailable, MorphUI uses a clearly
identified deterministic fallback only when demo compatibility mode is explicitly enabled.

Presentation instructions are part of the model-generated workspace plan rather
than a fixed screen mapping. The planner may compose metrics, filters, charts,
record tables or grouped summary tables according to the user's request. Every
proposed block is schema validated before rendering.

Enable model planning by setting `MORPH_AI_PLANNER_ENABLED=true`. For Gemini testing,
set `MORPH_PLANNER_PROVIDER=google`, `MORPH_PLANNER_MODEL=gemini-3.5-flash-lite`, and
store `GOOGLE_GENERATIVE_AI_API_KEY` as a server-side secret. To switch back to
OpenAI, select `MORPH_PLANNER_PROVIDER=openai`, an OpenAI model ID, and
`OPENAI_API_KEY`. Only the selected provider is called; failures never trigger a
paid-provider switch. Keys are never exposed to the browser or committed to Git.
Google free-tier testing should use synthetic prompts and catalogue metadata only.
Google planning defaults to the pinned Flash-Lite model with low thinking effort
for interactive latency; this does not weaken catalogue or Gateway validation.
Requests have a 30-second deadline and at most one retry; quota or provider failures
return a safe, actionable error without querying records. Compatibility fallback requires
`MORPH_ALLOW_RULE_BASED_PLANNER=true` and is restricted to explicit demo mode.

## Run the client Gateway locally

The first installable PostgreSQL insurance Gateway is in `gateway/`. It is a
separate Docker service; MorphUI never imports its database executor.

```bash
cp .env.example .env
npm run db:setup
npm run gateway:up
```

The local stack provisions a dedicated read-only PostgreSQL role, mounts the
client policy read-only and exposes the Gateway only on loopback port `8788`.
The values in `.env.example` are development credentials and must be replaced
for every client installation. Health checks do not require an end-user token;
query execution requires a signed assertion from the configured OIDC issuer.

Gateway validation commands:

```bash
npm run gateway:typecheck
npm run test:gateway-service
npm run test:gateway-postgres
npm run gateway:build
```

See `gateway/README.md` for the client installation and production hardening
checklist. This first adapter supports the repository's insurance schema;
additional industries will require explicit catalog adapters rather than raw
SQL access.

## Request understanding and analytical answers

The AI chooses a record query or an approved complete-population analysis and
its display blocks. Table-only requests cannot add charts or KPI cards. Growth
uses approved dates and complete calendar intervals; missing/zero baselines have
no invented percentages. Charts can show levels, absolute change or percentage
change, while missing average periods remain unavailable and break the line.

The current adapter supports policies, claims and endorsements (renewals are
policy expiry queries), approved count/sum/average measures, a single date grain
and optional category grouping. It does not promise to answer arbitrary joins,
forecasts, writes or unavailable measures. Ambiguity returns a focused question;
unsupported requests explain the limitation. AI configuration, credential, quota
and timeout failures return actionable errors instead of substitute dashboards.

Install the protocol 1.3 Gateway and approve its aggregateMetricIds alongside
the updated app. Set a new provider key through the server's secret manager,
then run `npm run planner:verify-live` to verify live model interpretation.
Unit/integration checks use synthetic fixtures and mocked providers and do not
establish live AI availability or a live customer database connection.

### Core prototype reliability benchmark

`npm run planner:verify-live` scores 13 synthetic insurance requests, including table-only and chart-only displays, filters, grouped counts, percentage growth, ambiguous requests and prohibited/unavailable operations. It reports case IDs, safe failure descriptions and elapsed milliseconds, then exits nonzero if any case fails. A provider error never counts as a successful clarification. This is a quality test, not a hard-coded command router.

By default it uses the server's configured AI credentials and tests planning/rendering only. To test a deployed API, set `MORPH_BENCHMARK_URL` to the generation endpoint and, for a private Sites deployment, pass its service credential through the `MORPH_BENCHMARK_TOKEN` environment variable. Never put credentials in command arguments, source files or reports. The deployed mode includes authorization, Gateway execution and rendering. Customer results are never included in its output.

Opening the app does not invoke the AI automatically. Generation shows an elapsed-time indicator rather than simulated completed stages. Cancel stops the UI wait, suppresses stale responses and propagates cancellation to the pending planner where the hosting transport supports disconnect signals. A Gateway query already executing may still finish. Clarification messages retain the model's question; users answer in chat to continue the original request.

Existing PostgreSQL analytics tests verify arithmetic against fixtures: full-population totals before limits, percentage changes, missing buckets, undefined baselines, averages and category alignment. Passing the planner benchmark alone does not prove those calculations or guarantee provider availability.

### Workspace interaction

The normal Workspaces page is the presentation experience: enter a request, build a real workspace, and refine it in the side chat. Example prompts populate the same composer and use the same planner and Gateway when submitted. There is no separate guided demo or presentation mode. A small sample-data label identifies the synthetic insurance source.

### Workspace and chat experience

The Workspaces page starts with a focused request composer. If Morph needs clarification, the chat opens immediately, even before a workspace exists, and replies continue the original request. After successful generation, the main canvas displays the workspace beside that same conversation (below the canvas on smaller screens). Follow-ups keep the last successful response visible during planning, clarification, errors and cancellation. The panel records a bounded, session-local transcript; it is not sent as result data to the model or saved as query results. Clarification answers include only the unresolved request and question so the planner can resolve a short answer correctly. Data-access information, request interpretation and the approved query remain available through **Details**. **New workspace** clears the current conversation and query context.

### Optional plan review

**Build workspace** still fetches data immediately after planning and authorization. **Review plan** instead opens a chat card showing the proposed dataset, measure, grouping, filters, fields, time period and display format. Review requests require the AI planner and return definitions only: they do not call the query execution endpoint or create a successful workspace-run record. Catalogue discovery still checks the current identity and approved metadata.

Ask for changes in chat to create a revised review, then select **Run this plan**. This performs a fresh session check, discovers the currently enabled catalogue, validates the complete definition and executes it through the Gateway. The reviewed query and display must round-trip exactly; unavailable fields, changed catalogue versions and limits that would require clamping are rejected. Running a reviewed definition does not invoke the AI a second time. The Safety details identify this as a revalidated reviewed plan rather than claiming a new AI generation.

The chat's **Review changes before fetching data** option applies to subsequent requests until turned off. Discarding a review keeps the last successful workspace; a new workspace clears the pending review. Reviews remain session-local and contain no result rows or authorization grants. AG-UI uses a `plan_review` interrupt and an explicit `run` resume bound to the thread and canonical definition. Its digest correlates the review, not identity or permission; it is neither a signed authorization token nor a durable/one-time approval. Current Gateway checks are always authoritative.

JSON clients can send `action: "review"` to `/api/workspaces/generate`, then `action: "run_reviewed"` with the returned `definition` as `reviewedPlan`. Omitting `action` preserves ordinary generation. The AG-UI browser flow uses the same service and checks.

`npm run planner:verify-review` checks a live table review → donut revision → exact-definition execution over AG-UI, including the absence of an execution stage before approval. It uses the same `MORPH_BENCHMARK_URL` and optional owner-only `MORPH_BENCHMARK_TOKEN` configuration as the other live verifiers. It prints safe step metadata, not prompts or result records.

### Regression examples

The three premium table → donut → filtered-donut requests remain developer regression fixtures, not a separate product mode. `npm run planner:verify-ag-ui` verifies those requests through the live AG-UI endpoint. The normal interface accepts users’ own requests and follow-ups.

### AG-UI workspace interaction

The browser uses `POST /api/workspaces/agent`, an AG-UI 1.0 HTTP/SSE adapter built with the official `@ag-ui/core` and `@ag-ui/encoder` SDKs. The existing JSON generation endpoint remains available for existing clients. Both use the same generation service, rate budget, session, catalogue validator, and client Gateway.

Actual execution emits `RUN_STARTED`, ordered `STEP_STARTED`/`STEP_FINISHED` events, a definitions-only `STATE_SNAPSHOT`, an assistant explanation, and a terminal event. The workspace commits only after a validated success and complete stream; interrupted, cancelled, malformed, or failed runs preserve the previous view. HTTP200 alone never means success. This is stage streaming, not model-token streaming or hidden reasoning.

Clarification ends with an `input_required` interrupt and opens chat. Replies resume through bounded, replay-style context: the original request, question, and last six answers. Interrupt IDs correlate the question with its thread; they are not authorization tokens. No server checkpoint, cross-device conversation history, background jobs, or automatic reconnection is implied. Every continuation independently reauthorizes the user and query. Client state cannot grant permissions.

This endpoint intentionally supports one user text message per request, no frontend tools, and only approved workspace definitions/clarification state. Result rows and Gateway credentials never enter shared planner state. Masked, authorized results travel to the browser in the final result and are not automatically persisted as an AG-UI history. Arbitrary UI code and raw SQL remain prohibited.

Run `npm run planner:verify-ag-ui` with `MORPH_BENCHMARK_URL` set to the hosted generation or agent endpoint to verify the three real-model regression requests over AG-UI. Provider availability and browser visual QA are separate checks.

### Diagnosing planner failures

Planner and server-reported stream failures show a generated `Reference` UUID in the interface. Match that ID to `morph_planner_error` / `morph_agent_error` logs; individual provider attempts carry the same planner request ID. Terminal failures use error-level logs even when the AG-UI transport returns HTTP200. Logs contain safe failure codes and timing, never prompts, result rows, credentials, or provider response bodies. A successful health check or benchmark does not prove an intermittent user failure is resolved; retain the failing request and reference when investigating.

Release packaging must replace the hosting checkout's `dist/` with the complete verified build output before running the Sites source helper. Copying files over an older build leaves obsolete hashed assets in the archive. If a version has already been saved, use a new source checkpoint for a corrected archive; saving the same commit reuses its existing version.

## Personal record views

Try “List individual active policy records without totals” in a configured
workspace. On a record table, switch between Table, Board and Focus. Board
groups the returned rows by personal review status. Focus advances through
unmarked rows when you mark one Flagged or Reviewed. Use the record link to
inspect details. Sorting, filtering and changing layouts preserve marks within
the current result. Counts describe the matching loaded rows only.

**Set default on device** remembers the layout for this organization, user
and dataset in the current browser. Set Table as default to clear it. Explicit
table requests override this preference. Grouped summaries and charts keep
their original presentation. The layout preference contains no result values.
Review marks are temporary and disappear when leaving or rebuilding the view.
They do not update the source, notify coworkers or change exports.

## My work

Apply the D1 migrations before starting the updated application. Save a workspace,
expand **My work**, and select a view you own. Try “Review claims, then call
customers, then follow up”. Inspect the proposed checklist, due date and priority
before adding it. Supported human steps are review, call, follow up, verify,
reconcile and prepare a report. Unknown steps block creation. These are personal
work instructions. No calls, emails, payments or source writes occur.

The queue suggests the earliest unfinished work, prioritizing High when dates
match, and otherwise offers a pinned workspace. Opening it runs a fresh authorized
request. Complete, undo, reschedule, change priority or remove a checklist in
the grid. Refresh to pick up edits from another browser. Each update checks
the stored version. Deleting a saved view also deletes its checklists. The
queue stores the workspace reference and scheduling metadata without row data.
The demo uses a shared synthetic identity. Use separate verified accounts for
private work.

**Save across devices** sets an account default per dataset. Explicit layout
requests take precedence, followed by the synced layout, then the device default.
Temporary row review marks remain local to the open result.

See [Gateway source routing](gateway/README.md#routing-approved-reads) for
deployment-managed PostgreSQL and HTTPS sources.

## Team review

Apply migrations through `0005_review_events`. In demo mode request “List individual
active policy records in a table only”. Select Review on a row, choose a reason
and due date and confirm the request. The demo can simulate both roles. Use the
Pending filter to find requests among the current results. In Board or Focus,
open a record link to see the same workflow. The team status is separate from
temporary personal marks.

| Current state | Who | Available decisions |
| --- | --- | --- |
| New, returned, withdrawn or completed | Member or administrator | Request review |
| Pending | Requester | Withdraw |
| Pending | Another administrator | Approve or return |
| Approved | Requester | Complete |

Production review is opt-in. Set a stable, random, per-environment secret
`MORPH_REVIEW_SECRET` of at least 32 characters on the Worker using its secret
manager. Without it, source queries remain available with review disabled.
Rotating the secret changes the record keys and requires planning for historical
access. The API checks the current session, organization, connector, enabled
dataset and revision. It accepts signed record references for ten minutes
following a Gateway read. Refresh to obtain new references. It does not repeat
the original source query at each decision. Only individual records with a
unique, unmasked string primary key are eligible. Configure a stable ID on the
source and use a new connector ID when replacing an unrelated dataset.

The latest 30 events are visible in the record panel. D1 stores pseudonymous
record keys, actor IDs, fixed reasons, dates and decisions. Configure retention
before production use. A decision applies only to the internal task. No insurance
decision, source update, outbound message or external automation is performed.
