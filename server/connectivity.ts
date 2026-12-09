import {
  getConfigurationStatus,
  getServerConfig,
  ROOT_DRIVE_FOLDER_NAME,
  type ConfigurationStatus,
  type ServerConfig,
} from './config';
import { getAdminAuth, getAdminDb } from './firebase-admin';
import { getDriveAccessToken, getDriveStorageQuota } from './google-drive';

export interface DisabledActionDescriptor {
  action: string;
  label: string;
  requiredBy: 'firebase-admin' | 'google-drive';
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

export interface LiveConnectionsVerification {
  checkedAt: string;
  overallOk: boolean;
  configurationRequired: boolean;
  firebaseAdmin: FirebaseAdminDiagnostic;
  googleDrive: GoogleDriveDiagnostic;
  disabledPrivilegedActions: DisabledActionDescriptor[];
}

export function getDisabledPrivilegedActions(
  status: ConfigurationStatus
): DisabledActionDescriptor[] {
  const disabled: DisabledActionDescriptor[] = [];

  if (!status.adminConfigured) {
    disabled.push(
      {
        action: 'ALLOCATE_DOCUMENT_NUMBER',
        label: 'ออกเลขทะเบียนเอกสารแบบ Atomic ฝั่ง Server (/api/numbering)',
        requiredBy: 'firebase-admin',
      },
      {
        action: 'DIRECTOR_ENDORSEMENT_COMMIT',
        label: 'ยืนยันการเกษียนหนังสือราชการและข้อสั่งการ (/api/endorsements)',
        requiredBy: 'firebase-admin',
      },
      {
        action: 'TASK_ASSIGNMENT_WRITE',
        label: 'มอบหมายและอัปเดตสถานะงานฝั่ง Server (/api/tasks)',
        requiredBy: 'firebase-admin',
      },
      {
        action: 'ADMIN_ROLE_APPROVAL',
        label: 'อนุมัติสิทธิ์ผู้ใช้งานผ่าน Backend (/api/auth)',
        requiredBy: 'firebase-admin',
      },
      {
        action: 'WEB_PUSH_FCM',
        label: 'ส่งแจ้งเตือน Web Push ผ่าน FCM HTTP v1 (/api/notifications)',
        requiredBy: 'firebase-admin',
      }
    );
  }

  if (!status.driveConfigured) {
    disabled.push(
      {
        action: 'DRIVE_FILE_UPLOAD_DOWNLOAD',
        label: 'อัปโหลด/ดาวน์โหลดไฟล์ PDF และรูปภาพผ่าน Google Drive API v3 (/api/drive/*)',
        requiredBy: 'google-drive',
      },
      {
        action: 'DRIVE_BACKUP_SNAPSHOT',
        label: 'สร้างและจัดเก็บไฟล์สำรองข้อมูล JSON Snapshot บน Google Drive',
        requiredBy: 'google-drive',
      }
    );
  }

  return disabled;
}

export function sanitizeDiagnosticMessage(rawMessage: string, cfg: ServerConfig): string {
  let msg = String(rawMessage || '').trim();
  const secrets = [
    cfg.firebasePrivateKey,
    cfg.firebaseClientEmail,
    cfg.driveClientSecret,
    cfg.driveRefreshToken,
    cfg.cronSecret,
  ].filter((s) => s && s.length >= 6);

  for (const secret of secrets) {
    msg = msg.split(secret).join('[REDACTED]');
  }
  msg = msg.replace(/-----BEGIN[^-]*-----[\s\S]*?-----END[^-]*-----/g, '[REDACTED_KEY]');
  msg = msg.replace(/ya29\.[A-Za-z0-9._-]+/g, '[REDACTED_TOKEN]');
  msg = msg.replace(/1\/\/[A-Za-z0-9._-]+/g, '[REDACTED_REFRESH_TOKEN]');
  return msg.slice(0, 300);
}

async function pingFirebaseAdminSdk(
  status: ConfigurationStatus,
  cfg: ServerConfig
): Promise<FirebaseAdminDiagnostic> {
  if (!status.adminConfigured) {
    return {
      status: 'CONFIGURATION_REQUIRED',
      ok: false,
      latencyMs: null,
      projectId: status.firebaseProjectId,
      databaseId: status.firebaseDatabaseId,
      firestoreReachable: false,
      authReachable: false,
      missingEnvVars: status.missingAdminEnvVars,
      message: `Configuration Required: กรุณาตั้งค่า ${status.missingAdminEnvVars.join(', ')} บน Server (Vercel / Hosting)`,
    };
  }

  const startedAt = Date.now();
  let firestoreReachable = false;
  let authReachable = false;

  try {
    const db = getAdminDb();
    await db.collection('system_settings').doc('organization').get();
    firestoreReachable = true;

    const auth = getAdminAuth();
    await auth.listUsers(1);
    authReachable = true;

    return {
      status: 'CONNECTED',
      ok: true,
      latencyMs: Date.now() - startedAt,
      projectId: cfg.firebaseProjectId,
      databaseId: cfg.firebaseDatabaseId,
      firestoreReachable,
      authReachable,
      missingEnvVars: [],
      message: 'เชื่อมต่อ Firebase Admin SDK (Firestore & Auth) สำเร็จ',
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const cleanMsg = sanitizeDiagnosticMessage(rawMsg, cfg);
    const isPermDenied =
      /PERMISSION_DENIED|insufficient permissions|7 PERMISSION_DENIED/i.test(rawMsg);

    return {
      status: isPermDenied ? 'PERMISSION_DENIED' : 'ERROR',
      ok: false,
      latencyMs: Date.now() - startedAt,
      projectId: cfg.firebaseProjectId,
      databaseId: status.firebaseDatabaseId,
      firestoreReachable,
      authReachable,
      missingEnvVars: [],
      message: isPermDenied
        ? `Service Account ไม่มีสิทธิ์เข้าถึงโปรเจกต์ ${cfg.firebaseProjectId}: ${cleanMsg}`
        : `ไม่สามารถเชื่อมต่อ Firebase Admin SDK ได้: ${cleanMsg}`,
    };
  }
}

async function detectDriveScopeMode(
  accessToken: string
): Promise<'drive.file' | 'drive' | 'other' | 'unknown'> {
  try {
    const resp = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (!resp.ok) return 'unknown';
    const json = (await resp.json()) as { scope?: string };
    const scopes = String(json.scope || '')
      .split(/\s+/)
      .filter(Boolean);
    if (scopes.includes('https://www.googleapis.com/auth/drive.file')) return 'drive.file';
    if (scopes.includes('https://www.googleapis.com/auth/drive')) return 'drive';
    if (scopes.length > 0) return 'other';
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

async function pingGoogleDriveApi(
  status: ConfigurationStatus,
  cfg: ServerConfig
): Promise<GoogleDriveDiagnostic> {
  if (!status.driveConfigured) {
    return {
      status: 'CONFIGURATION_REQUIRED',
      ok: false,
      latencyMs: null,
      scopeMode: 'unknown',
      rootFolderConfigured: status.rootFolderConfigured,
      rootFolderAccessible: false,
      missingEnvVars: status.missingDriveEnvVars,
      message: `Configuration Required: กรุณาตั้งค่า ${status.missingDriveEnvVars.join(', ')} บน Server (Vercel / Hosting)`,
    };
  }

  const startedAt = Date.now();
  try {
    const accessToken = await getDriveAccessToken();
    const [scopeMode, aboutResp] = await Promise.all([
      detectDriveScopeMode(accessToken),
      fetch('https://www.googleapis.com/drive/v3/about?fields=storageQuota', {
        headers: { Authorization: `Bearer ${accessToken}` },
      }),
    ]);

    if (!aboutResp.ok) {
      return {
        status: 'ERROR',
        ok: false,
        latencyMs: Date.now() - startedAt,
        scopeMode,
        rootFolderConfigured: status.rootFolderConfigured,
        rootFolderAccessible: false,
        missingEnvVars: [],
        message: `Google Drive API ตอบกลับสถานะ HTTP ${aboutResp.status}`,
      };
    }

    let rootFolderAccessible = false;
    if (cfg.driveRootFolderId) {
      const folderResp = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
          cfg.driveRootFolderId
        )}?fields=id,name,mimeType,trashed`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (folderResp.ok) {
        const meta = (await folderResp.json()) as { mimeType?: string; trashed?: boolean };
        rootFolderAccessible =
          meta.mimeType === 'application/vnd.google-apps.folder' && !meta.trashed;
      }
      if (!rootFolderAccessible) {
        return {
          status: 'ROOT_FOLDER_INACCESSIBLE',
          ok: false,
          latencyMs: Date.now() - startedAt,
          scopeMode,
          rootFolderConfigured: true,
          rootFolderAccessible: false,
          missingEnvVars: [],
          message:
            scopeMode === 'drive.file'
              ? 'OAuth Token ใช้งานได้ แต่ไม่สามารถเข้าถึง GOOGLE_DRIVE_ROOT_FOLDER_ID ที่ระบุภายใต้ scope drive.file (กรุณารัน npm run setup:drive เพื่อสร้างหรืออนุญาตโฟลเดอร์ด้วย OAuth App เดียวกัน)'
              : 'ไม่พบหรือไม่มีสิทธิ์เข้าถึง GOOGLE_DRIVE_ROOT_FOLDER_ID ที่ระบุ',
        };
      }
    } else {
      const q = `'root' in parents and mimeType = 'application/vnd.google-apps.folder' and name = '${ROOT_DRIVE_FOLDER_NAME}' and trashed = false`;
      const searchUrl = new URL('https://www.googleapis.com/drive/v3/files');
      searchUrl.searchParams.set('q', q);
      searchUrl.searchParams.set('fields', 'files(id,name)');
      searchUrl.searchParams.set('pageSize', '1');
      const sResp = await fetch(searchUrl.toString(), {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (sResp.ok) {
        const sJson = (await sResp.json()) as { files?: Array<{ id: string }> };
        rootFolderAccessible = Boolean(sJson.files && sJson.files.length > 0);
      }
    }

    return {
      status: 'CONNECTED',
      ok: true,
      latencyMs: Date.now() - startedAt,
      scopeMode,
      rootFolderConfigured: status.rootFolderConfigured,
      rootFolderAccessible,
      missingEnvVars: [],
      message: rootFolderAccessible
        ? `เชื่อมต่อ Google Drive API v3 สำเร็จ (${scopeMode}) และเข้าถึงโฟลเดอร์หลักได้`
        : `เชื่อมต่อ Google Drive API v3 สำเร็จ (${scopeMode}) — พร้อมสร้างโฟลเดอร์หลักอัตโนมัติหรือตั้งค่าผ่าน npm run setup:drive`,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const cleanMsg = sanitizeDiagnosticMessage(rawMsg, cfg);
    const isOAuthError = /DRIVE_OAUTH_FAILED|invalid_grant|expired|revoked|unauthorized_client/i.test(
      rawMsg
    );

    return {
      status: isOAuthError ? 'OAUTH_EXPIRED_OR_INVALID' : 'ERROR',
      ok: false,
      latencyMs: Date.now() - startedAt,
      scopeMode: 'unknown',
      rootFolderConfigured: status.rootFolderConfigured,
      rootFolderAccessible: false,
      missingEnvVars: [],
      message: isOAuthError
        ? `Google OAuth Refresh Token หมดอายุหรือไม่ถูกต้อง (หากอยู่โหมด External Testing จะหมดอายุทุก 7 วัน): ${cleanMsg}`
        : `ไม่สามารถเชื่อมต่อ Google Drive API v3 ได้: ${cleanMsg}`,
    };
  }
}

/**
 * Performs status-only verification for Firebase Admin SDK and Google Drive API v3.
 * Never returns credentials, private keys, client secrets, refresh tokens, or access tokens.
 */
export async function verifySystemConnections(options: {
  runLivePing?: boolean;
  includeOwnerEmail?: boolean;
} = {}): Promise<{
  verification: LiveConnectionsVerification;
  driveQuota: Awaited<ReturnType<typeof getDriveStorageQuota>>;
}> {
  const status = getConfigurationStatus();
  const cfg = getServerConfig();
  const disabledPrivilegedActions = getDisabledPrivilegedActions(status);

  if (!options.runLivePing) {
    const firebaseAdmin: FirebaseAdminDiagnostic = status.adminConfigured
      ? {
          status: 'CONNECTED',
          ok: true,
          latencyMs: null,
          projectId: status.firebaseProjectId,
          databaseId: status.firebaseDatabaseId,
          firestoreReachable: true,
          authReachable: true,
          missingEnvVars: [],
          message: 'ตั้งค่า Environment Variables ของ Firebase Admin SDK ครบถ้วนแล้ว',
        }
      : {
          status: 'CONFIGURATION_REQUIRED',
          ok: false,
          latencyMs: null,
          projectId: status.firebaseProjectId,
          databaseId: status.firebaseDatabaseId,
          firestoreReachable: false,
          authReachable: false,
          missingEnvVars: status.missingAdminEnvVars,
          message: `Configuration Required: กรุณาตั้งค่า ${status.missingAdminEnvVars.join(', ')} บน Server`,
        };

    const googleDrive: GoogleDriveDiagnostic = status.driveConfigured
      ? {
          status: 'CONNECTED',
          ok: true,
          latencyMs: null,
          scopeMode: 'unknown',
          rootFolderConfigured: status.rootFolderConfigured,
          rootFolderAccessible: true,
          missingEnvVars: [],
          message: 'ตั้งค่า Environment Variables ของ Google Drive API v3 ครบถ้วนแล้ว',
        }
      : {
          status: 'CONFIGURATION_REQUIRED',
          ok: false,
          latencyMs: null,
          scopeMode: 'unknown',
          rootFolderConfigured: status.rootFolderConfigured,
          rootFolderAccessible: false,
          missingEnvVars: status.missingDriveEnvVars,
          message: `Configuration Required: กรุณาตั้งค่า ${status.missingDriveEnvVars.join(', ')} บน Server`,
        };

    const rawQuota = status.driveConfigured
      ? await getDriveStorageQuota()
      : {
          quotaAvailable: false,
          limitBytes: null,
          usageBytes: null,
          usageInDriveBytes: null,
          note: `Configuration Required: ${status.missingDriveEnvVars.join(', ')}`,
        };

    const driveQuota = options.includeOwnerEmail
      ? rawQuota
      : { ...rawQuota, ownerEmail: undefined };

    return {
      verification: {
        checkedAt: new Date().toISOString(),
        overallOk: status.adminConfigured && status.driveConfigured,
        configurationRequired: !status.adminConfigured || !status.driveConfigured,
        firebaseAdmin,
        googleDrive,
        disabledPrivilegedActions,
      },
      driveQuota,
    };
  }

  const [firebaseAdmin, googleDrive, rawQuota] = await Promise.all([
    pingFirebaseAdminSdk(status, cfg),
    pingGoogleDriveApi(status, cfg),
    status.driveConfigured
      ? getDriveStorageQuota()
      : Promise.resolve({
          quotaAvailable: false,
          limitBytes: null,
          usageBytes: null,
          usageInDriveBytes: null,
          note: `Configuration Required: ${status.missingDriveEnvVars.join(', ')}`,
        }),
  ]);

  const driveQuota = options.includeOwnerEmail
    ? rawQuota
    : { ...rawQuota, ownerEmail: undefined };

  return {
    verification: {
      checkedAt: new Date().toISOString(),
      overallOk: firebaseAdmin.ok && googleDrive.ok,
      configurationRequired: !status.adminConfigured || !status.driveConfigured,
      firebaseAdmin,
      googleDrive,
      disabledPrivilegedActions,
    },
    driveQuota,
  };
}
