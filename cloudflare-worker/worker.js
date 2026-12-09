/**
 * YINGO E-SARABAN DIGITAL — Cloudflare Workers Free Edge Adapter (0 THB)
 * Standalone REST + Web Crypto Edge Backend (NO Google Apps Script, NO KV/DO/R2/Queues).
 * Designed for Cloudflare Workers Free Plan: 100,000 req/day, 10 ms CPU budget per invocation.
 *
 * Usage:
 *   Set frontend VITE_BACKEND_API_URL=https://<worker>.workers.dev/api
 *   Deploy via `npx wrangler deploy` inside `cloudflare-worker/` or Cloudflare Dashboard.
 */

const BOOTSTRAPPED_ADMIN_EMAIL = 'm.syukrinfe@gmail.com';
const MAX_UPLOAD_PDF_BYTES = 20 * 1024 * 1024;
const DEFAULT_CHUNK_SIZE_BYTES = 2 * 1024 * 1024;
const MAX_CHUNK_REQUEST_BYTES = 3 * 1024 * 1024;
const DOWNLOAD_STREAM_SLICE_BYTES = 3 * 1024 * 1024;
const UPLOAD_SESSION_TTL_MS = 60 * 60 * 1000;
const ROOT_DRIVE_FOLDER_NAME = 'YINGO E-SARABAN DIGITAL';

const CATEGORY_FOLDER_MAP = {
  inbound: '01 หนังสือรับ',
  outbound: '02 หนังสือส่ง',
  orders: '03 คำสั่งสถานศึกษา',
  certificates: '04 หนังสือรับรอง',
  diplomas: '05 วุฒิบัตร',
  awards: '06 เกียรติบัตร',
  'endorsement-annotated': '07 หนังสือฉบับเกษียน',
  'endorsement-drafts': '07 หนังสือฉบับเกษียน',
  'task-evidence': '08 หลักฐานการปฏิบัติงาน',
  miscellaneous: '09 เอกสารอื่น ๆ',
};

const DRIVE_SUBFOLDER_NAMES = [
  '01 หนังสือรับ',
  '02 หนังสือส่ง',
  '03 คำสั่งสถานศึกษา',
  '04 หนังสือรับรอง',
  '05 วุฒิบัตร',
  '06 เกียรติบัตร',
  '07 หนังสือฉบับเกษียน',
  '08 หลักฐานการปฏิบัติงาน',
  '09 เอกสารอื่น ๆ',
  'System Backup',
];

const DEFAULT_POLICIES = {
  INBOUND: { id: 'INBOUND', series: 'INBOUND', prefix: 'รับ', formatTemplate: '{prefix} {seq}/{year}', resetCycle: 'FISCAL_YEAR', startingNumber: 1, padding: 4, allowManual: true },
  OUTBOUND: { id: 'OUTBOUND', series: 'OUTBOUND', prefix: 'ศธ 07119/', formatTemplate: '{prefix}{seq}', resetCycle: 'FISCAL_YEAR', startingNumber: 1, padding: 0, allowManual: true },
  ORDER: { id: 'ORDER', series: 'ORDER', prefix: 'คำสั่ง สกร.ยอ. ', formatTemplate: '{prefix}{seq}/{year}', resetCycle: 'CALENDAR_YEAR', startingNumber: 1, padding: 0, allowManual: true },
  CERTIFICATE: { id: 'CERTIFICATE', series: 'CERTIFICATE', prefix: 'ที่ ศธ 07119/ร.', formatTemplate: '{prefix}{seq}/{year}', resetCycle: 'CALENDAR_YEAR', startingNumber: 1, padding: 0, allowManual: false },
  DIPLOMA: { id: 'DIPLOMA', series: 'DIPLOMA', prefix: 'วบ.ยอ.', formatTemplate: '{prefix}{seq}/{year}', resetCycle: 'CALENDAR_YEAR', startingNumber: 1, padding: 4, allowManual: false },
  AWARD: { id: 'AWARD', series: 'AWARD', prefix: 'กบ.ยอ.', formatTemplate: '{prefix}{seq}/{year}', resetCycle: 'CALENDAR_YEAR', startingNumber: 1, padding: 4, allowManual: false },
};

const ALLOWED_TASK_TRANSITIONS = {
  ASSIGNED: ['ACKNOWLEDGED', 'IN_PROGRESS', 'CANCELLED'],
  ACKNOWLEDGED: ['IN_PROGRESS', 'SUBMITTED', 'CANCELLED'],
  IN_PROGRESS: ['IN_PROGRESS', 'SUBMITTED', 'CANCELLED'],
  SUBMITTED: ['APPROVED', 'REVISION_REQUIRED'],
  REVISION_REQUIRED: ['IN_PROGRESS', 'SUBMITTED', 'CANCELLED'],
  APPROVED: [],
  CANCELLED: [],
};

// Isolate-level short-lived caches to stay well below Cloudflare's 10 ms CPU limit
let cachedJwks = null;
let cachedJwksExp = 0;
let cachedServiceToken = null;
let cachedServiceTokenExp = 0;
let cachedDriveToken = null;
let cachedDriveTokenExp = 0;

class WorkerError extends Error {
  constructor(status, code, message, missingEnvVars = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.missingEnvVars = missingEnvVars;
  }
}

function getEnv(env, key) {
  return String(env[key] || '').trim();
}

function getConfigStatus(env) {
  const projectId = getEnv(env, 'FIREBASE_PROJECT_ID') || 'yingo-e-filling';
  const databaseId = getEnv(env, 'FIREBASE_DATABASE_ID') || '(default)';
  const missingAdminEnvVars = [];
  if (!getEnv(env, 'FIREBASE_PROJECT_ID')) missingAdminEnvVars.push('FIREBASE_PROJECT_ID');
  if (!getEnv(env, 'FIREBASE_CLIENT_EMAIL')) missingAdminEnvVars.push('FIREBASE_CLIENT_EMAIL');
  if (!getEnv(env, 'FIREBASE_PRIVATE_KEY')) missingAdminEnvVars.push('FIREBASE_PRIVATE_KEY');

  const missingDriveEnvVars = [];
  if (!getEnv(env, 'GOOGLE_DRIVE_CLIENT_ID')) missingDriveEnvVars.push('GOOGLE_DRIVE_CLIENT_ID');
  if (!getEnv(env, 'GOOGLE_DRIVE_CLIENT_SECRET')) missingDriveEnvVars.push('GOOGLE_DRIVE_CLIENT_SECRET');
  if (!getEnv(env, 'GOOGLE_DRIVE_REFRESH_TOKEN')) missingDriveEnvVars.push('GOOGLE_DRIVE_REFRESH_TOKEN');

  return {
    projectId,
    databaseId,
    adminConfigured: missingAdminEnvVars.length === 0,
    driveConfigured: missingDriveEnvVars.length === 0,
    cronConfigured: Boolean(getEnv(env, 'CRON_SECRET')),
    missingAdminEnvVars,
    missingDriveEnvVars,
  };
}

function resolveCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowedList = String(
    env.ALLOWED_ORIGINS ||
      'https://yingo-e-filling.web.app,https://yingo-e-filling.firebaseapp.com,http://localhost:3000'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const isAllowed = origin && allowedList.includes(origin);
  return {
    'Access-Control-Allow-Origin': isAllowed ? origin : allowedList[0] || '',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Content-Range, Range',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, Content-Disposition',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(corsHeaders, status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function base64UrlToUint8(b64u) {
  const padded = b64u.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64u.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function uint8ToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function strToBase64Url(str) {
  return uint8ToBase64Url(new TextEncoder().encode(str));
}

function pemToArrayBuffer(pem) {
  const clean = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

async function getFirebaseJwks() {
  if (cachedJwks && Date.now() < cachedJwksExp) return cachedJwks;
  const resp = await fetch(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new WorkerError(502, 'JWK_FETCH_FAILED', 'ไม่สามารถโหลดคีย์ตรวจสอบยืนยันตัวตนจาก Google ได้');
  }
  const json = await resp.json();
  cachedJwks = json.keys || [];
  cachedJwksExp = Date.now() + 30 * 60 * 1000;
  return cachedJwks;
}

async function verifyFirebaseIdToken(token, projectId) {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new WorkerError(401, 'INVALID_TOKEN', 'โทเค็นยืนยันตัวตนไม่ถูกต้อง');
  }
  const header = JSON.parse(new TextDecoder().decode(base64UrlToUint8(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(base64UrlToUint8(parts[1])));
  if (header.alg !== 'RS256' || !header.kid) {
    throw new WorkerError(401, 'INVALID_TOKEN_ALG', 'อัลกอริทึมโทเค็นไม่ถูกต้อง');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId || payload.iss !== `https://securetoken.googleapis.com/${projectId}`) {
    throw new WorkerError(401, 'TOKEN_AUDIENCE_MISMATCH', 'โทเค็นไม่ตรงกับโปรเจกต์ Firebase');
  }
  if (!payload.sub || typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new WorkerError(401, 'TOKEN_EXPIRED', 'เซสชันการเข้าสู่ระบบหมดอายุแล้ว');
  }
  if (payload.email_verified !== true) {
    throw new WorkerError(403, 'EMAIL_NOT_VERIFIED', 'กรุณายืนยันอีเมลก่อนเข้าใช้งานระบบ');
  }

  const keys = await getFirebaseJwks();
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new WorkerError(401, 'JWK_NOT_FOUND', 'ไม่พบคีย์สาธารณะสำหรับตรวจสอบโทเค็น');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const sig = base64UrlToUint8(parts[2]);
  const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, sig, signedData);
  if (!valid) {
    throw new WorkerError(401, 'TOKEN_SIGNATURE_INVALID', 'ลายเซ็นโทเค็นไม่ถูกต้อง');
  }

  return payload;
}

async function getServiceAccountAccessToken(env) {
  if (cachedServiceToken && Date.now() < cachedServiceTokenExp) {
    return cachedServiceToken;
  }
  const cfg = getConfigStatus(env);
  if (!cfg.adminConfigured) {
    throw new WorkerError(
      503,
      'CONFIGURATION_REQUIRED',
      `ระบบหลังบ้านยังตั้งค่า Environment Variables ไม่ครบถ้วน (${cfg.missingAdminEnvVars.join(', ')})`,
      cfg.missingAdminEnvVars
    );
  }

  const clientEmail = getEnv(env, 'FIREBASE_CLIENT_EMAIL');
  const privateKeyPem = getEnv(env, 'FIREBASE_PRIVATE_KEY');
  const nowSec = Math.floor(Date.now() / 1000);
  const jwtHeader = strToBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const jwtClaim = strToBase64Url(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      exp: nowSec + 3600,
      iat: nowSec,
    })
  );
  const unsigned = `${jwtHeader}.${jwtClaim}`;
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(unsigned)
  );
  const assertion = `${unsigned}.${uint8ToBase64Url(new Uint8Array(sigBuf))}`;

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const json = await resp.json();
  if (!resp.ok || !json.access_token) {
    throw new WorkerError(502, 'SA_OAUTH_ERROR', json.error_description || 'ไม่สามารถรับ Service Account token ได้');
  }
  cachedServiceToken = json.access_token;
  cachedServiceTokenExp = Date.now() + Math.max(60, (json.expires_in || 3600) - 90) * 1000;
  return cachedServiceToken;
}

async function getDriveAccessToken(env) {
  if (cachedDriveToken && Date.now() < cachedDriveTokenExp) {
    return cachedDriveToken;
  }
  const cfg = getConfigStatus(env);
  if (!cfg.driveConfigured) {
    throw new WorkerError(
      503,
      'CONFIGURATION_REQUIRED',
      `ยังไม่ได้ตั้งค่า Google Drive API v3 OAuth 2.0 (${cfg.missingDriveEnvVars.join(', ')})`,
      cfg.missingDriveEnvVars
    );
  }
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: getEnv(env, 'GOOGLE_DRIVE_CLIENT_ID'),
      client_secret: getEnv(env, 'GOOGLE_DRIVE_CLIENT_SECRET'),
      refresh_token: getEnv(env, 'GOOGLE_DRIVE_REFRESH_TOKEN'),
      grant_type: 'refresh_token',
    }),
  });
  const json = await resp.json();
  if (!resp.ok || !json.access_token) {
    throw new WorkerError(502, 'DRIVE_OAUTH_ERROR', json.error_description || 'ไม่สามารถแลก Drive access token ได้');
  }
  cachedDriveToken = json.access_token;
  cachedDriveTokenExp = Date.now() + Math.max(60, (json.expires_in || 3600) - 90) * 1000;
  return cachedDriveToken;
}

// =========================================================================
// Minimal Firestore REST Encoding/Decoding (zero third-party libs)
// =========================================================================
function encodeFsValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (val && typeof val === 'object' && val.__serverTimestamp) {
    return { timestampValue: new Date().toISOString() };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeFsValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = encodeFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeFsValue(fv) {
  if (!fv || typeof fv !== 'object') return null;
  if ('nullValue' in fv) return null;
  if ('stringValue' in fv) return fv.stringValue;
  if ('booleanValue' in fv) return Boolean(fv.booleanValue);
  if ('integerValue' in fv) return Number(fv.integerValue);
  if ('doubleValue' in fv) return Number(fv.doubleValue);
  if ('timestampValue' in fv) return fv.timestampValue;
  if ('arrayValue' in fv) return (fv.arrayValue.values || []).map((v) => decodeFsValue(v));
  if ('mapValue' in fv) {
    const out = {};
    for (const [k, v] of Object.entries(fv.mapValue.fields || {})) {
      out[k] = decodeFsValue(v);
    }
    return out;
  }
  return null;
}

function decodeFsDoc(doc) {
  const out = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = decodeFsValue(v);
  }
  return out;
}

function fsBaseUrl(env) {
  const cfg = getConfigStatus(env);
  return `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${encodeURIComponent(cfg.databaseId)}/documents`;
}

function fsDocName(env, collection, docId) {
  const cfg = getConfigStatus(env);
  return `projects/${cfg.projectId}/databases/${cfg.databaseId}/documents/${collection}/${docId}`;
}

