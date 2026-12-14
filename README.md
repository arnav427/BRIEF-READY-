# BriefReady

> **"Make the scope clear before the work begins."**

BriefReady is an AI-powered **Requirements Intelligence and Scope Protection Platform** built for freelancers, agencies, consultants, and product teams. It transforms unstructured client emails, briefs, and chat threads into evidence-backed project briefs—surfacing missing decisions, clarifying approximate commitments, verifying every claim against verbatim quotes, and controlling post-kickoff scope changes.

---

## 1. Problem Statement & Solution

Client projects routinely suffer from hidden assumptions, vague timelines ("around next month"), approximate budgets ("lagbhag ₹50,000"), untracked WhatsApp changes, and misaligned expectations.

BriefReady solves this with a **local-first, evidence-backed workflow**:
1. **Paste a client request** (email, brief, or multi-turn chat thread in English, Hindi, Hinglish, or Arabic).
2. **Analyse deterministically in the browser** — no account or external API call required for core analysis.
3. **Inspect verbatim evidence** — every requirement links directly to its exact UTF-16 character span in the original client text.
4. **Resolve missing decisions & clarify uncertainty** — generate polite client questions (Email or WhatsApp-ready).
5. **Lock versioned scope baselines, collect client approval, and control scope drift** with immutable audit history.

---

## 2. Core Capabilities

1. **Evidence-First Requirement Analysis** — Separates confirmed requirements, unclear/approximate statements, client exclusions, and missing core decisions.
2. **Conversation Intelligence** — Supports multi-turn client message threads with polarity reversal and turn-level attribution.
3. **Multilingual Scope Intelligence** — Handles English, Hindi (Devanagari), Hinglish (Romanized Hindi), and Arabic, including approximate budget and timeline cues across languages.
4. **Input Quality & Intent Guard** — Detects random gibberish, empty chatter, and greetings without fabricating requirements or scores.
5. **Scope Gap Radar** — Highlights unsettled core decisions and tracks real Clarity Scores without fake metrics.
6. **Deterministic Evidence Verification** — Shared browser/server `verifyQuote` engine checking exact normalized matches, approximate `needs_review` diffs, and unverified rejections using grapheme-safe Unicode segmentation.
7. **Scope Drift Detection** — Compares follow-up client messages against approved scope baselines (deterministically, with optional AI assistance).
8. **Versioned Scope Control** — Immutable scope snapshots (`v1`, `v2`, ...) with structured Change Requests (`CR-1`, `CR-2`, ...).
9. **Client Review & Approval Links** — Token-hashed (`/api/client-review/:token`) external review portal showing only approved client-facing summaries (zero internal notes or owner PII), expiry enforcement, and duplicate-response protection.
10. **Project History & Timeline** — Decision audit log and interactive six-stage Project Lifecycle map.
11. **Client Communication Drafts** — Polite Email and WhatsApp-formatted clarification and scope-agreement messages.
12. **Portable Project Export & Validated Import** — Strips sensitive IDs/tokens on export and validates schema + 2 MB size cap before import.
13. **Optional Consented Gemini AI Enhancement** — Off by default, requires explicit consent, enforces strict schema validation + verbatim quote verification, and preserves deterministic results on any AI outage.

---

## 3. Live Deployment URLs

- **Development App URL:** `https://ais-dev-kmygrrlt55bimzn3pjoxjw-969594745775.asia-southeast1.run.app`
- **Shared App URL:** `https://ais-pre-kmygrrlt55bimzn3pjoxjw-969594745775.asia-southeast1.run.app`

---

## 4. System Architecture

- **Frontend (SPA):** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide icons, Motion animations.
- **Deterministic Core Engine (`src/engine/`):** Runs 100% locally in the browser and is shared identically with the Express backend for verification and self-tests.
- **Backend Server (`server.ts`, `src/server/`):** Express server mounting Vite middleware in development and static `dist/` assets in production. Handles:
  - `GET /api/health` — Non-sensitive runtime status (prompt/schema versions, AI configured, App Check enforcement, live rate-limiter backend mode).
  - `GET /api/verification/privacy-status` — Non-sensitive architectural privacy posture.
  - `POST /api/verification/self-test` — Authenticated, rate-limited backend verification suite runner.
  - `POST /api/ai-assist` & `POST /api/scope-drift-assist` — Server-side Gemini proxy with verified Firebase ID token auth, optional App Check, per-user & global rate limits, bounded retries, and deterministic quote verification.
  - `GET /api/client-review/:token` & `POST /api/client-review/:token/respond` — Public token-gated client approval portal.
  - `POST /api/account/delete` — Authenticated, rate-limited recursive account deletion (projects, subcollections, review links, Storage avatars, profile doc, Firebase Auth user).
