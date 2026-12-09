import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreError';
import { generateId } from './audit.service';
import { apiJsonRequest } from './backend.service';
import {
  allocateBatchRangeViaApi,
  allocateNumberedDocumentViaApi,
} from './numbering.service';
import type {
  CertificateBatch,
  CertificateDocument,
  CertificateItem,
  InboundDocument,
  NumberingPolicy,
  OrderDocument,
  OutboundDocument,
  PriorityLevel,
} from '../types/saraban';

// ============================================================================
// M02: INBOUND DOCUMENTS (Direct Firestore Reads + Trusted Backend Mutations)
// ============================================================================
export async function fetchInboundDocuments(params: {
  fiscalYear: number;
  uid: string;
  isPrivileged: boolean;
}): Promise<InboundDocument[]> {
  try {
    const q = params.isPrivileged
      ? query(
          collection(db, 'inbound_documents'),
          where('fiscalYear', '==', params.fiscalYear),
          orderBy('sequenceNumber', 'desc'),
          limit(200)
        )
      : query(
          collection(db, 'inbound_documents'),
          where('assignedUids', 'array-contains', params.uid),
          where('fiscalYear', '==', params.fiscalYear),
          limit(200)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as InboundDocument)
      .sort((a, b) => b.sequenceNumber - a.sequenceNumber);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'inbound_documents');
  }
}

export async function createInboundDocument(params: {
  policy: NumberingPolicy;
  requestId: string;
  actorUid: string;
  actorName: string;
  sourceDocNumber: string;
  documentDate: string;
  receivedDate: string;
  senderOrg: string;
  recipientName: string;
  subject: string;
  priority: PriorityLevel;
  channel: string;
  documentType: string;
  departmentId: string;
  departmentName: string;
  remarks: string;
  manualNumber?: number;
  manualReason?: string;
}) {
  return allocateNumberedDocumentViaApi({
    series: 'INBOUND',
    collectionName: 'inbound_documents',
    documentDate: params.documentDate,
    requestId: params.requestId,
    manualNumber: params.manualNumber,
    manualReason: params.manualReason,
    fields: {
      sourceDocNumber: params.sourceDocNumber,
      receivedDate: params.receivedDate,
      senderOrg: params.senderOrg,
      recipientName: params.recipientName,
      subject: params.subject,
      priority: params.priority,
      channel: params.channel,
      documentType: params.documentType,
      departmentId: params.departmentId,
      departmentName: params.departmentName,
      remarks: params.remarks,
    },
  });
}

export async function proposeInboundToDirector(params: {
  docItem: InboundDocument;
  actorUid: string;
  actorName: string;
}) {
  await apiJsonRequest('/documents', {
    method: 'POST',
    body: {
      action: 'propose_inbound',
      documentId: params.docItem.id,
    },
  });
}

export async function acknowledgeInboundForInformation(params: {
  docItem: InboundDocument;
  directorInstruction: string;
  actorUid: string;
  actorName: string;
}) {
  await apiJsonRequest('/documents', {
    method: 'POST',
    body: {
      action: 'for_info_inbound',
      documentId: params.docItem.id,
      directorInstruction: params.directorInstruction,
    },
  });
}

// ============================================================================
// M03: OUTBOUND DOCUMENTS
// ============================================================================
export async function fetchOutboundDocuments(params: {
  fiscalYear: number;
  uid: string;
  isPrivileged: boolean;
}): Promise<OutboundDocument[]> {
  try {
    const q = params.isPrivileged
      ? query(
          collection(db, 'outbound_documents'),
          where('fiscalYear', '==', params.fiscalYear),
          orderBy('sequenceNumber', 'desc'),
          limit(200)
        )
      : query(
          collection(db, 'outbound_documents'),
          where('ownerUid', '==', params.uid),
          where('fiscalYear', '==', params.fiscalYear),
          orderBy('sequenceNumber', 'desc'),
          limit(200)
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as OutboundDocument);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'outbound_documents');
  }
}

