import { Readable } from 'stream';
import {
  assertCanAccessDocument,
  recordServerUsageMetric,
  requireAuthenticatedUser,
} from '../../server/authorization';
import {
  DOWNLOAD_STREAM_SLICE_BYTES,
  HttpApiError,
} from '../../server/config';
import { getAdminDb } from '../../server/firebase-admin';
import { fetchDriveFileRange, getDriveFileMetadata } from '../../server/google-drive';
import {
  getHeader,
  getQueryParam,
  handleApiError,
  handlePreflight,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/http';

function extractDriveFileId(storagePath: string, directId: string): string {
  if (directId && /^[a-zA-Z0-9_-]{8,200}$/.test(directId)) {
    return directId;
  }
  if (storagePath.startsWith('gdrive://')) {
    const id = storagePath.slice('gdrive://'.length).trim();
    if (/^[a-zA-Z0-9_-]{8,200}$/.test(id)) {
      return id;
    }
  }
  throw new HttpApiError(400, 'INVALID_DRIVE_FILE_ID', 'รูปแบบรหัสไฟล์ Google Drive ไม่ถูกต้อง');
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;

  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
    return;
  }

  try {
    const caller = await requireAuthenticatedUser(req);
    const storagePath = getQueryParam(req, 'storagePath').trim();
    const directFileId = getQueryParam(req, 'driveFileId').trim();
    const metaOnly = getQueryParam(req, 'meta') === '1';

    const driveFileId = extractDriveFileId(storagePath, directFileId);
    const db = getAdminDb();

    // Verify authorization via Firestore metadata (attachments OR document_endorsements draft)
    let authorized = caller.isAdmin || caller.isDirector || caller.isSaraban;

    if (!authorized) {
      const attSnap = await db
        .collection('attachments')
        .where('driveFileId', '==', driveFileId)
        .limit(5)
        .get();

      for (const d of attSnap.docs) {
        try {
          assertCanAccessDocument(caller, d.data() as never);
          authorized = true;
          break;
        } catch {
          // Try next record
        }
      }

      if (!authorized && storagePath) {
        const endSnap = await db
          .collection('document_endorsements')
          .where('draftStoragePath', '==', storagePath)
          .limit(3)
          .get();
        for (const d of endSnap.docs) {
          try {
            assertCanAccessDocument(caller, d.data() as never);
            authorized = true;
            break;
          } catch {
            // Try next
          }
        }
      }
    }

    if (!authorized) {
      throw new HttpApiError(403, 'FORBIDDEN_FILE_ACCESS', 'คุณไม่มีสิทธิ์ดาวน์โหลดหรือเปิดดูไฟล์เอกสารนี้');
    }

    const meta = await getDriveFileMetadata(driveFileId);
    if (meta.trashed) {
      throw new HttpApiError(404, 'FILE_TRASHED', 'ไฟล์เอกสารนี้ถูกลบออกจากคลังแล้ว');
    }

    if (metaOnly) {
      sendJson(res, 200, {
        ok: true,
        data: {
          driveFileId: meta.id,
          fileName: meta.name,
          contentType: meta.mimeType,
          sizeBytes: meta.size,
          recommendedSliceBytes: DOWNLOAD_STREAM_SLICE_BYTES,
        },
      });
      return;
    }

    // Clamp range slice to <= 3 MiB to stay safely under Vercel's 4.5 MB response limit
    let requestedRange = getHeader(req, 'range').trim();
    if (!requestedRange && meta.size > DOWNLOAD_STREAM_SLICE_BYTES) {
      const end = Math.min(meta.size - 1, DOWNLOAD_STREAM_SLICE_BYTES - 1);
      requestedRange = `bytes=0-${end}`;
    } else if (requestedRange) {
      const m = /^bytes=(\d+)-(\d*)$/i.exec(requestedRange);
      if (m) {
        const start = Number(m[1]);
        const rawEnd = m[2] ? Number(m[2]) : meta.size - 1;
        const clampedEnd = Math.min(rawEnd, start + DOWNLOAD_STREAM_SLICE_BYTES - 1, meta.size - 1);
        requestedRange = `bytes=${start}-${clampedEnd}`;
      }
    }

    const driveResp = await fetchDriveFileRange(driveFileId, requestedRange || undefined);

    res.statusCode = driveResp.status;
    res.setHeader('Content-Type', meta.mimeType || 'application/pdf');
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader(
      'Content-Disposition',
      `inline; filename*=UTF-8''${encodeURIComponent(meta.name || 'document.pdf')}`
    );

    const contentRange = driveResp.headers.get('content-range');
    if (contentRange) {
      res.setHeader('Content-Range', contentRange);
    }
    const contentLength = driveResp.headers.get('content-length');
    if (contentLength) {
      res.setHeader('Content-Length', contentLength);
    }

    if (!requestedRange || requestedRange.startsWith('bytes=0-')) {
      recordServerUsageMetric('downloads').catch(() => undefined);
    }

    if (!driveResp.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(driveResp.body as never);
    nodeStream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    nodeStream.pipe(res);
  } catch (err) {
    handleApiError(res, err);
  }
}