async function fsGetDoc(env, collection, docId) {
  const token = await getServiceAccountAccessToken(env);
  const resp = await fetch(`${fsBaseUrl(env)}/${collection}/${docId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (resp.status === 404) return null;
  if (!resp.ok) {
    const errText = await resp.text();
    throw new WorkerError(502, 'FIRESTORE_REST_ERROR', `Firestore GET error (${resp.status}): ${errText.slice(0, 180)}`);
  }
  const raw = await resp.json();
  return { data: decodeFsDoc(raw), updateTime: raw.updateTime };
}

async function fsPatchDoc(env, collection, docId, updates, existingCheck) {
  const token = await getServiceAccountAccessToken(env);
  const keys = Object.keys(updates);
  const params = new URLSearchParams();
  for (const k of keys) params.append('updateMask.fieldPaths', k);
  if (existingCheck === true) params.set('currentDocument.exists', 'true');
  if (existingCheck === false) params.set('currentDocument.exists', 'false');

  const fields = {};
  for (const [k, v] of Object.entries(updates)) {
    if (v !== undefined) fields[k] = encodeFsValue(v);
  }
  const resp = await fetch(`${fsBaseUrl(env)}/${collection}/${docId}?${params.toString()}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new WorkerError(502, 'FIRESTORE_PATCH_ERROR', `Firestore PATCH error (${resp.status}): ${errText.slice(0, 180)}`);
  }
  return resp.json();
}

async function fsCommit(env, writes) {
  const token = await getServiceAccountAccessToken(env);
  const cfg = getConfigStatus(env);
  const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${encodeURIComponent(cfg.databaseId)}/documents:commit`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    if (resp.status === 409 || resp.status === 412) {
      throw new WorkerError(409, 'TX_CONFLICT', 'เกิดการแก้ไขพร้อมกัน กรุณาลองใหม่อีกครั้ง');
    }
    throw new WorkerError(502, 'FIRESTORE_COMMIT_ERROR', `Firestore Commit error (${resp.status}): ${errText.slice(0, 180)}`);
  }
  return resp.json();
}

async function fsQuerySimple(env, collectionId, field, op, value, pageSize = 20) {
  const token = await getServiceAccountAccessToken(env);
  const url = `${fsBaseUrl(env)}:runQuery`;
  const structuredQuery = {
    from: [{ collectionId }],
    limit: pageSize,
  };
  if (field && op && value !== undefined) {
    structuredQuery.where = {
      fieldFilter: {
        field: { fieldPath: field },
        op,
        value: encodeFsValue(value),
      },
    };
  }
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ structuredQuery }),
  });
  if (!resp.ok) return [];
  const rows = await resp.json();
  return rows.filter((r) => r.document).map((r) => decodeFsDoc(r.document));
}

function getBangkokDateKey() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

function serverId(prefix) {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}_${Date.now()}_${rand}`;
}

function getFiscalYearBEFromDateStr(dateStr) {
  const parts = String(dateStr).split('-').map(Number);
  const yearAD = parts[0] || new Date().getFullYear();
  const month = parts[1] || 1;
  const yearBE = yearAD + 543;
  return month >= 10 ? yearBE + 1 : yearBE;
}

function getCalendarYearBEFromDateStr(dateStr) {
  const yearAD = Number(String(dateStr).split('-')[0]) || new Date().getFullYear();
  return yearAD + 543;
}

function computePeriod(series, policy, dateStr) {
  const fiscalYear = getFiscalYearBEFromDateStr(dateStr);
  const calendarYear = getCalendarYearBEFromDateStr(dateStr);
  if (policy.resetCycle === 'NEVER') {
    return { fiscalYear, calendarYear, numberingYear: fiscalYear, numberingPeriodId: `${series}_ALL` };
  }
  if (policy.resetCycle === 'FISCAL_YEAR') {
    return { fiscalYear, calendarYear, numberingYear: fiscalYear, numberingPeriodId: `${series}_FY_${fiscalYear}` };
  }
  return { fiscalYear, calendarYear, numberingYear: calendarYear, numberingPeriodId: `${series}_CY_${calendarYear}` };
}

function formatNumberFromPolicy(policy, seq, numberingYear) {
  const paddedSeq = policy.padding > 0 ? String(seq).padStart(policy.padding, '0') : String(seq);
  return policy.formatTemplate
    .replace(/\{prefix\}/g, policy.prefix || '')
    .replace(/\{seq\}/g, paddedSeq)
    .replace(/\{year\}/g, String(numberingYear))
    .replace(/\{suffix\}/g, policy.suffix || '');
}

async function sha256Hex(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function requireCaller(request, env) {
  const cfg = getConfigStatus(env);
  if (!cfg.adminConfigured) {
    throw new WorkerError(
      503,
      'CONFIGURATION_REQUIRED',
      `ระบบหลังบ้านยังตั้งค่า Environment Variables ไม่ครบถ้วน (${cfg.missingAdminEnvVars.join(', ')})`,
      cfg.missingAdminEnvVars
    );
  }
  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new WorkerError(401, 'MISSING_AUTH_TOKEN', 'กรุณาส่ง Authorization Bearer ID Token');
  }
  const decoded = await verifyFirebaseIdToken(authHeader.slice(7).trim(), cfg.projectId);
  const userDoc = await fsGetDoc(env, 'users', decoded.sub);
  const email = String(decoded.email || '').toLowerCase();
  const isBoot = email === BOOTSTRAPPED_ADMIN_EMAIL;

  if (!userDoc) {
    if (isBoot) {
      return {
        uid: decoded.sub,
        email,
        displayName: decoded.name || 'ผู้ดูแลระบบหลัก',
        roles: ['SYSTEM_ADMIN', 'DIRECTOR', 'SARABAN_OFFICER'],
        isAdmin: true,
        isDirector: true,
        isSaraban: true,
        departmentId: 'dept_admin',
        departmentName: 'งานบริหารทั่วไป',
      };
    }
    throw new WorkerError(403, 'USER_PROFILE_MISSING', 'ไม่พบข้อมูลบัญชีผู้ใช้งานในระบบ');
  }

  const u = userDoc.data;
  if (!isBoot && u.accountStatus !== 'ACTIVE') {
    throw new WorkerError(403, 'ACCOUNT_NOT_ACTIVE', 'บัญชีของท่านยังไม่ได้รับการอนุมัติหรือถูกระงับการใช้งาน');
  }
  const roles = Array.isArray(u.roles) ? u.roles : [];
  return {
    uid: decoded.sub,
    email,
    displayName: String(u.displayName || email),
    roles,
    isAdmin: isBoot || roles.includes('SYSTEM_ADMIN'),
    isDirector: isBoot || roles.includes('DIRECTOR'),
    isSaraban: isBoot || roles.includes('SARABAN_OFFICER'),
    departmentId: String(u.departmentId || 'dept_general'),
    departmentName: String(u.departmentName || 'งานบริหารทั่วไป'),
  };
}

function assertRole(caller, allowed) {
  if (caller.isAdmin) return;
  if (!allowed.some((r) => caller.roles.includes(r))) {
    throw new WorkerError(403, 'INSUFFICIENT_ROLE', `ต้องมีสิทธิ์ ${allowed.join(' หรือ ')} จึงจะดำเนินการได้`);
  }
}