export async function createOutboundDocument(params: {
  policy: NumberingPolicy;
  requestId: string;
  actorUid: string;
  actorName: string;
  documentDate: string;
  subject: string;
  from: string;
  to: string;
  departmentId: string;
  departmentName: string;
  relatedInboundId?: string;
  remarks: string;
  manualNumber?: number;
  manualReason?: string;
}) {
  return allocateNumberedDocumentViaApi({
    series: 'OUTBOUND',
    collectionName: 'outbound_documents',
    documentDate: params.documentDate,
    requestId: params.requestId,
    manualNumber: params.manualNumber,
    manualReason: params.manualReason,
    fields: {
      subject: params.subject,
      from: params.from,
      to: params.to,
      departmentId: params.departmentId,
      departmentName: params.departmentName,
      relatedInboundId: params.relatedInboundId,
      remarks: params.remarks,
    },
  });
}

export async function updateOutboundStatus(params: {
  docItem: OutboundDocument;
  nextStatus: 'VERIFIED' | 'DISPATCHED';
  dispatchChannel?: string;
  dispatchedDate?: string;
  dispatchEvidence?: string;
  actorUid: string;
  actorName: string;
}) {
  await apiJsonRequest('/documents', {
    method: 'POST',
    body: {
      action: 'update_outbound_status',
      documentId: params.docItem.id,
      nextStatus: params.nextStatus,
      ...(params.dispatchChannel ? { dispatchChannel: params.dispatchChannel } : {}),
      ...(params.dispatchedDate ? { dispatchedDate: params.dispatchedDate } : {}),
      ...(params.dispatchEvidence ? { dispatchEvidence: params.dispatchEvidence } : {}),
    },
  });
}

// ============================================================================
// M04: SCHOOL ORDERS
// ============================================================================
export async function fetchOrders(params: {
  fiscalYear: number;
  uid: string;
  isPrivileged: boolean;
}): Promise<OrderDocument[]> {
  try {
    const q = params.isPrivileged
      ? query(
          collection(db, 'orders'),
          where('fiscalYear', '==', params.fiscalYear),
          orderBy('sequenceNumber', 'desc'),
          limit(200)
        )
      : query(
          collection(db, 'orders'),
          where('ownerUid', '==', params.uid),
          where('fiscalYear', '==', params.fiscalYear),
          orderBy('sequenceNumber', 'desc'),
          limit(200)
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as OrderDocument);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'orders');
  }
}

export async function createOrderDocument(params: {
  policy: NumberingPolicy;
  requestId: string;
  actorUid: string;
  actorName: string;
  orderDate: string;
  title: string;
  departmentId: string;
  departmentName: string;
  amendsOrderId?: string;
  remarks: string;
  manualNumber?: number;
  manualReason?: string;
}) {
  return allocateNumberedDocumentViaApi({
    series: 'ORDER',
    collectionName: 'orders',
    documentDate: params.orderDate,
    requestId: params.requestId,
    manualNumber: params.manualNumber,
    manualReason: params.manualReason,
    fields: {
      title: params.title,
      departmentId: params.departmentId,
      departmentName: params.departmentName,
      amendsOrderId: params.amendsOrderId,
      remarks: params.remarks,
    },
  });
}

export async function updateOrderStatus(params: {
  order: OrderDocument;
  nextStatus: 'VERIFIED' | 'ARCHIVED';
  actorUid: string;
  actorName: string;
}) {
  await apiJsonRequest('/documents', {
    method: 'POST',
    body: {
      action: 'update_order_status',
      documentId: params.order.id,
      nextStatus: params.nextStatus,
    },
  });
}

// ============================================================================
// M05: CERTIFICATES (หนังสือรับรอง)
// ============================================================================
export async function fetchCertificates(params: {
  fiscalYear: number;
  uid: string;
  isPrivileged: boolean;
}): Promise<CertificateDocument[]> {
  try {
    const q = params.isPrivileged
      ? query(
          collection(db, 'certificates'),
          where('fiscalYear', '==', params.fiscalYear),
          orderBy('sequenceNumber', 'desc'),
          limit(200)
        )
      : query(
          collection(db, 'certificates'),
          where('ownerUid', '==', params.uid),
          where('fiscalYear', '==', params.fiscalYear),
          orderBy('sequenceNumber', 'desc'),
          limit(200)
        );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CertificateDocument);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'certificates');
  }
}

export async function createCertificateDocument(params: {
  policy: NumberingPolicy;
  requestId: string;
  actorUid: string;
  actorName: string;
  certificateType: string;
  recipientName: string;
  purpose: string;
  operatorName: string;
  signerName: string;
  documentDate: string;
  departmentId: string;
  departmentName: string;
  remarks: string;
}) {
  return allocateNumberedDocumentViaApi({
    series: 'CERTIFICATE',
    collectionName: 'certificates',
    documentDate: params.documentDate,
    requestId: params.requestId,
    fields: {
      certificateType: params.certificateType,
      recipientName: params.recipientName,
      purpose: params.purpose,
      operatorName: params.operatorName,
      signerName: params.signerName,
      departmentId: params.departmentId,
      departmentName: params.departmentName,
      remarks: params.remarks,
    },
  });
}

