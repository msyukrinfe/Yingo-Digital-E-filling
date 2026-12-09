import { auth } from './firebase';

const RAW_BACKEND_BASE = (import.meta.env.VITE_BACKEND_API_URL || '').trim();

export interface BackendApiErrorPayload {
  status?: number;
  code?: string;
  message?: string;
  missingEnvVars?: string[];
}

export interface DriveQuotaReport {
  quotaAvailable: boolean;
  limitBytes: number | null;
  usageBytes: number | null;
  usageInDriveBytes: number | null;
  ownerEmail?: string;
  note?: string;
}

export interface FirebaseAdminDiagnostic {
  status: 'CONNECTED' | 'CONFIGURATION_REQUIRED' | 'PERMISSION_DENIED' | 'ERROR';
  ok: boolean;
  latencyMs: number | null;
  projectId: string;
  databaseId: string;
  firestoreReachable: boolean;
  authReachable: boolean;
  missingEnvVars: string[];
  message: string;
}

export interface GoogleDriveDiagnostic {
  status:
    | 'CONNECTED'
    | 'CONFIGURATION_REQUIRED'
    | 'OAUTH_EXPIRED_OR_INVALID'
    | 'ROOT_FOLDER_INACCESSIBLE'
    | 'ERROR';
  ok: boolean;
  latencyMs: number | null;
  scopeMode: 'drive.file' | 'drive' | 'other' | 'unknown';
  rootFolderConfigured: boolean;
  rootFolderAccessible: boolean;
  missingEnvVars: string[];
  message: string;
}

export interface DisabledActionDescriptor {
  action: string;
  label: string;
  requiredBy: 'firebase-admin' | 'google-drive';
}

export interface LiveConnectionsVerification {
  checkedAt: string;
  overallOk: boolean;
  configurationRequired: boolean;
  firebaseAdmin: FirebaseAdminDiagnostic;
  googleDrive: GoogleDriveDiagnostic;
  disabledPrivilegedActions: DisabledActionDescriptor[];
}

export interface BackendHealthResult {
  ok: boolean;
  configured: boolean;
  configurationRequired?: boolean;
  service?: string;
  runtime?: string;
  projectId?: string;
  databaseId?: string;
  adminConfigured?: boolean;
  driveConfigured?: boolean;
  cronConfigured?: boolean;
  rootFolderConfigured?: boolean;
  missingAdminEnvVars?: string[];
  missingDriveEnvVars?: string[];
  maxUploadBytes?: number;
  maxDraftBytes?: number;
  chunkSizeBytes?: number;
  downloadSliceBytes?: number;
  driveQuota?: DriveQuotaReport;
  verification?: LiveConnectionsVerification;
  disabledPrivilegedActions?: DisabledActionDescriptor[];
  checkedAt?: string;
  error?: string;
}

/**
 * Resolves the Backend API base URL:
 * - Vercel Production (same origin) and local Express / AI Studio Preview (port 3000) -> `/api`
 * - Custom origin (e.g. Cloudflare Workers Free URL) -> explicit `VITE_BACKEND_API_URL`
 */
export function resolveBackendBaseUrl(rawUrl = RAW_BACKEND_BASE): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'auto') {
    return '/api';
  }
  return trimmed.replace(/\/+$/, '') || '/api';
}

export function getBackendBaseUrl(): string {
  return resolveBackendBaseUrl(RAW_BACKEND_BASE);
}

export function buildApiUrl(subPath: string): string {
  const base = getBackendBaseUrl();
  const cleanSub = subPath.startsWith('/') ? subPath : `/${subPath}`;
  return `${base}${cleanSub}`;
}

export function isBackendConfigured(): boolean {
  const base = getBackendBaseUrl();
  return base.startsWith('/') || /^https?:\/\//i.test(base);
}

