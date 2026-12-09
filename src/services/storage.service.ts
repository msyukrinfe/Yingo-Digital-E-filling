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
import {
  apiJsonRequest,
  buildApiUrl,
  getCurrentFirebaseIdToken,
} from './backend.service';
import { checkWriteQuotaBeforeMutation } from './quota.service';
import type { AttachmentCategory, AttachmentRecord } from '../types/saraban';

// 20 MiB target supported via 2 MiB chunked Resumable Upload & 3 MiB Range Streaming
export const MAX_UPLOAD_FILE_BYTES = 20 * 1024 * 1024;
export const DEFAULT_UPLOAD_CHUNK_BYTES = 2 * 1024 * 1024;
const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

export interface ChunkedDriveUploadResult {
  deduplicated: boolean;
  attachment?: AttachmentRecord;
  driveFileId: string;
  driveFolderId: string;
  storagePath: string;
  fileHash: string;
  sizeBytes: number;
  originalFileName: string;
}

export async function computeFileSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuf = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const bytes = new Uint8Array(buffer);
  let h = 2166136261;
  for (let i = 0; i < Math.min(bytes.length, 4096); i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return `len${bytes.length}_${(h >>> 0).toString(16)}`;
}

async function validateMagicBytes(
  file: File
): Promise<'application/pdf' | 'image/jpeg' | 'image/png'> {
  const slice = file.slice(0, 8);
  const buffer = await slice.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // PDF: %PDF-
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    if (file.type !== 'application/pdf') {
      throw new Error('ชนิดไฟล์ไม่ตรงกับเนื้อหาภายใน (ตรวจพบ PDF แต่ MIME Type ไม่ใช่ PDF)');
    }
    return 'application/pdf';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    if (file.type !== 'image/jpeg') {
      throw new Error('ชนิดไฟล์ไม่ตรงกับเนื้อหาภายใน (ตรวจพบ JPEG แต่ MIME Type ไม่ตรงกัน)');
    }
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    if (file.type !== 'image/png') {
      throw new Error('ชนิดไฟล์ไม่ตรงกับเนื้อหาภายใน (ตรวจพบ PNG แต่ MIME Type ไม่ตรงกัน)');
    }
    return 'image/png';
  }

  throw new Error('โครงสร้างไฟล์ไม่ตรงกับ PDF, JPEG หรือ PNG ที่อนุญาต');
}

export async function validateUploadFile(
  file: File
): Promise<'application/pdf' | 'image/jpeg' | 'image/png'> {
  if (file.size <= 0) {
    throw new Error('ไฟล์มีขนาด 0 ไบต์ ไม่สามารถอัปโหลดได้');
  }
  if (file.size > MAX_UPLOAD_FILE_BYTES) {
    throw new Error('ขนาดไฟล์เกินขีดจำกัด 20 MiB');
  }
  if (!ALLOWED_TYPES.includes(file.type as (typeof ALLOWED_TYPES)[number])) {
    throw new Error('อนุญาตเฉพาะไฟล์ PDF, JPEG และ PNG เท่านั้น');
  }
  return validateMagicBytes(file);
}

