import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
} from 'firebase/firestore';
import { db, firebaseConfigData } from './firebase';
import {
  isBackendConfigured,
  pingBackendHealth,
  type BackendHealthResult,
  type DriveQuotaReport,
} from './backend.service';
import { getBangkokNow } from '../utils/thaiDate';
import type {
  AttachmentRecord,
  BackupRecordEntry,
  QuotaThresholdLevel,
  SystemUsageDailyRecord,
} from '../types/saraban';

export const FREE_TIER_LIMITS = {
  firestoreStorageBytes: 1024 * 1024 * 1024, // 1 GiB Spark Plan
  firestoreDailyReads: 50_000,
  firestoreDailyWrites: 20_000,
  firestoreDailyDeletes: 20_000,
  hostingStorageBytes: 10 * 1024 * 1024 * 1024, // 10 GB Spark / Vercel Bandwidth 100 GB/month
  hostingDailyTransferBytes: 360 * 1024 * 1024,
  dailyApiRequestsCap: 15_000, // Conservative daily API circuit breaker inside free tiers
  maxUploadPdfBytes: 20 * 1024 * 1024, // 20 MiB via 2 MiB Chunked Resumable Upload
  maxDraftJsonBytes: 5 * 1024 * 1024, // 5 MiB draft JSON
  uploadChunkBytes: 2 * 1024 * 1024, // 2 MiB chunk (< 4.5 MB Vercel Function body cap)
  drivePersonalReferenceBytes: 15 * 1024 * 1024 * 1024, // 15 GiB standard free Google account
} as const;

export interface QuotaEvaluation {
  percentage: number;
  level: QuotaThresholdLevel;
  label: string;
  allowsNonCriticalWrites: boolean;
  allowsAnyWrites: boolean;
}

export function evaluateQuotaThreshold(used: number, cap: number): QuotaEvaluation {
  if (cap <= 0) {
    return {
      percentage: 0,
      level: 'NORMAL',
      label: 'ปกติ',
      allowsNonCriticalWrites: true,
      allowsAnyWrites: true,
    };
  }
  const percentage = Math.min(100, Math.round((used / cap) * 100));
  if (percentage >= 100) {
    return {
      percentage,
      level: 'BLOCKED_100',
      label: 'ถึงขีดจำกัด 100% (โหมดอ่านอย่างเดียวชั่วคราว)',
      allowsNonCriticalWrites: false,
      allowsAnyWrites: false,
    };
  }
  if (percentage >= 95) {
    return {
      percentage,
      level: 'RESTRICT_95',
      label: 'เกณฑ์ป้องกัน 95% (ชะลอการอัปโหลดและเขียนใหม่)',
      allowsNonCriticalWrites: false,
      allowsAnyWrites: true,
    };
  }
  if (percentage >= 85) {
    return {
      percentage,
      level: 'WARN_85',
      label: 'เตือน 85% (ควรลดขนาดไฟล์และตรวจสอบปริมาณใช้งาน)',
      allowsNonCriticalWrites: true,
      allowsAnyWrites: true,
    };
  }
  if (percentage >= 70) {
    return {
      percentage,
      level: 'WATCH_70',
      label: 'เฝ้าระวัง 70% (แจ้งเตือนผู้ดูแลระบบ)',
      allowsNonCriticalWrites: true,
      allowsAnyWrites: true,
    };
  }
  return {
    percentage,
    level: 'NORMAL',
    label: 'ปกติ',
    allowsNonCriticalWrites: true,
    allowsAnyWrites: true,
  };
}

export interface LiveSystemResourceReport {
  checkedAt: string;
  firebaseProjectId: string;
  backendConfigured: boolean;
  backendHealth: BackendHealthResult;
  counts: {
    inbound: number;
    outbound: number;
    orders: number;
    certificates: number;
    batches: number;
    tasks: number;
    attachments: number;
    pdfAttachments: number;
    imageAttachments: number;
    endorsements: number;
    users: number;
    auditLogs: number;
    totalDocuments: number;
  };
  measuredAttachmentBytes: number;
  attachmentsSampleTruncated: boolean;
  usageToday: SystemUsageDailyRecord | null;
  apiQuotaEval: QuotaEvaluation;
  driveStorageEval: QuotaEvaluation;
  driveQuota: DriveQuotaReport | null;
  latestBackups: BackupRecordEntry[];
}

async function safeCount(colName: string): Promise<number> {
  try {
    const snap = await getCountFromServer(collection(db, colName));
    return snap.data().count;
  } catch {
    return 0;
  }
}

