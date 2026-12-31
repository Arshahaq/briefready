# BriefReady

BriefReady helps a client clarify their own project request before sharing it with a freelancer, agency, or developer. It checks which requirements have exact wording in the original request, highlights unclear and missing decisions, and lets the client approve additions before generating a polished brief.

See the [AI engine handoff](docs/ai-engine-handoff.md) for the verified API surface, persistence boundaries, test evidence, and guidance for future website integration.

BriefReady now includes role-based client and freelancer accounts, project discovery, proposals, private project conversations, and a lightweight awarded-project workspace. The current local workflow is database-backed; no public deployment or seed/demo accounts are included.

## Marketplace journeys

- **Client:** create an account, choose **Post a project**, add category and constraints, review the existing AI clarification workflow, save the current brief, and publish. Use the client dashboard to review proposals, accept one (which opens a private conversation), exchange project messages, and mark awarded work complete.
- **Freelancer:** create an account, complete a profile, mark availability, browse open projects, and submit a proposal. After acceptance, message the client in the project conversation; the dashboard lists proposals and messages.
- **Availability counts:** server-side counts include persisted freelancer profiles where `available = true` and a normalized profile skill matches the project's category. Counts do not indicate online presence. A zero count is displayed as “Be the first to respond”.

Accounts use per-user random salted Node.js scrypt password hashes and opaque, hashed, revocable session tokens in HTTP-only cookies. Project and AI-session APIs check the signed-in user's role and ownership on the server.

Private conversations are created atomically with proposal acceptance and are limited to the project client and accepted freelancer. The inbox polls for new messages and unread counts, refreshes when a tab becomes visible, and records sent, delivered, and read states. Incoming messages produce in-app notices while the user is on BriefReady.

## What the workspace does

1. The client enters a request. The original text is stored unchanged with the analysis.
2. The selected AI provider analyses it into confirmed requirements, unclear wording, missing decisions, risks, deliverables, and client-facing questions. Confirmed and unclear quotes are checked against the original request by the server.
3. The client can add answers or explicitly accept risk proposals. Draft answers are kept separately; only accepted details enter the working request.
4. The workspace shows the original request and the updated request separately. It records accepted changes and their edit/removal history.
5. The client generates a structured brief from the updated request, can edit it, save it, and copy it. A later request change marks the saved brief stale.
6. When the client accepts a proposal, the awarded freelancer and client get a private, project-linked conversation. They can review paginated history, send messages, and see delivery/read receipts and unread counts.

Analysis and accepted work are persisted in PostgreSQL. Session links contain an unguessable UUID and act as bearer links; anyone who has a link can access that session. Keep session links private.

## Stack

- Next.js App Router, TypeScript, React, Tailwind CSS, and Zod
- Groq by default, with Gemini available by explicit provider selection
- Neon PostgreSQL through the serverless HTTP driver
- Playwright and axe-core for browser and accessibility tests

## Local setup

Requirements: Node.js 20.9 or newer and npm.

1. Install dependencies with `npm install`.
2. Add the required server-side values to `.env.local` using the variable names documented in `.env.example`. Never expose provider credentials in browser code.
3. Apply the PostgreSQL schema with `npm run db:migrate` only after checking that both local database URLs point to the intended development branch.
4. Start the app with `npm run dev`.

For a local walkthrough, open `http://localhost:3000`, create a client account, post a project, complete the AI clarification and brief approval steps, then publish it. In a separate browser session, create a freelancer account, complete the profile, browse the project, submit a proposal, and return to the client account to accept it. A working database and a configured Groq or Gemini server-side key are required for the live analysis and persistence path. No deterministic demo-analysis mode is included yet.

The analysis route checks database configuration before calling an AI provider. If `DATABASE_URL` is absent or persistence fails, it reports an error instead of presenting an unsaved session as successful. The request remains in the input box on analysis failure.

## Database and migrations

The Neon serverless HTTP driver is used only from server-side modules and API routes. The migration runner is `scripts/migrate.mjs`; versioned SQL migrations are in `migrations/`. Migrations use `DATABASE_URL_UNPOOLED` when present, or a direct (non-pooled) `DATABASE_URL`; pooled `-pooler` URLs are rejected. The runner uses the Neon driver's WebSocket pool for an interactive transaction and closes the client and pool before exiting.

