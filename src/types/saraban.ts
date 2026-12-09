export type UserRole = 'SYSTEM_ADMIN' | 'DIRECTOR' | 'SARABAN_OFFICER' | 'STAFF';

export type AccountStatus = 'PENDING_APPROVAL' | 'ACTIVE' | 'REJECTED' | 'SUSPENDED';

export type WorkStatus = 'ACTIVE' | 'ON_LEAVE' | 'TRANSFERRED' | 'INACTIVE';

export type PriorityLevel = 'NORMAL' | 'URGENT' | 'VERY_URGENT' | 'MOST_URGENT';

export type InboundStatus =
  | 'DRAFT'
  | 'REGISTERED'
  | 'PROPOSED'
  | 'DIRECTED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';

export type OutboundStatus =
  | 'RESERVED'
  | 'ATTACHED'
  | 'VERIFIED'
  | 'DISPATCHED'
  | 'CANCELLED';

export type OrderStatus =
  | 'RESERVED'
  | 'ATTACHED'
  | 'VERIFIED'
  | 'ARCHIVED'
  | 'CANCELLED';

export type CertificateStatus =
  | 'RESERVED'
  | 'ATTACHED'
  | 'VERIFIED'
  | 'CANCELLED';

export type DiplomaAwardCategory = 'DIPLOMA' | 'AWARD';

export type TaskStatus =
  | 'ASSIGNED'
  | 'ACKNOWLEDGED'
  | 'IN_PROGRESS'
  | 'SUBMITTED'
  | 'REVISION_REQUIRED'
  | 'APPROVED'
  | 'CANCELLED';

export type NumberingSeries =
  | 'INBOUND'
  | 'OUTBOUND'
  | 'ORDER'
  | 'CERTIFICATE'
  | 'DIPLOMA'
  | 'AWARD';

export type ResetCycle = 'CALENDAR_YEAR' | 'FISCAL_YEAR' | 'NEVER';

export type AttachmentCategory =
  | 'inbound'
  | 'outbound'
  | 'orders'
  | 'certificates'
  | 'diplomas'
  | 'awards'
  | 'task-evidence'
  | 'endorsement-annotated'
  | 'endorsement-drafts'
  | 'miscellaneous';

export interface NotificationPrefs {
  inApp: boolean;
  webPush: boolean;
}

