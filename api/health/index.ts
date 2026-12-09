import {
  DEFAULT_CHUNK_SIZE_BYTES,
  DOWNLOAD_STREAM_SLICE_BYTES,
  getConfigurationStatus,
  MAX_DRAFT_JSON_BYTES,
  MAX_UPLOAD_PDF_BYTES,
} from '../../server/config';
import { getDisabledPrivilegedActions, verifySystemConnections } from '../../server/connectivity';
import { handleApiError, handlePreflight, sendJson, type ApiRequest, type ApiResponse } from '../../server/http';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (handlePreflight(req, res)) return;

  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
    return;
  }

  try {
    const configStatus = getConfigurationStatus();
    const verifyParam = Array.isArray(req.query?.verify) ? req.query?.verify[0] : req.query?.verify;
    const runLivePing = verifyParam === '1' || verifyParam === 'true';

    const { verification, driveQuota } = await verifySystemConnections({
      runLivePing,
      includeOwnerEmail: false,
    });

    const disabledPrivilegedActions = getDisabledPrivilegedActions(configStatus);

    sendJson(res, 200, {
      ok: runLivePing
        ? verification.overallOk
        : configStatus.adminConfigured && configStatus.driveConfigured,
      configured: configStatus.adminConfigured && configStatus.driveConfigured,
      configurationRequired: !configStatus.adminConfigured || !configStatus.driveConfigured,
      service: 'yingo-saraban-vercel-api',
      runtime: 'nodejs',
      projectId: configStatus.firebaseProjectId,
      databaseId: configStatus.firebaseDatabaseId,
      adminConfigured: configStatus.adminConfigured,
      driveConfigured: configStatus.driveConfigured,
      cronConfigured: configStatus.cronConfigured,
      rootFolderConfigured: configStatus.rootFolderConfigured,
      missingAdminEnvVars: configStatus.missingAdminEnvVars,
      missingDriveEnvVars: configStatus.missingDriveEnvVars,
      disabledPrivilegedActions,
      maxUploadBytes: MAX_UPLOAD_PDF_BYTES,
      maxDraftBytes: MAX_DRAFT_JSON_BYTES,
      chunkSizeBytes: DEFAULT_CHUNK_SIZE_BYTES,
      downloadSliceBytes: DOWNLOAD_STREAM_SLICE_BYTES,
      driveQuota,
      verification,
      checkedAt: verification.checkedAt,
    });
  } catch (err) {
    handleApiError(res, err);
  }
}
