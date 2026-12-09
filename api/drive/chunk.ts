import { FieldValue } from 'firebase-admin/firestore';
import {
  recordServerUsageMetric,
  requireAuthenticatedUser,
} from '../../server/authorization';
import { HttpApiError, MAX_CHUNK_REQUEST_BYTES } from '../../server/config';
import { getAdminDb } from '../../server/firebase-admin';
import {
  cancelDriveResumableSession,
  uploadDriveResumableChunk,
} from '../../server/google-drive';
import {
  getHeader,
  getQueryParam,
  handleApiError,
  handlePreflight,
  readRawBody,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/http';

export const config = {
  api: {
    bodyParser: false,
  },
};

interface UploadSessionDoc {
  sessionId: string;
  uid: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedBytes: number;
  chunkSizeBytes: number;
  fileHash: string;
  driveFolderId: string;
  driveSessionUri: string;
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
  expiresAt: string;
  expiresAtMs: number;
}

function parseContentRange(headerValue: string, expectedTotal: number): {
  startByte: number;
  endByte: number;
  totalBytes: number;
} {
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(headerValue.trim());
  if (!match) {
    throw new HttpApiError(400, 'INVALID_CONTENT_RANGE', 'กรุณาระบุ Content-Range header ที่ถูกต้อง');
  }
  const startByte = Number(match[1]);
  const endByte = Number(match[2]);
  const totalBytes = Number(match[3]);
  if (
    !Number.isFinite(startByte) ||
    !Number.isFinite(endByte) ||
    totalBytes !== expectedTotal ||
    startByte < 0 ||
    endByte < startByte ||
    endByte >= totalBytes
  ) {
    throw new HttpApiError(400, 'CONTENT_RANGE_MISMATCH', 'ช่วงไบต์ Content-Range ไม่ตรงกับขนาดไฟล์ของเซสชัน');
  }
  return { startByte, endByte, totalBytes };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;

  try {
    const caller = await requireAuthenticatedUser(req);
    const sessionId = getQueryParam(req, 'sessionId').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(sessionId)) {
      throw new HttpApiError(400, 'INVALID_SESSION_ID', 'รหัส Upload Session ไม่ถูกต้อง');
    }

    const db = getAdminDb();
    const sessionRef = db.collection('upload_sessions').doc(sessionId);
    const sessionSnap = await sessionRef.get();
    if (!sessionSnap.exists) {
      throw new HttpApiError(404, 'SESSION_NOT_FOUND', 'ไม่พบข้อมูล Upload Session');
    }

    const session = sessionSnap.data() as UploadSessionDoc;
    if (session.uid !== caller.uid && !caller.isAdmin) {
      throw new HttpApiError(403, 'SESSION_FORBIDDEN', 'คุณไม่มีสิทธิ์ใช้งาน Upload Session นี้');
    }

    // Status query for resume
    if (req.method === 'GET') {
      const isExpired = Date.now() > Number(session.expiresAtMs || 0);
      sendJson(res, 200, {
        ok: true,
        data: {
          sessionId: session.sessionId,
          status: isExpired && session.status === 'ACTIVE' ? 'EXPIRED' : session.status,
          uploadedBytes: session.uploadedBytes,
          totalBytes: session.sizeBytes,
          chunkSizeBytes: session.chunkSizeBytes,
          expiresAt: session.expiresAt,
        },
      });
      return;
    }

    // Cancel resumable session
    if (req.method === 'DELETE') {
      if (session.status === 'ACTIVE' && session.driveSessionUri) {
        await cancelDriveResumableSession(session.driveSessionUri);
        await sessionRef.update({
          status: 'CANCELLED',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      sendJson(res, 200, { ok: true, data: { sessionId, status: 'CANCELLED' } });
      return;
    }

    if (req.method !== 'PUT') {
      sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
      return;
    }

    if (session.status !== 'ACTIVE') {
      throw new HttpApiError(409, 'SESSION_NOT_ACTIVE', `Upload Session อยู่ในสถานะ ${session.status}`);
    }
    if (Date.now() > Number(session.expiresAtMs || 0)) {
      await sessionRef.update({ status: 'EXPIRED', updatedAt: FieldValue.serverTimestamp() });
      throw new HttpApiError(410, 'UPLOAD_SESSION_EXPIRED', 'Upload Session หมดอายุแล้ว กรุณาเริ่มอัปโหลดใหม่');
    }

    const rangeHeader = getHeader(req, 'content-range');
    const { startByte, endByte, totalBytes } = parseContentRange(rangeHeader, session.sizeBytes);
    const expectedLen = endByte - startByte + 1;

    if (expectedLen > MAX_CHUNK_REQUEST_BYTES) {
      throw new HttpApiError(413, 'CHUNK_TOO_LARGE', 'ขนาดชิ้นส่วนต่อคำขอเกิน 3 MiB');
    }

    const chunkBuffer = await readRawBody(req, MAX_CHUNK_REQUEST_BYTES);
    if (chunkBuffer.byteLength !== expectedLen) {
      throw new HttpApiError(
        400,
        'CHUNK_LENGTH_MISMATCH',
        `ความยาวชิ้นส่วน (${chunkBuffer.byteLength}) ไม่ตรงกับ Content-Range (${expectedLen})`
      );
    }

    const driveRes = await uploadDriveResumableChunk({
      driveSessionUri: session.driveSessionUri,
      chunkBuffer,
      startByte,
      endByte,
      totalBytes,
    });

    if (!driveRes.completed) {
      await sessionRef.update({
        uploadedBytes: endByte + 1,
        updatedAt: FieldValue.serverTimestamp(),
      });
      sendJson(res, 200, {
        ok: true,
        data: {
          completed: false,
          uploadedBytes: endByte + 1,
          totalBytes,
        },
      });
      return;
    }

    const driveFile = driveRes.driveFile!;
    const reportedDriveSize = Number(driveFile.size || totalBytes);
    if (reportedDriveSize !== totalBytes) {
      throw new HttpApiError(
        502,
        'FILE_INTEGRITY_SIZE_MISMATCH',
        `ขนาดไฟล์บน Drive (${reportedDriveSize}) ไม่ตรงกับไฟล์ต้นทาง (${totalBytes})`
      );
    }

    await sessionRef.update({
      status: 'COMPLETED',
      uploadedBytes: totalBytes,
      driveFileId: driveFile.id,
      updatedAt: FieldValue.serverTimestamp(),
    });

    await recordServerUsageMetric('uploads');
    sendJson(res, 200, {
      ok: true,
      data: {
        completed: true,
        driveFileId: driveFile.id,
        driveFolderId: session.driveFolderId,
        storagePath: `gdrive://${driveFile.id}`,
        fileHash: session.fileHash,
        sizeBytes: totalBytes,
        originalFileName: session.fileName,
      },
    });
  } catch (err) {
    handleApiError(res, err);
  }
}
