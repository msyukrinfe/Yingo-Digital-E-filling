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
import {
  computeServerNumberingPeriod,
  computeServerPayloadHash,
  formatServerNumberFromPolicy,
  getFiscalYearBEFromDateStr,
} from '../../server/thai-date';
import {
  enforceServerQuotaBeforeWrite,
  NumberingActionSchema,
  validateParsed,
} from '../../server/validation';
import type { NumberingPolicy, NumberingSeries } from '../../src/types/saraban';

const DEFAULT_POLICIES: Record<NumberingSeries, Omit<NumberingPolicy, 'updatedAt'>> = {
  INBOUND: {
    id: 'INBOUND',
    series: 'INBOUND',
    prefix: 'รับ',
    formatTemplate: '{prefix} {seq}/{year}',
    resetCycle: 'FISCAL_YEAR',
    startingNumber: 1,
    padding: 4,
    allowManual: true,
    isReadyForProduction: true,
  },
  OUTBOUND: {
    id: 'OUTBOUND',
    series: 'OUTBOUND',
    prefix: 'ศธ 07119/',
    formatTemplate: '{prefix}{seq}',
    resetCycle: 'FISCAL_YEAR',
    startingNumber: 1,
    padding: 0,
    allowManual: true,
    isReadyForProduction: true,
  },
  ORDER: {
    id: 'ORDER',
    series: 'ORDER',
    prefix: 'คำสั่ง สกร.ยอ. ',
    formatTemplate: '{prefix}{seq}/{year}',
    resetCycle: 'CALENDAR_YEAR',
    startingNumber: 1,
    padding: 0,
    allowManual: true,
    isReadyForProduction: true,
  },
  CERTIFICATE: {
    id: 'CERTIFICATE',
    series: 'CERTIFICATE',
    prefix: 'ที่ ศธ 07119/ร.',
    formatTemplate: '{prefix}{seq}/{year}',
    resetCycle: 'CALENDAR_YEAR',
    startingNumber: 1,
    padding: 0,
    allowManual: false,
    isReadyForProduction: true,
  },
  DIPLOMA: {
    id: 'DIPLOMA',
    series: 'DIPLOMA',
    prefix: 'วบ.ยอ.',
    formatTemplate: '{prefix}{seq}/{year}',
    resetCycle: 'CALENDAR_YEAR',
    startingNumber: 1,
    padding: 4,
    allowManual: false,
    isReadyForProduction: true,
  },
  AWARD: {
    id: 'AWARD',
    series: 'AWARD',
    prefix: 'กบ.ยอ.',
    formatTemplate: '{prefix}{seq}/{year}',
    resetCycle: 'CALENDAR_YEAR',
    startingNumber: 1,
    padding: 4,
    allowManual: false,
    isReadyForProduction: true,
  },
};

async function loadNumberingPolicy(series: NumberingSeries): Promise<NumberingPolicy> {
  const db = getAdminDb();
  const snap = await db.collection('numbering_policies').doc(series).get();
  if (snap.exists) {
    return snap.data() as NumberingPolicy;
  }
  return { ...DEFAULT_POLICIES[series], updatedAt: new Date().toISOString() };
}

