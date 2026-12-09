import { FieldValue } from 'firebase-admin/firestore';
import {
  assertHasAnyRole,
  getBangkokDateKey,
  recordServerUsageMetric,
  requireAuthenticatedUser,
  serverId,
} from '../../server/authorization';
import {
  DRIVE_SUBFOLDER_NAMES,
  HttpApiError,
  ROOT_DRIVE_FOLDER_NAME,
} from '../../server/config';
import { getAdminDb } from '../../server/firebase-admin';
import {
  ensureRootAndStandardFolders,
  getDriveStorageQuota,
  uploadSmallJsonToDrive,
} from '../../server/google-drive';
import { verifySystemConnections } from '../../server/connectivity';
import {
  handleApiError,
  handlePreflight,
  parseJsonBody,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../../server/http';

const BACKUP_COLLECTIONS = [
  'users',
  'staff_profiles',
  'departments',
  'fiscal_years',
  'numbering_policies',
  'number_counters',
  'number_registry',
  'inbound_documents',
  'outbound_documents',
  'orders',
  'certificates',
  'certificate_batches',
  'tasks',
  'attachments',
  'document_endorsements',
  'system_settings',
] as const;

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
    return;
  }

  try {
    const caller = await requireAuthenticatedUser(req);
    assertHasAnyRole(caller, ['SYSTEM_ADMIN', 'DIRECTOR']);

    const body = await parseJsonBody<{ action?: string }>(req);
    const action = body.action || '';

    if (action === 'verify_connections') {
      const { verification } = await verifySystemConnections({
        runLivePing: true,
        includeOwnerEmail: true,
      });
      sendJson(res, 200, {
        ok: true,
        data: verification,
      });
      return;
    }

    const db = getAdminDb();

    if (action === 'ensure_folders') {
      const { rootFolderId, subfolders } = await ensureRootAndStandardFolders();
      sendJson(res, 200, {
        ok: true,
        data: {
          ok: true,
          rootFolder: ROOT_DRIVE_FOLDER_NAME,
          rootFolderId,
          subfolders: DRIVE_SUBFOLDER_NAMES,
          folderIds: subfolders,
        },
      });
      return;
    }

    if (action === 'system_status') {
      const dateKey = getBangkokDateKey();
      const [driveQuota, usageSnap] = await Promise.all([
        getDriveStorageQuota(),
        db.collection('system_usage_daily').doc(dateKey).get(),
      ]);
      sendJson(res, 200, {
        ok: true,
        data: {
          driveQuota,
          usageToday: usageSnap.exists ? usageSnap.data() : null,
        },
      });
      return;
    }

    if (action === 'backup_to_drive') {
      const { subfolders } = await ensureRootAndStandardFolders();
      const backupFolderId = subfolders['System Backup'];
      const collectionsData: Record<string, unknown[]> = {};
      let totalRecords = 0;

      for (const colName of BACKUP_COLLECTIONS) {
        const snap = await db.collection(colName).limit(1000).get();
        const rows = snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
        collectionsData[colName] = rows;
        totalRecords += rows.length;
      }

      const snapshotPayload = {
        schemaVersion: 2,
        architecture: 'zero-cost-vercel-google-drive-v3',
        exportedAt: new Date().toISOString(),
        exportedByUid: caller.uid,
        exportedByName: caller.displayName,
        totalRecords,
        collections: collectionsData,
      };

      const fileName = `yingo_saraban_backup_${getBangkokDateKey()}_${Date.now()}.json`;
      const uploaded = await uploadSmallJsonToDrive({
        folderId: backupFolderId,
        fileName,
        jsonContent: JSON.stringify(snapshotPayload),
      });

      const backupId = serverId('bak');
      await db.collection('backup_records').doc(backupId).set({
        id: backupId,
        fileName,
        driveFileId: uploaded.id,
        driveFolderId: backupFolderId,
        sizeBytes: uploaded.sizeBytes,
        totalRecords,
        status: 'SUCCESS',
        triggeredByUid: caller.uid,
        triggeredByName: caller.displayName,
        createdAt: FieldValue.serverTimestamp(),
      });

      const auditId = serverId('evt');
      await db.collection('audit_logs').doc(auditId).set({
        eventId: auditId,
        actorUid: caller.uid,
        actorNameSnapshot: caller.displayName.slice(0, 200),
        action: 'SYSTEM_BACKUP_TO_DRIVE',
        resourceType: 'backup_records',
        resourceId: backupId,
        changeSummary: `สำรองฐานข้อมูล (${totalRecords} รายการ) ไปยัง Google Drive: ${fileName}`,
        timestamp: FieldValue.serverTimestamp(),
      });

      await recordServerUsageMetric('backups');
      sendJson(res, 200, {
        ok: true,
        data: {
          id: backupId,
          fileName,
          driveFileId: uploaded.id,
          totalRecords,
          sizeBytes: uploaded.sizeBytes,
        },
      });
      return;
    }

    throw new HttpApiError(400, 'UNKNOWN_ACTION', `ไม่พบคำสั่ง ${action}`);
  } catch (err) {
    handleApiError(res, err);
  }
}
