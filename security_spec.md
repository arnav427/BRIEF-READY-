# BriefReady Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Account Isolation**: Every document in `/users/{userId}`, `/projects/{projectId}`, and `/projects/{projectId}/history/{eventId}` is accessible strictly to its authenticated owner (`ownerUid == request.auth.uid` or `userId == request.auth.uid`). No user can read, list, update, or delete another user's private workspace data.
2. **Verified Email Writes**: Standard authenticated write operations require `request.auth != null && request.auth.token.email_verified == true`.
3. **Immutable Ownership & Timestamps**: `ownerUid` and `createdAt` can never be mutated after creation; `createdAt` and `updatedAt` (and `respondedAt`/`revokedAt`) must equal `request.time`.
4. **Master Gate Subcollection Integrity**: Every `/projects/{projectId}/history/{eventId}` operation verifies the parent `/projects/{projectId}` exists and belongs to `request.auth.uid`.
5. **Bounded Payload & Path ID Hardening**: Document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), `originalText <= 8000` chars, arrays strictly bounded (`<= 120` items), and unknown shadow fields are rejected via `hasOnly()`.
6. **Public Review Link Isolation (`/reviewLinks/{tokenHash}`)**:
   - Token hashes MUST be 64-character lowercase SHA-256 hex strings (`^[a-f0-9]{64}$`); raw tokens are NEVER stored in Firestore.
   - `allow list: if false;` prevents token enumeration.
   - Public `get` only succeeds for non-revoked, unexpired (`expiresAt > request.time`) links and returns strictly sanitized scope snapshots (zero owner email, zero internal workspace notes, zero `/projects/{projectId}` exposure).
   - Public `update` only transitions `status` once from `'awaiting_client_review'` to `'approved'` or `'changes_requested'`, locking immutable snapshot fields and setting `respondedAt == request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Project Read**: `get /projects/proj_1` with `auth = null`.
2. **Cross-User Project Read**: User B (`uid_b`) attempting `get /projects/proj_a` owned by User A (`uid_a`).
3. **Cross-User Project List Scraping**: User B querying `/projects` without `where('ownerUid', '==', 'uid_b')` or attempting to list User A's projects.
4. **Identity Spoofing on Create**: User A creating `/projects/proj_spoof` with `ownerUid: "uid_b"`.
5. **Shadow / Ghost Field Injection**: User A creating or updating `/projects/proj_a` with an extra field `{ isAdmin: true }`.
6. **Unverified Email Write**: User with `email_verified: false` attempting `create /projects/proj_unverified`.
7. **Ownership Hijack on Update**: User A updating `ownerUid` from `"uid_a"` to `"uid_b"`.
8. **Timestamp Forgery**: User A creating a project with client-forged `createdAt` not equal to `request.time`.
9. **Resource Exhaustion / Oversized Input**: User A writing `originalText` of length 15,000 (> 8,000 max).
10. **ID Poisoning**: User A creating `/projects/bad$id/../../../etc` or a 200-char document ID.
11. **PII Leak on Users Collection**: User B attempting `get /users/uid_a` or `list /users`.
12. **Orphaned / Mutated Audit Event**: User A creating `/projects/nonexistent/history/ev1` or attempting `update` on an immutable `/projects/proj_a/history/ev1`.
13. **Review Link Enumeration / Replay / Snapshot Tampering**: Anonymous client attempting `list /reviewLinks`, updating a revoked/expired `/reviewLinks/{tokenHash}`, responding twice after `status != 'awaiting_client_review'`, or altering `snapshot` / `ownerUid` during response.
14. **Immutable Scope Version Mutation / Decided Change Request Replay**: Any user attempting `update` on `/projects/{projectId}/scopeVersions/{versionId}` (`allow update: if false;`), creating a ScopeVersion with `immutable: false`, or mutating `/projects/{projectId}/changeRequests/{crId}` after `status` becomes `'approved'` or `'rejected'`.
15. **Cross-Tenant Conversation Thread Access**: User B attempting to read/write `/projects/proj_a/conversations/{threadId}` without matching parent `ownerUid`.

