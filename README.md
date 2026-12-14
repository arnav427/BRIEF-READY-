# BriefReady — Make the scope clear before the work begins.

**BriefReady** is an evidence-verified Project Clarity and Scope Management platform for freelancers, studios, and agencies. It separates what a client explicitly stated from vague wording and missing decisions so unconfirmed assumptions are never presented as agreed requirements.

---

## Core Capabilities

- **Browser-First Deterministic Engine (`src/engine/rules.ts`, `src/engine/verify.ts`)**: Analyses pasted client messages locally in the browser with zero network calls required. Every extracted item (confirmed or unclear) carries a verbatim character-for-character quote and exact UTF-16 character offsets verified by `verify.ts`. When uncertain, BriefReady classifies items as **Unclear** rather than **Confirmed**.
- **Scope Gap Radar & Contradiction Detection (`src/engine/radar.ts`)**: Evaluates 7 project packs (`website`, `mobile_app`, `software`, `design_branding`, `video_content`, `digital_marketing`, `general`) and scores each missing decision across four 0–2 dimensions (`scope + cost + delivery + technical`). Flags hedged amounts, relative/event-based deadlines, flexibility phrases, missing quantities, media/size omissions, and conflicting statements.
- **Transparent Clarity Score & Silent Assumptions Avoided (`src/engine/clarity.ts`)**: Computes Clarity Score strictly from settled core checklist decisions divided by applicable core decisions (excluding user-marked `Not Applicable` items), while surfacing `assumptionsAvoided` (`unclear + missing` count) before commitment.
- **Trust Self-Test Suite (`src/engine/selfTestCases.ts`, `src/components/TrustSelfTestPanel.tsx`)**: Ships 34 deterministic verification cases inside the UI and test suite to inspect quotation matching, NFC/NFD Indic grapheme equivalence, Indian numbering (`₹` / `Rs` / `lakh` / `crore`), quote boundary splitting, null-safety, and rule fidelity live.
- **Whole-Thread Conversation Intelligence (`src/engine/conversationAnalysis.ts`)**: Splits multi-turn email/chat threads (`T1`, `T2`, `T3`, ...), filters out the freelancer's/vendor's own outgoing messages from client obligations, detects client reversals and additions across turns, and produces a **True Final Scope** vs. superseded statements.
- **Multilingual Scope Intelligence (`src/engine/multilingual.ts`, `src/engine/rules.ts`)**: Supports English (full deterministic rule coverage), Hindi & Hinglish (dedicated currency/timeline/deliverable/vague/own-speaker rules plus Devanagari NFC/NFD grapheme verification), and Arabic UI/RTL (`dir="rtl"`), alongside verbatim quote verification for any Unicode script.
- **Versioned Scope Control, Scope Agreement & Change Estimator (`src/engine/scopeVersions.ts`, `src/components/ScopeVersionsView.tsx`)**: Locks immutable baseline snapshots (`v1.0`, `v1.1`, ...), compares incoming scope additions against the locked baseline across 7 impact dimensions, tracks approval workflows, renders a printable/exportable **Scope Agreement**, and provides an optional Change Request Estimator (all rate/hour inputs are user-supplied and always labeled *"This is not a binding quote."*).
- **Exports & Client Collaboration (`src/engine/brief.ts`, `src/engine/pdfExport.ts`, `src/engine/whatsappExport.ts`)**:
  - **Evidence Appendix** included in Markdown, plain text, and PDF exports (including original quote, UTF-16 offset span, and verification badge).
  - **WhatsApp-ready split copy** formatted strictly at `<= 3500` UTF-16 characters per message chunk (`Part X/Y` when split).
  - **Shareable Client Review Links (`/api/client-review/:token`)**: Token-gated snapshot view allowing clients to confirm open questions without exposing raw message history or account credentials.
- **Local Timing & Value Tracking (`src/engine/clarity.ts`)**: Measures actual local analysis latency via `performance.now()` (`Analysed in X.X seconds`) and allows optional user comparison against manual estimation time (`How long would this have taken you by hand?`).

---

## Architecture