- **Cloud Persistence (Optional, Sign-In Required):** Firebase Authentication, Cloud Firestore (named database `ai-studio-cfaf5dda-93b2-4677-91e7-962888b43b30`), and Firebase Storage (`storage.rules`).

---

## 5. Tech Stack

| Layer | Technology |
| --- | --- |
| UI Framework | React 19, TypeScript, Tailwind CSS v4, Motion, Lucide React |
| Build Tool | Vite 8 |
| Backend | Node.js, Express 4, Zod 4 |
| AI Integration | `@google/genai` (server-side only, default model `gemini-4-hydrogen`) |
| Cloud Data & Auth | Firebase Auth, Cloud Firestore, Firebase Storage |
| Export | Markdown, JSON (portable), PDF (`jspdf`) |
| Testing & Linting | Vitest 5, TypeScript (`tsc --noEmit`), ESLint + `@firebase/eslint-plugin-security-rules` |

---

## 6. Local Setup & Running Instructions

```bash
# 1. Install dependencies
npm install

# 2. Copy environment template (never commit real secrets)
cp .env.example .env

# 3. Start full-stack dev server (Express + Vite middleware on port 3000)
npm run dev

# 4. Build for production
npm run build
```

---

## 7. Environment Variables

See `.env.example` for safe placeholder templates:

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | For optional AI | — | Server-side Gemini API key (never exposed to browser) |
| `GEMINI_MODEL` | No | `gemini-4-hydrogen` | Server-side Gemini model override |
| `AI_REQUIRE_SIGN_IN` | No | `true` | Require verified Firebase ID token on AI endpoints |
| `APP_URL` | Optional | — | Public deployment URL |
| `PORT` | No | `3000` | Express listening port |
| `RATE_LIMIT_REDIS_REST_URL` | Optional | — | Upstash-compatible Redis REST HTTPS URL for distributed rate limiting |
| `RATE_LIMIT_REDIS_REST_TOKEN` | Optional | — | Redis REST bearer token (server-side only) |
| `APP_CHECK_ENFORCED` | No | `false` | Enforce Firebase App Check RS256 verification on AI/self-test endpoints |
| `FIREBASE_PROJECT_NUMBER` | When App Check enforced | — | Numeric Firebase project number for issuer/audience verification |
| `VITE_FIREBASE_APP_CHECK_SITE_KEY` | When App Check enabled | — | Public reCAPTCHA v3 site key used by the browser SDK |

---

## 8. Firebase Setup (Firestore & Authentication)

- **Firebase Project:** `core-audio-hlxdt`
- **Firestore Database ID:** `ai-studio-cfaf5dda-93b2-4677-91e7-962888b43b30`
- **Firestore Rules:** `firestore.rules` (linted with `npm run lint:rules`). Enforces strict owner-only access (`request.auth.uid == resource.data.ownerUid`), verified-email guards on cloud writes, and default deny.
- **Authentication Providers (Firebase Console):**
  - Google Sign-In (`google.com`)
  - Email/Password Sign-In with email verification (`password`) — enable in Firebase Console → Authentication → Sign-in method if not yet toggled.
- **Firestore TTL Policy (Optional Console Setup):** Configure a TTL policy on `reviewLinks.expiresAt` in Firebase Console to auto-purge expired public review tokens (expired tokens are already rejected with HTTP `410` at runtime).

---

## 9. Firebase Storage Setup & Deployment

`firebase.json` and `storage.rules` are configured at the repository root:
- Owner-only reads on `/users/{userId}/{fileName}`.
- Uploads require verified email (`request.auth.token.email_verified == true`), filename matching `^profile_avatar\.(jpg|png|webp)$`, size `<= 2 MB`, and MIME type `image/(jpeg|png|webp)`.
- Owner deletions (`request.resource == null`) are allowed for authenticated owners so account deletion cleanly removes avatars.
- Default deny catch-all on `/{allPaths=**}`.

**External Firebase Console Steps Required (not provisioned automatically by local code):**
1. Enable **Firebase Storage** in Firebase Console for project `core-audio-hlxdt` (bucket `core-audio-hlxdt.firebasestorage.app`).
2. Deploy Storage rules via Firebase CLI:
   ```bash
   firebase deploy --only storage
   ```
