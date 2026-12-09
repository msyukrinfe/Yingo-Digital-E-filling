import type { IncomingMessage, ServerResponse } from 'http';
import { ConfigRequiredError, getServerConfig, HttpApiError } from './config';

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

export interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (payload: unknown) => void;
  send?: (body: unknown) => void;
}

export function getHeader(req: ApiRequest, name: string): string {
  const val = req.headers[name.toLowerCase()];
  if (Array.isArray(val)) return val[0] || '';
  return typeof val === 'string' ? val : '';
}

export function getQueryParam(req: ApiRequest, key: string): string {
  if (req.query && key in req.query) {
    const val = req.query[key];
    return Array.isArray(val) ? val[0] || '' : val || '';
  }
  const url = new URL(req.url || '/', 'http://localhost');
  return url.searchParams.get(key) || '';
}

export function applySecurityHeaders(req: ApiRequest, res: ApiResponse): void {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const origin = getHeader(req, 'origin');
  if (origin) {
    const { allowedOrigins } = getServerConfig();
    if (allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, Content-Range, Range'
      );
      res.setHeader('Vary', 'Origin');
    }
  }
}

export function handlePreflight(req: ApiRequest, res: ApiResponse): boolean {
  applySecurityHeaders(req, res);
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return true;
  }
  return false;
}

export function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

export function handleApiError(res: ApiResponse, error: unknown): void {
  if (error instanceof ConfigRequiredError) {
    sendJson(res, 503, {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
        missingEnvVars: error.missingEnvVars,
      },
    });
    return;
  }
  if (error instanceof HttpApiError) {
    sendJson(res, error.status, {
      ok: false,
      error: {
        code: error.code,
        message: error.message,
      },
    });
    return;
  }
  const message = error instanceof Error ? error.message : 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์';
  sendJson(res, 500, {
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      message,
    },
  });
}

export async function readRawBody(req: ApiRequest, maxBytes: number): Promise<Buffer> {
  if (Buffer.isBuffer(req.body)) {
    if (req.body.byteLength > maxBytes) {
      throw new HttpApiError(413, 'PAYLOAD_TOO_LARGE', `ขนาดข้อมูลเกินขีดจำกัด ${maxBytes} ไบต์`);
    }
    return req.body;
  }
  if (req.body instanceof Uint8Array) {
    if (req.body.byteLength > maxBytes) {
      throw new HttpApiError(413, 'PAYLOAD_TOO_LARGE', `ขนาดข้อมูลเกินขีดจำกัด ${maxBytes} ไบต์`);
    }
    return Buffer.from(req.body);
  }
  if (typeof req.body === 'string') {
    const buf = Buffer.from(req.body, 'utf8');
    if (buf.byteLength > maxBytes) {
      throw new HttpApiError(413, 'PAYLOAD_TOO_LARGE', `ขนาดข้อมูลเกินขีดจำกัด ${maxBytes} ไบต์`);
    }
    return buf;
  }

  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.byteLength;
      if (total > maxBytes) {
        reject(new HttpApiError(413, 'PAYLOAD_TOO_LARGE', `ขนาดข้อมูลเกินขีดจำกัด ${maxBytes} ไบต์`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', (err) => reject(err));
  });
}

export async function parseJsonBody<T = Record<string, unknown>>(
  req: ApiRequest,
  maxBytes = 2 * 1024 * 1024
): Promise<T> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) && !(req.body instanceof Uint8Array)) {
    return req.body as T;
  }
  const raw = await readRawBody(req, maxBytes);
  const text = raw.toString('utf8').trim();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpApiError(400, 'INVALID_JSON', 'รูปแบบข้อมูล JSON ไม่ถูกต้อง');
  }
}
