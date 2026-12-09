import { FieldValue } from 'firebase-admin/firestore';
import {
  assertCanAccessDocument,
  assertHasAnyRole,
  recordServerUsageMetric,
  requireAuthenticatedUser,
  serverId,
} from '../../server/authorization';
import {
  DEFAULT_CHUNK_SIZE_BYTES,
  HttpApiError,
  UPLOAD_SESSION_TTL_MS,
} from '../../server/config';
import { getAdminDb } from '../../server/firebase-admin';
import {
  initiateDriveResumableSession,
  resolveDocumentTargetFolderId,
} from '../../server/google-drive';
import {
  handleApiError,
  handlePreflight,
  parseJsonBody,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/http';
import {
  DriveSessionInitSchema,
  enforceServerQuotaBeforeWrite,
  validateParsed,
} from '../../server/validation';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
    return;
  }

  try {
    const caller = await requireAuthenticatedUser(req);
    await enforceServerQuotaBeforeWrite(false);

    const rawBody = await parseJsonBody(req);
    const input = validateParsed(DriveSessionInitSchema, rawBody);
    const db = getAdminDb();

    if (
      input.category === 'endorsement-annotated' ||
      input.category === 'endorsement-drafts'
    ) {
      assertHasAnyRole(caller, ['DIRECTOR']);
    }

    const lookupCollection =
      input.parentCollection === 'document_endorsements'
        ? 'inbound_documents'
        : input.parentCollection;

    const parentSnap = await db.collection(lookupCollection).doc(input.parentDocumentId).get();
    if (!parentSnap.exists) {
      throw new HttpApiError(404, 'PARENT_DOC_NOT_FOUND', 'ไม่พบเอกสารต้นทางที่ต้องการแนบไฟล์');
    }
    const parentData = parentSnap.data() as Record<string, unknown>;
    assertCanAccessDocument(caller, parentData as never);

    // Duplicate file upload prevention via SHA-256 hash per document + category
    if (input.category !== 'endorsement-drafts') {
      const existingSnap = await db
        .collection('attachments')
        .where('parentDocumentId', '==', input.parentDocumentId)
        .limit(30)
        .get();
      const duplicateDoc = existingSnap.docs.find((d) => {
        const att = d.data() as {
          attachmentStatus?: string;
          parentDocumentType?: string;
          fileHash?: string;
        };
        return (
          att.attachmentStatus === 'READY' &&
          att.parentDocumentType === input.category &&
          att.fileHash === input.fileHash
        );
      });
      if (duplicateDoc) {
        const existing = duplicateDoc.data();
        sendJson(res, 200, {
          ok: true,
          data: {
            deduplicated: true,
            attachment: existing,
            driveFileId: existing.driveFileId,
            driveFolderId: existing.driveFolderId,
            storagePath: existing.storagePath,
            fileHash: existing.fileHash,
            sizeBytes: existing.sizeBytes,
            originalFileName: existing.originalFileName,
          },
        });
        return;
      }
    }

    const cleanFileName = input.fileName
      .replace(/[^\w.\-\u0E00-\u0E7F ]+/g, '_')
      .slice(0, 250);

    const folderId = await resolveDocumentTargetFolderId({
      category: input.category,
      fiscalYear: input.fiscalYear,
      parentDocumentId: input.parentDocumentId,
    });

    const driveSessionUri = await initiateDriveResumableSession({
      folderId,
      fileName: cleanFileName,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
    });

    const sessionId = serverId('upsess');
    const expiresAtMs = Date.now() + UPLOAD_SESSION_TTL_MS;
    const expiresAt = new Date(expiresAtMs).toISOString();

    // driveSessionUri is stored strictly server-side in upload_sessions (never returned to browser)
    await db
      .collection('upload_sessions')
      .doc(sessionId)
      .set({
        sessionId,
        uid: caller.uid,
        parentCollection: input.parentCollection,
        parentDocumentId: input.parentDocumentId,
        category: input.category,
        fileName: cleanFileName,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        uploadedBytes: 0,
        chunkSizeBytes: DEFAULT_CHUNK_SIZE_BYTES,
        fileHash: input.fileHash,
        fiscalYear: input.fiscalYear,
        driveFolderId: folderId,
        driveSessionUri,
        authorizedUids: Array.from(
          new Set([caller.uid, ...(input.authorizedUids || [])])
        ).slice(0, 30),
        status: 'ACTIVE',
        expiresAt,
        expiresAtMs,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

    await recordServerUsageMetric('uploads');
    sendJson(res, 200, {
      ok: true,
      data: {
        deduplicated: false,
        sessionId,
        chunkSizeBytes: DEFAULT_CHUNK_SIZE_BYTES,
        totalBytes: input.sizeBytes,
        expiresAt,
      },
    });
  } catch (err) {
    handleApiError(res, err);
  }
}