3. Until Storage is enabled in Firebase Console, profile photo uploads fall back cleanly to local browser preview without breaking account features, and account deletion gracefully tolerates missing/unprovisioned buckets.

---

## 10. Optional Infrastructure Setup

### Distributed Rate Limiting (Upstash Redis REST)
- Configure `RATE_LIMIT_REDIS_REST_URL` (`https://...`) and `RATE_LIMIT_REDIS_REST_TOKEN`.
- Invalid URLs, placeholder tokens, or malformed non-integer `INCR` counters are rejected safely.
- If Redis becomes unreachable at runtime, `TransactionalRateLimiter` falls back to single-instance in-memory rate limiting, logs a sanitized non-credential warning, and reports `distributedRateLimiter: false` with `rateLimiterMode: "redis_degraded_fallback"` on `/api/health` and `/api/verification/privacy-status`.

### Firebase App Check
1. Enable App Check with **reCAPTCHA v3** in Firebase Console for the web app.
2. Set `VITE_FIREBASE_APP_CHECK_SITE_KEY`, `FIREBASE_PROJECT_NUMBER`, and `APP_CHECK_ENFORCED=true`.
3. Server verification (`src/server/appCheck.ts`) validates RS256 signatures against Firebase App Check JWKS, fails closed when project ID/number is missing, and automatically performs a single forced JWKS refresh on signing key rotation (`kid` miss).

---

## 11. Gemini AI Reliability & Configuration

- **Default Model:** `gemini-4-hydrogen` (configurable server-side via `GEMINI_MODEL`).
- **Retry & Timeout Resilience (`src/server/aiRetry.ts`):** Controlled bounded retries (max 2) with exponential backoff + equal jitter for retryable `429`, `500`, `502`, `503`, transient network errors, and malformed JSON/schema responses, constrained by per-attempt (`12s`) and overall (`28s`) timeout budgets.
- **Cancellation:** Client-side `AbortController` cancels in-flight requests immediately when switching views, resetting, or unmounting; server listens to `res.on('close')` to abort upstream retries.
- **Deterministic Fallback:** If Gemini is unavailable, timed out, or unconfigured, deterministic browser results remain completely intact and clearly labeled (`Deterministic Analysis (Local Rules)` vs `AI-Enhanced Analysis`).

---

## 12. Multilingual & Evidence Verification Guarantees

- Verbatim quotes are verified deterministically via `verifyQuote()` (`src/engine/verify.ts`) using Unicode NFC/NFD normalization and `Intl.Segmenter` grapheme boundaries so Devanagari and Arabic combining marks are never split.
- Approximate commercial and timeline phrases across English (`approximately`, `around`, `may be`, `or thereabouts`), Hindi (`लगभग`, `करीब`, `के आसपास`, `शायद`), and Hinglish (`lagbhag`, `ke aas-paas`, `ke kareeb`, `shayad`) are explicitly classified as `unclear`—never `confirmed`—while preserving exact verbatim client quotes.

---

## 13. Security & Privacy Architecture

- **Local-First Default:** Client text stays in browser memory unless the user explicitly signs in to save projects or consents to optional AI assist.
- **Strict Isolation:** Firestore and Storage rules enforce owner-only reads/writes; API routes verify Firebase ID tokens cryptographically (never trusting spoofable client UID headers).
- **Public Review Privacy:** Raw review tokens are SHA-256 hashed; public snapshots strip all owner UIDs, internal notes, and private workspace data; duplicate submissions are rejected safely.
- **Recursive Account Deletion:** `POST /api/account/delete` is authenticated, rate-limited, and cascades deletion across projects, subcollections (`history`, `conversations`, `scopeVersions`, `changeRequests`), `reviewLinks`, Storage avatars, `/users/{uid}`, and the Firebase Auth user.
- **HTTP Hardening:** Disables `X-Powered-By`, sets `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin-allow-popups`, enforces 160 KB JSON payload cap, returns clean JSON errors on `/api/*` without stack traces, and never logs client text or API keys.

---

## 14. Automated Testing & Verification

```bash
npm test              # Vitest automated suite
npm run lint          # TypeScript type-check (tsc --noEmit)
npm run lint:rules    # Firebase security rules ESLint check
npm run build         # Vite production bundle
```

### Verified Test Suite Breakdown (11 files, 202 tests passing)

