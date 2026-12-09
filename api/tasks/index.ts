import { FieldValue } from 'firebase-admin/firestore';
import {
  assertHasAnyRole,
  recordServerUsageMetric,
  requireAuthenticatedUser,
  serverId,
} from '../../server/authorization';
import { HttpApiError } from '../../server/config';
import { getAdminDb } from '../../server/firebase-admin';
import {
  handleApiError,
  handlePreflight,
  parseJsonBody,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/http';
import { dispatchPendingPushOutbox } from '../../server/push';
import {
  enforceServerQuotaBeforeWrite,
  TaskActionSchema,
  validateParsed,
} from '../../server/validation';
import type { TaskStatus } from '../../src/types/saraban';

const ALLOWED_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  ASSIGNED: ['ACKNOWLEDGED', 'IN_PROGRESS', 'CANCELLED'],
  ACKNOWLEDGED: ['IN_PROGRESS', 'SUBMITTED', 'CANCELLED'],
  IN_PROGRESS: ['IN_PROGRESS', 'SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['APPROVED', 'REVISION_REQUIRED'],
  REVISION_REQUIRED: ['IN_PROGRESS', 'SUBMITTED', 'CANCELLED'],
  APPROVED: [],
  CANCELLED: [],
};

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
    return;
  }

  try {
    const caller = await requireAuthenticatedUser(req);
    await enforceServerQuotaBeforeWrite(false);

    const rawBody = await parseJsonBody(req);
    const input = validateParsed(TaskActionSchema, rawBody);
    const db = getAdminDb();

    if (input.action === 'create_task') {
      assertHasAnyRole(caller, ['DIRECTOR', 'SARABAN_OFFICER']);
      const taskId = serverId('task');
      const updateId = serverId('tupd');
      const allAssignees = Array.from(
        new Set([input.primaryAssigneeUid, ...input.assignedToUids])
      ).slice(0, 20);
      const participants = Array.from(new Set([caller.uid, ...allAssignees])).slice(0, 25);

      const wb = db.batch();
      let relatedInboundNumber: string | undefined;

      if (input.inboundDocId) {
        const inboundRef = db.collection('inbound_documents').doc(input.inboundDocId);
        const inboundSnap = await inboundRef.get();
        if (!inboundSnap.exists) {
          throw new HttpApiError(404, 'INBOUND_NOT_FOUND', 'ไม่พบหนังสือรับต้นทาง');
        }
        const inboundData = inboundSnap.data() as { registerNumber: string; version?: number };
        relatedInboundNumber = inboundData.registerNumber;

        wb.update(inboundRef, {
          status: 'DIRECTED',
          actionType: 'ACTION_REQUIRED',
          directorInstruction: input.directorInstruction.trim(),
          directedByUid: caller.uid,
          directedAt: FieldValue.serverTimestamp(),
          assignedUids: allAssignees,
          authorizedUids: allAssignees,
          dueDate: input.dueDate,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
          version: Number(inboundData.version || 1) + 1,
        });
      }

      wb.set(db.collection('tasks').doc(taskId), {
        id: taskId,
        ...(input.inboundDocId
          ? { relatedInboundId: input.inboundDocId, relatedInboundNumber }
          : {}),
        taskTitle: input.taskTitle.trim(),
        directorInstruction: input.directorInstruction.trim(),
        assignedByUid: caller.uid,
        assignedByName: caller.displayName,
        ownerUid: caller.uid,
        primaryAssigneeUid: input.primaryAssigneeUid,
        primaryAssigneeName: input.primaryAssigneeName.trim(),
        assignedToUids: allAssignees,
        departmentId: input.departmentId,
        departmentName: input.departmentName.trim(),
        fiscalYear: input.fiscalYear,
        priority: input.priority,
        assignedAt: FieldValue.serverTimestamp(),
        dueDate: input.dueDate,
        progressPercentage: 0,
        taskStatus: 'ASSIGNED',
        attachmentIds: [],
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        version: 1,
      });

      wb.set(db.collection('task_updates').doc(updateId), {
        id: updateId,
        taskId,
        actorUid: caller.uid,
        actorName: caller.displayName,
        taskParticipantUids: participants,
        action: 'ASSIGN_TASK',
        fromStatus: 'NONE',
        toStatus: 'ASSIGNED',
        progressPercentage: 0,
        note: input.directorInstruction.trim(),
        createdAt: FieldValue.serverTimestamp(),
      });

      for (const uid of allAssignees) {
        const notiId = serverId('noti');
        wb.set(db.collection('notifications').doc(notiId), {
          id: notiId,
          recipientUid: uid,
          eventType: 'TASK_ASSIGNED',
          title: 'มีข้อสั่งการและงานที่ได้รับมอบหมายใหม่',
          message: 'กรุณาเข้าสู่ระบบเพื่อตรวจสอบข้อสั่งการและรับทราบงาน',
          targetRoute: '/tasks',
          isRead: false,
          createdAt: FieldValue.serverTimestamp(),
        });
        const outboxId = serverId('outbox');
        wb.set(db.collection('notification_outbox').doc(outboxId), {
          id: outboxId,
          recipientUid: uid,
          eventType: 'TASK_ASSIGNED',
          genericTitle: 'มีข้อสั่งการและงานที่ได้รับมอบหมายใหม่',
          genericBody: 'กรุณาเข้าสู่ระบบเพื่อตรวจสอบข้อสั่งการและรับทราบงาน',
          targetRoute: '/tasks',
          status: 'PENDING',
          createdBy: caller.uid,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      const auditId = serverId('evt');
      wb.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: 'CREATE_DIRECTOR_TASK',
        resourceType: 'tasks',
        resourceId: taskId,
        changeSummary: `สั่งการและมอบหมายงาน "${input.taskTitle.trim()}" ให้ ${input.primaryAssigneeName}`,
        timestamp: FieldValue.serverTimestamp(),
      });

      await wb.commit();
      await recordServerUsageMetric('transactions');
      dispatchPendingPushOutbox(20).catch(() => undefined);
      sendJson(res, 200, { ok: true, data: { taskId } });
      return;
    }

    if (input.action === 'transition_task') {
      const taskRef = db.collection('tasks').doc(input.taskId);
      const snap = await taskRef.get();
      if (!snap.exists) throw new HttpApiError(404, 'TASK_NOT_FOUND', 'ไม่พบข้อมูลงาน');

      const task = snap.data() as {
        id: string;
        taskTitle: string;
        taskStatus: TaskStatus;
        assignedByUid: string;
        primaryAssigneeUid: string;
        assignedToUids: string[];
        relatedInboundId?: string;
        acknowledgedAt?: unknown;
        progressPercentage: number;
        version?: number;
      };

      const allowed = ALLOWED_TRANSITIONS[task.taskStatus] || [];
      if (!allowed.includes(input.nextStatus)) {
        throw new HttpApiError(
          400,
          'INVALID_TRANSITION',
          `ไม่สามารถเปลี่ยนสถานะจาก ${task.taskStatus} เป็น ${input.nextStatus} ได้`
        );
      }

      if (
        (input.nextStatus === 'APPROVED' ||
          input.nextStatus === 'REVISION_REQUIRED' ||
          input.nextStatus === 'CANCELLED') &&
        !caller.isDirector &&
        !caller.isAdmin
      ) {
        throw new HttpApiError(
          403,
          'DIRECTOR_ONLY',
          'เฉพาะผู้อำนวยการเท่านั้นที่สามารถอนุมัติปิดงาน ส่งกลับแก้ไข หรือยกเลิกงานได้'
        );
      }

      if (
        !caller.isDirector &&
        !caller.isAdmin &&
        task.primaryAssigneeUid !== caller.uid &&
        !(task.assignedToUids || []).includes(caller.uid)
      ) {
        throw new HttpApiError(403, 'NOT_ASSIGNED', 'คุณไม่ได้รับมอบหมายในงานนี้');
      }

      const wb = db.batch();
      const updateId = serverId('tupd');
      const participants = Array.from(
        new Set([task.assignedByUid, ...(task.assignedToUids || [])])
      ).slice(0, 25);

      const taskUpdatePayload: Record<string, unknown> = {
        taskStatus: input.nextStatus,
        updatedAt: FieldValue.serverTimestamp(),
        version: Number(task.version || 1) + 1,
      };
      if (input.nextStatus === 'ACKNOWLEDGED' && !task.acknowledgedAt) {
        taskUpdatePayload.acknowledgedAt = FieldValue.serverTimestamp();
      }
      if (input.progressPercentage !== undefined) {
        taskUpdatePayload.progressPercentage = Math.max(0, Math.min(100, input.progressPercentage));
      }
      if (input.note && ['IN_PROGRESS', 'SUBMITTED'].includes(input.nextStatus)) {
        taskUpdatePayload.latestReport = input.note.trim();
      }
      if (input.attachmentIds) {
        taskUpdatePayload.attachmentIds = input.attachmentIds.slice(0, 30);
      }
      if (input.nextStatus === 'APPROVED') {
        taskUpdatePayload.approvedBy = caller.uid;
        taskUpdatePayload.approvedAt = FieldValue.serverTimestamp();
        taskUpdatePayload.progressPercentage = 100;
      }
      if (input.nextStatus === 'REVISION_REQUIRED' && input.revisionFeedback) {
        taskUpdatePayload.revisionFeedback = input.revisionFeedback.trim();
      }
      if (input.nextStatus === 'CANCELLED' && input.note) {
        taskUpdatePayload.cancelReason = input.note.trim();
      }
      if (input.newDueDate && (caller.isDirector || caller.isAdmin)) {
        taskUpdatePayload.dueDate = input.newDueDate;
      }

      wb.update(taskRef, taskUpdatePayload);
      wb.set(db.collection('task_updates').doc(updateId), {
        id: updateId,
        taskId: input.taskId,
        actorUid: caller.uid,
        actorName: caller.displayName,
        taskParticipantUids: participants,
        action: `STATE_${input.nextStatus}`,
        fromStatus: task.taskStatus,
        toStatus: input.nextStatus,
        progressPercentage:
          input.progressPercentage !== undefined ? input.progressPercentage : task.progressPercentage,
        note: (input.revisionFeedback || input.note || `เปลี่ยนสถานะเป็น ${input.nextStatus}`).slice(0, 1500),
        createdAt: FieldValue.serverTimestamp(),
      });

      if (task.relatedInboundId) {
        if (input.nextStatus === 'IN_PROGRESS' || input.nextStatus === 'ACKNOWLEDGED') {
          wb.update(db.collection('inbound_documents').doc(task.relatedInboundId), {
            status: 'IN_PROGRESS',
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: caller.uid,
          });
        } else if (input.nextStatus === 'APPROVED') {
          wb.update(db.collection('inbound_documents').doc(task.relatedInboundId), {
            status: 'COMPLETED',
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: caller.uid,
          });
        }
      }

      let shouldDispatchPush = false;
      if (input.nextStatus === 'SUBMITTED') {
        shouldDispatchPush = true;
        const notiId = serverId('noti');
        wb.set(db.collection('notifications').doc(notiId), {
          id: notiId,
          recipientUid: task.assignedByUid,
          eventType: 'TASK_SUBMITTED',
          title: 'มีรายงานผลการปฏิบัติงานรอตรวจสอบ',
          message: 'ผู้รับผิดชอบได้ส่งงานเพื่อขอรับการตรวจพิจารณาแล้ว',
          targetRoute: '/tasks',
          isRead: false,
          createdAt: FieldValue.serverTimestamp(),
        });
        const outboxId = serverId('outbox');
        wb.set(db.collection('notification_outbox').doc(outboxId), {
          id: outboxId,
          recipientUid: task.assignedByUid,
          eventType: 'TASK_SUBMITTED',
          genericTitle: 'มีรายงานผลการปฏิบัติงานรอตรวจสอบ',
          genericBody: 'ผู้รับผิดชอบได้ส่งงานเพื่อขอรับการตรวจพิจารณาแล้ว',
          targetRoute: '/tasks',
          status: 'PENDING',
          createdBy: caller.uid,
          createdAt: FieldValue.serverTimestamp(),
        });
      } else if (input.nextStatus === 'REVISION_REQUIRED' || input.nextStatus === 'APPROVED') {
        shouldDispatchPush = true;
        const notiId = serverId('noti');
        const title =
          input.nextStatus === 'APPROVED'
            ? 'งานได้รับอนุมัติปิดงานแล้ว'
            : 'งานถูกส่งกลับเพื่อแก้ไขเพิ่มเติม';
        wb.set(db.collection('notifications').doc(notiId), {
          id: notiId,
          recipientUid: task.primaryAssigneeUid,
          eventType: input.nextStatus === 'APPROVED' ? 'TASK_APPROVED' : 'TASK_REVISION_REQUIRED',
          title,
          message: 'กรุณาเข้าสู่ระบบเพื่อตรวจสอบรายละเอียดคำสั่งการ',
          targetRoute: '/tasks',
          isRead: false,
          createdAt: FieldValue.serverTimestamp(),
        });
        const outboxId = serverId('outbox');
        wb.set(db.collection('notification_outbox').doc(outboxId), {
          id: outboxId,
          recipientUid: task.primaryAssigneeUid,
          eventType: input.nextStatus === 'APPROVED' ? 'TASK_APPROVED' : 'TASK_REVISION_REQUIRED',
          genericTitle: title,
          genericBody: 'กรุณาเข้าสู่ระบบเพื่อตรวจสอบรายละเอียดคำสั่งการ',
          targetRoute: '/tasks',
          status: 'PENDING',
          createdBy: caller.uid,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      const auditId = serverId('evt');
      wb.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: `TASK_${input.nextStatus}`,
        resourceType: 'tasks',
        resourceId: input.taskId,
        changeSummary: `เปลี่ยนสถานะงาน "${task.taskTitle}" จาก ${task.taskStatus} เป็น ${input.nextStatus}`,
        ...(input.revisionFeedback || input.note
          ? { reason: (input.revisionFeedback || input.note || '').slice(0, 500) }
          : {}),
        timestamp: FieldValue.serverTimestamp(),
      });

      await wb.commit();
      await recordServerUsageMetric('transactions');
      if (shouldDispatchPush) {
        dispatchPendingPushOutbox(10).catch(() => undefined);
      }

      sendJson(res, 200, { ok: true, data: { taskId: input.taskId, taskStatus: input.nextStatus } });
    }
  } catch (err) {
    handleApiError(res, err);
  }
}
