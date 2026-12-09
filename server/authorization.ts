import { FieldValue } from 'firebase-admin/firestore';
import { BOOTSTRAPPED_ADMIN_EMAIL, HttpApiError } from './config';
import { getAdminAuth, getAdminDb } from './firebase-admin';
import { getHeader, type ApiRequest } from './http';
import type { AccountStatus, UserRole } from '../src/types/saraban';

export interface VerifiedCaller {
  uid: string;
  email: string;
  displayName: string;
  roles: UserRole[];
  accountStatus: AccountStatus;
  departmentId: string;
  departmentName: string;
  isAdmin: boolean;
  isDirector: boolean;
  isSaraban: boolean;
}

export async function requireAuthenticatedUser(req: ApiRequest): Promise<VerifiedCaller> {
  const authHeader = getHeader(req, 'authorization');
  if (!authHeader.startsWith('Bearer ')) {
    throw new HttpApiError(401, 'MISSING_TOKEN', 'ไม่พบ Bearer Token สำหรับยืนยันตัวตน');
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    throw new HttpApiError(401, 'EMPTY_TOKEN', 'Token ยืนยันตัวตนไม่ถูกต้อง');
  }

  let decoded;
  try {
    // Enforce revocation check (checkRevoked = true) per security specification
    decoded = await getAdminAuth().verifyIdToken(idToken, true);
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code.includes('revoked')) {
      throw new HttpApiError(401, 'TOKEN_REVOKED', 'เซสชันถูกเพิกถอนแล้ว กรุณาเข้าสู่ระบบใหม่');
    }
    throw new HttpApiError(401, 'INVALID_TOKEN', 'โทเคนยืนยันตัวตนไม่ถูกต้องหรือหมดอายุ');
  }

  if (decoded.email_verified !== true) {
    throw new HttpApiError(403, 'EMAIL_NOT_VERIFIED', 'บัญชีนี้ยังไม่ได้ยืนยันอีเมล');
  }

  const db = getAdminDb();
  const userSnap = await db.collection('users').doc(decoded.uid).get();
  const isBootstrap =
    (decoded.email || '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

  if (!userSnap.exists) {
    if (!isBootstrap) {
      throw new HttpApiError(403, 'USER_PROFILE_NOT_FOUND', 'ไม่พบข้อมูลโปรไฟล์ผู้ใช้งานในระบบ');
    }
    return {
      uid: decoded.uid,
      email: decoded.email || BOOTSTRAPPED_ADMIN_EMAIL,
      displayName: decoded.name || 'ผู้ดูแลระบบ สกร.ยี่งอ',
      roles: ['SYSTEM_ADMIN', 'DIRECTOR', 'SARABAN_OFFICER', 'STAFF'],
      accountStatus: 'ACTIVE',
      departmentId: 'dept_admin',
      departmentName: 'งานบริหารทั่วไป',
      isAdmin: true,
      isDirector: true,
      isSaraban: true,
    };
  }

  const data = userSnap.data() as {
    displayName?: string;
    email?: string;
    roles?: UserRole[];
    accountStatus?: AccountStatus;
    departmentId?: string;
    departmentName?: string;
  };

  const accountStatus: AccountStatus = isBootstrap
    ? 'ACTIVE'
    : (data.accountStatus || 'PENDING_APPROVAL');

  if (accountStatus !== 'ACTIVE') {
    throw new HttpApiError(
      403,
      'ACCOUNT_NOT_ACTIVE',
      `บัญชีผู้ใช้งานอยู่ในสถานะ ${accountStatus} ไม่ได้รับอนุญาตให้ดำเนินการ`
    );
  }

  const roles: UserRole[] = isBootstrap
    ? ['SYSTEM_ADMIN', 'DIRECTOR', 'SARABAN_OFFICER', 'STAFF']
    : Array.isArray(data.roles)
    ? data.roles
    : ['STAFF'];

  return {
    uid: decoded.uid,
    email: decoded.email || data.email || '',
    displayName: data.displayName || decoded.name || decoded.email || decoded.uid,
    roles,
    accountStatus,
    departmentId: data.departmentId || 'dept_admin',
    departmentName: data.departmentName || 'งานบริหารทั่วไป',
    isAdmin: roles.includes('SYSTEM_ADMIN'),
    isDirector: roles.includes('DIRECTOR'),
    isSaraban: roles.includes('SARABAN_OFFICER'),
  };
}

export function assertHasAnyRole(caller: VerifiedCaller, allowed: UserRole[]): void {
  if (caller.isAdmin) return;
  const ok = allowed.some((r) => caller.roles.includes(r));
  if (!ok) {
    throw new HttpApiError(403, 'FORBIDDEN_ROLE', 'คุณไม่มีบทบาทที่ได้รับอนุญาตสำหรับธุรกรรมนี้');
  }
}

export function assertCanAccessDocument(
  caller: VerifiedCaller,
  docData: {
    ownerUid?: string;
    uploadedByUid?: string;
    createdByUid?: string;
    primaryAssigneeUid?: string;
    assignedUids?: string[];
    assignedToUids?: string[];
    authorizedUids?: string[];
  }
): void {
  if (caller.isAdmin || caller.isDirector || caller.isSaraban) return;
  if (docData.ownerUid === caller.uid) return;
  if (docData.uploadedByUid === caller.uid) return;
  if (docData.createdByUid === caller.uid) return;
  if (docData.primaryAssigneeUid === caller.uid) return;
  if (Array.isArray(docData.assignedUids) && docData.assignedUids.includes(caller.uid)) return;
  if (Array.isArray(docData.assignedToUids) && docData.assignedToUids.includes(caller.uid)) return;
  if (Array.isArray(docData.authorizedUids) && docData.authorizedUids.includes(caller.uid)) return;

  throw new HttpApiError(403, 'FORBIDDEN_RESOURCE', 'คุณไม่มีสิทธิ์เข้าถึงเอกสารหรือไฟล์นี้');
}

export function getBangkokDateKey(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

export async function recordServerUsageMetric(
  field: 'uploads' | 'downloads' | 'transactions' | 'pushDispatches' | 'backups'
): Promise<void> {
  try {
    const db = getAdminDb();
    const dateKey = getBangkokDateKey();
    await db
      .collection('system_usage_daily')
      .doc(dateKey)
      .set(
        {
          id: dateKey,
          date: dateKey,
          totalApiRequests: FieldValue.increment(1),
          [field]: FieldValue.increment(1),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
  } catch {
    // Best-effort telemetry; never abort primary transaction
  }
}

export function serverId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}