export async function checkWriteQuotaBeforeMutation(): Promise<{
  allowed: boolean;
  evalResult: QuotaEvaluation;
  reason?: string;
}> {
  const { dateStr } = getBangkokNow();
  try {
    const snap = await getDoc(doc(db, 'system_usage_daily', dateStr));
    if (!snap.exists()) {
      const normal = evaluateQuotaThreshold(0, FREE_TIER_LIMITS.dailyApiRequestsCap);
      return { allowed: true, evalResult: normal };
    }
    const usage = snap.data() as SystemUsageDailyRecord;
    const evalResult = evaluateQuotaThreshold(
      Number(usage.totalApiRequests || 0),
      FREE_TIER_LIMITS.dailyApiRequestsCap
    );
    if (!evalResult.allowsNonCriticalWrites) {
      return {
        allowed: false,
        evalResult,
        reason:
          'ปริมาณคำขอรายวันถึงเกณฑ์ป้องกัน Free Tier (>= 95%) ระบบหยุดรับอัปโหลดไฟล์ใหม่ชั่วคราวเพื่อป้องกันค่าใช้จ่าย (ยังคงเปิดอ่านข้อมูลได้ตามปกติ)',
      };
    }
    return { allowed: true, evalResult };
  } catch {
    // Do not block core work if metrics doc read fails or is uninitialized
    return {
      allowed: true,
      evalResult: evaluateQuotaThreshold(0, FREE_TIER_LIMITS.dailyApiRequestsCap),
    };
  }
}

export async function fetchLiveSystemResourceReport(): Promise<LiveSystemResourceReport> {
  const { dateStr } = getBangkokNow();

  const [
    backendHealth,
    inbound,
    outbound,
    orders,
    certificates,
    batches,
    tasks,
    attachmentsTotal,
    endorsements,
    users,
    auditLogs,
    attSnap,
    usageSnap,
    backupSnap,
  ] = await Promise.all([
    pingBackendHealth(),
    safeCount('inbound_documents'),
    safeCount('outbound_documents'),
    safeCount('orders'),
    safeCount('certificates'),
    safeCount('certificate_batches'),
    safeCount('tasks'),
    safeCount('attachments'),
    safeCount('document_endorsements'),
    safeCount('users'),
    safeCount('audit_logs'),
    getDocs(query(collection(db, 'attachments'), limit(500))).catch(() => null),
    getDoc(doc(db, 'system_usage_daily', dateStr)).catch(() => null),
    getDocs(query(collection(db, 'backup_records'), orderBy('createdAt', 'desc'), limit(5))).catch(
      () => null
    ),
  ]);

  let measuredAttachmentBytes = 0;
  let pdfAttachments = 0;
  let imageAttachments = 0;
  if (attSnap) {
    for (const d of attSnap.docs) {
      const att = d.data() as AttachmentRecord;
      if (att.attachmentStatus === 'READY' || att.attachmentStatus === 'VALIDATING') {
        measuredAttachmentBytes += Number(att.sizeBytes || 0);
      }
      if (att.contentType === 'application/pdf') pdfAttachments++;
      else imageAttachments++;
    }
  }

  const usageToday =
    usageSnap && usageSnap.exists() ? (usageSnap.data() as SystemUsageDailyRecord) : null;

  const latestBackups: BackupRecordEntry[] = backupSnap
    ? backupSnap.docs.map((d) => d.data() as BackupRecordEntry)
    : [];

  const apiQuotaEval = evaluateQuotaThreshold(
    Number(usageToday?.totalApiRequests || 0),
    FREE_TIER_LIMITS.dailyApiRequestsCap
  );

  const driveQuota = backendHealth.driveQuota || null;
  const driveLimit =
    driveQuota?.quotaAvailable && driveQuota.limitBytes
      ? driveQuota.limitBytes
      : FREE_TIER_LIMITS.drivePersonalReferenceBytes;
  const driveUsed =
    driveQuota?.quotaAvailable && driveQuota.usageBytes !== null
      ? driveQuota.usageBytes
      : measuredAttachmentBytes;

  const driveStorageEval = evaluateQuotaThreshold(driveUsed, driveLimit);

  return {
    checkedAt: new Date().toISOString(),
    firebaseProjectId: firebaseConfigData.projectId || 'yingo-e-filling',
    backendConfigured: isBackendConfigured(),
    backendHealth,
    counts: {
      inbound,
      outbound,
      orders,
      certificates,
      batches,
      tasks,
      attachments: attachmentsTotal,
      pdfAttachments,
      imageAttachments,
      endorsements,
      users,
      auditLogs,
      totalDocuments: inbound + outbound + orders + certificates + batches,
    },
    measuredAttachmentBytes,
    attachmentsSampleTruncated: attachmentsTotal > 500,
    usageToday,
    apiQuotaEval,
    driveStorageEval,
    driveQuota,
    latestBackups,
  };
}