```text
+-----------------------------------------------------------------------------+
|                        Browser SPA (React 19 + Vite)                        |
|                                                                             |
|  [ Create Project Brief ]   [ Whole-Thread ]   [ Scope Versions / Agree ]   |
|  [ Scope Gap Radar ]        [ Multilingual ]   [ Trust Self-Test (34) ]     |
|                                                                             |
|   Deterministic Engine (src/engine/core.ts -> rules, verify, radar,         |
|   clarity, conversationAnalysis, multilingual, scopeVersions, whatsapp)     |
|                                                                             |
|   Lazy Heavy Modules: pdfExport (jsPDF + html2canvas), secondary views,     |
|   Cinematic Intro, Help Docs, Readiness Report Modal                        |
+-------------------+-----------------------------------+---------------------+
                    |                                   |
      Signed-in Sync| (Owner UID + Rules)               | Optional AI / Review
                    v                                   v
+-----------------------------------+   +-------------------------------------+
|   Firebase Auth & Cloud Firestore |   |   Express Server (server.ts)        |
|                                   |   |                                     |
|  - Google Sign-In & Email/Pass    |   |  - POST /api/ai-assist              |
|  - /projects/{id} (ownerUid lock) |   |    (@google/genai + Zod + verify.ts)|
|  - /projects/{id}/history (gate)  |   |  - POST /api/scope-drift-assist     |
|  - /users/{uid} (strict owner)    |   |  - /api/client-review/:token        |
|  - firestore.rules validated      |   |  - Rate limiter (memory / Redis)    |
+-----------------------------------+   +-------------------------------------+
```

---

## What Is Stored and Who Can See It

| Data Surface | What Is Stored | Who Can See It | Retention / Control |
| --- | --- | --- | --- |
| **Temporary Analysis Mode** (signed out or unsaved) | Everything stays in React browser memory only | Only your current browser tab | Cleared when you reload or close the tab; **nothing is sent to servers** during deterministic analysis |
| **Saved Projects** (Cloud Firestore `/projects/{id}`) | Brief snapshot, verified items, scope versions, optional timing stats, and raw request text **only when you explicitly click Save** | **Only your authenticated account** (`ownerUid == request.auth.uid` enforced in `firestore.rules`) | `originalText` is immutable once saved; you can delete saved projects at any time |
| **Shareable Client Review Links** (`/api/client-review/:token`) | Redacted review snapshot: verified summary, deliverables, open questions, clarity score, client answers (**no email, no raw message, no `ownerUid`**) | Anyone holding the unique cryptographic link token | Expires automatically (default **14 days**) and can be revoked immediately by the project owner; configure Firestore TTL on `reviewLinks.expiresAt` (`gcloud firestore fields ttl update expiresAt --collection-group=reviewLinks --enable-ttl`) for automated storage cleanup |
| **Optional Gemini AI Assist** (`/api/ai-assist`, `/api/scope-drift-assist`) | Pasted request text sent **only** when signed in, AI enhancement is enabled, and you confirm the send dialog | Forwarded from Express to Google's Gemini API using a server-side API key (`AI_CONFIG.model`) | Server never logs request or AI response text. Optional Firebase App Check enforcement via `APP_CHECK_ENFORCED=true`. Depending on your Gemini API plan, Google may retain/review submitted text—do not send confidential client data unless covered by a zero-retention plan |
| **Account Deletion** (`POST /api/account/delete`) | Verified Firebase ID token triggers server-side cascade deletion across `/projects/{id}`, subcollections (`history`, `conversations`, `scopeVersions`, `changeRequests`), linked `/reviewLinks`, `/users/{uid}`, and Firebase Auth account | Authenticated account owner only | Enforces recent-login checks (`auth/requires-recent-login`) before deleting data |
| **Portable Project JSON** (`src/engine/projectPortability.ts`) | Single-project export/import (`briefready-project-v1`) | Local file download/upload controlled by the user | Strips `id`, `ownerUid`, `userId`, `reviewRequests`, `reviewTokenHash`, `shareUrl`, `recipientLabel`, `decidedBy`, and `approvalSnapshots`; preserves `scopeVersions`, `changeRequests`, `activeApprovedVersion`, `conversationThread`, and `changeLog`; blocks prototype-pollution keys and enforces a 2 MB pre-parse limit with Zod validation and preview before import |
| **Browser `localStorage`** (`src/utils/safeStorage.ts`) | Only UI preferences: `briefready_theme`, `briefready_sidebar_theme`, `briefready_lang`, `briefready_intro_skipped`, and optional local avatar image fallback | Your local browser origin only | Wrapped in `safeStorage` try/catch so blocked storage / private browsing never crashes; **never stores client messages** |
| **Analytics & Telemetry** | **None.** No third-party analytics SDKs, ad trackers, or background beacons | N/A | Analysis duration (`performance.now()`) and optional manual minute estimates stay local unless you save the project |

---

## Known Limitations

