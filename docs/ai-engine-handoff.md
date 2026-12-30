# BriefReady AI engine handoff

## Status and scope

The current engine is the foundation for future client-facing workflows. This note describes the verified code and test setup; it does not add authentication, ownership, or a public deployment. Keep the existing analysis, explicit-approval, revision, and persistence paths when integrating it.

## Feature-to-implementation map

| Capability | Current implementation |
| --- | --- |
| Request analysis | `POST /api/analyze` validates the request, selects the server-configured provider, validates the model response, builds an analysis, and persists a session. |
| Confirmed, unclear, and missing items | `src/lib/evidence.ts` verifies quoted evidence against the original request. Unsupported or solely vague claims are not marked confirmed. Missing decisions and client questions remain review items. |
| Risk suggestions and decisions | Analysis snapshot and suggestion identifiers are stored with analysis. Explicit accept/reject transitions are appended to `change_history`; acceptance uses the approved-change path and rejection does not change the working request. |
| Questions and refinements | The workspace lets clients answer questions and clarify items. Draft text is separate from accepted changes; only explicit approval updates the working request. |
| Original and working request | `original_request` is created from the submitted text and is not updated by session mutations. `working_request` is rebuilt from active approved changes. |
| Polished brief | The server generates a brief from the working request and unresolved items. Quote checks prevent unmatched model claims from being presented as confirmed. Clients can edit, save, copy, and refresh it; request changes make it stale. |
| Checklist | Checklist state is persisted in its own JSONB field and has an independent revision. A stale analysis or checklist revision produces an explicit conflict. |
| Draft autosave and recovery | Drafts are versioned per field on the server. Browser recovery uses session-scoped `sessionStorage` backups, serializes writes, and preserves both versions when revisions conflict. This is not cross-device storage. |
| Session reopening | `GET /api/sessions/{sessionId}` restores the saved session. The session UUID is a bearer link, not authenticated ownership. |
| Concurrency and persistence | Session updates use compare-and-swap on the session revision; checklist and drafts also validate their own revisions. PostgreSQL stores the session JSONB fields. |
| Provider selection | `AI_PROVIDER` selects Groq or Gemini per provider call; unset means Groq. The analysis provider is stored on the session, but brief generation uses the server's current `AI_PROVIDER`. There is no automatic provider fallback. Provider/model availability has not been live-tested in this verification. |

## API surface

- `POST /api/analyze` accepts `{ "request": string }` (20–8,000 characters) and returns `{ "session": ... }` on success.
- `GET /api/provider` returns the selected provider name for UI disclosure; it does not return credentials.
- `GET /api/sessions/{sessionId}` retrieves a session. `DELETE` removes it.
- `PATCH /api/sessions/{sessionId}` accepts a validated operation: `accept`, `decide-risk`, `edit`, `remove`, `generate-brief`, `save-brief`, `save-draft`, or `replace-checklist`. Risk proposal operations include the analysis/suggestion identity and expected prior decision. Revision conflicts, stale analysis, invalid input, storage errors, and missing sessions return explicit error objects rather than success-shaped fallbacks.

The project website now requires a signed-in client for analysis creation and checks the authenticated owner on session reads, updates, and deletion. A session UUID is only an identifier; it does not grant access. Sessions created before the owner column was added have no owner and cannot be opened through the authenticated website.

The current analysis rate limiter is process-local and best-effort, not a distributed abuse-control boundary. Sessions have no automatic retention cleanup and remain until explicitly deleted.

## Persistence and migration status

The repository migrations are `migrations/0001_analysis_sessions.sql`, `migrations/0002_checklist_state.sql`, and `migrations/0003_marketplace.sql`. Migration `0003_marketplace.sql` was applied to the verified `briefready-development` branch on 2026-12-30. Production and `briefready-integration-test` were not queried or changed for this migration. Risk decision history continues to use the existing `change_history` JSONB.

## Configuration names

Set values only in server-side environment configuration; this document intentionally lists names, never values.

- Application/provider: `DATABASE_URL`, `AI_PROVIDER`, `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_BASE_URL`, `GROQ_TIMEOUT_MS`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_BASE_URL`, `GEMINI_TIMEOUT_MS`, `RATE_LIMIT_PER_MINUTE`.
- Migration runner: `DATABASE_URL_UNPOOLED` (preferred) or a direct `DATABASE_URL`.
- Guarded integration tests only: `DATABASE_URL_TEST` in the ignored `.env.test.local` file.

The configured provider receives submitted text; brief generation also sends the current working request and unresolved-item text. Session content is persisted in the configured PostgreSQL database. Never expose provider credentials in browser code.

## Verification evidence and limits

- `npm test`: 58 Playwright tests passed. The standard config clears `DATABASE_URL` for its app servers and points provider requests at local stand-ins; other browser cases mock the API. This is not live-provider or real-database coverage.
- `npm run test:integration`: 12 tests passed through `scripts/run-integration.mjs`. That runner validates the pinned test endpoint/database against the checked-in target, rejects pooler/production targets, and removes `DATABASE_URL` and `DATABASE_URL_UNPOOLED` from the test child environment.
- `npm run lint`, `npm run typecheck`, and `npm run build`: passed.
- The automated browser suite covers the main workflow, risk decisions/reversal, checklist persistence, draft recovery/retry/conflicts, brief staleness, empty/error states, keyboard interaction, and responsive accessibility checks. A separate manual walkthrough against the shared localhost page was not performed; that page was unavailable.
- Neither Groq nor Gemini was tested live. The actual configured account, model availability, production database schema, deployment, and authentication behavior remain unverified.

## Website integration sequence

1. The public landing page links to distinct client and freelancer account journeys.
2. Client intake stores category and optional project constraints in browser session storage while the existing analysis engine runs. The original request remains immutable.
3. Session ownership is tied to the signed-in client; after saving the current polished brief, explicit publication links the marketplace project to that analysis session.
4. Freelancers maintain skills/availability, browse projects, and submit proposals. Clients can accept one proposal; the awarded project supports updates and client completion.
5. Before production use, configure the deployment database and selected AI provider, verify the production schema separately, and perform a reviewed deployment. No production database or hosting changes were made here.