export async function cancelDriveUploadSession(sessionId: string): Promise<void> {
  if (!sessionId) return;
  try {
    await apiJsonRequest(`/drive/chunk?sessionId=${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
  } catch {
    // Best-effort server cleanup
  }
}

async function uploadSingleChunkWithRetry(params: {
  sessionId: string;
  chunkBytes: Uint8Array;
  startByte: number;
  endByte: number;
  totalBytes: number;
  signal?: AbortSignal;
}): Promise<{
  completed: boolean;
  driveFileId?: string;
  driveFolderId?: string;
  storagePath?: string;
  fileHash?: string;
  sizeBytes?: number;
  originalFileName?: string;
}> {
  let attempt = 0;
  let lastError: Error | null = null;

  while (attempt < 3) {
    if (params.signal?.aborted) {
      throw new DOMException('การอัปโหลดถูกยกเลิกโดยผู้ใช้', 'AbortError');
    }

    try {
      const idToken = await getCurrentFirebaseIdToken();
      const sliceCopy = new Uint8Array(params.chunkBytes.byteLength);
      sliceCopy.set(params.chunkBytes);

      const resp = await fetch(
        buildApiUrl(`/drive/chunk?sessionId=${encodeURIComponent(params.sessionId)}`),
        {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/octet-stream',
            'Content-Range': `bytes ${params.startByte}-${params.endByte}/${params.totalBytes}`,
          },
          body: sliceCopy.buffer,
          signal: params.signal,
        }
      );

      const json = (await resp.json()) as {
        ok?: boolean;
        data?: {
          completed: boolean;
          driveFileId?: string;
          driveFolderId?: string;
          storagePath?: string;
          fileHash?: string;
          sizeBytes?: number;
          originalFileName?: string;
        };
        error?: { code?: string; message?: string };
      };

      if (resp.ok && json.ok && json.data) {
        return json.data;
      }

      // Non-retryable client/expired errors
      if (resp.status >= 400 && resp.status < 500) {
        throw new Error(json.error?.message || `อัปโหลดล้มเหลว (${resp.status})`);
      }

      lastError = new Error(json.error?.message || `เซิร์ฟเวอร์ขัดข้อง (${resp.status})`);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error('ไม่สามารถอัปโหลดชิ้นส่วนไฟล์ได้');
      if (lastError.message.includes('หมดอายุ') || lastError.message.includes('สิทธิ์')) {
        throw lastError;
      }
    }

    attempt++;
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 500 * attempt));
    }
  }

  throw lastError || new Error('อัปโหลดชิ้นส่วนไฟล์ไม่สำเร็จหลังจากลองซ้ำ 3 ครั้ง');
}

export async function uploadRawBytesChunkedToDrive(params: {
  fileName: string;
  contentType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'application/json';
  bytes: Uint8Array;
  fileHash: string;
  category: AttachmentCategory;
  parentCollection:
    | 'inbound_documents'
    | 'outbound_documents'
    | 'orders'
    | 'certificates'
    | 'tasks'
    | 'document_endorsements';
  parentDocumentId: string;
  fiscalYear: number;
  authorizedUids?: string[];
  resumeSessionId?: string;
  onSessionReady?: (sessionId: string) => void;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<ChunkedDriveUploadResult> {
  let sessionId = '';
  let startOffset = 0;
  let chunkSize = DEFAULT_UPLOAD_CHUNK_BYTES;

  if (params.resumeSessionId) {
    try {
      const statusRes = await apiJsonRequest<{
        sessionId: string;
        status: string;
        uploadedBytes: number;
        totalBytes: number;
        chunkSizeBytes: number;
      }>(`/drive/chunk?sessionId=${encodeURIComponent(params.resumeSessionId)}`, {
        method: 'GET',
      });
      if (
        statusRes.status === 'ACTIVE' &&
        statusRes.totalBytes === params.bytes.byteLength &&
        statusRes.uploadedBytes < statusRes.totalBytes
      ) {
        sessionId = statusRes.sessionId;
        startOffset = statusRes.uploadedBytes;
        chunkSize = statusRes.chunkSizeBytes || DEFAULT_UPLOAD_CHUNK_BYTES;
      }
    } catch {
      sessionId = '';
    }
  }

  if (!sessionId) {
    const initRes = await apiJsonRequest<{
      deduplicated: boolean;
      attachment?: AttachmentRecord;
      sessionId?: string;
      chunkSizeBytes?: number;
      driveFileId?: string;
      driveFolderId?: string;
      storagePath?: string;
      fileHash?: string;
      sizeBytes?: number;
      originalFileName?: string;
    }>('/drive/session', {
      method: 'POST',
      body: {
        fileName: params.fileName,
        contentType: params.contentType,
        sizeBytes: params.bytes.byteLength,
        fileHash: params.fileHash,
        category: params.category,
        parentCollection: params.parentCollection,
        parentDocumentId: params.parentDocumentId,
        fiscalYear: params.fiscalYear,
        authorizedUids: params.authorizedUids || [],
      },
    });

    if (initRes.deduplicated) {
      params.onProgress?.(100);
      return {
        deduplicated: true,
        attachment: initRes.attachment,
        driveFileId: initRes.driveFileId || '',
        driveFolderId: initRes.driveFolderId || '',
        storagePath: initRes.storagePath || '',
        fileHash: initRes.fileHash || params.fileHash,
        sizeBytes: initRes.sizeBytes || params.bytes.byteLength,
        originalFileName: initRes.originalFileName || params.fileName,
      };
    }

    sessionId = initRes.sessionId || '';
    chunkSize = initRes.chunkSizeBytes || DEFAULT_UPLOAD_CHUNK_BYTES;
    if (!sessionId) {
      throw new Error('ไม่ได้รับรหัส Upload Session จากเซิร์ฟเวอร์');
    }
  }

  params.onSessionReady?.(sessionId);

  const totalBytes = params.bytes.byteLength;
  let offset = startOffset;
  let finalResult: ChunkedDriveUploadResult | null = null;

  try {
    while (offset < totalBytes) {
      const endByte = Math.min(offset + chunkSize - 1, totalBytes - 1);
      const slice = params.bytes.subarray(offset, endByte + 1);
      const chunkRes = await uploadSingleChunkWithRetry({
        sessionId,
        chunkBytes: slice,
        startByte: offset,
        endByte,
        totalBytes,
        signal: params.signal,
      });

      offset = endByte + 1;
      params.onProgress?.(Math.min(92, Math.round((offset / totalBytes) * 92)));

      if (chunkRes.completed) {
        finalResult = {
          deduplicated: false,
          driveFileId: chunkRes.driveFileId || '',
          driveFolderId: chunkRes.driveFolderId || '',
          storagePath: chunkRes.storagePath || '',
          fileHash: chunkRes.fileHash || params.fileHash,
          sizeBytes: chunkRes.sizeBytes || totalBytes,
          originalFileName: chunkRes.originalFileName || params.fileName,
        };
        break;
      }
    }
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      await cancelDriveUploadSession(sessionId);
    }
    throw err;
  }

  if (!finalResult) {
    throw new Error('การอัปโหลดชิ้นส่วนไฟล์ไม่ครบถ้วน');
  }

  return finalResult;
}

export async function uploadManagedAttachment(params: {
  file: File;
  parentCollection:
    | 'inbound_documents'
    | 'outbound_documents'
    | 'orders'
    | 'certificates'
    | 'tasks';
  parentDocumentId: string;
  category: AttachmentCategory;
  fiscalYear: number;
  currentFileVersion: number;
  currentStatus?: string;
  authorizedUids: string[];
  actorUid: string;
  actorName: string;
  resumeSessionId?: string;
  onSessionReady?: (sessionId: string) => void;
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<AttachmentRecord> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('ไม่สามารถเชื่อมต่อระบบได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ต');
  }

  const quotaCheck = await checkWriteQuotaBeforeMutation();
  if (!quotaCheck.allowed) {
    throw new Error(quotaCheck.reason || 'โควตาการใช้งานรายวันใกล้เต็ม ระบบระงับการอัปโหลดชั่วคราว');
  }

  const verifiedContentType = await validateUploadFile(params.file);
  params.onProgress?.(5);

  const fileBuffer = await params.file.arrayBuffer();
  const fileHash = await computeFileSha256Hex(fileBuffer);
  const cleanFileName = params.file.name.replace(/[^\w.\-\u0E00-\u0E7F ]+/g, '_').slice(0, 250);

  const uploadRes = await uploadRawBytesChunkedToDrive({
    fileName: cleanFileName,
    contentType: verifiedContentType,
    bytes: new Uint8Array(fileBuffer),
    fileHash,
    category: params.category,
    parentCollection: params.parentCollection,
    parentDocumentId: params.parentDocumentId,
    fiscalYear: params.fiscalYear,
    authorizedUids: params.authorizedUids,
    resumeSessionId: params.resumeSessionId,
    onSessionReady: params.onSessionReady,
    onProgress: params.onProgress,
    signal: params.signal,
  });

  if (uploadRes.deduplicated && uploadRes.attachment) {
    params.onProgress?.(100);
    return uploadRes.attachment;
  }

  const attachmentId = generateId('att');
  await apiJsonRequest('/documents', {
    method: 'POST',
    body: {
      action: 'attach_document_metadata',
      attachmentId,
      parentCollection: params.parentCollection,
      parentDocumentId: params.parentDocumentId,
      category: params.category,
      originalFileName: cleanFileName,
      contentType: verifiedContentType,
      sizeBytes: params.file.size,
      driveFileId: uploadRes.driveFileId,
      driveFolderId: uploadRes.driveFolderId,
      storagePath: uploadRes.storagePath,
      fileHash: uploadRes.fileHash,
      fiscalYear: params.fiscalYear,
      authorizedUids: params.authorizedUids,
    },
  });

  params.onProgress?.(100);
  return {
    attachmentId,
    parentDocumentId: params.parentDocumentId,
    parentDocumentType: params.category,
    originalFileName: cleanFileName,
    storagePath: uploadRes.storagePath,
    storageProvider: 'GOOGLE_DRIVE',
    driveFileId: uploadRes.driveFileId,
    driveFolderId: uploadRes.driveFolderId,
    fileHash: uploadRes.fileHash,
    contentType: verifiedContentType,
    sizeBytes: params.file.size,
    version: (params.currentFileVersion || 0) + 1,
    fiscalYear: params.fiscalYear,
    uploadedByUid: params.actorUid,
    authorizedUids: Array.from(new Set([params.actorUid, ...params.authorizedUids])).slice(0, 30),
    uploadedAt: new Date().toISOString(),
    validationStatus: 'VERIFIED',
    attachmentStatus: 'READY',
  };
}

export async function fetchAttachmentVersions(
  parentDocumentId: string
): Promise<AttachmentRecord[]> {
  try {
    const q = query(
      collection(db, 'attachments'),
      where('parentDocumentId', '==', parentDocumentId),
      orderBy('version', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AttachmentRecord);
  } catch {
    try {
      const qFallback = query(
        collection(db, 'attachments'),
        where('parentDocumentId', '==', parentDocumentId),
        limit(20)
      );
      const snap = await getDocs(qFallback);
      return snap.docs
        .map((d) => d.data() as AttachmentRecord)
        .sort((a, b) => b.version - a.version);
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, 'attachments');
    }
  }
}

/**
 * Authorized Range-streaming download via Trusted Backend /api/drive/download (never public Drive URLs).
 */
export async function fetchAuthorizedAttachmentBlob(storagePath: string): Promise<Blob> {
  if (!storagePath || !storagePath.startsWith('gdrive://')) {
    throw new Error(
      'รูปแบบที่อยู่ไฟล์ไม่รองรับการเปิดผ่าน Google Drive API (' + (storagePath || 'ว่าง') + ')'
    );
  }

  const idToken = await getCurrentFirebaseIdToken();
  const meta = await apiJsonRequest<{
    driveFileId: string;
    fileName: string;
    contentType: string;
    sizeBytes: number;
    recommendedSliceBytes: number;
  }>(`/drive/download?storagePath=${encodeURIComponent(storagePath)}&meta=1`, {
    method: 'GET',
  });

  const sliceBytes = meta.recommendedSliceBytes || 3 * 1024 * 1024;
  const totalBytes = Number(meta.sizeBytes || 0);
  const contentType = meta.contentType || 'application/pdf';

  if (totalBytes <= sliceBytes) {
    const resp = await fetch(
      buildApiUrl(`/drive/download?storagePath=${encodeURIComponent(storagePath)}`),
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${idToken}` },
      }
    );
    if (!resp.ok) {
      throw new Error(`ดาวน์โหลดไฟล์ไม่สำเร็จ (HTTP ${resp.status})`);
    }
    const buf = await resp.arrayBuffer();
    return new Blob([buf], { type: contentType });
  }

  // Stream large PDFs (up to 20 MiB) in 3 MiB Range slices below Vercel's 4.5 MB limit
  const parts: ArrayBuffer[] = [];
  let offset = 0;
  while (offset < totalBytes) {
    const end = Math.min(offset + sliceBytes - 1, totalBytes - 1);
    const resp = await fetch(
      buildApiUrl(`/drive/download?storagePath=${encodeURIComponent(storagePath)}`),
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${idToken}`,
          Range: `bytes=${offset}-${end}`,
        },
      }
    );
    if (!resp.ok && resp.status !== 206) {
      throw new Error(`ดาวน์โหลดชิ้นส่วนไฟล์ไม่สำเร็จ (HTTP ${resp.status})`);
    }
    parts.push(await resp.arrayBuffer());
    offset = end + 1;
  }

  return new Blob(parts, { type: contentType });
}

export async function fetchAuthorizedAttachmentBlobUrl(storagePath: string): Promise<string> {
  const blob = await fetchAuthorizedAttachmentBlob(storagePath);
  return URL.createObjectURL(blob);
}
