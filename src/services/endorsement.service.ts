import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { generateId } from './audit.service';
import { handleFirestoreError, OperationType } from './firestoreError';
import { apiJsonRequest } from './backend.service';
import {
  computeFileSha256Hex,
  fetchAuthorizedAttachmentBlob,
  uploadRawBytesChunkedToDrive,
} from './storage.service';
import { checkWriteQuotaBeforeMutation } from './quota.service';
import type {
  DocumentEndorsementRecord,
  EndorsementDraftPayload,
  PdfAnnotation,
} from '../types/endorsement';
import type { InboundDocument, PriorityLevel } from '../types/saraban';

const MAX_ANNOTATED_PDF_BYTES = 20 * 1024 * 1024;
const MAX_DRAFT_JSON_BYTES = 5 * 1024 * 1024;

export async function fetchDocumentEndorsements(
  documentId: string
): Promise<DocumentEndorsementRecord[]> {
  try {
    const q = query(
      collection(db, 'document_endorsements'),
      where('documentId', '==', documentId),
      orderBy('version', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DocumentEndorsementRecord);
  } catch {
    try {
      const qFallback = query(
        collection(db, 'document_endorsements'),
        where('documentId', '==', documentId),
        limit(20)
      );
      const snap = await getDocs(qFallback);
      return snap.docs
        .map((d) => d.data() as DocumentEndorsementRecord)
        .sort((a, b) => b.version - a.version);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'document_endorsements');
    }
  }
}

export async function loadAnnotationDraftPayload(
  draftStoragePath: string
): Promise<EndorsementDraftPayload> {
  const blob = await fetchAuthorizedAttachmentBlob(draftStoragePath);
  const rawText = await blob.text();
  const parsed = JSON.parse(rawText) as EndorsementDraftPayload;
  if (!parsed || !Array.isArray(parsed.annotations)) {
    throw new Error('โครงสร้างข้อมูลฉบับร่างลายมือไม่ถูกต้อง');
  }
  return parsed;
}

