import {
  CATEGORY_TO_FOLDER_NAME,
  ConfigRequiredError,
  DRIVE_SUBFOLDER_NAMES,
  getConfigurationStatus,
  getServerConfig,
  HttpApiError,
  ROOT_DRIVE_FOLDER_NAME,
} from './config';
import type { AttachmentCategory } from '../src/types/saraban';

interface CachedAccessToken {
  token: string;
  expiresAtMs: number;
}

let cachedToken: CachedAccessToken | null = null;
const folderCache = new Map<string, string>();

function ensureDriveConfig() {
  const status = getConfigurationStatus();
  if (!status.driveConfigured) {
    throw new ConfigRequiredError(
      `ยังไม่ได้ตั้งค่า Environment Variables สำหรับ Google Drive API OAuth 2.0 (${status.missingDriveEnvVars.join(', ')})`,
      status.missingDriveEnvVars
    );
  }
  return getServerConfig();
}

export async function getDriveAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAtMs - 60_000) {
    return cachedToken.token;
  }

  const cfg = ensureDriveConfig();
  const params = new URLSearchParams({
    client_id: cfg.driveClientId,
    client_secret: cfg.driveClientSecret,
    refresh_token: cfg.driveRefreshToken,
    grant_type: 'refresh_token',
  });

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });

  const json = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };

  if (!resp.ok || !json.access_token) {
    throw new HttpApiError(
      502,
      'DRIVE_OAUTH_FAILED',
      `ไม่สามารถขอ Access Token จาก Google OAuth 2.0 ได้: ${json.error_description || json.error || resp.status}`
    );
  }

  cachedToken = {
    token: json.access_token,
    expiresAtMs: Date.now() + Number(json.expires_in || 3500) * 1000,
  };
  return cachedToken.token;
}

function escapeDriveQueryLiteral(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function findOrCreatePrivateFolder(
  accessToken: string,
  name: string,
  parentId?: string
): Promise<string> {
  const cacheKey = `${parentId || 'root'}::${name}`;
  const hit = folderCache.get(cacheKey);
  if (hit) return hit;

  const parentClause = parentId
    ? `'${escapeDriveQueryLiteral(parentId)}' in parents and `
    : "'root' in parents and ";
  const q = `${parentClause}mimeType = 'application/vnd.google-apps.folder' and name = '${escapeDriveQueryLiteral(
    name
  )}' and trashed = false`;

  const searchUrl = new URL('https://www.googleapis.com/drive/v3/files');
  searchUrl.searchParams.set('q', q);
  searchUrl.searchParams.set('fields', 'files(id,name)');
  searchUrl.searchParams.set('pageSize', '1');

  const searchResp = await fetch(searchUrl.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (searchResp.ok) {
    const searchJson = (await searchResp.json()) as { files?: Array<{ id: string }> };
    if (searchJson.files && searchJson.files.length > 0) {
      const existingId = searchJson.files[0].id;
      folderCache.set(cacheKey, existingId);
      return existingId;
    }
  }

  const createResp = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });

  if (!createResp.ok) {
    const errText = await createResp.text();
    throw new HttpApiError(502, 'DRIVE_FOLDER_ERROR', `สร้างโฟลเดอร์ Google Drive "${name}" ไม่สำเร็จ: ${errText}`);
  }

  const created = (await createResp.json()) as { id: string };
  folderCache.set(cacheKey, created.id);
  return created.id;
}

export async function ensureRootAndStandardFolders(): Promise<{
  rootFolderId: string;
  subfolders: Record<string, string>;
}> {
  const cfg = ensureDriveConfig();
  const accessToken = await getDriveAccessToken();

  const rootFolderId = cfg.driveRootFolderId
    ? cfg.driveRootFolderId
    : await findOrCreatePrivateFolder(accessToken, ROOT_DRIVE_FOLDER_NAME);

  const subfolders: Record<string, string> = {};
  for (const name of DRIVE_SUBFOLDER_NAMES) {
    subfolders[name] = await findOrCreatePrivateFolder(accessToken, name, rootFolderId);
  }

  return { rootFolderId, subfolders };
}

/**
 * Resolves strict hierarchical private storage path:
 * Root (YINGO E-SARABAN DIGITAL) -> Category (01..09 / System Backup) -> ปีงบประมาณ พ.ศ. {fy} -> {documentId}
 */
