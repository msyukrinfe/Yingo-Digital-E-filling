import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';

export interface CreateAuditInput {
  actorUid: string;
  actorNameSnapshot: string;
  action: string;
  resourceType: string;
  resourceId: string;
  requestId?: string;
  changeSummary: string;
  reason?: string;
}

export function generateId(prefix = 'id'): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function writeAuditLog(input: CreateAuditInput): Promise<void> {
  const eventId = generateId('evt');
  const payload: Record<string, unknown> = {
    eventId,
    actorUid: input.actorUid,
    actorNameSnapshot: input.actorNameSnapshot.slice(0, 200),
    action: input.action.slice(0, 100),
    resourceType: input.resourceType.slice(0, 80),
    resourceId: input.resourceId.slice(0, 128),
    changeSummary: input.changeSummary.slice(0, 600),
    timestamp: serverTimestamp(),
  };
  if (input.requestId) payload.requestId = input.requestId.slice(0, 128);
  if (input.reason) payload.reason = input.reason.slice(0, 500);

  try {
    await setDoc(doc(db, 'audit_logs', eventId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `audit_logs/${eventId}`);
  }
}