- **Deterministic Rule Coverage**: Out-of-the-box local rules have full coverage for English website/product/agency briefs and Hindi/Hinglish currency, timeline, undecided deadline, withdrawal, and scope patterns. Other languages (such as Arabic or Spanish) rely on optional AI assist for semantic extraction, though verbatim quoting, UTF-16 offset verification, and grapheme-safe highlighting always work offline.
- **No Automatic Outgoing Messaging**: BriefReady generates formatted client follow-ups, Scope Agreements, and chunked WhatsApp messages (`<= 3500` chars), but does **not** send emails or WhatsApp messages on your behalf—you copy or download and send them manually.
- **Non-Binding Change Estimates**: Rate, hour, and change-request estimates in the Scope Versions view are simple deterministic arithmetic from numbers you type (`hours × rate`) and carry an explicit *"This is not a binding quote."* notice.
- **Auth Providers**: Google Sign-In works immediately with provisioned Firebase config; Email/Password sign-up requires the Email/Password provider enabled under **Firebase Console → Authentication → Sign-in method**.
- **Multi-Instance Rate Limiting & App Check**: In single-instance deployments, AI rate limits (`10/min`, `120/day` per user, `400/day` global) run in memory. For multi-instance Cloud Run scaling, configure `RATE_LIMIT_REDIS_REST_URL` and `RATE_LIMIT_REDIS_REST_TOKEN`. To enforce Firebase App Check on AI routes, set `APP_CHECK_ENFORCED=true`, `FIREBASE_PROJECT_NUMBER`, and `VITE_FIREBASE_APP_CHECK_SITE_KEY`. Express enforces a `160kb` JSON body limit (`413 PAYLOAD_TOO_LARGE` when exceeded).
- **Firestore TTL Policy**: Both `firestore.rules` (`existing().expiresAt > request.time`), `/api/client-review/:token` (`410 REVIEW_LINK_EXPIRED`), and `fetchReviewLinkStatus` fail closed on missing, malformed, or past `expiresAt` values; enable Cloud Firestore TTL on `reviewLinks.expiresAt` so expired documents are purged from storage automatically.

---

## Setup & Running Locally

```bash
# 1. Install dependencies
npm install

# 2. Start Express + Vite dev server on port 3000
#    Optional locally: AI_REQUIRE_SIGN_IN=false npm run dev
npm run dev

# 3. Run the verification suites
npm test           # Full Vitest test run
npm run lint       # TypeScript type-check (tsc --noEmit)
npm run lint:rules # ESLint check on firestore.rules
npm run build      # Production Vite bundle
```

---

## Test Suite Coverage

| Test File | Status | Scope Verified |
| --- | --- | --- |
| `tests/round3Reliability.test.ts` | **11 / 11 passing** | All 12 Round 3 reliability scenarios: localized empty/long validation, Express `413` above `160kb`, unanalysable/gibberish quality gate (`score: null`), concurrent review/CR/version locking, `?project=` sync fingerprints, cross-account isolation, invalid/malformed/revoked/expired review links (`400`/`404`/`410`), Hindi/Hinglish WhatsApp conversation reversals/withdrawals/undecided deadlines, rejected CR baseline preservation, and prototype-safe Round 3 export/import |
| `tests/round3.test.ts` | **15 / 15 passing** | Whole-thread conversation splitting (`T1–T3`), own-speaker exclusion, reversal & final-scope detection, multilingual detection/normalization, locked `ScopeVersion` baseline isolation, 7-dimension change impact, Scope Agreement exports, and Change Estimator summary |
| `tests/robustness.test.ts` | **4 / 4 passing** | Null/malformed input crash guards (`safeStorage`, `analyzeClientRequest`, `verifyQuote`, `computeClarityScore`), plus the **34-case Trust Self-Test Suite** passing 100% deterministically |
| `tests/securityAndPortability.test.ts` | **9 / 9 passing** | Security headers, token verification/rate limits, and portable JSON sanitization |
| `tests/engineFixes.test.ts`, `tests/navigation.test.ts`, `tests/overview.test.ts`, `tests/heldout.test.ts` | **20 / 20 passing** | Engine rule regression fixes, 6-item navigation structure, Overview page, and heldout accuracy suite |
| `tests/briefready.test.ts` | **62 / 76 passing** | Verbatim `verify.ts` checks, rule extraction, Clarity Score, Scope Gap Radar, WhatsApp export, `firestore.rules` checks, plus 14 pre-existing legacy UI copy/SSR expectation mismatches left unmodified |

---

## Disclosure

Built using React 19, TypeScript, Vite, Tailwind CSS v4, Firebase Authentication, Cloud Firestore, `@google/genai`, Zod, jsPDF, Lucide React, Express, ESLint, and Vitest.

