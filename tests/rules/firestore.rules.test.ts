/**
 * Firestore Security Rules Emulator Test Specification (Dirty Dozen Adversarial Matrix)
 *
 * Requires Firebase Emulator Suite + `@firebase/rules-unit-testing`:
 *   npm i -D @firebase/rules-unit-testing
 *   firebase emulators:exec --only firestore "vitest run tests/rules/firestore.rules.test.ts"
 */

export interface RulesTestCaseSpec {
  id: string;
  pillar: string;
  description: string;
  expected: 'DENY' | 'ALLOW';
}

export const DIRTY_DOZEN_RULES_MATRIX: RulesTestCaseSpec[] = [
  {
    id: 'SEC-01',
    pillar: 'Unauthenticated & Unverified Gate',
    description: 'Anonymous or unverified email user attempts to read/write any Saraban collection',
    expected: 'DENY',
  },
  {
    id: 'SEC-02',
    pillar: 'Pending Account Gate',
    description: 'User with accountStatus == PENDING_APPROVAL attempts to create outbound doc or read inbound register',
    expected: 'DENY',
  },
  {
    id: 'SEC-03',
    pillar: 'Role Escalation Prevention',
    description: 'STAFF user updates own /users/{uid} document attempting to add SYSTEM_ADMIN or DIRECTOR to roles',
    expected: 'DENY',
  },
  {
    id: 'SEC-04',
    pillar: 'Account Status Self-Approval Prevention',
    description: 'User creates /users/{uid} with accountStatus == ACTIVE directly on self-registration',
    expected: 'DENY',
  },
  {
    id: 'SEC-05',
    pillar: 'Ownership Hijacking Prevention',
    description: 'User B attempts to update document created by User A without SARABAN_OFFICER or assigned role',
    expected: 'DENY',
  },
  {
    id: 'SEC-06',
    pillar: 'Non-Decrementable Number Counter',
    description: 'Authenticated user attempts to decrement number_counters.currentValue or jump >500 on creation',
    expected: 'DENY',
  },
  {
    id: 'SEC-07',
    pillar: 'Immutable Number Registry',
    description: 'User attempts to delete a number_registry record or reuse a CANCELLED slot',
    expected: 'DENY',
  },
  {
    id: 'SEC-08',
    pillar: 'Append-Only Audit Logs',
    description: 'Any user (including SYSTEM_ADMIN) attempts to update or delete /audit_logs/{logId}',
    expected: 'DENY',
  },
  {
    id: 'SEC-09',
    pillar: 'No Hard Delete Policy',
    description: 'Any user attempts delete on inbound_documents, outbound_documents, orders, certificates, tasks, or users',
    expected: 'DENY',
  },
  {
    id: 'SEC-10',
    pillar: 'Task Status Bypass Prevention',
    description: 'Assignee attempts to update taskStatus directly to APPROVED without DIRECTOR role',
    expected: 'DENY',
  },
  {
    id: 'SEC-11',
    pillar: 'Authorized Legitimate Workflow',
    description: 'ACTIVE SARABAN_OFFICER creates inbound_documents with valid schema and serverTimestamp',
    expected: 'ALLOW',
  },
  {
    id: 'SEC-12',
    pillar: 'Cross-Tenant Attachment Isolation',
    description: 'User not in attachment.authorizedUids and without DIRECTOR/SARABAN attempts to read attachment metadata',
    expected: 'DENY',
  },
  {
    id: 'SEC-13',
    pillar: 'Director-Only Endorsement Creation',
    description: 'SARABAN_OFFICER or STAFF attempts to create or update /document_endorsements/{id}',
    expected: 'DENY',
  },
  {
    id: 'SEC-14',
    pillar: 'Immutable Finalized Endorsement',
    description: 'Any user attempts to delete /document_endorsements/{id} or mutate finalized annotation payload fields',
    expected: 'DENY',
  },
];