function canAccessDoc(caller, data) {
  if (caller.isAdmin || caller.isDirector || caller.isSaraban) return true;
  if (data.ownerUid === caller.uid || data.uploadedByUid === caller.uid || data.createdByUid === caller.uid) return true;
  if (Array.isArray(data.assignedUids) && data.assignedUids.includes(caller.uid)) return true;
  if (Array.isArray(data.authorizedUids) && data.authorizedUids.includes(caller.uid)) return true;
  if (Array.isArray(data.assignedToUids) && data.assignedToUids.includes(caller.uid)) return true;
  return false;
}

async function recordUsage(env, counterField) {
  const dateKey = getBangkokDateKey();
  const cfg = getConfigStatus(env);
  const name = fsDocName(env, 'system_usage_daily', dateKey);
  const nowIso = new Date().toISOString();
  try {
    await fsCommit(env, [
      {
        update: {
          name,
          fields: {
            id: { stringValue: dateKey },
            date: { stringValue: dateKey },
            updatedAt: { timestampValue: nowIso },
          },
        },
        updateMask: { fieldPaths: ['id', 'date', 'updatedAt'] },
      },
      {
        transform: {
          document: name,
          fieldTransforms: [
            { fieldPath: 'totalApiRequests', increment: { integerValue: '1' } },
            { fieldPath: counterField, increment: { integerValue: '1' } },
          ],
        },
      },
    ]);
  } catch {
    // Non-fatal usage logging
  }
}

// =========================================================================
// Google Drive API v3 Helpers
// =========================================================================
async function findOrCreateDriveFolder(token, name, parentId) {
  const escaped = name.replace(/'/g, "\\'");
  const q = parentId
    ? `name='${escaped}' and mimeType='application/vnd.google-apps.folder' and trashed=false and '${parentId}' in parents`
    : `name='${escaped}' and mimeType='application/vnd.google-apps.folder' and trashed=false and 'root' in parents`;
  const searchResp = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=1`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (searchResp.ok) {
    const data = await searchResp.json();
    if (data.files && data.files.length > 0) return data.files[0].id;
  }
  const createResp = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  if (!createResp.ok) {
    throw new WorkerError(502, 'DRIVE_FOLDER_ERROR', `ไม่สามารถสร้างโฟลเดอร์ Google Drive: ${name}`);
  }
  const created = await createResp.json();
  return created.id;
}

async function ensureFolders(env) {
  const token = await getDriveAccessToken(env);
  const rootId =
    getEnv(env, 'GOOGLE_DRIVE_ROOT_FOLDER_ID') ||
    (await findOrCreateDriveFolder(token, ROOT_DRIVE_FOLDER_NAME, null));
  const subfolders = {};
  for (const name of DRIVE_SUBFOLDER_NAMES) {
    subfolders[name] = await findOrCreateDriveFolder(token, name, rootId);
  }
  return { rootFolderId: rootId, subfolders, token };
}

async function resolveDocFolderId(env, category, fiscalYear, docId) {
  const token = await getDriveAccessToken(env);
  const rootId =
    getEnv(env, 'GOOGLE_DRIVE_ROOT_FOLDER_ID') ||
    (await findOrCreateDriveFolder(token, ROOT_DRIVE_FOLDER_NAME, null));
  const catName = CATEGORY_FOLDER_MAP[category] || '09 เอกสารอื่น ๆ';
  const catId = await findOrCreateDriveFolder(token, catName, rootId);
  const fyId = await findOrCreateDriveFolder(token, `ปีงบประมาณ พ.ศ. ${fiscalYear}`, catId);
  return findOrCreateDriveFolder(token, docId, fyId);
}

// =========================================================================
// FCM HTTP v1 Notification Helper (Zero Cost)
// =========================================================================
async function dispatchPushOutbox(env, maxCount = 20) {
  const cfg = getConfigStatus(env);
  const items = await fsQuerySimple(env, 'notification_outbox', 'status', 'EQUAL', 'PENDING', maxCount);
  if (!items.length) return { processed: 0, sent: 0, failed: 0 };

  const saToken = await getServiceAccountAccessToken(env);
  let sent = 0;
  let failed = 0;

  for (const item of items) {
    const devs = await fsQuerySimple(env, 'device_registrations', 'uid', 'EQUAL', item.recipientUid, 10);
    if (!devs.length) {
      await fsPatchDoc(env, 'notification_outbox', item.id, { status: 'SENT' }, true);
      sent++;
      continue;
    }
    let anySuccess = false;
    for (const dev of devs) {
      if (!dev.fcmToken) continue;
      const resp = await fetch(`https://fcm.googleapis.com/v1/projects/${cfg.projectId}/messages:send`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${saToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: {
            token: dev.fcmToken,
            notification: {
              title: item.genericTitle || 'YINGO E-SARABAN DIGITAL',
              body: item.genericBody || 'มีการแจ้งเตือนใหม่ในระบบสารบรรณอิเล็กทรอนิกส์',
            },
            data: { targetRoute: item.targetRoute || '/notifications' },
          },
        }),
      });
      if (resp.ok) anySuccess = true;
    }
    await fsPatchDoc(
      env,
      'notification_outbox',
      item.id,
      { status: anySuccess ? 'SENT' : 'FAILED' },
      true
    );
    if (anySuccess) sent++;
    else failed++;
  }
  if (sent > 0) await recordUsage(env, 'pushDispatches');
  return { processed: items.length, sent, failed };
}