export function getBackendOrigin(): string | null {
  const base = getBackendBaseUrl();
  if (base.startsWith('/')) {
    return typeof window !== 'undefined' ? window.location.origin : null;
  }
  try {
    return new URL(base).origin;
  } catch {
    return null;
  }
}

export async function getCurrentFirebaseIdToken(forceRefresh = false): Promise<string> {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('กรุณาเข้าสู่ระบบก่อนดำเนินการ');
  }
  return user.getIdToken(forceRefresh);
}

export async function apiJsonRequest<T>(
  subPath: string,
  options: {
    method?: 'GET' | 'POST' | 'DELETE';
    body?: Record<string, unknown>;
    requireAuth?: boolean;
  } = {}
): Promise<T> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('ไม่สามารถเชื่อมต่อระบบได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต');
  }

  const headers: Record<string, string> = {};
  if (options.requireAuth !== false) {
    const idToken = await getCurrentFirebaseIdToken();
    headers.Authorization = `Bearer ${idToken}`;
  }

  const method = options.method || 'POST';
  if (method !== 'GET' && options.body !== undefined) {
    headers['Content-Type'] = 'application/json; charset=utf-8';
  }

  const resp = await fetch(buildApiUrl(subPath), {
    method,
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });

  const text = await resp.text();
  let parsed: { ok?: boolean; data?: T; error?: BackendApiErrorPayload };
  try {
    parsed = JSON.parse(text) as { ok?: boolean; data?: T; error?: BackendApiErrorPayload };
  } catch {
    throw new Error(`คำตอบจาก API ไม่ถูกต้อง (HTTP ${resp.status})`);
  }

  if (!resp.ok || parsed.ok === false) {
    const missing = parsed.error?.missingEnvVars?.length
      ? ` [${parsed.error.missingEnvVars.join(', ')}]`
      : '';
    const msg =
      parsed.error?.message ||
      `คำขอไปยัง Backend API ล้มเหลว (${parsed.error?.code || resp.status})`;
    throw new Error(`${msg}${missing}`);
  }

  return (parsed.data !== undefined ? parsed.data : (parsed as unknown as T));
}

export async function pingBackendHealth(verifyLive = false): Promise<BackendHealthResult> {
  try {
    const path = verifyLive ? '/health?verify=1' : '/health';
    const resp = await fetch(buildApiUrl(path), {
      method: 'GET',
      cache: 'no-store',
    });
    const json = (await resp.json()) as BackendHealthResult;
    return {
      ...json,
      configured: Boolean(json.configured),
    };
  } catch (err) {
    return {
      ok: false,
      configured: false,
      configurationRequired: true,
      error: err instanceof Error ? err.message : 'ไม่สามารถติดต่อ /api/health ได้',
    };
  }
}

export async function verifyBackendConnections(): Promise<LiveConnectionsVerification> {
  return apiJsonRequest('/drive/admin', {
    method: 'POST',
    body: { action: 'verify_connections' },
  });
}

export async function triggerOutboxPushDispatch(): Promise<{
  processed: number;
  sent: number;
  failed: number;
}> {
  return apiJsonRequest('/notifications', { method: 'POST', body: {} });
}

export async function triggerDriveBackup(): Promise<{
  id: string;
  fileName: string;
  driveFileId: string;
  totalRecords: number;
  sizeBytes: number;
}> {
  return apiJsonRequest('/drive/admin', {
    method: 'POST',
    body: { action: 'backup_to_drive' },
  });
}

export async function ensureDriveFoldersSetup(): Promise<{
  ok: boolean;
  rootFolder: string;
  subfolders: string[];
}> {
  return apiJsonRequest('/drive/admin', {
    method: 'POST',
    body: { action: 'ensure_folders' },
  });
}

export async function fetchBackendSystemStatus(): Promise<{
  driveQuota: DriveQuotaReport;
  usageToday: Record<string, unknown> | null;
}> {
  return apiJsonRequest('/drive/admin', {
    method: 'POST',
    body: { action: 'system_status' },
  });
}