async function uploadDraftJsonToDrive(params: {
  fiscalYear: number;
  documentId: string;
  originalAttachmentId: string;
  originalDocumentVersion: number;
  pageCount: number;
  annotations: PdfAnnotation[];
}): Promise<string> {
  const draftFileId = generateId('drf');
  const payload: EndorsementDraftPayload = {
    schemaVersion: 1,
    documentId: params.documentId,
    originalAttachmentId: params.originalAttachmentId,
    originalDocumentVersion: params.originalDocumentVersion,
    pageCount: params.pageCount,
    annotations: params.annotations,
    updatedAt: new Date().toISOString(),
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  if (jsonBytes.byteLength > MAX_DRAFT_JSON_BYTES) {
    throw new Error('ขนาดข้อมูลลายมือฉบับร่างเกินขีดจำกัด 5 MiB');
  }

  const fileHash = await computeFileSha256Hex(jsonBytes.buffer as ArrayBuffer);
  const driveRes = await uploadRawBytesChunkedToDrive({
    fileName: `${params.documentId}_${draftFileId}.json`,
    contentType: 'application/json',
    bytes: jsonBytes,
    fileHash,
    category: 'endorsement-drafts',
    parentCollection: 'document_endorsements',
    parentDocumentId: params.documentId,
    fiscalYear: params.fiscalYear,
  });

  return driveRes.storagePath;
}

export async function saveEndorsementDraft(params: {
  docItem: InboundDocument;
  originalAttachmentId: string;
  originalAttachmentPath: string;
  originalDocumentVersion: number;
  annotations: PdfAnnotation[];
  pageCount: number;
  actionType: 'ACTION_REQUIRED' | 'FOR_INFORMATION';
  instructionText: string;
  assignedUids: string[];
  existingDraftRecord?: DocumentEndorsementRecord | null;
  nextVersion: number;
  originalHasDigitalSignature: boolean;
  digitalSignatureAcknowledged: boolean;
  actorUid: string;
  actorName: string;
}): Promise<DocumentEndorsementRecord> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('ไม่สามารถเชื่อมต่อระบบได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต');
  }

  const quotaCheck = await checkWriteQuotaBeforeMutation();
  if (!quotaCheck.allowed) {
    throw new Error(quotaCheck.reason || 'โควตาการใช้งานใกล้เต็ม ระบบระงับการบันทึกฉบับร่างชั่วคราว');
  }

  const draftStoragePath = await uploadDraftJsonToDrive({
    fiscalYear: params.docItem.fiscalYear,
    documentId: params.docItem.id,
    originalAttachmentId: params.originalAttachmentId,
    originalDocumentVersion: params.originalDocumentVersion,
    pageCount: params.pageCount,
    annotations: params.annotations,
  });

  const version = params.existingDraftRecord?.version || params.nextVersion;
  const res = await apiJsonRequest<{ endorsementId: string }>('/documents', {
    method: 'POST',
    body: {
      action: 'save_endorsement_draft',
      ...(params.existingDraftRecord?.id ? { endorsementId: params.existingDraftRecord.id } : {}),
      documentId: params.docItem.id,
      originalAttachmentId: params.originalAttachmentId,
      originalAttachmentPath: params.originalAttachmentPath,
      originalDocumentVersion: params.originalDocumentVersion,
      draftStoragePath,
      actionType: params.actionType,
      instructionText: params.instructionText,
      assignedUids: params.assignedUids,
      annotationCount: params.annotations.length,
      pageCount: Math.max(1, params.pageCount),
      originalHasDigitalSignature: params.originalHasDigitalSignature,
      digitalSignatureAcknowledged: params.digitalSignatureAcknowledged,
      nextVersion: version,
    },
  });

  const authorizedUids = Array.from(
    new Set([
      params.actorUid,
      params.docItem.ownerUid,
      ...(params.docItem.authorizedUids || []),
      ...params.assignedUids,
    ])
  ).slice(0, 30);

  return {
    id: res.endorsementId,
    documentId: params.docItem.id,
    documentType: 'inbound',
    originalAttachmentId: params.originalAttachmentId,
    originalAttachmentPath: params.originalAttachmentPath,
    originalDocumentVersion: params.originalDocumentVersion,
    draftStoragePath,
    version,
    status: 'DRAFT',
    actionType: params.actionType,
    instructionText: params.instructionText.trim().slice(0, 1500),
    assignedUids: params.assignedUids.slice(0, 20),
    authorizedUids,
    annotationCount: params.annotations.length,
    pageCount: Math.max(1, params.pageCount),
    originalHasDigitalSignature: params.originalHasDigitalSignature,
    digitalSignatureAcknowledged: params.digitalSignatureAcknowledged,
    createdByUid: params.actorUid,
    createdByName: params.actorName,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function finalizeDocumentEndorsement(params: {
  docItem: InboundDocument;
  originalAttachmentId: string;
  originalAttachmentPath: string;
  originalDocumentVersion: number;
  annotations: PdfAnnotation[];
  annotatedPdfBytes: Uint8Array;
  pageCount: number;
  actionType: 'ACTION_REQUIRED' | 'FOR_INFORMATION';
  instructionText: string;
  taskTitle: string;
  primaryAssigneeUid: string;
  primaryAssigneeName: string;
  assignedUids: string[];
  dueDate: string;
  priority: PriorityLevel;
  existingDraftRecord?: DocumentEndorsementRecord | null;
  priorFinalizedRecord?: DocumentEndorsementRecord | null;
  nextVersion: number;
  revisionReason?: string;
  originalHasDigitalSignature: boolean;
  digitalSignatureAcknowledged: boolean;
  requestId: string;
  actorUid: string;
  actorName: string;
  isDirector: boolean;
}): Promise<{
  endorsementId: string;
  annotatedAttachmentId: string;
  annotatedAttachmentPath: string;
  annotatedFileName: string;
  taskId?: string;
  deduplicated: boolean;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('ไม่สามารถเชื่อมต่อระบบได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต');
  }
  if (!params.isDirector) {
    throw new Error('เฉพาะผู้อำนวยการเท่านั้นที่สามารถยืนยันการเกษียนหนังสือได้');
  }
  if (params.annotatedPdfBytes.byteLength <= 0) {
    throw new Error('ไฟล์ PDF ที่เกษียนแล้วว่างเปล่า ไม่สามารถบันทึกได้');
  }
  if (params.annotatedPdfBytes.byteLength > MAX_ANNOTATED_PDF_BYTES) {
    throw new Error('ไฟล์ PDF ที่เกษียนแล้วมีขนาดเกิน 20 MiB');
  }

  const quotaCheck = await checkWriteQuotaBeforeMutation();
  if (!quotaCheck.allowed) {
    throw new Error(quotaCheck.reason || 'โควตาการใช้งานใกล้เต็ม ระบบระงับการบันทึกไฟล์ใหม่ชั่วคราว');
  }

  const endorsementVersion = params.existingDraftRecord?.version || params.nextVersion;
  const draftStoragePath = await uploadDraftJsonToDrive({
    fiscalYear: params.docItem.fiscalYear,
    documentId: params.docItem.id,
    originalAttachmentId: params.originalAttachmentId,
    originalDocumentVersion: params.originalDocumentVersion,
    pageCount: params.pageCount,
    annotations: params.annotations,
  });

  const baseName = (params.docItem.attachmentName || 'document.pdf').replace(/\.pdf$/i, '');
  const annotatedFileName = `${baseName}_เกษียน_v${endorsementVersion}.pdf`.slice(0, 240);

  const pdfBuffer = params.annotatedPdfBytes.buffer.slice(
    params.annotatedPdfBytes.byteOffset,
    params.annotatedPdfBytes.byteOffset + params.annotatedPdfBytes.byteLength
  ) as ArrayBuffer;
  const pdfHash = await computeFileSha256Hex(pdfBuffer);

  const driveAnnotated = await uploadRawBytesChunkedToDrive({
    fileName: annotatedFileName,
    contentType: 'application/pdf',
    bytes: params.annotatedPdfBytes,
    fileHash: pdfHash,
    category: 'endorsement-annotated',
    parentCollection: 'document_endorsements',
    parentDocumentId: params.docItem.id,
    fiscalYear: params.docItem.fiscalYear,
    authorizedUids: params.assignedUids,
  });

  const res = await apiJsonRequest<{
    endorsementId: string;
    annotatedAttachmentId: string;
    taskId?: string;
    deduplicated: boolean;
  }>('/documents', {
    method: 'POST',
    body: {
      action: 'finalize_endorsement',
      ...(params.existingDraftRecord?.id ? { endorsementId: params.existingDraftRecord.id } : {}),
      documentId: params.docItem.id,
      originalAttachmentId: params.originalAttachmentId,
      originalAttachmentPath: params.originalAttachmentPath,
      originalDocumentVersion: params.originalDocumentVersion,
      draftStoragePath,
      annotatedDriveFileId: driveAnnotated.driveFileId,
      annotatedDriveFolderId: driveAnnotated.driveFolderId,
      annotatedStoragePath: driveAnnotated.storagePath,
      annotatedFileName,
      annotatedSizeBytes: params.annotatedPdfBytes.byteLength,
      annotatedFileHash: driveAnnotated.fileHash || pdfHash,
      actionType: params.actionType,
      instructionText: params.instructionText,
      assignedUids: params.assignedUids,
      ...(params.primaryAssigneeUid ? { primaryAssigneeUid: params.primaryAssigneeUid } : {}),
      ...(params.primaryAssigneeName ? { primaryAssigneeName: params.primaryAssigneeName } : {}),
      ...(params.dueDate ? { dueDate: params.dueDate } : {}),
      priority: params.priority,
      annotationCount: params.annotations.length,
      pageCount: Math.max(1, params.pageCount),
      originalHasDigitalSignature: params.originalHasDigitalSignature,
      digitalSignatureAcknowledged: params.digitalSignatureAcknowledged,
      requestId: params.requestId,
      nextVersion: endorsementVersion,
      ...(params.priorFinalizedRecord?.id &&
      params.priorFinalizedRecord.id !== params.existingDraftRecord?.id
        ? { supersedePreviousId: params.priorFinalizedRecord.id }
        : {}),
    },
  });

  return {
    endorsementId: res.endorsementId,
    annotatedAttachmentId: res.annotatedAttachmentId,
    annotatedAttachmentPath: driveAnnotated.storagePath,
    annotatedFileName,
    taskId: res.taskId,
    deduplicated: res.deduplicated,
  };
}
