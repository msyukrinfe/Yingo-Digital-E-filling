import fs from 'fs';
import path from 'path';
import type { AttachmentCategory } from '../src/types/saraban';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'M.syukrinfe@gmail.com';
export const DEFAULT_PRODUCTION_FIREBASE_PROJECT_ID = 'yingo-e-filling';
export const DEFAULT_FIREBASE_DATABASE_ID = '(default)';
export const ROOT_DRIVE_FOLDER_NAME = 'YINGO E-SARABAN DIGITAL';

export const MAX_UPLOAD_PDF_BYTES = 20 * 1024 * 1024; // 20 MiB target
export const MAX_DRAFT_JSON_BYTES = 5 * 1024 * 1024; // 5 MiB draft JSON
export const DEFAULT_CHUNK_SIZE_BYTES = 2 * 1024 * 1024; // 2 MiB chunk size (< Vercel 4.5 MB limit)
export const MAX_CHUNK_REQUEST_BYTES = 3 * 1024 * 1024; // 3 MiB hard cap per chunk HTTP body
export const DOWNLOAD_STREAM_SLICE_BYTES = 3 * 1024 * 1024; // 3 MiB range slice (< Vercel 4.5 MB limit)
export const UPLOAD_SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour

export const DRIVE_SUBFOLDER_NAMES = [
  '01 หนังสือรับ',
  '02 หนังสือส่ง',
  '03 คำสั่งสถานศึกษา',
  '04 หนังสือรับรอง',
  '05 วุฒิบัตร',
  '06 เกียรติบัตร',
  '07 หนังสือฉบับเกษียน',
  '08 หลักฐานการปฏิบัติงาน',
  '09 เอกสารอื่น ๆ',
  'System Backup',
] as const;

export const CATEGORY_TO_FOLDER_NAME: Record<AttachmentCategory | 'backup', string> = {
  inbound: '01 หนังสือรับ',
  outbound: '02 หนังสือส่ง',
  orders: '03 คำสั่งสถานศึกษา',
  certificates: '04 หนังสือรับรอง',
  diplomas: '05 วุฒิบัตร',
  awards: '06 เกียรติบัตร',
  'endorsement-annotated': '07 หนังสือฉบับเกษียน',
  'task-evidence': '08 หลักฐานการปฏิบัติงาน',
  'endorsement-drafts': '09 เอกสารอื่น ๆ',
  miscellaneous: '09 เอกสารอื่น ๆ',
  backup: 'System Backup',
};

export interface ServerConfig {
  firebaseProjectId: string;
  firebaseDatabaseId: string;
  firebaseClientEmail: string;
  firebasePrivateKey: string;
  driveClientId: string;
  driveClientSecret: string;
  driveRefreshToken: string;
  driveRootFolderId: string;
  cronSecret: string;
  allowedOrigins: string[];
  isProductionRuntime: boolean;
}

function readAppletConfigFallback(): { projectId?: string; firestoreDatabaseId?: string } {
  try {
    const p = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(p)) {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        return parsed;
      }
    }
  } catch {
    // Ignore optional preview config read failure
  }
  return {};
}

