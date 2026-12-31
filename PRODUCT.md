# BriefReady product plan

## Product

BriefReady helps a client clarify a project request, approve a structured brief, and publish it for freelancers. Freelancers maintain a profile, find relevant published projects, and submit proposals. The existing AI analysis flow remains the source of clarification and keeps the original request unchanged.

## Roles and access

- **Public:** landing page, sign-up, sign-in, public project discovery.
- **Client:** own dashboard, create and clarify projects, approve/publish briefs, compare proposals, award one proposal, message the accepted freelancer, and mark awarded work complete.
- **Freelancer:** own dashboard/profile, browse published projects, submit proposals, view awarded work, and message the client after acceptance.
- Every server route checks the authenticated account role and ownership. Session UUIDs are not authorization.

## Core route map

| Route | Purpose |
| --- | --- |
| `/` | Public product explanation and role entry points |
| `/sign-up`, `/sign-in` | Role-aware account access |
| `/client` | Client project overview |
| `/client/projects/new` | Category, constraints, and AI clarification workflow |
| `/client/projects/[projectId]` | Approved brief, relevant freelancer count, proposals, award/workspace |
| `/freelancer` | Profile, discovery, proposals, and awarded work |
| `/projects/[projectId]` | Published project detail and proposal action |
| `/messages` | Authenticated conversation inbox with unread counts |
| `/messages/[conversationId]` | Private project-linked message thread |
| `/analyze` | Existing standalone analysis workspace retained for compatibility |

## Core entities and state

- Account with role `client` or `freelancer`; server-side password hash and revocable session.
- Freelancer profile with skills, availability, and optional portfolio details.
- Analysis session explicitly linked to its owning client and, when published, its marketplace project.
- Project: `draft → published → in_progress → completed`, with `cancelled` as a terminal alternative.
- Proposal: `submitted → accepted | not_selected | withdrawn`; accepting one proposal awards the project and closes other submissions transactionally.
- Project conversation: created atomically when a proposal is accepted; unique per project/accepted proposal and restricted to that project's client and accepted freelancer.
- Message and receipt: bounded text, server timestamp, recipient delivery timestamp, and recipient read timestamp; unread counts are derived from unread receipts.
- Project activity: append-only author, timestamp, event type, and concise text.

Conversation lists and active threads use visible-tab polling with immediate refresh on focus. The current notification scope is in-app unread badges and notices; no email or push delivery service is configured.

## Availability matching

Counts are computed on the server from persisted freelancer profiles where `available = true` and at least one normalized profile skill matches a category skill mapping. Counts describe available matching profiles, not online presence. Zero matches use a clear empty state.

## Incremental implementation plan

1. **Audit and foundation:** preserve the existing AI engine, document entities/routes/tokens, and confirm the local database target.
2. **Authentication:** add role-aware sign-up/sign-in, password hashing, cookie-backed sessions, and route/API authorization.
3. **Marketing:** replace the engine-only landing page with role-specific entry points and a clear workflow explanation.
4. **Client flow:** attach AI sessions to clients, add project draft/publish, and keep approval explicit.
5. **Freelancer flow:** profiles, availability, discovery, details, and proposals.
6. **Award/workspace:** compare proposals, award transactionally, and add a lightweight activity feed/completion action.
7. **Verification:** migrate only after rechecking both local database URL targets; run existing tests, lint, typecheck, build, and browser checks.

## Audit baseline (2026-12-30)

- Next.js 16.5.3 App Router, React 19.3.1, TypeScript, Tailwind CSS 4, Zod 4, Neon serverless PostgreSQL, Groq/Gemini provider adapters.
- Existing routes: `/`, `/analyze`, `/api/analyze`, `/api/provider`, and `/api/sessions/[sessionId]`.
- Existing analysis sessions are persisted, revisioned, and client-approved, but currently use bearer UUID access and have no account ownership.
- Existing migrations: `0001_analysis_sessions.sql`, `0002_checklist_state.sql`.
- Playwright 1.63 and Chromium project config already exist; no additional browser stack is needed.
- The project root has no Git metadata, so a Git working-tree status cannot be recorded. No destructive Git command was run.
- Sanitized local URL inspection and Neon endpoint mapping confirmed both `DATABASE_URL` and `DATABASE_URL_UNPOOLED` target branch `briefready-development`, database `neondb`. The integration branch is pinned separately and was not accessed for migration.

## Deferred improvements

1. Better requirement intelligence for contradictions, dependencies, and evidence traceability.
2. Deeper client–freelancer collaboration.
3. Project scope, milestones, and change management.
