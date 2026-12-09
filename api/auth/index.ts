import { FieldValue } from 'firebase-admin/firestore';
import {
  assertHasAnyRole,
  recordServerUsageMetric,
  requireAuthenticatedUser,
  serverId,
} from '../../server/authorization';
import { getAdminDb } from '../../server/firebase-admin';
import { HttpApiError } from '../../server/config';
import {
  handleApiError,
  handlePreflight,
  parseJsonBody,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/http';
import { dispatchPendingPushOutbox } from '../../server/push';
import { AdminAuthActionSchema, validateParsed } from '../../server/validation';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
    return;
  }

  try {
    const caller = await requireAuthenticatedUser(req);
    assertHasAnyRole(caller, ['SYSTEM_ADMIN']);

    const rawBody = await parseJsonBody(req);
    const input = validateParsed(AdminAuthActionSchema, rawBody);

    if (input.action === 'update_user_status_roles') {
      const db = getAdminDb();
      const userRef = db.collection('users').doc(input.targetUid);
      const staffRef = db.collection('staff_profiles').doc(input.targetUid);
      const targetSnap = await userRef.get();
      if (!targetSnap.exists) {
        throw new HttpApiError(404, 'USER_NOT_FOUND', 'ไม่พบข้อมูลผู้ใช้งานที่ต้องการแก้ไข');
      }

      const batch = db.batch();
      const userUpdates: Record<string, unknown> = {
        accountStatus: input.accountStatus,
        roles: input.roles,
        departmentId: input.departmentId,
        departmentName: input.departmentName.trim(),
        position: input.position.trim(),
        approvedBy: caller.uid,
        approvedAt: new Date().toISOString(),
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (input.rejectionReason !== undefined) {
        userUpdates.rejectionReason = input.rejectionReason.trim().slice(0, 500);
      }

      batch.update(userRef, userUpdates);
      batch.update(staffRef, {
        accountStatus: input.accountStatus,
        roles: input.roles,
        departmentId: input.departmentId,
        departmentName: input.departmentName.trim(),
        position: input.position.trim(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      const statusLabel =
        input.accountStatus === 'ACTIVE'
          ? 'ได้รับการอนุมัติใช้งานแล้ว'
          : input.accountStatus === 'REJECTED'
          ? 'ไม่ได้รับการอนุมัติ'
          : input.accountStatus === 'SUSPENDED'
          ? 'ถูกระงับการใช้งานชั่วคราว'
          : 'อยู่ระหว่างรอการอนุมัติ';

      const notiId = serverId('noti');
      batch.set(db.collection('notifications').doc(notiId), {
        id: notiId,
        recipientUid: input.targetUid,
        eventType: 'ACCOUNT_STATUS_CHANGED',
        title: 'อัปเดตสถานะบัญชีผู้ใช้งาน',
        message: `บัญชีของคุณ${statusLabel}`,
        targetRoute: '/dashboard',
        isRead: false,
        createdAt: FieldValue.serverTimestamp(),
      });

      const outboxId = serverId('outbox');
      batch.set(db.collection('notification_outbox').doc(outboxId), {
        id: outboxId,
        recipientUid: input.targetUid,
        eventType: 'ACCOUNT_STATUS_CHANGED',
        genericTitle: 'อัปเดตสถานะบัญชีผู้ใช้งาน',
        genericBody: `บัญชีของคุณ${statusLabel}`,
        targetRoute: '/dashboard',
        status: 'PENDING',
        createdBy: caller.uid,
        createdAt: FieldValue.serverTimestamp(),
      });

      const auditId = serverId('evt');
      batch.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: 'UPDATE_USER_STATUS_ROLES',
        resourceType: 'users',
        resourceId: input.targetUid,
        changeSummary: `กำหนดสถานะ ${input.accountStatus} และบทบาท [${input.roles.join(', ')}] ให้ ${input.targetName}`,
        ...(input.rejectionReason ? { reason: input.rejectionReason.slice(0, 500) } : {}),
        timestamp: FieldValue.serverTimestamp(),
      });

      await batch.commit();
      await recordServerUsageMetric('transactions');
      dispatchPendingPushOutbox(10).catch(() => undefined);

      sendJson(res, 200, { ok: true, data: { targetUid: input.targetUid, accountStatus: input.accountStatus } });
    }
  } catch (err) {
    handleApiError(res, err);
  }
}
