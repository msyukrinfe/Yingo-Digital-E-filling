import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FIREBASE_DATABASE_ID,
  DEFAULT_PRODUCTION_FIREBASE_PROJECT_ID,
  resolveFrontendFirebaseConfig,
  shouldUseFirebaseEmulator,
} from '../../src/services/firebase';
import { resolveBackendBaseUrl } from '../../src/services/backend.service';
import {
  DEFAULT_CHUNK_SIZE_BYTES,
  DOWNLOAD_STREAM_SLICE_BYTES,
  MAX_CHUNK_REQUEST_BYTES,
  MAX_UPLOAD_PDF_BYTES,
  resolveServerConfigFromEnv,
} from '../../server/config';
import { sanitizeDiagnosticMessage, verifySystemConnections } from '../../server/connectivity';

describe('Environment Configuration Refactoring & Secret Hygiene', () => {
  it('defaults VITE_FIREBASE_DATABASE_ID to (default) and prioritizes explicit VITE_FIREBASE_* over preview config', () => {
    const previewOnly = resolveFrontendFirebaseConfig(
      {},
      {
        apiKey: 'preview-api-key',
        projectId: 'driven-drive-0npt3',
        appId: 'preview-app-id',
        firestoreDatabaseId: 'ai-studio-preview-db',
      }
    );
    expect(previewOnly.configSource).toBe('applet-preview');
    expect(previewOnly.projectId).toBe('driven-drive-0npt3');
    expect(previewOnly.firestoreDatabaseId).toBe('ai-studio-preview-db');

    const prodExplicit = resolveFrontendFirebaseConfig(
      {
        VITE_FIREBASE_API_KEY: 'prod-api-key',
        VITE_FIREBASE_PROJECT_ID: 'yingo-e-filling',
        VITE_FIREBASE_APP_ID: 'prod-app-id',
        PROD: true,
      },
      {
        apiKey: 'preview-api-key',
        projectId: 'driven-drive-0npt3',
        appId: 'preview-app-id',
        firestoreDatabaseId: 'ai-studio-preview-db',
      },
      'yingo-saraban.vercel.app'
    );
    expect(prodExplicit.configSource).toBe('env');
    expect(prodExplicit.projectId).toBe(DEFAULT_PRODUCTION_FIREBASE_PROJECT_ID);
    expect(prodExplicit.firestoreDatabaseId).toBe(DEFAULT_FIREBASE_DATABASE_ID);
    expect(prodExplicit.appCheckSiteKey).toBe('');

    const aiStudioWithStaleEnv = resolveFrontendFirebaseConfig(
      {
        VITE_FIREBASE_API_KEY: 'stale-key',
        VITE_FIREBASE_PROJECT_ID: 'yingo-digital-filling',
        VITE_FIREBASE_APP_ID: 'stale-app-id',
        PROD: false,
      },
      {
        apiKey: 'preview-api-key',
        projectId: 'driven-drive-0npt3',
        appId: 'preview-app-id',
        firestoreDatabaseId: 'ai-studio-preview-db',
      },
      'ais-dev-example.asia-east1.run.app'
    );
    expect(aiStudioWithStaleEnv.configSource).toBe('applet-preview');
    expect(aiStudioWithStaleEnv.projectId).toBe('driven-drive-0npt3');
    expect(aiStudioWithStaleEnv.firestoreDatabaseId).toBe('ai-studio-preview-db');
  });

  it('keeps VITE_USE_FIREBASE_EMULATOR strictly false in Production and resolves VITE_BACKEND_API_URL cleanly', () => {
    expect(shouldUseFirebaseEmulator({ VITE_USE_FIREBASE_EMULATOR: 'true', PROD: true })).toBe(false);
    expect(shouldUseFirebaseEmulator({ PROD: true })).toBe(false);
    expect(shouldUseFirebaseEmulator({ VITE_USE_FIREBASE_EMULATOR: 'false', PROD: false })).toBe(false);
    expect(shouldUseFirebaseEmulator({ VITE_USE_FIREBASE_EMULATOR: 'true', PROD: false })).toBe(true);

    expect(resolveBackendBaseUrl('')).toBe('/api');
    expect(resolveBackendBaseUrl('/api/')).toBe('/api');
    expect(resolveBackendBaseUrl('auto')).toBe('/api');
    expect(resolveBackendBaseUrl('https://yingo-saraban-edge-api.example.workers.dev/api/')).toBe(
      'https://yingo-saraban-edge-api.example.workers.dev/api'
    );
  });

  it('defaults server FIREBASE_PROJECT_ID to yingo-e-filling and FIREBASE_DATABASE_ID to (default) in Production', () => {
    const prodCfg = resolveServerConfigFromEnv(
      { VERCEL: '1', NODE_ENV: 'production' },
      { projectId: 'driven-drive-0npt3', firestoreDatabaseId: 'ai-studio-preview-db' }
    );
    expect(prodCfg.firebaseProjectId).toBe('yingo-e-filling');
    expect(prodCfg.firebaseDatabaseId).toBe('(default)');
    expect(prodCfg.isProductionRuntime).toBe(true);

    const previewCfg = resolveServerConfigFromEnv(
      { NODE_ENV: 'development' },
      { projectId: 'driven-drive-0npt3', firestoreDatabaseId: 'ai-studio-preview-db' }
    );
    expect(previewCfg.firebaseProjectId).toBe('driven-drive-0npt3');
    expect(previewCfg.firebaseDatabaseId).toBe('ai-studio-preview-db');
  });

  it('sanitizes diagnostic messages so server secrets, tokens, and private keys are never returned', async () => {
    const fakeCfg = resolveServerConfigFromEnv({
      FIREBASE_PROJECT_ID: 'yingo-e-filling',
      FIREBASE_CLIENT_EMAIL: 'admin-sa@yingo-e-filling.iam.gserviceaccount.com',
      FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----SECRET12345-----END PRIVATE KEY-----',
      GOOGLE_DRIVE_CLIENT_SECRET: 'GOCSPX-super-secret-value',
      GOOGLE_DRIVE_REFRESH_TOKEN: '1//0gSuperSecretRefreshToken999',
      CRON_SECRET: 'cron-secret-value-xyz',
    });

    const sanitized = sanitizeDiagnosticMessage(
      'Failure using GOCSPX-super-secret-value token ya29.abcSecret123 and 1//0gSuperSecretRefreshToken999 -----BEGIN PRIVATE KEY-----SECRET12345-----END PRIVATE KEY-----',
      fakeCfg
    );
    expect(sanitized).not.toContain('GOCSPX-super-secret-value');
    expect(sanitized).not.toContain('ya29.abcSecret123');
    expect(sanitized).not.toContain('1//0gSuperSecretRefreshToken999');
    expect(sanitized).not.toContain('SECRET12345');

    const { verification } = await verifySystemConnections({ runLivePing: false });
    const serialized = JSON.stringify(verification);
    expect(serialized).not.toContain('BEGIN PRIVATE KEY');
    expect(serialized).not.toContain('GOOGLE_DRIVE_CLIENT_SECRET=');
    expect(Array.isArray(verification.disabledPrivilegedActions)).toBe(true);
  });

  it('enforces Vercel 4.5 MB safe chunking/streaming bounds and keeps server secrets out of .env.example & src/', () => {
    expect(DEFAULT_CHUNK_SIZE_BYTES).toBe(2 * 1024 * 1024);
    expect(MAX_CHUNK_REQUEST_BYTES).toBe(3 * 1024 * 1024);
    expect(DOWNLOAD_STREAM_SLICE_BYTES).toBe(3 * 1024 * 1024);
    expect(MAX_UPLOAD_PDF_BYTES).toBe(20 * 1024 * 1024);
    expect(DEFAULT_CHUNK_SIZE_BYTES).toBeLessThan(4.5 * 1024 * 1024);
    expect(DOWNLOAD_STREAM_SLICE_BYTES).toBeLessThan(4.5 * 1024 * 1024);

    const root = process.cwd();
    const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    expect(envExample).toContain('VITE_FIREBASE_DATABASE_ID=(default)');
    expect(envExample).toContain('VITE_USE_FIREBASE_EMULATOR=false');
    expect(envExample).toContain('VITE_BACKEND_API_URL=/api');
    expect(envExample).toContain('FIREBASE_PROJECT_ID=yingo-e-filling');
    expect(envExample).not.toContain('BEGIN PRIVATE KEY');
    expect(envExample).not.toContain('1//0');
    expect(envExample).not.toContain('GOCSPX-');
  });
});