export interface UserProfile {
  uid: string;
  email: string;
  prefix?: string;
  firstName: string;
  lastName: string;
  displayName: string;
  position: string;
  departmentId: string;
  departmentName?: string;
  phone?: string;
  roles: UserRole[];
  accountStatus: AccountStatus;
  workStatus?: WorkStatus;
  approvedBy?: string;
  approvedAt?: string;
  rejectionReason?: string;
  notificationPrefs?: NotificationPrefs;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface StaffProfile {
  staffId: string;
  uid: string;
  prefix?: string;
  firstName: string;
  lastName: string;
  displayName: string;
  position: string;
  departmentId: string;
  departmentName?: string;
  email: string;
  phone?: string;
  workStatus: WorkStatus;
  roles: UserRole[];
  accountStatus: AccountStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface FiscalYear {
  id: string;
  yearBE: number;
  yearAD: number;
  startDate: string;
  endDate: string;
  status: 'OPEN' | 'CLOSED';
  isDefault: boolean;
  allowBackdatedEdit: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface NumberingPolicy {
  id: string;
  series: NumberingSeries;
  prefix: string;
  suffix?: string;
  formatTemplate: string;
  resetCycle: ResetCycle;
  startingNumber: number;
  padding: number;
  allowManual: boolean;
  isReadyForProduction: boolean;
  updatedAt: unknown;
}

export interface NumberCounter {
  id: string;
  series: NumberingSeries;
  numberingPeriodId: string;
  numberingYear: number;
  currentValue: number;
  updatedAt: unknown;
}

export interface NumberRegistryEntry {
  id: string;
  series: NumberingSeries;
  numberingPeriodId: string;
  sequenceNumber: number;
  formattedNumber: string;
  documentId: string;
  ownerUid: string;
  allocationType: 'AUTO' | 'MANUAL' | 'BATCH';
  status: 'ALLOCATED' | 'CANCELLED';
  cancelReason?: string;
  createdAt: unknown;
}

export interface InboundDocument {
  id: string;
  registerNumber: string;
  sequenceNumber: number;
  sourceDocNumber: string;
  documentDate: string;
  receivedDate: string;
  senderOrg: string;
  recipientName?: string;
  subject: string;
  priority: PriorityLevel;
  channel?: string;
  documentType?: string;
  fiscalYear: number;
  calendarYear: number;
  numberingYear: number;
  numberingPeriodId: string;
  departmentId: string;
  departmentName?: string;
  ownerUid: string;
  assignedUids: string[];
  authorizedUids: string[];
  status: InboundStatus;
  actionType?: 'ACTION_REQUIRED' | 'FOR_INFORMATION';
  directorInstruction?: string;
  directedByUid?: string;
  directedAt?: unknown;
  dueDate?: string;
  remarks?: string;
  attachmentId?: string;
  attachmentPath?: string;
  attachmentName?: string;
  fileVersion?: number;
  latestEndorsementId?: string;
  annotatedAttachmentId?: string;
  annotatedAttachmentPath?: string;
  annotatedAttachmentName?: string;
  endorsementVersion?: number;
  supportingAttachmentIds?: string[];
  relatedOutboundId?: string;
  cancelReason?: string;
  cancelledAt?: unknown;
  cancelledByUid?: string;
  createdAt: unknown;
  createdBy: string;
  updatedAt: unknown;
  updatedBy: string;
  version: number;
}

export interface OutboundDocument {
  id: string;
  registerNumber: string;
  officialDocNumber: string;
  sequenceNumber: number;
  documentDate: string;
  subject: string;
  from: string;
  to: string;
  requesterName: string;
  ownerUid: string;
  authorizedUids: string[];
  departmentId: string;
  departmentName?: string;
  fiscalYear: number;
  calendarYear: number;
  numberingYear: number;
  numberingPeriodId: string;
  status: OutboundStatus;
  attachmentId?: string;
  attachmentPath?: string;
  attachmentName?: string;
  fileVersion?: number;
  relatedInboundId?: string;
  dispatchChannel?: string;
  dispatchedDate?: string;
  dispatchEvidence?: string;
  remarks?: string;
  cancelReason?: string;
  cancelledAt?: unknown;
  cancelledByUid?: string;
  createdAt: unknown;
  createdBy: string;
  updatedAt: unknown;
  updatedBy: string;
  version: number;
}

export interface OrderDocument {
  id: string;
  orderNumber: string;
  sequenceNumber: number;
  orderDate: string;
  title: string;
  requesterName: string;
  ownerUid: string;
  authorizedUids: string[];
  departmentId: string;
  departmentName?: string;
  fiscalYear: number;
  calendarYear: number;
  numberingYear: number;
  numberingPeriodId: string;
  status: OrderStatus;
  attachmentId?: string;
  attachmentPath?: string;
  attachmentName?: string;
  fileVersion?: number;
  amendsOrderId?: string;
  remarks?: string;
  cancelReason?: string;
  cancelledAt?: unknown;
  cancelledByUid?: string;
  createdAt: unknown;
  createdBy: string;
  updatedAt: unknown;
  updatedBy: string;
  version: number;
}

export interface CertificateDocument {
  id: string;
  certificateNumber: string;
  sequenceNumber: number;
  certificateType: string;
  recipientName: string;
  purpose: string;
  operatorName: string;
  signerName: string;
  documentDate: string;
  ownerUid: string;
  departmentId: string;
  departmentName?: string;
  fiscalYear: number;
  calendarYear: number;
  numberingYear: number;
  numberingPeriodId: string;
  status: CertificateStatus;
  attachmentId?: string;
  attachmentPath?: string;
  attachmentName?: string;
  fileVersion?: number;
  remarks?: string;
  cancelReason?: string;
  cancelledAt?: unknown;
  cancelledByUid?: string;
  createdAt: unknown;
  createdBy: string;
  updatedAt: unknown;
  updatedBy: string;
  version: number;
}

export interface CertificateBatch {
  id: string;
  category: DiplomaAwardCategory;
  projectName: string;
  courseName?: string;
  recipientGroup?: string;
  quantity: number;
  startNumber: number;
  endNumber: number;
  startFormatted: string;
  endFormatted: string;
  issuedDate: string;
  requestId: string;
  ownerUid: string;
  requesterName?: string;
  departmentId: string;
  departmentName?: string;
  fiscalYear: number;
  calendarYear: number;
  numberingYear: number;
  numberingPeriodId: string;
  materializedCount: number;
  status: 'ALLOCATED' | 'PARTIAL_ITEMS' | 'COMPLETED' | 'CANCELLED';
  cancelReason?: string;
  createdAt: unknown;
  createdBy: string;
  updatedAt: unknown;
  updatedBy: string;
}

export interface CertificateItem {
  id: string;
  batchId: string;
  category: DiplomaAwardCategory;
  sequenceNumber: number;
  formattedNumber: string;
  recipientName: string;
  projectName?: string;
  courseName?: string;
  issuedDate: string;
  ownerUid: string;
  departmentId: string;
  fiscalYear: number;
  numberingYear: number;
  status: 'ISSUED' | 'CANCELLED';
  cancelReason?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface TaskItem {
  id: string;
  relatedInboundId?: string;
  relatedInboundNumber?: string;
  taskTitle: string;
  directorInstruction: string;
  assignedByUid: string;
  assignedByName?: string;
  ownerUid: string;
  primaryAssigneeUid: string;
  primaryAssigneeName?: string;
  assignedToUids: string[];
  departmentId: string;
  departmentName?: string;
  fiscalYear: number;
  priority: PriorityLevel;
  assignedAt: unknown;
  acknowledgedAt?: unknown;
  dueDate: string;
  progressPercentage: number;
  taskStatus: TaskStatus;
  latestReport?: string;
  attachmentIds: string[];
  approvedBy?: string;
  approvedAt?: unknown;
  revisionFeedback?: string;
  cancelReason?: string;
  createdAt: unknown;
  updatedAt: unknown;
  version: number;
}

export interface TaskUpdateEntry {
  id: string;
  taskId: string;
  actorUid: string;
  actorName: string;
  taskParticipantUids: string[];
  action: string;
  fromStatus?: string;
  toStatus: string;
  progressPercentage?: number;
  note?: string;
  attachmentId?: string;
  createdAt: unknown;
}

export interface AttachmentRecord {
  attachmentId: string;
  parentDocumentId: string;
  parentDocumentType: AttachmentCategory;
  originalFileName: string;
  storagePath: string;
  storageProvider?: 'GOOGLE_DRIVE';
  driveFileId?: string;
  driveFolderId?: string;
  fileHash?: string;
  contentType: 'application/pdf' | 'image/jpeg' | 'image/png';
  sizeBytes: number;
  version: number;
  fiscalYear: number;
  uploadedByUid: string;
  authorizedUids: string[];
  uploadedAt: unknown;
  checksum?: string;
  validationStatus?: 'VALIDATED_CLIENT_MIME' | 'BACKEND_SCAN_PENDING' | 'VERIFIED';
  attachmentStatus: 'PENDING_UPLOAD' | 'UPLOADING' | 'VALIDATING' | 'READY' | 'FAILED' | 'QUARANTINED';
}

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  eventType: string;
  title: string;
  message: string;
  targetRoute?: string;
  isRead: boolean;
  readAt?: unknown;
  createdAt: unknown;
}

export interface AuditLogRecord {
  eventId: string;
  actorUid: string;
  actorNameSnapshot: string;
  action: string;
  resourceType: string;
  resourceId: string;
  requestId?: string;
  changeSummary: string;
  reason?: string;
  timestamp: unknown;
}

export interface SystemSettingRecord {
  id: string;
  organizationName: string;
  shortName: string;
  officialCode: string;
  address?: string;
  contactInfo?: string;
  certificateTypes?: string[];
  updatedAt: unknown;
}

export type QuotaThresholdLevel =
  | 'NORMAL'
  | 'WATCH_70'
  | 'WARN_85'
  | 'RESTRICT_95'
  | 'BLOCKED_100';

export interface SystemUsageDailyRecord {
  id: string;
  date: string;
  totalApiRequests: number;
  uploads: number;
  downloads: number;
  transactions: number;
  pushDispatches: number;
  backups: number;
  updatedAt?: unknown;
}

export interface BackupRecordEntry {
  id: string;
  fileName: string;
  driveFileId: string;
  driveFolderId: string;
  sizeBytes: number;
  totalRecords: number;
  status: 'SUCCESS' | 'FAILED';
  triggeredByUid: string;
  triggeredByName: string;
  createdAt: unknown;
}
