import { describe, expect, it } from 'vitest';
import healthHandler from '../../api/health/index';
import numberingHandler from '../../api/numbering/index';
import {
  DEFAULT_CHUNK_SIZE_BYTES,
  DOWNLOAD_STREAM_SLICE_BYTES,
  getConfigurationStatus,
  MAX_UPLOAD_PDF_BYTES,
} from '../../server/config';
import { DriveSessionInitSchema, NumberingActionSchema } from '../../server/validation';
import type { ApiRequest, ApiResponse } from '../../server/http';

function createMockRes() {
  const headers: Record<string, string> = {};
  let body = '';
  let ended = false;
  const mock = {
    statusCode: 200,
    get headersSent() {
      return ended;
    },
    get writableEnded() {
      return ended;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return mock;
    },
    end(chunk?: unknown) {
      if (chunk !== undefined) {
        body += typeof chunk === 'string' ? chunk : String(chunk);
      }
      ended = true;
      return mock;
    },
    getHeaders() {
      return headers;
    },
    getJson<T>() {
      return JSON.parse(body || '{}') as T;
    },
  };
  return mock as unknown as ApiResponse & {
    getHeaders: () => Record<string, string>;
    getJson: <T>() => T;
  };
}

describe('Server API Contracts, 20 MiB Chunk Validation & Configuration Guards', () => {
  it('returns clear configurationRequired status from GET /api/health without leaking secrets', async () => {
    const status = getConfigurationStatus();
    expect(status.firebaseProjectId.length).toBeGreaterThan(0);

    const req = {
      method: 'GET',
      headers: { origin: 'http://localhost:3000' },
      query: {},
    } as unknown as ApiRequest;
    const res = createMockRes();
    await healthHandler(req, res);

    expect(res.statusCode).toBe(200);
    const json = res.getJson<{
      configurationRequired: boolean;
      maxUploadBytes: number;
      chunkSizeBytes: number;
      downloadSliceBytes: number;
      missingAdminEnvVars: string[];
    }>();
    expect(json.maxUploadBytes).toBe(MAX_UPLOAD_PDF_BYTES);
    expect(json.chunkSizeBytes).toBe(DEFAULT_CHUNK_SIZE_BYTES);
    expect(json.downloadSliceBytes).toBe(DOWNLOAD_STREAM_SLICE_BYTES);
    expect(Array.isArray(json.missingAdminEnvVars)).toBe(true);
    expect(JSON.stringify(json)).not.toContain('BEGIN PRIVATE KEY');
  });

  it('rejects unconfigured/unauthenticated POST /api/numbering with structured JSON error (503 or 401)', async () => {
    const req = {
      method: 'POST',
      headers: { origin: 'http://localhost:3000' },
      body: { action: 'allocate_single' },
    } as unknown as ApiRequest;
    const res = createMockRes();
    await numberingHandler(req, res);

    expect([401, 503]).toContain(res.statusCode);
    const json = res.getJson<{ ok: boolean; error: { code: string; message: string } }>();
    expect(json.ok).toBe(false);
    expect(['CONFIGURATION_REQUIRED', 'MISSING_TOKEN', 'MISSING_AUTH_TOKEN']).toContain(json.error.code);
  });

  it('enforces 20 MiB Drive session limit and rejects path-traversal or oversized payloads', () => {
    const validInit = DriveSessionInitSchema.safeParse({
      parentCollection: 'inbound_documents',
      parentDocumentId: 'inb_12345',
      category: 'inbound',
      fileName: 'หนังสือรับทดสอบ.pdf',
      contentType: 'application/pdf',
      sizeBytes: 20 * 1024 * 1024,
      fileHash: 'a'.repeat(64),
      fiscalYear: 2570,
    });
    expect(validInit.success).toBe(true);

    const overLimit = DriveSessionInitSchema.safeParse({
      parentCollection: 'inbound_documents',
      parentDocumentId: 'inb_12345',
      category: 'inbound',
      fileName: 'huge.pdf',
      contentType: 'application/pdf',
      sizeBytes: 20 * 1024 * 1024 + 1,
      fileHash: 'a'.repeat(64),
      fiscalYear: 2570,
    });
    expect(overLimit.success).toBe(false);

    const traversal = DriveSessionInitSchema.safeParse({
      parentCollection: 'inbound_documents',
      parentDocumentId: '../../etc/passwd',
      category: 'inbound',
      fileName: 'x.pdf',
      contentType: 'application/pdf',
      sizeBytes: 1024,
      fileHash: 'a'.repeat(64),
      fiscalYear: 2570,
    });
    expect(traversal.success).toBe(false);

    const validAlloc = NumberingActionSchema.safeParse({
      action: 'allocate_single',
      series: 'INBOUND',
      collectionName: 'inbound_documents',
      documentDate: '2026-10-15',
      requestId: 'req_123456',
      fields: { subject: 'ทดสอบออกเลข' },
    });
    expect(validAlloc.success).toBe(true);
  });
});