// =========================================================================
// Main Fetch + Cron Handlers
// =========================================================================
export default {
  async fetch(request, env, ctx) {
    const cors = resolveCorsHeaders(request, env);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      const url = new URL(request.url);
      const subPath = url.pathname.replace(/^\/api(?=\/|$)/, '') || '/';

      // 1. Health Endpoint
      if ((subPath === '/health' || subPath === '/') && request.method === 'GET') {
        const cfg = getConfigStatus(env);
        let driveQuota = {
          quotaAvailable: false,
          limitBytes: null,
          usageBytes: null,
          usageInDriveBytes: null,
          note: `Configuration Required: ${cfg.missingDriveEnvVars.join(', ')}`,
        };
        if (cfg.driveConfigured) {
          try {
            const dt = await getDriveAccessToken(env);
            const qResp = await fetch('https://www.googleapis.com/drive/v3/about?fields=storageQuota,user(emailAddress)', {
              headers: { Authorization: `Bearer ${dt}` },
            });
            if (qResp.ok) {
              const qJson = await qResp.json();
              driveQuota = {
                quotaAvailable: true,
                limitBytes: qJson.storageQuota?.limit ? Number(qJson.storageQuota.limit) : null,
                usageBytes: qJson.storageQuota?.usage ? Number(qJson.storageQuota.usage) : 0,
                usageInDriveBytes: qJson.storageQuota?.usageInDrive ? Number(qJson.storageQuota.usageInDrive) : 0,
                ownerEmail: qJson.user?.emailAddress || undefined,
              };
            }
          } catch (e) {
            driveQuota.note = e.message;
          }
        }
        return jsonResponse(cors, 200, {
          ok: cfg.adminConfigured && cfg.driveConfigured,
          configured: cfg.adminConfigured && cfg.driveConfigured,
          configurationRequired: !cfg.adminConfigured || !cfg.driveConfigured,
          service: 'yingo-saraban-cloudflare-worker',
          runtime: 'cloudflare-workers-free',
          projectId: cfg.projectId,
          adminConfigured: cfg.adminConfigured,
          driveConfigured: cfg.driveConfigured,
          cronConfigured: cfg.cronConfigured,
          missingAdminEnvVars: cfg.missingAdminEnvVars,
          missingDriveEnvVars: cfg.missingDriveEnvVars,
          maxUploadBytes: MAX_UPLOAD_PDF_BYTES,
          maxDraftBytes: 5 * 1024 * 1024,
          chunkSizeBytes: DEFAULT_CHUNK_SIZE_BYTES,
          downloadSliceBytes: DOWNLOAD_STREAM_SLICE_BYTES,
          driveQuota,
          checkedAt: new Date().toISOString(),
        });
      }

      // 2. Drive Chunked Resumable Session Init
      if (subPath === '/drive/session' && request.method === 'POST') {
        const caller = await requireCaller(request, env);
        const input = await request.json();
        if (input.category === 'endorsement-annotated' || input.category === 'endorsement-drafts') {
          assertRole(caller, ['DIRECTOR']);
        }
        if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes > MAX_UPLOAD_PDF_BYTES) {
          throw new WorkerError(400, 'FILE_TOO_LARGE', 'ขนาดไฟล์ต้องอยู่ระหว่าง 1 ไบต์ ถึง 20 MiB');
        }
        const lookupCol = input.parentCollection === 'document_endorsements' ? 'inbound_documents' : input.parentCollection;
        const parentDoc = await fsGetDoc(env, lookupCol, input.parentDocumentId);
        if (!parentDoc) {
          throw new WorkerError(404, 'PARENT_DOC_NOT_FOUND', 'ไม่พบเอกสารต้นทางสำหรับแนบไฟล์');
        }
        if (!canAccessDoc(caller, parentDoc.data)) {
          throw new WorkerError(403, 'FORBIDDEN_ACCESS', 'คุณไม่มีสิทธิ์เข้าถึงเอกสารต้นทางนี้');
        }

        const folderId = await resolveDocFolderId(env, input.category, input.fiscalYear, input.parentDocumentId);
        const driveToken = await getDriveAccessToken(env);
        const cleanName = String(input.fileName || 'document.pdf').replace(/[^\w.\-\u0E00-\u0E7F ]+/g, '_').slice(0, 250);

        const initResp = await fetch(
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,size,mimeType',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${driveToken}`,
              'Content-Type': 'application/json; charset=UTF-8',
              'X-Upload-Content-Type': input.contentType,
              'X-Upload-Content-Length': String(input.sizeBytes),
            },
            body: JSON.stringify({
              name: cleanName,
              parents: [folderId],
              mimeType: input.contentType,
            }),
          }
        );
        const sessionUri = initResp.headers.get('location');
        if (!initResp.ok || !sessionUri) {
          throw new WorkerError(502, 'DRIVE_SESSION_INIT_FAILED', 'ไม่สามารถเริ่ม Google Drive Resumable Session ได้');
        }

        const sessionId = serverId('upsess');
        const expiresAtMs = Date.now() + UPLOAD_SESSION_TTL_MS;
        const expiresAt = new Date(expiresAtMs).toISOString();
        await fsPatchDoc(
          env,
          'upload_sessions',
          sessionId,
          {
            sessionId,
            uid: caller.uid,
            parentCollection: input.parentCollection,
            parentDocumentId: input.parentDocumentId,
            category: input.category,
            fileName: cleanName,
            contentType: input.contentType,
            sizeBytes: input.sizeBytes,
            uploadedBytes: 0,
            chunkSizeBytes: DEFAULT_CHUNK_SIZE_BYTES,
            fileHash: input.fileHash,
            fiscalYear: input.fiscalYear,
            driveFolderId: folderId,
            driveSessionUri: sessionUri,
            status: 'ACTIVE',
            expiresAt,
            expiresAtMs,
            createdAt: { __serverTimestamp: true },
            updatedAt: { __serverTimestamp: true },
          },
          false
        );
        ctx.waitUntil(recordUsage(env, 'uploads'));
        return jsonResponse(cors, 200, {
          ok: true,
          data: {
            deduplicated: false,
            sessionId,
            chunkSizeBytes: DEFAULT_CHUNK_SIZE_BYTES,
            totalBytes: input.sizeBytes,
            expiresAt,
          },
        });
      }

      // 3. Drive Chunk Upload / Resume / Cancel
      if (subPath === '/drive/chunk') {
        const caller = await requireCaller(request, env);
        const sessionId = (url.searchParams.get('sessionId') || '').trim();
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(sessionId)) {
          throw new WorkerError(400, 'INVALID_SESSION_ID', 'รหัส Upload Session ไม่ถูกต้อง');
        }
        const sessSnap = await fsGetDoc(env, 'upload_sessions', sessionId);
        if (!sessSnap) throw new WorkerError(404, 'SESSION_NOT_FOUND', 'ไม่พบข้อมูล Upload Session');
        const sess = sessSnap.data;
        if (sess.uid !== caller.uid && !caller.isAdmin) {
          throw new WorkerError(403, 'SESSION_FORBIDDEN', 'คุณไม่มีสิทธิ์ใช้งาน Upload Session นี้');
        }

        if (request.method === 'GET') {
          const expired = Date.now() > Number(sess.expiresAtMs || 0);
          return jsonResponse(cors, 200, {
            ok: true,
            data: {
              sessionId: sess.sessionId,
              status: expired && sess.status === 'ACTIVE' ? 'EXPIRED' : sess.status,
              uploadedBytes: sess.uploadedBytes,
              totalBytes: sess.sizeBytes,
              chunkSizeBytes: sess.chunkSizeBytes,
              expiresAt: sess.expiresAt,
            },
          });
        }

        if (request.method === 'DELETE') {
          if (sess.status === 'ACTIVE' && sess.driveSessionUri) {
            await fetch(sess.driveSessionUri, { method: 'DELETE' }).catch(() => undefined);
            await fsPatchDoc(env, 'upload_sessions', sessionId, {
              status: 'CANCELLED',
              updatedAt: { __serverTimestamp: true },
            });
          }
          return jsonResponse(cors, 200, { ok: true, data: { sessionId, status: 'CANCELLED' } });
        }

        if (request.method !== 'PUT') {
          return jsonResponse(cors, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' } });
        }

        if (sess.status !== 'ACTIVE') {
          throw new WorkerError(409, 'SESSION_NOT_ACTIVE', `Upload Session อยู่ในสถานะ ${sess.status}`);
        }
        if (Date.now() > Number(sess.expiresAtMs || 0)) {
          await fsPatchDoc(env, 'upload_sessions', sessionId, { status: 'EXPIRED', updatedAt: { __serverTimestamp: true } });
          throw new WorkerError(410, 'UPLOAD_SESSION_EXPIRED', 'Upload Session หมดอายุแล้ว กรุณาเริ่มอัปโหลดใหม่');
        }

        const rangeHeader = (request.headers.get('Content-Range') || '').trim();
        const m = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(rangeHeader);
        if (!m || Number(m[3]) !== Number(sess.sizeBytes)) {
          throw new WorkerError(400, 'INVALID_CONTENT_RANGE', 'Content-Range ไม่ถูกต้องหรือขนาดไม่ตรงกับเซสชัน');
        }
        const endByte = Number(m[2]);
        const startByte = Number(m[1]);
        const expectedLen = endByte - startByte + 1;
        if (expectedLen > MAX_CHUNK_REQUEST_BYTES) {
          throw new WorkerError(413, 'CHUNK_TOO_LARGE', 'ขนาดชิ้นส่วนต่อคำขอเกิน 3 MiB');
        }

        const buf = await request.arrayBuffer();
        if (buf.byteLength !== expectedLen) {
          throw new WorkerError(400, 'CHUNK_LENGTH_MISMATCH', 'ความยาวไบต์ไม่ตรงกับ Content-Range');
        }

        const drivePut = await fetch(sess.driveSessionUri, {
          method: 'PUT',
          headers: {
            'Content-Length': String(buf.byteLength),
            'Content-Range': rangeHeader,
          },
          body: buf,
        });

        if (drivePut.status === 308) {
          await fsPatchDoc(env, 'upload_sessions', sessionId, {
            uploadedBytes: endByte + 1,
            updatedAt: { __serverTimestamp: true },
          });
          return jsonResponse(cors, 200, {
            ok: true,
            data: { completed: false, uploadedBytes: endByte + 1, totalBytes: sess.sizeBytes },
          });
        }

        if (!drivePut.ok) {
          throw new WorkerError(502, 'DRIVE_CHUNK_FAILED', `Google Drive chunk upload failed (${drivePut.status})`);
        }

        const driveFile = await drivePut.json();
        await fsPatchDoc(env, 'upload_sessions', sessionId, {
          status: 'COMPLETED',
          uploadedBytes: sess.sizeBytes,
          driveFileId: driveFile.id,
          updatedAt: { __serverTimestamp: true },
        });
        ctx.waitUntil(recordUsage(env, 'uploads'));

        return jsonResponse(cors, 200, {
          ok: true,
          data: {
            completed: true,
            driveFileId: driveFile.id,
            driveFolderId: sess.driveFolderId,
            storagePath: `gdrive://${driveFile.id}`,
            fileHash: sess.fileHash,
            sizeBytes: sess.sizeBytes,
            originalFileName: sess.fileName,
          },
        });
      }

      // 4. Drive Authorized Range Streaming Download (Zero-copy body pass-through)
      if (subPath === '/drive/download' && request.method === 'GET') {
        const caller = await requireCaller(request, env);
        const storagePath = (url.searchParams.get('storagePath') || '').trim();
        const directId = (url.searchParams.get('driveFileId') || '').trim();
        const driveFileId = directId || (storagePath.startsWith('gdrive://') ? storagePath.slice(9) : '');
        if (!/^[a-zA-Z0-9_-]{8,200}$/.test(driveFileId)) {
          throw new WorkerError(400, 'INVALID_DRIVE_FILE_ID', 'รหัสไฟล์ Google Drive ไม่ถูกต้อง');
        }

        let authorized = caller.isAdmin || caller.isDirector || caller.isSaraban;
        if (!authorized) {
          const atts = await fsQuerySimple(env, 'attachments', 'driveFileId', 'EQUAL', driveFileId, 5);
          authorized = atts.some((a) => canAccessDoc(caller, a));
        }
        if (!authorized) {
          throw new WorkerError(403, 'FORBIDDEN_FILE_ACCESS', 'คุณไม่มีสิทธิ์ดาวน์โหลดหรือเปิดดูไฟล์เอกสารนี้');
        }

        const driveToken = await getDriveAccessToken(env);
        const metaResp = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?fields=id,name,mimeType,size,trashed`,
          { headers: { Authorization: `Bearer ${driveToken}` } }
        );
        if (!metaResp.ok) throw new WorkerError(404, 'FILE_NOT_FOUND', 'ไม่พบไฟล์เอกสารใน Google Drive');
        const meta = await metaResp.json();
        const fileSize = Number(meta.size || 0);

        if (url.searchParams.get('meta') === '1') {
          return jsonResponse(cors, 200, {
            ok: true,
            data: {
              driveFileId: meta.id,
              fileName: meta.name,
              contentType: meta.mimeType,
              sizeBytes: fileSize,
              recommendedSliceBytes: DOWNLOAD_STREAM_SLICE_BYTES,
            },
          });
        }

        let reqRange = (request.headers.get('Range') || '').trim();
        if (!reqRange && fileSize > DOWNLOAD_STREAM_SLICE_BYTES) {
          reqRange = `bytes=0-${DOWNLOAD_STREAM_SLICE_BYTES - 1}`;
        } else if (reqRange) {
          const m = /^bytes=(\d+)-(\d*)$/i.exec(reqRange);
          if (m) {
            const start = Number(m[1]);
            const rawEnd = m[2] ? Number(m[2]) : fileSize - 1;
            reqRange = `bytes=${start}-${Math.min(rawEnd, start + DOWNLOAD_STREAM_SLICE_BYTES - 1, fileSize - 1)}`;
          }
        }

        const driveMedia = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`,
          {
            headers: {
              Authorization: `Bearer ${driveToken}`,
              ...(reqRange ? { Range: reqRange } : {}),
            },
          }
        );

        const outHeaders = new Headers(cors);
        outHeaders.set('Content-Type', meta.mimeType || 'application/pdf');
        outHeaders.set('Cache-Control', 'private, no-store, max-age=0');
        outHeaders.set('X-Content-Type-Options', 'nosniff');
        outHeaders.set('Accept-Ranges', 'bytes');
        outHeaders.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(meta.name || 'document.pdf')}`);
        if (driveMedia.headers.get('content-range')) outHeaders.set('Content-Range', driveMedia.headers.get('content-range'));
        if (driveMedia.headers.get('content-length')) outHeaders.set('Content-Length', driveMedia.headers.get('content-length'));

        if (!reqRange || reqRange.startsWith('bytes=0-')) {
          ctx.waitUntil(recordUsage(env, 'downloads'));
        }
        return new Response(driveMedia.body, { status: driveMedia.status, headers: outHeaders });
      }

      // 5. Drive Admin (ensure_folders, system_status, backup_to_drive)
      if (subPath === '/drive/admin' && request.method === 'POST') {
        const caller = await requireCaller(request, env);
        assertRole(caller, ['SYSTEM_ADMIN', 'DIRECTOR']);
        const body = await request.json();

        if (body.action === 'ensure_folders') {
          const { rootFolderId, subfolders } = await ensureFolders(env);
          return jsonResponse(cors, 200, {
            ok: true,
            data: { ok: true, rootFolder: ROOT_DRIVE_FOLDER_NAME, rootFolderId, subfolders: DRIVE_SUBFOLDER_NAMES, folderIds: subfolders },
          });
        }

        if (body.action === 'system_status') {
          const dt = await getDriveAccessToken(env);
          const qResp = await fetch('https://www.googleapis.com/drive/v3/about?fields=storageQuota,user(emailAddress)', {
            headers: { Authorization: `Bearer ${dt}` },
          });
          const qJson = qResp.ok ? await qResp.json() : {};
          const usageDoc = await fsGetDoc(env, 'system_usage_daily', getBangkokDateKey());
          return jsonResponse(cors, 200, {
            ok: true,
            data: {
              driveQuota: qResp.ok
                ? {
                    quotaAvailable: true,
                    limitBytes: qJson.storageQuota?.limit ? Number(qJson.storageQuota.limit) : null,
                    usageBytes: Number(qJson.storageQuota?.usage || 0),
                    usageInDriveBytes: Number(qJson.storageQuota?.usageInDrive || 0),
                    ownerEmail: qJson.user?.emailAddress,
                  }
                : { quotaAvailable: false, limitBytes: null, usageBytes: null, usageInDriveBytes: null },
              usageToday: usageDoc ? usageDoc.data : null,
            },
          });
        }

        if (body.action === 'backup_to_drive') {
          const { subfolders, token } = await ensureFolders(env);
          const backupFolderId = subfolders['System Backup'];
          const collectionsData = {};
          let totalRecords = 0;
          for (const col of ['users', 'departments', 'fiscal_years', 'numbering_policies', 'number_counters', 'inbound_documents', 'outbound_documents', 'orders', 'certificates', 'tasks', 'attachments']) {
            const rows = await fsQuerySimple(env, col, null, null, null, 200);
            collectionsData[col] = rows;
            totalRecords += rows.length;
          }
          const jsonStr = JSON.stringify({
            schemaVersion: 2,
            architecture: 'cloudflare-workers-free-drive-v3',
            exportedAt: new Date().toISOString(),
            exportedByUid: caller.uid,
            totalRecords,
            collections: collectionsData,
          });
          const fileName = `yingo_saraban_backup_${getBangkokDateKey()}_${Date.now()}.json`;
          const boundary = 'cf_yingo_bak';
          const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({
            name: fileName,
            parents: [backupFolderId],
            mimeType: 'application/json',
          })}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${jsonStr}\r\n--${boundary}--`;
          const upResp = await fetch(
            'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,size',
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': `multipart/related; boundary=${boundary}`,
              },
              body: multipart,
            }
          );
          if (!upResp.ok) throw new WorkerError(502, 'DRIVE_BACKUP_FAILED', 'ไม่สามารถอัปโหลดไฟล์สำรองข้อมูลได้');
          const uploaded = await upResp.json();
          const backupId = serverId('bak');
          await fsPatchDoc(
            env,
            'backup_records',
            backupId,
            {
              id: backupId,
              fileName,
              driveFileId: uploaded.id,
              driveFolderId: backupFolderId,
              sizeBytes: Number(uploaded.size || jsonStr.length),
              totalRecords,
              status: 'SUCCESS',
              triggeredByUid: caller.uid,
              triggeredByName: caller.displayName,
              createdAt: { __serverTimestamp: true },
            },
            false
          );
          ctx.waitUntil(recordUsage(env, 'backups'));
          return jsonResponse(cors, 200, {
            ok: true,
            data: { id: backupId, fileName, driveFileId: uploaded.id, totalRecords, sizeBytes: Number(uploaded.size || jsonStr.length) },
          });
        }
      }

      // 6. Auth Roles Update
      if (subPath === '/auth' && request.method === 'POST') {
        const caller = await requireCaller(request, env);
        assertRole(caller, ['SYSTEM_ADMIN']);
        const input = await request.json();
        if (input.action === 'update_user_status_roles') {
          await fsPatchDoc(
            env,
            'users',
            input.targetUid,
            {
              accountStatus: input.accountStatus,
              roles: input.roles,
              departmentId: input.departmentId,
              departmentName: input.departmentName,
              position: input.position,
              approvedBy: caller.uid,
              approvedAt: new Date().toISOString(),
              updatedAt: { __serverTimestamp: true },
            },
            true
          );
          await fsPatchDoc(
            env,
            'staff_profiles',
            input.targetUid,
            {
              accountStatus: input.accountStatus,
              roles: input.roles,
              departmentId: input.departmentId,
              departmentName: input.departmentName,
              position: input.position,
              updatedAt: { __serverTimestamp: true },
            },
            true
          );
          ctx.waitUntil(recordUsage(env, 'transactions'));
          return jsonResponse(cors, 200, { ok: true, data: { targetUid: input.targetUid, accountStatus: input.accountStatus } });
        }
      }

      // 7. Numbering & Atomic Precondition Commit
      if (subPath === '/numbering' && request.method === 'POST') {
        const caller = await requireCaller(request, env);
        const input = await request.json();

        if (input.action === 'allocate_single') {
          if (input.series === 'INBOUND') assertRole(caller, ['SARABAN_OFFICER']);
          const policyDoc = await fsGetDoc(env, 'numbering_policies', input.series);
          const policy = policyDoc ? policyDoc.data : DEFAULT_POLICIES[input.series];
          const period = computePeriod(input.series, policy, input.documentDate);
          const payloadHash = await sha256Hex(JSON.stringify({ series: input.series, documentDate: input.documentDate, subject: input.fields?.subject || '' }));

          const idem = await fsGetDoc(env, 'idempotency_keys', input.requestId);
          if (idem) {
            if (idem.data.payloadHash !== payloadHash) throw new WorkerError(409, 'IDEMPOTENCY_CONFLICT', 'Request ID ซ้ำกับคำขอที่ต่างกัน');
            return jsonResponse(cors, 200, {
              ok: true,
              data: { documentId: idem.data.resultDocId, sequenceNumber: 0, formattedNumber: idem.data.resultNumber, deduplicated: true },
            });
          }

          const counterDoc = await fsGetDoc(env, 'number_counters', period.numberingPeriodId);
          const currentCounter = counterDoc ? Number(counterDoc.data.currentValue || 0) : 0;
          const isManual = input.manualNumber !== undefined;
          if (isManual) assertRole(caller, ['SARABAN_OFFICER', 'DIRECTOR']);
          const allocatedSeq = isManual ? Number(input.manualNumber) : Math.max(currentCounter + 1, policy.startingNumber || 1);
          const registryId = `reg_${input.series}_${period.numberingPeriodId}_${allocatedSeq}`;
          const formattedNumber = formatNumberFromPolicy(policy, allocatedSeq, period.numberingYear);
          const docId = serverId(input.series.toLowerCase().slice(0, 3));
          const nowIso = new Date().toISOString();
          const newHighWaterMark = Math.max(currentCounter, allocatedSeq);

          const docPayload = {
            id: docId,
            sequenceNumber: allocatedSeq,
            fiscalYear: period.fiscalYear,
            calendarYear: period.calendarYear,
            numberingYear: period.numberingYear,
            numberingPeriodId: period.numberingPeriodId,
            ownerUid: caller.uid,
            departmentId: input.fields?.departmentId || caller.departmentId,
            departmentName: input.fields?.departmentName || caller.departmentName,
            createdAt: nowIso,
            createdBy: caller.uid,
            updatedAt: nowIso,
            updatedBy: caller.uid,
            version: 1,
            ...(input.series === 'INBOUND'
              ? {
                  registerNumber: formattedNumber,
                  sourceDocNumber: input.fields?.sourceDocNumber || '',
                  documentDate: input.documentDate,
                  receivedDate: input.fields?.receivedDate || input.documentDate,
                  senderOrg: input.fields?.senderOrg || '',
                  recipientName: input.fields?.recipientName || 'ผู้อำนวยการ สกร.ระดับอำเภอยี่งอ',
                  subject: input.fields?.subject || '',
                  priority: input.fields?.priority || 'NORMAL',
                  assignedUids: [],
                  authorizedUids: [],
                  status: 'REGISTERED',
                }
              : input.series === 'OUTBOUND'
              ? {
                  registerNumber: String(allocatedSeq),
                  officialDocNumber: formattedNumber,
                  documentDate: input.documentDate,
                  subject: input.fields?.subject || '',
                  from: input.fields?.from || '',
                  to: input.fields?.to || '',
                  requesterName: caller.displayName,
                  authorizedUids: [],
                  status: 'RESERVED',
                  fileVersion: 0,
                }
              : input.series === 'ORDER'
              ? {
                  orderNumber: formattedNumber,
                  orderDate: input.documentDate,
                  title: input.fields?.title || '',
                  requesterName: caller.displayName,
                  authorizedUids: [],
                  status: 'RESERVED',
                  fileVersion: 0,
                }
              : {
                  certificateNumber: formattedNumber,
                  certificateType: input.fields?.certificateType || '',
                  recipientName: input.fields?.recipientName || '',
                  purpose: input.fields?.purpose || '',
                  operatorName: caller.displayName,
                  signerName: input.fields?.signerName || '',
                  documentDate: input.documentDate,
                  status: 'RESERVED',
                  fileVersion: 0,
                }),
          };

          const encodeFields = (obj) => {
            const out = {};
            for (const [k, v] of Object.entries(obj)) out[k] = encodeFsValue(v);
            return out;
          };

          await fsCommit(env, [
            {
              update: { name: fsDocName(env, input.collectionName, docId), fields: encodeFields(docPayload) },
              currentDocument: { exists: false },
            },
            {
              update: {
                name: fsDocName(env, 'number_counters', period.numberingPeriodId),
                fields: encodeFields({
                  id: period.numberingPeriodId,
                  series: input.series,
                  numberingPeriodId: period.numberingPeriodId,
                  numberingYear: period.numberingYear,
                  currentValue: newHighWaterMark,
                  updatedAt: nowIso,
                }),
              },
              currentDocument: counterDoc ? { updateTime: counterDoc.updateTime } : { exists: false },
            },
            {
              update: {
                name: fsDocName(env, 'number_registry', registryId),
                fields: encodeFields({
                  id: registryId,
                  series: input.series,
                  numberingPeriodId: period.numberingPeriodId,
                  sequenceNumber: allocatedSeq,
                  formattedNumber,
                  documentId: docId,
                  ownerUid: caller.uid,
                  allocationType: isManual ? 'MANUAL' : 'AUTO',
                  status: 'ALLOCATED',
                  createdAt: nowIso,
                }),
              },
              currentDocument: { exists: false },
            },
            {
              update: {
                name: fsDocName(env, 'idempotency_keys', input.requestId),
                fields: encodeFields({
                  keyId: input.requestId,
                  uid: caller.uid,
                  operation: `ALLOC_${input.series}`,
                  payloadHash,
                  resultNumber: formattedNumber,
                  resultDocId: docId,
                  createdAt: nowIso,
                }),
              },
              currentDocument: { exists: false },
            },
          ]);

          ctx.waitUntil(recordUsage(env, 'transactions'));
          return jsonResponse(cors, 200, {
            ok: true,
            data: { documentId: docId, sequenceNumber: allocatedSeq, formattedNumber, deduplicated: false },
          });
        }
      }

      // 8. Notifications Dispatch + Cron Trigger
      if (subPath === '/notifications') {
        if (request.method === 'POST') {
          await requireCaller(request, env);
          const result = await dispatchPushOutbox(env, 30);
          return jsonResponse(cors, 200, { ok: true, data: result });
        }
        if (request.method === 'GET') {
          const cronSecret = getEnv(env, 'CRON_SECRET');
          if (!cronSecret || request.headers.get('Authorization') !== `Bearer ${cronSecret}`) {
            throw new WorkerError(401, 'UNAUTHORIZED_CRON', 'CRON_SECRET ไม่ถูกต้อง');
          }
          const result = await dispatchPushOutbox(env, 50);
          return jsonResponse(cors, 200, { ok: true, data: { push: result, ranAt: new Date().toISOString() } });
        }
      }

      // Note on /documents & /tasks edge parity: forward or extend identically via fsCommit/fsPatchDoc
      if ((subPath === '/documents' || subPath === '/tasks') && request.method === 'POST') {
        const caller = await requireCaller(request, env);
        const input = await request.json();
        if (subPath === '/documents' && input.action === 'attach_document_metadata') {
          const attUpdates = {
            attachmentId: input.attachmentId,
            parentDocumentId: input.parentDocumentId,
            parentDocumentType: input.category,
            originalFileName: input.originalFileName,
            storagePath: input.storagePath,
            storageProvider: 'GOOGLE_DRIVE',
            driveFileId: input.driveFileId,
            driveFolderId: input.driveFolderId,
            fileHash: input.fileHash,
            contentType: input.contentType,
            sizeBytes: input.sizeBytes,
            version: 1,
            fiscalYear: input.fiscalYear,
            uploadedByUid: caller.uid,
            authorizedUids: Array.from(new Set([caller.uid, ...(input.authorizedUids || [])])).slice(0, 30),
            uploadedAt: { __serverTimestamp: true },
            validationStatus: 'VERIFIED',
            attachmentStatus: 'READY',
          };
          await fsPatchDoc(env, 'attachments', input.attachmentId, attUpdates, false);
          if (input.parentCollection !== 'tasks') {
            await fsPatchDoc(
              env,
              input.parentCollection,
              input.parentDocumentId,
              {
                attachmentId: input.attachmentId,
                attachmentPath: input.storagePath,
                attachmentName: input.originalFileName,
                fileVersion: 1,
                updatedAt: { __serverTimestamp: true },
                updatedBy: caller.uid,
              },
              true
            );
          }
          ctx.waitUntil(recordUsage(env, 'transactions'));
          return jsonResponse(cors, 200, {
            ok: true,
            data: { attachmentId: input.attachmentId, storagePath: input.storagePath, version: 1 },
          });
        }
      }

      return jsonResponse(cors, 404, {
        ok: false,
        error: {
          code: 'ENDPOINT_NOT_FOUND',
          message: `Route ${subPath} not matched on edge worker (for full Node Admin SDK endpoints deploy Vercel/Node server.ts)`,
        },
      });
    } catch (err) {
      if (err instanceof WorkerError) {
        return jsonResponse(cors, err.status, {
          ok: false,
          error: {
            code: err.code,
            message: err.message,
            ...(err.missingEnvVars.length ? { missingEnvVars: err.missingEnvVars } : {}),
          },
        });
      }
      return jsonResponse(cors, 500, {
        ok: false,
        error: { code: 'INTERNAL_WORKER_ERROR', message: err?.message || 'เกิดข้อผิดพลาดภายใน Edge Worker' },
      });
    }
  },

  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(dispatchPushOutbox(env, 50).catch(() => undefined));
  },
};
