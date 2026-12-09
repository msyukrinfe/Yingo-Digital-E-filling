# Security Specification & Threat Model — YINGO E-SARABAN DIGITAL V2.0

## 1. Data Invariants

1. **Zero Unverified / Inactive Access**: No user with `accountStatus != 'ACTIVE'` or `email_verified != true` can read or write any Saraban register, attachment, task, or directory data.
2. **No Self-Privilege Escalation**: Users cannot assign or modify their own `roles` or `accountStatus` (only `SYSTEM_ADMIN` can approve accounts and set roles; new registrations are locked to `accountStatus: 'PENDING_APPROVAL'` and `roles: ['STAFF']`).
3. **Immutable Official Numbers**: Every allocated number creates an immutable `number_registry` document (`allow delete: if false`), and `number_counters.currentValue` must advance monotonically (never regress or reset).
4. **Strict Ownership & Assignment Scoping**: `list` and `get` queries on `inbound_documents`, `outbound_documents`, `orders`, `certificates`, `tasks`, `attachments`, and `notifications` enforce `ownerUid`, `assignedToUids`, `authorizedUids`, or explicit `DIRECTOR`/`SARABAN_OFFICER` role checks directly in Firestore rules.
5. **PII Isolation**: Private user records (`users/{uid}`) can only be read by the account owner, `SYSTEM_ADMIN`, or `DIRECTOR`. Certificate recipient PII is restricted to owner, `SARABAN_OFFICER`, and `DIRECTOR`.
6. **Append-Only Audit Trail**: `audit_logs` permits `create` only for the authenticated `actorUid == request.auth.uid` with server timestamp `request.time`; `update` and `delete` are unconditionally denied (`if false`).
7. **Temporal Integrity**: `createdAt`, `updatedAt`, and `timestamp` fields on all server-controlled mutations must equal `request.time`.

## 2. "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)

1. Unauthenticated read of `inbound_documents` or `users`.
2. Pending-approval user (`accountStatus: 'PENDING_APPROVAL'`) listing `outbound_documents`.
3. Staff user registering with self-assigned `roles: ['SYSTEM_ADMIN']` or `accountStatus: 'ACTIVE'`.
4. Active `STAFF` user updating their own `users/{uid}` document to add `'DIRECTOR'` to `roles`.
5. Active `STAFF` user injecting a shadow field (`isApproved: true`) during `outbound_documents` creation.
6. Spoofed `ownerUid` (`ownerUid: 'other-uid'`) when creating an `outbound_documents` record.
7. Oversized `subject` string (> 500 chars) or oversized document ID (> 128 chars) on document creation (Resource Poisoning).
8. `STAFF` user attempting to approve (`taskStatus: 'APPROVED'`) a `tasks` record assigned to them.
9. Any user attempting to `delete` a record from `inbound_documents`, `outbound_documents`, `orders`, `number_registry`, or `audit_logs`.
10. Any user attempting to decrement `number_counters.currentValue` below `existing().currentValue`.
11. `STAFF` user reading another user's `certificates` document (PII leak attempt).
12. Email spoofing with `email: 'M.syukrinfe@gmail.com'` when `email_verified: false`.
13. `STAFF` or `SARABAN_OFFICER` user attempting to create or finalize a `document_endorsements` record or upload to `endorsement-drafts` / `endorsement-annotated` in Storage (only `DIRECTOR` is allowed).
14. Any user attempting to overwrite or delete an original PDF or finalized `document_endorsements` record (immutable Storage `update, delete: if false`; finalized endorsement can only transition `FINALIZED -> SUPERSEDED` by `DIRECTOR`).