export function resolveServerConfigFromEnv(
  env: Record<string, string | undefined>,
  previewFallback: { projectId?: string; firestoreDatabaseId?: string } = {}
): ServerConfig {
  const isProductionRuntime =
    env.VERCEL === '1' ||
    env.VERCEL === 'true' ||
    env.NODE_ENV === 'production';

  const serverProjectEnv = (env.FIREBASE_PROJECT_ID || '').trim();
  const viteProjectEnv = (env.VITE_FIREBASE_PROJECT_ID || '').trim();
  const firebaseProjectId =
    serverProjectEnv ||
    (isProductionRuntime
      ? viteProjectEnv || DEFAULT_PRODUCTION_FIREBASE_PROJECT_ID
      : viteProjectEnv === DEFAULT_PRODUCTION_FIREBASE_PROJECT_ID
      ? viteProjectEnv
      : previewFallback.projectId?.trim() || viteProjectEnv || DEFAULT_PRODUCTION_FIREBASE_PROJECT_ID);

  const explicitDbId = (env.FIREBASE_DATABASE_ID || env.VITE_FIREBASE_DATABASE_ID || '').trim();
  const firebaseDatabaseId =
    explicitDbId ||
    (!isProductionRuntime && previewFallback.firestoreDatabaseId
      ? previewFallback.firestoreDatabaseId.trim()
      : DEFAULT_FIREBASE_DATABASE_ID);

  const firebaseClientEmail = (env.FIREBASE_CLIENT_EMAIL || '').trim();
  const firebasePrivateKey = (env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();

  const driveClientId = (env.GOOGLE_DRIVE_CLIENT_ID || '').trim();
  const driveClientSecret = (env.GOOGLE_DRIVE_CLIENT_SECRET || '').trim();
  const driveRefreshToken = (env.GOOGLE_DRIVE_REFRESH_TOKEN || '').trim();
  const driveRootFolderId = (env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim();
  const cronSecret = (env.CRON_SECRET || '').trim();

  const allowedOrigins = (
    env.ALLOWED_ORIGINS ||
    'https://yingo-e-filling.web.app,https://yingo-e-filling.firebaseapp.com,http://localhost:3000'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    firebaseProjectId,
    firebaseDatabaseId,
    firebaseClientEmail,
    firebasePrivateKey,
    driveClientId,
    driveClientSecret,
    driveRefreshToken,
    driveRootFolderId,
    cronSecret,
    allowedOrigins,
    isProductionRuntime,
  };
}

export function getServerConfig(): ServerConfig {
  return resolveServerConfigFromEnv(process.env, readAppletConfigFallback());
}

export interface ConfigurationStatus {
  adminConfigured: boolean;
  driveConfigured: boolean;
  cronConfigured: boolean;
  rootFolderConfigured: boolean;
  missingAdminEnvVars: string[];
  missingDriveEnvVars: string[];
  firebaseProjectId: string;
  firebaseDatabaseId: string;
  isProductionRuntime: boolean;
}

export function getConfigurationStatus(): ConfigurationStatus {
  const cfg = getServerConfig();
  const missingAdminEnvVars: string[] = [];
  if (!cfg.firebaseProjectId) missingAdminEnvVars.push('FIREBASE_PROJECT_ID');
  if (!cfg.firebaseClientEmail) missingAdminEnvVars.push('FIREBASE_CLIENT_EMAIL');
  if (!cfg.firebasePrivateKey) missingAdminEnvVars.push('FIREBASE_PRIVATE_KEY');

  const missingDriveEnvVars: string[] = [];
  if (!cfg.driveClientId) missingDriveEnvVars.push('GOOGLE_DRIVE_CLIENT_ID');
  if (!cfg.driveClientSecret) missingDriveEnvVars.push('GOOGLE_DRIVE_CLIENT_SECRET');
  if (!cfg.driveRefreshToken) missingDriveEnvVars.push('GOOGLE_DRIVE_REFRESH_TOKEN');

  return {
    adminConfigured: missingAdminEnvVars.length === 0,
    driveConfigured: missingDriveEnvVars.length === 0,
    cronConfigured: Boolean(cfg.cronSecret),
    rootFolderConfigured: Boolean(cfg.driveRootFolderId),
    missingAdminEnvVars,
    missingDriveEnvVars,
    firebaseProjectId: cfg.firebaseProjectId || DEFAULT_PRODUCTION_FIREBASE_PROJECT_ID,
    firebaseDatabaseId: cfg.firebaseDatabaseId || DEFAULT_FIREBASE_DATABASE_ID,
    isProductionRuntime: cfg.isProductionRuntime,
  };
}

export function getPublicSafeConfigSummary() {
  const status = getConfigurationStatus();
  return {
    firebaseProjectId: status.firebaseProjectId,
    firebaseDatabaseId: status.firebaseDatabaseId,
    adminConfigured: status.adminConfigured,
    driveConfigured: status.driveConfigured,
    cronConfigured: status.cronConfigured,
    rootFolderConfigured: status.rootFolderConfigured,
    missingAdminEnvVars: status.missingAdminEnvVars,
    missingDriveEnvVars: status.missingDriveEnvVars,
    isProductionRuntime: status.isProductionRuntime,
  };
}

export class ConfigRequiredError extends Error {
  status = 503;
  code = 'CONFIGURATION_REQUIRED';
  missingEnvVars: string[];

  constructor(message: string, missingEnvVars: string[]) {
    super(message);
    this.missingEnvVars = missingEnvVars;
  }
}

export class HttpApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
