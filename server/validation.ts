import { z } from 'zod';
import { getAdminDb } from './firebase-admin';
import { getBangkokDateKey } from './authorization';
import { HttpApiError, MAX_DRAFT_JSON_BYTES, MAX_UPLOAD_PDF_BYTES } from './config';

export const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export const SafeIdSchema = z.string().regex(SAFE_ID_REGEX, 'รหัสเอกสารไม่ถูกต้อง');

export const UserRoleSchema = z.enum(['SYSTEM_ADMIN', 'DIRECTOR', 'SARABAN_OFFICER', 'STAFF']);
export const AccountStatusSchema = z.enum(['PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'SUSPENDED']);
export const PrioritySchema = z.enum(['NORMAL', 'URGENT', 'VERY_URGENT', 'MOST_URGENT']);
export const AttachmentCategorySchema = z.enum([
  'inbound',
  'outbound',
  'orders',
  'certificates',
  'diplomas',
  'awards',
  'task-evidence',
  'endorsement-annotated',
  'endorsement-drafts',
  'miscellaneous',
]);

export const AdminAuthActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update_user_status_roles'),
    targetUid: SafeIdSchema,
    targetName: z.string().min(1).max(220),
    accountStatus: AccountStatusSchema,
    roles: z.array(UserRoleSchema).min(1).max(4),
    departmentId: SafeIdSchema,
    departmentName: z.string().min(1).max(200),
    position: z.string().min(1).max(150),
    rejectionReason: z.string().max(500).optional(),
  }),
]);

export const NumberingActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('allocate_single'),
    series: z.enum(['INBOUND', 'OUTBOUND', 'ORDER', 'CERTIFICATE']),
    collectionName: z.enum(['inbound_documents', 'outbound_documents', 'orders', 'certificates']),
    documentDate: z.string().min(8).max(32),
    requestId: SafeIdSchema,
    manualNumber: z.number().int().min(1).max(9999999).optional(),
    manualReason: z.string().max(500).optional(),
    fields: z.record(z.string(), z.unknown()),
  }),
  z.object({
    action: z.literal('allocate_batch'),
    category: z.enum(['DIPLOMA', 'AWARD']),
    projectName: z.string().min(1).max(300),
    courseName: z.string().max(300).optional(),
    recipientGroup: z.string().max(300).optional(),
    quantity: z.number().int().min(1).max(2000),
    issuedDate: z.string().min(8).max(32),
    departmentId: SafeIdSchema,
    departmentName: z.string().min(1).max(200),
    requestId: SafeIdSchema,
    recipientNames: z.array(z.string().min(1).max(200)).max(2000).optional(),
  }),
  z.object({
    action: z.literal('materialize_batch'),
    batchId: SafeIdSchema,
    recipientNames: z.array(z.string().min(1).max(200)).min(1).max(2000),
  }),
  z.object({
    action: z.literal('cancel_document'),
    collectionName: z.enum(['inbound_documents', 'outbound_documents', 'orders', 'certificates']),
    series: z.enum(['INBOUND', 'OUTBOUND', 'ORDER', 'CERTIFICATE']),
    documentId: SafeIdSchema,
    reason: z.string().min(1).max(500),
  }),
]);