`migrations/0001_analysis_sessions.sql` creates:

- `analysis_sessions`: unguessable session ID, selected provider, immutable `original_request`, current `working_request`, validated analysis JSON, accepted-change JSON, structured change-history JSON (including timestamped risk accept/reject transitions), saved answer drafts, editable brief JSON, revision counters, and timestamps.
- `briefready_schema_migrations`: migration names and application timestamps, created by the migration runner.

`migrations/0002_checklist_state.sql` adds nullable JSONB checklist state. It stores a snapshot of analysis deliverable IDs/text/status separately from the editable checklist items and their completion flags. If a session predates this field, the UI initializes it from that session's current analysis. A changed analysis snapshot resets old checklist edits rather than matching by array position or display text.

The `analysis_sessions` revision field is updated with a compare-and-swap write so concurrent session updates do not silently overwrite each other. Checklist state also has its own revision: a stale tab receives a conflict and must explicitly retry before its checklist can replace newer checklist state. Risk decisions are stored as ordered events in the existing `change_history` JSONB, scoped to an analysis snapshot and stable suggestion ID; no additional migration is needed. A rejected suggestion changes only that history, while an accepted suggestion uses the normal client-approved mutation path. Conflicting decision transitions return a conflict rather than silently replacing another tab's choice. Checklist writes preserve accepted changes, drafts, and the brief. Accepted additions are deduplicated when constructing the working request. The original request is never updated.

`migrations/0003_marketplace.sql` adds accounts, account sessions, freelancer profiles, owned analysis sessions, marketplace projects, proposals, and project activity. Project publication requires a saved current brief owned by the signed-in client. Proposal acceptance updates the project and competing proposal statuses in one statement.

`migrations/0004_project_clarifications.sql` stores client answers to open brief questions. `migrations/0005_project_messaging.sql` adds project conversations, messages, delivery/read receipts, indexes, and a backfill for existing accepted proposals. Proposal acceptance creates its conversation in the same SQL statement as the award. The messaging migration is source only until it is applied to an explicitly verified non-production database target.

Run migrations after configuring `DATABASE_URL_UNPOOLED` (recommended) or a direct `DATABASE_URL` and before exposing the app to users. The migration runner serializes concurrent runs with a transaction-scoped advisory lock and applies tracking-table creation, pending migrations, and migration records in one transaction. Any failure rolls back the transaction. It prints migration names and sanitized error types only; it does not print connection strings or provider errors.

## AI provider configuration

The server reads `AI_PROVIDER`; if unset, it selects Groq. There is no automatic fallback between providers.

- Groq uses `GROQ_API_KEY` and defaults to `openai/gpt-oss-20b`.
- Gemini is selected only when `AI_PROVIDER` is set to `gemini`; it uses `GEMINI_API_KEY` and defaults to `gemini-3.8-flash`.
- Model IDs can be overridden with the provider-specific model variable. Check your provider account and current model availability before changing a model.

The analysis and polished-brief prompts are client-facing. Responses are validated with Zod before use. Brief facts must include exact quotes that the server verifies against the working request; unmatched claims are moved to review questions rather than marked confirmed.

## Vercel deployment

1. Import the source repository into Vercel and use the Next.js framework configuration in `vercel.json`.
2. Add `DATABASE_URL` and the selected AI provider’s server-side configuration to the Vercel project’s Environment Variables. Do not use a `NEXT_PUBLIC_` prefix for secrets.
3. Run `npm run db:migrate` against the intended Neon database before routing traffic to the deployment.
4. Deploy and verify a new session, a saved refinement, a reload, and a generated brief in the deployed environment.

This repository contains deployment configuration, not proof of a live Vercel deployment. Provider access and deployment behavior must be verified in the target environment.

## Messaging APIs

- `GET /api/conversations` lists only conversations the authenticated account participates in, with latest message and unread count.
- `GET /api/conversations/{conversationId}/messages` returns a bounded page of history and supports `before`/`after` UUID cursors.
- `POST /api/conversations/{conversationId}/messages` sends an idempotent message using a client-generated UUID and a 4,000-character limit.
- `POST /api/conversations/{conversationId}/receipts` acknowledges up to 100 message IDs as delivered or read. The server verifies that the caller is the receipt recipient and a conversation participant.
- `/messages` and `/messages/{conversationId}` provide the private inbox and responsive thread.