function makeRegistryDocId(
  series: NumberingSeries,
  numberingPeriodId: string,
  sequenceNumber: number
): string {
  return `reg_${series}_${numberingPeriodId}_${sequenceNumber}`;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
    return;
  }

  try {
    const caller = await requireAuthenticatedUser(req);
    await enforceServerQuotaBeforeWrite(true);

    const rawBody = await parseJsonBody(req);
    const input = validateParsed(NumberingActionSchema, rawBody);
    const db = getAdminDb();

    if (input.action === 'allocate_single') {
      if (input.series === 'INBOUND') {
        assertHasAnyRole(caller, ['SARABAN_OFFICER']);
      }

      const policy = await loadNumberingPolicy(input.series);
      const period = computeServerNumberingPeriod(input.series, policy, input.documentDate);
      const operation = `ALLOC_${input.series}`;
      const f = input.fields;
      const payloadHash = computeServerPayloadHash(operation, {
        series: input.series,
        documentDate: input.documentDate,
        subject: f.subject || f.title || f.recipientName || '',
        manualNumber: input.manualNumber ?? null,
      });

      const idemRef = db.collection('idempotency_keys').doc(input.requestId);
      const counterRef = db.collection('number_counters').doc(period.numberingPeriodId);

      const txResult = await db.runTransaction(async (tx) => {
        const idemSnap = await tx.get(idemRef);
        if (idemSnap.exists) {
          const idem = idemSnap.data()!;
          if (idem.payloadHash !== payloadHash) {
            throw new HttpApiError(409, 'IDEMPOTENCY_CONFLICT', 'Request ID ซ้ำกับคำขอที่มีข้อมูลแตกต่างกัน');
          }
          return {
            documentId: String(idem.resultDocId),
            sequenceNumber: Number(String(idem.resultNumber).match(/\d+/)?.[0] || 0),
            formattedNumber: String(idem.resultNumber),
            deduplicated: true,
          };
        }

        const counterSnap = await tx.get(counterRef);
        const currentCounter = counterSnap.exists ? Number(counterSnap.data()?.currentValue || 0) : 0;

        let allocatedSeq: number;
        let allocationType: 'AUTO' | 'MANUAL' = 'AUTO';

        if (input.manualNumber !== undefined) {
          if (!policy.allowManual) {
            throw new HttpApiError(400, 'MANUAL_NOT_ALLOWED', 'ชุดเลขนี้ไม่อนุญาตให้ออกเลข Manual');
          }
          assertHasAnyRole(caller, ['SARABAN_OFFICER', 'DIRECTOR']);
          allocatedSeq = input.manualNumber;
          allocationType = 'MANUAL';
        } else {
          allocatedSeq = Math.max(currentCounter + 1, policy.startingNumber);
        }

        const registryId = makeRegistryDocId(input.series, period.numberingPeriodId, allocatedSeq);
        const registryRef = db.collection('number_registry').doc(registryId);
        const registrySnap = await tx.get(registryRef);
        if (registrySnap.exists) {
          throw new HttpApiError(
            409,
            'NUMBER_ALREADY_ALLOCATED',
            `เลขลำดับที่ ${allocatedSeq} ถูกจัดสรรหรือยกเลิกไปแล้ว ไม่สามารถใช้ซ้ำได้`
          );
        }

        const formattedNumber = formatServerNumberFromPolicy(policy, allocatedSeq, period.numberingYear);
        const prefixMap = {
          inbound_documents: 'inb',
          outbound_documents: 'out',
          orders: 'ord',
          certificates: 'cert',
        } as const;
        const documentId = serverId(prefixMap[input.collectionName]);
        const newHighWaterMark = Math.max(currentCounter, allocatedSeq);
        const auditEventId = serverId('evt');

        const baseCommon = {
          id: documentId,
          sequenceNumber: allocatedSeq,
          fiscalYear: period.fiscalYear,
          calendarYear: period.calendarYear,
          numberingYear: period.numberingYear,
          numberingPeriodId: period.numberingPeriodId,
          ownerUid: caller.uid,
          departmentId: String(f.departmentId || caller.departmentId),
          departmentName: String(f.departmentName || caller.departmentName),
          createdAt: FieldValue.serverTimestamp(),
          createdBy: caller.uid,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
          version: 1,
        };

        let docPayload: Record<string, unknown>;
        if (input.series === 'INBOUND') {
          docPayload = {
            ...baseCommon,
            registerNumber: formattedNumber,
            sourceDocNumber: String(f.sourceDocNumber || '').trim(),
            documentDate: input.documentDate,
            receivedDate: String(f.receivedDate || input.documentDate),
            senderOrg: String(f.senderOrg || '').trim(),
            recipientName: String(f.recipientName || 'ผู้อำนวยการ สกร.ระดับอำเภอยี่งอ').trim(),
            subject: String(f.subject || '').trim(),
            priority: String(f.priority || 'NORMAL'),
            channel: String(f.channel || 'รับด้วยตนเอง'),
            documentType: String(f.documentType || 'หนังสือภายนอก'),
            assignedUids: [],
            authorizedUids: [],
            status: 'REGISTERED',
            remarks: String(f.remarks || '').trim(),
          };
        } else if (input.series === 'OUTBOUND') {
          docPayload = {
            ...baseCommon,
            registerNumber: String(allocatedSeq),
            officialDocNumber: formattedNumber,
            documentDate: input.documentDate,
            subject: String(f.subject || '').trim(),
            from: String(f.from || '').trim(),
            to: String(f.to || '').trim(),
            requesterName: caller.displayName,
            authorizedUids: [],
            status: 'RESERVED',
            fileVersion: 0,
            ...(f.relatedInboundId ? { relatedInboundId: String(f.relatedInboundId) } : {}),
            remarks: String(f.remarks || '').trim(),
          };
        } else if (input.series === 'ORDER') {
          docPayload = {
            ...baseCommon,
            orderNumber: formattedNumber,
            orderDate: input.documentDate,
            title: String(f.title || '').trim(),
            requesterName: caller.displayName,
            authorizedUids: [],
            status: 'RESERVED',
            fileVersion: 0,
            ...(f.amendsOrderId ? { amendsOrderId: String(f.amendsOrderId) } : {}),
            remarks: String(f.remarks || '').trim(),
          };
        } else {
          docPayload = {
            ...baseCommon,
            certificateNumber: formattedNumber,
            certificateType: String(f.certificateType || '').trim(),
            recipientName: String(f.recipientName || '').trim(),
            purpose: String(f.purpose || '').trim(),
            operatorName: String(f.operatorName || caller.displayName).trim(),
            signerName: String(f.signerName || '').trim(),
            documentDate: input.documentDate,
            status: 'RESERVED',
            fileVersion: 0,
            remarks: String(f.remarks || '').trim(),
          };
        }

        tx.set(db.collection(input.collectionName).doc(documentId), docPayload);

        if (!counterSnap.exists) {
          tx.set(counterRef, {
            id: period.numberingPeriodId,
            series: input.series,
            numberingPeriodId: period.numberingPeriodId,
            numberingYear: period.numberingYear,
            currentValue: newHighWaterMark,
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else if (newHighWaterMark > currentCounter) {
          tx.update(counterRef, {
            currentValue: newHighWaterMark,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        tx.set(registryRef, {
          id: registryId,
          series: input.series,
          numberingPeriodId: period.numberingPeriodId,
          sequenceNumber: allocatedSeq,
          formattedNumber,
          documentId,
          ownerUid: caller.uid,
          allocationType,
          status: 'ALLOCATED',
          createdAt: FieldValue.serverTimestamp(),
        });

        tx.set(idemRef, {
          keyId: input.requestId,
          uid: caller.uid,
          operation,
          payloadHash,
          resultNumber: formattedNumber,
          resultDocId: documentId,
          createdAt: FieldValue.serverTimestamp(),
        });

        tx.set(db.collection('audit_logs').doc(auditEventId), {
          eventId: auditEventId,
          actorUid: caller.uid,
          actorNameSnapshot: caller.displayName.slice(0, 200),
          action: allocationType === 'MANUAL' ? `ALLOCATE_MANUAL_${input.series}` : `ALLOCATE_AUTO_${input.series}`,
          resourceType: input.collectionName,
          resourceId: documentId,
          requestId: input.requestId,
          changeSummary: `ออกเลข ${formattedNumber} (${allocationType})`,
          ...(input.manualReason ? { reason: input.manualReason.slice(0, 500) } : {}),
          timestamp: FieldValue.serverTimestamp(),
        });

        return {
          documentId,
          sequenceNumber: allocatedSeq,
          formattedNumber,
          deduplicated: false,
        };
      });

      await recordServerUsageMetric('transactions');
      sendJson(res, 200, { ok: true, data: txResult });
      return;
    }

    if (input.action === 'allocate_batch') {
      const series: NumberingSeries = input.category;
      const policy = await loadNumberingPolicy(series);
      const period = computeServerNumberingPeriod(series, policy, input.issuedDate);
      const operation = `BATCH_${series}`;
      const payloadHash = computeServerPayloadHash(operation, {
        category: input.category,
        projectName: input.projectName,
        quantity: input.quantity,
        issuedDate: input.issuedDate,
        departmentId: input.departmentId,
      });

      const idemRef = db.collection('idempotency_keys').doc(input.requestId);
      const counterRef = db.collection('number_counters').doc(period.numberingPeriodId);

      const batchRes = await db.runTransaction(async (tx) => {
        const idemSnap = await tx.get(idemRef);
        if (idemSnap.exists) {
          const data = idemSnap.data()!;
          if (data.payloadHash !== payloadHash) {
            throw new HttpApiError(409, 'IDEMPOTENCY_CONFLICT', 'Request ID ซ้ำกับคำขอจัดสรรชุดอื่น');
          }
          const [startStr, endStr] = String(data.resultNumber).split('..');
          return {
            batchId: String(data.resultDocId),
            startNumber: Number(startStr?.match(/\d+/)?.[0] || 0),
            endNumber: Number(endStr?.match(/\d+/)?.[0] || 0),
            startFormatted: startStr || '',
            endFormatted: endStr || '',
            deduplicated: true,
          };
        }

        const counterSnap = await tx.get(counterRef);
        const currentCounter = counterSnap.exists ? Number(counterSnap.data()?.currentValue || 0) : 0;
        const startNumber = Math.max(currentCounter + 1, policy.startingNumber);
        const endNumber = startNumber + input.quantity - 1;
        const startFormatted = formatServerNumberFromPolicy(policy, startNumber, period.numberingYear);
        const endFormatted = formatServerNumberFromPolicy(policy, endNumber, period.numberingYear);

        const batchId = serverId('batch');
        const registryId = `reg_${series}_${period.numberingPeriodId}_${startNumber}_${endNumber}`;
        const auditEventId = serverId('evt');

        tx.set(db.collection('certificate_batches').doc(batchId), {
          id: batchId,
          category: input.category,
          projectName: input.projectName.trim(),
          courseName: input.courseName?.trim() || '',
          recipientGroup: input.recipientGroup?.trim() || '',
          quantity: input.quantity,
          startNumber,
          endNumber,
          startFormatted,
          endFormatted,
          issuedDate: input.issuedDate,
          requestId: input.requestId,
          ownerUid: caller.uid,
          requesterName: caller.displayName,
          departmentId: input.departmentId,
          departmentName: input.departmentName,
          fiscalYear: period.fiscalYear,
          calendarYear: period.calendarYear,
          numberingYear: period.numberingYear,
          numberingPeriodId: period.numberingPeriodId,
          materializedCount: 0,
          status: 'ALLOCATED',
          createdAt: FieldValue.serverTimestamp(),
          createdBy: caller.uid,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        });

        if (!counterSnap.exists) {
          tx.set(counterRef, {
            id: period.numberingPeriodId,
            series,
            numberingPeriodId: period.numberingPeriodId,
            numberingYear: period.numberingYear,
            currentValue: endNumber,
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          tx.update(counterRef, {
            currentValue: endNumber,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        tx.set(db.collection('number_registry').doc(registryId), {
          id: registryId,
          series,
          numberingPeriodId: period.numberingPeriodId,
          sequenceNumber: startNumber,
          formattedNumber: `${startFormatted} - ${endFormatted} (${input.quantity} ฉบับ)`,
          documentId: batchId,
          ownerUid: caller.uid,
          allocationType: 'BATCH',
          status: 'ALLOCATED',
          createdAt: FieldValue.serverTimestamp(),
        });

        tx.set(idemRef, {
          keyId: input.requestId,
          uid: caller.uid,
          operation,
          payloadHash,
          resultNumber: `${startFormatted}..${endFormatted}`,
          resultDocId: batchId,
          createdAt: FieldValue.serverTimestamp(),
        });

        tx.set(db.collection('audit_logs').doc(auditEventId), {
          eventId: auditEventId,
          actorUid: caller.uid,
          actorNameSnapshot: caller.displayName.slice(0, 200),
          action: `BATCH_ALLOCATE_${series}`,
          resourceType: 'certificate_batches',
          resourceId: batchId,
          requestId: input.requestId,
          changeSummary: `จัดสรรช่วงเลข ${startFormatted} ถึง ${endFormatted} จำนวน ${input.quantity} ฉบับ`,
          timestamp: FieldValue.serverTimestamp(),
        });

        return {
          batchId,
          startNumber,
          endNumber,
          startFormatted,
          endFormatted,
          deduplicated: false,
        };
      });

      // Optionally materialize recipient rows immediately on server
      if (input.recipientNames && input.recipientNames.length > 0 && !batchRes.deduplicated) {
        const names = input.recipientNames.slice(0, input.quantity);
        const fiscalYear = getFiscalYearBEFromDateStr(input.issuedDate);
        const numberingYear = period.numberingYear;
        const CHUNK_SIZE = 200;
        let written = 0;
        for (let i = 0; i < names.length; i += CHUNK_SIZE) {
          const wb = db.batch();
          const slice = names.slice(i, i + CHUNK_SIZE);
          slice.forEach((name, idx) => {
            const seq = batchRes.startNumber + i + idx;
            const itemId = `${batchRes.batchId}_${seq}`;
            const formatted = formatServerNumberFromPolicy(policy, seq, numberingYear);
            wb.set(db.collection('certificate_items').doc(itemId), {
              id: itemId,
              batchId: batchRes.batchId,
              category: input.category,
              sequenceNumber: seq,
              formattedNumber: formatted,
              recipientName: name.trim().slice(0, 200),
              projectName: input.projectName.slice(0, 300),
              courseName: (input.courseName || '').slice(0, 300),
              issuedDate: input.issuedDate,
              ownerUid: caller.uid,
              departmentId: input.departmentId,
              fiscalYear,
              numberingYear,
              status: 'ISSUED',
              createdAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });
          });
          written += slice.length;
          wb.update(db.collection('certificate_batches').doc(batchRes.batchId), {
            materializedCount: written,
            status: written >= input.quantity ? 'COMPLETED' : 'PARTIAL_ITEMS',
            updatedAt: FieldValue.serverTimestamp(),
            updatedBy: caller.uid,
          });
          await wb.commit();
        }
      }

      await recordServerUsageMetric('transactions');
      sendJson(res, 200, { ok: true, data: batchRes });
      return;
    }

    if (input.action === 'materialize_batch') {
      const batchRef = db.collection('certificate_batches').doc(input.batchId);
      const batchSnap = await batchRef.get();
      if (!batchSnap.exists) {
        throw new HttpApiError(404, 'BATCH_NOT_FOUND', 'ไม่พบข้อมูลชุดวุฒิบัตร/เกียรติบัตร');
      }
      const batchData = batchSnap.data() as {
        category: 'DIPLOMA' | 'AWARD';
        ownerUid: string;
        departmentId: string;
        projectName: string;
        courseName?: string;
        issuedDate: string;
        startNumber: number;
        quantity: number;
        materializedCount: number;
        fiscalYear: number;
        numberingYear: number;
      };
      if (!caller.isAdmin && !caller.isSaraban && batchData.ownerUid !== caller.uid) {
        throw new HttpApiError(403, 'FORBIDDEN', 'ไม่มีสิทธิ์บันทึกรายชื่อในชุดเลขนี้');
      }

      const policy = await loadNumberingPolicy(batchData.category);
      const names = input.recipientNames.slice(0, batchData.quantity);
      const startOffset = Number(batchData.materializedCount || 0);
      const CHUNK_SIZE = 200;
      let written = startOffset;

      for (let i = startOffset; i < names.length; i += CHUNK_SIZE) {
        const wb = db.batch();
        const slice = names.slice(i, i + CHUNK_SIZE);
        slice.forEach((name, idx) => {
          const seq = batchData.startNumber + i + idx;
          const itemId = `${input.batchId}_${seq}`;
          const formatted = formatServerNumberFromPolicy(policy, seq, batchData.numberingYear);
          wb.set(db.collection('certificate_items').doc(itemId), {
            id: itemId,
            batchId: input.batchId,
            category: batchData.category,
            sequenceNumber: seq,
            formattedNumber: formatted,
            recipientName: name.trim().slice(0, 200),
            projectName: (batchData.projectName || '').slice(0, 300),
            courseName: (batchData.courseName || '').slice(0, 300),
            issuedDate: batchData.issuedDate,
            ownerUid: batchData.ownerUid,
            departmentId: batchData.departmentId,
            fiscalYear: batchData.fiscalYear,
            numberingYear: batchData.numberingYear,
            status: 'ISSUED',
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        });
        written += slice.length;
        wb.update(batchRef, {
          materializedCount: written,
          status: written >= batchData.quantity ? 'COMPLETED' : 'PARTIAL_ITEMS',
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: caller.uid,
        });
        await wb.commit();
      }

      await recordServerUsageMetric('transactions');
      sendJson(res, 200, { ok: true, data: { materializedCount: written } });
      return;
    }

    if (input.action === 'cancel_document') {
      const docRef = db.collection(input.collectionName).doc(input.documentId);
      const snap = await docRef.get();
      if (!snap.exists) {
        throw new HttpApiError(404, 'DOC_NOT_FOUND', 'ไม่พบเอกสารที่ต้องการยกเลิก');
      }
      const docData = snap.data() as {
        ownerUid: string;
        numberingPeriodId: string;
        sequenceNumber: number;
        registerNumber?: string;
        officialDocNumber?: string;
        orderNumber?: string;
        certificateNumber?: string;
        status: string;
        version?: number;
      };
      if (!caller.isAdmin && !caller.isSaraban && !caller.isDirector && docData.ownerUid !== caller.uid) {
        throw new HttpApiError(403, 'FORBIDDEN', 'ไม่มีสิทธิ์ยกเลิกเอกสารนี้');
      }
      if (docData.status === 'CANCELLED') {
        throw new HttpApiError(400, 'ALREADY_CANCELLED', 'เอกสารนี้ถูกยกเลิกไปแล้ว');
      }

      const formattedNumber =
        docData.officialDocNumber ||
        docData.orderNumber ||
        docData.certificateNumber ||
        docData.registerNumber ||
        String(docData.sequenceNumber);

      const regId = makeRegistryDocId(input.series, docData.numberingPeriodId, docData.sequenceNumber);
      const auditId = serverId('evt');

      const wb = db.batch();
      wb.update(docRef, {
        status: 'CANCELLED',
        cancelReason: input.reason.trim().slice(0, 500),
        cancelledAt: FieldValue.serverTimestamp(),
        cancelledByUid: caller.uid,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: caller.uid,
        version: Number(docData.version || 1) + 1,
      });
      wb.update(db.collection('number_registry').doc(regId), {
        status: 'CANCELLED',
        cancelReason: input.reason.trim().slice(0, 500),
      });
      wb.set(db.collection('audit_logs').doc(auditId), {
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: `CANCEL_${input.series}`,
        resourceType: input.collectionName,
        resourceId: input.documentId,
        changeSummary: `ยกเลิกเลขทะเบียน ${formattedNumber} (คงเลขเดิมในทะเบียนและไม่นำกลับมาใช้ใหม่)`,
        reason: input.reason.trim().slice(0, 500),
        timestamp: FieldValue.serverTimestamp(),
      });
      await wb.commit();
      await recordServerUsageMetric('transactions');
      sendJson(res, 200, { ok: true, data: { documentId: input.documentId, status: 'CANCELLED' } });
    }
  } catch (err) {
    handleApiError(res, err);
  }
}