// ============================================================================
// M06: DIPLOMAS AND AWARDS (วุฒิบัตรและเกียรติบัตร)
// ============================================================================
export async function fetchCertificateBatches(params: {
  fiscalYear: number;
  uid: string;
  isPrivileged: boolean;
}): Promise<CertificateBatch[]> {
  try {
    const q = params.isPrivileged
      ? query(
          collection(db, 'certificate_batches'),
          where('fiscalYear', '==', params.fiscalYear),
          limit(200)
        )
      : query(
          collection(db, 'certificate_batches'),
          where('ownerUid', '==', params.uid),
          where('fiscalYear', '==', params.fiscalYear),
          limit(200)
        );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as CertificateBatch)
      .sort((a, b) => b.startNumber - a.startNumber);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'certificate_batches');
  }
}

export async function fetchBatchItems(batchId: string): Promise<CertificateItem[]> {
  try {
    const q = query(
      collection(db, 'certificate_items'),
      where('batchId', '==', batchId),
      orderBy('sequenceNumber', 'asc'),
      limit(500)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CertificateItem);
  } catch {
    const qFallback = query(
      collection(db, 'certificate_items'),
      where('batchId', '==', batchId),
      limit(500)
    );
    const snap = await getDocs(qFallback);
    return snap.docs
      .map((d) => d.data() as CertificateItem)
      .sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  }
}

export async function allocateAndMaterializeBatch(params: {
  category: 'DIPLOMA' | 'AWARD';
  policy: NumberingPolicy;
  projectName: string;
  courseName?: string;
  recipientGroup?: string;
  quantity: number;
  issuedDate: string;
  departmentId: string;
  departmentName: string;
  requestId: string;
  actorUid: string;
  actorName: string;
  recipientNames?: string[];
}) {
  return allocateBatchRangeViaApi({
    category: params.category,
    projectName: params.projectName,
    courseName: params.courseName,
    recipientGroup: params.recipientGroup,
    quantity: params.quantity,
    issuedDate: params.issuedDate,
    departmentId: params.departmentId,
    departmentName: params.departmentName,
    requestId: params.requestId,
    recipientNames: params.recipientNames,
  });
}

export async function materializeBatchItems(params: {
  batchId: string;
  category: 'DIPLOMA' | 'AWARD';
  policy: NumberingPolicy;
  startNumber: number;
  quantity: number;
  projectName: string;
  courseName: string;
  issuedDate: string;
  departmentId: string;
  actorUid: string;
  recipientNames: string[];
  existingCount?: number;
}) {
  await apiJsonRequest('/numbering', {
    method: 'POST',
    body: {
      action: 'materialize_batch',
      batchId: params.batchId,
      recipientNames: params.recipientNames,
    },
  });
}

export async function updateBatchItemRecipient(params: {
  itemId: string;
  recipientName: string;
  actorUid: string;
  actorName: string;
}) {
  await apiJsonRequest('/documents', {
    method: 'POST',
    body: {
      action: 'update_batch_item_recipient',
      itemId: params.itemId,
      recipientName: params.recipientName,
    },
  });
}

// ============================================================================
// CANCELLATION (SOFT DELETE ONLY - NEVER REUSES NUMBERS)
// ============================================================================
export async function cancelRegisteredDocument(params: {
  collectionName: 'inbound_documents' | 'outbound_documents' | 'orders' | 'certificates';
  series: 'INBOUND' | 'OUTBOUND' | 'ORDER' | 'CERTIFICATE';
  documentId: string;
  numberingPeriodId: string;
  sequenceNumber: number;
  formattedNumber: string;
  reason: string;
  version: number;
  actorUid: string;
  actorName: string;
}) {
  await apiJsonRequest('/numbering', {
    method: 'POST',
    body: {
      action: 'cancel_document',
      collectionName: params.collectionName,
      series: params.series,
      documentId: params.documentId,
      reason: params.reason,
    },
  });
}

export function createNewRequestId(prefix = 'req'): string {
  return generateId(prefix);
}