export const DocumentActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('propose_inbound'),
    documentId: SafeIdSchema,
  }),
  z.object({
    action: z.literal('for_info_inbound'),
    documentId: SafeIdSchema,
    directorInstruction: z.string().max(1000).optional(),
  }),
  z.object({
    action: z.literal('update_outbound_status'),
    documentId: SafeIdSchema,
    nextStatus: z.enum(['VERIFIED', 'DISPATCHED']),
    dispatchChannel: z.string().max(120).optional(),
    dispatchedDate: z.string().max(32).optional(),
    dispatchEvidence: z.string().max(300).optional(),
  }),
  z.object({
    action: z.literal('update_order_status'),
    documentId: SafeIdSchema,
    nextStatus: z.enum(['VERIFIED', 'ARCHIVED']),
  }),
  z.object({
    action: z.literal('update_batch_item_recipient'),
    itemId: SafeIdSchema,
    recipientName: z.string().min(1).max(200),
  }),
  z.object({
    action: z.literal('attach_document_metadata'),
    attachmentId: SafeIdSchema,
    parentCollection: z.enum(['inbound_documents', 'outbound_documents', 'orders', 'certificates', 'tasks']),
    parentDocumentId: SafeIdSchema,
    category: AttachmentCategorySchema,
    originalFileName: z.string().min(1).max(260),
    contentType: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
    sizeBytes: z.number().int().min(1).max(MAX_UPLOAD_PDF_BYTES),
    driveFileId: z.string().min(1).max(200),
    driveFolderId: z.string().min(1).max(200),
    storagePath: z.string().min(1).max(500),
    fileHash: z.string().min(8).max(128),
    fiscalYear: z.number().int().min(2560).max(2700),
    authorizedUids: z.array(SafeIdSchema).max(30),
  }),
  z.object({
    action: z.literal('save_endorsement_draft'),
    endorsementId: SafeIdSchema.optional(),
    documentId: SafeIdSchema,
    originalAttachmentId: SafeIdSchema,
    originalAttachmentPath: z.string().min(1).max(500),
    originalDocumentVersion: z.number().int().min(1),
    draftStoragePath: z.string().min(1).max(500),
    actionType: z.enum(['ACTION_REQUIRED', 'FOR_INFORMATION']),
    instructionText: z.string().max(1500),
    assignedUids: z.array(SafeIdSchema).max(20),
    annotationCount: z.number().int().min(0),
    pageCount: z.number().int().min(1),
    originalHasDigitalSignature: z.boolean(),
    digitalSignatureAcknowledged: z.boolean(),
    nextVersion: z.number().int().min(1),
  }),
  z.object({
    action: z.literal('finalize_endorsement'),
    endorsementId: SafeIdSchema.optional(),
    documentId: SafeIdSchema,
    originalAttachmentId: SafeIdSchema,
    originalAttachmentPath: z.string().min(1).max(500),
    originalDocumentVersion: z.number().int().min(1),
    draftStoragePath: z.string().min(1).max(500),
    annotatedDriveFileId: z.string().min(1).max(200),
    annotatedDriveFolderId: z.string().min(1).max(200),
    annotatedStoragePath: z.string().min(1).max(500),
    annotatedFileName: z.string().min(1).max(260),
    annotatedSizeBytes: z.number().int().min(1).max(MAX_UPLOAD_PDF_BYTES),
    annotatedFileHash: z.string().min(8).max(128),
    actionType: z.enum(['ACTION_REQUIRED', 'FOR_INFORMATION']),
    instructionText: z.string().max(1500),
    assignedUids: z.array(SafeIdSchema).max(20),
    primaryAssigneeUid: SafeIdSchema.optional(),
    primaryAssigneeName: z.string().max(200).optional(),
    dueDate: z.string().max(32).optional(),
    priority: PrioritySchema.optional(),
    annotationCount: z.number().int().min(0),
    pageCount: z.number().int().min(1),
    originalHasDigitalSignature: z.boolean(),
    digitalSignatureAcknowledged: z.boolean(),
    requestId: SafeIdSchema,
    nextVersion: z.number().int().min(1),
    supersedePreviousId: SafeIdSchema.optional(),
  }),
  z.object({
    action: z.literal('revise_endorsement'),
    previousEndorsementId: SafeIdSchema,
    documentId: SafeIdSchema,
    originalAttachmentId: SafeIdSchema,
    originalAttachmentPath: z.string().min(1).max(500),
    originalDocumentVersion: z.number().int().min(1),
    draftStoragePath: z.string().min(1).max(500),
    actionType: z.enum(['ACTION_REQUIRED', 'FOR_INFORMATION']),
    instructionText: z.string().max(1500),
    assignedUids: z.array(SafeIdSchema).max(20),
    annotationCount: z.number().int().min(0),
    pageCount: z.number().int().min(1),
    originalHasDigitalSignature: z.boolean(),
    digitalSignatureAcknowledged: z.boolean(),
    revisionReason: z.string().min(1).max(500),
    nextVersion: z.number().int().min(1),
  }),
]);

