import { FieldValue } from 'firebase-admin/firestore';
import {
  assertCanAccessDocument,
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
  DocumentActionSchema,
  enforceServerQuotaBeforeWrite,
  validateParsed,
} from '../../server/validation';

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
    const input = validateParsed(DocumentActionSchema, rawBody);
    const db = getAdminDb();

    if (input.action === 'propose_inbound') {
      assertHasAnyRole(caller, ['SARABAN_OFFICER']);
      const docRef = db.collection('inbound_documents').doc(input.documentId);
      const snap = await docRef.get();
      if (!snap.exists) throw new HttpApiError(404, 'DOC_NOT_FOUND', 'ไม่พบหนังสือรับ');
      const docData = snap.data() as { registerNumber: string; version?: number };

      const wb = db.batch();
      wb.update(docRef, {
        status: 'PROPOSED',
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
        version: Number(docData.version || 1) + 1,
      });
      const auditId = serverId('evt');
      wb.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: 'PROPOSE_INBOUND_TO_DIRECTOR',
        resourceType: 'inbound_documents',
        resourceId: input.documentId,
        changeSummary: `เสนอหนังสือรับเลขที่ ${docData.registerNumber} ให้ผู้อำนวยการพิจารณา`,
        timestamp: FieldValue.serverTimestamp(),
      });
      await wb.commit();
      await recordServerUsageMetric('transactions');
      sendJson(res, 200, { ok: true, data: { status: 'PROPOSED' } });
      return;
    }

    if (input.action === 'for_info_inbound') {
      assertHasAnyRole(caller, ['DIRECTOR']);
      const docRef = db.collection('inbound_documents').doc(input.documentId);
      const snap = await docRef.get();
      if (!snap.exists) throw new HttpApiError(404, 'DOC_NOT_FOUND', 'ไม่พบหนังสือรับ');
      const docData = snap.data() as { registerNumber: string; version?: number };

      const wb = db.batch();
      wb.update(docRef, {
        status: 'COMPLETED',
        actionType: 'FOR_INFORMATION',
        directorInstruction: (input.directorInstruction || 'ทราบ').trim(),
        directedByUid: caller.uid,
        directedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
        version: Number(docData.version || 1) + 1,
      });
      const auditId = serverId('evt');
      wb.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: 'DIRECTOR_FOR_INFORMATION',
        resourceType: 'inbound_documents',
        resourceId: input.documentId,
        changeSummary: `ผอ. เกษียนเพื่อทราบ: ${docData.registerNumber}`,
        timestamp: FieldValue.serverTimestamp(),
      });
      await wb.commit();
      await recordServerUsageMetric('transactions');
      sendJson(res, 200, { ok: true, data: { status: 'COMPLETED' } });
      return;
    }

    if (input.action === 'update_outbound_status') {
      assertHasAnyRole(caller, ['SARABAN_OFFICER']);
      const docRef = db.collection('outbound_documents').doc(input.documentId);
      const snap = await docRef.get();
      if (!snap.exists) throw new HttpApiError(404, 'DOC_NOT_FOUND', 'ไม่พบหนังสือส่ง');
      const docData = snap.data() as {
        officialDocNumber: string;
        attachmentId?: string;
        version?: number;
      };
      if (input.nextStatus === 'DISPATCHED' && !docData.attachmentId) {
        throw new HttpApiError(400, 'ATTACHMENT_REQUIRED', 'กรุณาแนบไฟล์เอกสารฉบับจริงก่อนบันทึกการส่งหนังสือ');
      }

      const updates: Record<string, unknown> = {
        status: input.nextStatus,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
        version: Number(docData.version || 1) + 1,
      };
      if (input.dispatchChannel) updates.dispatchChannel = input.dispatchChannel.trim();
      if (input.dispatchedDate) updates.dispatchedDate = input.dispatchedDate.trim();
      if (input.dispatchEvidence) updates.dispatchEvidence = input.dispatchEvidence.trim();

      const wb = db.batch();
      wb.update(docRef, updates);
      const auditId = serverId('evt');
      wb.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: `OUTBOUND_${input.nextStatus}`,
        resourceType: 'outbound_documents',
        resourceId: input.documentId,
        changeSummary: `เปลี่ยนสถานะหนังสือส่ง ${docData.officialDocNumber} เป็น ${input.nextStatus}`,
        timestamp: FieldValue.serverTimestamp(),
      });
      await wb.commit();
      await recordServerUsageMetric('transactions');
      sendJson(res, 200, { ok: true, data: { status: input.nextStatus } });
      return;
    }

    if (input.action === 'update_order_status') {
      assertHasAnyRole(caller, ['SARABAN_OFFICER']);
      const docRef = db.collection('orders').doc(input.documentId);
      const snap = await docRef.get();
      if (!snap.exists) throw new HttpApiError(404, 'DOC_NOT_FOUND', 'ไม่พบคำสั่งสถานศึกษา');
      const docData = snap.data() as { orderNumber: string; attachmentId?: string; version?: number };
      if (!docData.attachmentId) {
        throw new HttpApiError(400, 'ATTACHMENT_REQUIRED', 'กรุณาแนบไฟล์คำสั่งฉบับจริงก่อนตรวจสอบหรือจัดเก็บเข้าคลัง');
      }

      const wb = db.batch();
      wb.update(docRef, {
        status: input.nextStatus,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
        version: Number(docData.version || 1) + 1,
      });
      const auditId = serverId('evt');
      wb.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: `ORDER_${input.nextStatus}`,
        resourceType: 'orders',
        resourceId: input.documentId,
        changeSummary: `เปลี่ยนสถานะคำสั่ง ${docData.orderNumber} เป็น ${input.nextStatus}`,
        timestamp: FieldValue.serverTimestamp(),
      });
      await wb.commit();
      await recordServerUsageMetric('transactions');
      sendJson(res, 200, { ok: true, data: { status: input.nextStatus } });
      return;
    }

    if (input.action === 'update_batch_item_recipient') {
      const itemRef = db.collection('certificate_items').doc(input.itemId);
      const snap = await itemRef.get();
      if (!snap.exists) throw new HttpApiError(404, 'ITEM_NOT_FOUND', 'ไม่พบข้อมูลรายชื่อผู้รับ');
      const item = snap.data() as { ownerUid: string };
      if (!caller.isAdmin && !caller.isSaraban && item.ownerUid !== caller.uid) {
        throw new HttpApiError(403, 'FORBIDDEN', 'ไม่มีสิทธิ์แก้ไขรายชื่อผู้รับในรายการนี้');
      }

      const wb = db.batch();
      wb.update(itemRef, {
        recipientName: input.recipientName.trim().slice(0, 200),
        updatedAt: FieldValue.serverTimestamp(),
      });
      const auditId = serverId('evt');
      wb.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: 'UPDATE_CERTIFICATE_RECIPIENT',
        resourceType: 'certificate_items',
        resourceId: input.itemId,
        changeSummary: `แก้ไขชื่อผู้รับเป็น ${input.recipientName.trim()} โดยคงเลขทะเบียนเดิม`,
        timestamp: FieldValue.serverTimestamp(),
      });
      await wb.commit();
      await recordServerUsageMetric('transactions');
      sendJson(res, 200, { ok: true, data: { itemId: input.itemId } });
      return;
    }

    if (input.action === 'attach_document_metadata') {
      const parentRef = db.collection(input.parentCollection).doc(input.parentDocumentId);
      const parentSnap = await parentRef.get();
      if (!parentSnap.exists) {
        throw new HttpApiError(404, 'PARENT_NOT_FOUND', 'ไม่พบเอกสารต้นทางสำหรับแนบไฟล์');
      }
      const parentData = parentSnap.data() as Record<string, unknown>;
      assertCanAccessDocument(caller, parentData as never);

      const nextVersion = Number(parentData.fileVersion || 0) + 1;
      const authorizedUids = Array.from(
        new Set([caller.uid, ...(input.authorizedUids || [])])
      ).slice(0, 30);

      const attRef = db.collection('attachments').doc(input.attachmentId);
      const wb = db.batch();
      wb.set(attRef, {
        attachmentId: input.attachmentId,
        parentDocumentId: input.parentDocumentId,
        parentDocumentType: input.category,
        originalFileName: input.originalFileName,
        storagePath: input.storagePath,
        storageProvider: 'GOOGLE_DRIVE',
        driveFileId: input.driveFileId,
        driveFolderId: input.driveFolderId,
        fileHash: input.fileHash,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        version: nextVersion,
        fiscalYear: input.fiscalYear,
        uploadedByUid: caller.uid,
        authorizedUids,
        uploadedAt: FieldValue.serverTimestamp(),
        validationStatus: 'VERIFIED',
        attachmentStatus: 'READY',
      });

      if (input.parentCollection !== 'tasks') {
        const parentUpdate: Record<string, unknown> = {
          attachmentId: input.attachmentId,
          attachmentPath: input.storagePath,
          attachmentName: input.originalFileName,
          fileVersion: nextVersion,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        };
        if (parentData.status === 'RESERVED') {
          parentUpdate.status = 'ATTACHED';
        }
        wb.update(parentRef, parentUpdate);
      }

      const auditId = serverId('evt');
      wb.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: nextVersion > 1 ? 'REPLACE_ATTACHMENT_VERSION' : 'UPLOAD_ATTACHMENT',
        resourceType: input.parentCollection,
        resourceId: input.parentDocumentId,
        changeSummary: `อัปโหลดไฟล์ ${input.originalFileName} ไปยัง Google Drive (เวอร์ชัน ${nextVersion})`,
        timestamp: FieldValue.serverTimestamp(),
      });

      await wb.commit();
      await recordServerUsageMetric('transactions');
      sendJson(res, 200, {
        ok: true,
        data: {
          attachmentId: input.attachmentId,
          storagePath: input.storagePath,
          version: nextVersion,
        },
      });
      return;
    }

    if (input.action === 'save_endorsement_draft') {
      assertHasAnyRole(caller, ['DIRECTOR']);
      const docRef = db.collection('inbound_documents').doc(input.documentId);
      const docSnap = await docRef.get();
      if (!docSnap.exists) throw new HttpApiError(404, 'DOC_NOT_FOUND', 'ไม่พบหนังสือรับ');
      const docItem = docSnap.data() as {
        registerNumber: string;
        ownerUid: string;
        authorizedUids?: string[];
      };

      const authorizedUids = Array.from(
        new Set([caller.uid, docItem.ownerUid, ...(docItem.authorizedUids || []), ...input.assignedUids])
      ).slice(0, 30);

      const endorsementId = input.endorsementId || serverId('end');
      const endRef = db.collection('document_endorsements').doc(endorsementId);
      const endSnap = await endRef.get();

      const wb = db.batch();
      if (endSnap.exists) {
        wb.update(endRef, {
          originalAttachmentId: input.originalAttachmentId,
          originalAttachmentPath: input.originalAttachmentPath,
          originalDocumentVersion: input.originalDocumentVersion,
          draftStoragePath: input.draftStoragePath,
          actionType: input.actionType,
          instructionText: input.instructionText.trim().slice(0, 1500),
          assignedUids: input.assignedUids.slice(0, 20),
          authorizedUids,
          annotationCount: input.annotationCount,
          pageCount: Math.max(1, input.pageCount),
          originalHasDigitalSignature: input.originalHasDigitalSignature,
          digitalSignatureAcknowledged: input.digitalSignatureAcknowledged,
          updatedAt: FieldValue.serverTimestamp(),
        });
      } else {
        wb.set(endRef, {
          id: endorsementId,
          documentId: input.documentId,
          documentType: 'inbound',
          originalAttachmentId: input.originalAttachmentId,
          originalAttachmentPath: input.originalAttachmentPath,
          originalDocumentVersion: input.originalDocumentVersion,
          draftStoragePath: input.draftStoragePath,
          version: input.nextVersion,
          status: 'DRAFT',
          actionType: input.actionType,
          instructionText: input.instructionText.trim().slice(0, 1500),
          assignedUids: input.assignedUids.slice(0, 20),
          authorizedUids,
          annotationCount: input.annotationCount,
          pageCount: Math.max(1, input.pageCount),
          originalHasDigitalSignature: input.originalHasDigitalSignature,
          digitalSignatureAcknowledged: input.digitalSignatureAcknowledged,
          createdByUid: caller.uid,
          createdByName: caller.displayName.slice(0, 200),
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      const auditId = serverId('evt');
      wb.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: 'SAVE_PDF_ENDORSEMENT_DRAFT',
        resourceType: 'document_endorsements',
        resourceId: endorsementId,
        changeSummary: `บันทึกฉบับร่างการเกษียน PDF หนังสือ ${docItem.registerNumber} (${input.annotationCount} รายการ)`,
        timestamp: FieldValue.serverTimestamp(),
      });

      await wb.commit();
      await recordServerUsageMetric('transactions');
      sendJson(res, 200, { ok: true, data: { endorsementId } });
      return;
    }

    if (input.action === 'finalize_endorsement') {
      assertHasAnyRole(caller, ['DIRECTOR']);
      const docRef = db.collection('inbound_documents').doc(input.documentId);
      const docSnap = await docRef.get();
      if (!docSnap.exists) throw new HttpApiError(404, 'DOC_NOT_FOUND', 'ไม่พบหนังสือรับ');
      const docItem = docSnap.data() as {
        registerNumber: string;
        subject: string;
        ownerUid: string;
        departmentId: string;
        departmentName?: string;
        fiscalYear: number;
        authorizedUids?: string[];
        version?: number;
      };

      const idemRef = db.collection('idempotency_keys').doc(input.requestId);
      const idemSnap = await idemRef.get();
      if (idemSnap.exists) {
        const existingIdem = idemSnap.data()!;
        sendJson(res, 200, {
          ok: true,
          data: {
            endorsementId: String(existingIdem.resultDocId),
            annotatedAttachmentId: String(existingIdem.resultNumber),
            deduplicated: true,
          },
        });
        return;
      }

      const assignedList =
        input.actionType === 'ACTION_REQUIRED' ? input.assignedUids.slice(0, 20) : [];
      const authorizedUids = Array.from(
        new Set([caller.uid, docItem.ownerUid, ...(docItem.authorizedUids || []), ...assignedList])
      ).slice(0, 30);

      const endorsementId = input.endorsementId || serverId('end');
      const annotatedAttachmentId = serverId('att_end');
      const wb = db.batch();

      // Store annotated PDF attachment record (NEVER overwrites original attachment!)
      wb.set(db.collection('attachments').doc(annotatedAttachmentId), {
        attachmentId: annotatedAttachmentId,
        parentDocumentId: input.documentId,
        parentDocumentType: 'endorsement-annotated',
        originalFileName: input.annotatedFileName.slice(0, 260),
        storagePath: input.annotatedStoragePath,
        storageProvider: 'GOOGLE_DRIVE',
        driveFileId: input.annotatedDriveFileId,
        driveFolderId: input.annotatedDriveFolderId,
        fileHash: input.annotatedFileHash,
        contentType: 'application/pdf',
        sizeBytes: input.annotatedSizeBytes,
        version: input.nextVersion,
        fiscalYear: docItem.fiscalYear,
        uploadedByUid: caller.uid,
        authorizedUids,
        uploadedAt: FieldValue.serverTimestamp(),
        validationStatus: 'VERIFIED',
        attachmentStatus: 'READY',
      });

      if (input.supersedePreviousId) {
        wb.update(db.collection('document_endorsements').doc(input.supersedePreviousId), {
          status: 'SUPERSEDED',
          supersededByEndorsementId: endorsementId,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      let createdTaskId: string | undefined;
      if (input.actionType === 'ACTION_REQUIRED' && assignedList.length > 0 && input.dueDate) {
        createdTaskId = serverId('task');
        const primaryUid = input.primaryAssigneeUid || assignedList[0];
        const primaryName = input.primaryAssigneeName || 'ผู้รับมอบหมายหลัก';
        const participants = Array.from(new Set([caller.uid, ...assignedList])).slice(0, 25);

        wb.set(db.collection('tasks').doc(createdTaskId), {
          id: createdTaskId,
          relatedInboundId: input.documentId,
          relatedInboundNumber: docItem.registerNumber,
          taskTitle: `ดำเนินการตามหนังสือรับ ${docItem.registerNumber}: ${docItem.subject}`.slice(0, 300),
          directorInstruction: (
            input.instructionText.trim() || 'โปรดดำเนินการตามข้อสั่งการในฉบับเกษียน PDF'
          ).slice(0, 1500),
          assignedByUid: caller.uid,
          assignedByName: caller.displayName,
          ownerUid: caller.uid,
          primaryAssigneeUid: primaryUid,
          primaryAssigneeName: primaryName,
          assignedToUids: assignedList,
          departmentId: docItem.departmentId,
          departmentName: docItem.departmentName || '',
          fiscalYear: docItem.fiscalYear,
          priority: input.priority || 'NORMAL',
          assignedAt: FieldValue.serverTimestamp(),
          dueDate: input.dueDate,
          progressPercentage: 0,
          taskStatus: 'ASSIGNED',
          attachmentIds: [annotatedAttachmentId],
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
          version: 1,
        });

        const tupdId = serverId('tupd');
        wb.set(db.collection('task_updates').doc(tupdId), {
          id: tupdId,
          taskId: createdTaskId,
          actorUid: caller.uid,
          actorName: caller.displayName,
          taskParticipantUids: participants,
          action: 'ASSIGN_FROM_PDF_ENDORSEMENT',
          fromStatus: 'NONE',
          toStatus: 'ASSIGNED',
          progressPercentage: 0,
          note: (input.instructionText.trim() || 'สั่งการผ่านลายมือดิจิทัลบน PDF').slice(0, 1500),
          attachmentId: annotatedAttachmentId,
          createdAt: FieldValue.serverTimestamp(),
        });

        for (const uid of assignedList) {
          const notiId = serverId('noti');
          wb.set(db.collection('notifications').doc(notiId), {
            id: notiId,
            recipientUid: uid,
            eventType: 'ENDORSEMENT_TASK_ASSIGNED',
            title: 'มีข้อสั่งการเกษียนหนังสือด้วยลายมือใหม่',
            message: 'ผู้อำนวยการได้เกษียนหนังสือและมอบหมายงานให้คุณ กรุณาเข้าสู่ระบบเพื่อตรวจสอบ',
            targetRoute: '/tasks',
            isRead: false,
            createdAt: FieldValue.serverTimestamp(),
          });
          const outboxId = serverId('outbox');
          wb.set(db.collection('notification_outbox').doc(outboxId), {
            id: outboxId,
            recipientUid: uid,
            eventType: 'ENDORSEMENT_TASK_ASSIGNED',
            genericTitle: 'มีข้อสั่งการเกษียนหนังสือใหม่',
            genericBody: 'ผู้อำนวยการได้เกษียนหนังสือและมอบหมายงานให้คุณ กรุณาเข้าสู่ระบบเพื่อตรวจสอบ',
            targetRoute: '/tasks',
            status: 'PENDING',
            createdBy: caller.uid,
            createdAt: FieldValue.serverTimestamp(),
          });
        }
      } else {
        const notiId = serverId('noti');
        wb.set(db.collection('notifications').doc(notiId), {
          id: notiId,
          recipientUid: docItem.ownerUid,
          eventType: 'ENDORSEMENT_FOR_INFORMATION',
          title: 'ผู้อำนวยการเกษียนหนังสือเพื่อทราบแล้ว',
          message: 'มีฉบับเกษียนหนังสือใหม่บันทึกในระบบแล้ว กรุณาเข้าสู่ระบบเพื่อตรวจสอบ',
          targetRoute: '/inbound',
          isRead: false,
          createdAt: FieldValue.serverTimestamp(),
        });
        const outboxId = serverId('outbox');
        wb.set(db.collection('notification_outbox').doc(outboxId), {
          id: outboxId,
          recipientUid: docItem.ownerUid,
          eventType: 'ENDORSEMENT_FOR_INFORMATION',
          genericTitle: 'ผู้อำนวยการเกษียนหนังสือเพื่อทราบแล้ว',
          genericBody: 'มีฉบับเกษียนหนังสือใหม่บันทึกในระบบแล้ว',
          targetRoute: '/inbound',
          status: 'PENDING',
          createdBy: caller.uid,
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      const endRef = db.collection('document_endorsements').doc(endorsementId);
      const endSnap = await endRef.get();
      const endPayload: Record<string, unknown> = {
        id: endorsementId,
        documentId: input.documentId,
        documentType: 'inbound',
        originalAttachmentId: input.originalAttachmentId,
        originalAttachmentPath: input.originalAttachmentPath,
        originalDocumentVersion: input.originalDocumentVersion,
        draftStoragePath: input.draftStoragePath,
        annotatedAttachmentId,
        annotatedAttachmentPath: input.annotatedStoragePath,
        annotatedFileName: input.annotatedFileName,
        version: input.nextVersion,
        status: 'FINALIZED',
        actionType: input.actionType,
        instructionText: (input.instructionText.trim() || 'เกษียนหนังสือด้วยลายมือบนเอกสาร PDF').slice(0, 1500),
        assignedUids: assignedList,
        authorizedUids,
        ...(createdTaskId ? { taskId: createdTaskId } : {}),
        annotationCount: input.annotationCount,
        pageCount: Math.max(1, input.pageCount),
        originalHasDigitalSignature: input.originalHasDigitalSignature,
        digitalSignatureAcknowledged: input.digitalSignatureAcknowledged,
        requestId: input.requestId,
        updatedAt: FieldValue.serverTimestamp(),
        finalizedAt: FieldValue.serverTimestamp(),
      };
      if (endSnap.exists) {
        wb.update(endRef, endPayload);
      } else {
        wb.set(endRef, {
          ...endPayload,
          createdByUid: caller.uid,
          createdByName: caller.displayName.slice(0, 200),
          createdAt: FieldValue.serverTimestamp(),
        });
      }

      wb.update(docRef, {
        status: input.actionType === 'ACTION_REQUIRED' ? 'DIRECTED' : 'COMPLETED',
        actionType: input.actionType,
        directorInstruction: (
          input.instructionText.trim() ||
          (input.actionType === 'ACTION_REQUIRED'
            ? 'ดำเนินการตามข้อสั่งการในฉบับเกษียน PDF'
            : 'ทราบ (เกษียนลายมือดิจิทัล)')
        ).slice(0, 1000),
        directedByUid: caller.uid,
        directedAt: FieldValue.serverTimestamp(),
        assignedUids: assignedList,
        authorizedUids,
        ...(input.dueDate ? { dueDate: input.dueDate } : {}),
        latestEndorsementId: endorsementId,
        annotatedAttachmentId,
        annotatedAttachmentPath: input.annotatedStoragePath,
        annotatedAttachmentName: input.annotatedFileName,
        endorsementVersion: input.nextVersion,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
        version: Number(docItem.version || 1) + 1,
      });

      wb.set(idemRef, {
        keyId: input.requestId,
        uid: caller.uid,
        operation: 'FINALIZE_PDF_ENDORSEMENT',
        payloadHash: `end_${input.documentId}_v${input.nextVersion}`,
        resultNumber: annotatedAttachmentId,
        resultDocId: endorsementId,
        createdAt: FieldValue.serverTimestamp(),
      });

      const auditId = serverId('evt');
      wb.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: 'FINALIZE_PDF_ENDORSEMENT',
        resourceType: 'document_endorsements',
        resourceId: endorsementId,
        requestId: input.requestId,
        changeSummary: `ยืนยันการเกษียน PDF หนังสือ ${docItem.registerNumber} เวอร์ชัน ${input.nextVersion} (${input.actionType})`,
        timestamp: FieldValue.serverTimestamp(),
      });

      await wb.commit();
      await recordServerUsageMetric('transactions');
      dispatchPendingPushOutbox(20).catch(() => undefined);

      sendJson(res, 200, {
        ok: true,
        data: { endorsementId, annotatedAttachmentId, taskId: createdTaskId, deduplicated: false },
      });
      return;
    }

    if (input.action === 'revise_endorsement') {
      assertHasAnyRole(caller, ['DIRECTOR']);
      const docSnap = await db.collection('inbound_documents').doc(input.documentId).get();
      if (!docSnap.exists) throw new HttpApiError(404, 'DOC_NOT_FOUND', 'ไม่พบหนังสือรับ');
      const docItem = docSnap.data() as {
        registerNumber: string;
        ownerUid: string;
        authorizedUids?: string[];
      };

      const prevRef = db.collection('document_endorsements').doc(input.previousEndorsementId);
      const prevSnap = await prevRef.get();
      if (!prevSnap.exists) throw new HttpApiError(404, 'ENDORSEMENT_NOT_FOUND', 'ไม่พบฉบับเกษียนเดิม');

      const newEndorsementId = serverId('end');
      const authorizedUids = Array.from(
        new Set([caller.uid, docItem.ownerUid, ...(docItem.authorizedUids || []), ...input.assignedUids])
      ).slice(0, 30);

      const wb = db.batch();
      wb.update(prevRef, {
        status: 'SUPERSEDED',
        supersededByEndorsementId: newEndorsementId,
        updatedAt: FieldValue.serverTimestamp(),
      });
      wb.set(db.collection('document_endorsements').doc(newEndorsementId), {
        id: newEndorsementId,
        documentId: input.documentId,
        documentType: 'inbound',
        originalAttachmentId: input.originalAttachmentId,
        originalAttachmentPath: input.originalAttachmentPath,
        originalDocumentVersion: input.originalDocumentVersion,
        draftStoragePath: input.draftStoragePath,
        version: input.nextVersion,
        status: 'DRAFT',
        actionType: input.actionType,
        instructionText: input.instructionText.trim().slice(0, 1500),
        assignedUids: input.assignedUids.slice(0, 20),
        authorizedUids,
        revisionReason: input.revisionReason.trim().slice(0, 500),
        annotationCount: input.annotationCount,
        pageCount: Math.max(1, input.pageCount),
        originalHasDigitalSignature: input.originalHasDigitalSignature,
        digitalSignatureAcknowledged: input.digitalSignatureAcknowledged,
        createdByUid: caller.uid,
        createdByName: caller.displayName.slice(0, 200),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      const auditId = serverId('evt');
      wb.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: 'REVISE_PDF_ENDORSEMENT',
        resourceType: 'document_endorsements',
        resourceId: newEndorsementId,
        reason: input.revisionReason.trim().slice(0, 500),
        changeSummary: `สร้างฉบับเกษียนแก้ไขใหม่ เวอร์ชัน ${input.nextVersion} แทนเวอร์ชันเดิมของหนังสือ ${docItem.registerNumber}`,
        timestamp: FieldValue.serverTimestamp(),
      });

      await wb.commit();
      await recordServerUsageMetric('transactions');
      sendJson(res, 200, { ok: true, data: { endorsementId: newEndorsementId } });
    }
  } catch (err) {
    handleApiError(res, err);
  }
}