| Test File | Tests | Scope |
| --- | ---: | --- |
| `tests/briefready.test.ts` | 76 | Core engine, verification, scoring, exports, multilingual, sentence negation, PDF, security invariants |
| `tests/reliabilityUpgrade.test.ts` | 35 | Gemini retry/timeout/cancellation, EN/HI/Hinglish approximate values, gibberish/random input guards |
| `tests/productionReadiness.test.ts` | 27 | `firebase.json`, `storage.rules`, Storage account cleanup, Redis hardening/health, App Check rotation, `GEMINI_MODEL`, 13 multilingual approximate expressions, HTTP security headers & account delete rate limit |
| `tests/round3.test.ts` | 15 | Scope drift, versioned baselines, change requests, conversation threads |
| `tests/round3Reliability.test.ts` | 13 | End-to-end server endpoints, UTF-8 payload limits, Redis fallback, client review concurrency |
| `tests/securityAndPortability.test.ts` | 9 | Review link expiry, server account deletion cascade, portable export/import, App Check RS256 |
| `tests/navigation.test.ts` | 8 | Sidebar navigation, URL routing, keyboard shortcuts |
| `tests/overview.test.ts` | 7 | Home dashboard metrics, self-test runner, backend verification endpoints |
| `tests/engineFixes.test.ts` | 7 | Performance caps, polite requests, anaphora, non-null guards |
| `tests/robustness.test.ts` | 4 | Built-in self-test suite determinism and robustness |
| `tests/heldout.test.ts` | 1 | Held-out generalization check |
| **Total** | **202** | **11/11 test files passing** |

---

## 15. Deployment Status & Submission Transparency

### (A) Working & Verified in Codebase + Automated Tests
- Local deterministic analysis engine, evidence verifier, clarity scoring, gap radar, scope drift detector, versioned baselines, change requests, client communication drafts, Markdown/PDF/JSON exports, and 202/202 automated tests.
- Express backend routes (`/api/health`, `/api/verification/*`, `/api/ai-assist`, `/api/scope-drift-assist`, `/api/client-review/*`, `/api/account/delete`), HTTP security headers, rate limiting, and error boundaries.
- Firestore security rules (`firestore.rules`) passing ESLint security rules validation.

### (B) Implemented in Code — Requires External Console / Environment Configuration
- **Firebase Storage:** `firebase.json` and `storage.rules` are ready; Storage bucket must be enabled in Firebase Console and rules deployed via `firebase deploy --only storage`.
- **Distributed Rate Limiting (Redis):** Fully implemented with validation and honest degradation reporting; runs in single-instance in-memory mode until `RATE_LIMIT_REDIS_REST_URL` and `RATE_LIMIT_REDIS_REST_TOKEN` are set.
- **Firebase App Check:** Client & server RS256 verification with key-rotation refresh implemented; inactive (`APP_CHECK_ENFORCED=false`) until reCAPTCHA v3 is configured in Firebase Console and env vars are set.
- **Email/Password Auth & Firestore TTL:** Supported in code; confirm Email/Password provider is enabled and `reviewLinks.expiresAt` TTL policy is configured in Firebase Console.
- **Gemini AI Assist:** Requires `GEMINI_API_KEY` configured in deployment secrets.

### (C) Not Yet Verified Externally
- Live Firebase Storage bucket upload/deletion against an externally enabled Firebase Console bucket.
- Live multi-instance Redis load testing against an external Upstash Redis cluster.
- Live Firebase App Check enforcement with real production reCAPTCHA v3 tokens.

### (D) Future Roadmap
- Team/agency shared workspaces with role-based permissions.
- Direct email/Slack/WhatsApp webhook ingestion for automated scope-drift alerts.
- Automated Playwright visual regression pipeline in CI.

---

## 16. Project Structure

```text
├── firebase.json                 # Firebase CLI config (Firestore named DB + Storage rules)
├── firestore.rules               # Cloud Firestore security rules
├── storage.rules                 # Firebase Storage owner-only avatar rules
├── server.ts                     # Express full-stack server & API routes
├── .env.example                  # Safe environment variable template
├── src/
│   ├── App.tsx                   # Main workspace state & route orchestration
│   ├── config/                   # AI config & navigation config
│   ├── engine/                   # Deterministic analysis, verification, scoring, drift, exports
│   ├── firebase/                 # Firebase SDK initialization & Firestore/Storage operations
│   ├── server/                   # API handlers (AI, Scope Drift, Review, Account Delete, Rate Limit, App Check)
│   └── components/               # Enterprise SaaS UI components (AppShell, OverviewView, Workspace views)
└── tests/                        # 11 Vitest suites (202 automated tests)
```

---

## 17. License

Private project — BriefReady.