export const TaskActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_task'),
    inboundDocId: SafeIdSchema.optional(),
    taskTitle: z.string().min(1).max(300),
    directorInstruction: z.string().min(1).max(1500),
    primaryAssigneeUid: SafeIdSchema,
    primaryAssigneeName: z.string().min(1).max(200),
    assignedToUids: z.array(SafeIdSchema).min(1).max(20),
    departmentId: SafeIdSchema,
    departmentName: z.string().min(1).max(200),
    fiscalYear: z.number().int().min(2560).max(2700),
    priority: PrioritySchema,
    dueDate: z.string().min(8).max(32),
  }),
  z.object({
    action: z.literal('transition_task'),
    taskId: SafeIdSchema,
    nextStatus: z.enum([
      'ACKNOWLEDGED',
      'IN_PROGRESS',
      'SUBMITTED',
      'REVISION_REQUIRED',
      'APPROVED',
      'CANCELLED',
    ]),
    progressPercentage: z.number().int().min(0).max(100).optional(),
    note: z.string().max(1500).optional(),
    revisionFeedback: z.string().max(1000).optional(),
    attachmentIds: z.array(SafeIdSchema).max(30).optional(),
    newDueDate: z.string().max(32).optional(),
  }),
]);

export const DriveSessionInitSchema = z.object({
  fileName: z.string().min(1).max(260),
  contentType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'application/json']),
  sizeBytes: z.number().int().min(1).max(MAX_UPLOAD_PDF_BYTES),
  fileHash: z.string().min(8).max(128),
  category: AttachmentCategorySchema,
  parentCollection: z.enum([
    'inbound_documents',
    'outbound_documents',
    'orders',
    'certificates',
    'tasks',
    'document_endorsements',
  ]),
  parentDocumentId: SafeIdSchema,
  fiscalYear: z.number().int().min(2560).max(2700),
  authorizedUids: z.array(SafeIdSchema).max(30).optional(),
}).refine(
  (val) => val.contentType !== 'application/json' || val.sizeBytes <= MAX_DRAFT_JSON_BYTES,
  { message: 'ไฟล์ร่างลายมือ JSON ต้องมีขนาดไม่เกิน 5 MiB' }
);

export async function enforceServerQuotaBeforeWrite(isCritical = false): Promise<void> {
  const db = getAdminDb();
  const dateKey = getBangkokDateKey();
  const snap = await db.collection('system_usage_daily').doc(dateKey).get();
  if (!snap.exists) return;
  const data = snap.data() as { totalApiRequests?: number };
  const total = Number(data.totalApiRequests || 0);
  const cap = 15_000; // Conservative daily API circuit breaker inside free tiers
  const pct = (total / cap) * 100;
  if (pct >= 100) {
    throw new HttpApiError(
      429,
      'QUOTA_BLOCKED_100',
      'ปริมาณคำขอรายวันถึงขีดจำกัด 100% ระบบเปิดโหมดอ่านอย่างเดียวชั่วคราวเพื่อรักษาโควตาฟรี'
    );
  }
  if (!isCritical && pct >= 95) {
    throw new HttpApiError(
      429,
      'QUOTA_RESTRICT_95',
      'ปริมาณคำขอรายวันถึงเกณฑ์ป้องกัน 95% ระบบชะลอการอัปโหลด/แก้ไขไม่เร่งด่วนชั่วคราว'
    );
  }
}

export function validateParsed<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpApiError(
      400,
      'VALIDATION_ERROR',
      issue ? `${issue.path.join('.') || 'input'}: ${issue.message}` : 'ข้อมูลที่ส่งไม่ถูกต้องตามรูปแบบ'
    );
  }
  return result.data;
}