export async function resolveDocumentTargetFolderId(params: {
  category: AttachmentCategory | 'backup';
  fiscalYear?: number;
  parentDocumentId?: string;
}): Promise<string> {
  const cfg = ensureDriveConfig();
  const accessToken = await getDriveAccessToken();

  const rootFolderId = cfg.driveRootFolderId
    ? cfg.driveRootFolderId
    : await findOrCreatePrivateFolder(accessToken, ROOT_DRIVE_FOLDER_NAME);

  const categoryName = CATEGORY_TO_FOLDER_NAME[params.category] || '09 เอกสารอื่น ๆ';
  let currentParentId = await findOrCreatePrivateFolder(accessToken, categoryName, rootFolderId);

  if (params.fiscalYear) {
    currentParentId = await findOrCreatePrivateFolder(
      accessToken,
      `ปีงบประมาณ พ.ศ. ${params.fiscalYear}`,
      currentParentId
    );
  }

  if (params.parentDocumentId) {
    currentParentId = await findOrCreatePrivateFolder(
      accessToken,
      params.parentDocumentId,
      currentParentId
    );
  }

  return currentParentId;
}

export async function initiateDriveResumableSession(params: {
  folderId: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}): Promise<string> {
  const accessToken = await getDriveAccessToken();

  const initResp = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,parents',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=utf-8',
        'X-Upload-Content-Type': params.contentType,
        'X-Upload-Content-Length': String(params.sizeBytes),
      },
      body: JSON.stringify({
        name: params.fileName,
        parents: [params.folderId],
        mimeType: params.contentType,
      }),
    }
  );

  if (!initResp.ok) {
    const errText = await initResp.text();
    throw new HttpApiError(
      502,
      'DRIVE_SESSION_INIT_FAILED',
      `ไม่สามารถเริ่ม Resumable Upload Session บน Google Drive ได้: ${errText}`
    );
  }

  const location = initResp.headers.get('location');
  if (!location) {
    throw new HttpApiError(502, 'DRIVE_MISSING_LOCATION', 'Google Drive ไม่ส่ง Location URL สำหรับ Resumable Upload');
  }

  return location;
}

export interface DriveChunkResult {
  completed: boolean;
  rangeHeader?: string;
  driveFile?: {
    id: string;
    name: string;
    mimeType: string;
    size?: string;
    parents?: string[];
  };
}

export async function uploadDriveResumableChunk(params: {
  driveSessionUri: string;
  chunkBuffer: Buffer;
  startByte: number;
  endByte: number;
  totalBytes: number;
}): Promise<DriveChunkResult> {
  const accessToken = await getDriveAccessToken();

  const resp = await fetch(params.driveSessionUri, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Length': String(params.chunkBuffer.byteLength),
      'Content-Range': `bytes ${params.startByte}-${params.endByte}/${params.totalBytes}`,
    },
    body: new Uint8Array(params.chunkBuffer),
  });

  if (resp.status === 308) {
    return {
      completed: false,
      rangeHeader: resp.headers.get('range') || undefined,
    };
  }

  if (resp.status === 200 || resp.status === 201) {
    const fileJson = (await resp.json()) as {
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      parents?: string[];
    };
    return {
      completed: true,
      driveFile: fileJson,
    };
  }

  const errText = await resp.text();
  if (resp.status === 404 || resp.status === 410) {
    throw new HttpApiError(410, 'UPLOAD_SESSION_EXPIRED', 'Resumable Upload Session หมดอายุแล้ว กรุณาเริ่มอัปโหลดใหม่');
  }

  throw new HttpApiError(
    502,
    'DRIVE_CHUNK_UPLOAD_FAILED',
    `อัปโหลดชิ้นส่วนไฟล์ไปยัง Google Drive ล้มเหลว (HTTP ${resp.status}): ${errText}`
  );
}