The browser polls the active thread every 2.5 seconds and conversation summaries every 12–15 seconds while visible. It pauses polling in a hidden tab and refreshes on focus/visibility return. Notifications are in-app only; email and browser push are not configured.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run typecheck` | Generate Next route types and type-check |
| `npm run lint` | ESLint |
| `npm run db:migrate` | Apply unapplied SQL migrations |
| `npm run build` | Production build |
| `npm test` | Production build and Playwright suite |
| `npm run test:integration` | Guarded migration and PostgreSQL integration suite on the isolated Neon test branch |

Automated tests use local provider stand-ins or browser-mocked API responses. The Playwright config deliberately clears `DATABASE_URL`, so API tests verify the clear storage-setup failure instead of touching a real database. Tests do not make live Groq or Gemini calls. They do not prove that a live provider account or a deployed database is configured.

Session-store adapter tests use an in-memory SQL client to exercise persistence, failure mapping, and revision retries. They are mocked database-client tests, not PostgreSQL integration tests; no disposable local PostgreSQL service is configured by this project. The default Playwright suite excludes `*.integration.spec.ts`, and its app servers explicitly clear `DATABASE_URL`.

### PostgreSQL integration tests

The integration suite uses the Neon schema-only branch `briefready-integration-test` in the existing project. Schema-only branching copies database structure without row data; the branch is a persistent root branch and is not deleted by the test command. The suite connects to the branch's direct endpoint and never uses `DATABASE_URL` or `DATABASE_URL_UNPOOLED`.

Set `DATABASE_URL_TEST` in the ignored `.env.test.local` file to the direct connection URL for that test branch. The integration runner checks the endpoint hostname and database name against `scripts/integration-target.json`, removes the production database variable names from the test-runner environment, applies the repository migration only after the check passes, and runs serial PostgreSQL tests. A changed or unknown endpoint fails closed until the pinned target is reviewed and updated.

Run `npm run test:integration` to apply pending migrations to the isolated branch and verify migration tracking/idempotency, session JSONB persistence, constraints, revision races, proposal-award conversation creation, private participant filtering, receipts, and rollback behavior against PostgreSQL. This command can modify only the pinned test branch; it creates and removes uniquely named test rows and a temporary rollback-test table there. Do not point the test URL at production or another database.

For a controlled cutover, setting `BRIEFREADY_MAINTENANCE_MODE=1` keeps pages readable, displays a read-only notice, and returns 503 for every non-safe HTTP method before application handlers run. A sensitive, short-lived `BRIEFREADY_SMOKE_TEST_TOKEN` may be used only by an authorized smoke-test client through the `x-briefready-smoke-test-token` header; remove it before disabling maintenance.

## Privacy and limitations

Submitted text is sent to the provider selected by the server and is stored in the configured PostgreSQL database. Refinement drafts are persisted per analysis session with per-field revisions. While a save is pending or has failed, the workspace keeps a versioned recovery copy in `sessionStorage`, scoped to that session, and compares its base revision with the server draft before restoring it. A mismatch keeps both versions available for an explicit choice. Browser recovery is limited to the current browser tab session; it is not synced across devices and can be lost when browser storage is cleared or unavailable. Do not paste passwords or sensitive personal information.

- A matching quote shows that the words exist; it does not prove that the AI interpreted them correctly.
- Risk, missing-information, and question coverage can be incomplete. Review every item.
- The vague-word check covers common English wording only.
- Account sessions are stored as hashed tokens and expire after 30 days; users currently have no password reset or account recovery flow.
- Conversation and message APIs return no conversation data to users outside the project client and accepted freelancer. Delivery/read states require the recipient's browser to poll or open the conversation.
- Existing analysis sessions created before account ownership was added remain ownerless and are not accessible through signed-in session APIs.
- A deterministic demo-analysis mode and demo seed data are not configured. Local live analysis requires a provider key and database; deployment must configure its own environment.
- Sessions remain stored until the client uses **Start over** to delete one or a database owner removes it. No automatic retention cleanup is configured.
- The handwritten sample is not a live analysis and cannot save refinements.
