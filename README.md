# BriefReady — Make the scope clear before the work begins

BriefReady is an evidence-verified Project Clarity and Scope Management platform for freelancers, small teams, and agencies. It separates verified client statements from vague wording and missing decisions so assumptions are never presented as confirmed requirements.

## Architecture
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4 (Light & Dark mode, RTL support for Arabic).
- **Browser-First Deterministic Engine (`src/engine/`)**:
  - `verify.ts`: Shared deterministic quotation verifier used identically on client and server. Performs Unicode canonical equivalence (NFC/NFD per grapheme so precomposed Indic nukta characters such as `फ़` U+095E match decomposed `फ` + `़` U+092B U+093C), whitespace/case/quote/dash normalisation, exact UTF-16 offset mapping, approximate match detection (`needs_review` with word-level diff), and `Intl.Segmenter` grapheme-safe highlighting.
  - `rules.ts`: Local rule-based extractor (zero network calls) with English full coverage and Hindi basic coverage, context-aware vague-term skipping, and contradiction detection.
  - `checklists/*.json`: Version-controlled JSON checklist packs (`website`, `mobile_app`, `software`, `design_branding`, `video_content`, `digital_marketing`, `general`).
  - `radar.ts`: Context-Aware Scope Gap Radar with transparent priority scoring (`scope + cost + delivery + technical`, 0–2 each) and Scope Risk Radar.
  - `clarity.ts`: Transparent Clarity Score computed strictly from applicable checklist core decisions minus user-approved Not Applicable decisions.
  - `aiSchema.ts`: Strict versioned Zod validation schema (`SCHEMA_VERSION = "1.0.0"`, `PROMPT_VERSION = "v1"`) coupled with deterministic `verifyQuote` gating.
- **Database & Auth**: Firebase Authentication (Google Sign-In + Email/Password) and Cloud Firestore accessed directly from the authenticated client under hardened `firestore.rules` (enforcing `ownerUid == request.auth.uid`, PII isolation on `/users/{uid}`, verified email writes, immutable `originalText`, and Master Gate checks on `/projects/{projectId}/history/{eventId}`).
- **Server-Side Privileged Proxy (`server.ts`, `src/server/aiHandler.ts`)**: Express + Vite server hosting `POST /api/ai-assist` using `@google/genai` (`gemini-4-hydrogen` configured in `src/config/ai.ts`), sliding-window rate limiting, retry/timeout handling, strict schema + evidence verification, and zero sensitive payload logging.

## Scope of this build

- **CORE**:
  - Browser-first deterministic rule engine (`src/engine/rules.ts`) and shared quote verifier (`src/engine/verify.ts`) that never classifies vague phrasing or unstated assumptions as confirmed requirements.
  - Project-type checklists (`src/engine/checklists/*.json`), Readiness Check (`src/engine/radar.ts`), Transparent Clarity Score (`src/engine/clarity.ts`), and Structured Brief builder (`src/engine/brief.ts`).
  - Exportable PDF readiness certificates and Markdown/text scope briefs (`src/engine/pdfExport.ts`).
- **THE THREE NAMED IMPROVEMENTS**:
  1. **Evidence-Verified Analysis Pipeline**: Every confirmed and unclear item maps verbatim back to immutable UTF-16 offsets (`verify.ts`) with strict Zod + deterministic quote verification for optional AI output (`aiSchema.ts`).
  2. **Context-Aware Scope Gap Radar & Contradiction Checks**: Multi-dimensional priority scoring (`scope + cost + delivery + technical`, `0–2` each) paired with hedge, relative-deadline, flexibility, quantity, media-spec, and contradiction rules.
  3. **Transparent Clarity Score & Rationale Breakdown**: Exact applicable-decision ratio excluding user-marked `N/A` items, surfacing settled/not-settled status and one-line reasons per decision (`ClarityBar.tsx`).
- **EXTRAS**:
  - Optional sign-in-gated Gemini AI enhancement (`/api/ai-assist`) and semantic scope-change comparison (`/api/scope-drift-assist`) with per-user rate limits and a `400`/day global cap (`AI_CONFIG`).
  - Token-gated public Client Sign-off snapshots & responses (`/api/client-review/:token`), Client Message generator (`replyGenerator.ts`), Decision Audit Timeline (`timeline.ts`), Cloud Firestore sync, and animated Launch Walkthrough.

## What is stored and who can see it

- **Saved projects**: Owner-only inside your private Cloud Firestore workspace (`/projects`, keyed by verified `ownerUid`). Raw client request text is stored only when you click **Save** and confirm.
- **Client review links**: When you create a shareable review link, a brief snapshot (verified items, deliverables, open questions, and clarity score — **no email, no raw client message, and no owner user ID**) is stored on the server and is visible to **anyone who has the link** until you revoke it or it expires (default **14 days**).
- **AI requests**: When you sign in, enable AI enhancement, and explicitly confirm sending data, request text is forwarded to Google's Gemini API. *Depending on the API plan in use, Google may use submitted text to improve its products and human reviewers may read it. Do not send confidential client information unless the plan in use excludes this.* BriefReady's server never logs submitted text or AI responses.
- **Browser `localStorage`**: Stores only lightweight UI state (`briefready_theme`, `briefready_lang`, `briefready_intro_skipped`, and an optional local avatar image fallback when cloud storage is unavailable) — never client request text.

## Production

- **Authentication & Global AI Budget**: By default, `/api/ai-assist` and `/api/scope-drift-assist` require a verified Firebase Auth ID token (`AI_CONFIG.requireSignInForAi = true`, overridable locally via `AI_REQUIRE_SIGN_IN=false`) and enforce a `400`/day global request cap alongside per-user minute/day quotas keyed strictly by verified `uid:...`.
- **Distributed Rate Limiting (Multi-Instance Deployments)**: The built-in in-memory rate limiter enforces limits per server process only. In multi-instance production environments (such as Cloud Run), configure `RATE_LIMIT_REDIS_REST_URL` and `RATE_LIMIT_REDIS_REST_TOKEN` (Upstash-compatible REST Redis) so per-user and `"global"` counters synchronize across all instances, and keep Cloud Run max instances small (for example `2`) if Redis is not attached.

## Known Limitations
- **Rule-based language coverage**: Rule coverage is strongest for website-style requests and English; Hindi is basic; other languages need AI assist. Non-English text still preserves verbatim quotes, UTF-16 offsets, and grapheme-safe highlighting when reviewed manually or with optional AI assist.
- **AI Privacy Notice**: Optional Gemini AI assistance is off by default and requires sign-in plus explicit per-analysis consent. Depending on the Gemini API tier configured, submitted text may be processed under Google's standard API terms; do not submit confidential client data unless using a zero-retention plan.
- **Email/Password Sign-In**: Google Sign-In is provisioned automatically; if Email/Password registration is used, ensure the Email/Password provider is enabled in Firebase Console → Authentication → Sign-in method.

## Running & Testing
```bash
npm run dev          # Start Express + Vite dev server on port 3000 (AI_REQUIRE_SIGN_IN=false optional locally)
npm run test         # Run golden & security Vitest suite
npm run lint         # TypeScript type-checking
npm run lint:rules   # ESLint security rules check on firestore.rules
npm run build        # Production build
```

## Disclosure
Built with `@google/genai`, React, TypeScript, Vite, Tailwind CSS, Firebase Authentication, Cloud Firestore, Zod, Lucide Icons, and Vitest.