export async function cancelDriveResumableSession(driveSessionUri: string): Promise<void> {
  try {
    const accessToken = await getDriveAccessToken();
    await fetch(driveSessionUri, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    // Best-effort cleanup on Google Drive
  }
}

export async function getDriveFileMetadata(driveFileId: string): Promise<{
  id: string;
  name: string;
  mimeType: string;
  size: number;
  trashed: boolean;
}> {
  const accessToken = await getDriveAccessToken();
  const safeId = encodeURIComponent(driveFileId);
  const resp = await fetch(
    `https://www.googleapis.com/drive/v3/files/${safeId}?fields=id,name,mimeType,size,trashed`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!resp.ok) {
    const errText = await resp.text();
    throw new HttpApiError(resp.status === 404 ? 404 : 502, 'DRIVE_FILE_NOT_FOUND', `ไม่พบไฟล์บน Google Drive: ${errText}`);
  }

  const json = (await resp.json()) as {
    id: string;
    name: string;
    mimeType: string;
    size?: string;
    trashed?: boolean;
  };

  return {
    id: json.id,
    name: json.name,
    mimeType: json.mimeType || 'application/octet-stream',
    size: Number(json.size || 0),
    trashed: Boolean(json.trashed),
  };
}

export async function fetchDriveFileRange(
  driveFileId: string,
  rangeHeader?: string
): Promise<globalThis.Response> {
  const accessToken = await getDriveAccessToken();
  const safeId = encodeURIComponent(driveFileId);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
  };
  if (rangeHeader) {
    headers.Range = rangeHeader;
  }

  const resp = await fetch(`https://www.googleapis.com/drive/v3/files/${safeId}?alt=media`, {
    method: 'GET',
    headers,
  });

  if (!resp.ok && resp.status !== 206) {
    const errText = await resp.text();
    throw new HttpApiError(resp.status, 'DRIVE_DOWNLOAD_FAILED', `ดาวน์โหลดไฟล์จาก Google Drive ไม่สำเร็จ: ${errText}`);
  }

  return resp;
}

export async function uploadSmallJsonToDrive(params: {
  folderId: string;
  fileName: string;
  jsonContent: string;
}): Promise<{ id: string; sizeBytes: number }> {
  const buf = Buffer.from(params.jsonContent, 'utf8');
  const sessionUri = await initiateDriveResumableSession({
    folderId: params.folderId,
    fileName: params.fileName,
    contentType: 'application/json',
    sizeBytes: buf.byteLength,
  });
  const res = await uploadDriveResumableChunk({
    driveSessionUri: sessionUri,
    chunkBuffer: buf,
    startByte: 0,
    endByte: buf.byteLength - 1,
    totalBytes: buf.byteLength,
  });
  if (!res.completed || !res.driveFile) {
    throw new HttpApiError(502, 'DRIVE_JSON_UPLOAD_INCOMPLETE', 'อัปโหลดไฟล์ JSON สำรองข้อมูลไม่สมบูรณ์');
  }
  return { id: res.driveFile.id, sizeBytes: buf.byteLength };
}

export async function getDriveStorageQuota(): Promise<{
  quotaAvailable: boolean;
  limitBytes: number | null;
  usageBytes: number | null;
  usageInDriveBytes: number | null;
  ownerEmail?: string;
  note?: string;
}> {
  const status = getConfigurationStatus();
  if (!status.driveConfigured) {
    return {
      quotaAvailable: false,
      limitBytes: null,
      usageBytes: null,
      usageInDriveBytes: null,
      note: `ยังไม่ได้ตั้งค่า Environment Variables (${status.missingDriveEnvVars.join(', ')})`,
    };
  }

  try {
    const accessToken = await getDriveAccessToken();
    const resp = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=storageQuota,user(emailAddress)',
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!resp.ok) {
      return {
        quotaAvailable: false,
        limitBytes: null,
        usageBytes: null,
        usageInDriveBytes: null,
        note: `ไม่สามารถอ่านข้อมูลโควตา Drive ได้ (HTTP ${resp.status})`,
      };
    }
    const json = (await resp.json()) as {
      storageQuota?: { limit?: string; usage?: string; usageInDrive?: string };
      user?: { emailAddress?: string };
    };
    const sq = json.storageQuota;
    return {
      quotaAvailable: Boolean(sq),
      limitBytes: sq?.limit ? Number(sq.limit) : null,
      usageBytes: sq?.usage ? Number(sq.usage) : null,
      usageInDriveBytes: sq?.usageInDrive ? Number(sq.usageInDrive) : null,
      ownerEmail: json.user?.emailAddress,
    };
  } catch (err) {
    return {
      quotaAvailable: false,
      limitBytes: null,
      usageBytes: null,
      usageInDriveBytes: null,
      note: err instanceof Error ? err.message : 'ไม่สามารถดึงข้อมูลโควตา Google Drive ได้',
    };
  }
}
